import { BUILD, UPGRADES } from './content';
import { Game, STEP } from './game';
import type { BuildKind, ContextAction, Input, Phase, Score, UpgradeId } from './model';
import {
  compatible,
  isCasualNozzle,
  MUTATORS,
  NOZZLE_ORDER,
  type Mutator,
  type NozzleId,
} from './nozzles';
import type { NozzlePair } from './nozzle-pair';
import { DEFAULT_RULES } from './rules';
import { KIT, type FieldCard } from './survivors';

export const REPLAY_FORMAT = 'streetbusters-replay' as const;
export const REPLAY_VERSION = 1 as const;
/** Bump when a simulation change alters deterministic playback. */
export const REPLAY_ENGINE = 1 as const;
export const TICK_RATE = 60;
export const MAX_REPLAY_TICKS = 1_000_000;
export const MAX_REPLAY_ACTIONS = 100_000;
export const MAX_REPLAY_EVENTS = 100_000;
export const MAX_REPLAY_BYTES = 64 * 1024 * 1024;
export const RUN_SEED = 0x53425553;
const PHASES: readonly Phase[] = ['prep', 'combat', 'upgrade', 'eviction', 'defeat', 'summary'];
const STARTS = ['campaign', 'yokai', 'crane'] as const;
export type RunStart = (typeof STARTS)[number];
const INTERACTIONS = ['refill', 'repair', 'helper', 'pickup'] as const;
const IMPELLERS = ['pump', 'clutch'] as const;
const OUTCOMES = ['evicted', 'defeat', 'incomplete'] as const;
export type ReplayOutcome = (typeof OUTCOMES)[number];
const EVENT_KINDS = [
  'start',
  'waveStart',
  'waveEnd',
  'upgradeOffer',
  'upgrade',
  'fieldDraft',
  'fieldReroll',
  'fieldCard',
  'build',
  'repair',
  'tank',
  'impeller',
  'equip',
  'interact',
  'boss',
  'damage',
  'propertyLost',
  'phase',
  'outcome',
] as const;
type EventKind = (typeof EVENT_KINDS)[number];

/** Stable canonical form and hash over plain simulation data. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_, item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    return Object.fromEntries(
      Object.keys(item)
        .sort()
        .map((key) => [key, Reflect.get(item, key)]),
    );
  });
}

export function replayFingerprint(value: unknown) {
  let hash = 2166136261;
  for (const byte of new TextEncoder().encode(canonical(value))) hash = Math.imul(hash ^ byte, 16777619);
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export const REPLAY_RULES_FINGERPRINT = replayFingerprint(DEFAULT_RULES);

export interface ReplaySetup {
  short: boolean;
  seed: number;
  route: number;
  start: RunStart;
  oneCall: boolean;
  variationSeed: number;
  pair: NozzlePair;
  rulesFingerprint: string;
}

/** Compact input: [x, z, aimX, aimZ, flags]. */
export type ReplayInput = [number, number, number, number, number];
const FLAG = { spray: 1, refill: 2, glide: 4, dash: 8, burst: 16, pulse: 32 } as const;

export type ReplayActionBody =
  | { kind: 'select'; build: BuildKind }
  | { kind: 'place'; build: BuildKind; x: number; z: number }
  | { kind: 'skip' }
  | { kind: 'upgrade'; upgrade: UpgradeId }
  | { kind: 'openDraft' }
  | { kind: 'rerollDraft' }
  | { kind: 'laterDraft' }
  | { kind: 'chooseCard'; card: FieldCard }
  | { kind: 'buyTank'; all: boolean }
  | { kind: 'useTank' }
  | { kind: 'repairMech' }
  | { kind: 'repairProperties'; index?: number }
  | { kind: 'interact'; interaction: ContextAction['kind'] }
  | { kind: 'impeller'; fitting: 'pump' | 'clutch' }
  | { kind: 'equip'; pair: NozzlePair }
  | { kind: 'clearInput' };

export type ReplayAction = ReplayActionBody & { at: number };

export interface ReplaySnapshot {
  tick: number;
  time: number;
  phase: Phase;
  wave: number;
  timer: number;
  player: {
    x: number;
    z: number;
    hp: number;
    water: number;
    tank: number;
    capacitor: number;
    nozzle: NozzleId;
    mutator: Mutator;
  };
  enemies: { count: number; hp: number };
  points: number;
  completed: number;
  score: Score;
  properties: { alive: number; hp: number };
  tanks: number;
}

export interface ReplayEvent {
  tick: number;
  kind: EventKind;
  [key: string]: unknown;
}

export interface ReplaySummary {
  tick: number;
  elapsed: number;
  phase: Phase;
  complete: boolean;
  outcome: ReplayOutcome;
  evicted: boolean;
  score: Score;
  wave: number;
  wavesCompleted: number;
  points: number;
  kills: number;
  hp: number;
  water: number;
  enemies: { count: number; hp: number };
  properties: { alive: number; hp: number };
  actions: number;
  digest: string;
}

export interface ReplayMeta {
  id?: string;
  name: string;
  createdAt: string;
  source: 'streetbusters';
}

