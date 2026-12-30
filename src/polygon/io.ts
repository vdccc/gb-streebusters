import { BUILD, MAX_ENEMIES, UPGRADES } from '../content';
import { STREET_PROP_LIMIT } from '../destruction';
import { BEARINGS } from '../landing';
import { KIT, SALVAGE_CAP } from '../survivors';
import { WIDTH, DEPTH } from '../world';
import { BUILD_ID, RULES_FINGERPRINT } from './edits';
import { pin, restore, type Recording } from './replay';

const MAX_SIZE = 64 * 1024 * 1024;
const MAX_COMMANDS = 200000;
const MAX_EVENTS = 500000;
type Check = (value: unknown, path: string) => void;
type Shape = Record<string, Check>;

function invalid(path: string, reason: string): never {
  throw new RangeError(`${path}: ${reason}`);
}
const text: Check = (v, p) => {
  if (typeof v !== 'string' || !v.length || v.length > 256) invalid(p, 'expected short string');
};
const bool: Check = (v, p) => {
  if (typeof v !== 'boolean') invalid(p, 'expected boolean');
};
const number: Check = (v, p) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) invalid(p, 'expected finite number');
};
function range(min: number, max: number, integer = false): Check {
  return (v, p) => {
    if (typeof v !== 'number' || !(v >= min && v <= max) || (integer && !Number.isSafeInteger(v)))
      invalid(p, `expected ${min}…${max}`);
  };
}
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
    v.forEach((value, i) => check(value, `${p}[${i}]`));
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
function dictionary(check: Check): Check {
  return (v, p) => {
    record(v, p);
    for (const [key, value] of Object.entries(v)) check(value, `${p}.${key}`);
  };
}

