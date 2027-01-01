import { UNITS } from '../content';
import { t } from '../i18n';
import { bearingFor, type Bearing } from '../landing';
import type { EnemyKind, Point } from '../model';
import { streamSeed, TrialRandom } from '../polygon/random';
import type { AttackId, MachineId, SupportId } from './ids';
import { MACHINE_COST } from './machine-stats';

export const ROSTER = [
  { kind: 'clerk', from: 1, weight: 5 },
  { kind: 'sludge', from: 1, weight: 4 },
  { kind: 'dozer', from: 2, weight: 3 },
  { kind: 'inspector', from: 4, weight: 3 },
  { kind: 'drone', from: 5, weight: 2 },
  { kind: 'developer', from: 6, weight: 2 },
  { kind: 'replicator', from: 7, weight: 1 },
] as const;

function waveRules(normal: number, short: number, minimum: number) {
  const cost = (name: string, shipped: number, max: number) => ({
    kind: 'number' as const,
    name,
    unit: t('points', 'очк.'),
    shipped,
    min: minimum,
    max,
    step: 1,
    timing: 'reset' as const,
  });
  return {
    normal: cost(t('Normal budget', 'Бюджет смены'), normal, 100),
    short: cost(t('Short budget', 'Бюджет короткой смены'), short, 30),
    spacing: {
      kind: 'number' as const,
      name: t('Convoy spacing', 'Интервал между конвоями'),
      unit: '%',
      shipped: 100,
      min: 50,
      max: 125,
      step: 1,
      timing: 'reset' as const,
    },
  };
}

// Minimums leave room for every authored leader and two inbound ordinary packs.
export const DISPATCH_RULES = {
  wave11: waveRules(54, 16, 4),
  wave12: waveRules(58, 17, 13),
  wave13: waveRules(62, 18, 9),
  wave14: waveRules(58, 17, 5),
  wave15: waveRules(62, 18, 16),
  wave16: waveRules(66, 19, 11),
  wave17: waveRules(62, 18, 6),
  wave18: waveRules(66, 19, 17),
  wave19: waveRules(70, 20, 10),
};
type WaveKey = keyof typeof DISPATCH_RULES;
type WaveTuning = { readonly normal: number; readonly short: number; readonly spacing: number };
const attackers: readonly AttackId[][] = [
  ['A04', 'A05', 'A10', 'A12'],
  ['A06', 'A07', 'A09', 'A14'],
  ['A08', 'A11', 'A13', 'A15'],
];
const supports: readonly SupportId[][] = [
  ['S04', 'S05', 'S06', 'S13'],
  ['S07', 'S08', 'S09', 'S10', 'S11', 'S14'],
  ['S12', 'S05'],
];

export interface DispatchOptions {
  wave: number;
  short: boolean;
  seed: number;
  route: number;
  variationSeed: number;
  arc?: boolean;
  circuit?: boolean;
  salvage?: boolean;
  properties?: readonly number[];
  escortPath?: boolean;
  previous?: DispatchPlan;
  tuning?: Partial<Record<WaveKey, WaveTuning>>;
}

export interface DispatchSeat {
  readonly kind: EnemyKind | MachineId;
  readonly pack: number;
  readonly seat: number;
  readonly escort: boolean;
  readonly cost: number;
  readonly draw: number;
  readonly propertyIndex?: number;
}

export interface LocalSeat extends DispatchSeat {
  readonly tick: number;
  readonly bays: readonly Point[];
  readonly aim?: Point;
  readonly commitTick?: number;
}

interface Trip {
  readonly bearing: Bearing;
  readonly tick: number;
  readonly minimumTick: number;
  readonly cargo: readonly DispatchSeat[];
}

export interface DispatchPlan {
  readonly wave: number;
  readonly budget: number;
  readonly spent: number;
  readonly rotating: readonly MachineId[];
  readonly local: readonly LocalSeat[];
  readonly trips: readonly Trip[];
}

export function eligibleMachine(id: MachineId, options: DispatchOptions) {
  if (id.startsWith('S') && options.escortPath === false) return false;
  const lots = options.properties?.length ?? 3;
  switch (id) {
    case 'S07':
      return !!options.circuit;
    case 'S11':
      return lots >= 2;
    case 'S12':
      return !!options.arc;
    case 'S14':
      return !!options.salvage;
    case 'A13':
    case 'A14':
    case 'A15':
      return lots > 0;
    default:
      return true;
  }
}

