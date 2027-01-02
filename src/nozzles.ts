import { orbitRadius, ROTOR } from './expansion/rotor';
export { orbitRadius, ROTOR, rotorScale, rotorWidthGain } from './expansion/rotor';
import { MOD_IDS, WATER_IDS, type ModId, type WaterId } from './expansion/ids';
import { entries } from './expansion/registry';
import { t } from './i18n';
import type { Point } from './model';

export const BASE_NOZZLE_ORDER = ['narrow', 'triple', 'wide', 'rotary', 'hammer', 'conductor'] as const;
export type BaseNozzleId = (typeof BASE_NOZZLE_ORDER)[number];
export const NOZZLE_ORDER = [...BASE_NOZZLE_ORDER, ...WATER_IDS] as const;
export type NozzleId = (typeof NOZZLE_ORDER)[number];

const polygonOnly = {
  W02: true,
  W07: true,
  W09: true,
  W10: true,
  W11: true,
  W12: true,
} satisfies Partial<Record<NozzleId, true>>;
export function isCasualNozzle(id: NozzleId) {
  return !Object.hasOwn(polygonOnly, id);
}
export const CASUAL_NOZZLE_ORDER = NOZZLE_ORDER.filter(isCasualNozzle);

export type Spiral = {
  heading: number;
  phase: number;
  length: number;
  scale: number;
  waist?: { inner: number; outer: number; blend: number };
};
export type HoseLane = {
  from: Point;
  at: Point;
  width: number;
  reflected?: boolean;
  spiral?: Spiral;
  beatPhase?: number;
};
export const BASE_MUTATORS = {
  standard: { label: t('Standard', 'Стандарт'), reach: 1, consumption: 1, push: 1 },
  bank: { label: t('Bank Shot', 'Рикошет'), reach: 0.85, consumption: 1.15, push: 1 },
  saver: { label: t('Flow Saver', 'Экономия'), reach: 1, consumption: 0.8, push: 0.7 },
  gau: { label: 'GAU', reach: 1.3, consumption: 0.51, push: 0.22 },
  railgun: { label: t('Railgun', 'Рельсотрон'), reach: 2.1, consumption: 18, push: 1.1 },
  quad: { label: t('Quad Rotor', 'Ротор ×4'), reach: 1, consumption: 1, push: 1 },
  octo: { label: t('Octo Rotor', 'Ротор ×8'), reach: 1, consumption: 1, push: 1 },
};
export type BaseMutator = keyof typeof BASE_MUTATORS;
export type Mutator = BaseMutator | ModId;

function catalog<K extends WaterId | ModId, T>(ids: readonly K[], make: (id: K) => T) {
  return Object.fromEntries(ids.map((id) => [id, make(id)])) as Record<K, T>;
}

const modOverrides: Partial<Record<ModId, Partial<(typeof BASE_MUTATORS)['standard']>>> = {
  M13: { push: 0.4 },
  M14: { consumption: 0.5, push: 0.2 },
};

export const MUTATORS = {
  ...BASE_MUTATORS,
  ...catalog(MOD_IDS, (id) => ({
    ...BASE_MUTATORS.standard,
    ...(modOverrides[id] ?? {}),
    get label(): string {
      return entries[id].label;
    },
    get description(): string {
      return entries[id].description;
    },
  })),
};

export function isWater(id: NozzleId): id is WaterId {
  return id[0] === 'W';
}

const signature = {
  narrow: ['bank', 'M01', 'M02', 'M03'],
  triple: ['M04', 'M05'],
  wide: ['M07', 'M08', 'M09'],
  rotary: ['quad', 'octo', 'M10', 'M11', 'M12'],
  hammer: ['gau', 'railgun', 'M13', 'M14'],
  conductor: [],
} satisfies Record<BaseNozzleId, Mutator[]>;

export function isBaseMutator(value: Mutator): value is BaseMutator {
  return Object.hasOwn(BASE_MUTATORS, value);
}

export const HAMMER_MODS = {
  gau: {
    width: 0.09,
    damage: 2.05,
    description: t(
      '30 mm Gatling. Hold to spin up from 4 to 18 rounds/s in 2 seconds.',
      '30-мм пушка Гатлинга. Зажми огонь: за 2 с темп вырастет с 4 до 18 выстрелов в секунду.',
    ),
  },
  railgun: {
    width: 0.045,
    damage: 70,
    cooldown: 1,
    impulse: 16,
    penetrations: 2,
    shrapnel: { range: 5, halfAngle: Math.PI / 6, damage: 24 },
    description: t(
      'Hold 1 s to pierce two bots and stop on the third. Kills spray shrapnel forward. Walls stop both. Release early to cancel. 1 s cooldown.',
      'Удерживай 1 с. Снаряд пробивает двух ботов и застревает в третьем. Из разбитых ботов вперёд летят осколки. Стены останавливают и то и другое. Отпусти раньше, чтобы отменить выстрел. Перезарядка — 1 с.',
    ),
  },
};

const waterMutators: Partial<Record<WaterId, readonly ModId[]>> = {
  W01: ['M22', 'M23', 'M24', 'M25'],
  W04: ['M26', 'M27'],
  W05: ['M28'],
  W06: ['M29'],
  W08: ['M30'],
};

export function hasMutators(id: NozzleId): boolean {
  return isWater(id) ? id in waterMutators : true;
}

export function compatible(id: NozzleId, value: unknown): Mutator {
  if (isWater(id)) {
    return typeof value === 'string' && waterMutators[id]?.includes(value as ModId)
      ? (value as ModId)
      : 'standard';
  }
  if (value === 'M19' || value === 'M20' || value === 'M21') return value;
  for (const mod of signature[id]) if (mod === value) return mod;
  // Flow Saver changes water flow; the capacitor-powered Conductor never takes it.
  return value === 'saver' && id !== 'conductor' ? value : 'standard';
}