const coord = range(-1000, 1000);
const xy = { x: coord, z: coord };
const point = object(xy);
const flag = optional(bool);
const tick = range(0, 5184000, true);
const hp = range(0, 100000);
const build = one(...Object.keys(BUILD));
const pair = object({ slots: list(text, 2, 2), mutators: list(text, 2, 2), active: one(0, 1) });
const axis = range(-1, 1);
const input = object({
  x: axis,
  z: axis,
  aim: point,
  spray: bool,
  refill: flag,
  glide: flag,
  dash: flag,
  burst: bool,
  pulse: bool,
});
const edits = list(
  object({
    kind: one('number', 'choice', 'recipe', 'toggle'),
    key: text,
    value: (v, p) => {
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return;
      list(
        list((item, path) => (typeof item === 'string' ? text(item, path) : number(item, path)), 2, 2),
        128,
        1,
      )(v, p);
    },
  }),
  4096,
);
const actions: Record<string, Shape> = {
  step: { input },
  swap: { slot: one(0, 1) },
  equipment: { pair },
  upgrade: { upgrade: one(...Object.keys(UPGRADES)) },
  openDraft: {},
  reroll: {},
  later: {},
  choose: { card: one(...Object.keys(KIT)) },
  purchase: { item: one(...Object.keys(BUILD), 'bottle') },
  place: { build, at: point },
  repair: {
    target: (v, p) => {
      if (v !== 'mech') range(0, 2, true)(v, p);
    },
  },
  interact: { interaction: one('refill', 'repair', 'helper', 'pickup') },
  bottle: {},
  spawn: { id: text },
  policy: { command: text, target: optional(text), at: optional(point) },
  edit: { edits },
  skip: {},
  pause: {},
  resume: {},
};
function commands(taped: boolean): Check {
  const clock: Shape = taped
    ? {
        seq: tick,
        phase: one('prep', 'combat', 'upgrade', 'eviction', 'defeat', 'summary'),
        combatTick: tick,
      }
    : {};
  const checks = new Map(
    Object.entries(actions).map(([kind, fields]) => [kind, object({ kind: text, ...clock, ...fields })]),
  );
  if (!taped) checks.delete('step');
  return (v, p) => {
    record(v, p);
    const check = typeof v.kind === 'string' && checks.get(v.kind);
    if (!check) invalid(`${p}.kind`, 'unknown action');
    check(v, p);
  };
}
const tape = list(commands(true), MAX_COMMANDS);
const building = { ...xy, w: range(0, 72), d: range(0, 72), style: number };
const tile = object({
  ...xy,
  ground: one('road', 'paving', 'garden', 'rail', 'construction'),
  dirt: number,
  wet: number,
  claimed: bool,
  solid: bool,
  landingFile: optional(one(true)),
  shotTransparent: optional(one(true)),
  reserved: optional(one(true)),
});
const berth = object({
  bearing: one(...BEARINGS),
  transport: one('ship', 'carrier', 'catapult'),
  apron: point,
  lip: point,
  outward: point,
  yaw: number,
  files: list(list(point, 72), 3, 3),
});
const terrain = object({
  demolished: flag,
  surrounding: one('island', 'canyon'),
  district: one('croatia', 'europe', 'canada', 'lockworks', 'exchange', 'spillway'),
  tiles: list(tile, WIDTH * DEPTH, WIDTH * DEPTH),
  buildings: list(object(building), WIDTH * DEPTH),
  objectives: list(object({ ...building, name: text, hp, capacity: hp, construction: flag }), 3),
  taps: list(object({ ...xy, active: bool }), 16),
  gates: list(point, 12),
  hazards: optional(
    list(
      object({
        kind: one('current', 'freight', 'header'),
        bounds: list(coord, 4, 4),
        direction: optional(one(-1, 1)),
      }),
      2,
    ),
  ),
  berths: list(berth, 8),
  helper: point,
  start: point,
});
const partHp = optional(dictionary(hp));
const spawn = object({
  id: text,
  kind: text,
  variant: text,
  position: point,
  facing: number,
  tick,
  commitTick: optional(tick),
  count: number,
  spacing: tick,
  controller: text,
  hp: optional(hp),
  capacity: optional(hp),
  waypoints: optional(list(point, 1024)),
  commands: optional(list(object({ tick, x: axis, z: axis }), MAX_COMMANDS)),
  status: optional(object({ wet: optional(hp), stun: optional(hp), corrosion: optional(hp) })),
  target: optional(text),
  partHp,
  commitment: optional(object({ kind: text, remaining: tick, aim: point })),
});
const spec = object({
  version: one(1),
  build: one(BUILD_ID),
  rulesFingerprint: one(RULES_FINGERPRINT),
  edits,
  fixture: one('F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'campaign'),
  variant: text,
  start: text,
  route: number,
  wave: number,
  short: bool,
  seed: number,
  variationSeed: number,
  terrain,
  spawns: list(spawn, MAX_ENEMIES),
  phase: text,
  encounter: optional(text),
  setup: list(commands(false), 4096),
  props: list(
    object({
      ...xy,
      kind: one('sawhorse', 'crate', 'drum'),
      cell: number,
      hp,
      capacity: hp,
      stage: number,
      angle: number,
    }),
    STREET_PROP_LIMIT,
  ),
  player: object({
    position: point,
    aim: point,
    velocity: point,
    hp,
    water: number,
    tank: number,
    pulseCooldown: number,
    burstCooldown: number,
    dashCooldown: number,
  }),
  kit: list(text, 256),
  pair,
  upgrades: dictionary(number),
  deployables: list(
    object({ ...xy, kind: build, hp, capacity: hp, primed: flag, chargeCooldown: optional(hp) }),
    WIDTH * DEPTH,
  ),
  salvage: list(
    object({
      ...xy,
      kind: one('xp', 'magnet', 'cache', 'impeller'),
      id: number,
      value: number,
      pulling: bool,
      held: flag,
      origin: optional(point),
    }),
    SALVAGE_CAP,
  ),
  points: number,
  reserves: number,
  pressure: number,
  horizon: tick,
  terminal: text,
  director: text,
  control: text,
  sandbox: bool,
  transform: optional(object({ origin: point, bearing: one('N', 'W', 'S', 'E') })),
  hazard: optional(object({ enabled: bool, warningTick: tick })),
  partHp,
});
const archive = object({
  version: one(1),
  build: one(BUILD_ID),
  spec,
  startDigest: text,
  tape,
  preRoll: tape,
  interventions: list(tick, MAX_COMMANDS),
  events: list(record, MAX_EVENTS),
  result: record,
  sandbox: bool,
  streams: (v, p) => {
    if (v !== null) record(v, p);
  },
});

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

export function exportJSON(recording: Recording) {
  const json = JSON.stringify(recording, (key, v) => {
    if (typeof v === 'number' && !Number.isFinite(v)) invalid(key, 'non-finite');
    return v;
  });
  if (json.length > MAX_SIZE) invalid('archive', 'too large');
  return json;
}

function compare(actual: unknown, replayed: unknown, path: string) {
  if (actual === replayed) return;
  if (
    !actual ||
    !replayed ||
    typeof actual !== 'object' ||
    typeof replayed !== 'object' ||
    Array.isArray(actual) !== Array.isArray(replayed)
  )
    invalid(path, 'replay mismatch');
  if (Array.isArray(actual) && Array.isArray(replayed)) {
    if (actual.length !== replayed.length) invalid(`${path}.length`, 'replay mismatch');
    for (let i = 0; i < actual.length; i++) compare(actual[i], replayed[i], `${path}[${i}]`);
    return;
  }
  for (const key of new Set([...Object.keys(actual), ...Object.keys(replayed)]))
    compare(Reflect.get(actual, key), Reflect.get(replayed, key), `${path}.${key}`);
}

/** Validate input first, then regenerate every derived value rather than trusting imported reports. */
export function importJSON(text: string): Recording {
  if (text.length > MAX_SIZE) invalid('archive', 'too large');
  const data: unknown = JSON.parse(text);
  safe(data, 'archive');
  archive(data, 'archive');
  const source = data as Recording;
  const verified = pin(restore(source));
  for (const key of ['events', 'streams', 'interventions', 'result', 'sandbox', 'tape'] as const) {
    compare(source[key], verified[key], key);
  }
  return verified;
}

function cell(value: string | number | null) {
  if (value === null) return '';
  if (typeof value === 'number') return String(value);
  const prefix = /^[\s=+@-]/.test(value) ? "'" : '';
  return `"${prefix}${value.replaceAll('"', '""')}"`;
}

export function exportCSV(a: Recording, b?: Recording) {
  const rows = [
    'arm,sample,reason,elapsed_ticks,group,id,effective_HP,kills,first_hit_tick,first_kill_tick,spent_L,property_HP,mech_HP',
  ];
  function append(recording: Recording, arm: string) {
    const { result, tape, sandbox } = recording;
    const sample = sandbox
      ? 'sandbox'
      : tape.some((x) => x.kind === 'edit')
        ? 'edited'
        : result.reason
          ? 'complete'
          : 'partial';
    const prefix = [arm, sample, result.reason, result.elapsedTicks];
    const groups = {
      trial: { all: result },
      source: result.sources,
      target: result.targets,
      part: result.pools,
    };
    for (const [group, items] of Object.entries(groups)) {
      for (const [id, d] of Object.entries(items)) {
        const totals = group === 'trial' ? [result.propertyHp, result.mechHp] : [null, null];
        rows.push(
          [...prefix, group, id, d.effective, d.kills, d.firstHit, d.firstKill, d.waterSpent, ...totals]
            .map(cell)
            .join(','),
        );
      }
    }
  }
  append(a, 'A');
  if (b) append(b, 'B');
  return rows.join('\r\n') + '\r\n';
}
