import { t } from '../i18n';
import type { Enemy, Point } from '../model';
import { orbitRadius, ROTOR } from './rotor';
import { knob, type Family, type Mechanic } from './behavior';
import type { CombatContext } from './contracts';

export interface FanLane {
  reach: number;
  damage: number;
  push: number;
  wet: boolean;
  scrub?: number;
}
type MovingHull = Enemy & { vx: number; vz: number };

export interface Shapes {
  shove?(
    ctx: CombatContext,
    unit: MovingHull,
    heading: number,
    lane: number,
    push: number,
    origin?: Point,
  ): void;
  fan?(lane: number): FanLane;
  radius?(distance: number): number;
  waist?: { inner: number; outer: number; blend: number };
}

const turn = Math.PI * 2;

function dustpanShove(
  ctx: CombatContext,
  unit: MovingHull,
  heading: number,
  lane: number,
  push: number,
  origin: Point = ctx.player,
) {
  const { mass } = ctx.rules.enemy[unit.kind];
  const { forward, inward } = ctx.rules.mechanic.M07;
  const x = Math.cos(heading);
  const z = Math.sin(heading);
  const impulse = push / mass;
  unit.vx += x * forward * impulse;
  unit.vz += z * forward * impulse;
  if (!lane || unit.roller || mass >= 3) return;

  const side = (unit.z - origin.z) * x - (unit.x - origin.x) * z;
  const towards = -Math.sign(side);
  const speed = (unit.vz * x - unit.vx * z) * towards;
  // Fight damps impulses by 1 - 6*dt, so the remaining slide is velocity / 6.
  const room = Math.max(0, Math.abs(side) * 6 - speed);
  const pull = towards * Math.min(room, inward * impulse);
  unit.vx -= z * pull;
  unit.vz += x * pull;
}

const dustpan: Shapes = { shove: dustpanShove };

function stormGrate(): Mechanic {
  const inner: FanLane = { reach: 1, damage: 1, push: 1, wet: false };
  const outer: FanLane = { reach: 1, damage: 0, push: 0, wet: true };
  const shape: Shapes = { fan: (lane) => (lane < 3 ? inner : outer) };
  return {
    pattern(ctx, _frame, shot) {
      outer.reach = ctx.rules.mechanic.M08.reach;
      shot.shapes = shape;
    },
  };
}

function squeegee(): Mechanic {
  const side: FanLane = { reach: 1, damage: 1, push: 1, wet: true };
  const center: FanLane = { ...side };
  let innerAngles: readonly number[] | undefined;
  const shape: Shapes = { fan: (lane) => (lane === 0 ? center : side) };
  return {
    pattern(ctx, _frame, shot) {
      center.scrub = ctx.rules.mechanic.M09.scrub;
      shot.angles = innerAngles ??= shot.angles.slice(0, 3);
      shot.shapes = shape;
    },
  };
}

function waistShape(waist: NonNullable<Shapes['waist']>): Shapes {
  return {
    waist,
    radius(distance) {
      const outside = Math.max(0, 3 - distance, distance - 5);
      const f = Math.min(1, outside / waist.blend);
      const smooth = f * f * (3 - 2 * f);
      return orbitRadius(distance) * (waist.inner + (waist.outer - waist.inner) * smooth);
    },
  };
}

function waistRing(): Mechanic {
  let shape: Shapes | undefined;
  return {
    pattern(ctx, _frame, shot) {
      const tune = ctx.rules.mechanic.M10;
      if (shape?.waist !== tune) shape = waistShape(tune);
      shot.shapes = shape;
    },
  };
}

function governor(): Mechanic {
  const phaseStep = ROTOR.speed / 60;
  let phase = 0;
  let remaining = 0;
  // |cos(3*pitch - phase)| has two maxima per revolution.
  let next = (3 * ROTOR.pitch) % Math.PI;
  return {
    pattern(ctx, _frame, shot) {
      const { reach, pause } = ctx.rules.mechanic.M11;
      shot.reach *= reach;
      if (remaining > 0) remaining--;
      else if (phase + phaseStep >= next) {
        phase = next;
        remaining = pause - 1;
        next += Math.PI;
      } else phase += phaseStep;
      shot.rotorPhase = phase % turn;
    },
  };
}

