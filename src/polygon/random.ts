export type Stream = 'map' | 'manifests' | 'targets' | 'drops' | 'draft' | 'policy' | 'cosmetic';

const encoder = new TextEncoder();

export function streamSeed(seed: number, stream: Stream, opportunity: string) {
  let hash = 2166136261;
  for (const byte of encoder.encode(`${seed}:${stream}:${opportunity}`)) {
    hash = Math.imul(hash ^ byte, 16777619);
  }
  return hash >>> 0 || 1;
}

export function cargoKey(wave: number, trip: number, seat: number) {
  return `cargo:${wave}:${trip}:${seat}`;
}

export function descendantKey(parent: string, birthOrdinal: number) {
  return `${parent}/birth:${birthOrdinal}`;
}

export interface StreamPosition {
  readonly stream: Stream;
  readonly opportunity: string;
  readonly seed: number;
  state: number;
  draws: number;
}

function nextGameState(state: number) {
  state ^= state << 13;
  state ^= state >>> 17;
  return (state ^ (state << 5)) >>> 0;
}

/** Trial-only streams. Campaign Game and FieldKit keep their original draw order. */
export class TrialRandom {
  private readonly positions = new Map<string, StreamPosition>();
  private readonly magnets: string[] = [];
  private kills = 0;

  constructor(
    readonly seed: number,
    readonly director: 'fixed' | 'live',
  ) {}

  draw(stream: Stream, opportunity: string) {
    const key = `${stream}:${opportunity}`;
    let position = this.positions.get(key);
    if (!position) {
      const seed = streamSeed(this.seed, stream, opportunity);
      position = { stream, opportunity, seed, state: seed, draws: 0 };
      this.positions.set(key, position);
    }
    position.state =
      stream === 'draft'
        ? (Math.imul(position.state, 1664525) + 1013904223) >>> 0
        : nextGameState(position.state);
    position.draws++;
    return position.state / 4294967296;
  }

  /** Called once per defeat, including caches which supersede a magnet. */
  pickup(seat: string, reward: number) {
    this.kills++;
    if (reward >= 16) return 'cache';
    const magnet = this.director === 'fixed' ? this.draw('drops', seat) < 1 / 17 : this.kills % 17 === 0;
    if (!magnet) return 'xp';
    this.magnets.push(seat);
    return 'magnet';
  }

  snapshot() {
    // Canonical key order, independent of which actor needed a draw first.
    const positions = Array.from(this.positions.keys())
      .sort()
      .map((key) => ({ ...this.positions.get(key)! }));
    return {
      seed: this.seed,
      director: this.director,
      positions,
      kills: this.kills,
      magnets: this.magnets.slice(),
    };
  }
}
