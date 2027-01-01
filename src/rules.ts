import { entries } from './expansion/registry';
import { settings } from './expansion/behavior';
import { GEAR_IDS } from './expansion/ids';
import { DISPATCH_RULES } from './expansion/dispatch';
import { LOCKWORKS_RULES } from './expansion/lockworks';
import { EXCHANGE_RULES } from './expansion/exchange';
import { SPILLWAY_RULES } from './expansion/spillway';
import { RECEIVER_RULES } from './expansion/receiver';
import { ABRASION_LEVELS } from './abrasion';
import { BUILD, TANK_CAPACITY, UNITS } from './content';
import { RUST_GATES } from './corrosion';
import { BURST_COOLDOWN, BURST_LITERS, PULSE_LITERS, PULSE_RADIUS, PULSE_SECONDS } from './fight';
import { t } from './i18n';
import {
  DASH_COOLDOWN,
  DASH_COST,
  DASH_SECONDS,
  DASH_SPEED,
  GLIDE_DRAIN,
  GLIDE_MAX_SPEED,
} from './movement';
import { MUTATORS, BASE_NOZZLES } from './nozzles';
import { HOSE_SPEED, projectileMass } from './flight';
import { WET_SECONDS } from './soak';
import {
  combinations,
  ECHO_GATES,
  evolutions,
  GLIDE_LEVELS,
  MAX_RANK,
  recipes,
  type Evolution,
} from './survivors';

export type RuleTiming = 'live' | 'nextCast' | 'nextSpawn' | 'reset';

function bounded(
  name: string,
  unit: string,
  shipped: number,
  min: number,
  max: number,
  step: number,
  timing: RuleTiming,
) {
  return { kind: 'number' as const, name, unit, shipped, min, max, step, timing };
}
function multiplier(name: string, shipped: number, timing: RuleTiming = 'live') {
  return bounded(name, '×', shipped, 0, 25, 0.01, timing);
}
function enabled() {
  return {
    kind: 'toggle' as const,
    name: t('Enabled', 'Включено'),
    unit: '',
    shipped: true as boolean,
    timing: 'live' as const,
  };
}
function ability(cost: number, cooldown: number) {
  return {
    enabled: enabled(),
    cost: bounded(t('Cost', 'Расход'), 'L', cost, 0, 300, 0.1, 'nextCast'),
    cooldown: bounded(t('Cooldown', 'Перезарядка'), 's', cooldown, 0.05, 60, 0.01, 'nextCast'),
  };
}
function table<K extends string, T>(ids: readonly K[], make: (id: K) => T) {
  return Object.fromEntries(ids.map((id) => [id, make(id)])) as Record<K, T>;
}
function keys<T extends object>(record: T) {
  return Object.keys(record) as (keyof T & string)[];
}
const caps = {
  ...table(GEAR_IDS, (id) => (['G11', 'G12', 'G13', 'G14'].includes(id) ? 3 : 1)),
  ...table(combinations, () => MAX_RANK),
  rust: RUST_GATES.length,
  abrasion: ABRASION_LEVELS.length,
  echo: ECHO_GATES.length,
  bumper: GLIDE_LEVELS.length,
  kickturn: 1,
  returnJet: 1,
  lastDrop: 1,
  breakaway: 1,
  capacitor: 1,
};
export type Prerequisite = readonly [keyof typeof caps | Evolution, number];
export type Recipe = readonly Prerequisite[];

function recipe(id: Evolution) {
  return {
    kind: 'recipe' as const,
    name: t('Required parts', 'Нужные детали'),
    unit: '',
    timing: 'reset' as const,
    shipped: recipes[id].map(([part, rank]) => [part, rank] as const) as Recipe,
  };
}

const hp = (value: number) => bounded(t('Health', 'Прочность'), 'HP', value, 1, 100000, 1, 'nextSpawn');
const speed = (value: number, timing: RuleTiming) =>
  bounded(t('Speed', 'Скорость'), 'tiles/s', value, 0.01, 60, 0.01, timing);
