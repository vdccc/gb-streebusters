import type { EnemyKind, Point, ThreatBolt, ThreatFan } from './model';
import { cellAt } from './world';

export const MAX_THREAT_BOLTS = 36;
export const MAX_THREAT_LANES = 7;

const SPREAD = [-0.31, 0, 0.31];
const CROSSFIRE = [-0.52, -0.26, 0, 0.26, 0.52];
const STAR = Array.from(
  { length: MAX_THREAT_LANES },
  (_, index) => (index * Math.PI * 2) / MAX_THREAT_LANES,
);
const HAULER = {
  offsets: [0],
  reach: 3.9,
  travel: 4.7,
  windup: 0.78,
  damage: 6,
  speed: 4.5,
  recharge: 2.4,
};
const DOZER = {
  offsets: SPREAD,
  reach: 4.65,
  travel: 6.4,
  windup: 0.86,
  damage: 11,
  speed: 5.4,
  recharge: 1.28,
};
const LATE_DOZER = { ...DOZER, offsets: CROSSFIRE, damage: 12, recharge: 0.7 };
const REPLICATOR = {
  offsets: STAR,
  reach: 4.4,
  travel: 6.4,
  windup: 1.05,
  damage: 13,
  speed: 4.45,
  recharge: 0.7,
};

export function threatPattern(kind: EnemyKind, wave: number) {
  if (wave === 1 && kind === 'sludge') return HAULER;
  if (wave >= 2 && kind === 'dozer') return wave < 6 ? DOZER : LATE_DOZER;
  return wave >= 7 && kind === 'replicator' ? REPLICATOR : undefined;
}

type Pattern = NonNullable<ReturnType<typeof threatPattern>>;
type Body = ThreatBolt & { remaining: number; speed: number; damage: number };
type Blocked = (cell: number) => boolean;
const HIT_RADIUS = 0.45;

// Cap terrain probes to small slices, including long headless-test ticks.
function openDistance(blocked: Blocked, x: number, z: number, dx: number, dz: number, limit: number) {
  const count = Math.ceil(limit * 7);
  for (let n = 1; n <= count; n++) {
    const d = (limit * n) / count;
    if (blocked(cellAt(x + dx * d, z + dz * d))) return (limit * (n - 1)) / count;
  }
  return limit;
}

/** One committed telegraph at a time; bullets already in flight stay independently active. */
export class ThreatRack {
  readonly bolts: Body[] = [];
  private readonly pool: Body[] = [];
  private owner: number | null = null;
  private recharge = 0;

  ready(lanes: number) {
    return this.owner === null && this.recharge <= 0 && this.bolts.length + lanes <= MAX_THREAT_BOLTS;
  }

  arm(owner: number, from: Point, at: Point, pattern: Pattern, blocked: Blocked): ThreatFan | undefined {
    if (!this.ready(pattern.offsets.length)) return;
    const heading = Math.atan2(at.z - from.z, at.x - from.x);
    const rays = pattern.offsets.map((angle) => {
      const dx = Math.cos(heading + angle);
      const dz = Math.sin(heading + angle);
      return { dx, dz, length: openDistance(blocked, from.x, from.z, dx, dz, pattern.travel) };
    });
    this.owner = owner;
    return { from: { x: from.x, z: from.z }, duration: pattern.windup, rays };
  }

  fire(owner: number, fan: ThreatFan, pattern: Pattern) {
    if (owner !== this.owner) return;
    this.owner = null;
    this.recharge = pattern.recharge;
    for (const ray of fan.rays) {
      if (ray.length < 0.18 || this.bolts.length >= MAX_THREAT_BOLTS) continue;
      const body = this.pool.pop() ?? { x: 0, z: 0, dx: 0, dz: 0, speed: 0, damage: 0, remaining: 0 };
      body.x = fan.from.x;
      body.z = fan.from.z;
      body.dx = ray.dx;
      body.dz = ray.dz;
      body.remaining = ray.length;
      body.speed = pattern.speed;
      body.damage = pattern.damage;
      this.bolts.push(body);
    }
  }

  cancel(owner: number) {
    if (owner !== this.owner) return;
    this.owner = null;
    this.recharge = 0.45;
  }

  clear() {
    this.pool.push(...this.bolts);
    this.bolts.length = 0;
    this.owner = null;
    this.recharge = 0;
  }

  step(dt: number, player: Point, blocked: Blocked, hit: (damage: number) => void) {
    this.recharge = Math.max(0, this.recharge - dt);
    for (let index = this.bolts.length - 1; index >= 0; index--) {
      const bolt = this.bolts[index];
      const requested = Math.min(bolt.remaining, bolt.speed * dt);
      const moved = openDistance(blocked, bolt.x, bolt.z, bolt.dx, bolt.dz, requested);
      const px = player.x - bolt.x;
      const pz = player.z - bolt.z;
      const along = Math.max(0, Math.min(moved, px * bolt.dx + pz * bolt.dz));
      const hitX = bolt.x + along * bolt.dx;
      const hitZ = bolt.z + along * bolt.dz;
      const dx = player.x - hitX;
      const dz = player.z - hitZ;
      const grazed =
        dx * dx + dz * dz <= HIT_RADIUS * HIT_RADIUS &&
        !blocked(cellAt(hitX + dx * 0.5, hitZ + dz * 0.5));
      if (grazed) hit(bolt.damage);
      bolt.x += bolt.dx * moved;
      bolt.z += bolt.dz * moved;
      bolt.remaining -= moved;
      if (grazed || moved < requested || bolt.remaining <= 1e-8) {
        this.pool.push(bolt);
        this.bolts[index] = this.bolts[this.bolts.length - 1];
        this.bolts.pop();
      }
    }
  }
}
