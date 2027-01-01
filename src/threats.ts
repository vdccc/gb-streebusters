import { UNITS } from './content';
import { JET_HALF_ANGLE, JET_RANGE } from './counterjet';
import { clipDistance, type Cover } from './expansion/contacts';
import { impulse, JET_SPEED, projectileMass } from './flight';
import type { Enemy, EnemyKind, FlameJet, GameEvent, Point, ThreatBolt, ThreatFan } from './model';
import type { HoseLane } from './nozzles';
import { cellAt } from './world';

export const HAULER_JET_SECONDS = 0.62;
export const HAULER_NOZZLE = 0.69;
export const MAX_THREAT_BOLTS = 36;
export const MAX_THREAT_LANES = 7;
export const THREAT_COMMIT = 0.23;

const SPREAD = [-0.31, 0, 0.31];
const CROSSFIRE = [-0.52, -0.26, 0, 0.26, 0.52];
const STAR = Array.from(
  { length: MAX_THREAT_LANES },
  (_, index) => (index * Math.PI * 2) / MAX_THREAT_LANES,
);
const HAULER = {
  crossfire: false,
  offsets: [0],
  reach: 7.7,
  travel: 8,
  windup: 0.65,
  damage: 6,
  speed: 22,
  mass: projectileMass(0.9, 22),
  // The next tank can aim during this jet. Its 0.65 s windup outlasts the flame.
  recharge: 0.25,
  turnRate: 1.04,
};
const MASK_SCALE = 3;
export const MASK_FLAME = { scale: MASK_SCALE, duration: 1, travel: HAULER.travel * MASK_SCALE };
const DOZER = {
  crossfire: true,
  offsets: SPREAD,
  reach: 7.5,
  travel: 9,
  windup: 0.43,
  damage: 11,
  speed: 10.8,
  mass: projectileMass(1.7, 10.8),
  recharge: 1.28,
  turnRate: 0.87,
};
const DEVELOPER = { ...DOZER, crossfire: false, offsets: [0] };
const LATE_DOZER = { ...DOZER, offsets: CROSSFIRE, damage: 12, recharge: 0.7 };
const REPLICATOR = {
  crossfire: false,
  offsets: STAR,
  reach: 7,
  travel: 8.5,
  windup: 0.525,
  damage: 13,
  speed: 8.9,
  mass: projectileMass(2.1, 8.9),
  recharge: 0.7,
  turnRate: 0.73,
};

export function threatPattern(kind: EnemyKind, wave: number) {
  if (kind === 'sludge') return HAULER;
  if (wave >= 2 && kind === 'dozer') return wave < 6 ? DOZER : LATE_DOZER;
  if (wave >= 6 && kind === 'developer') return DEVELOPER;
  return wave >= 7 && kind === 'replicator' ? REPLICATOR : undefined;
}

type Pattern = NonNullable<ReturnType<typeof threatPattern>>;
type Body = ThreatBolt & {
  crossfire?: boolean;
  ownerId?: number;
  turn?: { dx: number; dz: number; range: number };
  remaining: number;
  speed: number;
  damage: number;
  pass: 'new' | 'approaching' | 'past';
};
type Blocked = (cell: number) => boolean;
type Impact = (damage: number, dx: number, dz: number, momentum: number) => void;
const HIT_RADIUS = 0.45;
const GRAZE_RADIUS = HIT_RADIUS + 0.32;
const GUARD_COS = Math.cos(JET_HALF_ANGLE);
const GUARD_SECONDS = 0.2;
const PERFECT_SECONDS = 0.08;

// Cross grid boundaries in order. Even a very short chord through a solid corner blocks a shot.
export function openDistance(
  blocked: Blocked,
  x: number,
  z: number,
  dx: number,
  dz: number,
  limit: number,
) {
  let col = Math.floor(x);
  let row = Math.floor(z);
  if (blocked(cellAt(col, row))) return 0;
  const sx = Math.sign(dx);
  const sz = Math.sign(dz);
  const stepX = 1 / Math.abs(dx);
  const stepZ = 1 / Math.abs(dz);
  let nextX = dx ? (col + Number(dx > 0) - x) / dx : Infinity;
  let nextZ = dz ? (row + Number(dz > 0) - z) / dz : Infinity;
  while (Math.min(nextX, nextZ) <= limit) {
    const at = Math.min(nextX, nextZ);
    if (at === nextX) {
      col += sx;
      nextX += stepX;
    }
    if (at === nextZ) {
      row += sz;
      nextZ += stepZ;
    }
    if (blocked(cellAt(col, row))) return Math.max(0, at - 1e-10);
  }
  return limit;
}

