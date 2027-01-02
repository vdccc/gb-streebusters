import type { Attribution } from './polygon/events';
import { DefenseFlights } from './defense-flights';
import { Splashes } from './splash';
import { SOAK_BURST_SECONDS, SOAK_DECAY_SECONDS, WET_REFRESH_SECONDS, soakSeconds } from './soak';
import type { WaspShot } from './survivors';
import { BEND_RATE, BEND_STEP, Cast, type Strand } from './hose-flight';
import { HOSE_SPEED, JET_SPEED, impulse, kickMech, projectileMass, type FlightPose } from './flight';
import { fixtureSteering } from './polygon/controllers';
import { isWater } from './nozzles';
import type { Pattern } from './expansion/behavior';
import type { Device } from './expansion/contracts';
import { LocalQueue, type LocalSeat } from './expansion/dispatch';
import { Hydrogenic } from './expansion/water-charges';
import { hullEntry } from './grid';
import { IntentBoard } from './expansion/intents';
import type { Status } from './expansion/contracts';
import type { Coupling } from './expansion/receiver';
import { applyHit, StrongestLanes } from './expansion/effects';
import type { CombatContext, Footprint } from './expansion/contracts';
import { clipDistance, clipSegment } from './expansion/contacts';
import { spawnConflict, type SpawnSpec } from './polygon/scenario';
import { DROP_COUNT, DROP_WARNING, landingSites } from './airdrop';
import { canal, districtRadius, rimDistance } from './island';
import {
  BEARINGS,
  bearingFor,
  LandingFleet,
  type Berth,
  type Cargo,
  type LandingCraft,
} from './landing';
import { ThreatRack, threatPattern } from './threats';
import { abrasionBonus } from './abrasion';
import {
  armorBypass,
  effectivePressure,
  enemyHardness,
  gatedCorrosionRate,
  hardnessDamageScale,
  hardnessShoveScale,
  type AttackProfile,
} from './hardness';
import { inCounterjet, jetDamage, JET_CORE, JET_RANGE, JET_SPOKES, JET_WIDTH } from './counterjet';
import {
  FULL_RUST,
  RUST_GATES,
  RUST_HOLD,
  RUST_STUN,
  rustSlow,
  rustStrength,
  isFullyRusted,
  GRIND_RATE,
  GRIND_WINDOW,
  GRIND_RAM_SPEED,
  ramFinisherTarget,
} from './corrosion';
import { CrowdGrid } from './crowd-grid';
import { callBudget } from './calls';
import { IMPACTS, MAX_ENEMIES, MELEE_REACH_SCALE, meleeWindup, UNITS } from './content';
import type { Game } from './game';
import type { YokaiPart } from './yokai';
import type { StreetProp } from './destruction';
import type {
  AirDrop,
  Deployable,
  Enemy,
  EnemyKind,
  Input,
  Objective,
  Point,
  ThreatBolt,
} from './model';
import { conductingCells } from './conduction';
import { ZapStream, ZAP_TICK_SECONDS, type ZapEffect, type ZapTarget, type ZapTickResult } from './zap';
import { cellAt, DEPTH, distance, Flow, frontage, NO_CELL, WIDTH } from './world';
import {
  HAMMER_INTERVAL,
  HAMMER_KICK,
  HAMMER_MODS,
  HAMMER_OPEN,
  HAMMER_SHOT_SHARE,
  ROTOR_CONVERGED_DAMAGE,
  compatible,
  HoseMotion,
  NOZZLES,
  ROTOR,
  rotorAngles,
  rotorPressure,
  rotorWidthGain,
  type HoseLane,
  type Mutator,
} from './nozzles';
import {
  CONDUCTOR_CAPACITOR_DRAIN,
  GLIDE_MAX_SPEED,
  GLIDE_MIN_SPEED,
  GLIDE_RAM_SPEED,
  RECOIL_LIMIT,
  WAKE_REACH,
} from './movement';

type WallContact = { axis?: 'x' | 'z'; stopped?: boolean; cells?: Set<number> };
const ROTOR_STEP = 0.125;
type Jet = FlightPose & {
  force: number;
  hit: Set<Hull>;
  blocked: number;
  cells: Set<number>;
  activation?: Attribution;
};
type Target =
  | { type: 'property'; index: number }
  | { type: 'build'; item: Deployable }
  | { type: 'prop'; prop: StreetProp }
  | { type: 'player' }
  | { type: 'area' }
  | { type: 'roll' }
  | { type: 'volley' };
type Aim = { at: Point; target?: Target; hold?: boolean };
type Unit = Enemy & {
  splashReady?: number;
  fixture?: SpawnSpec;
  tuning?: Game['rules']['enemy'][EnemyKind];
  redirected?: Point;
  strike?: number;
  vx: number;
  vz: number;
  rolled?: Set<number>;
  launchLeft?: number;
  launchSource?: number;
  impulseMoved?: boolean;
  travelX?: number;
  travelZ?: number;
  sprint?: { x: number; z: number; seconds: number };
  cooldown: number;
  waypoint: number;
  packed?: boolean;
  formationGoal?: number;
  windupDamage: number;
  spawnClock: number;
  offspring: number;
  replica: boolean;
  escort: boolean;
  pursuingPlayer: boolean;
  runningIn?: boolean;
  ramCooldown?: number;
  glideShoveCooldown?: number;
  directHit?: number;
  rustHold?: number;
  rustStunned?: boolean;
  ramFrom?: Point;
  target: Target | null;
};

type Hull = Unit | YokaiPart | Coupling;
type Round = NonNullable<Game['player']['rounds']>[number];
type SlugRound = Round & {
  slug?: boolean;
  hits?: Set<number | string>;
  momentum?: number;
  modifier?: Mutator;
  washWidth?: number;
  trickle?: boolean;
};
const HAMMER_MAX_HITS = 3;
const HAMMER_SLUG_SPEED = 24;
const HAMMER_MASS_DRAG = 0.35;
const HAMMER_HARDNESS_DRAG = 0.75;

function canBowl(unit: Unit) {
  return unit.kind === 'clerk' || unit.kind === 'courier' || unit.kind === 'sludge';
}

// Assign alternating wings and a centre file without consuming gameplay RNG.
const FILES = [0, -2, 2, -1, 1];
const MAX_REPLICAS = 8;
const MAX_OFFSPRING = 3;
const SPAWN_CLEARANCE = 4.3;
const HUNT_RANGE = 9.5;
// Keep marked attacks inside the range at which a unit notices the player.
const MARK_RANGE: Partial<Record<EnemyKind, number>> = {
  drone: 7,
  permit: 8,
  fund: 8.75,
  market: 9.25,
};
const LOSE_RANGE = 12.5;
const COURIER_BONUS_RANGE = 1.5;
const PERMIT_INTERRUPT = 23;
const MARKET_RECOVERY = 2.35;
const CONDEMNATION_THRESHOLD = 0.55;
const UTILITY_REACH = 1.45 * MELEE_REACH_SCALE;
const SPRINKLER_PULSES = [Infinity, 9, 7, 5] as const;
// Neighboring heads on the same lateral supply reduce one another's pressure.
const SUPPLY_OFFSETS = Array.from({ length: 25 }, (_, i) => ({
  x: (i % 5) - 2,
  z: Math.floor(i / 5) - 2,
})).filter(({ x, z }) => x * x + z * z > 0 && x * x + z * z <= 5);
const approachSound = { ship: 'foghorn', carrier: 'rotors', catapult: 'spring' } as const;
const releaseSound = { ship: 'landing-ramp', carrier: 'hoist', catapult: 'latch' } as const;
const RAMP_FILES = [
  [1, 0, 2],
  [0, 1, 2],
  [2, 0, 1],
] as const;
const ADJACENT = [-1, 1, -WIDTH, WIDTH];
const REPLICA_OFFSETS = [...ADJACENT, -WIDTH - 1, -WIDTH + 1, WIDTH - 1, WIDTH + 1];
export const BURST_LITERS = 19;
export const BURST_COOLDOWN = 1.25;
export const PULSE_LITERS = 8;
export const PULSE_SECONDS = 5;
export const PULSE_RADIUS = 2.7;
export const RELAY_RADIUS = 5.2;
// Hardness profiles for the two manual abilities. Pulse is a broad, high-pressure
// blast; Counterjet is a wide, momentum-led shove whose blast damage stays low.
const PULSE_IMPULSE = 7.3;
const PULSE_FORCE = 1.2;
const PULSE_PRESSURE = 3.75;
const COUNTERJET_SHOVE = 45;
const COUNTERJET_MOMENTUM = 12.5;
const COUNTERJET_PRESSURE = 1.2;
const ECHO_HOPS = 5;
const ECHO_RETAINED = 0.65;
const ECHO_STUN = 0.3;
const ECHO_SPEED = 10; // tiles/s; even five maximum-range hops finish before the fastest recharge.
type EchoFront = Point & {
  radius: number;
  reach: number;
  damage: number;
  hop: number;
  rank: number;
  lastId: number;
  blocked?: Set<number>;
};
const LIGHT_ECHO = [
  { radius: 2.4, damage: 12 },
  { radius: 3.2, damage: 22 },
  { radius: 4, damage: 36 },
];
const HEAVY_ECHO = [
  { radius: 3, damage: 18 },
  { radius: 4, damage: 34 },
  { radius: 5, damage: 52 },
];
const BOSS_ECHO = [
  { radius: 3.75, damage: 30 },
  { radius: 6, damage: 52 },
  { radius: 7.5, damage: 78 },
];

const GRAZE_SECONDS = 0.25;
const GRAZE_CAP = 1;

function isCondemnable(objective: Objective) {
  return objective.hp > 0 && objective.hp <= objective.capacity * CONDEMNATION_THRESHOLD;
}

const ROSTER: readonly { kind: EnemyKind; from: number; weight: number }[] = [
  { kind: 'clerk', from: 1, weight: 5 },
  { kind: 'sludge', from: 1, weight: 4 },
  { kind: 'dozer', from: 2, weight: 3 },
  { kind: 'inspector', from: 4, weight: 3 },
  { kind: 'drone', from: 5, weight: 2 },
  { kind: 'developer', from: 6, weight: 2 },
  { kind: 'replicator', from: 7, weight: 1 },
];

export class Fight {
  enemies: Unit[] = [];
  readonly airdrops: AirDrop[] = [];
  private incoming?: Map<Cargo, SpawnSpec>;
  private parachutes?: SpawnSpec[];
  readonly landings = new LandingFleet();
  readonly threats = new ThreatRack({
    enemies: this.enemies,
    hit: (enemy, damage, dx, dz, push) => {
      this.transfer(enemy as Unit, dx, dz, push);
      this.loseHp(enemy, damage, 'friendlyFire');
      this.game.signal('clack', enemy);
    },
  });
  private airdropClock = Infinity;
  private dropSerial = 0;
  private readonly glideContacts: { unit: Unit; forward: number; entry: number }[] = [];
  private readonly crowd = new CrowdGrid();
  private crowdClock = 0;
  private nextId = 0;
  private lastShooter = 0;
  private nextShooter?: Unit;
  private relay?: Deployable;
  private sprinklerClock = 0;
  readonly defenseFlights = new DefenseFlights();
  private readonly exposedUtilities: Deployable[] = [];
  private injectionClock = 0;
  private priorityClock = 0;
  private replicas = 0;
  private readonly pursuit = new Flow();
  private readonly condemnation = new Flow();
  private readonly utilities = new Flow();
  private hoseClock = 0;
  private zapStream?: ZapStream;
  private zapRange = NaN;
  private elapsed = 0;
  private roundDelay = 0;
  private rotorTime = 0;
  readonly flights: FlightPose[] = [];
  readonly splashes = new Splashes();
  private readonly airborne: Cast[] = [];
  private readonly spare: Cast[] = [];
  private readonly retired: Cast[] = [];
  private readonly jets: Jet[] = [];
  private serial = 0;
  private exposureTick = 0;
  private cast?: Cast;
  private activation?: Attribution;
  private readonly nextPoint = { x: 0, z: 0 };
  private readonly chordPool: HoseLane[] = [];
  private readonly lanePool: HoseLane[] = [];
  private readonly flameChords: HoseLane[] = [];
  private readonly nozzleMotion = new HoseMotion();
  readonly echoFronts: EchoFront[] = [];
  private readonly echoHits = new Set<number>();
  private readonly washedUnits = new StrongestLanes<Hull>();
  private readonly washedProps = new Set<number>();

  private activeContext?: CombatContext;
  private pattern?: Pattern;
  private laneIndex = 0;
  private scrubbed = NO_CELL;
  private readonly washedDevices = new StrongestLanes<Device>();
  private readonly lastSource = new Map<number, string>();
  private activations?: Map<string, Attribution>;

  private request(source: string, cost: number, reason?: string) {
    const observer = this.game.observe;
    if (!observer) return;
    const activation = observer.activate('mech', source, undefined, this.game.selectedSlot);
    observer.emit(activation, 'mech', { kind: 'action', result: 'requested', cost });
    observer.emit(activation, 'mech', {
      kind: 'action',
      result: reason ? 'rejected' : 'accepted',
      reason,
      cost,
    });
    if (!reason) (this.activations ??= new Map()).set(source, activation);
  }
  private readonly board = new IntentBoard();
  get locks() {
    return this.board.active;
  }
  private readonly local = new LocalQueue();
  private waveTick = 0;

  private readonly admitLocal = (seat: LocalSeat, at: Point) => {
    if (this.enemies.length >= this.groundCap || !this.board.canAdmit(seat.kind, this.enemies))
      return false;
    if (!this.safeSpawn(seat.kind, at, 0.9)) return false;
    this.spawn(seat.kind, at, false, seat.escort);
    const actor = this.enemies[this.enemies.length - 1];
    const state = this.context.status(actor);
    state.aim = seat.aim;
    state.property = seat.propertyIndex;
    if (seat.commitTick !== undefined)
      state.commitTick = this.game.combatTick - this.waveTick + seat.commitTick;
    return true;
  };

  get context(): CombatContext {
    const fight = this;
    if (this.activeContext) return this.activeContext;
    const game = this.game;
    const lights: Enemy[] = [];
    const statuses = new Map<number, Status>();
    return (this.activeContext = {
      game,
      get player() {
        return game.player;
      },
      get rules() {
        return game.rules;
      },
      get slot() {
        return game.selectedSlot;
      },
      get tick() {
        return game.combatTick;
      },
      get lights() {
        lights.length = 0;
        for (const unit of game.enemies)
          if (unit.hp > 0 && unit.escort && canBowl(unit)) lights.push(unit);
        return lights;
      },
      get bolts() {
        return game.threats;
      },
      observe: game.observe,
      modifiers: { walk: 1, drift: 1, recoil: 1, ram: 1, guard: 0, waspDisabled: false },
      statuses,
      devices: [],
      status(unit) {
        let state = statuses.get(unit.id);
        if (!state) statuses.set(unit.id, (state = {}));
        return state;
      },
      shoot: (...args) => this.threats.shoot(...args),
      removeBolt: (bolt) => {
        this.threats.removeBolt(bolt);
        game.signal('intercept', bolt);
      },
      hurt: (amount, source) => game.damageMech(amount, source),
      refund: (liters, source) => {
        const p = game.player;
        const before = p.water;
        p.water = Math.min(p.tank, before + liters);
        game.observe?.resource(source, 'water', before, p.water);
        return p.water - before;
      },
      dismiss: (unit) => {
        const index = this.enemies.findIndex((e) => e === unit);
        if (index >= 0) this.enemies.splice(index, 1);
        this.game.mechanics?.dismiss(unit);
        this.board.release(unit.id);
        statuses.delete(unit.id);
      },
      reserve: (lock) =>
        this.board.reserve(lock, {
          tick: game.combatTick,
          player: game.player,
          radius: 0.25,
          walkSpeed: game.rules.player.mech.speed,
          blocked: (x, z, r) =>
            game.blocked(cellAt(x - r, z - r)) ||
            game.blocked(cellAt(x + r, z + r)) ||
            game.blocked(cellAt(x - r, z + r)) ||
            game.blocked(cellAt(x + r, z - r)),
          refill: game.map.taps
            .filter((t) => t.active)
            .slice(0, 1)
            .map((t) => ({ from: t, to: game.map.start, radius: 1 })),
        }),
      release: (id) => this.board.release(id),
      units: this.enemies,
      get bossTargets() {
        return game.yokai?.targets ?? fight.exposedFaces();
      },
      covers: game.covers,
      clip: (from, to, radius = 0, motion = false) => {
        const d = distance(from, to);
        if (!d) return 0;
        const ux = (to.x - from.x) / d,
          uz = (to.z - from.z) / d;
        const fixed = this.trace(ux, uz, d, 0, 0, from, undefined, true);
        return game.covers.length
          ? Math.min(fixed, clipDistance(from.x, from.z, ux, uz, d, game.covers, radius, motion))
          : fixed;
      },
      visible: (from, to) => this.clearLane(from, to, distance(from, to)),
      spend: (cost, source) => {
        const valid = cost >= 0 && cost <= game.player.water;
        this.request(source, cost, valid ? undefined : 'unaffordable');
        const mechanics = game.mechanics;
        if (!valid) {
          if (mechanics?.water?.id === source) mechanics.unaffordable = true;
          return false;
        }
        if (mechanics?.water?.id === source) {
          mechanics.paid = true;
          mechanics.water.paidSlot = game.selectedSlot;
        }
        this.spend(cost, source);
        return true;
      },
      heal(target, amount) {
        if (target.hp <= 0) return 0;
        const restored = Math.min(target.capacity - target.hp, Math.max(0, amount));
        target.hp += restored;
        return restored;
      },
      hit: (
        target,
        damage,
        source,
        push = 0,
        from,
        direct = false,
        contact = direct,
        profile?: Partial<AttackProfile>,
      ) => {
        if ('maxHp' in target) {
          const sight = direct && game.mechanics?.mounted.get(source)?.paidSlot !== undefined;
          const gear = sight ? game.mechanics?.mounted.get('G16') : undefined;
          const power = gear?.handler.faceImpact?.(this.context, target, damage) ?? damage;
          return this.hitFace(target, power, source);
        }
        if ('forward' in target) {
          const boss = game.yokai;
          if (!boss || !boss.targets.includes(target)) return;
          const origin = from ?? game.player;
          const d = distance(origin, target);
          if (
            direct &&
            d &&
            boss.deflect(
              origin,
              target.x,
              target.z,
              (target.x - origin.x) / d,
              (target.z - origin.z) / d,
            )
          )
            return;
          applyHit(
            {
              kind: 'yokaiPart',
              id: target.id,
              poolId: target.id,
              geometry: target,
              owner: target,
              boss,
            },
            { source, amount: damage, direct },
            game.observe,
          );
          return;
        }
        if ('source' in target) {
          if (target.pushable) {
            const origin = from ?? game.player;
            const scale = push / Math.max(0.01, distance(origin, target));
            game.slide(
              target,
              (target.x - origin.x) * scale,
              (target.z - origin.z) * scale,
              target.radius,
            );
          } else
            applyHit(
              { kind: 'device', id: target.id, poolId: target.id, geometry: target, owner: target },
              { source, amount: damage },
              game.observe,
            );
          return;
        }
        const unit = this.enemies.find((u) => u === target);
        if (unit) {
          const slot = direct ? game.mechanics?.mounted.get(source)?.paidSlot : undefined;
          const inferred = this.sourceAttack(source, push);
          const attack = profile ? { ...inferred, ...profile } : inferred;
          this.soak(unit, damage, push, direct, from, 0, source, slot, true, contact, undefined, attack);
          if (unit.hp > 0 && damage > 0 && (direct || contact)) {
            const rust = game.survivors.rank.rust;
            const rate = gatedCorrosionRate(source, attack.width, attack.pressure, rust);
            this.corrode(unit, rate, 1 / 60, rust, false, false);
          }
        }
      },
      wet(target, exposure) {
        fight.douse(target, exposure);
      },
      move: (target, dx, dz, radius) => {
        if (!this.practice) game.slide(target, dx, dz, radius);
      },
      effect: (mark) => game.effects.push(mark),
      intent: (mark) => {
        game.intents.push(mark);
        game.observe?.emit(
          mark.source,
          mark.target ?? 'mech',
          { kind: 'intent', state: 'warn', duration: mark.duration },
          mark.id,
        );
      },
      signal: (kind, at, strength) => game.signal(kind, at, strength),
    });
  }

  private ageMarks(marks: Footprint[]) {
    let keep = 0;
    for (const mark of marks) if (--mark.remaining > 0) marks[keep++] = mark;
    marks.length = keep;
  }

  constructor(private readonly game: Game) {
    this.threats.covers = game.covers;
  }

  private loseHp(unit: Enemy, amount: number, source: string, attempted = amount, direct = false) {
    applyHit(
      { kind: 'unit', id: unit.id, poolId: unit.id, geometry: unit, owner: unit },
      {
        source: this.activation ?? this.activations?.get(source) ?? source,
        amount: attempted,
        applied: amount,
        direct,
        signed: true,
      },
      this.game.observe,
    );
  }

  private readonly boltHit = (damage: number) => this.hitPlayer(this.game.player, 0, damage);
  private readonly incomingHit = (damage: number, dx: number, dz: number, push: number) => {
    this.boltHit(damage);
    if (push) kickMech(this.game.player, dx, dz, push);
  };

  private readonly returnHit = (bolt: ThreatBolt, moved: number, damage: number) => {
    // Swept first contact, not enemy array order. The rack already clips travel to cover.
    let first: Unit | undefined;
    let nearest = moved;
    for (const unit of this.enemies) {
      if (unit.hp <= 0) continue;
      const x = unit.x - bolt.x;
      const z = unit.z - bolt.z;
      const radius = UNITS[unit.kind].radius + 0.13;
      const side = x * bolt.dz - z * bolt.dx;
      if (Math.abs(side) > radius) continue;
      const along = x * bolt.dx + z * bolt.dz;
      const half = Math.sqrt(radius * radius - side * side);
      const entry = Math.max(0, along - half);
      if (along + half < 0 || entry > nearest) continue;
      const at = { x: bolt.x + entry * bolt.dx, z: bolt.z + entry * bolt.dz };
      if (!this.clearLane(at, unit, radius)) continue;
      first = unit;
      nearest = entry;
    }
    if (!first) return false;
    this.soak(first, damage, 0, true, bolt, 0, 'returnJet');
    this.transfer(first, bolt.dx, bolt.dz, impulse(bolt.mass, bolt.speed, 1));
    this.game.signal('splash', first, 1.1);
    return true;
  };

