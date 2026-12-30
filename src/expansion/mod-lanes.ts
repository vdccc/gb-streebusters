import { t } from '../i18n';
import { knob, type Family, type Mechanic, type Pattern } from './behavior';
import type { CombatContext } from './contracts';

// Active strands are drawn from the actual hose lanes. Mark only the silent ones.
function gap(ctx: CombatContext, shot: Pattern, source: 'M01' | 'M05', index: number) {
  const { x, z } = ctx.player;
  const angle = shot.heading + shot.angles[index];
  const dx = Math.cos(angle),
    dz = Math.sin(angle);
  const end = { x: x + dx * shot.reach, z: z + dz * shot.reach };
  const distance = ctx.clip(ctx.player, end);
  end.x = x + dx * distance;
  end.z = z + dz * distance;
  ctx.effect({
    source,
    id: index,
    shape: 'line',
    x,
    z,
    end,
    radius: shot.width,
    remaining: 1,
    duration: 1,
  });
}

function stitch(): Mechanic {
  let phase = 0;
  return {
    pattern(ctx, _, shot) {
      const { on, off, lead, rear } = ctx.rules.mechanic.M01;
      phase %= on + off;
      shot.gap = phase++ >= on;
      if (shot.gap) return gap(ctx, shot, 'M01', 0);
      shot.damage *= lead;
      shot.pierce = 1;
      shot.secondaryScale = rear;
    },
    endWave() {
      phase = 0;
    },
  };
}

function sightGlass(): Mechanic {
  let hull: string | number | undefined;
  let contacts = 0;
  let touched = false;
  function reset() {
    contacts = 0;
    hull = undefined;
    touched = false;
  }
  return {
    pattern(ctx, _, shot) {
      const { focus, width, shove } = ctx.rules.mechanic.M02;
      shot.push *= shove;
      if (contacts < focus) return;
      shot.width *= width;
      shot.spread *= width;
    },
    contact(ctx, poolId) {
      const { focus, power } = ctx.rules.mechanic.M02;
      if (poolId !== hull) {
        hull = poolId;
        contacts = 0;
      }
      touched = true;
      return contacts++ >= focus ? power : 1;
    },
    settle(_, frame) {
      if (!touched || !frame.held || !frame.selected) reset();
      touched = false;
    },
    endWave: reset,
  };
}

function pilotHole(): Mechanic {
  return {
    pattern(ctx, _, shot) {
      const { abrasion, power } = ctx.rules.mechanic.M03;
      shot.propDamage *= abrasion;
      shot.damage *= power;
    },
  };
}

function crossroads(): Mechanic {
  return {
    pattern(ctx, _, shot) {
      shot.bendAt = ctx.rules.mechanic.M04.bend;
    },
  };
}

// Trident's stock lane order is centre, left, right.
const sequence = [1, 0, 2];
function ratchet(): Mechanic {
  let phase = 0;
  const active = [0];
  return {
    pattern(ctx, _, shot) {
      const { beat, shove } = ctx.rules.mechanic.M05;
      phase %= 3 * beat;
      const index = sequence[Math.floor(phase++ / beat)];
      for (let i = 0; i < 3; i++) if (i !== index) gap(ctx, shot, 'M05', i);
      active[0] = shot.angles[index];
      shot.angles = active;
      shot.push *= shove;
    },
    endWave() {
      phase = 0;
    },
  };
}

function tailpipe(): Mechanic {
  const angles = [0, 0, Math.PI];
  return {
    pattern(ctx, _, shot) {
      angles[0] = shot.angles[0];
      angles[1] = shot.angles[1];
      shot.angles = angles;
      shot.rearScale = ctx.rules.mechanic.M06.reach;
    },
  };
}