function screened(covers: readonly Cover[] | undefined, x: number, z: number, dx: number, dz: number) {
  return covers?.length && clipDistance(x, z, dx, dz, 1, covers) <= 1;
}

type Crossfire = {
  enemies: readonly Enemy[];
  hit: (target: Enemy, damage: number, dx: number, dz: number, momentum: number) => void;
};

function entry(bolt: Body, at: Point, radius: number) {
  const x = at.x - bolt.x,
    z = at.z - bolt.z;
  const outside = x * x + z * z - radius * radius;
  if (outside <= 0) return 0;
  const along = x * bolt.dx + z * bolt.dz;
  const discriminant = along * along - outside;
  if (along < 0 || discriminant < 0) return Infinity;
  return along - Math.sqrt(discriminant);
}

function firstHull(
  bolt: Body,
  enemies: readonly Enemy[],
  moved: number,
  playerAt: number,
  blocked: Blocked,
  covers?: readonly Cover[],
) {
  const endX = bolt.x + bolt.dx * moved,
    endZ = bolt.z + bolt.dz * moved;
  const minX = Math.min(bolt.x, endX),
    maxX = Math.max(bolt.x, endX);
  const minZ = Math.min(bolt.z, endZ),
    maxZ = Math.max(bolt.z, endZ);
  let first: Enemy | undefined;
  let best = playerAt;
  for (let i = 0; i < enemies.length; i++) {
    const enemy = enemies[i];
    if (enemy.id === bolt.ownerId || enemy.hp <= 0) continue;
    if (enemy.kind !== 'clerk' && enemy.kind !== 'courier' && enemy.kind !== 'sludge') continue;
    const r = UNITS[enemy.kind].radius;
    if (enemy.x < minX - r || enemy.x > maxX + r || enemy.z < minZ - r || enemy.z > maxZ + r) continue;
    const contact = entry(bolt, enemy, r);
    if (contact > moved || contact > best) continue;
    if (contact === best && (!first || enemy.id >= first.id)) continue;
    const x = bolt.x + contact * bolt.dx;
    const z = bolt.z + contact * bolt.dz;
    if (openDistance(blocked, x, z, enemy.x - x, enemy.z - z, 1) < 1) continue;
    if (screened(covers, x, z, enemy.x - x, enemy.z - z)) continue;
    first = enemy;
    best = contact;
  }
  return first;
}

// Keep the hot footprint inside the expanding plume. The smoke tail is cosmetic.
export function flameRadius(at: number, scale = 1) {
  return scale * Math.min(0.52, 0.07 + Math.max(0, at - HAULER_NOZZLE) * 0.064);
}

function flameClash(
  jet: FlameJet,
  limit: number,
  lanes: readonly HoseLane[],
  blocked: Blocked,
  covers?: readonly Cover[],
) {
  // The actual swept hose lanes already stop at cover or a machine. Use them,
  // not the aim ray: empty water, a closed valve and occluded water can't help.
  if (!lanes.length || limit <= HAULER_NOZZLE) return;
  const count = Math.ceil((limit - HAULER_NOZZLE) * 12);
  for (let i = 0; i <= count; i++) {
    const at = HAULER_NOZZLE + ((limit - HAULER_NOZZLE) * i) / count;
    const x = jet.x + jet.dx * at;
    const z = jet.z + jet.dz * at;
    for (const lane of lanes) {
      const dx = lane.at.x - lane.from.x;
      const dz = lane.at.z - lane.from.z;
      const square = dx * dx + dz * dz;
      if (square < 1e-12) continue;
      // Co-flowing water doesn't push the stream back. A cross-stream hit does.
      if (dx * jet.dx + dz * jet.dz > 0.2 * Math.sqrt(square)) continue;
      const t = ((x - lane.from.x) * dx + (z - lane.from.z) * dz) / square;
      if (t < 0 || t > 1) continue;
      const wx = lane.from.x + dx * t;
      const wz = lane.from.z + dz * t;
      const gap = Math.hypot(wx - x, wz - z);
      if (gap > flameRadius(at, jet.scale) + lane.width * 0.5) continue;
      if (screened(covers, x, z, wx - x, wz - z)) continue;
      if (openDistance(blocked, x, z, wx - x, wz - z, 1) === 1) return at;
    }
  }
}

