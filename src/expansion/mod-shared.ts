import { cellAt, NO_CELL } from '../grid';
import { t } from '../i18n';
import type { Point } from '../model';
import { knob, type Family, type Mechanic } from './behavior';
import type { CombatContext } from './contracts';

function ring(ctx: CombatContext, source: 'M19' | 'M20' | 'M21', duration: number) {
  const { x, z } = ctx.player;
  ctx.effect({
    id: ctx.slot,
    source,
    x,
    z,
    end: { x, z },
    shape: 'ring',
    radius: 0.85,
    duration,
    remaining: duration,
  });
}

function outrigger(): Mechanic {
  let x: number | undefined;
  let z: number;
  let stationary = 0;
  let moved = false;
  let displaced = false;

  function sample(ctx: CombatContext) {
    const p = ctx.player;
    if (x !== undefined && (x !== p.x || z !== p.z)) {
      moved = displaced = true;
      stationary = 0;
    }
    x = p.x;
    z = p.z;
  }

  return {
    preMove(ctx) {
      displaced = false;
      sample(ctx);
    },
    postMove: sample,
    pattern(ctx, frame, shot) {
      if (!frame.selected) return;
      sample(ctx);
      const rules = ctx.rules.mechanic.M19;
      if (stationary >= rules.braceTicks) shot.reach *= rules.bracedReach;
      else if (moved) shot.reach *= rules.mobileReach;
    },
    settle(ctx, frame) {
      sample(ctx);
      if (displaced || !frame.selected || !frame.paid) return;
      const threshold = ctx.rules.mechanic.M19.braceTicks;
      if (stationary < threshold && ++stationary === threshold) ring(ctx, 'M19', 12);
    },
    endWave() {
      x = undefined;
      moved = false;
      stationary = 0;
    },
  };
}

// The base DDA wets one tile. Sample the wider swath along the same clipped
// chord, including Rotor chords; never widen the hit test or clean extra dirt.
function wetStrip(
  ctx: CombatContext,
  from: Point,
  ux: number,
  uz: number,
  distance: number,
  width: number,
) {
  const dx = ux * distance;
  const dz = uz * distance;
  const half = width / 2;
  const x0 = Math.ceil(from.x + Math.min(dx, 0) - Math.abs(uz) * half - 0.5) + 0.5;
  const z0 = Math.ceil(from.z + Math.min(dz, 0) - Math.abs(ux) * half - 0.5) + 0.5;
  const x1 = from.x + Math.max(dx, 0) + Math.abs(uz) * half;
  const z1 = from.z + Math.max(dz, 0) + Math.abs(ux) * half;
  for (let x = x0; x <= x1; x++) {
    for (let z = z0; z <= z1; z++) {
      const along = (x - from.x) * ux + (z - from.z) * uz;
      const side = (z - from.z) * ux - (x - from.x) * uz;
      if (along < 0 || along >= distance || side < -half || side >= half) continue;
      const index = cellAt(x, z);
      if (index === NO_CELL || ctx.game.blocked(index)) continue;
      const tile = ctx.game.map.tiles[index];
      if (tile.wet < 0.8 && ctx.visible(from, tile)) ctx.game.clean(index, 0);
    }
  }
}

function washdown(): Mechanic {
  let drawn = 0;
  let reserve = 0;
  let width = 0;
  let firingTick = -1;
  return {
    draw(ctx, liters) {
      if (reserve) return;
      drawn += liters;
      const rules = ctx.rules.mechanic.M20;
      if (drawn + 1e-8 < rules.liters) return;
      drawn = 0;
      reserve = rules.duration;
      width = rules.width;
      ring(ctx, 'M20', 18);
    },
    pattern(ctx, frame, shot) {
      if (!frame.selected) return;
      shot.damage *= ctx.rules.mechanic.M20.damage;
      if (!reserve || firingTick === ctx.tick) return;
      firingTick = ctx.tick;
      reserve--;
    },
    wash(ctx, from, ux, uz, distance) {
      if (firingTick === ctx.tick && distance > 0) wetStrip(ctx, from, ux, uz, distance, width);
    },
    endWave() {
      drawn = reserve = 0;
      firingTick = -1;
    },
  };
}