interface Fitting {
  label: string;
  description: string;
  /** Multipliers relative to the district's standard hose. */
  reach: number;
  damage: number;
  pressure: number;
  consumption: number;
  width: number;
  flare: number;
  angles: readonly number[];
}

export const BASE_NOZZLES: Record<BaseNozzleId, Fitting> = {
  narrow: {
    label: t('Needle', 'Игла'),
    description: t(
      'Long, precise jet. Pick off the lead clanker.',
      'Точная дальняя струя. Сбей первого бота.',
    ),
    reach: 1.24,
    damage: 0.82,
    pressure: 1.05,
    consumption: 0.94,
    width: 0.2,
    flare: 0.025,
    angles: [0],
  },
  triple: {
    label: t('Trident', 'Трезубец'),
    description: t(
      'Three angled jets cover one street and both flanks.',
      'Три струи накрывают улицу и оба фланга.',
    ),
    reach: 1,
    damage: 0.82,
    pressure: 1.03,
    consumption: 0.94,
    width: 0.22,
    flare: 0.035,
    angles: [0, -0.31, 0.31],
  },
  wide: {
    label: t('Street Fan', 'Веер'),
    description: t(
      'Sweep a crowd at close range. Droplets soak bots up to 8 tiles away without hurting them.',
      'Поливай толпу вблизи. Брызги летят на 8 клеток и мочат ботов без урона.',
    ),
    reach: 0.78,
    damage: 0.82,
    pressure: 0.82,
    consumption: 1.0,
    width: 0.26,
    flare: 0.074,
    angles: [0, -0.24, 0.24, -0.48, 0.48],
  },
  rotary: {
    label: t('Twin Rotor', 'Двойной ротор'),
    description: t(
      'Two spirals sweep the street. Hit up close for more damage and shove.',
      'Две спирали накрывают улицу. Вблизи они наносят больше урона и сильнее отталкивают.',
    ),
    reach: 1.06,
    damage: 0.98,
    pressure: 1.12,
    consumption: 0.95,
    width: 0.32,
    flare: 0,
    angles: [0, Math.PI],
  },
  hammer: {
    label: t('Water Hammer', 'Гидроудар'),
    description: t(
      'Holds the valve open to fire big water slugs that carry through up to three hulls in line and knock them back.',
      'Клапан открыт постоянно: крупные водяные снаряды пробивают до трёх корпусов в линии и отбрасывают их.',
    ),
    reach: 1.25,
    damage: 2.27,
    pressure: 6.4,
    consumption: 2.62,
    width: 0.39,
    flare: 0.068,
    angles: [0],
  },
  conductor: {
    label: t('Chain Conductor', 'Проводник'),
    description: t(
      'Continuous lightning stream powered by a movement-charged capacitor. Arcs to every bot near the target and scrambles their circuits.',
      'Непрерывный поток молний от конденсатора, заряжаемого движением. Разряд бьёт по всем ближайшим ботам и сбивает их настройку.',
    ),
    reach: 1.24,
    damage: 0.7,
    pressure: 0.35,
    consumption: 1.15,
    width: 0.22,
    flare: 0.02,
    angles: [0],
  },
};

export const NOZZLES = {
  ...BASE_NOZZLES,
  ...catalog(WATER_IDS, (id) => ({
    get label(): string {
      return entries[id].label;
    },
    get description(): string {
      return entries[id].description;
    },
  })),
};

/** Fixed unit-hose power reached when rotor strands converge at four contacts. */
export const ROTOR_CONVERGED_DAMAGE = 1.1;

/** Seconds between Water Hammer slugs while fire is held. */
export const HAMMER_INTERVAL = 0.16;
/** Exposure share of one discrete Double Knock or Bell Mouth press. */
export const HAMMER_OPEN = 0.18;
/** Equivalent seconds of damage, shove and water carried by one continuous slug. */
export const HAMMER_SHOT_SHARE = 0.06;
/** Glide recoil per slug, preserving the old 1.5 m/s per 0.48 s beat. */
export const HAMMER_KICK = 0.5;

const octo = Array.from({ length: 8 }, (_, i) => (Math.PI * i) / 4);
const quad = octo.filter((_, i) => i % 2 === 0);

export function rotorAngles(modifier: Mutator): readonly number[] {
  if (modifier === 'octo') return octo;
  if (modifier === 'quad') return quad;
  return NOZZLES.rotary.angles;
}

export function rotorPressure(distance: number, radius = orbitRadius(distance)) {
  const width = NOZZLES.rotary.width;
  return 0.7 + (0.3 * width) / (width + radius);
}

export function rotorOffset(distance: number, phase: number) {
  return orbitRadius(distance) * Math.cos(distance * ROTOR.pitch - phase);
}

/** Damped angular momentum at the outlet. Released packets steer independently. */
export class HoseMotion {
  heading = 0;
  private turning = 0;
  private live = false;

  reset() {
    this.live = false;
    this.turning = 0;
  }

  advance(dt: number, x: number, z: number) {
    const target = Math.hypot(x, z) < 0.03 ? -Math.PI / 2 : Math.atan2(z, x);
    if (!this.live) {
      this.heading = target;
      this.live = true;
    }
    const error = Math.atan2(Math.sin(target - this.heading), Math.cos(target - this.heading));
    // Exact critically damped spring solution keeps turns consistent across tick rates.
    const stiffness = 15;
    const decay = Math.exp(-stiffness * dt);
    const c = this.turning - stiffness * error;
    this.heading += error + (-error + c * dt) * decay;
    this.turning = (this.turning - stiffness * c * dt) * decay;
  }
}