const schema = {
  dispatch: DISPATCH_RULES,
  mechanic: settings(entries),
  hazard: { lockworks: LOCKWORKS_RULES, exchange: EXCHANGE_RULES, spillway: SPILLWAY_RULES },
  boss: { receiver: RECEIVER_RULES },
  economy: {
    tap: { flow: bounded(t('Base tap flow', 'Подача крана'), 'L/s', 48, 0, 500, 0.1, 'live') },
    shift: { grant: bounded(t('Defense grant', 'Выплата за защиту'), 'CP', 6, 0, 100, 1, 'live') },
    lot: { hp: bounded(t('Property integrity', 'Прочность здания'), 'HP', 150, 1, 10000, 1, 'reset') },
  },
  defense: {
    sprinkler: {
      radius: bounded(t('Spray radius', 'Радиус полива'), 'tiles', 2.45, 0.1, 10, 0.01, 'live'),
      damage: bounded(t('Sprinkler damage', 'Урон дождевателя'), 'HP/s', 6.5, 0, 100, 0.1, 'live'),
    },
  },
  combat: {
    market: { armor: bounded(t('Closed armor', 'Закрытая броня'), '×', 0.55, 0, 1, 0.01, 'live') },
    status: {
      wet: bounded(t('Wet duration', 'Время намокания'), 's', WET_SECONDS, 0, 30, 0.05, 'live'),
    },
  },
  nozzle: table(keys(BASE_NOZZLES), (id) => {
    const n = BASE_NOZZLES[id];
    return {
      damage: multiplier(t('Damage', 'Урон'), n.damage),
      consumption: multiplier(t('Flow', 'Расход'), n.consumption),
      pressure: multiplier(t('Pressure', 'Напор'), n.pressure),
      speed: bounded(t('Jet speed', 'Скорость струи'), 'tiles/s', HOSE_SPEED, 12, 90, 1, 'nextCast'),
      mass: bounded(
        t('Packet mass', 'Масса порции'),
        'clerk',
        projectileMass((11 * n.pressure) / 60, HOSE_SPEED),
        1 / 24000,
        0.15,
        1 / 24000,
        'nextCast',
      ),
      reach: multiplier(t('Reach', 'Дальность'), n.reach, 'nextCast'),
      width: bounded(t('Width', 'Ширина'), 'tiles', n.width, 0.01, 3, 0.001, 'nextCast'),
      flare: bounded(t('Spread', 'Расширение'), 'tiles/tile', n.flare, 0, 1, 0.001, 'nextCast'),
    };
  }),
  mod: table(keys(MUTATORS), (id) => ({
    consumption: multiplier(t('Flow', 'Расход'), MUTATORS[id].consumption),
    reach: multiplier(t('Reach', 'Дальность'), MUTATORS[id].reach, 'nextCast'),
    push: multiplier(t('Shove', 'Толчок'), MUTATORS[id].push, 'nextCast'),
  })),
  player: {
    mech: {
      tank: bounded(t('Tank capacity', 'Объём бака'), 'L', TANK_CAPACITY, 1, 10000, 1, 'reset'),
      speed: speed(5.4, 'live'),
      hp: bounded(t('Maximum health', 'Запас прочности'), 'HP', 100, 1, 100000, 1, 'reset'),
    },
  },
  ability: {
    pulse: {
      ...ability(PULSE_LITERS, PULSE_SECONDS),
      radius: bounded(t('Radius', 'Радиус'), 'tiles', PULSE_RADIUS, 0.1, 20, 0.1, 'nextCast'),
    },
    counterjet: ability(BURST_LITERS, BURST_COOLDOWN),
    dash: {
      ...ability(DASH_COST, DASH_COOLDOWN),
      speed: speed(DASH_SPEED, 'nextCast'),
      duration: bounded(t('Duration', 'Длительность'), 's', DASH_SECONDS, 0.01, 5, 0.01, 'nextCast'),
    },
    glide: {
      enabled: enabled(),
      speed: speed(GLIDE_MAX_SPEED, 'live'),
      drain: bounded(t('Flow', 'Расход'), 'L/s', GLIDE_DRAIN, 0, 300, 0.1, 'live'),
    },
  },
  enemy: table(keys(UNITS), (id) => {
    const u = UNITS[id];
    return {
      hp: hp(u.hp),
      speed: speed(u.speed, 'nextSpawn'),
      radius: bounded(t('Hull radius', 'Радиус корпуса'), 'tiles', u.radius, 0.1, 2, 0.01, 'reset'),
      mass: bounded(t('Mass', 'Масса'), '×', u.mass, 0.01, 50, 0.01, 'nextSpawn'),
      hit: bounded(t('Strike', 'Удар'), 'HP', u.hit, 0, 10000, 0.1, 'nextCast'),
      reward: bounded(t('Reward', 'Награда'), 'CP', u.reward, 0, 1000, 1, 'nextSpawn'),
      cost: bounded(
        t('Deployment cost', 'Цена высадки'),
        'points',
        u.cost,
        u.cost ? 1 : 0,
        100,
        1,
        'reset',
      ),
    };
  }),
  build: table(keys(BUILD), (id) => ({
    hp: hp(BUILD[id].hp),
    cost: bounded(t('Price', 'Цена'), 'CP', BUILD[id].cost, 0, 1000, 1, 'live'),
  })),
  gear: table(keys(caps), (id) => ({
    maxRank: bounded(t('Rank cap', 'Предел ранга'), 'rank', caps[id], 1, caps[id], 1, 'reset'),
  })),
  evolution: table(evolutions, (id) => ({ recipe: recipe(id) })),
  trial: {
    director: {
      mode: {
        kind: 'choice' as const,
        name: t('Arrival schedule', 'График высадки'),
        unit: '',
        shipped: 'fixed' as const,
        choices: ['fixed', 'live'] as const,
        timing: 'reset' as const,
      },
    },
  },
};