export interface ReplayFile {
  format: typeof REPLAY_FORMAT;
  version: typeof REPLAY_VERSION;
  engine: typeof REPLAY_ENGINE;
  meta: ReplayMeta;
  setup: ReplaySetup;
  inputs: ReplayInput[];
  actions: ReplayAction[];
  snapshots: ReplaySnapshot[];
  events: ReplayEvent[];
  summary: ReplaySummary;
}

export class ReplayError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReplayError';
  }
}

const finite = (value: number) => (value === 0 ? 0 : value);
const clonePair = (pair: NozzlePair): NozzlePair => structuredClone(pair);
const cloneSetup = (setup: ReplaySetup): ReplaySetup => ({
  ...setup,
  pair: clonePair(setup.pair),
});

function encodeInput(input: Input): ReplayInput {
  let flags = 0;
  if (input.spray) flags |= FLAG.spray;
  if (input.refill) flags |= FLAG.refill;
  if (input.glide) flags |= FLAG.glide;
  if (input.dash) flags |= FLAG.dash;
  if (input.burst) flags |= FLAG.burst;
  if (input.pulse) flags |= FLAG.pulse;
  return [finite(input.x), finite(input.z), finite(input.aim.x), finite(input.aim.z), flags];
}

function decodeInput(tuple: ReplayInput): Input {
  const [x, z, aimX, aimZ, flags] = tuple;
  return {
    x,
    z,
    aim: { x: aimX, z: aimZ },
    spray: !!(flags & FLAG.spray),
    refill: !!(flags & FLAG.refill),
    glide: !!(flags & FLAG.glide),
    dash: !!(flags & FLAG.dash),
    burst: !!(flags & FLAG.burst),
    pulse: !!(flags & FLAG.pulse),
  };
}

export function setupFromGame(game: Game, pair: NozzlePair): ReplaySetup {
  return {
    short: game.short,
    seed: game.seed,
    route: game.route,
    start: game.start,
    oneCall: false,
    variationSeed: game.variationSeed,
    pair: clonePair(pair),
    rulesFingerprint: REPLAY_RULES_FINGERPRINT,
  };
}

export function outcomeOf(game: Game): ReplayOutcome {
  if (game.evicted || game.phase === 'eviction') return 'evicted';
  if (game.phase === 'defeat' || game.phase === 'summary') return 'defeat';
  return 'incomplete';
}

function snapshotAt(game: Game, tick: number): ReplaySnapshot {
  const p = game.player;
  const objectives = game.map.objectives;
  return {
    tick,
    time: tick / TICK_RATE,
    phase: game.phase,
    wave: game.wave,
    timer: finite(game.timer),
    player: {
      x: finite(p.x),
      z: finite(p.z),
      hp: finite(p.hp),
      water: finite(p.water),
      tank: finite(p.tank),
      capacitor: finite(p.capacitor),
      nozzle: p.nozzle,
      mutator: p.mutator,
    },
    enemies: {
      count: game.enemies.length,
      hp: finite(game.enemies.reduce((sum, enemy) => sum + Math.max(0, enemy.hp), 0)),
    },
    points: finite(game.points),
    completed: game.completed,
    score: { ...game.score },
    properties: {
      alive: objectives.filter((lot) => lot.hp > 0).length,
      hp: finite(objectives.reduce((sum, lot) => sum + Math.max(0, lot.hp), 0)),
    },
    tanks: game.emergencyTanks,
  };
}

