import { BUILD, UNITS } from '../content';
import { ATTACK_IDS, SUPPORT_IDS, type MachineId } from '../expansion/ids';
import { Game } from '../game';
import { t } from '../i18n';
import type { Deployable, District, DistrictMap, Point } from '../model';
import { readPair } from '../nozzle-pair';
import { cellAt, claimConstructionYard, makeMap, surroundingFor } from '../world';
import { BOSS_VARIANTS, bossPosition } from './boss-setups';
import { local, type Transform } from './controllers';
import { BUILD_ID, RULES_FINGERPRINT } from './edits';
import type { SpawnSpec, TrialSpec } from './scenario';

type Id = TrialSpec['fixture'];
export const FIXTURE_VARIANTS: Record<Id, readonly string[]> = {
  F1: [
    'fixed',
    'live',
    'swap',
    'passive',
    'recorded',
    'roller',
    'airdrop',
    'transport',
    'ship',
    'carrier',
    'catapult',
  ],
  F2: ['line', 'heavy', 'offset', 'third', 'wall'],
  F3: ['pack', 'side', 'free', 'sprinkler', 'ranged', 'support'],
  F4: ['wall', 'open', 'prop', 'car', 'corner', 'riveter'],
  F5: ['convoy', 'pack', 'side', 'tow', 'mirror', 'opposite', 'occluded', 'ai'],
  F6: ['refill', 'riveter', 'road', 'cart', 'blocked', 'repeat'],
  F7: BOSS_VARIANTS,
  F8: ['current', 'rail', 'pad']
    .flatMap((h) => [
      h,
      h + '-off',
      h + '-support',
      h + '-support-off',
      h + '-escorts',
      h + '-escorts-off',
    ])
    .concat(ATTACK_IDS, SUPPORT_IDS),
  campaign: ['campaign'],
};
const labels: Record<string, [string, string]> = {
  fixed: ['Fixed plate', 'Мишень'],
  live: ['Live Clerk', 'Клерк'],
  swap: ['Swap targets', 'Смена целей'],
  passive: ['Passive hull', 'Пассивный корпус'],
  recorded: ['Recorded drive', 'Запись движения'],
  roller: ['Road Roller', 'Каток'],
  airdrop: ['Airdrop', 'Десант'],
  transport: ['Transport', 'Транспорт'],
  ship: ['Ship', 'Корабль'],
  carrier: ['Carrier', 'Транспортёр'],
  catapult: ['Catapult', 'Катапульта'],
  line: ['In line', 'В ряд'],
  heavy: ['Dozer first', 'Бульдозер впереди'],
  offset: ['Offset rear', 'Смещение задней цели'],
  third: ['Third plate', 'Третья мишень'],
  wall: ['Wall', 'Стена'],
  pack: ['Pack', 'Группа'],
  side: ['Side shot', 'Выстрел вбок'],
  free: ['Free aim', 'Свободный прицел'],
  sprinkler: ['Sprinkler', 'Разбрызгиватель'],
  ranged: ['Ranged row', 'Ряд стрелков'],
  support: ['Support', 'Поддержка'],
  open: ['Open lane', 'Свободный проход'],
  prop: ['Crate', 'Ящик'],
  car: ['Freight car', 'Вагон'],
  corner: ['Corner glide', 'Скольжение за угол'],
  riveter: ['Riveter', 'Клепальщик'],
  convoy: ['Convoy', 'Колонна'],
  tow: ['Tow', 'Буксир'],
  mirror: ['Mirrored', 'Зеркально'],
  opposite: ['Opposite side', 'С другой стороны'],
  occluded: ['Behind cover', 'За укрытием'],
  ai: ['Full AI', 'Свободное поведение'],
  refill: ['Refill', 'Заправка'],
  road: ['Long road', 'Длинная дорога'],
  cart: ['Relief cart', 'Тележка'],
  blocked: ['Blocked return', 'Преграда на пути'],
  repeat: ['Two visits', 'Два подхода'],
  campaign: ['Campaign', 'Кампания'],
  current: ['Current', 'Течение'],
  rail: ['Rail', 'Рельсы'],
  pad: ['Valve', 'Клапан'],
  off: ['Off', 'Выкл.'],
  escorts: ['Escorts', 'Сопровождение'],
  permit: ['Permit claim', 'Захват'],
  fund: ['Fund lock', 'Прицел фонда'],
  market: ['Market', 'Рынок'],
  closed: ['Closed', 'Закрыто'],
  yokai: ['Yokai', 'Ёкай'],
  demolition: ['Demolition', 'Снос'],
  hunt: ['Hunt', 'Погоня'],
  guard: ['Guard', 'Блок'],
  counter: ['Counter', 'Контратака'],
  draw: ['Draw', 'Смена клинка'],
  cards: ['Cards', 'Видеокарты'],
  berserk: ['Berserk', 'Ярость'],
  broken: ['Broken', 'Сломано'],
  supply: ['Supply', 'Снабжение'],
  slash: ['Slash', 'Удар'],
  thrust: ['Thrust', 'Выпад'],
  spin: ['Spin', 'Вращение'],
  flame: ['Flame', 'Пламя'],
  windup: ['Windup', 'Замах'],
  recovery: ['Recovery', 'Передышка'],
  receiver: ['Receiver', 'Приёмник'],
  miss: ['Bypass', 'Перепуск'],
  track: ['Tracking', 'Наведение'],
  locked: ['Locked', 'Прицел зафиксирован'],
  discharge: ['Discharge', 'Выброс'],
  return: ['Return', 'Возврат'],
  exposed: ['Exposed', 'Открыто'],
};
export function variantLabel(variant: string) {
  if (/^[AS]\d\d$/.test(variant)) return `${variant} · ${UNITS[variant as MachineId].name}`;
  return variant
    .split('-')
    .map((word) => (labels[word] ? t(...labels[word]) : word))
    .join(' · ');
}

