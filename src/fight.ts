import { DROP_COUNT, DROP_WARNING, landingSites } from './airdrop';
import { canal, districtRadius, shoreDistance } from './island';
import { berthFor, LandingFleet, type Berth, type Cargo, type LandingCraft } from './landing';
import { ThreatRack, threatPattern } from './threats';
import { CrowdGrid } from './crowd-grid';
import { callBudget } from './calls';
import { BOSS_TACTICS, IMPACTS, MAX_ENEMIES, MELEE_REACH_SCALE, meleeWindup, UNITS } from './content';
import type { Game } from './game';
import type { StreetProp } from './destruction';
import type { AirDrop, Deployable, Enemy, EnemyKind, Input, Objective, Point } from './model';
import { cellAt, DEPTH, distance, Flow, frontage, NO_CELL, WIDTH } from './world';
import { HoseMotion, MUTATORS, NOZZLES, rotaryOffset, valveOpen } from './nozzles';
import { GLIDE_RAM_SPEED } from './movement';

type WallContact = { axis?: 'x' | 'z' };
type Target =
  | { type: 'property'; index: number }
  | { type: 'build'; item: Deployable }
  | { type: 'prop'; prop: StreetProp }
  | { type: 'player' }
  | { type: 'area' }
  | { type: 'volley' };
