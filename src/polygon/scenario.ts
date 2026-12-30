import { DROP_COUNT } from '../airdrop';
import { BUILD, MAX_ENEMIES, UNITS, UPGRADES } from '../content';
import type { StreetProp } from '../destruction';
import { GEAR_IDS, type GearId, type MachineId } from '../expansion/ids';
import type { Game } from '../game';
import type { Deployable, DistrictMap, EnemyKind, Point, UpgradeId } from '../model';
import type { NozzlePair } from '../nozzle-pair';
import { compatible, NOZZLE_ORDER } from '../nozzles';
import { CAMPAIGN_WAVES, YOKAI_AFTER } from '../progression';
import type { RuleEdit, Rules } from '../rules';
import { KIT, type FieldCard, type Salvage } from '../survivors';
import { cellAt, DEPTH, distance, Flow, frontage, NO_CELL, WIDTH } from '../world';
import type { TapeAction } from './tape';

export interface SpawnSpec {
  readonly id: string;
  readonly kind: EnemyKind | MachineId;
  readonly variant: 'normal' | 'roller' | 'escort' | 'airdrop' | 'landed';
  readonly position: Readonly<Point>;
  readonly facing: number;
  readonly tick: number;
  readonly count: number;
  /** Combat ticks between bodies from the same ramp. */
  readonly spacing: number;
  readonly controller: 'fixed' | 'passive' | 'approach' | 'recorded' | 'ai';
  readonly hp?: number;
  readonly commands?: readonly Readonly<{ tick: number; x: number; z: number }>[];
  readonly capacity?: number;
  readonly commitTick?: number;
  readonly waypoints?: readonly Readonly<Point>[];
  readonly status?: Readonly<{ wet?: number; stun?: number; corrosion?: number }>;
  readonly target?: string;
  readonly partHp?: Readonly<Record<string, number>>;
  readonly commitment?: Readonly<{ kind: string; remaining: number; aim: Readonly<Point> }>;
}

export interface TrialSpec {
  readonly version: 1;
  readonly build: string;
  readonly rulesFingerprint: string;
  readonly edits: readonly RuleEdit[];
  readonly fixture: 'F1' | 'F2' | 'F3' | 'F4' | 'F5' | 'F6' | 'F7' | 'F8' | 'campaign';
  readonly variant: string;
  readonly start: 'campaign' | 'yokai';
  readonly transform?: Readonly<{ origin: Point; bearing: 'N' | 'E' | 'S' | 'W' }>;
  readonly hazard?: Readonly<{ enabled: boolean; warningTick: number }>;
  readonly partHp?: Readonly<Record<string, number>>;
  readonly route: number;
  readonly wave: number;
  readonly short: boolean;
  /** All opportunity streams derive from seed; variationSeed belongs to campaign dispatch. */
  readonly seed: number;
  readonly variationSeed: number;
  readonly terrain: DistrictMap;
  readonly props: readonly StreetProp[];
  readonly spawns: readonly SpawnSpec[];
  readonly phase: 'prep' | 'combat';
  readonly encounter?: 'yokai' | 'receiver';
  readonly setup: readonly TapeAction[];
  readonly player: Readonly<{
    position: Point;
    aim: Point;
    velocity: Point;
    hp: number;
    water: number;
    tank: number;
    pulseCooldown: number;
    burstCooldown: number;
    dashCooldown: number;
  }>;
  readonly kit: readonly (FieldCard | GearId)[];
  readonly pair: NozzlePair;
  readonly upgrades: Readonly<Partial<Record<UpgradeId, number>>>;
  readonly deployables: readonly Deployable[];
  readonly salvage: readonly Salvage[];
  readonly points: number;
  readonly reserves: number;
  readonly pressure: number;
  readonly horizon: number;
  readonly terminal: 'horizon' | 'clear' | 'encounter' | 'campaign';
  readonly director: 'fixed' | 'live';
  readonly control: 'manual' | 'scripted' | 'reactive' | 'optimized';
  readonly sandbox: boolean;
}