export const entries = {
  M01: {
    label: t('Needle Stitch', 'Стежок'),
    description: t(
      'Spray for 12 ticks, then spend six in a gap. Hit two bots for 120% and 75%; only the first gets abrasion.',
      '12 тактов струи, затем 6 тактов паузы с расходом воды. Урон по двум ботам: 120% и 75%. Абразив действует только на первого.',
    ),
    tuning: {
      on: knob(t('Spray', 'Струя'), 'ticks', 12, 1, 120),
      off: knob(t('Paid gap', 'Пауза с расходом воды'), 'ticks', 6, 0, 120),
      lead: knob(t('Lead damage', 'Урон по первому'), '×', 1.2, 0, 3, 0.05),
      rear: knob(t('Second damage', 'Урон по второму'), '×', 0.75, 0, 3, 0.05),
    },
    behavior: { create: stitch },
  },
  M02: {
    label: t('Sight Glass', 'Прицел'),
    description: t(
      'Hold one hull for 24 ticks to halve jet width and deal 30% more damage. A miss or release breaks focus. Always half shove.',
      'Удерживай струю на одной цели 24 такта: струя станет вдвое уже, а урон вырастет на 30%. Промах или отпускание сбивает прицел. Толчок всегда вдвое слабее.',
    ),
    tuning: {
      focus: knob(t('Contacts to focus', 'Тактов до фокусировки'), 'ticks', 24, 1, 180),
      power: knob(t('Focused damage', 'Урон в фокусе'), '×', 1.3, 0, 3, 0.05),
      width: knob(t('Focused width', 'Ширина в фокусе'), '×', 0.5, 0.05, 2, 0.05),
      shove: knob(t('Shove', 'Толчок'), '×', 0.5, 0, 3, 0.05),
    },
    behavior: { create: sightGlass },
  },
  M03: {
    label: t('Pilot Hole', 'Сверло'),
    description: t(
      'Double damage to breakable scenery. The breaking jet stops there. Deal 15% less damage to bots.',
      'Двойной урон по разрушаемым предметам. Струя пройдёт дальше только на следующем такте. Урон по ботам ниже на 15%.',
    ),
    tuning: {
      abrasion: knob(t('Scenery damage', 'Урон по предметам'), '×', 2, 0, 5, 0.05),
      power: knob(t('Bot damage', 'Урон по ботам'), '×', 0.85, 0, 3, 0.05),
    },
    behavior: { create: pilotHole },
  },
  M04: {
    label: t('Crossroads', 'Перекрёсток'),
    description: t(
      'Side jets turn inward at two tiles and cross at four. One hit per hull, less coverage on the flanks.',
      'Боковые струи поворачивают внутрь через две клетки и пересекаются через четыре. Одна цель получает один удар. Фланги прикрыты хуже.',
    ),
    tuning: { bend: knob(t('Bend depth', 'До поворота'), 'tiles', 2, 0.5, 5, 0.1) },
    behavior: { create: crossroads },
  },
  M05: {
    label: t('Ratchet', 'Трещотка'),
    description: t(
      'Fire left, centre, then right for eight ticks each. Double shove, normal damage. Silent lanes still cost water.',
      'Левая, средняя и правая струи работают по очереди по восемь тактов. Двойной толчок, обычные урон и расход воды.',
    ),
    tuning: {
      beat: knob(t('Ticks per jet', 'Тактов на струю'), 'ticks', 8, 1, 120),
      shove: knob(t('Shove', 'Толчок'), '×', 2, 0, 5, 0.05),
    },
    behavior: { create: ratchet },
  },
  M06: {
    label: t('Tailpipe', 'Выхлоп'),
    description: t(
      'The right jet points back at half range. Shove one pursuer without damage or Rust.',
      'Правая струя бьёт назад на половину дальности. Отталкивает одного преследователя без урона и ржавчины.',
    ),
    tuning: { reach: knob(t('Rear reach', 'Дальность назад'), '×', 0.5, 0.05, 1, 0.05) },
    behavior: { create: tailpipe },
  },
} satisfies Family<'M01' | 'M02' | 'M03' | 'M04' | 'M05' | 'M06'>;
