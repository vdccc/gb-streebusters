import { BottleFlights } from './bottle-flights';
import { FULL_RUST, RUST_HOLD, rustSlow, rustStrength } from './corrosion';
import { clipDistance } from './expansion/contacts';
import { HOSE_SPEED, projectileMass, type FlightPose } from './flight';
import type { Game } from './game';
import { CORROSION_SOFTEN } from './hardness';
import type { Point } from './model';
import { MASK_FLAME, openDistance, type ThreatRack } from './threats';
import { cellAt, distance, Flow, WIDTH } from './world';

const TAU = Math.PI * 2;
export const SLASH_ANGLE = 1.15;
export const YOKAI_SCALE = 1.2;
export const SLASH_REACH = 5.45;
export const THRUST_DISTANCE = 16;
export const THRUST_TRIGGER = THRUST_DISTANCE * 0.9;
export const DEMOLITION_TIME = 0.62;
export const THRUST_REACH = 5.25;
export const THRUST_HALF_WIDTH = 0.9;
export const SPIN_REACH = 11.5;
export const YOKAI_RADIUS = 1.35 * YOKAI_SCALE;
export const GUARD_ANGLE = 0.96;
const MASK_FORWARD = 1.05;
const DRAW_TIME = 1.55;
const COMBAT_SPEED = 1.15;
const COUNTER_SECONDS = 1.2;
const THRUST_TRAVEL = THRUST_DISTANCE - THRUST_REACH;
const attacks = {
  slash: { warning: 0.23, duration: 0.2, reach: SLASH_REACH, advance: 2.45 },
  thrust: { warning: 0.32, duration: 0.4, reach: THRUST_REACH, advance: THRUST_TRAVEL },
  spin: { warning: 0.85, duration: 0.85, reach: SPIN_REACH, advance: 0.85 },
  flame: {
    warning: 0.68,
    duration: MASK_FLAME.duration,
    reach: MASK_FORWARD * YOKAI_SCALE + MASK_FLAME.travel,
    advance: 0.8,
  },
};
type Attack = keyof typeof attacks;
// Rotate through usable attacks in each range band instead of always picking
// the first match. A change of range can change the next attack immediately.
const ARMORED_CLOSE: readonly Attack[] = ['slash', 'thrust'];
const BERSERK_CLOSE: readonly Attack[] = ['flame', 'slash', 'thrust'];
const MID: readonly Attack[] = ['thrust', 'slash'];
type Action = Attack | 'hunt' | 'guard' | 'draw' | 'recover';

const RUST_RANKS = 4;

function part(id: number, side: number, forward: number, radius: number, hp: number) {
  return {
    id,
    side: side * YOKAI_SCALE,
    forward: forward * YOKAI_SCALE,
    radius: radius * YOKAI_SCALE,
    hp,
    capacity: hp,
    x: 0,
    z: 0,
    flash: 0,
    wet: 0,
    corrosion: 0,
    rustHold: 0,
    rustStunned: false,
    rustRank: 0,
    stun: 0,
  };
}
export type YokaiPart = ReturnType<typeof part>;

function angleDelta(angle: number) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

/** A single articulated hull, never six independently navigating enemies. */
export class Yokai {
  readonly supplies = new BottleFlights();
  readonly parts;
  readonly targets: YokaiPart[];
  x = 0;
  z = -5;
  yaw = 0;
  age = 0;
  action: Action = 'hunt';
  winding = false;
  progress = 0;
  parry = 0;
  drop?: Point & { yaw: number; age: number };
  readonly deflection = { x: 0, z: 0, dx: 0, dz: 0, length: 0, mass: 0, speed: 0 };
  // Attack warnings and collision share this locked heading and clipped travel.
  reach = 0;
  treadDistance = 0;
  crawlPhase = 0;
  crawlPull = 0;
  get swordLift() {
    return Math.min(1, this.crawlPhase / 0.4);
  }

  get swordReach() {
    return 1.8 * (this.swordLift - this.crawlPull);
  }

  /** Normalized oxidation of the breakaway case, driving its visible crust. */
  get rust() {
    return Math.min(1, this.parts.body.corrosion / FULL_RUST);
  }

  set rust(value: number) {
    this.parts.body.corrosion = Math.min(1, Math.max(0, value)) * FULL_RUST;
  }