const MECH_RADIUS = 0.25;
const MAX_TICKS = 60 * 60 * 60 * 24;
const light = ['clerk', 'courier', 'sludge'];
const machineRadius: Record<MachineId, number> = {
  A01: 0.39,
  A02: 0.42,
  A03: 0.55,
  A04: 0.39,
  A05: 0.42,
  A06: 0.39,
  A07: 0.42,
  A08: 0.42,
  A09: 0.42,
  A10: 0.39,
  A11: 0.42,
  A12: 0.42,
  A13: 0.55,
  A14: 0.55,
  A15: 0.55,
  S01: 0.42,
  S02: 0.42,
  S03: 0.55,
  S04: 0.42,
  S05: 0.42,
  S06: 0.42,
  S07: 0.39,
  S08: 0.55,
  S09: 0.42,
  S10: 0.42,
  S11: 0.42,
  S12: 0.39,
  S13: 0.39,
  S14: 0.39,
  S15: 0.42,
};

function radius(kind: SpawnSpec['kind'], rules?: Rules) {
  if (Object.hasOwn(UNITS, kind)) return (rules?.enemy ?? UNITS)[kind as EnemyKind].radius;
  return machineRadius[kind as MachineId];
}

function bounded(n: number, min: number, max: number) {
  return Number.isFinite(n) && n >= min && n <= max;
}
function integer(n: number, min: number, max: number) {
  return Number.isInteger(n) && n >= min && n <= max;
}
function inside(p: Point) {
  return Number.isFinite(p.x) && Number.isFinite(p.z) && cellAt(p.x, p.z) !== NO_CELL;
}

// Match movement's square footprint, including interior cells of large bosses.
function obstructed(p: Point, r: number, blocked: (index: number) => boolean) {
  if (!inside(p)) return true;
  for (let z = Math.floor(p.z - r); z <= Math.floor(p.z + r); z++) {
    for (let x = Math.floor(p.x - r); x <= Math.floor(p.x + r); x++) {
      const index = cellAt(x, z);
      if (index === NO_CELL || blocked(index)) return true;
    }
  }
  return false;
}

function checkSettings(spec: TrialSpec, errors: string[], rules?: Rules) {
  if (spec.version !== 1 || !spec.build || !spec.rulesFingerprint)
    errors.push('Invalid version or fingerprint');
  const { transform, hazard } = spec;
  if (transform && (!inside(transform.origin) || !['N', 'E', 'S', 'W'].includes(transform.bearing)))
    errors.push('Invalid transform');
  if (hazard && (typeof hazard.enabled !== 'boolean' || !integer(hazard.warningTick, 0, MAX_TICKS)))
    errors.push('Invalid hazard');
  if (spec.partHp && (!spec.encounter || spec.fixture !== 'F7'))
    errors.push('Missing multipart encounter');
  if (!integer(spec.wave, 1, CAMPAIGN_WAVES)) errors.push('Invalid wave');
  if (!integer(spec.route, 1, 6)) errors.push('Invalid route');
  if (!integer(spec.horizon, 1, MAX_TICKS)) errors.push('Invalid horizon');
  for (const key of ['seed', 'variationSeed', 'points', 'reserves'] as const) {
    if (!integer(spec[key], 0, 0xffffffff)) errors.push(`Invalid ${key}`);
  }
  if (!bounded(spec.pressure, 0, 100000)) errors.push('Invalid pressure');
  if (spec.phase !== 'prep' && spec.phase !== 'combat') errors.push('Invalid phase');
  if (!['campaign', 'yokai'].includes(spec.start)) errors.push('Invalid start');
  if (!['fixed', 'live'].includes(spec.director)) errors.push('Invalid director');
  if (!['manual', 'scripted', 'reactive', 'optimized'].includes(spec.control))
    errors.push('Invalid control');
  if (!['horizon', 'clear', 'encounter', 'campaign'].includes(spec.terminal))
    errors.push('Invalid terminal');
  if (spec.encounter !== undefined && !['yokai', 'receiver'].includes(spec.encounter))
    errors.push('Invalid encounter');
  if (spec.start === 'yokai' && spec.encounter !== 'yokai') errors.push('Yokai start requires Yokai');
  if (spec.encounter === 'yokai' && spec.wave !== YOKAI_AFTER) errors.push('Invalid Yokai wave');
  if (spec.encounter === 'receiver' && spec.wave !== CAMPAIGN_WAVES)
    errors.push('Invalid Receiver wave');
  if (spec.encounter && spec.spawns.length) errors.push('Duel cannot have extra spawns');
  if (
    spec.terminal === 'encounter' &&
    !spec.encounter &&
    !spec.spawns.some((s) => ['permit', 'fund', 'market'].includes(s.kind))
  )
    errors.push('Missing encounter');

  const p = spec.player;
  if (!inside(p.position) || !inside(p.aim)) errors.push('Invalid player position or aim');
  if (!bounded(Math.hypot(p.velocity.x, p.velocity.z), 0, 1000)) errors.push('Invalid player velocity');
  if (!bounded(p.tank, 1, 10000) || !bounded(p.water, 0, p.tank)) errors.push('Invalid water or tank');
  if (!bounded(p.hp, Number.MIN_VALUE, rules?.player.mech.hp ?? 100000))
    errors.push('Invalid player hp');
  for (const key of ['pulseCooldown', 'burstCooldown', 'dashCooldown'] as const) {
    if (!bounded(p[key], 0, MAX_TICKS / 60)) errors.push(`Invalid player ${key}`);
  }
}