/** A compact, comparable fingerprint of the public simulation state. */
export function stateDigest(game: Game, tick: number): string {
  const p = game.player;
  const map = game.map;
  return replayFingerprint({
    tick,
    combatTick: game.combatTick,
    phase: game.phase,
    wave: game.wave,
    timer: game.timer,
    points: game.points,
    pressure: game.pressure,
    emergencyTanks: game.emergencyTanks,
    completed: game.completed,
    disabled: game.disabled,
    liters: game.liters,
    evicted: game.evicted,
    stamp: game.stamp,
    build: game.build,
    choices: game.choices,
    levels: game.levels,
    call: game.call,
    pickup: game.pickup,
    player: {
      x: p.x,
      z: p.z,
      hp: p.hp,
      water: p.water,
      tank: p.tank,
      capacitor: p.capacitor,
      pulseCooldown: p.pulseCooldown,
      perfectFlash: p.perfectFlash,
      burstCooldown: p.burstCooldown,
      dashTime: p.dashTime,
      dashCooldown: p.dashCooldown,
      dashChain: p.dashChain,
      dashAge: p.dashAge,
      dodged: p.dodged,
      dodgeFlash: p.dodgeFlash,
      glideVelocity: p.glideVelocity,
      thrusting: p.thrusting,
      boosted: p.boosted,
      gliding: p.gliding,
      refilling: p.refilling,
      hurt: p.hurt,
      aim: p.aim,
      moving: p.moving,
      spraying: p.spraying,
      streamEnd: p.streamEnd,
      nozzle: p.nozzle,
      mutator: p.mutator,
      hammerCharge: p.hammerCharge ?? null,
      rounds:
        p.rounds?.map((r) => [
          r.x,
          r.z,
          r.ux,
          r.uz,
          r.travel,
          r.range,
          r.width,
          r.damage,
          r.mass,
          r.speed,
          r.pressure,
          r.slot,
        ]) ?? null,
      railShot: p.railShot
        ? [p.railShot.from.x, p.railShot.from.z, p.railShot.at.x, p.railShot.at.z, p.railShot.age]
        : null,
      streamLanes: p.streamLanes.map((lane) => ({
        from: lane.from,
        at: lane.at,
        width: lane.width,
        reflected: lane.reflected,
        spiral: lane.spiral,
        beatPhase: lane.beatPhase,
      })),
    },
    map: {
      district: map.district,
      surrounding: map.surrounding,
      demolished: !!map.demolished,
      tiles: map.tiles.map((tile) => [
        tile.dirt,
        tile.wet,
        tile.claimed ? 1 : 0,
        tile.solid ? 1 : 0,
        tile.ground,
      ]),
      objectives: map.objectives.map((lot) => [lot.hp, lot.capacity]),
      taps: map.taps.map((tap) => tap.active),
      gates: map.gates,
      helper: map.helper,
      start: map.start,
    },
    scenery: game.scenery.props.map((prop) => [
      prop.x,
      prop.z,
      prop.kind,
      prop.cell,
      prop.hp,
      prop.capacity,
      prop.stage,
      prop.angle,
    ]),
    enemies: game.enemies.map((enemy) => ({
      id: enemy.id,
      kind: enemy.kind,
      x: enemy.x,
      z: enemy.z,
      hp: enemy.hp,
      capacity: enemy.capacity,
      livery: enemy.livery,
      facing: enemy.facing,
      wet: enemy.wet,
      soak: enemy.soak,
      corrosion: enemy.corrosion,
      stun: enemy.stun,
      windup: enemy.windup,
      open: enemy.open,
      impact: enemy.impact,
      roller: enemy.roller,
      roll: enemy.roll,
      airdropped: enemy.airdropped,
      landed: enemy.landed,
    })),
    deployables: game.deployables.map((item) => [
      item.kind,
      item.x,
      item.z,
      item.hp,
      item.capacity,
      item.primed ? 1 : 0,
      item.chargeCooldown ?? 0,
    ]),
    survivors: {
      xp: game.survivors.xp,
      level: game.survivors.level,
      pending: game.survivors.pending,
      rerolls: game.survivors.rerolls,
      gear: game.survivors.gear,
      rank: game.survivors.rank,
      impeller: game.survivors.impeller,
      returnJet: game.survivors.returnJet,
      breakaway: game.survivors.breakaway,
      lastDrop: game.survivors.lastDrop,
      capacitor: game.survivors.capacitor,
      capacitorCharge: game.survivors.capacitorCharge,
      waspDisabled: game.survivors.waspDisabled,
      basin: game.survivors.basin,
      wing: game.survivors.wing,
      rider: game.survivors.rider,
      drops: game.survivors.drops.map((drop) => [
        drop.id,
        drop.kind,
        drop.x,
        drop.z,
        drop.value,
        drop.pulling,
        drop.held ? 1 : 0,
        drop.origin?.x ?? null,
        drop.origin?.z ?? null,
      ]),
      wasps: game.survivors.wasps.length,
      choices: game.survivors.choices,
    },
    yokai: game.yokai
      ? {
          x: game.yokai.x,
          z: game.yokai.z,
          yaw: game.yokai.yaw,
          age: game.yokai.age,
          action: game.yokai.action,
          berserk: game.yokai.berserk,
          parts: Object.fromEntries(
            Object.entries(game.yokai.parts).map(([key, part]) => [
              key,
              [part.hp, part.capacity, part.corrosion, part.stun],
            ]),
          ),
        }
      : null,
    receiver: game.receiver
      ? {
          phase: game.receiver.phase,
          ageTicks: game.receiver.ageTicks,
          remaining: game.receiver.remaining,
          exposedPart: game.receiver.exposedPart,
          couplings: game.receiver.couplings.map((face) => [face.hp, face.maxHp]),
          breakOrder: game.receiver.breakOrder,
        }
      : null,
  });
}

function summaryAt(game: Game, tick: number, actions: number): ReplaySummary {
  const alive = game.map.objectives.filter((lot) => lot.hp > 0).length;
  const outcome = outcomeOf(game);
  return {
    tick,
    elapsed: tick / TICK_RATE,
    phase: game.phase,
    complete: outcome !== 'incomplete',
    outcome,
    evicted: game.evicted,
    score: { ...game.score },
    wave: game.wave,
    wavesCompleted: game.completed,
    points: finite(game.points),
    kills: game.disabled,
    hp: finite(game.player.hp),
    water: finite(game.player.water),
    enemies: {
      count: game.enemies.length,
      hp: finite(game.enemies.reduce((sum, enemy) => sum + Math.max(0, enemy.hp), 0)),
    },
    properties: {
      alive,
      hp: finite(game.map.objectives.reduce((sum, lot) => sum + Math.max(0, lot.hp), 0)),
    },
    actions,
    digest: stateDigest(game, tick),
  };
}

type TrackerState = {
  hp: number;
  dead: number;
  phase: Phase;
  wave: number;
  yokai: boolean;
  berserk: boolean;
  crane: boolean;
  cranePhase?: string;
};

class ReplayTracker {
  readonly snapshots: ReplaySnapshot[] = [];
  readonly events: ReplayEvent[] = [];
  private state: TrackerState;