  private grazeCredit = 0;
  private readonly nearMiss = () => {
    const { player } = this.game;
    if (!player.gliding || player.hp <= 0) return;
    if (!player.dodged && player.dashAge < 0.12) {
      player.dodged = true;
      player.dodgeFlash = 0.34;
      this.creditPulse(0.5);
      this.game.signal('dodge', player);
      this.game.mechanics?.mounted.get('G08')?.handler.dodge?.(this.context);
      return;
    }
    const saved = this.creditPulse(GRAZE_SECONDS);
    if (saved) this.game.signal('graze', player, saved);
  };

  private creditPulse(amount: number) {
    const { player } = this.game;
    if (player.hp <= 0 || player.pulseCooldown <= 0 || this.grazeCredit >= GRAZE_CAP) return 0;
    const saved = Math.min(amount, player.pulseCooldown, GRAZE_CAP - this.grazeCredit);
    this.grazeCredit += saved;
    player.pulseCooldown -= saved;
    return saved;
  }

  begin(duration: number, boss?: EnemyKind) {
    this.clear();
    const { short, wave, pressure } = this.game;
    this.landings.begin(this.game, duration, this.game.trialRandom?.director === 'fixed');
    const plan = this.game.dispatch;
    if (plan) {
      this.local.begin(plan);
      for (const trip of plan.trips) {
        const berth = this.game.map.berths[BEARINGS.indexOf(trip.bearing)];
        this.landings.schedule(berth, trip.cargo, trip.tick / 60, false, trip.minimumTick);
      }
      this.airdropClock = short ? 3.5 : 7;
      return;
    }
    if (wave >= 2) this.airdropClock = short ? 3.5 : 7;
    const openingBudget = 28 + (wave - 1) * 2;
    const baseBudget = Math.max(openingBudget, 12 * 1.31 ** (wave - 1));
    const scale = (1 + pressure * 0.045) * (short ? 0.27 : 1);
    let budget = this.game.call ? callBudget(wave, short) : Math.ceil(baseBudget * scale);
    const roster: EnemyKind[] = [];
    let dispatched = 0;
    while (budget > 0) {
      const available = ROSTER.filter(
        (r) => r.from <= wave && this.game.rules.enemy[r.kind].cost <= budget,
      );
      if (!available.length) break;
      let roll =
        (this.game.trialRandom?.draw('manifests', String(wave)) ?? this.game.random()) *
        available.reduce((sum, r) => sum + r.weight, 0);
      const drawn = available.find((r) => (roll -= r.weight) < 0) ?? available[0];
      roster.push(drawn.kind);
      // Dispatch a cheap escort alongside every fourth regular, starting in the opening pack.
      // Alternate player hunters with objective pressure; don't inflate the existing units' HP.
      dispatched++;
      if (dispatched % 4 === 2) roster.push(dispatched % 8 === 2 ? 'courier' : 'clerk');
      budget -= this.game.rules.enemy[drawn.kind].cost;
    }
    // Limit total Northbank cargo, not simultaneous enemies. Trim whole packs before
    // scheduling, leaving room for the boss, flyovers and replicas even at the finale.
    // One Call has its own smaller, linear budget.
    if (!this.game.call && wave >= 7) {
      const packs = short ? 10 + (wave - 7) : 33 + 2 * (wave - 7);
      if (roster.length > packs) roster.length = packs;
    }
    // Keep the old mixed roster as leaders; three light escorts make each dispatch a four-pack.
    // Bosses remain unique, and escorts are easy pressure-wash targets rather than HP sponges.
    const manifest: Cargo[] = [];
    for (let i = 0; i < roster.length; i++) {
      if (boss && i === (short ? 0 : Math.floor(roster.length * 0.4)))
        manifest.push({ kind: boss, escort: false });
      manifest.push(
        { kind: roster[i], escort: false },
        { kind: i % 3 === 0 ? 'courier' : 'clerk', escort: true },
        { kind: 'sludge', escort: true },
        { kind: i % 2 ? 'courier' : 'clerk', escort: true },
      );
    }
    if (!this.game.call && (wave === 4 || wave === 7 || wave === 9)) {
      const roller = manifest.find((seat) => seat.kind === 'dozer' && !seat.escort);
      if (roller) roller.roller = true;
    }
    const trips = Math.min(Math.ceil(roster.length / 2), Math.max(2, Math.floor(duration / 8)));
    const spacing = duration <= 11 ? 0.65 : (duration * 0.7) / trips;
    for (let trip = 0; trip < trips; trip++) {
      const berth = this.game.map.berths[BEARINGS.indexOf(bearingFor(wave, trip))];
      const count = Math.ceil(manifest.length / (trips - trip));
      this.landings.schedule(berth, manifest.splice(0, count), trip * spacing);
    }
  }

  cancelAirdrops() {
    for (const unit of this.enemies) if (unit.roll) this.endWindup(unit);
    for (const item of this.game.deployables) if (item.kind === 'cabinet') item.chargeCooldown = 0;
    this.zapStream = undefined;
    this.zapRange = NaN;
    this.game.player.perfectFlash = 0;
    this.relay = undefined;
    this.airdrops.length = 0;
    this.incoming?.clear();
    this.parachutes = undefined;
    this.airdropClock = Infinity;
  }

  clear() {
    this.practice = false;
    this.game.mechanics?.clear();
    this.lastSource.clear();
    this.game.effects.length = this.game.intents.length = this.game.covers.length = 0;
    this.cancelAirdrops();
    this.landings.clear();
    this.waveTick = 0;
    this.local.clear();
    this.board.clear();
    this.activeContext?.statuses.clear();

    this.threats.clear();
    this.clearFlights();
    this.clearEchoes();
    this.grazeCredit = 0;

    this.enemies.length = 0;
    this.crowdClock = 0;
    this.elapsed = 0;
    this.game.player.burstCooldown = 0;
    this.stopHose();
    this.rotorTime = 0;
    this.sprinklerClock = 0;
    this.exposedUtilities.length = 0;
    this.injectionClock = 0;
    this.priorityClock = 0;
    this.replicas = 0;
    this.pursuit.clear();
    this.condemnation.clear();
    this.utilities.clear();
  }