function checkEquipment(spec: TrialSpec, errors: string[]) {
  const { slots, mutators, active } = spec.pair;
  if (slots.length !== 2 || mutators.length !== 2 || slots[0] === slots[1] || !integer(active, 0, 1))
    errors.push('Invalid nozzle pair');
  slots.forEach((id, i) => {
    if (!NOZZLE_ORDER.includes(id) || compatible(id, mutators[i]) !== mutators[i])
      errors.push(`Invalid assembly ${i}`);
  });
  for (const [id, level] of Object.entries(spec.upgrades)) {
    if (!Object.hasOwn(UPGRADES, id) || !integer(level, 0, 100)) errors.push(`Invalid upgrade ${id}`);
  }
  for (const id of spec.kit) {
    if (!Object.hasOwn(KIT, id) && !GEAR_IDS.some((g) => g === id)) errors.push(`Invalid kit ${id}`);
  }
}

function checkSalvage(spec: TrialSpec, errors: string[]) {
  const ids = new Set<number>();
  for (const drop of spec.salvage) {
    if (!integer(drop.id, 0, Number.MAX_SAFE_INTEGER) || ids.has(drop.id))
      errors.push(`Invalid salvage id ${drop.id}`);
    if (!inside(drop) || !bounded(drop.value, 0, 100000)) errors.push(`Invalid salvage ${drop.id}`);
    ids.add(drop.id);
  }
}

function checkTerrain(spec: TrialSpec, map: DistrictMap, errors: string[]) {
  const walls = new Set<number>();
  const occupied = new Set<number>();
  const protectedCells = new Set([map.helper, ...map.taps].map((p) => cellAt(p.x, p.z)));
  for (const item of [...spec.props, ...spec.deployables]) {
    const index = cellAt(item.x, item.z);
    const tile = map.tiles[index];
    const prop = 'cell' in item;
    const wall = prop || item.kind === 'barrier' || item.kind === 'planter';
    if (!tile || tile.x !== item.x || tile.z !== item.z || tile.solid || occupied.has(index)) {
      errors.push(`${item.kind}: invalid or occupied cell ${index}`);
      continue;
    }
    if (protectedCells.has(index) || tile.landingFile)
      errors.push(`${item.kind}: protected cell ${index}`);
    if (
      prop
        ? item.cell !== index || !Number.isFinite(item.angle) || !integer(item.stage, 0, 100)
        : !Object.hasOwn(BUILD, item.kind)
    )
      errors.push(`Invalid ${item.kind} at ${index}`);
    if (!bounded(item.capacity, 1, 100000) || !bounded(item.hp, Number.MIN_VALUE, item.capacity))
      errors.push(`Invalid ${item.kind} hp`);
    occupied.add(index);
    if (wall) walls.add(index);
  }
  return (i: number) => !map.tiles[i] || map.tiles[i].solid || walls.has(i);
}