function deal(bag: readonly MachineId[], options: DispatchOptions, rng: TrialRandom) {
  const shuffled = bag.slice();
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng.draw('manifests', bag[0]) * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const previous = options.previous;
  const used = previous?.wave === options.wave - 1 ? previous.rotating : undefined;
  return (
    shuffled.find((id) => !used?.includes(id) && eligibleMachine(id, options)) ??
    shuffled.find((id) => !used?.includes(id)) ??
    shuffled[0]
  );
}

type Leader = { kind: DispatchSeat['kind']; cost: number; local?: boolean; late?: boolean };

function stock(remaining: number, roll: number): Leader {
  let total = 0;
  for (const { kind, weight } of ROSTER) if (UNITS[kind].cost <= remaining) total += weight;
  let pick = roll * total;
  for (const { kind, weight } of ROSTER) {
    const cost = UNITS[kind].cost;
    if (cost <= remaining && (pick -= weight) < 0) return { kind, cost };
  }
  throw new Error('Empty stock draw');
}

function leaders(options: DispatchOptions, district: number, lesson: number, budget: number) {
  const { seed, route, variationSeed, short, wave } = options;
  const rng = new TrialRandom(
    streamSeed(seed, 'manifests', `${route}:${variationSeed}:${district}`),
    'fixed',
  );
  const paid: Leader[] = [];
  const rotating: MachineId[] = [];
  let spent = 0;
  function reserve(id: MachineId, local: boolean) {
    const cost = MACHINE_COST[id];
    spent += cost;
    if (eligibleMachine(id, options)) {
      if (!local) rotating.push(id);
      paid.push({ kind: id, cost, local, late: !local && lesson === 1 });
      return;
    }
    // Stock has no cost-two leader. Two paid lights preserve that price.
    if (cost === 2) {
      paid.push({ kind: 'clerk', cost: 1, local }, { kind: 'sludge', cost: 1 });
    } else paid.push({ kind: cost === 4 ? 'dozer' : 'inspector', cost, local });
  }

  if (lesson === 1) reserve((['S01', 'S02', 'S08'] as const)[district], true);
  if (lesson < 2) reserve((['A01', 'A02', 'A03'] as const)[district], true);
  else if (short) {
    paid.push({ kind: 'clerk', cost: UNITS.clerk.cost, local: true });
    spent += UNITS.clerk.cost;
  }
  if (lesson > 0) {
    reserve(deal(attackers[district], options, rng), false);
    reserve(deal(supports[district], options, rng), false);
  }

  const cap = short ? 12 : 36;
  while (spent < budget) {
    const draws = paid.length + 1;
    if (draws + Math.floor((draws + 2) / 4) > cap) break;
    const available = budget - spent;
    const room = paid.length === 1 && lesson === 0 ? available - 1 : available;
    const next = stock(room, rng.draw('manifests', `${wave}:stock`));
    paid.push(next);
    spent += next.cost;
  }
  return { paid, spent, rotating };
}

const point = (x: number, z: number) => Object.freeze({ x, z });
const stages = [
  {
    attack: point(-10.5, -3.5),
    support: point(8.5, 3.5),
    aim: point(-6.5, -2.5),
    commit: 90,
    release: 192,
  },
  {
    attack: point(0.5, -3.5),
    support: point(8.5, 4.5),
    aim: point(0.5, 3.5),
    commit: 117,
    release: 210,
  },
  { attack: point(8.5, 0.5), support: point(8.5, 5.5), aim: point(6.5, 0.5), commit: 144, release: 258 },
];

function stage(seat: DispatchSeat, district: number, lesson: number): LocalSeat {
  const { attack, support, aim, commit, release } = stages[district];
  const paired = lesson === 1 && seat.pack === 1;
  const demo = lesson === 0 || paired;
  const leader = !seat.escort;
  const tick = demo && !leader ? release : 0;
  const at = paired || (demo && leader) ? attack : support;
  const x = at.x + (leader ? 0 : seat.seat - 2);
  const z = at.z + (leader ? 0 : at.z === 4.5 ? -1 : 1);
  const bays = Object.freeze([point(x, z), point(x + (x > at.x ? -1 : 1), z)]);
  if (!demo || !leader) return Object.freeze({ ...seat, tick, bays });
  return Object.freeze({ ...seat, tick, bays, aim, commitTick: commit });
}