  /** Strongest active corrosion slow among the live parts, 0..0.48. */
  get actionSlow() {
    let slow = 0;
    for (const item of Object.values(this.parts)) {
      if (item.hp <= 0) continue;
      const strength = Math.min(1, Math.max(0, rustStrength(item.corrosion)));
      if (strength <= 0) continue;
      const rank = Math.min(
        RUST_RANKS,
        Math.max(1, Math.floor(item.rustRank || this.game.survivors.rank.rust || 1)),
      );
      slow = Math.max(slow, rustSlow(rank) * strength);
    }
    return slow;
  }

  get stunned() {
    return Object.values(this.parts).some((item) => item.hp > 0 && item.stun > 0);
  }

  private advanceBy = 0;
  private travelled = 0;
  private elapsed = 0;
  private duration = 1.15;
  private hit = false;
  private spinTurn = 0;
  private comboCut = 0;

  get backhand() {
    return this.comboCut === 2;
  }
  private guardContact = false;
  private strainedGuard = false;
  counterCharge = 0;
  countering = false;
  private lastAttack?: Attack;
  private flames = 0;
  private longThrust = false;
  private readonly path = new Flow();
  private pathCell = -1;
  private reroute = 0;

  constructor(private readonly game: Game) {
    const scale = game.short ? 0.72 : 1;
    this.parts = {
      arm: part(1, 1.35, 1, 0.54, Math.round(160 * scale)),
      mask: part(2, 0, MASK_FORWARD, 0.66, Math.round(180 * scale)),
      left: part(3, -1.18, -0.28, 0.63, Math.round(85 * scale)),
      right: part(4, 1.18, -0.28, 0.63, Math.round(85 * scale)),
      body: part(5, 0, -0.48, 0.94, Math.round(275 * scale)),
      core: part(6, 0, -0.48, 0.94, Math.round(325 * scale)),
    };
    const { arm, left, right, body } = this.parts;
    this.targets = [arm, left, right, body];
    // Existing walls survive the last wave. Find the nearest clear 3×3 apron.
    let best = Infinity;
    for (const tile of game.map.tiles) {
      const d = tile.x ** 2 + (tile.z + 5) ** 2;
      if (d >= best || !this.fits(tile.x, tile.z)) continue;
      this.x = tile.x;
      this.z = tile.z;
      best = d;
    }
    this.pose();
  }

  get berserk() {
    return this.parts.body.hp === 0;
  }

  get guarding() {
    return this.action === 'hunt' || this.action === 'guard';
  }

  get bladeAngle() {
    if (this.action === 'spin') return Math.PI / 2 - TAU * (this.spinTurn + this.progress);
    return SLASH_ANGLE * (1 - 2 * this.progress) * (this.backhand ? -1 : 1);
  }

  private get tracks() {
    return Number(this.parts.left.hp > 0) + Number(this.parts.right.hp > 0);
  }

  private pose() {
    const spin = this.action === 'spin' && !this.winding ? TAU * this.progress : 0;
    for (const target of this.targets) {
      const yaw = target === this.parts.left || target === this.parts.right ? this.yaw : this.yaw - spin;
      const sx = Math.sin(yaw),
        cz = Math.cos(yaw);
      target.x = this.x + target.side * cz + target.forward * sx;
      target.z = this.z - target.side * sx + target.forward * cz;
    }
  }

  private readonly fixed = (index: number) =>
    !this.game.map.tiles[index] || this.game.map.tiles[index].solid;