function checkRoutes(
  map: DistrictMap,
  player: Point,
  blocked: (index: number) => boolean,
  errors: string[],
) {
  if (obstructed(player, MECH_RADIUS, blocked)) {
    errors.push('Player intersects terrain');
    return;
  }
  const flow = new Flow();
  flow.clear();
  flow.seed(cellAt(player.x, player.z));
  flow.fill(blocked);
  const reachable = (p: Point) => inside(p) && flow.distance[cellAt(p.x, p.z)] >= 0;
  if (map.taps[0]?.active && !reachable(map.taps[0])) errors.push('Protected tap unreachable');
  if (!reachable(map.helper)) errors.push('Helper unreachable');
  if (map.gates.some((g) => !reachable(g))) errors.push('Landing route blocked');
  map.objectives.forEach((o, i) => {
    if (!inside(o) || !bounded(o.capacity, 1, 100000) || !bounded(o.hp, 0, o.capacity))
      errors.push(`Invalid property ${i}`);
    if (o.hp > 0 && !map.tiles.some((tile, index) => flow.distance[index] >= 0 && frontage(o, tile)))
      errors.push(`Property ${i} unreachable`);
  });
}

function checkSpawn(s: SpawnSpec, horizon: number, errors: string[]) {
  const fail = (why: string) => errors.push(`${s.id}: ${why}`);
  if (!s.id.trim() || s.id === 'mech' || s.id.startsWith('property:')) fail('invalid id');
  if (!Object.hasOwn(UNITS, s.kind) && !Object.hasOwn(machineRadius, s.kind)) fail('invalid kind');
  if (!['normal', 'roller', 'escort', 'airdrop', 'landed'].includes(s.variant)) fail('invalid variant');
  if (!['fixed', 'passive', 'approach', 'recorded', 'ai'].includes(s.controller))
    fail('invalid controller');
  if (s.variant === 'roller' && s.kind !== 'dozer') fail('Roller requires Dozer');
  if (s.variant === 'airdrop' && s.kind !== 'courier') fail('airdrop requires Courier');
  if (s.variant === 'escort' && !light.includes(s.kind)) fail('invalid escort');
  if (s.controller === 'approach' && !s.waypoints?.length) fail('missing approach waypoints');
  if (!inside(s.position) || !Number.isFinite(s.facing)) fail('invalid position or facing');
  if (s.controller === 'recorded' && !s.commands?.length) fail('missing recorded commands');
  let last = -1;
  for (const command of s.commands ?? []) {
    if (
      !integer(command.tick, last + 1, horizon - s.tick - 1) ||
      !bounded(command.x, -1, 1) ||
      !bounded(command.z, -1, 1)
    )
      fail('invalid recorded command');
    last = command.tick;
  }
  if (s.capacity !== undefined && !bounded(s.capacity, s.hp ?? 1, 100000)) fail('invalid capacity');
  if (s.commitTick !== undefined && !integer(s.commitTick, s.tick, MAX_TICKS))
    fail('invalid commitment tick');
  if (
    !integer(s.tick, 0, horizon - 1) ||
    !integer(s.spacing, s.count > 1 ? 1 : 0, MAX_TICKS) ||
    s.tick + s.spacing * (s.count - 1) >= horizon
  )
    fail('tick or spacing outside horizon');

  if (s.hp !== undefined && !bounded(s.hp, Number.MIN_VALUE, 100000)) fail('invalid hp');
  if (s.partHp) fail('only multipart encounters accept part HP');
  if (s.status) {
    for (const [key, value] of Object.entries(s.status)) {
      if (!['wet', 'stun', 'corrosion'].includes(key) || !bounded(value, 0, key === 'wet' ? 1 : 100000))
        fail(`invalid ${key}`);
    }
  }
  const c = s.commitment;
  if (
    c &&
    (!['area', 'player', 'property', 'volley'].includes(c.kind) ||
      !inside(c.aim) ||
      !integer(c.remaining, 1, MAX_TICKS))
  )
    fail('invalid commitment');
}