type Schema = typeof schema;
type Value<D> = D extends { choices: readonly (infer C)[] }
  ? C
  : D extends { shipped: infer V }
    ? V
    : never;
export type Rules = {
  readonly [F in keyof Schema]: {
    readonly [I in keyof Schema[F]]: { readonly [P in keyof Schema[F][I]]: Value<Schema[F][I][P]> };
  };
};
type Entry<D, K> = D extends { kind: infer Kind }
  ? { readonly kind: Kind; readonly key: K; readonly value: Value<D> }
  : never;
export type RuleEdit = {
  [F in keyof Schema]: {
    [I in keyof Schema[F] & string]: {
      [P in keyof Schema[F][I] & string]: Entry<Schema[F][I][P], `${F}.${I}.${P}`>;
    }[keyof Schema[F][I] & string];
  }[keyof Schema[F] & string];
}[keyof Schema];

type Members<T> = T extends object ? T[keyof T] : never;
type Descriptor = Members<Members<Members<Schema>>>;
export type RuleDescriptor = Readonly<Descriptor & { key: RuleEdit['key'] }>;
type Row = Record<string, RuleEdit['value']>;
type Tree = Record<string, Record<string, Row>>;

function freezeRow(row: Row) {
  for (const value of Object.values(row)) {
    if (!Array.isArray(value)) continue;
    for (const pair of value) Object.freeze(pair);
    Object.freeze(value);
  }
  Object.freeze(row);
}
function stock(source: Record<string, Record<string, Record<string, Descriptor>>>) {
  const defaults: Tree = {};
  const descriptors: RuleDescriptor[] = [];
  for (const [family, items] of Object.entries(source)) {
    const group = (defaults[family] = {} as Record<string, Row>);
    for (const [id, fields] of Object.entries(items)) {
      const row = (group[id] = {} as Row);
      for (const [field, descriptor] of Object.entries(fields)) {
        const key = `${family}.${id}.${field}` as RuleEdit['key'];
        row[field] = descriptor.shipped;
        if (descriptor.kind === 'choice') Object.freeze(descriptor.choices);
        descriptors.push(Object.freeze({ ...descriptor, key }));
      }
      freezeRow(row);
    }
    Object.freeze(group);
  }
  return { defaults: Object.freeze(defaults) as Rules, descriptors: Object.freeze(descriptors) };
}
export const { defaults: DEFAULT_RULES, descriptors: RULE_DESCRIPTORS } = stock(schema);
const index = new Map(RULE_DESCRIPTORS.map((d) => [d.key, d]));