  private fits(x: number, z: number) {
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        if (this.fixed(cellAt(x + i * YOKAI_SCALE, z + j * YOKAI_SCALE))) return false;
      }
    }
    return true;
  }

  private readonly tooNarrow = (index: number) => {
    const tile = this.game.map.tiles[index];
    return !this.fits(tile.x, tile.z);
  };

  private blockedThrustGoal = -1;

  private detour() {
    const { player, map } = this.game;
    const goal = cellAt(player.x, player.z);
    if (this.pathCell !== goal || this.reroute <= 0) {
      this.pathCell = goal;
      this.reroute = 0.45;
      this.path.clear();
      // A player can stand closer to a wall than either track can travel.
      for (let i = -2; i <= 2; i++) {
        for (let j = -2; j <= 2; j++) {
          const index = goal + i * WIDTH + j;
          if (map.tiles[index] && !this.tooNarrow(index)) this.path.seed(index);
        }
      }
      this.path.fill(this.tooNarrow);
    }
    const start = cellAt(this.x, this.z);
    let next = this.path.next(start);
    const stride = next - start;
    // Target the end of this straight run, not a series of one-tile lunges.
    while (stride && this.path.next(next) - next === stride) next += stride;
    return map.tiles[next];
  }

  private enter(action: Action, duration: number, winding = false) {
    if (action !== 'slash') this.comboCut = 0;
    this.countering = false;
    this.longThrust = false;
    this.crawlPhase = this.crawlPull = 0;
    this.counterCharge = 0;
    this.action = action;
    this.duration = duration;
    // Carry the penalty through both follow-up cuts of a berserk counter.
    if (action === 'recover' && this.strainedGuard) this.duration += 0.8;
    if (action === 'recover' || action === 'draw') this.strainedGuard = false;
    this.winding = winding;
    this.progress = this.elapsed = 0;
    this.hit = false;
  }

  private breakCase() {
    const dx = Math.sin(this.yaw),
      dz = Math.cos(this.yaw);
    this.drop = {
      x: this.x + YOKAI_SCALE * (1.35 * dz + 1.72 * dx),
      z: this.z + YOKAI_SCALE * (1.72 * dz - 1.35 * dx),
      yaw: this.yaw - 1.4,
      age: 0,
    };
    this.parry = 0;
    this.lastAttack = undefined;
    this.enter('draw', DRAW_TIME);
    this.pose();
  }

  damage(
    target: YokaiPart,
    amount: number,
    exposure = 0,
    observe: Game['observe'] | null = this.game.observe,
  ) {
    if (target.hp <= 0 || amount <= 0 || this.action === 'draw') return;
    if (!this.berserk && (target === this.parts.core || target === this.parts.mask)) return;
    target.flash = 0.1;
    target.wet = 1;
    if (exposure > 0) {
      target.corrosion = Math.min(FULL_RUST, target.corrosion + exposure);
      target.rustHold = RUST_HOLD;
      target.rustRank = Math.min(
        RUST_RANKS,
        Math.max(1, Math.floor(this.game.survivors.rank.rust || 1)),
      );
      if (target === this.parts.body && target.corrosion >= FULL_RUST - 1e-8) amount = target.hp;
    } else if (target.corrosion > 0) {
      amount *= 1 + CORROSION_SOFTEN * Math.min(1, Math.max(0, rustStrength(target.corrosion)));
    }
    const before = target.hp;
    target.hp = Math.max(0, target.hp - amount);
    observe?.impact(this.game.player.nozzle, 'yokaiPart', target.id, before, target.hp, amount);
    if (target.hp > 0) return;
    this.game.signal('crash', target);
    this.game.signal('splash', target, 1.4);
    if (target === this.parts.body) this.breakCase();
    if (target === this.parts.arm) {
      this.parry = 0;
      if (this.action === 'guard') this.enter('recover', 0.95);
    }
    if (target === this.parts.mask && this.action === 'flame') this.enter('recover', 0.95);
  }

  /** A raised blade turns frontal jets aside, never water from behind the guard. */
  deflect(
    origin: Point,
    x: number,
    z: number,
    ux: number,
    uz: number,
    railgun = false,
    incoming?: Pick<FlightPose, 'mass' | 'speed'>,
  ) {
    if (this.countering) return true;
    // A rail impact can interrupt a windup, not an active strike or recovery.
    if (!this.guarding && !(railgun && this.winding)) return false;
    const dx = Math.sin(this.yaw),
      dz = Math.cos(this.yaw);
    const front = (origin.x - this.x) * dx + (origin.z - this.z) * dz;
    if (front < Math.cos(GUARD_ANGLE) * distance(this, origin)) return false;
    this.guardContact = true;
    this.strainedGuard = this.parts.arm.hp <= 0;
    if (this.action !== 'guard') this.enter('guard', 0.56);
    if (railgun) this.counterCharge = 1;
    const out = this.deflection;
    if (this.parry <= 0) {
      this.game.signal('clack', this);
      out.length = 0;
    }
    this.parry = 0.18;
    const side = ux * dz - uz * dx > 0 ? 1 : -1;
    const turnX = 0.6 * dx + side * 0.8 * dz;
    const turnZ = 0.6 * dz - side * 0.8 * dx;
    if (turnX * out.dx + turnZ * out.dz < 0 || Math.hypot(out.x - x, out.z - z) > 1) out.length = 0;
    out.x = x;
    out.z = z;
    out.dx = turnX;
    out.dz = turnZ;
    out.mass = incoming?.mass ?? projectileMass(1, HOSE_SPEED);
    out.speed = incoming?.speed ?? HOSE_SPEED;
    return true;
  }

  private travelLimit(max: number) {
    const dx = Math.sin(this.yaw),
      dz = Math.cos(this.yaw);
    let length = 0;
    for (let d = 0.1; d <= max + 1e-8; d += 0.1) {
      if (!this.fits(this.x + dx * d, this.z + dz * d)) break;
      length = d;
    }
    if (length < max && max - length < 0.1 && this.fits(this.x + dx * max, this.z + dz * max))
      return max;
    return length;
  }

  private prepare(attack: Attack, reach: number, advance = 0) {
    this.spinTurn = 0;
    this.lastAttack = attack;
    this.reach = reach;
    this.advanceBy = advance;
    this.travelled = 0;
    this.enter(attack, attacks[attack].warning, true);
    this.game.signal('hoist', this);
  }

  private aimAt(target: Point, dt: number) {
    const bearing = Math.atan2(target.x - this.x, target.z - this.z);
    const delta = angleDelta(bearing - this.yaw);
    const turn = (this.berserk ? 3 : 2.1) * dt;
    this.yaw += Math.max(-turn, Math.min(turn, delta));
    return Math.abs(angleDelta(bearing - this.yaw));
  }

  private pursue(gap: number, dt: number) {
    const far = Math.min(1, Math.max(0, (gap - THRUST_TRIGGER) / 10));
    let step = this.tracks * (0.48 + 3.12 * far) * dt;
    if (!this.tracks) {
      // Lift and replant, then pull the hull past a stationary sword tip.
      const phase = this.crawlPhase + dt * (0.8 + 0.9 * far);
      this.crawlPhase = phase % 1;
      const pull = Math.max(0, (this.crawlPhase - 0.4) / 0.6);
      step = 1.8 * (Math.floor(phase) + pull - this.crawlPull);
      this.crawlPull = pull;
      if (step <= 0) return;
    }
    if (this.fits(this.x + Math.sin(this.yaw) * step, this.z + Math.cos(this.yaw) * step))
      this.drive(step);
    else this.blockedThrustGoal = cellAt(this.game.player.x, this.game.player.z);
  }

  private hunt(dt: number) {
    const { player } = this.game;
    const gap = distance(this, player);
    const ux = (player.x - this.x) / gap,
      uz = (player.z - this.z) / gap;
    const clear = openDistance(this.fixed, this.x, this.z, ux, uz, gap) === gap;
    const retryRange = this.flames >= 3 ? THRUST_REACH : THRUST_TRIGGER;
    if (gap <= retryRange || this.blockedThrustGoal !== cellAt(player.x, player.z))
      this.blockedThrustGoal = -1;
    const direct = clear && this.blockedThrustGoal < 0;
    const goal = direct ? player : this.detour();
    const error = this.aimAt(goal, dt);
    const range = this.berserk ? attacks.flame.reach : THRUST_TRIGGER;
    if (!direct || gap > range + 1e-8) {
      if (this.action === 'guard' && this.progress >= 1) return this.enter('recover', 0.8);
      if (this.action === 'hunt' && error < 0.14 && this.age > DEMOLITION_TIME) this.pursue(gap, dt);
      return;
    }
    this.crawlPhase = this.crawlPull = 0;
    if (this.progress < 1) return;
    if (this.flames >= 3) {
      if (error <= 0.13) this.longStrike(gap);
      return;
    }
    if (gap <= SPIN_REACH && error > SLASH_ANGLE) {
      return this.prepare('spin', SPIN_REACH);
    }
    if (error > 0.13) return;
    // Commit along the actual sight line. A small angular error at the end of
    // a thrust used to put a stationary mech outside the narrow warning lane.
    this.yaw = Math.atan2(goal.x - this.x, goal.z - this.z);
    if (gap > THRUST_TRIGGER + 1e-8) return this.longStrike(gap);
    if (!this.chooseStrike(gap) && this.action === 'guard') this.enter('recover', 0.8);
  }

  private longStrike(gap: number) {
    const mask = this.parts.mask.hp > 0 && this.flames < 3;
    const preferFire =
      mask && (!this.tracks || (this.lastAttack !== 'flame' && this.game.random() < 1 / 3));
    if (!preferFire) {
      const travel = this.travelLimit(gap - this.thrustClearance);
      if (travel + THRUST_REACH >= gap) {
        this.prepare('thrust', THRUST_REACH, travel);
        this.longThrust = true;
        this.duration = attacks.flame.warning;
        return;
      }
    }
    if (mask) this.prepare('flame', attacks.flame.reach);
    else this.blockedThrustGoal = cellAt(this.game.player.x, this.game.player.z);
  }

  private chooseStrike(gap: number) {
    if (
      gap > SLASH_REACH &&
      this.berserk &&
      this.parts.mask.hp &&
      this.lastAttack !== 'flame' &&
      this.game.random() < 1 / 3
    )
      return this.tryStrike('flame', gap);
    const close = this.berserk ? BERSERK_CLOSE : ARMORED_CLOSE;
    const moves = gap <= SLASH_REACH ? close : MID;
    const start = this.lastAttack ? moves.indexOf(this.lastAttack) + 1 : 0;
    for (let i = 0; i < moves.length; i++) {
      const attack = moves[(start + i) % moves.length];
      if (this.tryStrike(attack, gap)) return true;
    }
    return false;
  }

  private get thrustClearance() {
    // Leave room for both follow-up dashes while keeping the stab in reach.
    return this.berserk ? 4.8 : 1.95;
  }

  private tryStrike(attack: Attack, gap: number) {
    if (attack === 'flame' && (!this.berserk || !this.parts.mask.hp || gap < 2.4)) return false;
    const { reach, advance } = attacks[attack];
    const clearance = attack === 'thrust' ? this.thrustClearance : attack === 'slash' ? 1.5 : 1.95;
    const travel = this.travelLimit(Math.min(advance, gap - clearance));
    // A clipped thrust can still advance up to the obstacle.
    if (reach + travel + 1e-8 < gap && (attack !== 'thrust' || travel < 0.25)) return false;
    this.prepare(attack, reach, travel);
    return true;
  }

  private drive(distance: number) {
    const x = this.x + Math.sin(this.yaw) * distance;
    const z = this.z + Math.cos(this.yaw) * distance;
    if (Math.hypot(x - this.game.player.x, z - this.game.player.z) <= YOKAI_RADIUS) return false;
    this.x = x;
    this.z = z;
    this.treadDistance += distance;
    const radius = 1.5 * YOKAI_SCALE;
    this.game.scenery.impact(this, radius + 0.5, Infinity);
    for (let i = this.game.deployables.length - 1; i >= 0; i--) {
      const item = this.game.deployables[i];
      if (Math.hypot(x - item.x, z - item.z) < radius + 0.5) this.game.damageBuild(item, item.hp);
    }
    return true;
  }

  // Front-load the tread stroke so the weight arrives with the blade, then plant.
  get extension() {
    const t = Math.min(1, this.progress / (this.action === 'slash' ? 0.48 : 0.54));
    return t * t * (3 - 2 * t);
  }

  get thrustTip() {
    return 3 + (THRUST_REACH - 3) * this.extension;
  }

  get remainingLunge() {
    return this.advanceBy - this.travelled;
  }

  private roll(attack: Attack) {
    // Creep into the marked attack without shifting its far edge or retargeting.
    const lead = attack === 'slash' && !this.comboCut ? 0.18 : attack === 'thrust' ? 0.32 : 1;
    this.lunge(this.progress * lead);
  }

  private lunge(fraction: number) {
    const target = this.advanceBy * fraction;
    const step = target - this.travelled;
    if (step <= 0) return;
    if (
      !this.fits(this.x + Math.sin(this.yaw) * step, this.z + Math.cos(this.yaw) * step) ||
      !this.drive(step)
    )
      this.advanceBy = this.travelled;
    else this.travelled = target;
  }

  private stab(hurt: (damage: number) => void) {
    if (this.hit || this.progress < 0.2 || this.progress > 0.7) return;
    const { player, blocked } = this.game;
    const dx = player.x - this.x,
      dz = player.z - this.z;
    const ux = Math.sin(this.yaw),
      uz = Math.cos(this.yaw);
    const along = dx * ux + dz * uz;
    if (along < 0 || along > this.thrustTip + 1e-8) return;
    if (Math.abs(dx * uz - dz * ux) > THRUST_HALF_WIDTH) return;
    if (openDistance(blocked, this.x, this.z, ux, uz, along) < along) return;
    this.hit = true;
    hurt(this.parts.arm.hp ? 18 : 9);
  }

  private cut(dt: number, hurt: (damage: number) => void) {
    const { player, blocked } = this.game;
    const gap = distance(this, player);
    if (this.hit || gap > this.reach) return;
    const bearing = Math.atan2(player.x - this.x, player.z - this.z);
    const spin = this.action === 'spin';
    const arc = spin ? TAU : 2 * SLASH_ANGLE;
    const relative = angleDelta(bearing - this.yaw);
    if (!spin && Math.abs(relative) > SLASH_ANGLE) return;
    const swept = (arc * dt) / this.duration;
    const middle = this.bladeAngle + (this.backhand ? -swept : swept) / 2;
    if (Math.abs(angleDelta(relative - middle)) > swept / 2 + 0.19) return;
    if (openDistance(blocked, this.x, this.z, Math.sin(bearing), Math.cos(bearing), gap) < gap) return;
    this.hit = true;
    hurt((spin ? 22 : 15) * (this.parts.arm.hp > 0 ? 1 : 0.5));
  }

  private execute(attack: Attack, threats: ThreatRack) {
    this.advanceBy = this.remainingLunge;
    this.travelled = 0;
    this.flames = attack === 'flame' ? this.flames + 1 : 0;
    this.enter(attack, this.comboCut ? 0.32 : attacks[attack].duration);
    if (attack === 'flame') {
      threats.ignite(
        this.parts.mask,
        Math.sin(this.yaw),
        Math.cos(this.yaw),
        1.77 * YOKAI_SCALE,
        undefined,
        MASK_FLAME,
      );
      this.game.signal('volley', this.parts.mask);
    } else this.game.signal('skid', this);
  }

  private followPlayer(dt: number, response: number, speed: number) {
    const { player } = this.game;
    const bearing = Math.atan2(player.x - this.x, player.z - this.z);
    const delta = angleDelta(bearing - this.yaw) * -Math.expm1(-response * dt);
    this.yaw += Math.max(-speed * dt, Math.min(speed * dt, delta));
  }

  steerFlame(dt: number, threats: ThreatRack) {
    const jet = threats.flameJet;
    if (!jet || this.action !== 'flame' || this.winding) return;
    this.followPlayer(dt, 3, 1.25);
    jet.dx = Math.sin(this.yaw);
    jet.dz = Math.cos(this.yaw);
    this.pose();
  }

  private counter(dt: number, threats: ThreatRack) {
    const { player } = this.game;
    this.aimAt(player, dt * COMBAT_SPEED);
    // Charge for the entire held parry, including gaps between taps.
    this.counterCharge += dt / COUNTER_SECONDS;
    if (this.counterCharge < 1 - 1e-8) return;

    this.yaw = Math.atan2(player.x - this.x, player.z - this.z);
    this.lastAttack = 'thrust';
    this.reach = THRUST_REACH;
    const travel = Math.min(THRUST_TRAVEL, distance(this, player) - this.thrustClearance);
    this.advanceBy = this.travelLimit(travel);
    this.travelled = 0;
    this.execute('thrust', threats);
    this.countering = true;
  }

  private tickStatus(dt: number) {
    let stunned = false;
    for (const item of Object.values(this.parts)) {
      if (item.hp <= 0) {
        item.stun = 0;
        continue;
      }
      if (item.stun > 0) {
        stunned = true;
        item.stun = item.stun <= dt + 1e-6 ? 0 : item.stun - dt;
      }
      if (item.rustHold > 0) item.rustHold = Math.max(0, item.rustHold - dt);
      else if (item.corrosion > 0 && !(item === this.parts.body && this.berserk)) {
        item.corrosion = Math.max(0, item.corrosion - dt);
        if (!item.corrosion) item.rustStunned = false;
      }
    }
    return stunned;
  }

  step(dt: number, threats: ThreatRack, hurt: (damage: number) => void, spraying: boolean) {
    this.age += dt;
    this.supplies.step(this.game, this, dt);
    const stunned = this.tickStatus(dt);
    this.reroute -= dt;
    this.parry = Math.max(0, this.parry - dt);
    if (this.parry > 0) {
      const out = this.deflection;
      const reach = Math.min(2.8, out.length + dt * out.speed);
      const open = openDistance(this.game.blocked, out.x, out.z, out.dx, out.dz, reach);
      const cover = clipDistance(out.x, out.z, out.dx, out.dz, open, this.game.covers);
      out.length = Math.min(open, cover);
    }
    if (this.drop) this.drop.age += dt;
    for (const part of this.targets) {
      part.flash = Math.max(0, part.flash - dt);
      part.wet = Math.max(0, part.wet - dt);
    }
    if (stunned) {
      this.counterCharge = 0;
      this.guardContact = false;
      this.pose();
      return;
    }
    // The mask jet and sword exchange share real-time clocks with their effects.
    const actionDt = dt * (1 - this.actionSlow);
    const realtime = this.action === 'draw' || (this.action === 'flame' && !this.winding);
    const combatDt = realtime ? actionDt : actionDt * COMBAT_SPEED;
    this.elapsed += combatDt;
    this.progress = Math.min(1, (this.elapsed + 1e-8) / this.duration);
    const { player } = this.game;
    // A closed hammer valve isn't a release of the trigger. Keep the guard
    // steady between beats and let the player actually flank the blade.
    const betweenBeats = spraying && player.nozzle === 'hammer' && !player.spraying;
    const holding = this.guardContact || this.parry > 0 || betweenBeats;
    if (this.action === 'guard' && holding) this.counter(actionDt, threats);
    else if (this.action === 'guard' && this.strainedGuard) this.enter('recover', 0.8);
    else {
      this.counterCharge = 0;
      this.advance(combatDt, threats, hurt);
    }
    this.guardContact = false;
    this.pose();
  }

  private advance(dt: number, threats: ThreatRack, hurt: (damage: number) => void) {
    if (!this.parts.core.hp) return;
    const action = this.action;
    if (action === 'hunt' || action === 'guard') return this.hunt(dt);
    if (action === 'draw' || action === 'recover') {
      if (this.progress < 1) return;
      if (action === 'draw') {
        this.targets[this.targets.length - 1] = this.parts.mask;
        this.targets.push(this.parts.core);
        this.game.signal('latch', this);
      }
      this.enter('hunt', this.berserk ? 0.42 : 0.65);
      return;
    }
    // Retarget only after the stab's hit window, then again through the blade reversal.
    const endingThrust = this.berserk && action === 'thrust' && !this.winding && this.progress > 0.7;
    const reversing = this.comboCut === 1 && this.progress >= 0.55;
    if (endingThrust || reversing || (this.comboCut && this.winding)) this.followPlayer(dt, 16, 20);
    if (this.winding) {
      // At most ~9 degrees of correction, then commit before the dash.
      if (this.longThrust && this.progress <= 0.5) this.followPlayer(dt, 3, 0.45);
      this.roll(action);
      if (this.progress >= 1) this.execute(action, threats);
      return;
    }
    switch (action) {
      case 'thrust':
        this.lunge(this.extension);
        this.stab(hurt);
        break;
      case 'slash':
      case 'spin':
        if (action === 'slash') this.lunge(this.extension);
        this.cut(dt, hurt);
        break;
    }
    if (this.progress < 1) return;
    if ((this.berserk && action === 'thrust') || this.comboCut === 1) {
      this.comboCut++;
      this.lastAttack = 'slash';
      this.reach = SLASH_REACH;
      const room = Math.max(0, distance(this, this.game.player) - YOKAI_RADIUS - 0.1);
      this.advanceBy = this.travelLimit(Math.min(1.65, this.backhand ? room : room / 2));
      this.travelled = 0;
      this.enter('slash', 0.14, true);
      return;
    }
    if (action === 'spin' && this.spinTurn < 2) {
      this.spinTurn++;
      // Keep successive blade passes outside the mech's 0.55 s hurt window.
      this.enter('spin', this.spinTurn === 1 ? 0.74 : 0.66);
      return;
    }
    this.enter('recover', this.berserk ? 0.65 : 0.85);
  }
}
