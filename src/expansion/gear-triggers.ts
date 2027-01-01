import { hullEntry } from '../grid';
import { t } from '../i18n';
import type { Enemy } from '../model';
import { knob, type Family, type Mechanic } from './behavior';
import type { CombatContext, Footprint } from './contracts';

function towTarget(ctx: CombatContext, survivors: readonly Enemy[]) {
  const p = ctx.player;
  let nearest: Enemy | undefined;
  let best = Infinity;
  for (const unit of survivors) {
    if (unit.hp <= 0 || unit.roller) continue;
    if (unit.kind !== 'clerk' && unit.kind !== 'courier' && unit.kind !== 'sludge') continue;
    const distance = Math.hypot(unit.x - p.x, unit.z - p.z);
    if (distance > best || (distance === best && nearest && unit.id > nearest.id)) continue;
    if (!ctx.visible(p, unit)) continue;
    nearest = unit;
    best = distance;
  }
  return nearest;
}

function tow(ctx: CombatContext, target: Enemy) {
  const p = ctx.player;
  const dx = p.x - target.x;
  const dz = p.z - target.z;
  const distance = Math.hypot(dx, dz);
  const radius = ctx.rules.enemy[target.kind].radius;
  const travel = Math.min(ctx.rules.mechanic.G01.distance, distance - radius - 0.25);
  const start = { x: target.x, z: target.z };
  // Slide only checks its destination. Keep the entire hull clear, even at a corner.
  const steps = Math.ceil(travel / 0.1);
  for (let i = 1; i <= steps; i++) {
    const fraction = (travel * i) / (steps * distance);
    const x = start.x + dx * fraction;
    const z = start.z + dz * fraction;
    ctx.move(target, x - target.x, z - target.z, radius);
    if (Math.abs(x - target.x) + Math.abs(z - target.z) > 1e-8) break;
  }
  ctx.effect({
    ...start,
    source: 'G01',
    id: target.id,
    target: target.id,
    shape: 'line',
    end: { x: target.x, z: target.z },
    radius,
    duration: 24,
    remaining: 24,
  });
  ctx.signal('spool', target);
}

function towSpool(): Mechanic {
  return {
    afterPulse(ctx, survivors, push) {
      const target = towTarget(ctx, survivors);
      for (const unit of survivors) if (unit !== target && unit.hp > 0) push(unit);
      if (target) tow(ctx, target);
    },
  };
}

function crossThread(): Mechanic {
  const last = new Map<number, { slot: number; until: number }>();
  let ready = 0;
  return {
    impact(ctx, hit) {
      const slot = hit.paidSlot;
      if (slot === undefined || !hit.direct || hit.secondary || hit.damage <= 0 || hit.target.hp <= 0)
        return;
      const target = hit.target;
      const rule = ctx.rules.mechanic.G02;
      const previous = last.get(target.id);
      if (!previous) {
        last.set(target.id, { slot, until: ctx.tick + rule.window });
        return;
      }
      const paired = previous.slot !== slot && previous.until >= ctx.tick;
      previous.slot = slot;
      previous.until = ctx.tick + rule.window;
      if (!paired || ctx.tick < ready) return;
      ready = ctx.tick + rule.cooldown;
      hit.damage += rule.damage;
      ctx.effect({
        source: 'G02',
        id: target.id,
        target: target.id,
        shape: 'ring',
        x: target.x,
        z: target.z,
        end: { x: target.x, z: target.z },
        radius: ctx.rules.enemy[target.kind].radius,
        duration: 18,
        remaining: 18,
      });
      ctx.signal('clack', target);
    },
    wreck(_, unit) {
      last.delete(unit.id);
    },
    endWave() {
      last.clear();
      ready = 0;
    },
  };
}

function fourthStroke(): Mechanic {
  let casts = 0;
  const trays: (Footprint & { until: number; liters: number })[] = [];
  return {
    ability(ctx) {
      const rule = ctx.rules.mechanic.G03;
      if (++casts < rule.casts) return;
      casts = 0;
      const { x, z } = ctx.player;
      const tray = {
        x,
        z,
        end: { x, z },
        source: 'G03',
        shape: 'disk',
        id: ctx.tick,
        radius: rule.radius,
        duration: rule.duration,
        remaining: rule.duration,
        until: ctx.tick + rule.duration,
        liters: rule.liters,
      } as const;
      trays.push(tray);
      ctx.effect(tray);
      ctx.signal('latch', tray);
    },
    intercept(ctx, bolt) {
      if (bolt.returned) return false;
      for (const tray of trays) {
        if (ctx.tick >= tray.until || !tray.remaining) continue;
        const entry = hullEntry(tray.x - bolt.x, tray.z - bolt.z, bolt.dx, bolt.dz, tray.radius);
        if (entry > (bolt.travel ?? 0)) continue;
        tray.remaining = 0;
        ctx.refund(tray.liters, 'G03');
        ctx.signal('splash', { x: bolt.x + bolt.dx * entry, z: bolt.z + bolt.dz * entry });
        return true;
      }
      return false;
    },
    settle(ctx) {
      while (trays.length && (trays[0].remaining <= 0 || trays[0].until <= ctx.tick)) trays.shift();
    },
    endWave() {
      trays.length = 0;
      casts = 0;
    },
  };
}