function slipstream(): Mechanic {
  let lastId: number | undefined;
  let lastTick = 0;
  let until = -1;
  let speed = 1;
  let firingTick = -1;
  let walking = false;
  return {
    pattern(ctx, frame, shot) {
      if (!frame.selected) return;
      firingTick = ctx.tick;
      shot.push *= ctx.rules.mechanic.M21.push;
    },
    impact(ctx, hit) {
      if (firingTick !== ctx.tick || hit.paidSlot !== ctx.slot || !hit.direct || hit.secondary) return;
      if (ctx.tick <= until || hit.source !== ctx.player.nozzle) return;
      const rules = ctx.rules.mechanic.M21;
      if (lastId !== undefined && lastId !== hit.target.id && ctx.tick - lastTick < rules.window) {
        lastId = undefined;
        until = ctx.tick + rules.duration;
        speed = rules.speed;
        ring(ctx, 'M21', rules.duration);
        return;
      }
      lastId = hit.target.id;
      lastTick = ctx.tick;
    },
    preMove(ctx, frame) {
      const p = ctx.player;
      const glide = frame.input.glide && p.water > 0 && ctx.rules.ability.glide.enabled;
      if (walking && glide && !p.gliding) {
        const v = p.glideVelocity;
        const tile = ctx.game.map.tiles[cellAt(p.x, p.z)];
        const limit = ctx.rules.player.mech.speed * (tile.claimed ? 0.69 : 1 - tile.dirt * 0.22);
        const magnitude = Math.hypot(v.x, v.z);
        if (magnitude > limit) {
          v.x *= limit / magnitude;
          v.z *= limit / magnitude;
        }
      }
      walking = frame.selected && ctx.tick <= until && !glide && !p.gliding && !p.dashTime;
      if (walking) ctx.modifiers.walk *= speed;
    },
    endWave() {
      lastId = undefined;
      until = firingTick = -1;
      walking = false;
    },
  };
}

export const entries = {
  M19: {
    label: t('Outrigger', 'Выносная опора'),
    description: t(
      'Fire in place for 30 ticks for 25% more reach. Movement or recoil cuts reach to 80% until braced again.',
      'Стреляй с места 30 тактов, чтобы увеличить дальность на 25%. Сдвиг или отдача сокращают её до 80%, пока опора не встанет снова.',
    ),
    tuning: {
      braceTicks: knob(t('Stationary fire', 'Огонь с места'), 'ticks', 30, 1),
      bracedReach: knob(t('Braced reach', 'Дальность с опорой'), '×', 1.25, 1, 3, 0.05),
      mobileReach: knob(t('Moving reach', 'Дальность в движении'), '×', 0.8, 0.1, 1, 0.05),
    },
    behavior: { create: outrigger },
  },
  M20: {
    label: t('Washdown', 'Промывка'),
    description: t(
      'Draw 40 L at a tap to wet twice the road width for 60 firing ticks. One reserve. Direct damage −20%.',
      'Набери 40 л из крана: струя мочит вдвое более широкую полосу дороги на 60 тактов стрельбы. Один заряд. Прямой урон −20%.',
    ),
    tuning: {
      liters: knob(t('Tap draw', 'Вода из крана'), 'L', 40, 1),
      duration: knob(t('Widened spray', 'Широкая струя'), 'ticks', 60, 1),
      width: knob(t('Wet strip', 'Мокрая полоса'), 'tiles', 2, 1, 6),
      damage: knob(t('Direct damage', 'Прямой урон'), '×', 0.8, 0, 2, 0.05, 'live'),
    },
    behavior: { create: washdown },
  },
  M21: {
    label: t('Slipstream', 'Попутный поток'),
    description: t(
      'Hit two different bots in 30 ticks to walk 15% faster for 36 ticks. No refresh or Glide bonus. Shove −30%.',
      'Попади по двум разным ботам за 30 тактов: шаг ускорится на 15% на 36 тактов. Повторные попадания не продлевают эффект. Скольжение не ускоряется. Толчок −30%.',
    ),
    tuning: {
      window: knob(t('Hit window', 'Срок между попаданиями'), 'ticks', 30, 1),
      duration: knob(t('Faster walking', 'Ускоренный шаг'), 'ticks', 36, 1),
      speed: knob(t('Walking speed', 'Скорость шага'), '×', 1.15, 1, 2, 0.05),
      push: knob(t('Direct shove', 'Прямой толчок'), '×', 0.7, 0, 2, 0.05),
    },
    behavior: { create: slipstream },
  },
} satisfies Family<'M19' | 'M20' | 'M21'>;