function checkDependencies(s: SpawnSpec, spec: TrialSpec, map: DistrictMap, errors: string[]) {
  const fail = (why: string) => errors.push(`${s.id}: ${why}`);
  if (!s.kind.startsWith('S')) {
    if (['A13', 'A14', 'A15'].includes(s.kind) && !map.objectives.some((o) => o.hp > 0))
      fail('missing property');
    return;
  }
  const lots = map.objectives.filter((o) => o.hp > 0).length;
  const allies = spec.spawns.filter((a) => a.variant === 'escort' && light.includes(a.kind));
  const clerks = allies.some((a) => a.kind === 'clerk');
  if (['S02', 'S04', 'S10', 'S11'].includes(s.kind) && !clerks) fail('missing Clerk');
  if (['S01', 'S05', 'S06', 'S09', 'S12', 'S13', 'S15'].includes(s.kind) && !allies.length)
    fail('missing light escort');
  if (
    ['S04', 'S09'].includes(s.kind) &&
    !allies.some(
      (a) =>
        a.hp !== undefined &&
        a.capacity !== undefined &&
        a.hp < a.capacity &&
        (s.kind !== 'S04' || a.kind === 'clerk'),
    )
  )
    fail('missing injured escort');
  if (s.kind === 'S13' && !allies.some((a) => (a.status?.wet ?? 0) > 0)) fail('missing wet escort');
  if (['S03', 'S15'].includes(s.kind) && map.district.toString() !== 'spillway')
    fail('missing valve pads');
  if (s.kind === 'S07' && !spec.deployables.some((d) => d.kind === 'cabinet')) fail('missing circuit');
  if (s.kind === 'S11' && lots < 2) fail('needs two properties');
  if (
    s.kind === 'S12' &&
    !spec.pair.slots.includes('conductor') &&
    !spec.deployables.some((d) => d.kind === 'cabinet')
  )
    fail('missing arc equipment');
  if (s.kind === 'S14' && !spec.salvage.some((d) => d.kind === 'xp' && !d.held && !d.pulling))
    fail('missing salvage');
}

export function expandSpawns(spawns: readonly SpawnSpec[]): SpawnSpec[] {
  const result: SpawnSpec[] = [];
  for (const s of spawns) {
    if (!integer(s.count, 1, MAX_ENEMIES - result.length)) {
      throw new RangeError(`${s.id}: actor budget exceeded`);
    }
    for (let i = 0; i < s.count; i++) {
      const id = i === 0 ? s.id : `${s.id}:${i + 1}`;
      result.push({ ...s, id, count: 1, spacing: 0, tick: s.tick + i * s.spacing });
    }
  }
  return result.sort((a, b) => a.tick - b.tick);
}

function overlap(s: SpawnSpec, previous: readonly SpawnSpec[], rules?: Rules) {
  const r = radius(s.kind, rules);
  for (const other of previous) {
    if (other.tick !== s.tick && other.controller !== 'fixed') continue;
    if (distance(s.position, other.position) < r + radius(other.kind, rules))
      return `overlaps ${other.id}`;
  }
}