function routeBook(): Mechanic {
  let x = 0;
  let z = 0;
  let first = -Infinity;
  let last = -Infinity;
  let boost = 1;
  let remaining = 0;
  return {
    pickup(ctx, drop) {
      if (drop.kind !== 'xp') return;
      const origin = drop.origin ?? drop;
      const rule = ctx.rules.mechanic.G04;
      const spaced = Math.hypot(origin.x - x, origin.z - z) >= rule.spacing;
      x = origin.x;
      z = origin.z;
      // A late third pickup can still be the second pickup of a newer route.
      const payout = spaced && ctx.tick - first <= rule.window;
      first = spaced ? last : -Infinity;
      last = ctx.tick;
      if (!payout) return;
      first = last = -Infinity;
      remaining = rule.duration;
      boost = 1 + rule.speed / 100;
      ctx.effect({
        source: 'G04',
        id: ctx.tick,
        shape: 'line',
        x,
        z,
        end: { x: ctx.player.x, z: ctx.player.z },
        radius: 0.25,
        duration: rule.duration,
        remaining: rule.duration,
      });
      ctx.signal('wake', ctx.player);
    },
    preMove(ctx) {
      if (remaining <= 0) return;
      ctx.modifiers.walk *= boost;
      remaining--;
    },
    endWave() {
      first = last = -Infinity;
      remaining = 0;
    },
  };
}

export const entries = {
  G01: {
    label: t('Tow Spool', 'Буксирная лебёдка'),
    description: t(
      'Manual Pulse pulls the nearest visible surviving light up to 1.5 tiles instead of pushing it.',
      'Ручной импульс притягивает ближайшего видимого уцелевшего лёгкого бота на 1,5 клетки вместо толчка.',
    ),
    tuning: { distance: knob(t('Tow distance', 'Длина буксировки'), 'tiles', 1.5, 0, 6, 0.1) },
    behavior: { create: towSpool },
  },
  G02: {
    label: t('Cross Thread', 'Перекрёстная резьба'),
    description: t(
      'Land paid hits with both slots on one bot within 1.5 s for 6 extra damage. Recharges in 4 s.',
      'Попадите по одному боту из обоих слотов за 1,5 с: ещё 6 урона. Нужна вода. Перезарядка 4 с.',
    ),
    tuning: {
      window: knob(t('Handoff window', 'Время на смену'), 'ticks', 90, 1),
      damage: knob(t('Extra damage', 'Добавочный урон'), 'HP', 6, 0, 100, 0.5, 'live'),
      cooldown: knob(t('Recharge', 'Перезарядка'), 'ticks', 240, 1, 1800),
    },
    behavior: { create: crossThread },
  },
  G03: {
    label: t('Fourth Stroke', 'Четвёртый такт'),
    description: t(
      'Every fourth paid Pulse or Counterjet leaves a tray for 2 s. Catch one hostile bolt for up to 6 L.',
      'Каждый четвёртый расход воды на импульс или контрструю оставляет поддон на 2 с. Первый вражеский снаряд даёт до 6 л.',
    ),
    tuning: {
      casts: knob(t('Paid casts', 'Платных активаций'), 'casts', 4, 1, 12),
      radius: knob(t('Tray radius', 'Радиус поддона'), 'tiles', 2, 0.1, 6, 0.1),
      duration: knob(t('Tray lifetime', 'Время действия поддона'), 'ticks', 120, 1),
      liters: knob(t('Water recovered', 'Возврат воды'), 'L', 6, 0, 60, 0.5),
    },
    behavior: { create: fourthStroke },
  },
  G04: {
    label: t('Route Book', 'Путевой лист'),
    description: t(
      'Collect three XP drops in 6 s, at least 3 tiles apart in order. Walk 25% faster for 2 s.',
      'За 6 с соберите три бонуса опыта подряд с интервалом от 3 клеток. На 2 с скорость ходьбы вырастет на 25%.',
    ),
    tuning: {
      spacing: knob(t('Drop spacing', 'Расстояние между бонусами'), 'tiles', 3, 0, 12, 0.1),
      window: knob(t('Collection window', 'Время на сбор'), 'ticks', 360, 1, 1800),
      duration: knob(t('Speed duration', 'Длительность ускорения'), 'ticks', 120, 1),
      speed: knob(t('Walking bonus', 'Прибавка к скорости ходьбы'), '%', 25, 0, 100),
    },
    behavior: { create: routeBook },
  },
} satisfies Family<'G01' | 'G02' | 'G03' | 'G04'>;