  constructor(game: Game) {
    this.state = {
      hp: game.player.hp,
      dead: game.map.objectives.filter((lot) => lot.hp <= 0).length,
      phase: game.phase,
      wave: game.wave,
      yokai: !!game.yokai,
      berserk: !!game.yokai?.berserk,
      crane: !!game.receiver,
      cranePhase: game.receiver?.phase,
    };
    this.snapshots.push(snapshotAt(game, 0));
    this.events.push({
      tick: 0,
      kind: 'start',
      short: game.short,
      route: game.route,
      start: game.start,
      seed: game.seed,
    });
  }

  afterStep(game: Game, tick: number) {
    this.observe(game, tick);
    if (tick % TICK_RATE === 0) this.recordSnapshot(game, tick);
  }

  afterAction(game: Game, tick: number, action: ReplayAction) {
    const event = this.actionEvent(tick, action);
    if (event) this.events.push(event);
    this.observe(game, tick);
    if (tick % TICK_RATE === 0) this.recordSnapshot(game, tick);
  }

  private recordSnapshot(game: Game, tick: number) {
    const next = snapshotAt(game, tick);
    const last = this.snapshots[this.snapshots.length - 1];
    if (last && last.tick === tick) this.snapshots[this.snapshots.length - 1] = next;
    else if (!last || last.tick < tick) this.snapshots.push(next);
  }

  private actionEvent(tick: number, action: ReplayAction): ReplayEvent | null {
    switch (action.kind) {
      case 'place':
        return { tick, kind: 'build', build: action.build, x: action.x, z: action.z };
      case 'upgrade':
        return { tick, kind: 'upgrade', upgrade: action.upgrade };
      case 'openDraft':
        return { tick, kind: 'fieldDraft' };
      case 'rerollDraft':
        return { tick, kind: 'fieldReroll' };
      case 'chooseCard':
        return { tick, kind: 'fieldCard', card: action.card };
      case 'repairMech':
        return { tick, kind: 'repair', target: 'mech' };
      case 'repairProperties':
        return {
          tick,
          kind: 'repair',
          target: 'properties',
          ...(action.index === undefined ? {} : { index: action.index }),
        };
      case 'impeller':
        return { tick, kind: 'impeller', fitting: action.fitting };
      case 'equip':
        return {
          tick,
          kind: 'equip',
          nozzle: action.pair.slots[action.pair.active],
          mutator: action.pair.mutators[action.pair.active],
        };
      case 'buyTank':
        return { tick, kind: 'tank', action: 'buy', all: action.all };
      case 'useTank':
        return { tick, kind: 'tank', action: 'use' };
      case 'interact':
        return { tick, kind: 'interact', interaction: action.interaction };
      default:
        return null;
    }
  }

  private observe(game: Game, tick: number) {
    const state = this.state;
    const hp = game.player.hp;
    if (hp < state.hp - 1e-9) {
      this.events.push({ tick, kind: 'damage', amount: state.hp - hp, hp });
    }
    state.hp = hp;

    const total = game.map.objectives.length;
    const dead = game.map.objectives.filter((lot) => lot.hp <= 0).length;
    if (dead > state.dead) {
      this.events.push({ tick, kind: 'propertyLost', lost: dead - state.dead, alive: total - dead });
    }
    state.dead = dead;

    const phase = game.phase;
    if (phase !== state.phase) {
      if (state.phase === 'combat' && phase !== 'combat') {
        this.events.push({ tick, kind: 'waveEnd', wave: state.wave, completed: game.completed });
      }
      if (phase === 'combat' && state.phase !== 'combat') {
        this.events.push({ tick, kind: 'waveStart', wave: game.wave });
      }
      if (phase === 'upgrade') {
        this.events.push({ tick, kind: 'upgradeOffer', wave: game.wave, choices: [...game.choices] });
      }
      const terminal = phase === 'eviction' || phase === 'defeat' || phase === 'summary';
      const wasTerminal =
        state.phase === 'eviction' || state.phase === 'defeat' || state.phase === 'summary';
      if (terminal) {
        this.events.push({ tick, kind: 'phase', phase, wave: game.wave });
        if (!wasTerminal) {
          const outcome = outcomeOf(game);
          this.events.push({
            tick,
            kind: 'outcome',
            outcome,
            evicted: game.evicted,
            score: game.score.total,
            completed: game.completed,
          });
        }
      }
      state.phase = phase;
    }
    state.wave = game.wave;

    const yokai = !!game.yokai;
    const berserk = !!game.yokai?.berserk;
    if (yokai !== state.yokai) {
      this.events.push({
        tick,
        kind: 'boss',
        boss: 'yokai',
        state: yokai ? (berserk ? 'berserk' : 'guarded') : 'defeated',
      });
    } else if (yokai && berserk !== state.berserk) {
      this.events.push({ tick, kind: 'boss', boss: 'yokai', state: berserk ? 'berserk' : 'guarded' });
    }
    state.yokai = yokai;
    state.berserk = berserk;

    const crane = !!game.receiver;
    const cranePhase = game.receiver?.phase;
    if (crane !== state.crane || (crane && cranePhase !== state.cranePhase)) {
      this.events.push({
        tick,
        kind: 'boss',
        boss: 'crane',
        state: crane ? (cranePhase ?? 'active') : 'defeated',
      });
      state.crane = crane;
      state.cranePhase = cranePhase;
    }
  }