/** One committed telegraph at a time; bullets already in flight stay independently active. */
export class ThreatRack {
  constructor(private readonly crossfire?: Crossfire) {}

  readonly bolts: Body[] = [];
  covers?: readonly Cover[];
  intercept?: (bolt: ThreatBolt) => boolean;
  private readonly singleCover: Cover[] = [];
  flameJet?: FlameJet;
  private flameSource?: Point & { hp?: number };
  private flameOwner?: number;
  private flameHit = false;

  firingFlame(owner: number) {
    return this.flameOwner === owner;
  }

  ignite(
    source: Point & { hp?: number },
    dx: number,
    dz: number,
    height?: number,
    owner?: number,
    profile?: typeof MASK_FLAME,
  ) {
    this.flameJet = {
      x: source.x,
      z: source.z,
      dx,
      dz,
      length: 0,
      age: 0,
      height,
      ...profile,
      speed: HAULER.speed * (profile?.scale ?? 1),
      mass: HAULER.mass,
    };
    this.flameSource = source;
    this.flameOwner = owner;
    this.flameHit = false;
  }

  private clearFlame() {
    this.flameJet = undefined;
    this.flameSource = undefined;
    this.flameOwner = undefined;
  }

  private advanceFlame(
    dt: number,
    player: Point,
    blocked: Blocked,
    hit: Impact,
    lanes: readonly HoseLane[],
  ) {
    const jet = this.flameJet;
    const source = this.flameSource;
    if (!jet || !source) return;
    if ((source.hp ?? 1) <= 0 || jet.age + dt >= (jet.duration ?? HAULER_JET_SECONDS) - 1e-8) {
      this.clearFlame();
      return;
    }
    jet.age += dt;
    jet.x = source.x;
    jet.z = source.z;
    const range = HAULER.travel * (jet.scale ?? 1);
    const tip = Math.min(range, Math.max(jet.length, HAULER_NOZZLE) + dt * jet.speed);
    const terrain = openDistance(blocked, jet.x, jet.z, jet.dx, jet.dz, tip);
    const open = this.covers?.length
      ? Math.min(terrain, clipDistance(jet.x, jet.z, jet.dx, jet.dz, terrain, this.covers))
      : terrain;
    jet.clash = flameClash(jet, open, lanes, blocked, this.covers);
    jet.length = jet.clash === undefined ? open : Math.max(HAULER_NOZZLE, jet.clash - 0.14);
    if (this.flameHit || jet.length <= HAULER_NOZZLE) return;
    const px = player.x - jet.x;
    const pz = player.z - jet.z;
    const along = px * jet.dx + pz * jet.dz;
    const side = px * jet.dz - pz * jet.dx;
    const cross = Math.abs(side);
    if (
      along >= HAULER_NOZZLE &&
      along <= jet.length &&
      cross <= flameRadius(along, jet.scale) + 0.1 &&
      !blocked(cellAt(player.x, player.z)) &&
      !screened(
        this.covers,
        jet.x + jet.dx * along,
        jet.z + jet.dz * along,
        jet.dz * side,
        -jet.dx * side,
      ) &&
      openDistance(
        blocked,
        jet.x + jet.dx * along,
        jet.z + jet.dz * along,
        jet.dz * Math.sign(side),
        -jet.dx * Math.sign(side),
        cross,
      ) === cross
    ) {
      this.flameHit = true;
      hit(HAULER.damage, jet.dx, jet.dz, impulse(jet.mass, jet.speed, 1));
    }
  }

  private readonly pool: Body[] = [];
  private owner: number | null = null;
  private recharge = 0;
  private guardTime = 0;
  private perfectUsed = false;
  perfectThisStep = false;
  private guardBudget = 0;
  private guardX = 0;
  private guardZ = 0;
  private readonly guardOrigin = { x: 0, z: 0 };
  private guardReach = 0;

  ready(lanes: number) {
    return this.owner === null && this.recharge <= 0 && this.bolts.length + lanes <= MAX_THREAT_BOLTS;
  }

  arm(owner: number, from: Point, at: Point, pattern: Pattern, blocked: Blocked): ThreatFan | undefined {
    if (!this.ready(pattern.offsets.length)) return;
    const fan: ThreatFan = {
      from: { x: from.x, z: from.z },
      heading: Math.atan2(at.z - from.z, at.x - from.x),
      duration: pattern.windup,
      rays: pattern.offsets.map(() => ({ dx: 0, dz: 0, length: 0 })),
    };
    this.track(fan, from, at, pattern, 0, 0, blocked);
    this.owner = owner;
    return fan;
  }

