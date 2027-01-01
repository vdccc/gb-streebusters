import { CROSSFADE_SECONDS, TRACK_START_SECONDS } from './music-mix';
import type { Phase } from './model';

export type MusicCue = 'calm' | 'game';
export type MusicTracks = Readonly<Record<MusicCue, readonly string[]>>;

/** Combat and the wave-clear upgrade menu keep the game playlist; pause,
 * draft and help overlays leave the phase untouched, so the same game track
 * keeps playing under the menu mix. Prep, title and endings use calm. */
export function musicCue(phase: Phase | null): MusicCue {
  return phase === 'combat' || phase === 'upgrade' ? 'game' : 'calm';
}

export const noTracks: MusicTracks = { calm: [], game: [] };

/** Deck gain automation supplied by the Web Audio mixer. Without one the
 * player falls back to plain audio elements and instant cuts. */
export interface MusicFader {
  fade(
    incoming: HTMLAudioElement,
    outgoing: HTMLAudioElement | null,
    seconds: number,
    released: () => void,
  ): void;
  fadeOut(deck: HTMLAudioElement, seconds: number, released: () => void): void;
  silence(): void;
}

const instantFader: MusicFader = {
  fade(_incoming, _outgoing, _seconds, released) {
    released();
  },
  fadeOut(_deck, _seconds, released) {
    released();
  },
  silence() {},
};

type Cursor = { url: string; seconds: number; bag: string[] };
type Deck = { audio: HTMLAudioElement; cue: MusicCue | undefined; url: string };

/** Streams playlists through two native media elements. The outgoing deck
 * stays audible until the incoming track starts, then the mixer crossfades
 * them. Each cue remembers its current track, playhead and shuffled bag:
 * every playable track plays once per cycle before the bag reshuffles,
 * starting on a different track when more than one is playable. */
export class OpusMusic {
  private cue: MusicCue | undefined;
  private active = false;
  private current = '';
  private currentDeck: Deck | undefined;
  private outgoing: Deck | undefined;
  private generation = 0;
  private pending = false;
  private restoring = false;
  private avoiding = '';
  private readonly skip = new Set<string>();
  private readonly cursor: Record<MusicCue, Cursor> = {
    calm: { url: '', seconds: 0, bag: [] },
    game: { url: '', seconds: 0, bag: [] },
  };
  private readonly decks: [Deck, Deck];

  constructor(
    decks: readonly [HTMLAudioElement, HTMLAudioElement],
    private readonly tracks: MusicTracks,
    private readonly random = Math.random,
    private readonly fader: MusicFader = instantFader,
  ) {
    this.decks = [
      { audio: decks[0], cue: undefined, url: '' },
      { audio: decks[1], cue: undefined, url: '' },
    ];
    for (const deck of this.decks) this.listen(deck);
  }

  private listen(deck: Deck) {
    const { audio } = deck;
    audio.preload = 'none';
    audio.addEventListener('ended', () => {
      if (deck !== this.currentDeck || !audio.ended) return;
      this.advance();
    });
    audio.addEventListener('loadedmetadata', () => {
      // A quick menu toggle can cancel the load before its seek. Only
      // restore the selected source, and never play its intro first.
      if (deck !== this.currentDeck || !this.restoring || !this.cue || !audio.readyState) return;
      audio.currentTime = this.cursor[this.cue].seconds;
      this.restoring = false;
      this.retry();
    });
    audio.addEventListener('error', () => {
      // A load cancelled during a phase change is not a corrupt track.
      if (deck !== this.currentDeck || !audio.error) return;
      this.failed();
    });
  }

  select(cue: MusicCue, active: boolean) {
    const changed = this.active !== active;
    this.active = active;
    if (this.cue !== cue) {
      this.savePlayhead();
      this.cue = cue;
      this.loadTrack(true);
    } else if (changed) {
      if (active) this.retry();
      else this.pauseAll();
    }
    return Boolean(this.current);
  }

  /** Autoplay can be deferred by the browser. Retry on an actual gesture,
   * not every frame, and don't skip otherwise playable files. */
  retry() {
    const deck = this.currentDeck;
    if (!this.active || !this.current || !deck || this.restoring || this.pending) return;
    if (!deck.audio.paused) return;
    this.pending = true;
    const generation = this.generation;
    void deck.audio
      .play()
      .then(() => {
        if (generation !== this.generation || deck !== this.currentDeck || !this.active) return;
        const outgoing = this.outgoing && this.outgoing !== deck ? this.outgoing : undefined;
        const seconds = outgoing ? CROSSFADE_SECONDS : TRACK_START_SECONDS;
        this.fader.fade(deck.audio, outgoing?.audio ?? null, seconds, () => this.release(outgoing));
      })
      .catch((error: unknown) => {
        if (generation !== this.generation) return;
        const name = error instanceof DOMException ? error.name : '';
        if (name !== 'AbortError' && name !== 'NotAllowedError') this.failed();
      })
      .finally(() => {
        if (generation === this.generation) this.pending = false;
      });
  }

  /** Manual skip from the pause menu: play the next track from the current
   * cue's shuffled bag. Returns false when no track is available. */
  next(): boolean {
    if (!this.cue || !this.current) return false;
    this.advance();
    return Boolean(this.current);
  }

  hasTracks(): boolean {
    return this.tracks.calm.length > 0 || this.tracks.game.length > 0;
  }

  canSkip(): boolean {
    const cue = this.cue;
    if (!cue) return false;
    return this.tracks[cue].some((url) => !this.skip.has(url));
  }