  finalSnapshots(game: Game, tick: number): ReplaySnapshot[] {
    const snaps = this.snapshots.filter((snap) => snap.tick < tick);
    snaps.push(snapshotAt(game, tick));
    return snaps;
  }

  eventsCopy(): ReplayEvent[] {
    return this.events.map((event) => ({
      ...event,
      ...(Array.isArray(event.choices) ? { choices: [...(event.choices as unknown[])] } : {}),
    }));
  }
}

function defaultReplayName(setup: ReplaySetup, createdAt: string) {
  const stamp = createdAt.slice(0, 16).replace('T', ' ');
  const mode =
    setup.start === 'yokai'
      ? 'Yokai duel'
      : setup.start === 'crane'
        ? 'Crane finale'
        : setup.short
          ? 'Short shift'
          : 'Normal shift';
  return `${mode} · Route ${setup.route} · ${stamp}`;
}

export function makeReplayId(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return uuid;
  return `replay-${Date.now().toString(36)}-${Math.floor(Math.random() * 0x100000000).toString(36)}`;
}

export interface ReplayRecorderOptions {
  id?: string;
  name?: string;
  createdAt?: string;
}

/** Captures a live run without touching simulation state. */
export class ReplayRecorder {
  readonly id: string;
  readonly name: string;
  readonly createdAt: string;
  readonly setup: ReplaySetup;
  private readonly inputs: ReplayInput[] = [];
  private readonly actions: ReplayAction[] = [];
  private readonly tracker: ReplayTracker;

  constructor(game: Game, pair: NozzlePair, options: ReplayRecorderOptions = {}) {
    this.id = options.id ?? makeReplayId();
    this.createdAt = options.createdAt ?? new Date().toISOString();
    this.name = options.name ?? defaultReplayName(setupFromGame(game, pair), this.createdAt);
    this.setup = setupFromGame(game, pair);
    this.tracker = new ReplayTracker(game);
  }

  get tick() {
    return this.inputs.length;
  }

  get actionCount() {
    return this.actions.length;
  }

  /** Record one fixed 60 Hz input immediately before `game.step(STEP, input)`. */
  beforeStep(input: Input) {
    this.inputs.push(encodeInput(input));
  }

  /** Record the state after `game.step` completed at the current tick. */
  afterStep(game: Game) {
    this.tracker.afterStep(game, this.inputs.length);
  }

  /** Record a successfully applied discrete UI action at the current boundary. */
  recordAction(game: Game, body: ReplayActionBody) {
    const entry = { at: this.inputs.length, ...structuredClone(body) } as ReplayAction;
    this.actions.push(entry);
    this.tracker.afterAction(game, this.inputs.length, entry);
  }

  /** Serialize the recording up to the current live state (partial runs are valid). */
  toFile(game: Game): ReplayFile {
    const tick = this.inputs.length;
    return {
      format: REPLAY_FORMAT,
      version: REPLAY_VERSION,
      engine: REPLAY_ENGINE,
      meta: {
        id: this.id,
        name: this.name,
        createdAt: this.createdAt,
        source: 'streetbusters',
      },
      setup: cloneSetup(this.setup),
      inputs: this.inputs.slice(),
      actions: this.actions.slice(),
      snapshots: this.tracker.finalSnapshots(game, tick),
      events: this.tracker.eventsCopy(),
      summary: summaryAt(game, tick, this.actions.length),
    };
  }
}

function createGameFromSetup(setup: ReplaySetup): Game {
  if (setup.rulesFingerprint !== REPLAY_RULES_FINGERPRINT) {
    throw new ReplayError('Replay uses different simulation rules.');
  }
  const game = new Game(setup.short, setup.seed, setup.oneCall, setup.route, setup.start, {
    variationSeed: setup.variationSeed,
  });
  game.equip(clonePair(setup.pair));
  return game;
}

function performAction(game: Game, action: ReplayAction) {
  switch (action.kind) {
    case 'select':
      game.select(action.build);
      return;
    case 'place':
      if (game.build !== action.build) throw new ReplayError('Replay placement tool mismatch.');
      if (!game.place({ x: action.x, z: action.z }, false))
        throw new ReplayError('Replay placement was rejected.');
      return;
    case 'skip':
      game.skip();
      return;
    case 'upgrade':
      if (!game.buyUpgrade(action.upgrade)) throw new ReplayError('Replay upgrade was rejected.');
      return;
    case 'openDraft':
      if (!game.openFieldDraft()) throw new ReplayError('Replay draft open was rejected.');
      return;
    case 'rerollDraft':
      if (!game.survivors.reroll()) throw new ReplayError('Replay reroll was rejected.');
      return;
    case 'laterDraft':
      if (!game.closeFieldDraft()) throw new ReplayError('Replay draft close was rejected.');
      return;
    case 'chooseCard':
      if (!game.chooseFieldCard(action.card)) throw new ReplayError('Replay card was rejected.');
      return;
    case 'buyTank':
      if (!game.buyEmergencyTank(action.all))
        throw new ReplayError('Replay tank purchase was rejected.');
      return;
    case 'useTank':
      if (!game.useEmergencyTank()) throw new ReplayError('Replay tank use was rejected.');
      return;
    case 'repairMech':
      if (!game.repairMech()) throw new ReplayError('Replay mech repair was rejected.');
      return;
    case 'repairProperties':
      if (!game.repairProperties(action.index))
        throw new ReplayError('Replay property repair was rejected.');
      return;
    case 'interact':
      game.interact();
      return;
    case 'impeller':
      if (!game.fitImpeller(action.fitting)) throw new ReplayError('Replay impeller fit was rejected.');
      return;
    case 'equip':
      game.equip(clonePair(action.pair));
      return;
    case 'clearInput':
      game.stopHose();
      game.player.thrusting = false;
      game.player.moving = false;
      return;
  }
}