type Aim = { at: Point; target?: Target };
type Unit = Enemy & {
  vx: number;
  vz: number;
  travelX?: number;
  travelZ?: number;
  sprint?: { x: number; z: number; seconds: number };
  cooldown: number;
  waypoint: number;
  windupDamage: number;
  spawnClock: number;
  offspring: number;
  replica: boolean;
  escort: boolean;
  pursuingPlayer: boolean;
  ramCooldown?: number;
  directHit?: number;
  ramFrom?: Point;
  target: Target | null;
};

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
const SPRINKLER_RADIUS = 2.45;
const SPRINKLER_PULSES = [Infinity, 9, 7, 5] as const;
// Neighboring heads on the same lateral supply reduce one another's pressure.
const SUPPLY_OFFSETS = Array.from({ length: 25 }, (_, i) => ({
  x: (i % 5) - 2,
  z: Math.floor(i / 5) - 2,
})).filter(({ x, z }) => x * x + z * z > 0 && x * x + z * z <= 5);
const ADJACENT = [-1, 1, -WIDTH, WIDTH];
const CARDINALS = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
] as const;
const APRON_RADIUS = 3;
const MIN_PACK_INTERVAL = 0.65;
const REPLICA_OFFSETS = [...ADJACENT, -WIDTH - 1, -WIDTH + 1, WIDTH - 1, WIDTH + 1];
export const BURST_LITERS = 19;
export const BURST_SECONDS = 0.7;
export const PULSE_LITERS = 8;
export const PULSE_SECONDS = 5;
export const PULSE_RADIUS = 5.2;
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
  readonly landings = new LandingFleet();
  readonly threats = new ThreatRack();
  private airdropClock = Infinity;
  private dropSerial = 0;
  private queue: EnemyKind[] = [];
  private readonly light = new Set<number>();
  private readonly crowd = new CrowdGrid();
  private crowdClock = 0;
  private nextUnit = 0;
  private nextGate = 0;
  private nextId = 0;
  private spawnClock = 0;
  private packInterval = 0;
  private packSize = 0;
  private callGates: Point[] = [];
  private sprinklerClock = 0;
  private readonly sprinklerSoaked = new Map<Unit, number>();
  private readonly exposedUtilities: Deployable[] = [];
  private injectionClock = 0;
  private priorityClock = 0;
  private replicas = 0;
  private courierAnnounced = false;
  private readonly pursuit = new Flow();
  private readonly condemnation = new Flow();
  private readonly utilities = new Flow();
  private hoseClock = 0;
  private pump = 0;
  private rotorTime = 0;
  private readonly nozzleMotion = new HoseMotion();
  private readonly washedUnits = new Set<Unit>();
  private readonly washedProps = new Set<number>();

  constructor(private readonly game: Game) {}

  private readonly boltHit = (damage: number) => this.hitPlayer(this.game.player, 0, damage);

  private grazeCredit = 0;
  private readonly nearMiss = () => {
    const { player, notice } = this.game;
    if (!player.gliding || player.hp <= 0 || !player.pulseCooldown || this.grazeCredit >= GRAZE_CAP)
      return;
    const saved = Math.min(GRAZE_SECONDS, player.pulseCooldown, GRAZE_CAP - this.grazeCredit);
    this.grazeCredit += saved;
    player.pulseCooldown -= saved;
    if (!notice || notice.subtitle || notice.speaker === 'Near miss') {
      this.game.say('Near miss', player.pulseCooldown ? 'Pulse −0.25s' : 'Pulse recharged', 1.15);
    }
  };

  begin(duration: number, boss?: EnemyKind) {
    this.clear();
    const { short, wave, pressure } = this.game;
    if (wave >= 2) this.airdropClock = short ? 3.5 : 7;
    const openingBudget = 28 + (wave - 1) * 2;
    const baseBudget = Math.max(openingBudget, 12 * 1.31 ** (wave - 1));
    const scale = (1 + pressure * 0.045) * (short ? 0.27 : 1);
    let budget = this.game.call ? callBudget(wave, short) : Math.ceil(baseBudget * scale);
    let dispatched = 0;
    while (budget > 0) {
      const available = ROSTER.filter((r) => r.from <= wave && UNITS[r.kind].cost <= budget);
      let roll = this.game.random() * available.reduce((sum, r) => sum + r.weight, 0);
      const drawn = available.find((r) => (roll -= r.weight) < 0) ?? available[0];
      this.queue.push(drawn.kind);
      // Dispatch a cheap escort alongside every fourth regular, starting in the opening pack.
      // Alternate player hunters with objective pressure; don't inflate the existing units' HP.
      dispatched++;
      if (dispatched % 4 === 2) this.queue.push(dispatched % 8 === 2 ? 'courier' : 'clerk');
      budget -= UNITS[drawn.kind].cost;
    }
    // Keep the old mixed roster as leaders; three light escorts make each dispatch a four-pack.
    // Bosses remain unique, and escorts are easy pressure-wash targets rather than HP sponges.
    const roster = this.queue.splice(0);
    for (let i = 0; i < roster.length; i++) {
      if (boss && i === (short ? 0 : Math.floor(roster.length * 0.4))) this.queue.push(boss);
      this.queue.push(roster[i]);
      for (const kind of [
        i % 3 === 0 ? 'courier' : 'clerk',
        'sludge',
        i % 2 ? 'courier' : 'clerk',
      ] as const) {
        this.light.add(this.queue.length);
        this.queue.push(kind);
      }
    }
    this.packSize = wave <= 2 ? 8 : wave <= 5 ? 10 : 12;
    // Transfer existing escorts to sea without inflating the wave or moving the boss.
    const trips = wave >= 4 ? 2 : 1;
    const reserve = Math.min(this.queue.length, Math.ceil(this.packSize * (short ? 0.75 : 1)));
    const radius = districtRadius(this.game.map.district);
    const quick = duration < 32;
    for (let trip = 0; trip < trips; trip++) {
      const count = Math.min(reserve, Math.floor(this.queue.length / (short ? 4 : 3)));
      const start = this.queue.length - count;
      if (!count || (boss && this.queue.slice(start).includes(boss))) break;
      const cargo = this.queue.splice(start).map((kind, i) => ({
        kind,
        escort: this.light.delete(start + i),
      }));
      const south = (wave + trip) % 2 === 1;
      const wait = trip ? (quick ? 3.9 : 12) : quick ? 0.44 : 1.45;
      this.landings.schedule(berthFor(radius, south ? 'south' : 'east'), cargo, wait);
    }
    this.packInterval = Math.max(
      MIN_PACK_INTERVAL,
      (duration * (short ? 0.57 : 0.72)) / Math.ceil(this.queue.length / this.packSize),
    );
    this.spawnClock = this.game.call ? 1.8 : short ? 0.12 : 0.9;
    if (this.game.call) this.nextGate = 0;
    this.callGates = this.game.call ? this.game.gatesForCall() : [];
  }

  cancelAirdrops() {
    this.airdrops.length = 0;
    this.airdropClock = Infinity;
  }

  clear() {
    this.cancelAirdrops();
    this.landings.clear();
    this.threats.clear();
    this.grazeCredit = 0;
    this.enemies.length = 0;
    this.queue.length = 0;
    this.light.clear();
    this.crowdClock = 0;
    this.nextUnit = 0;
    this.game.player.burstCharge = 0;
    this.hoseClock = 0;
    this.pump = this.rotorTime = 0;
    this.nozzleMotion.reset();
    this.game.player.streamLanes.length = 0;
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
    this.game.refreshRoutes();
    this.serviceAirdrops(dt);
    this.landings.step(dt, this.game.short, this.landingEvents);
    // Resolve the aimed guard before this tick's projectile contacts, not after damage.
    const p = this.game.player;
    if (p.pulseMode === 'counterjet') {
      if (input.pulse && this.spendPulse()) {
        this.threats.startCounterjet(p, p.aim, this.game.blocked, this.game.events);
      }
      this.threats.sweepCounterjet(dt, p, this.game.blocked, this.game.events);
    }
    this.threats.step(dt, this.game.player, this.game.blocked, this.boltHit, this.nearMiss);
    this.deploy(dt);
    this.tools(dt, input);
    this.sprinklerClock += dt;
    if (this.sprinklerClock >= 0.2) {
      this.serviceDefenses(this.sprinklerClock);
      this.sprinklerClock = 0;
    }

    this.crowdClock -= dt;
    if (this.crowdClock <= 0) {
      this.crowd.separate(this.enemies);
      this.crowdClock = 0.075;
    }
    this.refreshPriorityRoutes(dt);
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const unit = this.enemies[i];
      if (unit.hp > 0) this.moveUnit(unit, dt);
      else {
        this.threats.cancel(unit.id);
        const streak = this.game.wreck(
          unit,
          unit.escort ? 1 : UNITS[unit.kind].reward,
          (unit.directHit ?? 0) > 0,
          unit.ramFrom,
        );
        this.game.scrap.shatter(unit, streak, unit.ramFrom);
        if (unit.replica) this.replicas--;
        this.enemies.splice(i, 1);
      }
    }
  }

  // Ground gates and replicators share this cap so a promised pack never loses its seats.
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
    inbound: (craft: LandingCraft) => this.game.signal('foghorn', craft.berth.lip),
    ramp: (craft: LandingCraft) => this.game.signal('landing-ramp', craft.berth.lip),
    unload: (cargo: Cargo, berth: Berth, seat: number) => this.unload(cargo, berth, seat),
    divert: (cargo: readonly Cargo[]) => {
      for (const slot of cargo) {
        if (slot.escort) this.light.add(this.queue.length);
        this.queue.push(slot.kind);
      }
    },
  };

  private unload(cargo: Cargo, berth: Berth, seat: number) {
    if (this.enemies.length >= this.groundCap) return false;
    const { apron, outward } = berth;
    const lateral = (seat % 3) - 1;
    // Search only the narrow ramp and its inland fan, never the opposite shoreline.
    for (const depth of [0, 1, 2, 3]) {
      for (const offset of [lateral, 0, -lateral, -1, 1]) {
        const at = {
          x: apron.x - outward.x * depth + outward.z * offset,
          z: apron.z - outward.z * depth - outward.x * offset,
        };
        if (!this.safeSpawn(cargo.kind, at, 1.7)) continue;
        this.spawn(cargo.kind, at, false, cargo.escort, false, true);
        return true;
      }
    }
    return false;
  }

  private deploy(dt: number) {
    if (this.nextUnit >= this.queue.length || this.enemies.length >= this.groundCap) return;
    this.spawnClock -= dt;
    if (this.spawnClock > 0) return;
    const game = this.game;
    const gates = this.callGates.length ? this.callGates : game.map.gates;
    const front = Math.min(game.wave <= 3 ? 1 : 2, gates.length);
    const head = this.nextGate % (game.call ? front : gates.length);
    const quota = Math.min(
      this.packSize,
      this.queue.length - this.nextUnit,
      this.groundCap - this.enemies.length,
    );
    let best: Point[] = [];
    let dispatchGate = head;
    for (let i = 0; i < gates.length; i++) {
      const gateIndex = (head + i) % gates.length;
      const gate = gates[gateIndex];
      if (distance(gate, game.player) < SPAWN_CLEARANCE) continue;
      const apron = this.gateApron(gate);
      const pack: Point[] = [];
      for (let n = 0; n < quota; n++) {
        const kind = this.queue[this.nextUnit + n];
        const radius = UNITS[kind].radius;
        const at = apron.find(
          (point) =>
            pack.every((spot, j) => {
              const gap = radius + UNITS[this.queue[this.nextUnit + j]].radius + 0.1;
              return (point.x - spot.x) ** 2 + (point.z - spot.z) ** 2 >= gap ** 2;
            }) && this.safeSpawn(kind, point),
        );
        if (!at) break;
        pack.push(at);
      }
      if (pack.length > best.length) {
        best = pack;
        dispatchGate = gateIndex;
      }
      if (pack.length === quota) break;
    }
    if (!best.length) {
      this.spawnClock = 0.25;
      return;
    }
    // One gate per burst. If crowded, keep the rest queued instead of teleporting
    // the back of a pack to the opposite beach or catching up several packs at once.
    for (const at of best) {
      this.spawn(this.queue[this.nextUnit], at, false, this.light.has(this.nextUnit));
      this.nextUnit++;
    }
    this.nextGate = game.call ? this.nextGate + 1 : dispatchGate + 1;
    this.spawnClock = this.packInterval;
  }

  private gateApron(gate: Point): Point[] {
    const { blocked, map } = this.game;
    const start = cellAt(gate.x, gate.z);
    if (blocked(start)) return [];
    const cells = [start];
    const seen = new Set(cells);
    const sites: Point[] = [];
    // A small breadth-first apron grows along real walkable roads, not through
    // adjacent walls. Center-first order still works when only one gate is open.
    for (let i = 0; i < cells.length; i++) {
      const at = i === 0 ? gate : map.tiles[cells[i]];
      sites.push(at);
      for (const [dx, dz] of CARDINALS) {
        const cell = cellAt(at.x + dx, at.z + dz);
        if (seen.has(cell) || blocked(cell)) continue;
        seen.add(cell);
        const tile = map.tiles[cell];
        if (Math.abs(tile.x - gate.x) + Math.abs(tile.z - gate.z) <= APRON_RADIUS + 0.01)
          cells.push(cell);
      }
    }
    return sites;
  }

  private safeSpawn(kind: EnemyKind, at: Point, clearance = SPAWN_CLEARANCE) {
    const game = this.game;
    const index = cellAt(at.x, at.z);
    if (game.blocked(index) || distance(at, game.player) < clearance) return false;
    if (kind !== 'drone' && game.navigation.distance[index] < 0) return false;
    const radius = UNITS[kind].radius;
    for (const unit of this.enemies) {
      if (unit.hp <= 0) continue;
      const dx = unit.x - at.x,
        dz = unit.z - at.z;
      const separation = radius + UNITS[unit.kind].radius + 0.1;
      if (dx * dx + dz * dz < separation * separation) return false;
    }
    return true;
  }

  private spawn(
    kind: EnemyKind,
    at: Point,
    replica = false,
    escort = false,
    airdropped = false,
    landed = false,
  ) {
    const hp = UNITS[kind].hp * (escort ? 0.56 : 1) * (1 + this.game.pressure * 0.038);
    this.enemies.push({
      id: ++this.nextId,
      airdropped,
      landed,
      kind,
      x: at.x,
      z: at.z,
      hp,
      capacity: hp,
      livery: Math.floor(this.game.random() * 65536),
      facing: 0,
      wet: 0,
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
      target: null,
    });
    if (replica) this.replicas++;
    const tactic = BOSS_TACTICS[kind];
    if (tactic) this.game.say('Neon', tactic, 8);
    if (kind === 'courier' && !this.courierAnnounced && !this.game.notice) {
      this.courierAnnounced = true;
      this.game.say(
        'Neon',
        'Red pennant! Couriers follow you farther than the other machines. Sidestep the windup.',
        4,
        {
          subtitle: true,
        },
      );
    }
  }

  practiceHose(dt: number, input: Input) {
    this.tools(dt, { ...input, pulse: false, burst: false, releaseBurst: false });
  }

  private tools(dt: number, input: Input) {
    const game = this.game;
    const p = game.player;
    const levels = game.levels;
    // The accumulator takes the hose offline, but never stops movement or Pulse.
    // Time is combat time, not wall time: a menu can't finish a charge.
    const fire = input.releaseBurst && p.burstCharge === 1;
    const holding = input.burst && !input.releaseBurst;
    p.burstCharge =
      holding && p.water >= BURST_LITERS ? Math.min(1, p.burstCharge + dt / BURST_SECONDS) : 0;
    const spray = input.spray && !holding && !fire;
    p.spraying = spray;
    const lanes = p.streamLanes;
    if (!spray) {
      this.nozzleMotion.reset();
      lanes.length = 0;
      this.hoseClock = 0;
    }
    const time = this.pump;
    if (spray) this.rotorTime += dt;
    // Keep an incomplete pump beat on release; fluttering the trigger cannot skip its cooldown.
    if (spray || this.pump > 0) this.pump = (this.pump + dt) % 0.48;
    if (!spray && this.pump < time) this.pump = 0;
    if (!spray && !input.pulse && !fire) return;
    const dx = p.aim.x - p.x;
    const dz = p.aim.z - p.z;
    const norm = Math.hypot(dx, dz);
    const ux = norm < 0.03 ? 0 : dx / norm;
    const uz = norm < 0.03 ? -1 : dz / norm;
    const reach = 7.6 + levels.reach * 1.5;
    const force = 1 + levels.force * 0.19;

    if (input.pulse && p.pulseMode !== 'counterjet' && this.spendPulse()) {
      game.signal('pulse', p);
      game.survivors.catchBasin(p, PULSE_RADIUS);
      // Keep demolition and cleanup confined to the original core.
      game.scenery.impact(p, 3.8, 24 * force);
      for (const unit of this.enemies) {
        const offset = distance(p, unit);
        if (offset >= PULSE_RADIUS) continue;
        const falloff = 1 - (offset / PULSE_RADIUS) ** 2;
        const shove = Math.min(1, (PULSE_RADIUS - offset) / (PULSE_RADIUS - 3.5));
        const basinPush = game.survivors.basin && unit.wet > 0 ? 1.5 : 1;
        this.soak(unit, 23 * force * falloff, 7.3 * force * shove ** 3 * basinPush, true);
      }
      for (let z = -3; z <= 3; z++) {
        for (let x = -3; x <= 3; x++) {
          if (x * x + z * z <= 12) game.clean(cellAt(p.x + x, p.z + z), 0.38);
        }
      }
    }

    if (fire && p.water >= BURST_LITERS) {
      this.spend(BURST_LITERS);
      this.washedProps.clear();
      const limit = this.sweep(
        ux,
        uz,
        reach + 1.4,
        0.92,
        0.26 + levels.width * 0.045,
        42 * force,
        9.5 * force,
        0.88,
        'burst',
      );
      game.signal('burst', { x: p.x + ux * limit, z: p.z + uz * limit }, limit);
    }

    if (!spray) return;
    const trickle = p.water === 0;
    const strength = trickle ? 0.24 : 1;
    const fitting = NOZZLES[p.nozzle];
    const bank = p.mutator === 'bank' && p.nozzle === 'narrow';
    const mod = MUTATORS[p.mutator === 'bank' && !bank ? 'standard' : p.mutator];
    const motion = this.nozzleMotion;
    motion.advance(dt, dx, dz, reach * fitting.reach * mod.reach * (trickle ? 0.57 : 1));
    if (!valveOpen(p.nozzle, time)) {
      lanes.length = 0;
      p.spraying = false;
      this.hoseClock = 0;
      return;
    }
    if (!trickle)
      this.spend(
        dt *
          (game.call ? 5 : 9) *
          (1 - 0.12 * levels.recycle) *
          (game.wave >= 3 ? 1.15 : 1) *
          fitting.consumption *
          mod.consumption,
      );
    const heading = motion.heading + rotaryOffset(p.nozzle, this.rotorTime);
    const width = fitting.width * (1 + 0.2 * levels.width);
    const spread = fitting.flare * (1 + 0.25 * levels.width);
    this.washedUnits.clear();
    this.washedProps.clear();
    this.hoseClock -= dt;
    const emit = this.hoseClock <= 0;
    if (emit) this.hoseClock = 0.075;
    const damage = 33 * dt * strength * force * fitting.damage;
    const push = 11 * dt * strength * force * fitting.push * mod.push;
    // Needle may spend the unused length of its single jet on one reflection.
    // The DDA reports a face only on a solid wall hit, never on a bot.
    const wall: WallContact | undefined = bank ? {} : undefined;
    let count = fitting.angles.length;
    let remaining = motion.front;
    for (let i = 0; i < count; i++) {
      const reflected = i >= fitting.angles.length;
      const angle = heading + (reflected ? 0 : fitting.angles[i]);
      const lx = Math.cos(angle) * (wall?.axis === 'x' ? -1 : 1);
      const lz = Math.sin(angle) * (wall?.axis === 'z' ? -1 : 1);
      const lane = lanes[i] ?? (lanes[i] = { from: { x: 0, z: 0 }, at: { x: 0, z: 0 }, width: 0 });
      lane.reflected = reflected;
      if (reflected) {
        // Start just inside the open cell, including glancing angles and tile corners.
        lane.from.x = lanes[0].at.x - Math.cos(heading) * 0.0001;
        lane.from.z = lanes[0].at.z - Math.sin(heading) * 0.0001;
      } else {
        lane.from.x = p.x;
        lane.from.z = p.z;
      }
      const startWidth = reflected ? lanes[0].width : width;
      const limit = this.sweep(
        lx,
        lz,
        remaining,
        startWidth,
        spread,
        damage,
        push,
        dt * 1.45 * strength,
        'jet',
        lane.from,
        reflected ? undefined : wall,
      );
      lane.at.x = lane.from.x + lx * limit;
      lane.at.z = lane.from.z + lz * limit;
      lane.width = startWidth + limit * spread;
      if (i === 0 || reflected) Object.assign(p.streamEnd, lane.at);
      if (emit)
        game.events.push({
          kind: 'spray',
          at: { ...lane.at },
          from: { ...lane.from },
          nozzle: p.nozzle,
          lane: i,
          strength: strength / fitting.angles.length,
        });
      if (!reflected && wall?.axis && remaining - limit > 0.001) {
        remaining -= limit;
        count++;
      }
    }
    lanes.length = count;
    // Resolve all jets against the same bodies, even when the first contact is lethal.
    const origin = bank && count === 2 ? lanes[1].from : p;
    for (const unit of this.washedUnits) this.soak(unit, damage, push, true, origin);
  }

  private spendPulse() {
    const p = this.game.player;
    if (p.pulseCooldown > 0 || p.water < PULSE_LITERS) return false;
    this.spend(PULSE_LITERS);
    p.pulseCooldown = PULSE_SECONDS;
    this.grazeCredit = 0;
    return true;
  }

  private spend(amount: number) {
    const p = this.game.player;
    const used = Math.min(amount, p.water);
    p.water -= used;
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
    mode: 'jet' | 'burst',
    p: Point = this.game.player,
    wall?: WallContact,
  ) {
    const game = this.game;
    // Burst is an area attack. A continuous jet stops at the nearest visible bot
    // and must not wet pavement or break props beyond that point.
    let limit = mode === 'burst' ? this.trace(ux, uz, reach, wash, damage) : reach;
    let first: Unit | undefined;
    for (const unit of this.enemies) {
      const dx = unit.x - p.x;
      const dz = unit.z - p.z;
      const forward = dx * ux + dz * uz;
      if (unit.hp <= 0 || forward < 0) continue;
      const radius = UNITS[unit.kind].radius;
      if (forward > limit + (mode === 'jet' ? radius : 0)) continue;
      const side = Math.abs(dx * uz - dz * ux);
      const outside = Math.max(0, side - (width + forward * spread));
      if (outside > radius * 0.45) continue;
      // Preserve the aim tolerance, but stop the jet at the leading surface.
      // A large bot can intercept a lane before one with a nearer center.
      const entry =
        mode === 'jet' ? Math.max(0, forward - Math.sqrt(radius * radius - outside * outside)) : forward;
      if (entry > limit) continue;
      // Never let an edge or a body protruding through cover take the hit.
      if (mode === 'jet' || side > 0.05) {
        const d = Math.hypot(dx, dz);
        if (d > 0 && this.trace(dx / d, dz / d, d, 0, 0, p) < d - 0.00001) continue;
      }
      if (mode === 'burst') this.soak(unit, damage, push, true);
      else {
        first = unit;
        limit = entry;
      }
    }
    if (mode === 'jet') {
      const clipped = this.trace(ux, uz, limit, wash, damage, p, wall);
      if (first && clipped === limit) {
        this.washedUnits.add(first);
        if (wall) wall.axis = undefined;
      }
      limit = clipped;
    }
    game.scrap.jet(p, ux, uz, limit, width, push, spread);
    return limit;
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
  ) {
    const { game } = this;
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
      if (game.blocked(i)) {
        if (wall && axis && i !== NO_CELL) {
          const tile = game.map.tiles[i];
          const district = game.map.district;
          if (
            game.obstacle(i)?.kind === 'barrier' ||
            (tile.solid &&
              shoreDistance(tile, district) >= 0 &&
              !(district === 'europe' && canal(tile) === 'water'))
          )
            wall.axis = axis;
        }
        if (damage && !this.washedProps.has(i)) {
          this.washedProps.add(i);
          game.scenery.strike(i, damage);
        }
        return t;
      }
      if (wash) game.clean(i, wash);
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

  sideHit(unit: Unit, damage: number) {
    this.soak(unit, damage, 0);
  }

  private soak(unit: Unit, damage: number, push: number, direct = false, p: Point = this.game.player) {
    if (unit.hp <= 0) return;
    if (direct) unit.directHit = 0.95;
    const applied = unit.kind === 'market' && !unit.open ? damage * 0.45 : damage;
    unit.hp -= applied;
    unit.wet = 1;
    if (unit.kind === 'permit' && unit.target && unit.hp > 0) {
      unit.windupDamage += applied;
      if (unit.windupDamage >= PERMIT_INTERRUPT) {
        this.endWindup(unit);
        unit.cooldown = 1.4;
        this.game.signal('splash', unit, 1.7);
      }
    }
    if (!push) return;
    const dx = unit.x - p.x;
    const dz = unit.z - p.z;
    const pushFactor = push / (Math.max(0.1, Math.hypot(dx, dz)) * UNITS[unit.kind].mass);
    unit.vx += dx * pushFactor;
    unit.vz += dz * pushFactor;
  }

  private serviceDefenses(dt: number) {
    const game = this.game;
    const interval = SPRINKLER_PULSES[game.levels.sprinkler] ?? SPRINKLER_PULSES[3];
    this.injectionClock += dt;
    const injection = this.injectionClock >= interval;
    if (injection) this.injectionClock -= interval;
    this.exposedUtilities.length = 0;
    this.sprinklerSoaked.clear();
    for (let i = game.deployables.length - 1; i >= 0; i--) {
      const item = game.deployables[i];
      if (game.wave >= 9 && item.kind === 'barrier')
        game.damageBuild(item, (game.short ? 5 : 1.25) * dt);
      if (item.kind === 'tap' || item.kind === 'sprinkler') this.exposedUtilities.push(item);
      if (item.kind !== 'planter' && item.kind !== 'sprinkler') continue;
      const sprinkler = item.kind === 'sprinkler';
      const extra = sprinkler && injection;
      const radius = sprinkler ? SPRINKLER_RADIUS : 1.3;
      const pressure = sprinkler ? this.sprinklerPressure(item) : 1;
      const cleaning = (dt * (sprinkler ? 0.55 : 0.36) + (extra ? 0.38 : 0)) * pressure;
      const r = Math.floor(radius);
      for (let z = -r; z <= r; z++) {
        for (let x = -r; x <= r; x++) {
          if (x * x + z * z <= radius * radius) game.clean(cellAt(item.x + x, item.z + z), cleaning);
        }
      }
      if (!sprinkler) continue;
      game.signal(extra ? 'pulse' : 'splash', item, radius * (0.65 + pressure * 0.35));
      const damage = (dt * 6.5 + (extra ? 5 : 0)) * pressure;
      for (const unit of this.enemies) {
        if (unit.hp <= 0 || (this.sprinklerSoaked.get(unit) ?? 0) >= damage) continue;
        const gap = distance(item, unit);
        if (gap >= radius || !this.clearLane(item, unit, gap)) continue;
        this.sprinklerSoaked.set(unit, damage);
      }
    }
    // At an overlap, only the strongest spray counts. Build order has no effect.
    for (const [unit, damage] of this.sprinklerSoaked) this.soak(unit, damage, 0);
    this.sprinklerSoaked.clear();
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

  /** Sweep the actual collision-resolved glide path, not the desired motion through a wall. */
  ramGlide(from: Point, to: Point, speed: number) {
    if (speed < GLIDE_RAM_SPEED) return;
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const lengthSq = dx * dx + dz * dz;
    if (lengthSq < 1e-8) return;
    const length = Math.sqrt(lengthSq);
    const ux = dx / length;
    const uz = dz / length;
    const left = Math.min(from.x, to.x),
      right = Math.max(from.x, to.x);
    const near = Math.min(from.z, to.z),
      far = Math.max(from.z, to.z);
    for (const unit of this.enemies) {
      if (unit.hp <= 0 || unit.kind === 'drone' || (unit.ramCooldown ?? 0) > 0) continue;
      const config = UNITS[unit.kind];
      const reach = 0.29 + config.radius;
      if (
        unit.x < left - reach ||
        unit.x > right + reach ||
        unit.z < near - reach ||
        unit.z > far + reach
      )
        continue;
      const along = Math.max(
        0,
        Math.min(1, ((unit.x - from.x) * dx + (unit.z - from.z) * dz) / lengthSq),
      );
      const at = { x: from.x + dx * along, z: from.z + dz * along };
      const separationSq = (unit.x - at.x) ** 2 + (unit.z - at.z) ** 2;
      if (separationSq > reach ** 2 || !this.clearLane(at, unit, Math.sqrt(separationSq))) continue;
      unit.ramCooldown = 0.5;
      // A committed pass crushes baseline clankers even under late-wave pressure.
      // Glancing contacts, heavy units and bosses still use momentum-scaled damage.
      const crush = speed >= 11 && config.cost === 1;
      this.soak(unit, crush ? Math.max(unit.hp, 3 + speed * 1.8) : 3 + speed * 1.8, 0, true);
      const shove = (speed * 0.77) / config.mass;
      unit.vx += ux * shove;
      unit.vz += uz * shove;
      const ramFrom = { x: unit.x - ux, z: unit.z - uz };
      if (unit.hp <= 0) unit.ramFrom = ramFrom;
      this.game.events.push({
        kind: 'ram',
        at: { x: unit.x, z: unit.z },
        from: ramFrom,
        lethalRam: unit.hp <= 0,
        streak: this.game.streak.count,
        strength: Math.min(1, speed / 13),
      });
    }
  }

  private moveUnit(unit: Unit, dt: number) {
    const game = this.game;
    const config = UNITS[unit.kind];
    const flying = unit.kind === 'drone';
    const r = Math.min(config.radius, 0.41);
    unit.wet = Math.max(0, unit.wet - dt * 2.5);
    unit.cooldown = Math.max(0, unit.cooldown - dt);
    if (unit.ramCooldown) unit.ramCooldown = Math.max(0, unit.ramCooldown - dt);
    if (unit.directHit) unit.directHit = Math.max(0, unit.directHit - dt);
    game.slide(unit, unit.vx * dt, unit.vz * dt, r, flying);
    unit.vx *= 1 - dt * 6;
    unit.vz *= 1 - dt * 6;
    const index = cellAt(unit.x, unit.z);
    if (!flying && index !== NO_CELL)
      this.dirty(index, dt * (unit.escort ? 0.32 : 1) * (unit.kind === 'sludge' ? 0.55 : 0.048));
    this.spawnClerk(unit, dt);

    const hunt = this.inHuntRange(unit);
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
      this.brakeUnit(unit, dt, r, flying);
      if (unit.threat) {
        const pattern = threatPattern(unit.kind, game.wave);
        if (pattern) {
          this.threats.track(unit.threat, unit, game.player, pattern, unit.windup, dt, game.blocked);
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

    const move = this.aimUnit(unit, index);
    const dx = move.at.x - unit.x;
    const dz = move.at.z - unit.z;
    const length = Math.hypot(dx, dz);
    if (move.target || length <= 0.04) {
      if (length > 0.04) unit.facing = Math.atan2(dx, dz);
      this.brakeUnit(unit, dt, r, flying);
      if (move.target && unit.cooldown === 0) this.startWindup(unit, move.at, move.target);
      return;
    }
    // Intentional drive is independent of the impulse velocity (water, ramming,
    // crowd separation) above. Light bots get up to speed sooner than heavy ones.
    const tempo = config.mass < 2 ? (hunt ? 1.4 : 1.32) : 1.2;
    const topSpeed = config.speed * tempo * (game.short ? 1.3 : 1);
    let speed = topSpeed * (1 - unit.wet * 0.19);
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
        !this.clearRunway(unit, ux, uz, r)
      ) {
        unit.sprint = undefined;
      } else {
        const run = (unit.sprint ??= { x: ux, z: uz, seconds: 0 });
        run.seconds = Math.min(0.6, run.seconds + dt);
        speed *= 1 + 0.5 * Math.max(0, (run.seconds - 0.25) / 0.35);
      }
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
    unit.travelX = unit.x !== x ? nextX : 0;
    unit.travelZ = unit.z !== z ? nextZ : 0;
    if (Math.abs(unit.travelX) + Math.abs(unit.travelZ) > 0.04)
      unit.facing = Math.atan2(unit.travelX, unit.travelZ);
  }

  private clearRunway(unit: Unit, ux: number, uz: number, radius: number) {
    // Probe the next 1.2 tiles with the same footprint and collision rules as travel.
    const probe = { x: unit.x, z: unit.z };
    const dx = ux * 0.4;
    const dz = uz * 0.4;
    for (let i = 0; i < 3; i++) {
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
    if (unit.pursuingPlayer) return this.aimPlayer(unit, index);
    if (unit.kind === 'drone') return this.aimDroneProperty(unit);
    // Only unattended field taps and sprinkler heads are local detours.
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
    let reach = SPRINKLER_RADIUS + 0.35;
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
    const fan = unit.escort ? undefined : threatPattern(unit.kind, this.game.wave);
    if (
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
      (next === index || route.distance[next] === route.distance[index] - 1) &&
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

  private clearLane(from: Point, to: Point, gap: number) {
    const samples = Math.ceil(gap * 3);
    for (let i = 1; i < samples; i++) {
      const fraction = i / samples;
      if (
        this.game.blocked(
          cellAt(from.x + (to.x - from.x) * fraction, from.z + (to.z - from.z) * fraction),
        )
      )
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

  private followRoute(unit: Unit, index: number, route: Flow): Aim | undefined {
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

  private startWindup(unit: Unit, at: Point, target: Target) {
    if (target.type === 'volley') {
      const pattern = threatPattern(unit.kind, this.game.wave);
      const fan = pattern && this.threats.arm(unit.id, unit, at, pattern, this.game.blocked);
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
        setup.windup +
        (this.game.call ? (unit.kind === 'permit' ? 0.45 : unit.kind === 'market' ? 0.75 : 0) : 0);
    } else {
      unit.windup = meleeWindup(unit.kind);
    }
  }

  private endWindup(unit: Unit) {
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
        this.threats.fire(unit.id, fan, pattern);
        this.game.signal('volley', fan.from);
      }
      this.endWindup(unit);
      unit.cooldown = 2.45;
      return;
    }
    const impact = unit.impact;
    this.endWindup(unit);
    const config = UNITS[unit.kind];
    const damage = config.hit * (unit.escort ? 0.34 : 1) * (1 + this.game.pressure * 0.07);
    unit.cooldown = config.mass >= 4 ? 1.35 : unit.kind === 'courier' ? 0.78 : 0.92;
    if (!impact) unit.cooldown *= 0.85;

    if (impact && target.type === 'area') {
      this.landArea(unit, impact, unit.kind === 'permit' ? damage * 0.65 : damage, false);
      return;
    }
    if (
      impact &&
      target.type === 'property' &&
      (unit.kind === 'drone' || unit.kind === 'fund' || unit.kind === 'market')
    ) {
      this.landArea(unit, impact, damage, true);
      return;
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
    const { player } = this.game;
    if (player.hurt > 0 || distance(player, at) > reach) return;
    player.hurt = 0.55;
    player.hp = Math.max(0, player.hp - damage * (this.game.call ? 0.66 : 1));
    this.game.signal('hit', player, 1);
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
    if (item.kind === 'sprinkler') damage *= 1.35;
    this.game.damageBuild(item, damage);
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
      game.say('Neon', `${objective.name} is a permanent construction site.`);
      return;
    }
    if (unit.kind === 'permit' && impact) {
      this.hitPlayer(impact, IMPACTS.permit!.radius, damage * 0.65);
      game.signal('claim', impact);
    }
    game.damageObjective(index, damage * (game.call ? (unit.kind === 'permit' ? 0.56 : 0.72) : 1));
    if (objective.hp > 0) game.signal('hit', objective, 0.4);
    if (isCondemnable(objective)) game.say('Neon', `${objective.name} is vulnerable to redevelopment.`);
  }

  private landArea(unit: Unit, impact: Point, damage: number, siege: boolean) {
    const game = this.game;
    const radius = IMPACTS[unit.kind]!.radius;
    game.scenery.impact(impact, radius, damage);
    this.hitPlayer(impact, radius, damage * (game.call && unit.kind === 'market' ? 0.58 : 1));
    if (siege) {
      for (let i = 0; i < game.map.objectives.length; i++) {
        const objective = game.map.objectives[i];
        if (!game.attackable(i) || distance(objective, impact) > radius) continue;
        game.damageObjective(i, damage * (unit.kind === 'drone' ? 0.45 : 1) * (game.call ? 0.72 : 1));
      }
    }
    if (unit.kind === 'permit') {
      game.signal('claim', impact, radius);
      return;
    }
    if (unit.kind === 'market') {
      unit.open = true;
      unit.cooldown = MARKET_RECOVERY;
      game.signal('stamp', impact, radius);
    } else {
      this.paintImpact(impact, radius, unit.kind === 'fund');
      const recovery = unit.kind === 'drone' ? 3.2 : 2.5;
      unit.cooldown = siege ? recovery : recovery * 0.88;
      game.signal(unit.kind === 'drone' ? 'sludge' : 'claim', impact, radius);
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