function expand(leader: Leader, pack: number, draw: number, propertyIndex?: number) {
  const kinds: DispatchSeat['kind'][] = [
    leader.kind,
    pack % 3 ? 'clerk' : 'courier',
    'sludge',
    pack % 2 ? 'courier' : 'clerk',
  ];
  return kinds.map((kind, seat) =>
    Object.freeze({
      kind,
      pack,
      draw,
      seat,
      propertyIndex,
      escort: seat !== 0,
      cost: seat === 0 ? leader.cost : 0,
    }),
  );
}

function distribute(
  options: DispatchOptions,
  packs: DispatchSeat[][],
  late: DispatchSeat[][],
  lesson: number,
  district: number,
  spacing: number,
) {
  const { short, wave } = options;
  const count = short
    ? 2
    : Math.min(packs.length, Math.max(8, Math.min(11, Math.ceil(packs.length / 2))));
  const trips: Trip[] = [];
  const intro = lesson === 0 ? stages[district].release : 0;
  const midpoint = short ? 330 : 2700;
  let offset = 0;
  for (let i = 0; i < count; i++) {
    const take = Math.ceil((packs.length - offset) / (count - i));
    const cargo = packs.slice(offset, offset + take).flat();
    offset += take;
    const extra = late.length > 0 && i === count - 1;
    if (extra) cargo.unshift(...late.flat());
    // The local lesson must finish before the first ship can put a body ashore.
    const opening = i === 0 ? Math.max(0, intro - (short ? 99 : 192)) : intro;
    const target = Math.round((i * (short ? 39 : 3780 / count) * spacing) / 100);
    const minimumTick = Math.max(opening, extra ? midpoint : 0);
    const tick = Math.max(minimumTick, target);
    trips.push(
      Object.freeze({
        bearing: bearingFor(wave, i),
        tick,
        minimumTick: short ? tick : minimumTick,
        cargo: Object.freeze(cargo),
      }),
    );
  }
  return Object.freeze(trips);
}

export function planDispatch(options: DispatchOptions): DispatchPlan {
  const { wave, short, properties = [0, 1, 2] } = options;
  const index = wave - 11;
  const key = `wave${wave}` as WaveKey;
  const rule = DISPATCH_RULES[key];
  if (!rule) throw new RangeError(`Dispatch wave ${wave}`);
  const tuning = options.tuning?.[key];
  const lesson = index % 3;
  const district = Math.floor(index / 3);
  const mode = short ? 'short' : 'normal';
  const budget = tuning?.[mode] ?? rule[mode].shipped;
  const { paid, spent, rotating } = leaders(options, district, lesson, budget);
  const local: LocalSeat[] = [];
  const fleet: DispatchSeat[][] = [];
  const late: DispatchSeat[][] = [];
  let pack = 0;
  function add(leader: Leader, draw: number) {
    const property = lesson === 2 ? properties[pack % properties.length] : undefined;
    const seats = expand(leader, pack++, draw, property);
    if (leader.local) for (const seat of seats) local.push(stage(seat, district, lesson));
    else (leader.late ? late : fleet).push(seats);
  }
  paid.forEach((leader, i) => {
    const draw = i + 1;
    add(leader, draw);
    if (draw % 4 === 2) add({ kind: draw % 8 === 2 ? 'courier' : 'clerk', cost: 0 }, draw);
  });
  const trips = distribute(
    options,
    fleet,
    late,
    lesson,
    district,
    tuning?.spacing ?? rule.spacing.shipped,
  );
  return Object.freeze({
    wave,
    budget,
    spent,
    rotating: Object.freeze(rotating),
    local: Object.freeze(local),
    trips,
  });
}

/** Each retry checks the live street again. A blocked leader holds only its own escorts. */
export class LocalQueue {
  private readonly waiting: LocalSeat[] = [];
  get pending() {
    return this.waiting.length > 0;
  }
  clear() {
    this.waiting.length = 0;
  }
  begin(plan: DispatchPlan) {
    this.clear();
    this.waiting.push(...plan.local);
  }
  step(tick: number, admit: (seat: LocalSeat, at: Point) => boolean) {
    let keep = 0;
    let blocked = -1;
    for (const seat of this.waiting) {
      let spawned = false;
      if (tick >= seat.tick && blocked !== seat.pack) {
        for (const at of seat.bays)
          if (admit(seat, at)) {
            spawned = true;
            break;
          }
      }
      if (spawned) continue;
      if (!seat.escort) blocked = seat.pack;
      this.waiting[keep++] = seat;
    }
    this.waiting.length = keep;
  }
}