/** Deterministic playback of a replay file, with seek/step support. */
export class ReplaySession {
  game: Game;
  tick = 0;
  private actionCursor = 0;
  readonly totalTicks: number;
  readonly setup: ReplaySetup;

  constructor(readonly file: ReplayFile) {
    this.setup = cloneSetup(file.setup);
    this.totalTicks = file.inputs.length;
    this.game = createGameFromSetup(this.setup);
    this.applyActionsAt(0);
  }

  get ended() {
    return this.tick >= this.totalTicks;
  }

  get pair() {
    return clonePair(this.setup.pair);
  }

  reset() {
    this.game = createGameFromSetup(this.setup);
    this.tick = 0;
    this.actionCursor = 0;
    this.applyActionsAt(0);
  }

  /** Move to the settled state at the boundary after `target` fixed steps. */
  seek(target: number) {
    if (!Number.isSafeInteger(target) || target < 0 || target > this.totalTicks) {
      throw new RangeError(`Replay tick ${target} is outside 0…${this.totalTicks}.`);
    }
    if (target < this.tick) this.reset();
    while (this.tick < target) {
      const input = decodeInput(this.file.inputs[this.tick]);
      this.game.step(STEP, input);
      this.tick++;
      this.applyActionsAt(this.tick);
    }
  }

  stepOne() {
    if (this.tick < this.totalTicks) this.seek(this.tick + 1);
  }

  currentSnapshot() {
    return snapshotAt(this.game, this.tick);
  }

  currentSummary() {
    return summaryAt(this.game, this.tick, this.file.actions.length);
  }

  private applyActionsAt(tick: number) {
    const actions = this.file.actions;
    while (this.actionCursor < actions.length && actions[this.actionCursor].at === tick) {
      const action = actions[this.actionCursor++];
      performAction(this.game, action);
    }
    if (this.actionCursor < actions.length && actions[this.actionCursor].at < tick) {
      throw new ReplayError('Replay actions are out of order.');
    }
  }
}

export interface ReplayAnalysis {
  game: Game;
  tick: number;
  snapshots: ReplaySnapshot[];
  events: ReplayEvent[];
  summary: ReplaySummary;
}

/** Recompute the complete deterministic timeline and analysis from setup + inputs + actions. */
export function analyzeReplay(file: ReplayFile): ReplayAnalysis {
  validateSetup(file.setup);
  const game = createGameFromSetup(file.setup);
  const tracker = new ReplayTracker(game);
  const actions = file.actions;
  let actionCursor = 0;
  let tick = 0;
  const applyAt = () => {
    while (actionCursor < actions.length && actions[actionCursor].at === tick) {
      const action = actions[actionCursor++];
      performAction(game, action);
      tracker.afterAction(game, tick, action);
    }
  };
  applyAt();
  for (let i = 0; i < file.inputs.length; i++) {
    game.step(STEP, decodeInput(file.inputs[i]));
    tick++;
    tracker.afterStep(game, tick);
    applyAt();
  }
  return {
    game,
    tick,
    snapshots: tracker.finalSnapshots(game, tick),
    events: tracker.eventsCopy(),
    summary: summaryAt(game, tick, file.actions.length),
  };
}

// ---------------------------------------------------------------------------
// Validation and serialization

type Check = (value: unknown, path: string) => void;
type Shape = Record<string, Check>;

function invalid(path: string, reason: string): never {
  throw new ReplayError(`${path}: ${reason}`);
}

const bool: Check = (v, p) => {
  if (typeof v !== 'boolean') invalid(p, 'expected boolean');
};
const number: Check = (v, p) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) invalid(p, 'expected finite number');
};
const nonnegative: Check = (v, p) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) invalid(p, 'expected non-negative number');
};
function range(min: number, max: number, integer = false): Check {
  return (v, p) => {
    if (
      typeof v !== 'number' ||
      !Number.isFinite(v) ||
      v < min ||
      v > max ||
      (integer && !Number.isSafeInteger(v))
    )
      invalid(p, `expected ${min}…${max}${integer ? ' integer' : ''}`);
  };
}
const coord = range(-10000, 10000);
const tickRange = range(0, MAX_REPLAY_TICKS, true);
function one(...values: unknown[]): Check {
  return (v, p) => {
    if (!values.includes(v)) invalid(p, 'unknown value');
  };
}
function optional(check: Check): Check {
  return (v, p) => {
    if (v !== undefined) check(v, p);
  };
}
function list(check: Check, max: number, min = 0): Check {
  return (v, p) => {
    if (!Array.isArray(v) || v.length > max || v.length < min)
      invalid(p, `expected ${min}…${max} entries`);
    v.forEach((item, i) => check(item, `${p}[${i}]`));
  };
}
function record(v: unknown, p: string): asserts v is Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) invalid(p, 'expected object');
}
function object(shape: Shape): Check {
  const fields = Object.entries(shape);
  return (v, p) => {
    record(v, p);
    for (const key of Object.keys(v))
      if (!Object.hasOwn(shape, key)) invalid(`${p}.${key}`, 'unknown field');
    for (const [key, check] of fields) check(v[key], `${p}.${key}`);
  };
}
function text(v: unknown, p: string) {
  if (typeof v !== 'string' || !v.length || v.length > 256) invalid(p, 'expected short string');
}