function flywheel(): Mechanic {
  const phaseStep = ROTOR.speed / 60;
  let phase = 0;
  let direction = 1;
  let glideTicks = 0;
  return {
    pattern(ctx, _frame, shot) {
      const { interval, walking } = ctx.rules.mechanic.M12;
      const { gliding, dashTime } = ctx.player;
      phase = (phase + direction * phaseStep + turn) % turn;
      shot.rotorPhase = phase;
      if (dashTime > 0) return;
      if (!gliding) shot.damage *= walking;
      else if (++glideTicks >= interval) {
        direction *= -1;
        glideTicks = 0;
      }
    },
  };
}

function factor(name: string, value: number) {
  return knob(name, '×', value, 0, 3, 0.05, 'live');
}

export const entries = {
  M07: {
    label: t('Dustpan', 'Совок'),
    description: t(
      'Side jets draw lighter bots to the center. Forward shove is halved.',
      'Боковые струи сводят лёгких ботов к центру. Толчок вперёд вдвое слабее.',
    ),
    tuning: {
      forward: factor(t('Forward shove', 'Толчок вперёд'), 0.5),
      inward: factor(t('Inward pull', 'Тяга к центру'), 1),
    },
    behavior: {
      create: (): Mechanic => ({
        pattern(_ctx, _frame, shot) {
          shot.shapes = dustpan;
        },
      }),
    },
  },
  M08: {
    label: t('Storm Grate', 'Ливнёвка'),
    description: t(
      'Outer jets reach 40% farther but only wet bots. The middle three deal damage without wetting.',
      'Крайние струи бьют на 40% дальше, но лишь смачивают ботов. Три средние наносят урон, не смачивая.',
    ),
    tuning: { reach: knob(t('Outer reach', 'Дальность крайних струй'), '×', 1.4, 1, 3, 0.05) },
    behavior: { create: stormGrate },
  },
  M09: {
    label: t('Squeegee', 'Скребок'),
    description: t(
      'Three jets. The center stops at sludge and scrubs one tile at double speed.',
      'Три струи. Средняя останавливается на грязи и отмывает одну клетку вдвое быстрее.',
    ),
    tuning: { scrub: knob(t('Scrub rate', 'Скорость очистки'), '×', 2, 0.1, 6, 0.1, 'live') },
    behavior: { create: squeegee },
  },
  M10: {
    label: t('Waist Ring', 'Перехват'),
    description: t(
      'Spirals tighten to half radius at 3–5 tiles for more pressure, widening 40% elsewhere.',
      'На расстоянии 3–5 клеток радиус спирали вдвое меньше, а напор сильнее. На других дистанциях радиус на 40% больше.',
    ),
    tuning: {
      inner: factor(t('Middle radius', 'Радиус в середине'), 0.5),
      outer: factor(t('Outside radius', 'Радиус по краям'), 1.4),
      blend: knob(t('Transition length', 'Длина перехода'), 'tiles', 0.5, 0.1, 2, 0.1),
    },
    behavior: { create: waistRing },
  },
  M11: {
    label: t('Governor', 'Регулятор'),
    description: t(
      'Strands pause for 12 ticks at maximum separation three tiles out. Reach drops 20%.',
      'В трёх клетках от сопла струи расходятся до предела и замирают на 12 тактов. Дальность меньше на 20%.',
    ),
    tuning: {
      pause: knob(t('Hold at extrema', 'Пауза на пике'), 'ticks', 12, 1, 120),
      reach: factor(t('Reach', 'Дальность'), 0.8),
    },
    behavior: { create: governor },
  },
  M12: {
    label: t('Flywheel', 'Маховик'),
    description: t(
      'Rotation reverses every 15 ticks of Glide. Walking costs 25% damage. Releasing keeps the angle.',
      'При скольжении ротор меняет направление каждые 15 тактов. На ходу без скольжения урон на 25% ниже. При отпускании угол сохраняется.',
    ),
    tuning: {
      interval: knob(t('Reversal interval', 'Период реверса'), 'ticks', 15, 1, 120),
      walking: factor(t('Walking damage', 'Урон на ходу'), 0.75),
    },
    behavior: { create: flywheel },
  },
} satisfies Family<'M07' | 'M08' | 'M09' | 'M10' | 'M11' | 'M12'>;