  step(dt: number, input: Input) {
    if (dt > 0) this.elapsed += dt;
    this.exposureTick++;
    this.threats.intercept = this.game.mechanics?.intercept;
    if (this.game.effects.length) this.ageMarks(this.game.effects);
    if (this.game.intents.length) this.ageMarks(this.game.intents);
    this.game.refreshRoutes();
    this.serviceAirdrops(dt);
    if (this.local.pending) this.local.step(this.waveTick, this.admitLocal);
    this.waveTick++;
    this.landings.step(dt, this.game.short, this.landingEvents);
    const p = this.game.player;
    if (this.echoFronts.length && dt > 0) this.advanceEchoes(dt);
    // An instant press opens its guard before this tick's incoming bolts can hit.
    const water = p.water;
    this.tools(dt, input.spray, input.pulse, input.burst);
    if (water > 0 && !p.water) this.lastDrop();
    const caught = this.threats.sweepCounterjet(
      dt,
      p,
      this.game.shotBlocked,
      this.game.events,
      this.game.survivors.returnJet,
    );
    const kit = this.game.survivors;
    if (caught && kit.capacitor) kit.capacitorCharge = Math.min(3, kit.capacitorCharge + caught);
    if (this.threats.perfectThisStep && this.creditPulse(0.5)) {
      p.perfectFlash = 0.36;
      this.game.signal('perfect', p);
    }
    this.game.yokai?.steerFlame(dt, this.threats);
    this.threats.step(
      dt,
      p,
      this.game.shotBlocked,
      this.incomingHit,
      this.nearMiss,
      this.flameChords,
      this.returnHit,
    );
    this.serviceDefenses(dt);

    if (this.game.yokai) {
      this.game.yokai.step(dt, this.threats, this.boltHit, input.spray);
      return;
    }
    this.moveLaunches(dt);
    this.crowdClock -= dt;
    if (this.crowdClock <= 0) {
      this.crowd.separate(this.enemies);
      this.crowdClock = 0.075;
    }
    this.refreshPriorityRoutes(dt);
    this.nextShooter = undefined;
    this.game.mechanics?.intents();
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const unit = this.enemies[i];
      if (unit.hp <= 0) continue;
      this.ageWet(unit, dt);
      if (unit.fixture?.controller === 'fixed') {
        unit.x = unit.fixture.position.x;
        unit.z = unit.fixture.position.z;
        unit.vx = unit.vz = 0;
      } else if (unit.fixture?.controller === 'passive') {
        this.game.slide(unit, unit.vx * dt, unit.vz * dt, UNITS[unit.kind].radius);
        unit.vx *= 1 - 6 * dt;
        unit.vz *= 1 - 6 * dt;
      } else this.moveUnit(unit, dt);
    }
    this.armNextVolley();
    // A Roller can hit an actor already moved this step. Settle the whole pack once.
    for (let i = this.enemies.length - 1; i >= 0; i--) if (this.enemies[i].hp <= 0) this.wreckUnit(i);
    if (
      this.game.wave > 10 &&
      !this.game.trial &&
      this.enemies.length &&
      !this.local.pending &&
      !this.airdrops.length &&
      !this.landings.pendingCargo &&
      !this.threats.bolts.length &&
      !this.context.devices.length &&
      this.enemies.every((unit) => unit.kind[0] === 'S')
    ) {
      for (let i = this.enemies.length - 1; i >= 0; i--) {
        const unit = this.enemies[i];
        if (this.context.status(unit).exit) this.context.dismiss(unit);
      }
    }
    this.transferMomentum();
  }

  private queueVolley(unit: Unit) {
    // Visit eligible IDs cyclically, independent of movement order and array swaps.
    const next = this.nextShooter;
    if (!next || next.hp <= 0) {
      this.nextShooter = unit;
      return;
    }
    const wrapped = unit.id <= this.lastShooter;
    const nextWrapped = next.id <= this.lastShooter;
    if (wrapped === nextWrapped ? unit.id < next.id : !wrapped) this.nextShooter = unit;
  }

  private armNextVolley() {
    const unit = this.nextShooter;
    if (!unit || unit.hp <= 0 || unit.stun) return;
    this.startWindup(unit, this.game.player, { type: 'volley' });
    if (unit.threat) this.lastShooter = unit.id;
  }

  private wreckUnit(i: number) {
    const unit = this.enemies[i];
    this.game.mechanics?.wreck(unit, this.lastSource.get(unit.id) ?? 'unknown');
    this.lastSource.delete(unit.id);
    if (unit.roll) this.endWindup(unit);
    this.threats.cancel(unit.id);
    if (this.game.wave >= 7 && !unit.replica && !unit.escort && UNITS[unit.kind].mass >= 3)
      this.game.survivors.dropImpeller(unit);
    const streak = this.game.wreck(
      unit,
      unit.escort ? 1 : (unit.tuning ?? UNITS[unit.kind]).reward,
      (unit.directHit ?? 0) > 0,
      unit.ramFrom,
    );
    this.game.scrap.shatter(unit, streak, unit.ramFrom);
    if (unit.replica) this.replicas--;
    this.enemies.splice(i, 1);
    if (!this.enemies.length && !this.airdrops.length) this.landings.callNext();
  }

  private readonly faces: Coupling[] = [];

  private exposedFaces() {
    const active = this.game.receiver?.active;
    this.faces.length = active ? 1 : 0;
    if (active) this.faces[0] = active;
    return this.faces;
  }

  private hitFace(face: Coupling, amount: number, source: string) {
    const receiver = this.game.receiver;
    if (receiver?.active !== face) return;
    applyHit(
      {
        kind: 'coupling',
        id: face.id,
        poolId: face.id,
        geometry: face,
        owner: face,
        damage: (value) => receiver.damage(face, value),
      },
      { amount, source: this.activation ?? this.activations?.get(source) ?? source },
      this.game.observe,
    );
  }

  private readonly clipShot = (
    p: Point,
    dir: Point,
    length: number,
    radius: number,
    fraction: number,
  ) => {
    const fixed = this.trace(dir.x, dir.z, length + 1e-8, 0, 0, p, undefined, true);
    const moving = clipDistance(p.x, p.z, dir.x, dir.z, length, this.game.covers, radius, fraction);
    return Math.min(fixed <= length ? fixed : Infinity, moving);
  };

  stepGear(dt: number) {
    const { yokai, survivors, player } = this.game;
    if (this.game.receiver) {
      survivors.tick(
        dt,
        player,
        this.exposedFaces(),
        (face, damage, shot) => {
          if (shot || this.clearLane(player, face, distance(player, face)))
            this.hitFace(face, damage, 'automatic');
        },
        this.clipShot,
      );
      return;
    }
    if (yokai) {
      survivors.tick(
        dt,
        player,
        yokai.targets,
        (target, damage) => yokai.damage(target, damage),
        this.clipShot,
      );
      return;
    }
    // Don't splice while the Bell is iterating. Settle its kills on this tick,
    // before either a draft or the wave report can interrupt the simulation.
    let killed = false;
    survivors.tick(
      dt,
      player,
      this.enemies,
      (unit, damage, shot) => {
        this.sideHit(unit, damage, shot);
        if (unit.hp <= 0) killed = true;
      },
      this.clipShot,
    );
    if (!killed) return;
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      if (this.enemies[i].hp <= 0) this.wreckUnit(i);
    }
  }

  /** Seconds until the Conductor stream can fire its next damage pulse. */
  get zapCooldown() {
    return this.zapStream?.cooldown ?? 0;
  }

  /** Settle any enemy left at zero HP by the last combat hook of the tick. */
  settle() {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      if (this.enemies[i].hp <= 0) this.wreckUnit(i);
    }
  }

  get cleared() {
    if (this.game.receiver) return this.game.receiver.done;
    if (this.game.yokai) return this.game.yokai.parts.core.hp <= 0;
    return (
      !this.defenseFlights.siege.length &&
      !this.local.pending &&
      !this.enemies.length &&
      !this.airdrops.length &&
      !this.threats.bolts.length &&
      !this.landings.pendingCargo &&
      !this.activeContext?.devices.length &&
      !this.game.mechanics?.engaged
    );
  }

  // Landing craft and replicators share this cap so a promised pack never loses its seats.
  private get groundCap() {
    return MAX_ENEMIES - (this.airdrops.length ? DROP_COUNT : 0);
  }

  private serviceAirdrops(dt: number) {
    const game = this.game;
    const drop = this.airdrops[0];
    if (drop) {
      drop.remaining = Math.max(0, drop.remaining - dt);
      if (drop.remaining > 1e-8) return;
      this.airdrops.length = 0;
      if (this.parachutes) {
        const seats = this.parachutes;
        this.parachutes = undefined;
        const sites = landingSites(game, this.enemies, drop, drop.sites);
        if (!sites) return;
        for (const [i, spec] of seats.entries()) {
          this.spawn(spec.kind, sites[i], false, true, true);
          this.configureSpawn({ ...spec, position: sites[i] });
        }
        game.signal('airdrop', drop, 1);
        this.hitPlayer(drop, 1.35, 7);
        return;
      }
      const sites = landingSites(game, this.enemies, drop, drop.sites);
      // If the whole zone was overrun during descent, abort rather than stacking bots.
      if (sites) {
        for (const at of sites) this.spawn('courier', at, false, true, true);
        game.signal('airdrop', drop, 1);
        this.hitPlayer(drop, 1.35, 7);
      }
      this.airdropClock = game.short ? 10 : 18;
      return;
    }
    this.airdropClock -= dt;
    if (this.airdropClock > 0) return;
    this.airdropClock = 0.6;
    if (this.enemies.length > MAX_ENEMIES - DROP_COUNT) return;
    if (game.phase === 'combat' && game.timer <= DROP_WARNING + dt) return;
    // Reinforce the invasion, not a cleared street or a lone straggler.
    // Once the flyover is visible, the committed pack always gets its warning.
    if (
      !this.landings.pendingCargo &&
      this.enemies.filter((unit) => unit.hp > 0 && !unit.airdropped).length < DROP_COUNT
    )
      return;
    const { x, z } = game.player;
    const sites = landingSites(game, this.enemies, { x, z });
    if (sites) {
      this.airdrops.push({
        id: ++this.dropSerial,
        x,
        z,
        sites,
        remaining: DROP_WARNING,
        duration: DROP_WARNING,
      });
      game.signal('flyover', { x, z }, DROP_WARNING);
    }
  }

  private readonly landingEvents = {
    admit: (cargo: Cargo) => this.board.canAdmit(cargo.kind, this.enemies),
    inbound: (craft: LandingCraft) => this.game.signal(approachSound[craft.transport], craft.berth.lip),
    ramp: (craft: LandingCraft) => this.game.signal(releaseSound[craft.transport], craft.berth.apron),
    unload: (cargo: Cargo, berth: Berth, seat: number) => this.unload(cargo, berth, seat),
    divert: (cargo: Cargo[], berth: Berth) => {
      if (this.enemies.length >= this.groundCap) return false;
      const { berths } = this.game.map;
      const start = BEARINGS.indexOf(berth.bearing);
      for (const craft of this.landings.vessels) {
        if (craft.phase === 'depart' || craft.berth === berth) continue;
        if (!this.landingSpot(cargo[0], craft.berth, 0)) continue;
        this.landings.redirect(craft.berth, cargo);
        return true;
      }
      for (let offset = 1; offset < berths.length; offset++) {
        const destination = berths[(start + offset) % berths.length];
        if (!this.landingSpot(cargo[0], destination, 0)) continue;
        this.landings.redirect(destination, cargo);
        return true;
      }
      return false;
    },
  };

  private unload(cargo: Cargo, berth: Berth, seat: number) {
    if (this.enemies.length >= this.groundCap) return false;
    const at = this.landingSpot(cargo, berth, seat);
    if (!at) return false;
    this.spawn(cargo.kind, at, false, cargo.escort, false, true, cargo.roller);
    const spec = this.incoming?.get(cargo);
    if (spec) {
      this.configureSpawn({ ...spec, position: at });
      this.incoming!.delete(cargo);
    }
    return true;
  }

  private landingSpot(cargo: Cargo, { files }: Berth, seat: number) {
    // Scan each file from the ramp inland; never place a bot behind a wall.
    for (const slot of RAMP_FILES[seat % RAMP_FILES.length]) {
      for (const at of files[slot]) {
        if (this.game.blocked(cellAt(at.x, at.z))) break;
        if (this.safeSpawn(cargo.kind, at, 1.7)) return at;
      }
    }
  }

  private safeSpawn(kind: EnemyKind, at: Point, clearance = SPAWN_CLEARANCE) {
    const game = this.game;
    const index = cellAt(at.x, at.z);
    if (game.blocked(index) || distance(at, game.player) < clearance) return false;
    if (kind !== 'drone' && game.navigation.distance[index] < 0) return false;
    const radius = this.game.rules.enemy[kind].radius;
    if (radius > 0.5) {
      const diagonal = radius * radius > 0.5;
      for (const delta of diagonal ? REPLICA_OFFSETS : ADJACENT)
        if (game.blocked(index + delta)) return false;
    }
    for (const unit of this.enemies) {
      if (unit.hp <= 0) continue;
      const dx = unit.x - at.x,
        dz = unit.z - at.z;
      const separation = radius + UNITS[unit.kind].radius + 0.1;
      if (dx * dx + dz * dz < separation * separation) return false;
    }
    return true;
  }

  arrival(spec: SpawnSpec) {
    if (!this.game.trial) throw new Error('Trial arrivals only');
    const { position, kind, variant } = spec;
    if (variant === 'landed') {
      const nearest = this.game.map.berths.reduce((a, b) =>
        distance(a.apron, position) < distance(b.apron, position) ? a : b,
      );
      this.incoming ??= new Map();
      const cargo = { kind, escort: false };
      this.incoming.set(cargo, spec);
      this.landings.begin(this.game, this.game.timer, true);
      this.landings.schedule(nearest, [cargo], 0);
    } else if (variant === 'airdrop') {
      const group = (this.parachutes ??= []);
      group.push(spec);
      const sites = group.map((s) => s.position);
      const center = sites[Math.floor(sites.length / 2)];
      const id = this.airdrops[0]?.id ?? ++this.dropSerial;
      this.airdrops[0] = { id, ...center, sites, remaining: DROP_WARNING, duration: DROP_WARNING };
      if (group.length === 1) this.game.signal('flyover', center, DROP_WARNING);
    } else this.spawnFixture(spec);
  }

  spawnFixture(spec: SpawnSpec) {
    if (!this.game.trial || spec.count !== 1) throw new Error(`Invalid fixture ${spec.id}`);
    const conflict = spawnConflict(spec, this.game);
    if (conflict) throw new Error(conflict);
    const { kind, variant, position } = spec;
    if (!Object.hasOwn(UNITS, kind)) throw new Error(`Unknown fixture kind ${kind}`);
    this.spawn(
      kind as EnemyKind,
      position,
      false,
      variant === 'escort',
      variant === 'airdrop',
      variant === 'landed',
      variant === 'roller',
    );
    return this.configureSpawn(spec);
  }

  private configureSpawn(spec: SpawnSpec) {
    const { kind } = spec;
    const unit = this.enemies[this.enemies.length - 1];
    unit.fixture = spec;
    if (spec.commitTick !== undefined) this.context.status(unit).commitTick = spec.commitTick;
    unit.facing = spec.facing;
    if (spec.hp !== undefined) unit.hp = unit.capacity = spec.hp;
    if (spec.capacity !== undefined) unit.capacity = spec.capacity;
    if (spec.status) Object.assign(unit, spec.status);
    if (spec.target?.startsWith('property:'))
      this.context.status(unit).property = Number(spec.target.slice(9));
    if (spec.commitment) {
      const { kind: type, aim, remaining } = spec.commitment;
      if (type === 'property')
        this.startWindup(unit, aim, { type, index: this.context.status(unit).property ?? 0 });
      else if (type === 'area' || type === 'player' || type === 'volley')
        this.startWindup(unit, aim, { type });
      if (!unit.target) throw new Error(`Invalid commitment ${spec.id}: ${type}`);
      unit.windup = remaining / 60;
    }
    this.game.observe?.emit(kind, unit.id, { kind: 'spawn', role: kind, opportunity: spec.id, cost: 0 });
    return unit;
  }

  private spawn(
    kind: EnemyKind,
    at: Point,
    replica = false,
    escort = false,
    airdropped = false,
    landed = false,
    roller = false,
  ) {
    const hp = this.game.rules.enemy[kind].hp * (escort ? 0.56 : 1) * (1 + this.game.pressure * 0.038);
    this.enemies.push({
      id: ++this.nextId,
      tuning: this.game.trialRandom ? this.game.rules.enemy[kind] : undefined,
      airdropped,
      landed,
      roller,
      kind,
      x: at.x,
      z: at.z,
      hp,
      capacity: hp,
      livery: Math.floor(
        (this.game.trialRandom?.draw('cosmetic', String(this.nextId)) ?? this.game.random()) * 65536,
      ),
      facing: 0,
      wet: 0,
      soak: 0,
      windup: 0,
      vx: 0,
      vz: 0,
      travelX: 0,
      travelZ: 0,
      cooldown: 0.35,
      waypoint: NO_CELL,
      windupDamage: 0,
      spawnClock: 5,
      offspring: 0,
      replica,
      escort,
      pursuingPlayer: false,
      runningIn: landed,
      target: null,
    });
    if (!this.game.trial)
      this.game.observe?.emit(kind, this.nextId, {
        kind: 'spawn',
        role: kind,
        opportunity: `${this.game.wave}:${this.nextId}`,
        cost: escort || replica || airdropped ? 0 : this.game.rules.enemy[kind].cost,
      });
    if (replica) this.replicas++;
  }

  stopHose() {
    const p = this.game.player;
    p.spraying = false;
    p.streamLanes.length = 0;
    p.hammerCharge = 0;
    this.nozzleMotion.reset();
    this.hoseClock = 0;
    this.clearContacts();
  }

  private clearContacts() {
    this.washedDevices.clear();
    this.washedUnits.clear();
    this.washedProps.clear();
  }

  clearFlights() {
    this.defenseFlights.clear();
    this.splashes.clear();
    this.flights.length = this.airborne.length = this.spare.length = this.jets.length = 0;
    this.retired.length = 0;
    this.flameChords.length = 0;
    this.serial = this.roundDelay = 0;
    this.zapStream = undefined;
    this.zapRange = NaN;
    const { player } = this.game;
    if (player.rounds) player.rounds.length = 0;
    player.railShot = undefined;
  }

  private practice = false;

  preparePlates(offsets: readonly number[], distance: number) {
    this.roundDelay = this.rotorTime = 0;
    this.practice = true;
    const p = this.game.player;
    for (const offset of offsets) {
      this.spawn('clerk', { x: p.x + offset, z: p.z + distance });
      const unit = this.enemies[this.enemies.length - 1];
      unit.hp = unit.capacity = 100000;
    }
  }

  practiceHose(dt: number, input: Input) {
    if (dt > 0) this.elapsed += dt;
    this.exposureTick++;
    this.ageMarks(this.game.effects);
    this.tools(dt, input.spray);
    for (const plate of this.enemies) this.ageWet(plate, dt);
    if (!input.spray) this.rotorTime = 0;
  }

  private tools(dt: number, held: boolean, pulse = false, burst = false) {
    this.flights.length = this.flameChords.length = 0;
    // Terminal poses are visible for one frame; never recycle them for fragments on the same tick.
    while (this.retired.length) this.spare.push(this.retired.pop()!);
    if (dt > 0 && this.splashes.poses.length) this.splashes.step(this.context, dt);
    this.launch(dt, held, pulse, burst);
    if (dt <= 0) return;
    this.advanceCasts(dt);
    this.advanceJets(dt);
  }

  private launch(dt: number, held: boolean, pulse: boolean, burst: boolean) {
    const game = this.game;
    const p = game.player;
    const levels = game.levels;
    const mechanics = game.mechanics;
    this.pattern = undefined;
    if (p.railShot) p.railShot.age += dt;
    if (p.rounds?.length && dt) this.flyRounds(dt);
    this.roundDelay = Math.max(-dt, this.roundDelay - dt);
    p.burstCooldown = p.burstCooldown - dt <= 1e-8 ? 0 : p.burstCooldown - dt;
    // Keep Pulse's existing priority if both tools are pressed with low water.
    const { pulse: pulseRules, counterjet } = game.rules.ability;
    const radius = pulseRules.radius;
    const pulseCost = pulse && pulseRules.enabled && p.pulseCooldown <= 0 ? pulseRules.cost : 0;
    const fire =
      burst && counterjet.enabled && !p.burstCooldown && p.water >= counterjet.cost + pulseCost;
    if (pulse)
      this.request(
        'pulse',
        pulseRules.cost,
        !pulseRules.enabled
          ? 'disabled'
          : p.pulseCooldown > 0
            ? 'cooldown'
            : p.water < pulseRules.cost
              ? 'unaffordable'
              : undefined,
      );
    if (burst)
      this.request(
        'counterjet',
        counterjet.cost,
        fire
          ? undefined
          : !counterjet.enabled
            ? 'disabled'
            : p.burstCooldown > 0
              ? 'cooldown'
              : 'unaffordable',
      );
    const spray = held && !fire;
    if (!spray) this.stopHose();
    if (spray && p.nozzle === 'rotary')
      this.rotorTime = (this.rotorTime + dt * ROTOR.speed) % (2 * Math.PI);
    const beat = p.mutator === 'M13' || p.mutator === 'M14';
    if (!spray && !pulse && !fire && !mechanics && !this.zapStream) return;
    const dx = p.aim.x - p.x;
    const dz = p.aim.z - p.z;
    const norm = Math.hypot(dx, dz);
    const ux = norm < 0.03 ? 0 : dx / norm;
    const uz = norm < 0.03 ? -1 : dz / norm;
    const reach = 7.6 + levels.reach * 1.5;
    const force = 1 + levels.force * 0.19;

    if (pulse && this.spendPulse()) {
      this.relay = this.nearestRelay();
      if (this.relay) this.relay.primed = true;
      this.runAbility('pulse');
      if (this.relay) game.signal('relay', this.relay);
      game.signal('pulse', p);
      game.survivors.catchBasin(p, radius);
      const pulseForce = force * PULSE_FORCE;
      const attack = this.pulseAttack(force, radius);
      game.scenery.impact(p, radius, 24 * pulseForce);
      const boss = game.yokai;
      const face = game.receiver?.active;
      if (face) {
        const gap = distance(p, face);
        if (gap < radius && this.clearLane(p, face, gap))
          this.hitFace(face, 19 * pulseForce * (1 - (gap / radius) ** 2), 'pulse');
      }
      if (boss)
        for (const part of boss.targets) {
          const gap = distance(p, part);
          if (gap < radius && this.clearLane(p, part, gap))
            boss.damage(part, 19 * pulseForce * (1 - (gap / radius) ** 2));
        }
      const tow = mechanics?.mounted.get('G01')?.handler.afterPulse;
      const pushes = tow ? new Map<Unit, number>() : undefined;
      for (const unit of this.enemies) {
        const offset = distance(p, unit);
        if (unit.hp <= 0 || offset >= radius) continue;
        if (game.covers.length && !this.clearLane(p, unit, offset)) continue;
        const falloff = 1 - (offset / radius) ** 2;
        const shove = Math.min(1, (radius - offset) / (radius / 3));
        const basinPush = game.survivors.basin && unit.wet > 0 ? 1.5 : 1;
        const impulse = PULSE_IMPULSE * pulseForce * shove ** 3 * basinPush;
        this.soak(
          unit,
          19 * pulseForce * falloff,
          pushes ? 0 : impulse,
          true,
          p,
          0,
          'pulse',
          undefined,
          true,
          true,
          undefined,
          attack,
        );
        if (pushes && unit.hp > 0) pushes.set(unit, impulse * this.hardnessScales(unit, attack).shove);
        else this.armLaunch(unit);
        // Only the inner two-thirds can start a chain. Relay range belongs to each wreck.
        if (unit.hp <= 0 && game.survivors.rank.echo && offset <= (radius * 2) / 3) {
          this.emitEcho(unit, game.survivors.rank.echo, 1);
        }
      }
      if (pushes && tow)
        tow(this.context, [...pushes.keys()], (target) => {
          const unit = target as Unit;
          this.shove(unit, pushes.get(unit)!, p);
          this.armLaunch(unit);
        });
      const extent = Math.ceil(radius);
      for (let z = -extent; z <= extent; z++) {
        for (let x = -extent; x <= extent; x++) {
          if (x * x + z * z <= radius ** 2) game.clean(cellAt(p.x + x, p.z + z), 0.38);
        }
      }
    }

    if (fire) {
      this.runAbility('counterjet');
      p.burstCooldown = counterjet.cooldown;
      this.spend(counterjet.cost, 'counterjet');
      this.counterjet(ux, uz, force);
    }

    if (mechanics?.water) mechanics.water.frame.held = spray;
    if (mechanics?.mod) mechanics.mod.frame.held = spray;
    mechanics?.run('fire');
    this.stepZap(dt, spray);
    if (!spray && !beat) return;
    const nozzle = p.nozzle;
    if (nozzle === 'conductor') {
      p.streamLanes.length = 0;
      return;
    }
    const waterHead = isWater(nozzle);
    if (waterHead && !mechanics?.unaffordable) {
      // Cooldown and flight aren't failed purchases, even after the last paid shot.
      p.spraying = !!mechanics?.paid;
      p.streamLanes.length = 0;
      return;
    }

    this.clearContacts();
    const lanes = p.streamLanes;
    const trickle = waterHead || p.water === 0;
    const base = waterHead ? 'narrow' : nozzle;
    const fitting = game.rules.nozzle[base];
    const modifier = compatible(nozzle, p.mutator);
    const rotary = base === 'rotary';
    let angles = rotary ? rotorAngles(modifier) : NOZZLES[base].angles;
    const shot = modifier === 'gau' || modifier === 'railgun' ? modifier : null;
    const strength = trickle ? 0.24 : 1;
    const mod = game.rules.mod[modifier];
    const motion = this.nozzleMotion;
    let range = reach * fitting.reach * mod.reach * (trickle ? 0.57 : 1);
    const cost = mod.consumption * (1 - 0.12 * levels.recycle);
    const priceRate =
      (game.call ? 5 : 9) *
      (1 - 0.12 * levels.recycle) *
      (game.wave >= 3 ? 1.15 : 1) *
      fitting.consumption *
      mod.consumption;
    if (base === 'hammer' && !shot && !beat) {
      this.fireHammerSlug(
        dt,
        p,
        game,
        modifier,
        mod,
        strength,
        force,
        reach,
        trickle,
        priceRate,
        motion,
        dx,
        dz,
      );
      return;
    }
    if (shot && !this.fireHammer(shot, dt, cost)) {
      motion.advance(dt, dx, dz);
      lanes.length = 0;
      p.spraying = false;
      this.hoseClock = 0;
      return;
    }
    const widthFactor = base === 'rotary' ? rotorWidthGain(levels.width) : 1 + 0.2 * levels.width;
    let width = (shot ? HAMMER_MODS[shot].width : fitting.width) * widthFactor;
    let spread = shot ? 0 : fitting.flare * (1 + 0.25 * levels.width);
    let damage = shot ? HAMMER_MODS[shot].damage * force : 33 * dt * strength * force * fitting.damage;
    let push =
      shot === 'railgun'
        ? HAMMER_MODS.railgun.impulse * force
        : 11 * dt * strength * force * fitting.pressure * mod.push;
    if (!shot && base === 'hammer') push *= Fight.HAMMER_SHOVE;
    let price = dt * priceRate;
    let recoil = 0;
    const mounted = mechanics?.mod;
    if (mounted && (!trickle || beat)) {
      const factor = beat ? HAMMER_OPEN * 60 : 1;
      const pattern: Pattern = {
        angles,
        damage: damage * factor,
        push: push * factor,
        width,
        reach: range,
        spread,
        propDamage: 1,
        gap: false,
        rotorPhase: this.rotorTime,
        rotorRadius: 1,
        pierce: 0,
        secondaryScale: 1,
        heading: Math.atan2(uz, ux),
        cost: price * factor,
        recoil: beat ? 1.5 : recoil,
      };
      mounted.handler.pattern?.(this.context, mounted.frame, pattern);
      this.pattern = pattern;
      ({ angles, damage, push, width, reach: range, spread, cost: price, recoil } = pattern);
      this.rotorTime = pattern.rotorPhase;
    }
    motion.advance(dt, dx, dz);
    const heading = beat && this.pattern ? this.pattern.heading : motion.heading;
    if (shot) {
      this.spend(cost, shot);
      if (shot === 'railgun') this.recoil(Math.cos(heading), Math.sin(heading), 16, true);
      else this.recoil(ux, uz, 0.12);
    } else if (!trickle) {
      if (recoil) this.recoil(ux, uz, recoil);
      if (price) this.spend(price);
    }
    if (this.pattern?.gap) {
      lanes.length = 0;
      p.spraying = false;
      return;
    }
    p.spraying = true;
    if (mechanics) mechanics.paid = !trickle;
    const baseDamage = 33 * dt * strength * force * fitting.damage;
    this.hoseClock -= dt;
    const emit = this.hoseClock <= 0;
    if (emit) this.hoseClock = 0.075;
    const flow = dt * strength * force * (beat ? HAMMER_OPEN * 60 : 1);
    const mass = fitting.mass * 60 * flow;
    const pressure = flow ? push / (11 * flow * NOZZLES[base].pressure) : 0;
    lanes.length = 0;
    if (dt <= 0 || range <= 0) return;
    if (shot === 'gau') {
      const ux = Math.cos(heading),
        uz = Math.sin(heading);
      (p.rounds ??= []).push({
        x: p.x,
        z: p.z,
        ux,
        uz,
        travel: 0,
        range,
        width,
        damage,
        mass: mass * (HOSE_SPEED / 24),
        speed: fitting.speed * (24 / HOSE_SPEED),
        pressure,
        force,
        slot: game.selectedSlot,
        activation: this.activations?.get(shot),
      });
      game.signal('clack', p);
      return;
    }
    const cast = this.spare.pop() ?? new Cast();
    cast.source = nozzle;
    cast.modifier = modifier;
    cast.slot = trickle ? undefined : game.selectedSlot;
    cast.activation = trickle ? undefined : this.activations?.get(shot ?? nozzle);
    cast.pattern = this.pattern;

    cast.heading = heading;
    cast.rotorTime = this.rotorTime;
    cast.mass = mass;
    cast.speed = fitting.speed;
    cast.pressure = pressure;
    cast.width = width;
    cast.range = range;
    cast.spread = spread;

    cast.damage = damage;
    cast.baseDamage = baseDamage;
    cast.force = force;
    cast.exposure = dt;
    cast.emit = emit;
    cast.strength = strength;
    cast.rust = game.survivors.rank.rust;
    cast.grinding = game.survivors.grinding;
    cast.abrasion = !trickle && base === 'narrow' ? abrasionBonus(game.survivors.rank.abrasion) : 0;
    // Keep a pattern's damage multiplier (e.g. walking with Flywheel) on the bonus.
    cast.rotorGain = rotary && baseDamage ? damage * (ROTOR_CONVERGED_DAMAGE / fitting.damage - 1) : 0;
    cast.launch(p, ++this.serial, angles);
    this.airborne.push(cast);
  }

  private advanceCasts(dt: number) {
    const active = this.airborne;
    const initial = active.length;
    let keep = 0;
    for (let i = 0; i < initial; i++) {
      const cast = active[i];
      this.cast = cast;
      this.activation = cast.activation;
      this.pattern = cast.pattern;
      this.clearContacts();
      this.scrubbed = NO_CELL;
      let moving = false;
      for (let lane = 0; lane < cast.count; lane++) {
        const path = cast.paths[lane];
        if (path.stopped) continue;
        this.laneIndex = lane;
        this.advanceStrand(cast, path, dt);
        if (!path.stopped) moving = true;
      }
      this.resolve(cast);
      if (moving) active[keep++] = cast;
      else this.retired.push(cast);
    }
    // Piercing rail hits can generate a second generation of flying fragments.
    for (let i = initial; i < active.length; i++) active[keep++] = active[i];
    active.length = keep;
    this.cast = this.activation = this.pattern = undefined;
  }

  private advanceStrand(cast: Cast, path: Strand, dt: number) {
    const instant = cast.modifier === 'railgun';
    const end = Math.min(path.range, instant ? Infinity : path.travel + path.speed * dt);
    do {
      path.startSegment();
      if (path.phase !== undefined) {
        const until = Math.min(end, path.turn);
        this.spiral(cast, path, until);
        const reflects = cast.modifier === 'bank' && !!path.axis && !path.reflected;
        this.publish(cast, path, reflects, true);
        if (reflects) path.turnAtCorner();
      } else if (path.bending) {
        this.curve(cast, path, end);
        this.publish(cast, path, false, false);
      } else {
        const until = Math.min(end, path.turn);
        this.straight(cast, path, until - path.travel);
        const reached = !path.stopped && path.travel >= path.turn - 1e-8;
        if (reached && path.travel < end - 1e-8) {
          this.publishPose(cast, path, true);
          path.beginBend();
          if (path.bending) {
            this.curve(cast, path, end);
            this.publish(cast, path, false, false);
            if (path.travel >= path.range - 1e-8) path.stopped = true;
            break;
          }
        } else if (reached) path.beginBend();
        const reflects = cast.modifier === 'bank' && !!path.axis && !path.reflected;
        this.publish(cast, path, reflects, true);
        if (reflects) path.turnAtCorner();
      }
      if (path.travel >= path.range - 1e-8) path.stopped = true;
    } while (!path.stopped && path.travel < end - 1e-8);
  }

  /** Sample a curved Crossroads lane in short chords so hits stay continuous. */
  private curve(cast: Cast, path: Strand, end: number) {
    const damage =
      cast.modifier === 'M03' && cast.pattern ? cast.baseDamage * cast.pattern.propDamage : cast.damage;
    while (!path.stopped && path.travel < end - 1e-8) {
      if (!path.bending) {
        path.startSegment();
        this.straight(cast, path, end - path.travel);
        this.publishPose(cast, path, true);
        break;
      }
      const turnDistance = (Math.abs(path.remainingTurn) * path.speed) / BEND_RATE;
      const step = Math.min(end - path.travel, BEND_STEP, Math.max(turnDistance, 1e-9));
      path.startSegment();
      const span = path.curveStep(step, this.nextPoint);
      const dx = this.nextPoint.x,
        dz = this.nextPoint.z;
      const moved = this.sweep(
        dx / span,
        dz / span,
        span,
        path.width,
        cast.spread,
        damage,
        cast.push,
        cast.exposure * 1.45 * cast.strength,
        path,
        path,
      );
      const fraction = moved / span;
      path.travel += step * fraction;
      path.x += dx * fraction;
      path.z += dz * fraction;
      path.width = cast.width + path.travel * cast.spread;
      if (moved < span - 1e-8) path.stopped = true;
      this.publishPose(cast, path, true);
      if (path.travel >= path.range - 1e-8) path.stopped = true;
    }
  }

  private straight(cast: Cast, path: Strand, step: number) {
    const damage =
      cast.modifier === 'M03' && cast.pattern ? cast.baseDamage * cast.pattern.propDamage : cast.damage;
    const moved = this.sweep(
      path.ux,
      path.uz,
      step,
      path.width,
      cast.spread,
      damage,
      cast.push,
      cast.exposure * 1.45 * cast.strength,
      path,
      path,
    );
    path.travel += moved;
    path.x += path.ux * moved;
    path.z += path.uz * moved;
    path.width = cast.width + path.travel * cast.spread;
    if (moved < step - 1e-8) path.stopped = true;
  }

  private spiral(cast: Cast, path: Strand, end: number) {
    while (path.travel < end - 1e-8 && !path.stopped) {
      const step = Math.min(ROTOR_STEP, end - path.travel);
      path.spiralPoint(path.travel + step, this.nextPoint);
      const dx = this.nextPoint.x - path.x;
      const dz = this.nextPoint.z - path.z;
      const span = Math.hypot(dx, dz);
      const pressure = this.pressureAt(path.travel);
      const moved = this.sweep(
        dx / span,
        dz / span,
        span,
        path.width,
        0,
        cast.damage * pressure,
        cast.push * pressure,
        cast.exposure * 1.45 * cast.strength * pressure,
        path,
        path,
      );
      const fraction = moved / span;
      if (cast.slot !== undefined && this.threats.flameJet)
        this.flameSegment(path, path.x + dx * fraction, path.z + dz * fraction, path.width);
      path.travel += step * fraction;
      path.x += dx * fraction;
      path.z += dz * fraction;
      if (moved < span - 1e-8) path.stopped = true;
    }
  }

  private flameSegment(from: Point, x: number, z: number, width: number) {
    const i = this.flameChords.length;
    const chord = (this.chordPool[i] ??= { from: { x: 0, z: 0 }, at: { x: 0, z: 0 }, width: 0 });
    chord.from.x = from.x;
    chord.from.z = from.z;
    chord.at.x = x;
    chord.at.z = z;
    chord.width = width;
    this.flameChords.push(chord);
  }

  private publishPose(cast: Cast, path: Strand, corner: boolean) {
    const rail = cast.modifier === 'railgun';
    if (!rail) {
      // Independent samples within one tick need their own snapshot.
      if (cast.source !== 'shrapnel' && isWater(cast.source)) path.source = 'narrow';
      this.flights.push(corner ? { ...path, from: { ...path.from } } : path);
    }
    if (path.phase === undefined && this.threats.flameJet && cast.slot !== undefined)
      this.flameSegment(path.from, path.x, path.z, path.width);
  }

  private publish(cast: Cast, path: Strand, corner: boolean, pose = true) {
    const { game } = this;
    const p = game.player;
    const rail = cast.modifier === 'railgun';
    if (pose) this.publishPose(cast, path, corner);
    if (cast.source === 'shrapnel') return;
    if (cast.emit)
      game.events.push({
        kind: 'spray',
        nozzle: cast.source,
        lane: path.lane,
        at: { x: path.x, z: path.z },
        from: { ...path.from },
        strength: cast.strength / cast.count,
      });
    if (!p.spraying || p.nozzle !== cast.source || p.mutator !== cast.modifier) return;
    // The leading edge is the first surviving sample in oldest-first order.
    const lanes = p.streamLanes;
    const i = path.reflected ? 1 : path.lane;
    if (lanes[i]) return;
    const lane = (this.lanePool[i] ??= { from: { x: 0, z: 0 }, at: { x: 0, z: 0 }, width: 0 });
    const { from, at } = lane;
    from.x = path.origin.x;
    from.z = path.origin.z;
    at.x = path.x;
    at.z = path.z;
    lane.width = path.width;
    lane.reflected = path.reflected;
    lane.spiral = undefined;
    if (path.phase !== undefined)
      lane.spiral = {
        phase: path.phase,
        heading: cast.heading,
        length: path.travel,
        scale: path.scale!,
        waist: path.waist,
      };
    lanes[i] = lane;
    if (path.reflected || (!i && !(cast.modifier === 'bank' && lanes[1])))
      Object.assign(p.streamEnd, at);
    if (rail) {
      p.railShot = { from: { ...from }, at: { ...at }, age: 0 };
      game.signal('railshot', p);
    }
  }

  private hitDevices(p: Point, damage: number, push: number, source: string, cast?: Cast) {
    const { game } = this;
    for (const { target: device, contacts } of this.washedDevices.winners) {
      if (cast?.devices.has(device.id)) continue;
      cast?.devices.add(device.id);
      if (device.pushable) {
        const d = Math.max(0.1, distance(p, device));
        game.slide(device, (push * (device.x - p.x)) / d, (push * (device.z - p.z)) / d, device.radius);
        continue;
      }
      const amount = damage + (cast?.rotorGain ?? 0) * Math.min(1, (contacts - 1) / 3);
      applyHit(
        { kind: 'device', id: device.id, poolId: device.id, geometry: device, owner: device },
        { source: this.activation ?? source, amount },
        game.observe,
      );
    }
  }

  /** Hardness profile for a hose cast or hammer projectile. */
  private castAttack(cast: Cast, pressureScale = 1): AttackProfile {
    const { game } = this;
    const force = cast.force;
    if (cast.source === 'shrapnel') {
      return {
        momentum: cast.push * pressureScale,
        width: cast.width,
        pressure: effectivePressure(force, game.rules.nozzle.hammer.pressure) * pressureScale,
      };
    }
    const fitting = isWater(cast.source) ? undefined : game.rules.nozzle[cast.source];
    const innate = (fitting?.pressure ?? 1) * game.rules.mod[cast.modifier].push;
    return {
      momentum: cast.push * pressureScale,
      width: cast.width,
      pressure: effectivePressure(force, innate) * pressureScale,
    };
  }

  /** Broad blast wave with strong pressure; upgraded force also raises its momentum. */
  private pulseAttack(force: number, radius: number): AttackProfile {
    const pulseForce = force * PULSE_FORCE;
    return {
      momentum: PULSE_IMPULSE * pulseForce,
      width: radius,
      pressure: effectivePressure(force, PULSE_PRESSURE),
    };
  }

  /** Wide, momentum-led shove: the mouth splits its knockback across the pressure front. */
  private jetAttack(force: number): AttackProfile {
    return {
      momentum: COUNTERJET_MOMENTUM * force,
      width: JET_WIDTH,
      pressure: effectivePressure(force, COUNTERJET_PRESSURE),
    };
  }

  private hardnessScales(unit: Unit, attack: AttackProfile) {
    const hull = enemyHardness(unit.kind, (unit.tuning ?? UNITS[unit.kind]).mass);
    return {
      damage: hardnessDamageScale(hull, unit.corrosion ?? 0, attack),
      shove: hardnessShoveScale(hull, unit.corrosion ?? 0, attack),
    };
  }

  /** Infer a hardness profile for expansion attacks entering through CombatContext.hit. */
  private sourceAttack(source: string, momentum: number): AttackProfile {
    const { game } = this;
    const force = 1 + game.levels.force * 0.19;
    if (source === 'shrapnel') {
      return {
        momentum,
        width: 0.08,
        pressure: effectivePressure(force, game.rules.nozzle.hammer.pressure),
      };
    }
    const nozzle = (game.rules.nozzle as Record<string, { pressure: number; width: number }>)[source];
    if (nozzle) {
      return {
        momentum,
        width: nozzle.width,
        pressure: effectivePressure(force, nozzle.pressure),
      };
    }
    const tune = (game.rules.mechanic as Record<string, Record<string, unknown>>)[source];
    const width =
      typeof tune?.width === 'number'
        ? tune.width
        : typeof tune?.radius === 'number'
          ? tune.radius
          : 0.2;
    return { momentum, width, pressure: effectivePressure(force, 1) };
  }

  private corrode(
    unit: Unit,
    rate: number,
    exposure: number,
    rust: number,
    grinding: boolean,
    paste: boolean,
  ) {
    const ready = isFullyRusted(unit.corrosion);
    const dose = exposure * (paste ? GRIND_RATE : 1);
    unit.corrosion = Math.min(FULL_RUST, (unit.corrosion ?? 0) + dose * rate);
    unit.rustHold = (grinding && isFullyRusted(unit.corrosion) ? GRIND_WINDOW : RUST_HOLD) + exposure;
    if (grinding && !ready && isFullyRusted(unit.corrosion)) this.game.signal('splash', unit, 1.35);
    // A hull can lock once per buildup, not again every tick at saturation.
    if (rust === RUST_GATES.length && unit.corrosion + 1e-8 >= FULL_RUST && !unit.rustStunned) {
      unit.rustStunned = true;
      this.stunUnit(unit, RUST_STUN);
    }
  }

  private resolve(cast: Cast) {
    const { game } = this;
    const { source, modifier, heading, force, baseDamage, damage, push, rotorGain, abrasion } = cast;
    const dt = cast.exposure;
    const rotary = source === 'rotary';
    const p = cast;
    const trickle = cast.slot === undefined;
    const mechanics = game.mechanics;
    const mounted = mechanics?.mounted.get(modifier);
    const shape = cast.pattern?.shapes;
    const shot = modifier === 'railgun' ? 'railgun' : undefined;
    const baseAttack = this.castAttack(cast);
    this.hitDevices(cast, damage, push, source, cast);
    // Resolve all jets against the same bodies, even when the first contact is lethal.
    let railKills: Unit[] | undefined;
    for (const { target: unit, scale, lane, contacts } of this.washedUnits.winners) {
      if (cast.hit.has(unit.id)) continue;
      cast.hit.add(unit.id);
      const origin = cast.paths[lane].origin;
      if (source === 'shrapnel') {
        if ('kind' in unit)
          this.soak(
            unit,
            damage,
            push,
            true,
            origin,
            0,
            source,
            undefined,
            true,
            true,
            undefined,
            baseAttack,
          );
        continue;
      }
      // Resolve one impact per pool. Converging strands recover pressure and reach
      // Needle power at four contacts, regardless of distance or extra strands.
      let pressure = 1;
      let impact = damage;
      if (rotary) {
        const depth = (unit.x - p.x) * Math.cos(heading) + (unit.z - p.z) * Math.sin(heading);
        const blend = Math.min(1, (contacts - 1) / 3);
        pressure = blend + (1 - blend) * this.pressureAt(depth);
        impact += rotorGain * blend;
      }
      const secondary = this.pattern?.pierce && scale !== 1;
      const focus = mounted?.handler.contact?.(this.context, unit.id) ?? 1;
      let power = secondary ? baseDamage * scale : impact * scale * pressure * focus * (1 + abrasion);
      if ('maxHp' in unit) {
        if (!trickle)
          power =
            mechanics?.mounted.get('G16')?.handler.faceImpact?.(this.context, unit, power) ?? power;
        this.hitFace(unit, power, shot ?? source);
        continue;
      }
      if (!('kind' in unit)) {
        const paste = cast.grinding && source === 'narrow';
        const exposure = cast.rust && !trickle ? dt * (paste ? GRIND_RATE : 1) : 0;
        applyHit(
          {
            kind: 'yokaiPart',
            id: unit.id,
            poolId: unit.id,
            geometry: unit,
            owner: unit,
            boss: game.yokai!,
          },
          {
            source: cast.activation ?? shot ?? source,
            amount: power,
            railgun: shot === 'railgun',
            rust: exposure > 0,
            exposure,
            direct: true,
          },
          game.observe,
        );
        continue;
      }
      if (secondary) {
        const attack = pressure === 1 ? baseAttack : this.castAttack(cast, pressure);
        this.soak(
          unit,
          power,
          push,
          false,
          origin,
          0,
          modifier,
          undefined,
          true,
          false,
          undefined,
          attack,
        );
        continue;
      }
      const fan = shape?.fan?.(lane);
      if (fan && !fan.damage) {
        if (fan.wet) {
          this.douse(unit, dt);
          if (this.practice) unit.directHit = 0.95;
          if (!trickle) this.splash(unit, source);
        }
        continue;
      }
      const impulse = push * pressure * (fan?.push ?? 1);
      if (shape?.shove) shape.shove(this.context, unit, heading, lane, impulse, origin);
      const attack = pressure === 1 ? baseAttack : this.castAttack(cast, pressure);
      this.soak(
        unit,
        power,
        shape?.shove ? 0 : impulse,
        true,
        origin,
        abrasion,
        shot ?? source,
        cast.slot,
        fan?.wet,
        true,
        shot === 'railgun' ? SOAK_BURST_SECONDS : dt,
        attack,
      );
      if (shot === 'railgun' && unit.hp <= 0) (railKills ??= []).push(unit);
      // One dose per exposed bot, even when several lanes touch its hull.
      if (unit.hp > 0) {
        const corrosionKey = modifier === 'railgun' ? 'railgun' : modifier === 'gau' ? 'gau' : source;
        const rate = gatedCorrosionRate(corrosionKey, cast.width, attack.pressure, cast.rust);
        const grinding = cast.grinding && UNITS[unit.kind].mass >= 3;
        const paste = grinding && source === 'narrow' && !trickle;
        this.corrode(unit, rate, dt, cast.rust, grinding, paste);
      }
    }
    // Finish piercing first: fragment kills never seed another cone.
    if (railKills) for (const wreck of railKills) this.shrapnel(wreck, heading, force);
  }

  private shrapnel(wreck: Unit, heading: number, force: number) {
    const { range, halfAngle, damage } = HAMMER_MODS.railgun.shrapnel;
    const cast = this.spare.pop() ?? new Cast();
    cast.source = 'shrapnel';
    cast.modifier = 'standard';
    cast.pattern = cast.slot = undefined;
    cast.activation = this.activation;
    cast.heading = heading;
    cast.mass = 0.02;
    cast.pressure = 1;
    cast.speed = HOSE_SPEED;
    cast.width = 0.08;
    cast.range = range;
    cast.spread = 0;
    cast.damage = damage * force;
    cast.force = force;
    cast.rotorGain = 0;
    cast.exposure = 0;
    cast.emit = false;
    const angles = Array.from({ length: 7 }, (_, i) => ((i - 3) * halfAngle) / 3);
    cast.launch(wreck, ++this.serial, angles);
    this.airborne.push(cast);
    this.game.events.push({ kind: 'shrapnel', at: { x: wreck.x, z: wreck.z } });
  }

  private readonly bulletContact: WallContact = {};
  private readonly roundCast = new Cast();
  private roundHits?: Set<number | string>;
  private roundPierce = 0;
  private roundWashWidth = 0;
  private sweepingGau = false;
  /** Hammer slugs trade blowback for a much harder shove than a normal jet tick. */
  private static readonly HAMMER_SHOVE = 2.4;
  private flyRounds(dt: number) {
    const rounds = this.game.player.rounds as SlugRound[];
    let live = 0;
    for (const round of rounds) if (this.stepRound(round, dt)) rounds[live++] = round;
    rounds.length = live;
  }

  private stepRound(round: SlugRound, dt: number): boolean {
    const { game } = this;
    const { ux, uz, range, travel, width, damage, speed, mass } = round;
    const slug = round.slug === true;
    const hitSet = slug ? (round.hits ??= new Set<number | string>()) : undefined;
    if (hitSet && hitSet.size >= HAMMER_MAX_HITS) return false;
    const push = impulse(mass, speed, 1) * round.pressure;
    const force = round.force ?? 1 + game.levels.force * 0.19;
    const attack: AttackProfile = {
      momentum: push,
      width,
      pressure: effectivePressure(force, game.rules.nozzle.hammer.pressure),
    };
    let momentum = slug ? (round.momentum ??= 1) : 1;
    this.activation = round.activation;
    this.clearContacts();
    const step = Math.min(speed * dt, range - travel);
    this.sweepingGau = true;
    this.roundHits = hitSet;
    this.roundPierce = slug ? HAMMER_MAX_HITS - 1 : 0;
    this.roundWashWidth = slug ? (round.washWidth ?? 0) : 0;
    if (slug && round.modifier) {
      this.roundCast.modifier = round.modifier;
      this.roundCast.heading = Math.atan2(uz, ux);
      this.roundCast.slot = round.trickle ? undefined : round.slot;
      this.cast = this.roundCast;
    }
    const moved = this.sweep(
      ux,
      uz,
      step,
      width,
      0,
      damage * momentum,
      push * momentum,
      dt * 1.45,
      round,
      this.bulletContact,
    );
    this.sweepingGau = false;
    this.roundHits = undefined;
    this.roundPierce = 0;
    this.roundWashWidth = 0;
    if (slug && round.modifier) this.cast = undefined;
    this.hitDevices(round, damage * momentum, push * momentum, slug ? 'hammer' : 'gau');
    const rust = game.survivors.rank.rust;
    if (slug && hitSet) {
      for (const { target: unit } of this.washedUnits.winners) {
        if (hitSet.has(unit.id) || hitSet.size >= HAMMER_MAX_HITS) continue;
        hitSet.add(unit.id);
        const hitAttack: AttackProfile = { ...attack, momentum: attack.momentum * momentum };
        const hitDamage = damage * momentum;
        const hitPush = push * momentum;
        const castSlot = round.trickle ? undefined : round.slot;
        if ('kind' in unit) {
          this.soak(
            unit,
            hitDamage,
            hitPush,
            true,
            round,
            0,
            'hammer',
            castSlot,
            true,
            true,
            HAMMER_SHOT_SHARE,
            hitAttack,
          );
          if (unit.hp > 0) {
            const rate = gatedCorrosionRate('hammer', width, hitAttack.pressure, rust);
            this.corrode(unit, rate, HAMMER_SHOT_SHARE, rust, false, false);
          }
          const massHull = (unit.tuning ?? UNITS[unit.kind]).mass;
          const hardness = enemyHardness(unit.kind, massHull);
          momentum /= 1 + HAMMER_MASS_DRAG * massHull + HAMMER_HARDNESS_DRAG * hardness;
        } else if ('maxHp' in unit) {
          this.hitFace(unit, hitDamage, 'hammer');
          momentum *= 0.5;
        } else {
          game.yokai!.damage(unit, hitDamage, rust ? HAMMER_SHOT_SHARE : 0);
          momentum *= 0.5;
        }
      }
      round.momentum = momentum;
    } else {
      for (const { target: unit } of this.washedUnits.winners) {
        if ('kind' in unit) {
          this.soak(
            unit,
            damage,
            push,
            true,
            round,
            0,
            'gau',
            round.slot,
            true,
            true,
            undefined,
            attack,
          );
          if (unit.hp > 0) {
            const rate = gatedCorrosionRate('gau', width, attack.pressure, rust);
            this.corrode(unit, rate, dt, rust, false, false);
          }
        } else if ('maxHp' in unit) this.hitFace(unit, damage, 'gau');
        else game.yokai!.damage(unit, damage, rust ? dt : 0);
      }
    }
    this.activation = undefined;
    round.x += ux * moved;
    round.z += uz * moved;
    round.travel += moved;
    const spent = slug && (momentum <= 0.05 || (hitSet?.size ?? 0) >= HAMMER_MAX_HITS);
    return !this.bulletContact.stopped && !spent && round.travel < range - 1e-8;
  }
  private fireHammerSlug(
    dt: number,
    p: Game['player'],
    game: Game,
    modifier: Mutator,
    mod: Game['rules']['mod'][Mutator],
    strength: number,
    force: number,
    reach: number,
    trickle: boolean,
    priceRate: number,
    motion: HoseMotion,
    dx: number,
    dz: number,
  ) {
    motion.advance(dt, dx, dz);
    p.streamLanes.length = 0;
    p.spraying = true;
    if (dt <= 0 || this.roundDelay > 1e-8) return;
    this.roundDelay = HAMMER_INTERVAL;
    const heading = motion.heading;
    const ux = Math.cos(heading),
      uz = Math.sin(heading);
    const fitting = game.rules.nozzle.hammer;
    const levels = game.levels;
    let width = fitting.width * (1 + 0.2 * levels.width);
    let damage = 33 * HAMMER_SHOT_SHARE * strength * force * fitting.damage;
    let push =
      11 * HAMMER_SHOT_SHARE * strength * force * fitting.pressure * mod.push * Fight.HAMMER_SHOVE;
    let range = reach * fitting.reach * mod.reach * (trickle ? 0.57 : 1);
    let price = priceRate * HAMMER_SHOT_SHARE;
    let recoil = trickle ? 0 : HAMMER_KICK;
    let washWidth = 0;
    const mounted = game.mechanics?.mod;
    if (mounted && !trickle) {
      const pattern: Pattern = {
        angles: NOZZLES.hammer.angles,
        damage,
        push,
        width,
        reach: range,
        spread: 0,
        propDamage: 1,
        gap: false,
        rotorPhase: this.rotorTime,
        rotorRadius: 1,
        pierce: 0,
        secondaryScale: 1,
        heading,
        cost: price,
        recoil,
      };
      mounted.handler.pattern?.(this.context, mounted.frame, pattern);
      ({ damage, push, width, reach: range, cost: price, recoil } = pattern);
      washWidth = pattern.washWidth ?? 0;
      if (pattern.gap) {
        p.spraying = false;
        return;
      }
    }
    if (!trickle) {
      this.spend(price, 'hammer');
      if (recoil) this.recoil(ux, uz, recoil);
    }
    if (game.mechanics) game.mechanics.paid = !trickle;
    const speed = fitting.speed * (HAMMER_SLUG_SPEED / HOSE_SPEED);
    const slug: SlugRound = {
      x: p.x,
      z: p.z,
      ux,
      uz,
      travel: 0,
      range,
      width,
      damage,
      mass: push / speed,
      speed,
      pressure: 1,
      force,
      slot: game.selectedSlot,
      activation: trickle ? undefined : this.activations?.get('hammer'),
      slug: true,
      hits: new Set<number | string>(),
      momentum: 1,
      modifier,
      washWidth,
      trickle,
    };
    const rounds = (p.rounds ??= []);
    rounds.push(slug);
    if (!this.stepRound(slug, dt)) rounds.pop();
  }

  private fireHammer(kind: 'gau' | 'railgun', dt: number, cost: number) {
    const p = this.game.player;
    if (!dt || p.water + 1e-8 < cost) {
      p.hammerCharge = 0;
      return false;
    }
    const charge = p.hammerCharge ?? 0;
    if (kind === 'railgun') {
      // Shot age includes this step. Only time past cooldown counts toward charging.
      const available = p.railShot ? Math.min(dt, p.railShot.age - HAMMER_MODS.railgun.cooldown) : dt;
      if (available <= 1e-8) return false;
      p.hammerCharge = charge + available;
      if (p.hammerCharge < 1 - 1e-8) return false;
      p.hammerCharge = 0;
      return true;
    }
    p.hammerCharge = Math.min(1, charge + dt / 2);
    if (this.roundDelay > 1e-8) return false;
    this.roundDelay = (charge ? this.roundDelay : 0) + 1 / (4 + 14 * charge);
    return true;
  }

  private pressureAt(depth: number) {
    return rotorPressure(depth, this.pattern?.shapes?.radius?.(depth));
  }

  private get hulls(): readonly Hull[] {
    if (this.game.receiver) return this.exposedFaces();
    return this.game.yokai?.targets ?? this.enemies;
  }

  private electricalHit(unit: Hull, damage: number) {
    const status = this.activeContext?.statuses.get(unit.id);
    if (status?.arcShield && (status.shieldUntil ?? 0) > this.game.combatTick) {
      status.arcShield = false;
      return;
    }
    this.shockHydrogenic(unit);
    if (unit.hp <= 0) return;
    if ('kind' in unit) {
      if (this.game.mechanics) this.lastSource.set(unit.id, 'arc');
      this.loseHp(unit, this.hullDamage(unit, damage), 'arc', damage);
    } else if ('maxHp' in unit) this.hitFace(unit, damage, 'arc');
    else {
      applyHit(
        {
          kind: 'yokaiPart',
          id: unit.id,
          poolId: unit.id,
          geometry: unit,
          owner: unit,
          boss: this.game.yokai!,
        },
        { source: 'arc', amount: damage },
        this.game.observe,
      );
    }
  }

  private runAbility(source: 'pulse' | 'counterjet') {
    const mechanics = this.game.mechanics;
    if (!mechanics) return;
    for (const { handler } of mechanics.mounted.values()) handler.ability?.(this.context, source);
  }

  private stepZap(dt: number, held: boolean) {
    const { game } = this;
    const p = game.player;
    if (!(dt > 0)) return;
    const active = held && p.nozzle === 'conductor' && p.capacitor > 1e-8;
    if (!active) {
      if (this.zapStream) this.zapStream.step(dt, { held: false, origin: p, targets: [] });
      if (held && p.nozzle === 'conductor') {
        p.spraying = false;
        p.streamLanes.length = 0;
      }
      return;
    }
    const fitting = game.rules.nozzle.conductor;
    const modifier = compatible('conductor', p.mutator);
    const mod = game.rules.mod[modifier];
    const range = (7.6 + game.levels.reach * 1.5) * fitting.reach * mod.reach;
    if (!this.zapStream || this.zapRange !== range) {
      this.zapStream = new ZapStream({ config: { range }, rng: () => game.random() });
      this.zapRange = range;
    }
    // Flow Saver is a water mutator and never discounts the capacitor's draw.
    p.capacitor = Math.max(0, p.capacitor - dt * CONDUCTOR_CAPACITOR_DRAIN * fitting.consumption);
    if (p.capacitor <= 1e-8) p.capacitor = 0;
    p.spraying = true;
    p.streamLanes.length = 0;
    const { targets, byId } = this.zapTargets();
    const results = this.zapStream.step(dt, {
      held: true,
      origin: p,
      aim: p.aim,
      targets,
      visible: (from, to) => this.clearLane(from, to, distance(from, to)),
    });
    for (const result of results) this.applyZap(result, byId, p);
  }

  private zapTargets() {
    const targets: ZapTarget[] = [];
    const byId = new Map<number, Hull>();
    for (const hull of this.hulls) {
      if (hull.hp <= 0) continue;
      const radius = 'kind' in hull ? (hull.tuning ?? UNITS[hull.kind]).radius : hull.radius;
      targets.push({
        id: hull.id,
        x: hull.x,
        z: hull.z,
        radius,
        wet: hull.wet > 0,
        hp: hull.hp,
      });
      byId.set(hull.id, hull);
    }
    return { targets, byId };
  }

  private applyZap(result: ZapTickResult, byId: Map<number, Hull>, origin: Point) {
    const { game } = this;
    const fromById = new Map<number, Point>();
    for (const arc of result.arcs) {
      if (arc.toId !== null) fromById.set(arc.toId, arc.from);
      game.events.push({
        kind: 'arc',
        from: { x: arc.from.x, z: arc.from.z },
        at: { x: arc.to.x, z: arc.to.z },
      });
    }
    if (!result.fired) return;
    const primary = result.arcs[0];
    if (primary && primary.toId !== null) game.signal('crackle', primary.to);
    let bonus = 0;
    if (result.effects.length && game.survivors.capacitorCharge > 0) {
      bonus = 3;
      game.survivors.capacitorCharge--;
    }
    for (const effect of result.effects) {
      const unit = byId.get(effect.id);
      if (!unit || unit.hp <= 0) continue;
      this.zapEffect(unit, effect, effect.damage + bonus, fromById.get(effect.id) ?? origin);
    }
  }

  private zapEffect(unit: Hull, effect: ZapEffect, damage: number, from: Point) {
    const status = this.activeContext?.statuses.get(unit.id);
    if (status?.arcShield && (status.shieldUntil ?? 0) > this.game.combatTick) {
      status.arcShield = false;
      return;
    }
    this.shockHydrogenic(unit);
    if (unit.hp <= 0) return;
    if ('kind' in unit) {
      const attack = this.sourceAttack('conductor', 0);
      this.soak(unit, damage, 0, true, from, 0, 'conductor', undefined, false, false, 0, attack);
      if (unit.hp <= 0) return;
      if (unit.target || unit.threat || unit.windup) this.endWindup(unit);
      unit.scrambleUntil = this.elapsed + effect.scramble.duration;
      unit.scrambleDx = effect.scramble.dx;
      unit.scrambleDz = effect.scramble.dz;
      unit.scrambleSpeed = effect.scramble.speed;
      if (effect.slow) this.applyZapSlow(unit, effect.slow.amount, effect.slow.duration);
    } else if ('maxHp' in unit) {
      this.hitFace(unit, damage, 'conductor');
    } else {
      applyHit(
        {
          kind: 'yokaiPart',
          id: unit.id,
          poolId: unit.id,
          geometry: unit,
          owner: unit,
          boss: this.game.yokai!,
        },
        { source: 'conductor', amount: damage, direct: true },
        this.game.observe,
      );
    }
  }

  /** Electric discharge ruptures bubble-covered hulls through the W06 mechanic. */
  private shockHydrogenic(unit: Hull) {
    const handler = this.game.mechanics?.mounted.get('W06')?.handler;
    if (handler instanceof Hydrogenic) handler.discharge(this.context, unit);
  }

  /** Applies the Conductor's unsoaked slow through the shared status fields. */
  private applyZapSlow(unit: Unit, amount: number, duration: number) {
    const status = this.context.status(unit);
    const tick = this.game.combatTick;
    const active = (status.slowUntil ?? 0) > tick;
    // A stronger active slow (e.g. foam wall) is left untouched.
    if (active && (status.slow ?? 0) > amount) return;
    const until = tick + Math.max(1, Math.round(duration / ZAP_TICK_SECONDS));
    status.slow = Math.max(0, Math.min(1, amount));
    status.slowUntil = Math.max(status.slowUntil ?? 0, until);
  }

  private recoil(ux: number, uz: number, kick: number, grounded = false) {
    kick *= this.activeContext?.modifiers.recoil ?? 1;
    const p = this.game.player;
    if (!grounded && !p.gliding) return;
    p.dashTime = 0;
    const v = p.glideVelocity;
    v.x -= ux * kick;
    v.z -= uz * kick;
    const speed = Math.hypot(v.x, v.z);
    if (speed > RECOIL_LIMIT) {
      v.x *= RECOIL_LIMIT / speed;
      v.z *= RECOIL_LIMIT / speed;
    }
  }

  lastDrop() {
    const { game } = this;
    if (!game.survivors.lastDrop) return;
    const p = game.player;
    const force = 1 + game.levels.force * 0.19;
    const fan = JET_SPOKES.map((_, i) => {
      const angle = (2 * Math.PI * i) / (JET_SPOKES.length - 1);
      const x = Math.cos(angle);
      const z = Math.sin(angle);
      const d = this.trace(x, z, JET_RANGE);
      return { x: p.x + x * d, z: p.z + z * d };
    });
    const origin = { x: p.x, z: p.z };
    game.events.push({ kind: 'counterjet', from: origin, at: origin, fan });
    this.launchJet(p, 0, 0, force, fan);
    game.signal('burst', p, JET_CORE);
  }

  private counterjet(ux: number, uz: number, force: number) {
    const { game } = this;
    const p = game.player;
    this.recoil(ux, uz, 4);
    this.threats.startCounterjet(ux, uz);
    const fan = JET_SPOKES.map(({ forward, lateral, reach }) => {
      const x = ux * forward - uz * lateral;
      const z = uz * forward + ux * lateral;
      const d = this.trace(x, z, reach);
      return { x: p.x + x * d, z: p.z + z * d };
    });
    game.events.push({
      kind: 'counterjet',
      from: { x: p.x, z: p.z },
      at: { x: p.x, z: p.z },
      fan,
    });
    this.launchJet(p, ux, uz, force, fan);
    game.signal('burst', p, JET_CORE);
  }

  private launchJet(p: Point, ux: number, uz: number, force: number, fan: Point[]) {
    this.jets.push({
      source: ux || uz ? 'counterjet' : 'lastDrop',
      x: p.x,
      z: p.z,
      ux,
      uz,
      force,
      fan,
      from: { x: p.x, z: p.z },
      fromY: 0.56,
      height: 0.56,
      id: ++this.serial,
      lane: 0,
      strands: 1,
      speed: JET_SPEED,
      mass: projectileMass(COUNTERJET_SHOVE * force, 42),
      width: 0.92,
      travel: 0,
      range: JET_RANGE,
      activation: ux || uz ? this.activations?.get('counterjet') : undefined,
      hit: new Set(),
      cells: new Set(),
      blocked: Infinity,
    });
  }

  private advanceJets(dt: number) {
    let live = 0;
    for (const jet of this.jets) {
      const start = jet.travel;
      jet.travel = Math.min(jet.range, start + dt * jet.speed);
      this.activation = jet.activation;
      this.jetHits(jet, start);
      this.activation = undefined;
      this.flights.push(jet);
      if (jet.source === 'counterjet' && start < jet.blocked) {
        const { ux, uz } = jet;
        const at = { x: jet.x + ux * start, z: jet.z + uz * start };
        const step = jet.travel - start;
        const core = Math.max(0, Math.min(step, JET_CORE - start));
        this.washedProps.clear();
        const wall: WallContact = { cells: jet.cells };
        const limit = this.trace(ux, uz, step, 0, 0, at, wall);
        if (wall.stopped) jet.blocked = start + limit;
        if (core) {
          const power = jetDamage(start + Math.min(core, limit)) * jet.force;
          this.trace(ux, uz, core, 0.88, power, at, wall);
        }
        const moved = limit;
        this.game.scrap.jet(
          at,
          ux,
          uz,
          moved,
          jet.width + start * 0.26,
          impulse(jet.mass, jet.speed, 1),
          0.26,
        );
      }
      if (jet.travel < jet.range) this.jets[live++] = jet;
    }
    this.jets.length = live;
  }

  private jetHits(p: Jet, start: number) {
    const { game } = this;
    const { force, ux, uz } = p;
    const radial = !ux && !uz;
    const attack = this.jetAttack(force);
    for (const unit of this.hulls) {
      const dx = unit.x - p.x;
      const dz = unit.z - p.z;
      if (unit.hp <= 0 || (!radial && !inCounterjet(dx * ux + dz * uz, dz * ux - dx * uz))) continue;
      const d = Math.hypot(dx, dz);
      if (d >= JET_RANGE || d > p.travel || d < start || p.hit.has(unit)) continue;
      const along = dx * ux + dz * uz;
      if (along > p.blocked && Math.abs(dx * uz - dz * ux) < 0.5) continue;
      if (d > 0 && this.trace(dx / d, dz / d, d, 0, 0, p) < d - 0.00001) continue;
      p.hit.add(unit);
      game.signal('splash', unit);
      if ('maxHp' in unit) {
        if (d < JET_CORE) this.hitFace(unit, jetDamage(d) * force, 'counterjet');
        continue;
      }
      if (!('kind' in unit)) {
        const boss = game.yokai!;
        const x = radial && d ? dx / d : ux;
        const z = radial && d ? dz / d : uz;
        if (d < JET_CORE && !boss.deflect(p, unit.x, unit.z, x, z, false, p))
          boss.damage(unit, jetDamage(d) * force);
        continue;
      }
      const shove = impulse(p.mass, p.speed, 1) * (1 - (d / JET_RANGE) ** 3);
      if (d < JET_CORE)
        this.soak(
          unit,
          jetDamage(d) * force,
          shove,
          true,
          p,
          0,
          'counterjet',
          undefined,
          true,
          true,
          undefined,
          attack,
        );
      else this.shove(unit, shove * this.hardnessScales(unit, attack).shove, p);
      this.armLaunch(unit);
    }
  }

  private spendPulse() {
    const p = this.game.player;
    const pulse = this.game.rules.ability.pulse;
    if (!pulse.enabled || p.pulseCooldown > 0 || p.water < pulse.cost) return false;
    this.spend(pulse.cost, 'pulse');
    p.pulseCooldown = pulse.cooldown;
    this.grazeCredit = 0;
    return true;
  }

  private spend(amount: number, source: string = this.game.player.nozzle) {
    const p = this.game.player;
    const used = Math.min(amount, p.water);
    p.water -= used;
    if (this.game.observe) {
      if ((source === p.nozzle && !isWater(p.nozzle)) || source === 'gau' || source === 'railgun')
        this.request(source, used);
      this.game.observe.resource(
        this.activations?.get(source) ?? source,
        'water',
        p.water + used,
        p.water,
      );
    }
    this.game.liters += used;
  }

  private sweep(
    ux: number,
    uz: number,
    reach: number,
    width: number,
    spread: number,
    damage: number,
    push: number,
    wash: number,
    p: Point,
    wall?: WallContact,
  ) {
    const game = this.game;
    if (wall) wall.stopped = false;
    if (this.practice) {
      // The garage plates are contact sensors, not solid cover. Sample the swept
      // segment at the plate plane so the same shot can still show its full reach.
      if (!uz) return reach;
      for (const plate of this.enemies) {
        const depth = (plate.z - p.z) / uz;
        if (depth <= 0 || depth > reach) continue;
        if (Math.abs(p.x + depth * ux - plate.x) > width + depth * spread) continue;
        const scale = this.pattern?.shapes?.fan?.(this.laneIndex).damage ?? 1;
        this.washedUnits.add(plate, scale, this.laneIndex);
      }
      return reach;
    }
    // A continuous jet stops at the nearest visible bot and must not wet
    // pavement or break props beyond that point.
    const railgun = this.cast?.modifier === 'railgun';
    const hitSet = this.pattern?.pierce ? this.cast!.hit : this.roundPierce ? this.roundHits : undefined;
    const pierced = hitSet?.size ?? 0;
    const contacts: { unit: Hull; entry: number }[] | undefined =
      (railgun || this.pattern?.pierce || this.roundPierce) && !game.yokai && !game.receiver
        ? []
        : undefined;
    const maxHits =
      (this.pattern?.pierce || this.roundPierce || HAMMER_MODS.railgun.penetrations) + 1 - pierced;
    let limit = contacts ? this.trace(ux, uz, reach, 0, 0, p) : reach;
    let first: Hull | undefined;
    let device: Device | undefined;
    if (this.activeContext)
      for (const item of this.activeContext.devices) {
        if (item.hp <= 0) continue;
        const entry = hullEntry(item.x - p.x, item.z - p.z, ux, uz, item.radius + width, limit);
        if (entry >= limit) continue;
        limit = entry;
        device = item;
      }
    for (const unit of this.hulls) {
      if (hitSet?.has(unit.id)) continue;
      const dx = unit.x - p.x;
      const dz = unit.z - p.z;
      const forward = dx * ux + dz * uz;
      if (unit.hp <= 0 || forward < 0) continue;
      let radius = 'kind' in unit ? (unit.tuning ?? UNITS[unit.kind]).radius : unit.radius;
      if (railgun && 'kind' in unit && unit.airdropped) radius *= 0.76;
      const fullRadius = railgun || this.cast?.source === 'shrapnel';
      // Gatling rounds collide with the whole hull: the projectile radius adds to
      // the enemy's real body radius, so any part of the silhouette can be hit.
      const bodyRadius = this.sweepingGau ? radius + width : radius;
      if (forward > limit + bodyRadius) continue;
      const side = Math.abs(dx * uz - dz * ux);
      let entry: number;
      if (this.sweepingGau) {
        if (side > bodyRadius) continue;
        entry = Math.max(0, forward - Math.sqrt(bodyRadius * bodyRadius - side * side));
      } else {
        const outside = Math.max(0, side - (width + forward * spread));
        const reach = fullRadius ? radius : radius * 0.45;
        if (outside > reach) continue;
        // Preserve the aim tolerance, but stop the jet at the leading surface.
        // A large bot can intercept a lane before one with a nearer center.
        entry = Math.max(0, forward - Math.sqrt(radius * radius - outside * outside));
      }
      if (entry > limit || (entry === limit && first && first.id < unit.id)) continue;
      // Never let an edge or a body protruding through cover take the hit.
      const d = Math.hypot(dx, dz);
      if (d > 0 && this.trace(dx / d, dz / d, d, 0, 0, p) < d - 0.00001) continue;
      if (contacts) {
        // Keep only the nearest surfaces, independent of spawn order.
        let i = contacts.length;
        while (i > 0) {
          const prev = contacts[i - 1];
          if (prev.entry < entry || (prev.entry === entry && prev.unit.id < unit.id)) break;
          i--;
        }
        if (i === maxHits) continue;
        if (contacts.length === maxHits) contacts.pop();
        contacts.splice(i, 0, { unit, entry });
        if (contacts.length === maxHits) limit = contacts[maxHits - 1].entry;
        continue;
      }
      first = unit;
      limit = entry;
    }
    const clipped = this.trace(ux, uz, limit, wash, damage, p, wall);
    if (contacts) {
      for (const [i, hit] of contacts.entries()) {
        if (hit.entry > clipped || (hit.entry === clipped && wall?.stopped)) break;
        const scale = (pierced || i) && this.pattern?.pierce ? this.pattern.secondaryScale : 1;
        this.washedUnits.add(hit.unit, scale);
      }
      if (wall && contacts.length === maxHits) wall.stopped = true;
    }
    if (device && !first && clipped === limit && !wall?.stopped) {
      this.washedDevices.add(device, 1, this.laneIndex);
      if (wall) wall.stopped = true;
    }
    const strip = this.pattern?.washWidth ?? this.roundWashWidth;
    if (strip && wash && this.cast?.slot !== undefined)
      game.mechanics?.mounted
        .get(this.cast.modifier)
        ?.handler.wash?.(this.context, p, ux, uz, clipped, strip);
    if (first && clipped === limit && !wall?.stopped) {
      if (
        'kind' in first ||
        'maxHp' in first ||
        !game.yokai!.deflect(
          this.cast ?? p,
          p.x + ux * clipped,
          p.z + uz * clipped,
          ux,
          uz,
          railgun,
          this.cast,
        )
      )
        this.washedUnits.add(
          first,
          this.pattern?.shapes?.fan?.(this.laneIndex).damage ?? 1,
          this.laneIndex,
        );
      if (wall) wall.stopped = true;
    }
    game.scrap.jet(p, ux, uz, clipped, width, push, spread);
    return clipped;
  }

  /** Grid-boundary traversal; cleaning, prop damage and visible endpoints use the same clipping. */
  private trace(
    ux: number,
    uz: number,
    reach: number,
    wash = 0,
    damage = 0,
    p: Point = this.game.player,
    wall?: WallContact,
    staticOnly = false,
  ) {
    const { game } = this;
    if (this.practice) return reach;
    if (!staticOnly && game.covers.length) {
      const stop = clipDistance(
        p.x,
        p.z,
        ux,
        uz,
        reach,
        game.covers,
        0,
        wall === this.bulletContact || !!this.cast,
      );
      if (stop <= reach) {
        reach = stop;
        if (wall) wall.stopped = true;
      }
    }
    let axis: WallContact['axis'];
    const x = p.x + WIDTH / 2,
      z = p.z + DEPTH / 2;
    let col = Math.floor(x),
      row = Math.floor(z);
    const stepX = Math.sign(ux),
      stepZ = Math.sign(uz);
    const strideX = Math.abs(ux) > 1e-8 ? 1 / Math.abs(ux) : Infinity;
    const strideZ = Math.abs(uz) > 1e-8 ? 1 / Math.abs(uz) : Infinity;
    let nextX = Number.isFinite(strideX) ? (stepX > 0 ? col + 1 - x : x - col) * strideX : Infinity;
    let nextZ = Number.isFinite(strideZ) ? (stepZ > 0 ? row + 1 - z : z - row) * strideZ : Infinity;
    let t = 0;
    while (t <= reach) {
      const i = col < 0 || row < 0 || col >= WIDTH || row >= DEPTH ? NO_CELL : row * WIDTH + col;
      if (game.shotBlocked(i) || (damage && this.washedProps.has(i))) {
        if (wall) wall.stopped = true;
        if (wall && (!wall.cells || this.cast?.modifier === 'bank') && axis && i !== NO_CELL) {
          const tile = game.map.tiles[i];
          const district = game.map.district;
          const fixedFace =
            tile.solid &&
            rimDistance(tile, district) >= 0 &&
            !(district === 'europe' && canal(tile) === 'water');
          if (fixedFace || game.obstacle(i)?.kind === 'barrier') wall.axis = axis;
        }
        if (damage && !this.washedProps.has(i)) {
          this.washedProps.add(i);
          game.scenery.strike(i, damage);
        }
        return t;
      }
      if (wash && !wall?.cells?.has(i)) {
        wall?.cells?.add(i);
        const scrub = this.pattern?.shapes?.fan?.(this.laneIndex).scrub;
        if (scrub && game.map.tiles[i].dirt > 0) {
          this.scrubbed = i;
          game.clean(i, wash * scrub);
          if (wall) wall.stopped = true;
          return t;
        }
        if (i !== this.scrubbed) game.clean(i, wash);
      }
      if (nextX < nextZ) {
        axis = 'x';
        t = nextX;
        col += stepX;
        nextX += strideX;
      } else {
        axis = 'z';
        t = nextZ;
        row += stepZ;
        nextZ += strideZ;
      }
    }
    return reach;
  }

  private echoPath(from: Point, to: Point, gap: number) {
    return !gap || this.trace((to.x - from.x) / gap, (to.z - from.z) / gap, gap, 0, 0, from) === gap;
  }

  private hullDamage(unit: Unit, damage: number, penetration = 0) {
    if (unit.kind !== 'market' || unit.open) return damage;
    const bypass = armorBypass(penetration, unit.corrosion);
    return damage * (1 - this.game.rules.combat.market.armor * (1 - bypass));
  }

  clearEchoes() {
    this.echoFronts.length = 0;
    this.echoHits.clear();
  }

  private emitEcho({ x, z, kind }: Unit, rank: number, hop: number, inherited?: number) {
    const { mass } = UNITS[kind];
    const base = (mass >= 7 ? BOSS_ECHO : mass >= 3 ? HEAVY_ECHO : LIGHT_ECHO)[rank - 1];
    // Freeze the location and rank at launch. Relay size follows its wreck;
    // damage can only decay, even when a light wreck finishes a boss.
    this.echoFronts.push({
      x,
      z,
      rank,
      hop,
      radius: 0,
      reach: base.radius,
      damage: inherited ?? base.damage,
      lastId: this.nextId,
    });
    this.game.events.push({ kind: 'echo', at: { x, z }, strength: base.radius, echoHop: hop });
  }

  private advanceEchoes(dt: number) {
    const fronts = this.echoFronts;
    const count = fronts.length; // Children start at radius zero and wait for the next tick.
    for (const front of fronts) front.radius = Math.min(front.reach, front.radius + dt * ECHO_SPEED);
    for (const target of this.enemies) {
      if (target.hp <= 0 || this.echoHits.has(target.id)) continue;
      let hit: EchoFront | undefined;
      for (let i = 0; i < count; i++) {
        const front = fronts[i];
        if (
          target.id > front.lastId ||
          front.blocked?.has(target.id) ||
          (hit && hit.damage >= front.damage)
        )
          continue;
        const gap = distance(front, target);
        if (gap > front.radius) continue;
        // A front passes a moving target only once. Leaving cover later isn't a hit.
        if (this.echoPath(front, target, gap)) hit = front;
        else (front.blocked ??= new Set()).add(target.id);
      }
      if (!hit) continue;
      this.echoHits.add(target.id);
      const applied = this.hullDamage(target, hit.damage);
      this.loseHp(target, applied, 'echo', hit.damage);
      if (target.hp <= 0) {
        target.stun = 0;
        if (hit.hop < ECHO_HOPS) this.emitEcho(target, hit.rank, hit.hop + 1, applied * ECHO_RETAINED);
      } else if (hit.hop <= 3) this.stunUnit(target, ECHO_STUN);
    }
    let keep = 0;
    for (const front of fronts) if (front.radius < front.reach) fronts[keep++] = front;
    fronts.length = keep;
    if (!keep) this.echoHits.clear();
  }

  sideHit(unit: Unit, damage: number, shot?: WaspShot) {
    this.soak(unit, damage, 0);
    if (shot) this.transfer(unit, shot.ux, shot.uz, impulse(shot.mass, shot.speed, 1));
  }

  private splash(unit: Unit, source: string) {
    const tick = this.game.combatTick;
    if (tick < (unit.splashReady ?? 0)) return;
    unit.splashReady = tick + 36;
    if (!this.splashes.launch(this.context, unit, source)) this.game.signal('waterHit', unit, 0.3);
  }

  private douse(unit: Enemy, exposure: number) {
    if (unit.hp <= 0 || exposure <= 0) return;
    unit.soakTick = this.exposureTick;
    if (unit.wet > 0) {
      unit.wet = Math.max(unit.wet, Math.min(1, unit.wet + exposure / WET_REFRESH_SECONDS));
      return;
    }
    const mass = ((unit as Unit).tuning ?? UNITS[unit.kind]).mass;
    const next = Math.min(1, (unit.soak ?? 0) + exposure / soakSeconds(mass));
    if (next >= 1) {
      unit.soak = 1;
      unit.wet = 1;
    } else unit.soak = next;
  }

  private ageWet(unit: Enemy, dt: number) {
    if (!dt || unit.soakTick === this.exposureTick) return;
    if (unit.wet > 0) {
      const duration = this.game.rules.combat.status.wet;
      unit.wet = Math.max(0, unit.wet - (duration > 0 ? dt / duration : 1));
      if (!unit.wet) unit.soak = 0;
      return;
    }
    if (unit.soak) unit.soak = Math.max(0, unit.soak - dt / SOAK_DECAY_SECONDS);
  }

  private soak(
    unit: Unit,
    damage: number,
    push: number,
    direct = false,
    p: Point = this.game.player,
    penetration = 0,
    source: string = direct ? this.game.player.nozzle : 'automatic',
    castSlot?: 0 | 1,
    wet = true,
    contact = direct,
    exposure = SOAK_BURST_SECONDS,
    attack?: AttackProfile,
  ) {
    if (unit.hp <= 0) return;
    const mechanics = this.game.mechanics;
    if (mechanics) {
      const paid =
        direct &&
        ((source === this.game.player.nozzle && mechanics.paid) ||
          source === 'gau' ||
          source === 'railgun');
      const event = {
        target: unit,
        source,
        direct,
        damage,
        push,
        from: p,
        secondary: !direct,
        paidSlot: this.cast ? castSlot : (castSlot ?? (paid ? this.game.selectedSlot : undefined)),
        modifier: this.cast?.modifier,
        heading: this.cast?.heading,
      };
      mechanics.impact(event);
      ({ damage, push, from: p } = event);
      this.lastSource.set(unit.id, source);
    }
    if (attack) {
      const scales = this.hardnessScales(unit, attack);
      damage *= scales.damage;
      push *= scales.shove;
    }
    if (direct) unit.directHit = 0.95;
    const applied = this.hullDamage(unit, damage, penetration);
    this.loseHp(unit, applied, source, damage, direct);
    if (wet) {
      this.douse(unit, exposure);
      if (contact && castSlot !== undefined) this.splash(unit, source);
    }
    if (unit.kind === 'permit' && unit.target && unit.hp > 0) {
      unit.windupDamage += applied;
      if (unit.windupDamage >= PERMIT_INTERRUPT) {
        this.endWindup(unit);
        unit.cooldown = 1.4;
        this.game.signal('splash', unit, 1.7);
      }
    }
    if (push) this.shove(unit, push, p);
  }

  private transfer(unit: Unit, dx: number, dz: number, momentum: number) {
    const mass = (unit.tuning ?? UNITS[unit.kind]).mass;
    unit.vx += (dx * momentum) / mass;
    unit.vz += (dz * momentum) / mass;
  }

  private shove(unit: Unit, push: number, p: Point) {
    if ((this.activeContext?.statuses.get(unit.id)?.braceUntil ?? 0) > this.game.combatTick) push *= 0.5;
    const dx = unit.x - p.x;
    const dz = unit.z - p.z;
    const pushFactor =
      push / (Math.max(0.1, Math.hypot(dx, dz)) * (unit.tuning ?? UNITS[unit.kind]).mass);
    unit.vx += dx * pushFactor;
    unit.vz += dz * pushFactor;
  }

  wake(ux: number, uz: number) {
    const { player, events } = this.game;
    const left = this.trace(ux, uz, WAKE_REACH);
    const right = this.trace(-ux, -uz, WAKE_REACH);
    for (const length of [left, -right]) {
      const at = { x: player.x + ux * length, z: player.z + uz * length };
      events.push({ kind: 'wake', from: { x: player.x, z: player.z }, at });
    }
    for (const unit of this.enemies) {
      const dx = unit.x - player.x,
        dz = unit.z - player.z;
      const side = dx * ux + dz * uz;
      if (unit.hp <= 0 || side < -right || side > left) continue;
      const spec = UNITS[unit.kind];
      if (Math.abs(dx * uz - dz * ux) > 0.34 + spec.radius) continue;
      const d = Math.hypot(dx, dz);
      if (d > WAKE_REACH || (d > 0 && this.trace(dx / d, dz / d, d) < d)) continue;
      const push = (side < 0 ? -5 : 5) / spec.mass;
      unit.vx += ux * push;
      unit.vz += uz * push;
    }
  }

  private serviceDefenses(step: number) {
    if (step <= 0) return;
    const { siege, sprays } = this.defenseFlights;
    for (let i = siege.length - 1; i >= 0; i--) {
      const packet = siege[i];
      const result = packet.advance(this.game, step);
      if (result === 'flying') continue;
      siege.splice(i, 1);
      if (result === 'blocked') continue;
      const before = this.game.player.hp;
      this.landArea(packet.kind, packet.impact, packet.damage, !!packet.lot);
      if (this.game.player.hp < before) packet.kick(this.game);
    }

    this.sprinklerClock += step;
    const dt = this.sprinklerClock;
    const firstNew = sprays.length;
    if (dt + 1e-8 >= 0.2) {
      this.sprinklerClock = 0;
      this.fireDefenses(dt);
    }

    const sprinklerRate = this.game.rules.defense.sprinkler.damage;
    for (let i = sprays.length - 1; i >= 0; i--) {
      const spray = sprays[i];
      const previous = spray.radius;
      if (i < firstNew) spray.advance(this.game, step);
      const exposure = sprinklerRate > 0 ? spray.damage / sprinklerRate : SOAK_BURST_SECONDS;
      for (const unit of this.hulls) {
        if (unit.hp <= 0) continue;
        const damage = spray.contact(unit, previous);
        if (!damage) continue;
        if ('kind' in unit)
          this.soak(
            unit,
            damage,
            spray.push(damage),
            false,
            spray,
            0,
            'sprinkler',
            undefined,
            true,
            false,
            exposure,
          );
        else if ('maxHp' in unit) this.hitFace(unit, damage, 'sprinkler');
        else this.game.yokai!.damage(unit, damage);
      }
      if (spray.radius >= spray.range) sprays.splice(i, 1);
    }
    if (this.cabinets.length) this.powerGrid();
  }

  private fireDefenses(dt: number) {
    const game = this.game;
    const interval = SPRINKLER_PULSES[game.levels.sprinkler] ?? SPRINKLER_PULSES[3];
    this.injectionClock += dt;
    const injection = this.injectionClock + 1e-8 >= interval;
    if (injection) this.injectionClock -= interval;
    this.exposedUtilities.length = 0;
    const relay = this.relay;
    this.relay = undefined;
    for (let i = game.deployables.length - 1; i >= 0; i--) {
      const item = game.deployables[i];
      if (item.hp <= 0) continue;
      if (item.kind === 'cabinet') {
        this.exposedUtilities.push(item);
        item.chargeCooldown = Math.max(0, (item.chargeCooldown ?? 0) - dt);
        if (item.chargeCooldown < 1e-8) {
          item.chargeCooldown = 0;
          this.cabinets.push(item);
        }
        continue;
      }
      if (item.kind === 'tap' || item.kind === 'sprinkler') this.exposedUtilities.push(item);
      if (item.kind === 'sprinkler') {
        const extra = injection || item === relay || item.primed === true;
        if (extra) item.primed = false;
        this.defenseFlights.spray(game, item, dt, this.sprinklerPressure(item), extra);
      } else if (item.kind === 'planter') {
        for (let z = -1; z <= 1; z++) {
          for (let x = -1; x <= 1; x++) {
            if (!x || !z) game.clean(cellAt(item.x + x, item.z + z), dt * 0.36);
          }
        }
      }
    }
  }

  private readonly cabinets: Deployable[] = [];
  private readonly conductive = new Int16Array(25);
  private readonly parentSlots = new Int8Array(25);
  private readonly depths = new Uint8Array(25);
  private readonly linkedUnits = new Set<Hull>();
  private readonly linkedEdges = new Set<number>();
  private readonly candidates: Hull[] = [];
  private readonly targetSlots = new Uint8Array(3);

  private powerGrid() {
    const { map, blocked } = this.game;
    if (this.cabinets.length > 1) this.cabinets.sort((a, b) => cellAt(a.x, a.z) - cellAt(b.x, b.z));
    for (const box of this.cabinets) {
      const count = conductingCells(
        map,
        cellAt(box.x, box.z),
        blocked,
        this.conductive,
        this.parentSlots,
        this.depths,
      );
      if (!count) continue;
      this.findLoads(count);
      // All heads select their three before damage. Shared loads go to the first source.
      for (let i = 0; i < this.candidates.length; i++) {
        const target = this.candidates[i];
        if (this.linkedUnits.has(target)) continue;
        if (!box.chargeCooldown) {
          box.chargeCooldown = 2;
          this.game.signal('crackle', box);
        }
        this.linkedUnits.add(target);
        this.lightPath(this.targetSlots[i]);
      }
    }
    for (const target of this.linkedUnits) this.electricalHit(target, 8);
    this.linkedUnits.clear();
    this.linkedEdges.clear();
    this.candidates.length = this.cabinets.length = 0;
  }

  private findLoads(count: number) {
    const best = this.candidates;
    const slots = this.targetSlots;
    best.length = 0;
    for (const unit of this.hulls) {
      if (unit.hp <= 0 || ('kind' in unit && unit.kind === 'drone')) continue;
      const cell = cellAt(unit.x, unit.z);
      let slot = 0;
      while (slot < count && this.conductive[slot] !== cell) slot++;
      if (slot === count) continue;
      let rank = 0;
      for (; rank < best.length; rank++) {
        const delta = this.depths[slot] - this.depths[slots[rank]];
        if (delta < 0 || (!delta && unit.id < best[rank].id)) break;
      }
      if (rank === 3) continue;
      for (let i = Math.min(2, best.length); i > rank; i--) {
        best[i] = best[i - 1];
        slots[i] = slots[i - 1];
      }
      best[rank] = unit;
      slots[rank] = slot;
    }
  }

  private lightPath(slot: number) {
    const tiles = this.game.map.tiles;
    while (slot > 0) {
      const child = this.conductive[slot];
      slot = this.parentSlots[slot];
      const parent = this.conductive[slot];
      const key = Math.min(child, parent) * tiles.length + Math.max(child, parent);
      if (this.linkedEdges.has(key)) continue;
      this.linkedEdges.add(key);
      this.game.events.push({ kind: 'arc', from: tiles[parent], at: tiles[child] });
    }
  }

  nearestRelay<T extends Point = Deployable>(preview?: T) {
    let best: T | Deployable | undefined;
    let range = RELAY_RADIUS;
    let index = Infinity;
    const { deployables, player } = this.game;
    for (let i = preview ? -1 : 0; i < deployables.length; i++) {
      const item = i === -1 ? preview! : deployables[i];
      if (i >= 0 && (deployables[i].kind !== 'sprinkler' || deployables[i].hp <= 0)) continue;
      const gap = distance(player, item);
      if (gap > range) continue;
      const cell = cellAt(item.x, item.z);
      if (gap === range && cell >= index) continue;
      if (gap && this.trace((item.x - player.x) / gap, (item.z - player.z) / gap, gap) < gap) continue;
      best = item;
      range = gap;
      index = cell;
    }
    return best;
  }

  unlink(item: Deployable) {
    if (this.relay === item) this.relay = undefined;
  }

  private sprinklerPressure(item: Deployable) {
    let neighbors = 0;
    for (const { x, z } of SUPPLY_OFFSETS) {
      const other = this.game.obstacle(cellAt(item.x + x, item.z + z));
      if (other?.kind === 'sprinkler' && ++neighbors === 3) break;
    }
    return 1 / (1 + neighbors / 3);
  }

  private refreshPriorityRoutes(dt: number) {
    this.priorityClock -= dt;
    if (this.priorityClock > 0) return;
    const needsCondemnation = this.enemies.some(
      (unit) => unit.kind === 'developer' && unit.hp > 0 && !this.inHuntRange(unit),
    );
    const needsUtilities = this.enemies.some(
      (unit) => unit.kind === 'inspector' && unit.hp > 0 && !this.inHuntRange(unit),
    );
    const needsPursuit = this.enemies.some(
      (unit) => unit.kind !== 'drone' && unit.hp > 0 && this.inHuntRange(unit),
    );
    this.priorityClock = 0.2;
    if (needsPursuit) {
      // One shared field for all pursuers, not an A* search per actor per frame.
      const { player, blocked } = this.game;
      const cell = cellAt(player.x, player.z);
      this.pursuit.clear();
      if (!blocked(cell)) {
        this.pursuit.seed(cell);
        this.pursuit.fill(blocked);
      }
    } else this.pursuit.clear();
    if (needsCondemnation) this.routeToDamagedProperty();
    if (needsUtilities) this.routeToUtilities();
  }

  private inHuntRange(unit: Unit) {
    const { player } = this.game;
    const bonus = unit.kind === 'courier' ? COURIER_BONUS_RANGE : 0;
    const range = (unit.pursuingPlayer ? LOSE_RANGE : HUNT_RANGE) + bonus;
    return (unit.x - player.x) ** 2 + (unit.z - player.z) ** 2 <= range ** 2;
  }

  private routeToDamagedProperty() {
    const { map, blocked } = this.game;
    const route = this.condemnation;
    route.clear();
    for (let k = 0; k < map.objectives.length; k++) {
      const objective = map.objectives[k];
      if (!this.game.attackable(k) || !isCondemnable(objective)) continue;
      for (let i = 0; i < map.tiles.length; i++) {
        if (!blocked(i) && frontage(objective, map.tiles[i])) route.seed(i, k);
      }
    }
    route.fill(blocked);
  }

  private routeToUtilities() {
    const { blocked, deployables } = this.game;
    const route = this.utilities;
    route.clear();
    for (const item of deployables) {
      if (item.kind === 'barrier') continue;
      for (let z = -1; z <= 1; z++) {
        for (let x = -1; x <= 1; x++) {
          if (Math.abs(x) + Math.abs(z) > 1) continue;
          const index = cellAt(item.x + x, item.z + z);
          if (!blocked(index)) route.seed(index);
        }
      }
    }
    route.fill(blocked);
  }

  // Do not plow scenery behind a heavy, even while that hull is on ram cooldown.
  clipDash(from: Point, to: Point) {
    const dx = to.x - from.x,
      dz = to.z - from.z;
    const length = Math.hypot(dx, dz);
    if (!length) return false;
    const ux = dx / length,
      uz = dz / length;
    let stop = Infinity;
    for (const unit of this.enemies) {
      const spec = UNITS[unit.kind];
      if (unit.hp <= 0 || unit.kind === 'drone' || spec.mass < 3) continue;
      const reach = 0.29 + spec.radius;
      const rx = unit.x - from.x,
        rz = unit.z - from.z;
      const entry = hullEntry(rx, rz, ux, uz, reach, length);
      if (entry > length || entry >= stop) continue;
      const at = { x: from.x + ux * entry, z: from.z + uz * entry };
      if (this.echoPath(at, unit, distance(at, unit))) stop = entry;
    }
    if (stop === Infinity) return false;
    to.x = from.x + ux * stop;
    to.z = from.z + uz * stop;
    return true;
  }

  /** Sweep the collision-resolved path. Return the fraction of momentum left. */
  ramGlide(from: Point, to: Point, speed: number, dashing = false) {
    if (speed < GLIDE_MIN_SPEED) return 1;
    const initial = speed;
    const contacts = this.glideContacts;
    contacts.length = 0;
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const length = Math.hypot(dx, dz);
    if (!dashing && length < 1e-4) return 1;
    const v = this.game.player.glideVelocity;
    const ux = length ? dx / length : v.x / speed;
    const uz = length ? dz / length : v.z / speed;
    const face = this.game.receiver?.active;
    if (
      face &&
      speed >= GLIDE_RAM_SPEED &&
      distance(from, face) > face.radius + 0.29 &&
      hullEntry(face.x - from.x, face.z - from.z, ux, uz, face.radius + 0.29) <= length &&
      this.clearLane(from, face, distance(from, face))
    ) {
      this.hitFace(face, 3 + speed * 1.8, 'ram');
      return 0;
    }
    const left = Math.min(from.x, to.x),
      right = Math.max(from.x, to.x);
    const near = Math.min(from.z, to.z),
      far = Math.max(from.z, to.z);
    for (const unit of this.enemies) {
      if (unit.hp <= 0 || unit.kind === 'drone') continue;
      if ((unit.ramCooldown ?? 0) > 0 && !(dashing && UNITS[unit.kind].mass >= 3)) continue;
      const config = UNITS[unit.kind];
      const reach = 0.29 + config.radius;
      if (
        unit.x < left - reach ||
        unit.x > right + reach ||
        unit.z < near - reach ||
        unit.z > far + reach
      )
        continue;
      const rx = unit.x - from.x;
      const rz = unit.z - from.z;
      const forward = rx * ux + rz * uz;
      const entry = hullEntry(rx, rz, ux, uz, reach);
      if (entry <= length + 1e-8) contacts.push({ unit, forward, entry });
    }
    // A dense pack can fill one sweep. Spend momentum in hull-contact order, not spawn order.
    if (contacts.length > 1) contacts.sort((a, b) => a.entry - b.entry || a.unit.id - b.unit.id);
    for (const { unit, forward, entry } of contacts) {
      const config = UNITS[unit.kind];
      const hard = speed > GLIDE_RAM_SPEED;
      if (!hard && (forward <= 0 || (unit.glideShoveCooldown ?? 0) > 0)) continue;
      const along = dashing ? entry : Math.max(0, Math.min(length, forward));
      const at = { x: from.x + ux * along, z: from.z + uz * along };
      const offsetX = unit.x - at.x;
      const offsetZ = unit.z - at.z;
      const gap = Math.hypot(offsetX, offsetZ);
      // A low-speed contact may graze the corner of cover between its two centers.
      if (
        hard && !dashing
          ? !this.clearLane(at, unit, gap)
          : gap > 0 && this.trace(offsetX / gap, offsetZ / gap, gap, 0, 0, at) < gap
      )
        continue;
      const heavy = config.mass >= 3;
      if (dashing && heavy) {
        to.x = at.x;
        to.z = at.z;
        this.game.player.dashTime = this.game.player.dashChain = 0;
        if (unit.ramCooldown) return 0;
      }
      const impact = Math.max(
        0,
        Math.min(1, (speed - GLIDE_RAM_SPEED) / (GLIDE_MAX_SPEED - GLIDE_RAM_SPEED)),
      );
      // Slow glides scatter each hull away from the contact path. At full
      // speed the impact follows the mech, including when it hits a heavy.
      const outwardX = gap > 1e-8 ? offsetX / gap : ux;
      const outwardZ = gap > 1e-8 ? offsetZ / gap : uz;
      const shoveX = ux * impact + outwardX * (1 - impact);
      const shoveZ = uz * impact + outwardZ * (1 - impact);
      const slowShove = 0.42 / config.mass;
      const fastShove = heavy ? 0.52 : 0.77 / config.mass;
      const shove =
        (speed * (slowShove + (fastShove - slowShove) * impact)) / (Math.hypot(shoveX, shoveZ) || 1);
      unit.vx += shoveX * shove;
      unit.vz += shoveZ * shove;
      if (!hard) {
        unit.glideShoveCooldown = 0.18;
        continue;
      }
      unit.ramCooldown = 0.5;
      const finish =
        forward >= 0 &&
        speed >= GRIND_RAM_SPEED &&
        ramFinisherTarget(this.game.survivors.grinding, config.mass, unit.kind, unit.corrosion);
      // Each hull takes the damage appropriate to the speed left at its contact.
      const damage = (3 + speed * 1.8) * impact ** 2;
      this.soak(
        unit,
        finish ? Math.max(unit.hp, damage) : damage,
        0,
        true,
        this.game.player,
        finish ? 1 : 0,
        'ram',
      );
      if (heavy) this.stunUnit(unit, 0.22 * impact);
      else this.armLaunch(unit);
      const ramFrom = { x: unit.x - ux, z: unit.z - uz };
      if (unit.hp <= 0) unit.ramFrom = ramFrom;
      this.game.events.push({
        kind: 'ram',
        at: { x: unit.x, z: unit.z },
        from: ramFrom,
        lethalRam: unit.hp <= 0,
        streak: this.game.streak.count,
        strength: impact,
      });

      const clutch = heavy && this.game.spendRamClutch();
      const loss = (heavy ? (clutch ? 1.5 : 3) : 1.25) * (1 - 0.15 * this.game.survivors.rank.bumper);
      if (dashing && heavy) return 0;
      const p = this.game.player;
      if (dashing && unit.hp <= 0 && !p.dashChain) p.dashChain = 1;
      speed -= loss;
      if (dashing && speed < GLIDE_RAM_SPEED) {
        to.x = at.x;
        to.z = at.z;
        break;
      }
    }
    return speed / initial;
  }

  private stunUnit(unit: Unit, seconds: number) {
    // Concurrent effects can't prolong a stun or stagger-lock a target.
    if (unit.hp > 0 && !unit.stun) unit.stun = seconds;
  }

  private readonly launched: Unit[] = [];
  private readonly transfers: {
    unit: Unit;
    x: number;
    z: number;
    source: number;
    secondary: boolean;
  }[] = [];

  private armLaunch(unit: Unit) {
    if (unit.hp <= 0 || !canBowl(unit) || unit.vx ** 2 + unit.vz ** 2 < 36) return;
    unit.launchLeft = 0.22;
    unit.launchSource = undefined;
  }

  private moveLaunches(dt: number) {
    const active = this.launched;
    for (const unit of this.enemies) if (unit.launchLeft && unit.hp > 0) active.push(unit);
    if (!active.length) return;
    active.sort((a, b) => a.id - b.id);
    for (const unit of active) if (unit.hp > 0) this.bowl(unit, dt);
    active.length = 0;
  }

  // Apply outgoing impulse only after every launcher and ordinary drive has moved.
  private transferMomentum() {
    for (const hit of this.transfers) {
      const target = hit.unit;
      if (target.hp <= 0) continue;
      target.vx += hit.x;
      target.vz += hit.z;
      if (hit.secondary && !target.launchLeft) {
        target.launchLeft = 0.22;
        target.launchSource = hit.source;
      }
    }
    this.transfers.length = 0;
  }

  private sweepRoad(at: Point, ux: number, uz: number, r: number, range: number) {
    // Match Game.slide's four ground probes, including a face exactly at the endpoint.
    let wall = range + 1e-8;
    const probe = this.roadProbe;
    for (let i = 0; i < 4; i++) {
      probe.x = at.x + (i & 1 ? r : -r);
      probe.z = at.z + (i & 2 ? r : -r);
      wall = this.trace(ux, uz, wall, 0, 0, probe);
    }
    return wall;
  }
  private readonly roadProbe = { x: 0, z: 0 };

  private bowl(unit: Unit, dt: number) {
    const speed = Math.hypot(unit.vx, unit.vz);
    const seconds = Math.min(dt, unit.launchLeft!);
    unit.launchLeft = Math.max(0, unit.launchLeft! - dt);
    if (!speed || !seconds) return;
    const ux = unit.vx / speed,
      uz = unit.vz / speed;
    const radius = Math.min(UNITS[unit.kind].radius, 0.41);
    const reach = seconds * speed;
    let stop = this.sweepRoad(unit, ux, uz, radius, reach);
    let victim: Unit | undefined;
    for (const other of this.enemies) {
      if (other === unit || other.hp <= 0 || other.kind === 'drone' || unit.launchSource === other.id)
        continue;
      const dx = other.x - unit.x,
        dz = other.z - unit.z;
      const radii = UNITS[unit.kind].radius + UNITS[other.kind].radius;
      if (dx * ux + dz * uz <= 0) continue;
      const entry = hullEntry(dx, dz, ux, uz, radii, stop);
      if (entry > stop || (entry === stop && (!victim || victim.id < other.id))) continue;
      const at = { x: unit.x + ux * entry, z: unit.z + uz * entry };
      if (!this.echoPath(at, other, distance(at, other))) continue;
      stop = entry;
      victim = other;
    }
    const contact = stop <= reach;
    const travel = contact ? Math.max(0, stop - 1e-7) : reach;
    this.game.slide(unit, travel * ux, travel * uz, radius);
    if (contact) this.bodyCheck(unit, victim, ux, uz);
    else if (seconds < dt)
      this.game.slide(unit, unit.vx * (dt - seconds), unit.vz * (dt - seconds), radius);
    unit.impulseMoved = true;
  }

  private bodyCheck(unit: Unit, victim: Unit | undefined, ux: number, uz: number) {
    unit.launchLeft = 0;
    this.game.events.push({
      kind: 'skid',
      at: { x: unit.x, z: unit.z },
      from: { x: unit.x - ux, z: unit.z - uz },
    });
    if (!victim || !canBowl(victim)) {
      this.loseHp(unit, 12, 'collision');
      unit.vx = unit.vz = 0;
      return;
    }
    this.loseHp(unit, 8, 'collision');
    this.loseHp(victim, 8, 'collision');
    const gap = distance(unit, victim);
    const nx = gap ? (victim.x - unit.x) / gap : ux,
      nz = gap ? (victim.z - unit.z) / gap : uz;
    const normal = Math.max(0, nx * unit.vx + nz * unit.vz);
    unit.vx -= nx * normal;
    unit.vz -= nz * normal;
    const transfer = normal * 0.6;
    this.transfers.push({
      unit: victim,
      x: transfer * nx,
      z: transfer * nz,
      source: unit.id,
      secondary: unit.launchSource === undefined && transfer >= 6,
    });
  }

  private moveUnit(unit: Unit, dt: number) {
    const game = this.game;
    const config = unit.tuning ?? UNITS[unit.kind];
    const flying = unit.kind === 'drone';
    const r = Math.min(config.radius, 0.41);
    if (unit.scrambleUntil !== undefined && unit.scrambleUntil <= this.elapsed) {
      unit.scrambleUntil = undefined;
      unit.scrambleDx = undefined;
      unit.scrambleDz = undefined;
      unit.scrambleSpeed = undefined;
    }
    if (unit.rustHold) unit.rustHold = Math.max(0, unit.rustHold - dt);
    else if (unit.corrosion) {
      unit.corrosion = Math.max(0, unit.corrosion - dt);
      if (!unit.corrosion) unit.rustStunned = false;
    }
    if (unit.ramCooldown) unit.ramCooldown = Math.max(0, unit.ramCooldown - dt);
    if (unit.glideShoveCooldown) unit.glideShoveCooldown = Math.max(0, unit.glideShoveCooldown - dt);
    if (unit.directHit) unit.directHit = Math.max(0, unit.directHit - dt);
    if (unit.impulseMoved) unit.impulseMoved = false;
    else game.slide(unit, unit.vx * dt, unit.vz * dt, r, flying);
    unit.vx *= 1 - dt * 6;
    unit.vz *= 1 - dt * 6;
    if (unit.fixture?.controller === 'dummy') {
      // Practice dummies keep impulse physics and status timers, but never home or attack.
      if (unit.stun) unit.stun = unit.stun <= dt + 1e-8 ? 0 : unit.stun - dt;
      return;
    }
    const state = this.activeContext?.statuses.get(unit.id);
    if (state?.exit) {
      const gate = game.map.gates.reduce((a, b) => (distance(unit, a) < distance(unit, b) ? a : b));
      const gap = distance(unit, gate);
      if (gap < 1) this.context.dismiss(unit);
      else
        game.slide(
          unit,
          ((gate.x - unit.x) * dt * config.speed) / gap,
          ((gate.z - unit.z) * dt * config.speed) / gap,
          r,
        );
      return;
    }
    if (state?.attacking || (state?.heldUntil ?? 0) > game.combatTick || unit.kind[0] === 'S') return;
    if (unit.roll) {
      const roll = unit.roll;
      roll.length = Math.min(roll.left, this.sweepRoad(unit, roll.dx, roll.dz, r, roll.left));
      if (!unit.stun) {
        this.rollStep(unit, dt);
        return;
      }
    }
    if (unit.stun) {
      // External impulses still move the hull. Hold drive and attack timers,
      // but keep the warning rails attached to the displaced shooter.
      unit.stun = unit.stun <= dt + 1e-8 ? 0 : unit.stun - dt;
      unit.travelX = unit.travelZ = 0;
      unit.sprint = undefined;
      if (unit.threat) {
        const pattern = threatPattern(unit.kind, game.wave);
        if (pattern)
          this.threats.track(
            unit.threat,
            unit,
            unit.redirected ?? game.player,
            pattern,
            unit.windup,
            0,
            game.shotBlocked,
          );
      }
      return;
    }
    unit.cooldown = Math.max(0, unit.cooldown - dt);
    if (this.threats.firingFlame(unit.id)) {
      this.brakeUnit(unit, dt, r, flying);
      return;
    }
    const index = cellAt(unit.x, unit.z);
    if (!flying && index !== NO_CELL)
      this.dirty(index, dt * (unit.escort ? 0.32 : 1) * (unit.kind === 'sludge' ? 0.55 : 0.048));
    this.spawnClerk(unit, dt);
    if (this.scrambled(unit)) {
      this.scrambleStep(unit, dt, r, flying);
      return;
    }

    const steering = unit.fixture ? fixtureSteering(unit, game) : undefined;
    const hunt = steering?.hunt ?? this.inHuntRange(unit);
    if (unit.runningIn && (hunt || unit.wet || unit.directHit || unit.target)) unit.runningIn = false;
    if (hunt !== unit.pursuingPlayer) {
      unit.pursuingPlayer = hunt;
      unit.waypoint = NO_CELL;
      // A player who re-enters range can intercept even an in-progress siege windup.
      // Player attacks remain committed to their marked spot and can still be dodged.
      if (hunt && (unit.target?.type === 'property' || unit.target?.type === 'build')) {
        this.endWindup(unit);
      }
    }
    if (unit.target) {
      if (
        unit.target.type === 'property' &&
        game.covers.length &&
        clipSegment(unit, game.map.objectives[unit.target.index], r, game.covers, false)
      ) {
        this.endWindup(unit);
        unit.cooldown = 0.5;
        return;
      }
      this.brakeUnit(unit, dt, r, flying);
      if (unit.threat) {
        const pattern = threatPattern(unit.kind, game.wave);
        if (pattern) {
          this.threats.track(
            unit.threat,
            unit,
            unit.redirected ?? game.player,
            pattern,
            unit.windup,
            dt,
            game.shotBlocked,
          );
          unit.facing = Math.PI / 2 - unit.threat.heading;
        }
      }
      unit.windup = Math.max(0, unit.windup - dt);
      if (unit.windup === 0) this.attack(unit, unit.target);
      return;
    }
    if (unit.open) {
      if (unit.cooldown > 0) {
        this.brakeUnit(unit, dt, r, flying);
        return;
      }
      unit.open = false;
    }

    const move = steering?.at
      ? { at: steering.at, target: undefined, hold: false }
      : this.aimUnit(unit, index);
    const dx = move.at.x - unit.x;
    const dz = move.at.z - unit.z;
    const length = Math.hypot(dx, dz);
    if (move.target || move.hold || length <= 0.04) {
      if (length > 0.04) unit.facing = Math.atan2(dx, dz);
      this.brakeUnit(unit, dt, r, flying);
      if (move.target?.type === 'volley') this.queueVolley(unit);
      else if (unit.kind[0] !== 'A' && move.target && unit.cooldown === 0)
        this.startWindup(unit, move.at, move.target);
      return;
    }
    // Intentional drive is independent of the impulse velocity (water, ramming,
    // crowd separation) above. Light bots get up to speed sooner than heavy ones.
    const tempo = config.mass < 2 ? (hunt ? 1.4 : 1.32) : 1.2;
    const topSpeed = config.speed * tempo * (game.short ? 1.3 : 1);
    const corrodedDrive = 1 - rustSlow(game.survivors.rank.rust) * rustStrength(unit.corrosion);
    let speed = topSpeed * (1 - Math.min(1, unit.wet) * 0.19) * corrodedDrive;
    if (state && (state.slowUntil ?? 0) > game.combatTick) speed *= 1 - (state.slow ?? 0);
    if (state && (state.speedUntil ?? 0) > game.combatTick) speed *= state.speed ?? 1;
    const acceleration = (topSpeed * dt) / Math.min(0.49, 0.28 + 0.04 * config.mass);
    const ux = dx / length;
    const uz = dz / length;
    const vx = unit.travelX ?? 0;
    const vz = unit.travelZ ?? 0;
    const forward = vx * ux + vz * uz;
    const lateral = vz * ux - vx * uz;
    // Only the pennant courier has inline wheels. Hold a heading at cruise speed
    // before spooling up; compare to the original heading so curves don't count.
    if (unit.kind === 'courier') {
      if (
        unit.wet ||
        unit.directHit ||
        forward < topSpeed * 0.95 ||
        Math.abs(lateral) > forward * 0.2 ||
        (unit.sprint && unit.sprint.x * ux + unit.sprint.z * uz < 0.98) ||
        !this.clearDrive(unit, ux * 1.2, uz * 1.2, r, 3)
      ) {
        unit.sprint = undefined;
      } else {
        const run = (unit.sprint ??= { x: ux, z: uz, seconds: 0 });
        run.seconds = Math.min(0.6, run.seconds + dt);
        speed *= 1 + 0.5 * Math.max(0, (run.seconds - 0.25) / 0.35);
      }
    }
    if (unit.runningIn) {
      const district = game.map.district;
      const oldRadius = district === 'croatia' ? 21 : district === 'europe' ? 25 : 28;
      const radius = districtRadius(district);
      if (rimDistance(unit, district) >= radius - oldRadius) unit.runningIn = false;
      else if (!unit.sprint) speed *= radius / oldRadius;
    }
    let along =
      forward < speed
        ? Math.min(speed, forward + acceleration * (forward < 0 ? 1.65 : 1))
        : Math.max(speed, forward - acceleration * 1.65);
    // Keep some lateral momentum but brake harder when centering in a tight lane.
    let side =
      Math.sign(lateral) * Math.max(0, Math.abs(lateral) - acceleration * (length < 0.42 ? 2.8 : 1.55));
    const actualSpeed = Math.hypot(along, side);
    const limit = actualSpeed > speed ? speed / actualSpeed : 1;
    along *= limit;
    side *= limit;
    const nextX = ux * along - uz * side;
    const nextZ = uz * along + ux * side;
    // The production step is fixed; this also keeps long manual ticks from crossing a wall.
    const step = Math.min(dt, Math.min(0.28, length) / Math.max(0.01, actualSpeed * limit));
    // A solid corner sheds the blocked component instead of storing drive into it.
    const x = unit.x;
    const z = unit.z;
    game.slide(unit, nextX * step, nextZ * step, r, flying);
    // A shove can put a bot off its checked path. Replan instead of
    // driving against a corner to reach a now-hidden distant waypoint.
    if (
      unit.formationGoal !== undefined &&
      ((unit.x === x && Math.abs(nextX) > 0.01) || (unit.z === z && Math.abs(nextZ) > 0.01))
    )
      unit.waypoint = NO_CELL;
    unit.travelX = unit.x !== x ? nextX : 0;
    unit.travelZ = unit.z !== z ? nextZ : 0;
    if (Math.abs(unit.travelX) + Math.abs(unit.travelZ) > 0.04)
      unit.facing = Math.atan2(unit.travelX, unit.travelZ);
  }

  private scrambled(unit: Unit) {
    return (
      (unit.scrambleUntil ?? 0) > this.elapsed &&
      Math.hypot(unit.scrambleDx ?? 0, unit.scrambleDz ?? 0) > 1e-6
    );
  }

  private scrambleStep(unit: Unit, dt: number, radius: number, flying: boolean) {
    const dx = unit.scrambleDx ?? 0;
    const dz = unit.scrambleDz ?? 0;
    const config = unit.tuning ?? UNITS[unit.kind];
    const status = this.activeContext?.statuses.get(unit.id);
    const slow = status && (status.slowUntil ?? 0) > this.game.combatTick ? (status.slow ?? 0) : 0;
    const speed = Math.min(unit.scrambleSpeed ?? config.speed, config.speed * 1.4) * (1 - slow);
    if (!(speed > 0) || !(dt > 0)) return;
    const stepTime = Math.min(dt, 0.28 / speed);
    const x = unit.x;
    const z = unit.z;
    this.game.slide(unit, dx * speed * stepTime, dz * speed * stepTime, radius, flying);
    const movedX = unit.x - x;
    const movedZ = unit.z - z;
    if (movedX || movedZ) {
      unit.travelX = movedX ? dx * speed : 0;
      unit.travelZ = movedZ ? dz * speed : 0;
      unit.facing = Math.atan2(movedX, movedZ);
    } else {
      unit.travelX = 0;
      unit.travelZ = 0;
    }
  }

  // Probe with the same footprint and collision rules as travel.
  private clearDrive(unit: Unit, xTravel: number, zTravel: number, radius: number, steps: number) {
    const probe = { x: unit.x, z: unit.z };
    const dx = xTravel / steps;
    const dz = zTravel / steps;
    for (let i = 0; i < steps; i++) {
      const x = probe.x + dx;
      const z = probe.z + dz;
      this.game.slide(probe, dx, dz, radius);
      if (probe.x !== x || probe.z !== z) return false;
    }
    return true;
  }

  private brakeUnit(unit: Unit, dt: number, radius: number, flying: boolean) {
    unit.sprint = undefined;
    const damping = Math.max(0, 1 - dt * 30);
    const vx = (unit.travelX ?? 0) * damping;
    const vz = (unit.travelZ ?? 0) * damping;
    unit.travelX = Math.abs(vx) > 0.04 ? vx : 0;
    unit.travelZ = Math.abs(vz) > 0.04 ? vz : 0;
    if (unit.travelX || unit.travelZ)
      this.game.slide(unit, unit.travelX * dt, unit.travelZ * dt, radius, flying);
  }

  private aimUnit(unit: Unit, index: number): Aim {
    const game = this.game;
    const state = this.activeContext?.statuses.get(unit.id);
    game.mechanics?.mounted.get('G12')?.handler.approach?.(this.context, unit);
    if (state?.lure && (state.lureUntil ?? 0) > game.combatTick) return { at: state.lure };
    if (state?.route && (state.routeUntil ?? 0) > game.combatTick) return { at: state.route };
    if (state?.property !== undefined && (state.propertyUntil ?? Infinity) > game.combatTick) {
      const lot = game.map.objectives[state.property];
      if (lot?.hp > 0 && (unit.fixture || distance(unit, game.player) > 3)) {
        if (game.navigation.distance[index] === 0 && game.navigation.target[index] === state.property)
          return { at: lot, target: { type: 'property', index: state.property } };
        if (
          game.navigation.target[index] !== state.property &&
          this.clearLane(unit, lot, distance(unit, lot))
        )
          return { at: lot };
      }
    }
    if (unit.pursuingPlayer) return this.aimPlayer(unit, index);
    if (unit.kind === 'drone') return this.aimDroneProperty(unit);
    // Only unattended field utilities are local detours.
    // Public taps belong to the map, never the deployable list.
    const exposed = this.aimExposedUtility(unit);
    if (exposed) return exposed;
    const priority = this.condemnation;
    const route =
      unit.kind === 'developer' && priority.distance[index] >= 0 ? priority : game.navigation;
    const targetIndex = route.target[index];
    const objective = game.map.objectives[targetIndex];
    if (route.distance[index] === 0 && objective?.hp > 0)
      return { at: objective, target: { type: 'property', index: targetIndex } };
    const goal = objective ?? this.nearestObjective(unit) ?? game.player;
    const breach = this.nearBreach(unit, goal, route.distance[index] < 0);
    if (breach) return breach;
    const waypoint = unit.waypoint;
    if (waypoint !== NO_CELL) {
      const tile = game.map.tiles[waypoint];
      if (!game.blocked(waypoint) && distance(tile, unit) > 0.08) return { at: tile };
      unit.waypoint = NO_CELL;
    }
    if (unit.kind === 'inspector') {
      const utility = this.aimInspector(unit, index);
      if (utility) return utility;
    }
    return this.followRoute(unit, index, route) ?? { at: goal };
  }

  private aimExposedUtility(unit: Unit): Aim | undefined {
    let reach = this.game.rules.defense.sprinkler.radius + 0.35;
    let nearest: Deployable | undefined;
    for (const item of this.exposedUtilities) {
      if (item.hp <= 0) continue;
      const gap = distance(unit, item);
      if (gap >= reach || !this.clearLane(unit, item, gap)) continue;
      nearest = item;
      reach = gap;
    }
    if (!nearest) return;
    unit.waypoint = NO_CELL;
    return reach <= UTILITY_REACH
      ? { at: nearest, target: { type: 'build', item: nearest } }
      : { at: nearest };
  }

  private aimPlayer(unit: Unit, index: number): Aim {
    const { player, map, blocked } = this.game;
    const gap = distance(unit, player);
    if (
      unit.roller &&
      !unit.cooldown &&
      gap >= 2 &&
      gap <= 7.5 &&
      this.clearLane(unit, player, gap) &&
      this.clearDrive(unit, player.x - unit.x, player.z - unit.z, 0.41, Math.ceil(gap / 0.2))
    )
      return { at: player, target: { type: 'roll' } };
    const fan = unit.escort || unit.roller ? undefined : threatPattern(unit.kind, this.game.wave);
    if (unit.kind === 'sludge' && fan) {
      // The tank takes its first clear firing position, even while packed.
      // Shared volley slots and cooldowns must not turn it into a melee pursuer.
      if (gap > 1.6 && gap <= fan.reach && this.clearLane(unit, player, gap)) {
        unit.waypoint = NO_CELL;
        return unit.cooldown === 0 && this.threats.ready(fan.offsets.length)
          ? { at: player, target: { type: 'volley' } }
          : { at: player, hold: true };
      }
    } else if (
      fan &&
      gap > 1.6 &&
      gap < fan.reach &&
      unit.cooldown === 0 &&
      this.threats.ready(fan.offsets.length) &&
      this.clearLane(unit, player, gap)
    )
      return { at: player, target: { type: 'volley' } };
    const range = MARK_RANGE[unit.kind] ?? 0;
    if (unit.kind === 'drone')
      return gap < range ? { at: player, target: { type: 'area' } } : { at: player };
    // Bosses keep advancing between marks and switch to a dodgeable melee
    // swing up close. Never retarget a windup that has already started.
    const melee = gap < (UNITS[unit.kind].radius + 0.63) * MELEE_REACH_SCALE;
    if ((melee || (unit.cooldown === 0 && gap < range)) && this.clearLane(unit, player, gap)) {
      unit.waypoint = NO_CELL;
      return { at: player, target: { type: melee ? 'player' : 'area' } };
    }

    const route = this.pursuit;
    const breach = this.nearBreach(unit, player, route.distance[index] < 0);
    if (breach) return breach;
    // Unattended pennants cut across a glide or fan out on the sides of their pack.
    // Once soaked they lose their angle, not their windup. Never steer through cover.
    if (
      unit.kind === 'courier' &&
      !unit.directHit &&
      gap > 1.65 &&
      gap <= 7 &&
      (this.enemies.length > 1 || player.gliding)
    ) {
      const intercept = this.flank(unit, gap);
      if (intercept) {
        unit.waypoint = NO_CELL;
        return { at: intercept };
      }
    }
    const next = unit.waypoint;
    if (
      next !== NO_CELL &&
      (unit.formationGoal === undefined
        ? next === index || route.distance[next] === route.distance[index] - 1
        : unit.formationGoal === cellAt(player.x, player.z) &&
          !(unit.kind === 'courier' && unit.directHit)) &&
      !blocked(next) &&
      distance(map.tiles[next], unit) > 0.08
    )
      return { at: map.tiles[next] };
    unit.waypoint = NO_CELL;
    // A unit cut off from the player won't turn to a property just because its route is blocked.
    return this.followRoute(unit, index, route) ?? { at: player };
  }

  private flank(unit: Unit, gap: number): Point | undefined {
    const { player, blocked } = this.game;
    const velocity = player.glideVelocity;
    const speed = player.gliding ? Math.hypot(velocity.x, velocity.z) : 0;
    const lead = speed > 1 ? Math.min(0.26, 2.45 / speed, (gap * 0.62) / speed) : 0;
    // Ease back into melee reach instead of orbiting a stationary player.
    const side = ((unit.id & 1 ? 1 : -1) * Math.min(1.95, (gap - 1.65) * 0.65)) / gap;
    const at = {
      x: player.x + velocity.x * lead - (player.z - unit.z) * side,
      z: player.z + velocity.z * lead + (player.x - unit.x) * side,
    };
    if (blocked(cellAt(at.x, at.z)) || !this.clearLane(unit, at, distance(unit, at))) return;
    return at;
  }

  private clearLane(from: Point, to: Point, gap: number, blocked = this.game.shotBlocked) {
    if (this.practice) return true;
    if (this.game.covers.length && clipSegment(from, to, 0, this.game.covers, false)) return false;
    const samples = Math.ceil(gap * 3);
    for (let i = 1; i < samples; i++) {
      const fraction = i / samples;
      if (blocked(cellAt(from.x + (to.x - from.x) * fraction, from.z + (to.z - from.z) * fraction)))
        return false;
    }
    return true;
  }

  private breachReach(unit: Unit) {
    return 1.12 + Math.min(0.55, UNITS[unit.kind].radius);
  }

  /** Route fields still take the legal way around. A local windup only chooses an
   * obstruction in front of the current goal, never scans all scenery per actor. */
  private nearBreach(unit: Unit, goal: Point, cutOff: boolean): Aim | undefined {
    const dx = goal.x - unit.x;
    const dz = goal.z - unit.z;
    const goalGapSq = dx * dx + dz * dz;
    if (goalGapSq < 0.01) return;
    const game = this.game;
    const heavy = UNITS[unit.kind].mass >= 3.5;
    const align = cutOff ? 0.27 : heavy ? 0.63 : 0.82;
    const front = align * align * goalGapSq;
    let closest = Math.min(this.breachReach(unit) ** 2, goalGapSq);
    let at: Point | undefined;
    let target: Target | undefined;
    for (let z = -1; z <= 1; z++) {
      for (let x = -1; x <= 1; x++) {
        const cell = cellAt(unit.x + x, unit.z + z);
        const tile = game.map.tiles[cell];
        if (!tile || tile.solid) continue; // Structural tiles are never breach targets.
        const ox = tile.x - unit.x;
        const oz = tile.z - unit.z;
        const gapSq = ox * ox + oz * oz;
        const forward = ox * dx + oz * dz;
        if (gapSq >= closest || forward <= 0) continue;
        if (forward * forward < front * gapSq) continue;
        const prop = game.scenery.propAt(cell);
        const item = prop ? undefined : game.obstacle(cell);
        if (!prop && item?.kind !== 'barrier' && item?.kind !== 'planter') continue;
        // Light bots prefer a nearby detour over striking reinforced units unless
        // the barrier is directly in their way; siege machines will deliberately breach it.
        if (
          item?.kind === 'barrier' &&
          !heavy &&
          !cutOff &&
          forward * forward < 0.91 * gapSq * goalGapSq
        )
          continue;
        if (!this.breachLane(unit, tile, cell)) continue;
        closest = gapSq;
        at = prop ?? item;
        target = prop ? { type: 'prop', prop } : { type: 'build', item: item! };
      }
    }
    if (at && target) return { at, target };
  }

  /** Exact grid crossings for a short strike. Allow its target cell, not a blocking
   * wall in front of it. At a grid corner, prevent strikes between two solid faces. */
  private breachLane(from: Point, to: Point, allowed: number) {
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const sx = Math.sign(dx);
    const sz = Math.sign(dz);
    const strideX = sx ? 1 / Math.abs(dx) : Infinity;
    const strideZ = sz ? 1 / Math.abs(dz) : Infinity;
    let x = Math.floor(from.x);
    let z = Math.floor(from.z);
    let tx = sx ? (sx > 0 ? x + 1 - from.x : from.x - x) * strideX : Infinity;
    let tz = sz ? (sz > 0 ? z + 1 - from.z : from.z - z) * strideZ : Infinity;
    const blocks = (x: number, z: number) => {
      const index = cellAt(x + 0.5, z + 0.5);
      return index !== allowed && this.game.blocked(index);
    };
    if (blocks(x, z)) return false;
    while (tx < 1 || tz < 1) {
      if (Math.abs(tx - tz) < 1e-8) {
        if (blocks(x + sx, z) && blocks(x, z + sz)) return false;
        x += sx;
        z += sz;
        tx += strideX;
        tz += strideZ;
      } else if (tx < tz) {
        x += sx;
        tx += strideX;
      } else {
        z += sz;
        tz += strideZ;
      }
      if (blocks(x, z)) return false;
    }
    return true;
  }

  private aimInspector(unit: Unit, index: number): Aim | undefined {
    if (this.utilities.distance[index] === 0) {
      const item = this.game.deployables.find(
        (d) => d.kind !== 'barrier' && distance(unit, d) < UTILITY_REACH,
      );
      if (item) return { at: item, target: { type: 'build', item } };
    }
    return this.followRoute(unit, index, this.utilities);
  }

  // Aim several cells ahead, not at a shared next-cell centre. Only use
  // lanes which gain ground on the same flow field. A blocked wing folds
  // inward, then yields to the normal one-cell route through a choke.
  private formationStep(unit: Unit, index: number, route: Flow) {
    const { map, player } = this.game;
    const goal = unit.pursuingPlayer ? player : map.objectives[route.target[index]];
    if (!goal || route.distance[index] < 3) return;
    const origin = map.tiles[index];
    const dx = Math.floor(goal.x) + 0.5 - origin.x;
    const dz = Math.floor(goal.z) + 0.5 - origin.z;
    const across = Math.abs(dx) >= Math.abs(dz);
    const forward = across ? dx : dz;
    if (Math.abs(forward) < 3) return;
    const stride = 3 * Math.sign(forward);
    const lateral = across ? dz : dx;
    const file = FILES[unit.id % FILES.length];
    // Keep an existing side rather than crossing through the other wing.
    const wing = lateral ? -Math.sign(lateral) * Math.abs(file) : file;
    const radius = Math.min(UNITS[unit.kind].radius, 0.41);
    for (let lane = wing; ; lane -= Math.sign(lane)) {
      const shift = Math.max(-2, Math.min(2, lateral + lane));
      const end = cellAt(origin.x + (across ? stride : shift), origin.z + (across ? shift : stride));
      if (
        route.distance[end] >= 0 &&
        route.target[end] === route.target[index] &&
        route.distance[end] < route.distance[index]
      ) {
        const tile = map.tiles[end];
        if (this.clearDrive(unit, tile.x - unit.x, tile.z - unit.z, radius, 12)) return end;
      }
      if (!lane) return;
    }
  }

  private followRoute(unit: Unit, index: number, route: Flow): Aim | undefined {
    unit.formationGoal = undefined;
    let next = route.next(index);
    if (next === index) return;
    if (unit.kind === 'sludge') {
      // Only favor grime on downhill steps; a dirty tile must never draw the hauler backwards.
      const tiles = this.game.map.tiles;
      for (const offset of ADJACENT) {
        const candidate = index + offset;
        if (route.distance[candidate] !== route.distance[index] - 1) continue;
        if (Math.abs(tiles[candidate].x - tiles[index].x) > 1) continue;
        if (tiles[candidate].dirt > tiles[next].dirt) next = candidate;
      }
    }
    if (
      unit.packed &&
      (unit.kind === 'clerk' || unit.kind === 'sludge' || (unit.kind === 'courier' && !unit.directHit))
    ) {
      const file = this.formationStep(unit, index, route);
      if (file !== undefined) {
        next = file;
        unit.formationGoal = unit.pursuingPlayer
          ? cellAt(this.game.player.x, this.game.player.z)
          : NO_CELL;
      }
    }
    unit.waypoint = next;
    return { at: this.game.map.tiles[next] };
  }

  private aimDroneProperty(unit: Unit): Aim {
    const objective = this.nearestObjective(unit);
    if (objective && distance(unit, objective) < 2.7 && unit.cooldown === 0)
      return {
        at: objective,
        target: { type: 'property', index: this.game.map.objectives.indexOf(objective) },
      };
    return { at: objective ?? this.game.player };
  }

  private nearestObjective(at: Point) {
    let nearest: Objective | undefined;
    let closest = Infinity;
    for (const [index, objective] of this.game.map.objectives.entries()) {
      if (!this.game.attackable(index)) continue;
      const gap = distance(at, objective);
      if (gap >= closest) continue;
      nearest = objective;
      closest = gap;
    }
    return nearest;
  }

  private readonly rollLights: { unit: Unit; entry: number }[] = [];

  private rollStep(unit: Unit, dt: number) {
    const roll = unit.roll!;
    if (unit.windup > 0) {
      unit.windup = unit.windup <= dt + 1e-8 ? 0 : unit.windup - dt;
      return;
    }
    const slow = rustSlow(this.game.survivors.rank.rust) * rustStrength(unit.corrosion);
    let distanceLeft = Math.min(roll.left, dt * 12 * (1 - slow));
    while (distanceLeft > 1e-8) {
      const slice = Math.min(distanceLeft, 0.2);
      if (this.runDrum(unit, slice)) return;
      roll.left -= slice;
      distanceLeft -= slice;
    }
    if (roll.left <= 1e-8) this.finishRoll(unit, false);
    else roll.length = Math.min(roll.left, this.sweepRoad(unit, roll.dx, roll.dz, 0.41, roll.left));
  }

  private runDrum(unit: Unit, step: number) {
    const { dx, dz } = unit.roll!;
    const { player } = this.game;
    const radius = UNITS.dozer.radius;
    let stop = this.sweepRoad(unit, dx, dz, 0.41, step);
    const playerAt = hullEntry(player.x - unit.x, player.z - unit.z, dx, dz, radius + 0.29, step);
    let mech = playerAt < stop && this.echoPath(unit, player, distance(unit, player));
    if (mech) stop = playerAt;
    const lights = this.rollLights;
    lights.length = 0;
    for (const other of this.enemies) {
      if (other === unit || other.hp <= 0 || other.kind === 'drone' || unit.rolled?.has(other.id))
        continue;
      const spec = UNITS[other.kind];
      const entry = hullEntry(other.x - unit.x, other.z - unit.z, dx, dz, radius + spec.radius, stop);
      if (entry >= stop || !this.echoPath(unit, other, distance(unit, other))) continue;
      if (spec.mass >= 3) {
        stop = entry;
        mech = false;
      } else lights.push({ unit: other, entry });
    }
    for (const hit of lights) {
      if (hit.entry >= stop) continue;
      const other = hit.unit;
      unit.rolled!.add(other.id);
      this.loseHp(other, 16, 'roller');
      const side = (other.z - unit.z) * dx - (other.x - unit.x) * dz >= 0 ? 1 : -1;
      other.vx += dx * 3 - dz * side * 7;
      other.vz += dz * 3 + dx * side * 7;
      this.game.signal('clack', other);
    }
    const travel = stop <= step ? Math.max(0, stop - 1e-7) : step;
    this.game.slide(unit, travel * dx, travel * dz, 0.41);
    if (stop > step) return false;
    if (mech) this.hitPlayer(unit, radius + 0.29001, 16);
    this.finishRoll(unit, !mech);
    return true;
  }

  private finishRoll(unit: Unit, crash: boolean) {
    this.endWindup(unit);
    unit.cooldown = 2.5;
    if (!crash) return;
    this.loseHp(unit, 20, 'roller');
    this.stunUnit(unit, 0.8);
    this.game.signal('crash', unit);
  }

  private startWindup(unit: Unit, at: Point, target: Target) {
    unit.strike = this.game.rules.enemy[unit.kind].hit;
    if (target.type === 'roll') {
      const gap = distance(at, unit);
      const dx = (at.x - unit.x) / gap,
        dz = (at.z - unit.z) / gap;
      unit.roll = { dx, dz, left: 8, length: Math.min(8, this.sweepRoad(unit, dx, dz, 0.41, 8)) };
      (unit.rolled ??= new Set()).clear();
      unit.travelX = unit.travelZ = 0;
      unit.windup = 0.75;
      unit.target = target;
      this.game.signal('spool', unit);
      return;
    }
    if (target.type === 'volley') {
      const pattern = threatPattern(unit.kind, this.game.wave);
      if (pattern && unit.kind === 'dozer')
        unit.redirected = this.game.mechanics?.mounted
          .get('G08')
          ?.handler.redirect?.(this.context, unit, pattern);
      const fan =
        pattern &&
        this.threats.arm(unit.id, unit, unit.redirected ?? at, pattern, this.game.shotBlocked);
      if (!fan) return;
      unit.threat = fan;
      unit.windup = fan.duration;
      unit.target = target;
      unit.windupDamage = 0;
      return;
    }
    unit.target = target;
    unit.windupDamage = 0;
    const setup = IMPACTS[unit.kind];
    const aimed =
      target.type === 'area' ||
      (target.type === 'property' &&
        (unit.kind !== 'developer' || isCondemnable(this.game.map.objectives[target.index])));
    if (setup && aimed) {
      unit.impact = { x: at.x, z: at.z };
      unit.windup =
        (unit.kind === 'drone' ? setup.windup * 0.34 : setup.windup) +
        (this.game.call ? (unit.kind === 'permit' ? 0.45 : unit.kind === 'market' ? 0.75 : 0) : 0);
    } else {
      unit.windup = meleeWindup(unit.kind);
    }
  }

  private endWindup(unit: Unit) {
    if (unit.redirected) {
      this.board.release(unit.id);
      unit.redirected = undefined;
    }
    unit.roll = undefined;
    if (unit.threat) {
      this.threats.cancel(unit.id);
      unit.threat = undefined;
    }
    unit.target = null;
    unit.impact = undefined;
    unit.windup = 0;
  }

  private attack(unit: Unit, target: Target) {
    if (target.type === 'volley') {
      const fan = unit.threat;
      const pattern = threatPattern(unit.kind, this.game.wave);
      if (fan && pattern) {
        this.threats.fire(unit.id, fan, pattern, unit);
        this.game.signal('volley', fan.from);
        // The reserved warning became a live attack; dropping the marker
        // must not cancel the stream that just started.
        unit.threat = undefined;
      }
      this.endWindup(unit);
      unit.cooldown = 2.45;
      return;
    }
    const impact = unit.impact;
    this.endWindup(unit);
    const config = unit.tuning ?? UNITS[unit.kind];
    const damage =
      (unit.strike ?? config.hit) * (unit.escort ? 0.34 : 1) * (1 + this.game.pressure * 0.07);
    unit.cooldown = config.mass >= 4 ? 1.35 : unit.kind === 'courier' ? 0.78 : 0.92;
    if (!impact) unit.cooldown *= 0.85;

    if (impact && (target.type === 'area' || target.type === 'property')) {
      const siege = target.type === 'property';
      switch (unit.kind) {
        case 'drone': {
          const lot = siege ? this.game.map.objectives[target.index] : undefined;
          this.defenseFlights.drop(this.game, unit, impact, damage, lot);
          unit.cooldown = IMPACTS.drone!.windup * 0.66 + (siege ? 3.2 : 3.2 * 0.88);
          return;
        }
        case 'market':
          this.landArea(unit.kind, impact, damage, siege);
          unit.open = true;
          unit.cooldown = MARKET_RECOVERY;
          return;
        case 'fund':
          this.landArea(unit.kind, impact, damage, siege);
          unit.cooldown = siege ? 2.5 : 2.5 * 0.88;
          return;
        case 'permit':
          if (siege) break;
          this.landArea(unit.kind, impact, damage * 0.65, false);
          return;
      }
    }
    switch (target.type) {
      case 'player': {
        const gap = distance(unit, this.game.player);
        const reach = (config.radius + 0.76) * MELEE_REACH_SCALE;
        if (gap <= reach && this.clearLane(unit, this.game.player, gap))
          this.hitPlayer(unit, reach, damage);
        // Baiting a swing must still expose the core, even on a miss.
        if (unit.kind === 'market') {
          unit.open = true;
          unit.cooldown = MARKET_RECOVERY;
        }
        break;
      }
      case 'build':
        this.hitBuild(unit, target.item, damage);
        break;
      case 'prop': {
        const prop = target.prop;
        if (
          this.game.scenery.propAt(prop.cell) === prop &&
          distance(unit, prop) <= this.breachReach(unit) &&
          this.breachLane(unit, prop, prop.cell)
        ) {
          const force = config.mass >= 3.5 ? 1.7 : 1;
          this.game.scenery.strike(prop.cell, Math.max(5, damage) * force);
        }
        break;
      }
      case 'property':
        this.hitProperty(unit, target.index, damage, impact);
        break;
    }
  }

  private hitPlayer(at: Point, reach: number, damage: number) {
    if (distance(this.game.player, at) <= reach) this.game.damageMech(damage, 'strike');
  }

  private hitBuild(unit: Unit, item: Deployable, damage: number) {
    const index = cellAt(item.x, item.z);
    if (
      item.hp <= 0 ||
      this.game.obstacle(index) !== item ||
      distance(unit, item) > 1.7 * MELEE_REACH_SCALE ||
      !this.breachLane(unit, item, index)
    )
      return;
    if (unit.kind === 'inspector' && item.kind !== 'barrier') damage = item.hp;
    if (unit.kind === 'dozer') damage *= 2.25;
    if (item.kind === 'barrier') damage *= 0.66;
    if (item.kind === 'sprinkler' || item.kind === 'cabinet') damage *= 1.35;
    this.game.damageBuild(item, damage);
    // Only enemy destruction triggers the burst; packing up a district never does.
    if (
      item.hp <= 0 &&
      item.kind === 'planter' &&
      this.game.phase === 'combat' &&
      this.game.survivors.breakaway
    ) {
      this.threats.clearNear(item, 2.5);
      this.game.signal('splash', item, 4);
    }
  }

  private hitProperty(unit: Unit, index: number, damage: number, impact?: Point) {
    const game = this.game;
    const objective = game.map.objectives[index];
    if (!game.attackable(index) || distance(unit, objective) > 3.6) return;
    if (!game.call && unit.kind === 'developer' && impact && isCondemnable(objective)) {
      game.damageObjective(index, objective.hp);
      objective.construction = true;
      for (const tile of game.map.tiles) {
        if (frontage(objective, tile)) tile.ground = 'construction';
      }
      return;
    }
    if (unit.kind === 'permit' && impact) {
      this.hitPlayer(impact, IMPACTS.permit!.radius, damage * 0.65);
      game.signal('claim', impact);
    }
    game.damageObjective(index, damage * (game.call ? (unit.kind === 'permit' ? 0.56 : 0.72) : 1));
    if (objective.hp > 0) game.signal('hit', objective, 0.4);
  }

  private landArea(kind: EnemyKind, impact: Point, damage: number, siege: boolean) {
    const game = this.game;
    const radius = IMPACTS[kind]!.radius;
    game.scenery.impact(impact, radius, damage);
    this.hitPlayer(impact, radius, damage * (game.call && kind === 'market' ? 0.58 : 1));
    if (siege) {
      const propertyDamage = damage * (kind === 'drone' ? 0.45 : 1) * (game.call ? 0.72 : 1);
      for (let i = 0; i < game.map.objectives.length; i++) {
        const objective = game.map.objectives[i];
        if (!game.attackable(i) || distance(objective, impact) > radius) continue;
        game.damageObjective(i, propertyDamage);
      }
    }

    switch (kind) {
      case 'drone':
        this.paintImpact(impact, radius, false);
        game.signal('sludge', impact, radius);
        break;
      case 'market':
        game.signal('stamp', impact, radius);
        break;
      case 'fund':
      case 'permit':
        if (kind === 'fund') this.paintImpact(impact, radius, true);
        game.signal('claim', impact, radius);
        break;
    }
  }

  private paintImpact(impact: Point, radius: number, claim: boolean) {
    const r = Math.ceil(radius);
    for (let z = -r; z <= r; z++) {
      for (let x = -r; x <= r; x++) {
        const index = cellAt(impact.x + x, impact.z + z);
        if (index === NO_CELL) continue;
        const tile = this.game.map.tiles[index];
        if (tile.solid || distance(tile, impact) > radius) continue;
        this.dirty(index, claim ? 0.67 : 0.92);
        if (claim) tile.claimed = true;
      }
    }
  }

  private spawnClerk(unit: Unit, dt: number) {
    if (unit.kind !== 'replicator' || unit.offspring >= MAX_OFFSPRING) return;
    unit.spawnClock -= dt;
    if (unit.spawnClock > 0) return;
    unit.spawnClock = 0.5;
    if (this.replicas >= MAX_REPLICAS || this.enemies.length >= this.groundCap - 4) return;
    const index = cellAt(unit.x, unit.z);
    for (const offset of REPLICA_OFFSETS) {
      const at = this.game.map.tiles[index + offset];
      if (!at || distance(unit, at) > 1.65 || !this.safeSpawn('clerk', at)) continue;
      this.spawn('clerk', at, true);
      unit.offspring++;
      unit.spawnClock = 7;
      return;
    }
  }

  private dirty(index: number, amount: number) {
    const tile = this.game.map.tiles[index];
    tile.dirt = Math.min(1, tile.dirt + amount * (1 - tile.wet * 0.78));
  }
}