export function validateScenario(spec: TrialSpec, map = spec.terrain, rules?: Rules): string[] {
  const errors: string[] = [];
  checkSettings(spec, errors, rules);
  checkEquipment(spec, errors);
  checkSalvage(spec, errors);
  if (
    map.tiles.length !== WIDTH * DEPTH ||
    map.tiles.some(
      (t, i) =>
        t.x !== (i % WIDTH) - WIDTH / 2 + 0.5 ||
        t.z !== Math.floor(i / WIDTH) - DEPTH / 2 + 0.5 ||
        !Number.isFinite(t.wet) ||
        !Number.isFinite(t.dirt),
    )
  )
    return [...errors, 'Invalid terrain grid'];
  const blocked = checkTerrain(spec, map, errors);
  checkRoutes(map, spec.player.position, blocked, errors);
  if (spec.spawns.length > MAX_ENEMIES) return [...errors, 'Spawn list exceeds actor budget'];
  let count = 0;
  for (const s of spec.spawns) {
    count += s.count;
    if (!integer(s.count, 1, MAX_ENEMIES) || count > MAX_ENEMIES)
      return [...errors, `${s.id}: actor budget exceeded`];
    checkSpawn(s, spec.horizon, errors);
    checkDependencies(s, spec, map, errors);
  }
  if (errors.length) return errors;

  const expanded = expandSpawns(spec.spawns);
  const ids = new Set<string>();
  const previous: SpawnSpec[] = [];
  const drops = new Map<number, number>();
  for (const s of expanded) {
    if (ids.has(s.id)) errors.push(`Duplicate id ${s.id}`);
    ids.add(s.id);
    if (s.variant === 'airdrop') drops.set(s.tick, (drops.get(s.tick) ?? 0) + 1);
    const r = radius(s.kind, rules);
    if (obstructed(s.position, r, blocked)) errors.push(`${s.id}: intersects terrain`);
    if (s.waypoints?.some((p) => obstructed(p, r, blocked))) errors.push(`${s.id}: invalid waypoint`);
    if (s.tick === 0 && distance(s.position, spec.player.position) < r + MECH_RADIUS)
      errors.push(`${s.id}: overlaps mech`);
    const reason = overlap(s, previous, rules);
    if (reason) errors.push(`${s.id}: ${reason}`);
    previous.push(s);
  }
  for (const [tick, n] of drops)
    if (n !== DROP_COUNT) errors.push(`Tick ${tick}: airdrop requires ${DROP_COUNT} sites`);
  for (const s of expanded) {
    const target = s.target;
    if (
      !target ||
      target === 'mech' ||
      map.objectives.some((o, i) => o.hp > 0 && target === `property:${i}`)
    )
      continue;
    if (target === s.id || !ids.has(target)) errors.push(`${s.id}: invalid target ${target}`);
  }
  return errors;
}

type LiveStreet = Pick<Game, 'blocked' | 'player' | 'enemies' | 'airdrops' | 'rules'>;

/** No transport clearance margin. Queued drop seats already count toward the cap. */
export function spawnConflict(spec: SpawnSpec, game: LiveStreet, reserved = 0): string | undefined {
  if (game.enemies.length + reserved + game.airdrops.length * DROP_COUNT >= MAX_ENEMIES)
    return 'actor budget exceeded';
  const r = radius(spec.kind, game.rules);
  if (obstructed(spec.position, r, game.blocked)) return 'intersects terrain';
  if (distance(spec.position, game.player) < r + MECH_RADIUS) return 'overlaps mech';
  for (const unit of game.enemies) {
    if (unit.hp > 0 && distance(unit, spec.position) < r + radius(unit.kind, game.rules))
      return `overlaps unit ${unit.id}`;
  }
}

type Conflict = {
  readonly ok: false;
  readonly tick: number;
  readonly id: string;
  readonly reason: string;
};
type Batch = { readonly ok: true; readonly spawns: readonly SpawnSpec[] };
const EMPTY: Batch = { ok: true, spawns: [] };

/** Validate every seat before handing the tick to Fight. A conflict freezes the cursor. */
export class SpawnSchedule {
  private readonly seats: readonly SpawnSpec[];
  private cursor = 0;
  private stopped?: Conflict;

  constructor(spawns: readonly SpawnSpec[]) {
    this.seats = expandSpawns(spawns);
  }

  get pending() {
    return this.cursor < this.seats.length;
  }
  get conflict() {
    return this.stopped;
  }
  resume() {
    this.stopped = undefined;
  }

  due(tick: number, game: LiveStreet, reserved = 0): Batch | Conflict {
    if (this.stopped) return this.stopped;
    const next = this.seats[this.cursor];
    if (!next || next.tick > tick) return EMPTY;
    const spawns: SpawnSpec[] = [];
    for (let i = this.cursor; this.seats[i]?.tick === next.tick; i++) {
      const s = this.seats[i];
      const reason =
        next.tick < tick
          ? `missed tick ${next.tick}`
          : (spawnConflict(s, game, reserved + spawns.length) ?? overlap(s, spawns, game.rules));
      if (reason) return (this.stopped = { ok: false, tick, id: s.id, reason });
      spawns.push(s);
    }
    this.cursor += spawns.length;
    return { ok: true, spawns };
  }
}