  track(
    fan: ThreatFan,
    from: Point,
    at: Point,
    pattern: Pattern,
    remaining: number,
    dt: number,
    blocked: Blocked,
  ) {
    const turnTime = Math.min(dt, remaining - THREAT_COMMIT);
    const aimX = at.x - from.x;
    const aimZ = at.z - from.z;
    if (turnTime > 0 && aimX * aimX + aimZ * aimZ > 0.01) {
      // Always take the short arc across the atan2 seam.
      let turn = Math.atan2(aimZ, aimX) - fan.heading;
      const full = 2 * Math.PI;
      if (turn > Math.PI) turn -= full;
      else if (turn < -Math.PI) turn += full;
      const limit = pattern.turnRate * turnTime;
      fan.heading += Math.max(-limit, Math.min(limit, turn));
      if (fan.heading > Math.PI) fan.heading -= full;
      else if (fan.heading < -Math.PI) fan.heading += full;
    }
    // A hit can drag the machine along the street even after its yaw has locked.
    // Reclip the same rails the shot will use from its actual position.
    fan.from.x = from.x;
    fan.from.z = from.z;
    for (const [i, ray] of fan.rays.entries()) {
      const angle = fan.heading + pattern.offsets[i];
      ray.dx = Math.cos(angle);
      ray.dz = Math.sin(angle);
      ray.length = openDistance(blocked, from.x, from.z, ray.dx, ray.dz, pattern.travel);
      if (this.covers?.length) {
        const cover = clipDistance(from.x, from.z, ray.dx, ray.dz, ray.length, this.covers);
        ray.length = Math.min(ray.length, cover);
      }
    }
  }

  fire(owner: number, fan: ThreatFan, pattern: Pattern, source: Point & { hp?: number } = fan.from) {
    if (owner !== this.owner) return;
    this.owner = null;
    this.recharge = pattern.recharge;
    if (pattern === HAULER) {
      const ray = fan.rays[0];
      if (ray.length > HAULER_NOZZLE) this.ignite(source, ray.dx, ray.dz, undefined, owner);
      return;
    }
    for (const ray of fan.rays) {
      if (ray.length <= 0 || this.bolts.length >= MAX_THREAT_BOLTS) continue;
      this.launch(
        owner,
        fan.from,
        ray.dx,
        ray.dz,
        pattern.travel,
        pattern.damage,
        pattern.speed,
        pattern.mass,
        pattern.crossfire,
      );
    }
  }

  private launch(
    owner: number,
    from: Point,
    dx: number,
    dz: number,
    range: number,
    damage: number,
    speed: number,
    mass: number,
    crossfire: boolean,
  ) {
    const body = this.pool.pop() ?? {
      x: 0,
      z: 0,
      dx: 0,
      dz: 0,
      speed: 0,
      mass: 0,
      damage: 0,
      remaining: 0,
      pass: 'new',
    };
    body.pass = 'new';
    body.returned = false;
    body.ownerId = owner;
    body.crossfire = crossfire;
    body.turn = undefined;
    body.travel = undefined;
    body.x = from.x;
    body.z = from.z;
    body.dx = dx;
    body.dz = dz;
    body.remaining = range;
    body.speed = speed;
    body.mass = mass;
    body.damage = damage;
    this.bolts.push(body);
    return body;
  }

  shoot(actor: Enemy, from: Point, to: Point, damage: number, speed: number, bank?: Point): void {
    if (this.bolts.length >= MAX_THREAT_BOLTS) return;
    const end = bank ?? to;
    const x = end.x - from.x,
      z = end.z - from.z;
    const distance = Math.hypot(x, z);
    if (!distance) return;
    const mass = actor.kind === 'A02' ? projectileMass(0.75, 14) : projectileMass(2, 16);
    const bolt = this.launch(
      actor.id,
      from,
      x / distance,
      z / distance,
      distance,
      damage,
      speed,
      mass,
      false,
    );
    if (!bank) return;

    // Both legs are fixed at launch, even when `to` is a moving actor.
    const dx = to.x - bank.x,
      dz = to.z - bank.z;
    const range = Math.hypot(dx, dz);
    if (range) bolt.turn = { dx: dx / range, dz: dz / range, range };
  }