function safe(value: unknown, path: string, depth = 0) {
  if (depth > 32) invalid(path, 'too deeply nested');
  if (typeof value === 'number') number(value, path);
  if (!value || typeof value !== 'object') return;
  for (const key of Object.keys(value)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype')
      invalid(path, 'invalid key');
    safe(Reflect.get(value, key), `${path}.${key}`, depth + 1);
  }
}

const pairShape: Check = (v, p) => {
  record(v, p);
  const allowed = new Set(['slots', 'mutators', 'active']);
  for (const key of Object.keys(v)) if (!allowed.has(key)) invalid(`${p}.${key}`, 'unknown field');
  if (!Array.isArray(v.slots) || v.slots.length !== 2) invalid(`${p}.slots`, 'expected two fittings');
  if (!Array.isArray(v.mutators) || v.mutators.length !== 2)
    invalid(`${p}.mutators`, 'expected two mutators');
  for (const [i, id] of v.slots.entries()) {
    if (typeof id !== 'string' || !(NOZZLE_ORDER as readonly string[]).includes(id))
      invalid(`${p}.slots[${i}]`, 'unknown fitting');
    if (!isCasualNozzle(id as NozzleId))
      invalid(`${p}.slots[${i}]`, 'fitting is not available in shifts');
  }
  if (v.slots[0] === v.slots[1]) invalid(`${p}.slots`, 'slots must differ');
  for (const [i, mod] of v.mutators.entries()) {
    const fitting = v.slots[i];
    if (typeof mod !== 'string' || !Object.hasOwn(MUTATORS, mod))
      invalid(`${p}.mutators[${i}]`, 'unknown mutator');
    if (compatible(fitting, mod) !== mod) invalid(`${p}.mutators[${i}]`, 'incompatible mutator');
  }
  if (v.active !== 0 && v.active !== 1) invalid(`${p}.active`, 'expected 0 or 1');
};

const setupShape = object({
  short: bool,
  seed: range(0, 0xffffffff, true),
  route: range(1, 6, true),
  start: one(...STARTS),
  oneCall: bool,
  variationSeed: range(0, 0xffffffff, true),
  pair: pairShape,
  rulesFingerprint: text,
});

function validateSetup(setup: unknown, path = 'setup') {
  setupShape(setup, path);
  const value = setup as ReplaySetup;
  if (value.rulesFingerprint !== REPLAY_RULES_FINGERPRINT)
    invalid(`${path}.rulesFingerprint`, 'unsupported simulation rules');
}

const inputTuple: Check = (v, p) => {
  if (!Array.isArray(v) || v.length !== 5)
    invalid(p, 'expected compact input tuple [x,z,aimX,aimZ,flags]');
  for (let i = 0; i < 4; i++) {
    if (typeof v[i] !== 'number' || !Number.isFinite(v[i]) || v[i] < -10000 || v[i] > 10000)
      invalid(`${p}[${i}]`, 'expected finite coordinate');
  }
  if (typeof v[4] !== 'number' || !Number.isSafeInteger(v[4]) || v[4] < 0 || v[4] > 63)
    invalid(`${p}[4]`, 'expected input flag mask');
};

const buildCheck: Check = one(...Object.keys(BUILD));
const upgradeCheck: Check = one(...Object.keys(UPGRADES));
const cardCheck: Check = one(...Object.keys(KIT));
const phaseCheck: Check = one(...PHASES);
const scoreShape = object({
  total: number,
  waves: number,
  clean: number,
  defense: number,
  efficiency: number,
  chain: number,
});
const scoreCheck: Check = (v, p) => scoreShape(v, p);
const pairCheck = (v: unknown, p: string) => {
  pairShape(v, p);
};

function actionCheck(v: unknown, p: string) {
  record(v, p);
  const at = range(0, MAX_REPLAY_TICKS, true);
  const kind = v.kind;
  if (typeof kind !== 'string') invalid(`${p}.kind`, 'expected action kind');
  const base = { at, kind: one(kind) };
  switch (kind) {
    case 'select':
      object({ ...base, build: buildCheck })(v, p);
      return;
    case 'place':
      object({ ...base, build: buildCheck, x: coord, z: coord })(v, p);
      return;
    case 'skip':
    case 'openDraft':
    case 'rerollDraft':
    case 'laterDraft':
    case 'useTank':
    case 'repairMech':
    case 'clearInput':
      object(base)(v, p);
      return;
    case 'upgrade':
      object({ ...base, upgrade: upgradeCheck })(v, p);
      return;
    case 'chooseCard':
      object({ ...base, card: cardCheck })(v, p);
      return;
    case 'buyTank':
      object({ ...base, all: bool })(v, p);
      return;
    case 'repairProperties':
      object({ ...base, index: optional(range(0, 2, true)) })(v, p);
      return;
    case 'interact':
      object({ ...base, interaction: one(...INTERACTIONS) })(v, p);
      return;
    case 'impeller':
      object({ ...base, fitting: one(...IMPELLERS) })(v, p);
      return;
    case 'equip':
      object({ ...base, pair: pairCheck })(v, p);
      return;
    default:
      invalid(`${p}.kind`, 'unknown action');
  }
}