  private release(outgoing: Deck | undefined) {
    if (!outgoing || this.outgoing !== outgoing || this.currentDeck === outgoing) return;
    outgoing.audio.pause();
    this.outgoing = undefined;
  }

  private savePlayhead() {
    const deck = this.currentDeck;
    if (!this.cue || !deck || !deck.url || this.restoring || deck.audio.seeking) return;
    if (Number.isFinite(deck.audio.currentTime)) this.cursor[this.cue].seconds = deck.audio.currentTime;
  }

  private failed() {
    if (!this.current) return;
    this.currentDeck?.audio.pause();
    this.skip.add(this.current);
    this.loadTrack(false, this.avoiding);
  }

  /** Natural end or manual skip: take the next track from the shuffled bag.
   * The track we are leaving stays excluded across a chain of failed loads. */
  private advance() {
    if (!this.cue || !this.current) return;
    const avoid = this.current;
    this.cursor[this.cue].seconds = 0;
    this.loadTrack(false, avoid);
  }

  private pauseAll() {
    this.generation++;
    this.pending = false;
    this.currentDeck?.audio.pause();
    if (this.outgoing) {
      this.outgoing.audio.pause();
      this.outgoing.cue = undefined;
      this.outgoing.url = '';
      this.outgoing = undefined;
    }
    this.fader.silence();
  }

  private available(cue: MusicCue): string[] {
    return [...new Set(this.tracks[cue])].filter((url) => !this.skip.has(url));
  }

  private shuffle(urls: readonly string[]): string[] {
    const bag = [...urls];
    for (let i = 0; i < bag.length - 1; i++) {
      const j = i + Math.min(bag.length - i - 1, Math.floor(this.random() * (bag.length - i)));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    return bag;
  }

  private pickTrack(cue: MusicCue, available: string[], avoid: string): string {
    const cursor = this.cursor[cue];
    const remaining = [...new Set(cursor.bag)].filter((url) => available.includes(url));
    let bag = remaining;
    if (!bag.length) {
      bag = this.shuffle(available);
      // Never let a new cycle open with the track that just finished playing.
      if (bag.length > 1 && bag[0] === avoid) [bag[0], bag[1]] = [bag[1], bag[0]];
    }
    const url = bag.shift()!;
    cursor.bag = bag;
    return url;
  }

  private stopDeck(deck: Deck) {
    deck.audio.pause();
    deck.cue = undefined;
    deck.url = '';
    if (deck.audio.getAttribute('src')) {
      deck.audio.removeAttribute('src');
      deck.audio.load();
    }
  }

  private fadeOutDeck(deck: Deck) {
    deck.cue = undefined;
    deck.url = '';
    this.fader.fadeOut(deck.audio, CROSSFADE_SECONDS, () => {
      if (deck !== this.currentDeck) deck.audio.pause();
    });
  }

  private stopCurrent(oldCurrent: Deck | undefined, oldOutgoing: Deck | undefined) {
    this.currentDeck = undefined;
    this.outgoing = undefined;
    this.current = '';
    this.generation++;
    this.pending = false;
    this.restoring = false;
    for (const deck of [oldCurrent, oldOutgoing]) {
      if (!deck) continue;
      if (!deck.url || deck.audio.paused) this.stopDeck(deck);
      else this.fadeOutDeck(deck);
    }
  }

  private loadTrack(resume: boolean, avoid = '') {
    this.restoring = false;
    this.generation++;
    this.pending = false;
    const oldCurrent = this.currentDeck;
    let oldOutgoing = this.outgoing;

    if (!this.active) {
      oldCurrent?.audio.pause();
      if (oldOutgoing) {
        oldOutgoing.audio.pause();
        oldOutgoing.cue = undefined;
        oldOutgoing.url = '';
        oldOutgoing = undefined;
      }
      this.outgoing = undefined;
      this.fader.silence();
    }

    const cue = this.cue;
    if (!cue) {
      this.current = '';
      return;
    }
    const available = this.available(cue);
    const cursor = this.cursor[cue];
    if (!available.length) {
      cursor.url = '';
      cursor.seconds = 0;
      cursor.bag = [];
      this.stopCurrent(oldCurrent, oldOutgoing);
      return;
    }

    let url: string;
    let seconds = 0;
    const excluded = resume ? cursor.url : avoid;
    if (resume && cursor.url && available.includes(cursor.url)) {
      url = cursor.url;
      seconds = cursor.seconds;
    } else {
      url = this.pickTrack(cue, available, excluded);
    }
    this.avoiding = excluded;
    cursor.url = url;
    cursor.seconds = seconds;

    let target: Deck;
    let nextOutgoing: Deck | undefined;
    if (oldCurrent && oldCurrent.url && !oldCurrent.audio.paused && this.active) {
      if (oldOutgoing) {
        oldOutgoing.audio.pause();
        oldOutgoing.cue = undefined;
        oldOutgoing.url = '';
      }
      nextOutgoing = oldCurrent;
      target = this.decks[oldCurrent === this.decks[0] ? 1 : 0];
    } else if (oldCurrent) {
      target = oldCurrent;
      nextOutgoing = oldOutgoing;
    } else {
      target = this.decks[oldOutgoing === this.decks[0] ? 1 : 0];
      nextOutgoing = oldOutgoing;
    }

    this.stopDeck(target);
    this.currentDeck = target;
    this.outgoing = nextOutgoing;
    this.current = url;
    target.cue = cue;
    target.url = url;
    this.restoring = seconds > 0;
    const { audio } = target;
    audio.preload = this.restoring ? 'metadata' : 'none';
    audio.loop = available.length === 1;
    audio.src = url;
    if (this.restoring) audio.load();
    else this.retry();
  }
}