export interface FixtureOptions {
  seed?: number;
  variant?: string;
  route?: number;
  short?: boolean;
  bearing?: Transform['bearing'];
  partHp?: TrialSpec['partHp'];
  flank?: boolean;
}

type Setup = { -readonly [K in keyof TrialSpec]: TrialSpec[K] } & {
  transform: Transform;
  spawns: SpawnSpec[];
  deployables: Deployable[];
};
function spawn(
  id: string,
  kind: SpawnSpec['kind'],
  position: Point,
  options: Partial<SpawnSpec> = {},
): SpawnSpec {
  return {
    id,
    kind,
    position,
    variant: 'normal',
    controller: 'ai',
    tick: 0,
    count: 1,
    spacing: 0,
    facing: 0,
    ...options,
  };
}
function fixed(id: string, at: Point) {
  return spawn(id, 'clerk', at, { controller: 'fixed', hp: 100000 });
}
function build(s: Setup, kind: Deployable['kind'], at: Point) {
  const hp = BUILD[kind].hp;
  s.deployables.push({ ...at, kind, hp, capacity: hp });
}
function street(terrain: DistrictMap, origin: Point) {
  terrain.buildings = [];
  terrain.objectives = [];
  terrain.taps = [];
  terrain.start = { ...origin };
  terrain.helper = { x: 18.5, z: 18.5 };
  for (const tile of terrain.tiles) {
    tile.solid = false;
    tile.ground = 'road';
    tile.dirt = tile.wet = 0;
    tile.claimed = false;
  }
}
function wall(terrain: DistrictMap, at: Point) {
  terrain.tiles[cellAt(at.x, at.z)].solid = true;
  terrain.buildings.push({ ...at, w: 1, d: 1, style: 0 });
}
function lot(terrain: DistrictMap, at: Point) {
  const building = { ...at, w: 3, d: 3, style: 0 };
  terrain.objectives.push({ ...building, hp: 150, capacity: 150, name: '01' });
  terrain.buildings.push(building);
  for (const tile of terrain.tiles)
    if (Math.abs(tile.x - at.x) <= 1 && Math.abs(tile.z - at.z) <= 1) tile.solid = true;
}
function single(s: Setup) {
  const at = local(s.transform, 0, 4);
  const v = s.variant;
  switch (v) {
    case 'live':
      s.spawns.push(spawn('front', 'clerk', at, { target: 'mech' }));
      break;
    case 'passive':
      s.spawns.push(spawn('front', 'clerk', at, { controller: 'passive' }));
      break;
    case 'recorded':
      const right = local(s.transform, 1, 0);
      const x = right.x - s.transform.origin.x,
        z = right.z - s.transform.origin.z;
      s.spawns.push(
        spawn('front', 'clerk', at, {
          controller: 'recorded',
          commands: [
            { tick: 0, x, z },
            { tick: 60, x: -x, z: -z },
            { tick: 180, x: 0, z: 0 },
          ],
        }),
      );
      break;
    case 'roller':
      s.wave = 8;
      s.spawns.push(
        spawn('roller', 'dozer', local(s.transform, 0, 10), { variant: 'roller', target: 'mech' }),
      );
      break;
    case 'airdrop':
      for (let i = -2; i <= 2; i++)
        s.spawns.push(
          spawn(`drop${i + 3}`, 'courier', local(s.transform, i * 2, 8), { variant: 'airdrop' }),
        );
      break;
    case 'ship':
    case 'carrier':
    case 'catapult': {
      const berth = s.terrain.berths.find((b) => b.transport === v)!;
      s.spawns.push(spawn(v, 'clerk', berth.apron, { variant: 'landed', target: 'mech' }));
      break;
    }
    case 'transport':
      for (const [i, berth] of s.terrain.berths.entries())
        s.spawns.push(
          spawn(`ship${i + 1}`, 'clerk', berth.apron, {
            variant: 'landed',
            tick: i * 60,
            target: 'mech',
          }),
        );
      break;
    default:
      s.spawns.push(fixed('front', at));
      if (v === 'swap') s.spawns.push(fixed('side', local(s.transform, 3, 4)));
  }
}
function line(s: Setup) {
  const at = (x: number, y: number) => local(s.transform, x, y);
  const front = at(0, 3);
  const rear = at(s.variant === 'offset' ? 2 : 0, 6);
  const lead =
    s.variant === 'heavy' ? spawn('front', 'dozer', front, { target: 'rear' }) : fixed('front', front);
  s.spawns.push(lead, fixed('rear', rear));

  switch (s.variant) {
    case 'third':
      s.spawns.push(fixed('third', at(0, 8)));
      break;
    case 'wall':
      wall(s.terrain, at(0, 5));
      break;
  }
}
function pack(s: Setup) {
  const t = s.transform;
  s.pair = readPair(null, 'W01');
  if (s.variant === 'side') s.player = { ...s.player, aim: local(t, 8, 0) };
  if (s.variant === 'free') s.control = 'manual';
  if (s.variant === 'sprinkler') build(s, 'sprinkler', local(t, 3, 5));
  if (s.variant === 'support') s.spawns.push(spawn('tender', 'S01', local(t, 4, 8)));
  for (const depth of [6, 8, 10])
    for (const x of [-2, 0, 2]) {
      const ranged = s.variant === 'ranged' && depth === 10;
      s.spawns.push(
        spawn(
          `row${depth}:${x}`,
          ranged ? 'inspector' : 'clerk',
          local(t, x, depth),
          ranged
            ? {}
            : {
                controller: 'approach',
                variant: s.variant === 'support' ? 'escort' : 'normal',
                waypoints: [local(t, x, 5)],
                target: s.fixture === 'F5' ? 'property:0' : 'mech',
              },
        ),
      );
    }
}
function cover(s: Setup) {
  const at = (x: number, y: number) => local(s.transform, x, y);
  s.pair = readPair({ slots: ['hammer', 'wide'], mutators: ['railgun', 'standard'] });
  s.spawns.push(fixed('rear', at(0, 6)));
  switch (s.variant) {
    case 'open':
    case 'car':
      return;
    case 'prop': {
      const p = at(0, 3);
      s.props = [
        { ...p, kind: 'crate', cell: cellAt(p.x, p.z), angle: 0, hp: 19, capacity: 19, stage: 0 },
      ];
      return;
    }
    case 'riveter':
      s.spawns.push(spawn('rivet', 'A02', at(2, 4)));
      break;
  }
  for (const x of [-1, 0, 1]) wall(s.terrain, at(x, 3));
}
function convoy(s: Setup) {
  const v = s.variant;
  const at = (x: number, y: number) => local(s.transform, x, y);
  if (['convoy', 'pack', 'side'].includes(v)) {
    lot(s.terrain, at(0, -6));
    if (v !== 'convoy') return pack(s);
    for (const kind of ['courier', 'clerk'] as const)
      s.spawns.push(
        spawn(kind, kind, at(0, 14), {
          count: 4,
          spacing: 30,
          tick: kind === 'courier' ? 0 : 360,
          controller: 'approach',
          waypoints: [at(0, 5)],
          target: 'property:0',
        }),
      );
    return;
  }
  const sign = v === 'mirror' ? -1 : 1;
  lot(s.terrain, at(0, 5 * sign));
  const approach = v === 'ai' ? {} : { target: 'property:0' };
  s.spawns.push(spawn('tow', 'clerk', at(0, 2 * sign), approach));

  if (v === 'occluded') wall(s.terrain, at(0, 1));
  if (v === 'opposite') s.player = { ...s.player, position: at(0, 8), aim: at(0, 2) };
}
function refill(s: Setup) {
  const at = (x: number, y: number) => local(s.transform, x, y);
  s.terrain.taps.push({ ...at(s.variant === 'road' ? -12 : -4, 0), active: true });
  s.player = { ...s.player, water: 40 };
  s.spawns.push(fixed('front', at(0, 4)));
  if (s.variant === 'cart') s.kit = ['G11'];
  if (s.variant === 'riveter') s.spawns.push(spawn('rivet', 'A02', at(-4, 6)));
  if (s.variant === 'blocked') wall(s.terrain, at(-2, 0));
}
function boss(s: Setup, options: FixtureOptions) {
  const v = s.variant;
  s.terminal = 'encounter';
  s.sandbox = !!options.partHp || /draw|cards|berserk|broken|flame|spin/.test(v);
  if (options.partHp) s.partHp = options.partHp;
  const receiver = v.startsWith('receiver');
  if (receiver || v.startsWith('yokai')) {
    s.encounter = receiver ? 'receiver' : 'yokai';
    if (!receiver) s.start = 'yokai';
    const { position, aim } = bossPosition(v);
    let start = position;
    if (options.flank && !receiver) {
      start = v.includes('spin')
        ? { x: aim.x + 3, z: aim.z - Math.sqrt(55) }
        : { x: aim.x + 8, z: aim.z };
    }
    s.player = { ...s.player, position: start, aim };
    let bearing: Transform['bearing'] = aim.z > start.z ? 'S' : 'N';
    if (aim.x !== start.x) bearing = aim.x > start.x ? 'E' : 'W';
    s.transform = { origin: start, bearing };
    return;
  }
  const kind = v === 'fund' || v === 'permit' ? v : 'market';
  const position = local(s.transform, 0, 8);
  const start = options.flank ? local(s.transform, 8, 8) : s.transform.origin;
  s.player = { ...s.player, position: start, aim: position };
  if (options.flank) s.transform = { origin: start, bearing: 'W' };
  s.spawns.push(spawn('boss', kind, position, { target: 'mech' }));
}