const snapshotShape = object({
  tick: tickRange,
  time: nonnegative,
  phase: phaseCheck,
  wave: range(0, 100, true),
  timer: number,
  player: object({
    x: coord,
    z: coord,
    hp: nonnegative,
    water: nonnegative,
    tank: nonnegative,
    capacitor: nonnegative,
    nozzle: one(...NOZZLE_ORDER),
    mutator: one(...Object.keys(MUTATORS)),
  }),
  enemies: object({ count: range(0, 100000, true), hp: nonnegative }),
  points: number,
  completed: range(0, 10000, true),
  score: scoreCheck,
  properties: object({ alive: range(0, 1000, true), hp: nonnegative }),
  tanks: range(0, 100000, true),
});

const summaryShape = object({
  tick: tickRange,
  elapsed: nonnegative,
  phase: phaseCheck,
  complete: bool,
  outcome: one(...OUTCOMES),
  evicted: bool,
  score: scoreCheck,
  wave: range(0, 100, true),
  wavesCompleted: range(0, 10000, true),
  points: number,
  kills: range(0, 10000000, true),
  hp: nonnegative,
  water: nonnegative,
  enemies: object({ count: range(0, 100000, true), hp: nonnegative }),
  properties: object({ alive: range(0, 1000, true), hp: nonnegative }),
  actions: range(0, MAX_REPLAY_ACTIONS, true),
  digest: text,
});

const eventCheck: Check = (v, p) => {
  record(v, p);
  if (
    typeof v.tick !== 'number' ||
    !Number.isSafeInteger(v.tick) ||
    v.tick < 0 ||
    v.tick > MAX_REPLAY_TICKS
  )
    invalid(`${p}.tick`, 'expected tick');
  if (typeof v.kind !== 'string' || !(EVENT_KINDS as readonly string[]).includes(v.kind))
    invalid(`${p}.kind`, 'unknown event');
  safe(v, p);
};

const metaShape = object({
  id: optional(text),
  name: text,
  createdAt: text,
  source: one('streetbusters'),
});

const archiveShape = object({
  format: one(REPLAY_FORMAT),
  version: one(REPLAY_VERSION),
  engine: one(REPLAY_ENGINE),
  meta: metaShape,
  setup: setupShape,
  inputs: list(inputTuple, MAX_REPLAY_TICKS),
  actions: list(actionCheck, MAX_REPLAY_ACTIONS),
  snapshots: list(snapshotShape, MAX_REPLAY_TICKS + 1, 1),
  events: list(eventCheck, MAX_REPLAY_EVENTS),
  summary: summaryShape,
});

/** Parse and validate a replay JSON document. Rejects unsupported or corrupt files. */
export function parseReplay(text: string): ReplayFile {
  if (typeof text !== 'string') invalid('replay', 'expected JSON text');
  if (text.length > MAX_REPLAY_BYTES) invalid('replay', 'too large');
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    invalid('replay', 'invalid JSON');
  }
  return validateReplayObject(data);
}

export function validateReplayObject(data: unknown): ReplayFile {
  safe(data, 'replay');
  archiveShape(data, 'replay');
  const file = data as ReplayFile;
  validateSetup(file.setup);
  const total = file.inputs.length;
  if (file.summary.tick !== total) invalid('replay.summary.tick', 'does not match inputs');
  if (file.summary.actions !== file.actions.length)
    invalid('replay.summary.actions', 'does not match actions');
  if (file.summary.complete !== (file.summary.outcome !== 'incomplete'))
    invalid('replay.summary.complete', 'does not match outcome');
  if (file.snapshots[0].tick !== 0) invalid('replay.snapshots[0].tick', 'must start at 0');
  for (let i = 1; i < file.snapshots.length; i++) {
    if (file.snapshots[i].tick <= file.snapshots[i - 1].tick)
      invalid(`replay.snapshots[${i}].tick`, 'must increase');
  }
  if (file.snapshots[file.snapshots.length - 1].tick !== total)
    invalid('replay.snapshots', 'must end at the final tick');
  let lastAt = 0;
  for (let i = 0; i < file.actions.length; i++) {
    const action = file.actions[i];
    if (action.at < lastAt || action.at > total)
      invalid(`replay.actions[${i}].at`, 'must be ordered within inputs');
    lastAt = action.at;
  }
  let lastEventTick = 0;
  for (let i = 0; i < file.events.length; i++) {
    const event = file.events[i];
    if (event.tick < lastEventTick || event.tick > total)
      invalid(`replay.events[${i}].tick`, 'must be ordered within inputs');
    lastEventTick = event.tick;
  }
  return file;
}

/** Serialize a replay document, rejecting non-finite numbers and oversized archives. */
export function serializeReplay(file: ReplayFile): string {
  const json = JSON.stringify(file, (key, value) => {
    if (typeof value === 'number' && !Number.isFinite(value)) invalid(key || 'replay', 'non-finite');
    return value;
  });
  if (json.length > MAX_REPLAY_BYTES) invalid('replay', 'too large');
  return json;
}