  removeBolt(bolt: ThreatBolt): void {
    const index = this.bolts.indexOf(bolt as Body);
    if (index >= 0) this.recycle(index);
  }

  private recycle(index: number) {
    this.pool.push(this.bolts[index]);
    this.bolts[index] = this.bolts[this.bolts.length - 1];
    this.bolts.pop();
  }

  cancel(owner: number) {
    if (this.flameOwner === owner) this.clearFlame();
    if (owner !== this.owner) return;
    this.owner = null;
    this.recharge = 0.45;
  }

  clearNear(at: Point, radius: number) {
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const bolt = this.bolts[i];
      if (bolt.returned || Math.hypot(bolt.x - at.x, bolt.z - at.z) > radius) continue;
      this.bolts.splice(i, 1);
      this.pool.push(bolt);
    }
  }

  // The broader pressure wave doesn't widen the projectile parry.
  startCounterjet(ux: number, uz: number) {
    this.guardTime = GUARD_SECONDS;
    this.guardReach = 0;
    this.perfectUsed = this.perfectThisStep = false;
    this.guardBudget = 3;
    this.guardX = ux;
    this.guardZ = uz;
  }

  sweepCounterjet(dt: number, player: Point, blocked: Blocked, events: GameEvent[], returnJet = false) {
    this.perfectThisStep = false;
    if (this.guardTime <= 1e-8 || !this.guardBudget) return 0;
    const origin = this.guardOrigin;
    if (!this.guardReach) {
      origin.x = player.x;
      origin.z = player.z;
    }
    this.guardReach = Math.min(JET_RANGE, this.guardReach + dt * JET_SPEED);
    // Intercept at the start of this tick, before the bolts advance.
    const early = this.guardTime > GUARD_SECONDS - PERFECT_SECONDS + 1e-8;
    const before = this.guardBudget;
    this.guardTime -= dt;
    // Spend the single cast budget nearest first, regardless of pool ordering.
    while (this.guardBudget > 0) {
      let nearest = -1;
      let distance = this.guardReach;
      for (let i = 0; i < this.bolts.length; i++) {
        const bolt = this.bolts[i];
        if (bolt.returned) continue;
        const dx = bolt.x - origin.x;
        const dz = bolt.z - origin.z;
        if (dx * bolt.dx + dz * bolt.dz >= 0) continue;
        const d = Math.hypot(dx, dz);
        if (d > distance || dx * this.guardX + dz * this.guardZ < d * GUARD_COS) continue;
        if (openDistance(blocked, origin.x, origin.z, dx, dz, 1) < 1) continue;
        if (screened(this.covers, origin.x, origin.z, dx, dz)) continue;
        distance = d;
        nearest = i;
      }
      if (nearest < 0) break;
      if (early && !this.perfectUsed && distance <= 1.5) {
        this.perfectUsed = true;
        this.perfectThisStep = true;
      }
      const bolt = this.bolts[nearest];
      events.push({ kind: 'splash', at: { x: bolt.x, z: bolt.z }, strength: 1.1 });
      if (returnJet) {
        bolt.returned = true;
        bolt.turn = undefined;
        bolt.dx = -bolt.dx;
        bolt.dz = -bolt.dz;
        // A near-expired shot needs enough travel to reach its original source.
        bolt.remaining = Math.max(DOZER.travel, REPLICATOR.travel);
      } else {
        this.bolts.splice(nearest, 1);
        this.pool.push(bolt);
      }
      this.guardBudget--;
    }
    return before - this.guardBudget;
  }

  clear() {
    this.guardTime = 0;
    this.perfectUsed = this.perfectThisStep = false;
    this.clearFlame();
    this.pool.push(...this.bolts);
    this.bolts.length = 0;
    this.owner = null;
    this.recharge = 0;
  }

  private coverDistance(bolt: Body, requested: number, travel: number, elapsed: number) {
    if (!this.covers?.length) return Infinity;
    const duration = travel ? requested / travel : 0;
    const { x, z, dx, dz } = bolt;
    if (!elapsed) return clipDistance(x, z, dx, dz, requested, this.covers, 0, duration);

    // On the outgoing leg, subtract the motion already spent on the way to the bank.
    let first = Infinity;
    for (const cover of this.covers) {
      this.singleCover[0] = cover;
      const startX = x - elapsed * (cover.current.minX - cover.previous.minX);
      const startZ = z - elapsed * (cover.current.minZ - cover.previous.minZ);
      const at = clipDistance(startX, startZ, dx, dz, requested, this.singleCover, 0, duration);
      first = Math.min(first, at);
    }
    return first;
  }

  step(
    dt: number,
    player: Point,
    blocked: Blocked,
    hit: Impact,
    graze?: () => void,
    lanes: readonly HoseLane[] = [],
    returnHit?: (bolt: ThreatBolt, moved: number, damage: number) => boolean,
  ) {
    this.advanceFlame(dt, player, blocked, hit, lanes);
    this.recharge = Math.max(0, this.recharge - dt);
    for (let index = this.bolts.length - 1; index >= 0; index--) {
      const bolt = this.bolts[index];
      const travel = bolt.speed * dt;
      let left = travel;
      do {
        const requested = Math.min(bolt.remaining, left);
        const terrain = openDistance(blocked, bolt.x, bolt.z, bolt.dx, bolt.dz, requested);
        const elapsed = travel ? (travel - left) / travel : 0;
        const cover = this.coverDistance(bolt, requested, travel, elapsed);
        const moved = Math.min(terrain, cover);
        // Hull queries include their endpoint. Give solid cover the exact tie.
        const limit = cover <= terrain ? cover - 1e-10 : moved;
        if (this.intercept && limit >= 0) {
          bolt.travel = limit;
          const absorbed = this.intercept(bolt);
          if (this.bolts[index] !== bolt) break;
          if (absorbed) {
            this.recycle(index);
            break;
          }
        }
        const struck =
          limit >= 0 &&
          (bolt.returned
            ? returnHit?.(bolt, limit, bolt.damage)
            : this.passPlayer(bolt, limit, player, blocked, hit, graze));
        bolt.x += bolt.dx * moved;
        bolt.z += bolt.dz * moved;
        bolt.remaining -= moved;
        if (struck || cover <= requested || moved < requested) {
          this.recycle(index);
          break;
        }
        if (bolt.remaining > 1e-8) break;
        if (!bolt.turn || bolt.returned) {
          this.recycle(index);
          break;
        }

        bolt.dx = bolt.turn.dx;
        bolt.dz = bolt.turn.dz;
        bolt.remaining = bolt.turn.range;
        bolt.turn = undefined;
        left -= moved;
      } while (left > 1e-10);
    }
  }

  private passPlayer(
    bolt: Body,
    moved: number,
    player: Point,
    blocked: Blocked,
    hit: Impact,
    graze?: () => void,
  ) {
    const px = player.x - bolt.x;
    const pz = player.z - bolt.z;
    const projection = px * bolt.dx + pz * bolt.dz;
    const along = Math.max(0, Math.min(moved, projection));
    const hitX = bolt.x + along * bolt.dx;
    const hitZ = bolt.z + along * bolt.dz;
    const dx = player.x - hitX;
    const dz = player.z - hitZ;
    const separation = dx * dx + dz * dz;
    const struck =
      separation <= HIT_RADIUS * HIT_RADIUS &&
      openDistance(blocked, hitX, hitZ, dx, dz, 1) === 1 &&
      !screened(this.covers, hitX, hitZ, dx, dz);
    if (bolt.crossfire && this.crossfire) {
      const limit = struck ? entry(bolt, player, HIT_RADIUS) : Infinity;
      const victim = firstHull(bolt, this.crossfire.enemies, moved, limit, blocked, this.covers);
      if (victim) {
        this.crossfire.hit(victim, bolt.damage, bolt.dx, bolt.dz, impulse(bolt.mass, bolt.speed, 1));
        return true;
      }
    }
    if (struck) hit(bolt.damage, bolt.dx, bolt.dz, impulse(bolt.mass, bolt.speed, 1));
    // Wait until the closest pass: an approaching bolt can still score a direct hit.
    // A fast glide can carry the player behind the bolt between consecutive steps.
    else if (bolt.pass !== 'past' && moved > 0) {
      if (projection > moved) bolt.pass = 'approaching';
      else {
        if (
          graze &&
          (projection >= 0 || bolt.pass === 'approaching') &&
          separation > HIT_RADIUS * HIT_RADIUS &&
          separation <= GRAZE_RADIUS * GRAZE_RADIUS &&
          !screened(this.covers, hitX, hitZ, dx, dz) &&
          openDistance(blocked, hitX, hitZ, dx, dz, 1) === 1
        )
          graze();
        bolt.pass = 'past';
      }
    }
    return struck;
  }
}
