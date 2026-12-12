export type MusicCue = 'calm' | 'game';
export type MusicTracks = Readonly<Record<MusicCue, readonly string[]>>;

export const noTracks: MusicTracks = { calm: [], game: [] };

type Playlist = { order: string[]; index: number; seconds: number; lastFinished: string };

/** Use a single native media element so long tracks stream and autoplay
 * permission carries across sources. Only the active playlist loads audio. */
export class OpusMusic {
  private cue: MusicCue | undefined;
  private active = false;
  private current = '';
  private generation = 0;
  private pending = false;
  private readonly skip = new Set<string>();
  private readonly cursor: Record<MusicCue, Playlist> = {
    calm: { order: [], index: 0, seconds: 0, lastFinished: '' },
    game: { order: [], index: 0, seconds: 0, lastFinished: '' },
  };
  private restoring = false;

  constructor(
    private readonly audio: HTMLAudioElement,
    private readonly tracks: MusicTracks,
    private readonly random = Math.random,
  ) {
    audio.preload = 'none';
    audio.addEventListener('ended', () => {
      if (audio.ended) this.advance(true);
    });
    audio.addEventListener('loadedmetadata', () => {
      // A quick menu toggle can cancel the load before its seek. Only
      // restore the selected source, and never play its intro first.
      if (!this.restoring || !this.cue || !audio.readyState) return;
      audio.currentTime = this.cursor[this.cue].seconds;
      this.restoring = false;
      this.retry();
    });
    audio.addEventListener('error', () => {
      // A load cancelled during a phase change is not a corrupt track.
      if (audio.error) this.failed();
    });
  }

  select(cue: MusicCue, active: boolean) {
    const changed = this.active !== active;
    this.active = active;
    if (this.cue !== cue) {
      if (this.cue && this.current && !this.restoring && !this.audio.seeking) {
        this.cursor[this.cue].seconds = this.audio.currentTime;
      }
      this.cue = cue;
      this.loadTrack();
    } else if (changed) {
      if (active) this.retry();
      else {
        this.generation++;
        this.pending = false;
        this.audio.pause();
      }
    }
    return Boolean(this.current);
  }

  /** Autoplay can be deferred by the browser. Retry on an actual gesture,
   * not every frame, and don't skip otherwise playable files. */
  retry() {
    if (!this.active || !this.current || this.restoring || this.pending || !this.audio.paused) return;
    this.pending = true;
    const generation = this.generation;
    void this.audio
      .play()
      .catch((error: unknown) => {
        if (generation !== this.generation) return;
        const name = error instanceof DOMException ? error.name : '';
        if (name !== 'AbortError' && name !== 'NotAllowedError') this.failed();
      })
      .finally(() => {
        if (generation === this.generation) this.pending = false;
      });
  }

  private failed() {
    if (!this.current) return;
    this.skip.add(this.current);
    this.advance();
  }

  private advance(finished = false) {
    if (!this.cue || !this.current) return;
    const cursor = this.cursor[this.cue];
    if (finished) cursor.lastFinished = this.current;
    cursor.index++;
    cursor.seconds = 0;
    this.loadTrack();
  }

  private reshuffle(available: string[]) {
    for (let i = available.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [available[i], available[j]] = [available[j], available[i]];
    }
    return available;
  }

  private loadTrack() {
    this.restoring = false;
    this.generation++;
    this.pending = false;
    this.audio.pause();
    const cue = this.cue;
    if (!cue) return;
    const available = [...new Set(this.tracks[cue])].filter((url) => !this.skip.has(url));
    if (!available.length) {
      this.current = '';
      if (this.audio.getAttribute('src')) {
        this.audio.removeAttribute('src');
        this.audio.load();
      }
      return;
    }

    const cursor = this.cursor[cue];
    while (cursor.index < cursor.order.length && this.skip.has(cursor.order[cursor.index])) {
      cursor.index++;
      cursor.seconds = 0;
    }
    if (cursor.index >= cursor.order.length) {
      cursor.order = this.reshuffle(available);
      cursor.index = 0;
      cursor.seconds = 0;
    }
    // A failed load is not a song the player heard. Avoid repeating the last
    // finished song even if an unplayable file lay between the two attempts.
    if (cursor.order[cursor.index] === cursor.lastFinished) {
      const alternatives = cursor.order.flatMap((url, i) =>
        i > cursor.index && !this.skip.has(url) ? [i] : [],
      );
      if (alternatives.length) {
        const j = alternatives[Math.floor(this.random() * alternatives.length)];
        [cursor.order[cursor.index], cursor.order[j]] = [cursor.order[j], cursor.order[cursor.index]];
      }
    }
    this.current = cursor.order[cursor.index];
    this.restoring = cursor.seconds > 0;
    this.audio.preload = this.restoring ? 'metadata' : 'none';
    this.audio.loop = available.length === 1;
    this.audio.src = this.current;
    if (this.restoring) this.audio.load();
    else this.retry();
  }
}