const districts: Record<string, District> = { current: 'lockworks', rail: 'exchange', pad: 'spillway' };
const waves: Partial<Record<District, number>> = { lockworks: 11, exchange: 14, spillway: 17 };
function hazardLane(variant: string) {
  if (/^([AS])\d\d$/.test(variant)) {
    if (['A01', 'A04', 'A05', 'A10', 'A12', 'S01', 'S04', 'S05', 'S06', 'S13'].includes(variant))
      return 'current';
    if (['A03', 'A08', 'A11', 'A13', 'A15', 'S03', 'S12', 'S15'].includes(variant)) return 'pad';
    return 'rail';
  }
  return variant.split('-')[0];
}
function hazards(s: Setup, lane: string) {
  const v = s.variant;
  const at = (x: number, y: number) => local(s.transform, x, y);
  const code = lane === 'pad' ? '03' : lane === 'rail' ? '02' : '01';
  const role = /^[AS]\d\d$/.test(v) ? (v as MachineId) : (`A${code}` as const);
  s.hazard = { enabled: !v.endsWith('-off'), warningTick: 120 };
  const laneX = role === 'S08' || role === 'S10' ? 6 : 0;
  const positions: Partial<Record<MachineId, Point>> = {
    A06: at(4, -0.5),
    A07: at(4, -0.5),
    A09: at(0, 6),
    A13: at(-4, 7),
  };
  const position = positions[role] ?? at(laneX, 8);
  s.player = { ...s.player, aim: position };
  s.spawns.push(spawn('leader', role, position, role === 'A01' ? { commitTick: 210 } : {}));
  if (v.includes('support')) s.spawns.push(spawn('support', `S${code}`, at(2, 8)));
  if (!v.includes('support') && !v.includes('escorts') && !v.startsWith('S')) return;
  const injured = role === 'S04' || role === 'S09';
  const spacing = role === 'S09' ? 3 : 1;
  for (const x of [-1, 1])
    s.spawns.push(
      spawn(`escort${x}`, 'clerk', at(laneX + x * spacing, 7), {
        variant: 'escort',
        ...(injured ? { hp: 5, capacity: 11.2 } : {}),
        ...(role === 'S13' ? { status: { wet: 1 } } : {}),
      }),
    );
  if (role === 'S12') s.pair = readPair(null, 'conductor');
  if (role === 'S14') s.salvage = [{ ...at(2, 8), id: 1, kind: 'xp', pulling: false, value: 5 }];
  if (role === 'S07') {
    build(s, 'cabinet', { x: 3.5, z: -4.5 });
    for (const x of [2.5, 3.5, 4.5]) s.terrain.tiles[cellAt(x, -4.5)].wet = 1;
  }
}