function invalid(key: string, reason: string): never {
  throw new RangeError(`${key}: ${reason}`);
}
function copyRecipe(key: string, value: Recipe): Recipe {
  if (!Array.isArray(value) || !value.length) invalid(key, 'expected prerequisites');
  const seen = new Set<string>();
  return value.map((pair) => {
    if (!Array.isArray(pair) || pair.length !== 2) invalid(key, 'expected [id, rank]');
    const [id, rank] = pair;
    if (typeof id !== 'string' || (!Object.hasOwn(caps, id) && !Object.hasOwn(recipes, id)))
      invalid(key, 'unknown prerequisite');
    if (seen.has(id)) invalid(key, `duplicate prerequisite ${id}`);
    seen.add(id);
    if (!Number.isInteger(rank) || rank < 1) invalid(key, `invalid rank for ${id}`);
    return [id, rank] as Prerequisite;
  });
}
function checked(edit: RuleEdit) {
  const d = index.get(edit.key);
  if (!d || d.kind !== edit.kind) invalid(edit.key, 'unknown rule or wrong kind');
  const { key, value } = edit;
  switch (d.kind) {
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value) || value < d.min || value > d.max)
        invalid(key, 'out of bounds');
      const steps = (value - d.min) / d.step;
      if (Math.abs(Math.round(steps) - steps) > 1e-8) invalid(key, 'invalid step');
      return value;
    }
    case 'choice':
      if (!d.choices.some((choice) => choice === value)) invalid(key, 'unknown choice');
      return value;
    case 'toggle':
      if (typeof value !== 'boolean') invalid(key, 'expected boolean');
      return value;
    case 'recipe':
      return copyRecipe(key, value as Recipe);
  }
}
function validateRecipes(rules: Rules, edits: readonly RuleEdit[]) {
  const active = new Set<Evolution>();
  const done = new Set<Evolution>();
  function visit(id: Evolution, key: string) {
    if (active.has(id)) invalid(key, `cycle at ${id}`);
    if (done.has(id)) return;
    active.add(id);
    for (const [part] of rules.evolution[id].recipe) {
      if (Object.hasOwn(recipes, part)) visit(part as Evolution, key);
    }
    active.delete(id);
    done.add(id);
  }
  for (const edit of edits) {
    if (edit.kind === 'recipe') {
      const id = edit.key.split('.')[1] as Evolution;
      for (const [part, rank] of rules.evolution[id].recipe) {
        const cap = rules.gear[part as keyof typeof caps]?.maxRank ?? 1;
        if (rank > cap) invalid(edit.key, `rank exceeds cap for ${part}`);
      }
      visit(id, edit.key);
    } else if (edit.kind === 'number' && edit.key.startsWith('gear.')) {
      const part = edit.key.split('.')[1];
      for (const id of evolutions) {
        if (rules.evolution[id].recipe.some(([p, rank]) => p === part && rank > edit.value))
          invalid(edit.key, `required by ${id}`);
      }
    }
  }
}

/** Clone only edited paths. Validate dependencies against the complete proposed batch. */
export function applyEdits(base: Rules, edits: readonly RuleEdit[]): Rules {
  if (!edits.length) return base;
  const original: Tree = base;
  const next: Tree = { ...base };
  const seen = new Set<string>();
  let checkRecipes = false;
  for (const edit of edits) {
    if (seen.has(edit.key)) invalid(edit.key, 'duplicate edit');
    seen.add(edit.key);
    const value = checked(edit);
    const [family, id, field] = edit.key.split('.');
    if (next[family] === original[family]) next[family] = { ...next[family] };
    const group = next[family];
    if (group[id] === original[family][id]) group[id] = { ...group[id] };
    group[id][field] = value;
    checkRecipes ||= family === 'gear' || family === 'evolution';
  }
  const result = next as Rules;
  if (checkRecipes) validateRecipes(result, edits);
  for (const [family, group] of Object.entries(next)) {
    if (group === original[family]) continue;
    for (const [id, row] of Object.entries(group)) if (row !== original[family][id]) freezeRow(row);
    Object.freeze(group);
  }
  return Object.freeze(result);
}
