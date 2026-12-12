export type MusicCue = 'calm' | 'game';
export type MusicTracks = Readonly<Record<MusicCue, readonly string[]>>;

export const noTracks: MusicTracks = { calm: [], game: [] };

/** Use a single native media element so long tracks stream and autoplay
 * permission carries across sources. Only the active playlist loads audio. */
export class OpusMusic {
  private cue: MusicCue | undefined;
  private active = false;
  private current = '';
  private generation = 0;
  private pending = false;
  private readonly skip = new Set<string>();
  private readonly cursor = { calm: 0, game: 0 };

  constructor(
    private readonly audio: HTMLAudioElement,
    private readonly tracks: MusicTracks,
  ) {
    audio.preload = 'none';
    audio.addEventListener('ended', () => {
      if (this.active) this.next();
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
      this.cue = cue;
      this.next();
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
    if (!this.active || !this.current || this.pending || !this.audio.paused) return;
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
    this.next();
  }

  private next() {
    this.generation++;
    this.pending = false;
    this.audio.pause();
    const cue = this.cue;
    if (!cue) return;
    const tracks = this.tracks[cue];
    const available = tracks.filter((url) => !this.skip.has(url));
    if (!available.length) {
      this.current = '';
      if (this.audio.getAttribute('src')) {
        this.audio.removeAttribute('src');
        this.audio.load();
      }
      return;
    }

    // Retain a separate cursor for calm and combat tracks.
    let index = this.cursor[cue];
    while (this.skip.has(tracks[index])) index = (index + 1) % tracks.length;
    this.cursor[cue] = (index + 1) % tracks.length;
    this.current = tracks[index];
    this.audio.loop = available.length === 1;
    this.audio.src = this.current;
    this.retry();
  }
}