export function fixture(id: Id, options: FixtureOptions = {}): TrialSpec {
  const variant = options.variant ?? FIXTURE_VARIANTS[id][0];
  if (!FIXTURE_VARIANTS[id].includes(variant)) throw new RangeError(`${id}: ${variant}`);
  const route = options.route ?? 1,
    seed = options.seed ?? 41;
  const lane = hazardLane(variant);
  const encounters: Record<string, District> = { permit: 'croatia', fund: 'europe' };
  const bossDistrict = variant.startsWith('receiver') ? 'spillway' : (encounters[variant] ?? 'canada');
  const bossMap = id === 'F7' ? bossDistrict : undefined;
  const district =
    id === 'F8'
      ? districts[lane]
      : id === 'F4' && variant === 'car'
        ? 'exchange'
        : (bossMap ?? 'croatia');
  const campaign = id === 'campaign' ? new Game(options.short ?? false, seed, false, route) : undefined;
  const surrounding =
    variant === 'ship'
      ? 'island'
      : variant === 'carrier' || variant === 'catapult'
        ? 'canyon'
        : surroundingFor(district, route);
  const terrain = campaign?.map ?? makeMap(district, surrounding);
  if (bossMap === 'canada') claimConstructionYard(terrain);
  const origins: Partial<Record<District, Point>> = {
    exchange: { x: 0.5, z: 4 },
    lockworks: { x: -4.5, z: 1 },
    spillway: { x: 0.5, z: -1.5 },
  };
  const lanes: Record<string, Point> = {
    fund: { x: 0.5, z: 1.5 },
    A09: { x: 6.5, z: 10.5 },
  };
  const origin = campaign?.map.start ?? lanes[variant] ?? origins[district] ?? { x: 0.5, z: 0.5 };
  const testStreet = !campaign && !bossMap && id !== 'F8' && variant !== 'car';
  const transform = { origin, bearing: testStreet ? (options.bearing ?? 'N') : 'N' } as const;
  if (testStreet) street(terrain, origin);
  const bossWaves: Partial<Record<District, number>> = {
    croatia: 3,
    europe: 6,
    canada: 10,
    spillway: 19,
  };
  const wave = bossMap ? bossWaves[bossMap]! : (waves[district] ?? 1);
  const s: Setup = {
    version: 1,
    build: BUILD_ID,
    rulesFingerprint: RULES_FINGERPRINT,
    fixture: id,
    variant,
    transform,
    start: 'campaign',
    route,
    wave,
    short: options.short ?? false,
    seed,
    variationSeed: seed,
    terrain,
    props: [],
    spawns: [],
    phase: id === 'campaign' ? 'prep' : 'combat',
    setup: [],
    player: {
      position: origin,
      aim: local(transform, 0, 8),
      velocity: { x: 0, z: 0 },
      hp: 100,
      water: 300,
      tank: 300,
      pulseCooldown: 0,
      burstCooldown: 0,
      dashCooldown: 0,
    },
    kit: [],
    pair: readPair(null),
    upgrades: {},
    deployables: [],
    salvage: [],
    points: campaign?.points ?? 0,
    reserves: campaign?.emergencyTanks ?? 0,
    pressure: campaign?.pressure ?? 0,
    horizon: campaign ? 60 * 60 * 60 : 1800,
    terminal: id === 'campaign' ? 'campaign' : 'horizon',
    director: id === 'campaign' ? 'live' : 'fixed',
    control: 'scripted',
    sandbox: false,
    edits: [],
  };
  switch (id) {
    case 'campaign':
      s.props = campaign!.scenery.props;
      break;
    case 'F1':
      single(s);
      break;
    case 'F2':
      line(s);
      break;
    case 'F3':
      pack(s);
      break;
    case 'F4':
      cover(s);
      break;
    case 'F5':
      convoy(s);
      break;
    case 'F6':
      refill(s);
      break;
    case 'F7':
      boss(s, options);
      break;
    case 'F8':
      hazards(s, lane);
      break;
  }
  const angle = { N: 0, E: -Math.PI / 2, S: Math.PI, W: Math.PI / 2 }[transform.bearing];
  if (angle) s.spawns = s.spawns.map((unit) => ({ ...unit, facing: angle }));
  return s;
}
