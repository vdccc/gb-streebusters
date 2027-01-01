import { impulse } from '../flight';
import { cellAt } from '../grid';
import { t } from '../i18n';
import type { Deployable, Enemy, Objective, Point } from '../model';
import { knob, type Family, type Mechanic } from './behavior';
import type { CombatContext, Footprint } from './contracts';
import type { WaspShot } from '../survivors';
import type { Coupling } from './receiver';
import { cart } from './gear-tools';

export const forkRecipes = {
  G15: [
    ['rotor', 3],
    ['magnet', 1],
  ],
  G16: [
    ['rotor', 3],
    ['gate', 1],
  ],
  G17: [
    ['G11', 3],
    ['bearings', 1],
  ],
  G18: [
    ['G11', 3],
    ['coil', 1],
  ],
} as const;
export const forkGroups = [
  ['wing', 'G15', 'G16'],
  ['G17', 'G18'],
] as const;

function volleySettings() {
  return {
    range: knob(t('Wasp range', 'Дальность осы'), 'tiles', 4.5, 0, 15, 0.1),
    interval: knob(t('Volley interval', 'Пауза между залпами'), 'ticks', 99, 1),
    retry: knob(t('Target search interval', 'Пауза между поисками цели'), 'ticks', 11, 1),
    coil: knob(t('Rate per Coil rank', 'Темп за уровень катушки'), '%', 12, 0, 100),
  };
}

type WaspTarget = Enemy | Coupling;

function nearest(ctx: CombatContext, from: Point, range: number) {
  const face = ctx.game.receiver?.active;
  if (face && Math.hypot(face.x - from.x, face.z - from.z) <= range && ctx.visible(from, face))
    return face;
  let best: Enemy | undefined;
  for (const unit of ctx.units) {
    if (unit.hp <= 0) continue;
    const gap = Math.hypot(unit.x - from.x, unit.z - from.z);
    if (gap > range || (gap === range && best && best.id < unit.id)) continue;
    if (!ctx.visible(from, unit)) continue;
    range = gap;
    best = unit;
  }
  return best;
}

function wasp(
  id: 'G15' | 'G16',
  impact: (ctx: CombatContext, target: WaspTarget, shot: WaspShot) => void,
) {
  const end = { x: 0, z: 0 };
  const combined: WaspTarget[] = [];
  let ready = 0;
  return {
    preMove(ctx: CombatContext) {
      ctx.modifiers.waspDisabled = true;
    },
    settle(ctx: CombatContext) {
      const kit = ctx.game.survivors;
      if (kit.wasps.length) {
        const face = ctx.game.receiver?.active;
        if (face) {
          combined.length = 0;
          combined.push(face, ...ctx.units);
        }
        kit.advanceWasps<WaspTarget>(
          1 / 60,
          face ? combined : ctx.units,
          (target, _, shot) => impact(ctx, target, shot),
          (from, dir, span, radius, fraction) => {
            end.x = from.x + dir.x * (span + 1e-8);
            end.z = from.z + dir.z * (span + 1e-8);
            const wall = ctx.clip(from, end, radius, fraction);
            return wall <= span ? wall : Infinity;
          },
          id,
        );
      }
      if (ctx.tick < ready) return;
      const tuning = ctx.rules.mechanic[id];
      const target = nearest(ctx, kit.drone, tuning.range);
      if (!target) {
        ready = ctx.tick + tuning.retry;
        return;
      }
      ready = ctx.tick + Math.ceil(tuning.interval / (1 + (kit.rank.coil * tuning.coil) / 100));
      const gate = id === 'G15' ? (kit.rank.gate * ctx.rules.mechanic.G15.gate) / 100 : 0;
      kit.launchWasp(target, tuning.range, tuning.damage * (1 + gate), id);
    },
    endWave() {
      combined.length = 0;
      ready = 0;
    },
  };
}

function nightWatch(): Mechanic {
  let post: Objective | undefined;
  let until = 0;
  const station = { x: 0, z: 0 };
  const drone = wasp('G15', (ctx, target, shot) => {
    ctx.hit(target, shot.damage, 'G15', impulse(shot.mass, shot.speed, 1), shot.from);
  });
  return {
    preMove: drone.preMove,
    pickup(ctx, drop) {
      if (drop.kind !== 'xp' || ctx.tick < until) return;
      const { radius, duration } = ctx.rules.mechanic.G15;
      let distance = radius;
      post = undefined;
      for (const lot of ctx.game.map.objectives) {
        if (lot.hp <= 0) continue;
        const gap = Math.hypot(drop.x - lot.x, drop.z - lot.z);
        if (gap > distance || (gap === distance && post)) continue;
        post = lot;
        distance = gap;
      }
      if (!post) return;
      // Guard the pickup frontage, not the solid interior of the building.
      station.x = drop.x;
      station.z = drop.z;
      until = ctx.tick + duration;
      ctx.signal('latch', station);
      ctx.observe?.emit('G15', cellAt(post.x, post.z), {
        kind: 'status',
        status: 'stationed',
        duration,
      });
    },
    settle(ctx) {
      if (post && (post.hp <= 0 || ctx.tick >= until)) post = undefined;
      if (post) {
        Object.assign(ctx.game.survivors.drone, station);
        ctx.effect({
          id: 15,
          source: 'G15',
          shape: 'line',
          ...station,
          end: post,
          radius: 0.1,
          remaining: 1,
          duration: 1,
        });
      }
      drone.settle(ctx);
    },
    endWave() {
      until = 0;
      post = undefined;
      drone.endWave();
    },
  };
}

function spotter(): Mechanic {
  let sight: Footprint | undefined;
  let marked: WaspTarget | undefined;
  let bonus = 0;
  let until = 0;
  function clear(ctx: CombatContext, reason: string) {
    if (!marked) return;
    if (sight) sight.remaining = 0;
    if ('kind' in marked) ctx.status(marked).markedUntil = undefined;
    ctx.observe?.emit('G16', marked.id, {
      kind: 'action',
      result: reason === 'consumed' ? 'proc' : 'cancelled',
      reason,
    });
    marked = undefined;
    sight = undefined;
  }
  const drone = wasp('G16', (ctx, target, shot) => {
    clear(ctx, 'replaced');
    const { duration } = ctx.rules.mechanic.G16;
    marked = target;
    until = ctx.tick + duration;
    bonus = shot.damage;
    if ('kind' in target) {
      ctx.status(target).markedUntil = until;
      ctx.hit(target, 0, 'G16', impulse(shot.mass, shot.speed, 1), shot.from);
    }
    sight = {
      id: 16,
      source: 'G16',
      shape: 'ring',
      x: target.x,
      z: target.z,
      end: target,
      target: target.id,
      radius: 0.65,
      remaining: duration,
      duration,
    };
    ctx.effect(sight);
    ctx.signal('clack', target);
    ctx.observe?.emit('G16', target.id, { kind: 'status', status: 'sight', duration });
  });
  return {
    preMove(ctx) {
      drone.preMove(ctx);
      if (ctx.tick >= until) clear(ctx, 'expired');
      if (marked && !('kind' in marked) && ctx.game.receiver?.active !== marked) clear(ctx, 'closed');
    },
    settle(ctx) {
      if (marked && sight) {
        sight.x = marked.x;
        sight.z = marked.z;
      }
      drone.settle(ctx);
    },
    impact(ctx, hit) {
      if (hit.target !== marked || ctx.tick >= until || hit.target.hp <= 0) return;
      if (hit.paidSlot === undefined || !hit.direct || hit.secondary || hit.damage <= 0) return;
      hit.damage += bonus;
      clear(ctx, 'consumed');
    },
    faceImpact(ctx, face, damage) {
      if (face !== marked || ctx.tick >= until || damage <= 0) return damage;
      clear(ctx, 'consumed');
      return damage + bonus;
    },
    wreck(ctx, unit) {
      if (unit === marked) clear(ctx, 'wreck');
    },
    endWave(ctx) {
      clear(ctx, 'wave');
      drone.endWave();
    },
  };
}

function depot(): Mechanic {
  let left = 0;
  let step = 0;
  const heading = { x: 0, z: 0 };
  const next = { x: 0, z: 0 };
  function depart(ctx: CombatContext, at: Point, direction: Point) {
    const { distance, speed } = ctx.rules.mechanic.G17;
    left = distance;
    step = speed / 60;
    heading.x = direction.x;
    heading.z = direction.z;
    ctx.signal('spool', at);
    return false;
  }
  function roll(ctx: CombatContext, at: Point) {
    if (left <= 0) return false;
    const stride = Math.min(step, left);
    next.x = at.x + heading.x * stride;
    next.z = at.z + heading.z * stride;
    const travel = Math.min(stride, ctx.clip(at, next));
    // Leave the deposit on the accessible side of the blocking face.
    const blocked = travel < stride - 1e-8;
    const moved = blocked ? Math.max(0, travel - 0.001) : travel;
    at.x += heading.x * moved;
    at.z += heading.z * moved;
    left = blocked ? 0 : left - moved;
    if (left > 1e-8) return true;
    left = 0;
    ctx.signal('latch', at);
    return false;
  }
  return cart('G17', depart, roll);
}

function prime(ctx: CombatContext, at: Point) {
  let best: Deployable | undefined;
  let range = ctx.rules.mechanic.G18.range;
  let index = Infinity;
  for (const head of ctx.game.deployables) {
    if (head.kind !== 'sprinkler' || head.hp <= 0 || head.primed) continue;
    const gap = Math.hypot(head.x - at.x, head.z - at.z);
    const cell = cellAt(head.x, head.z);
    if (gap > range || (gap === range && cell >= index) || !ctx.visible(at, head)) continue;
    best = head;
    index = cell;
    range = gap;
  }
  if (!best) return false;
  best.primed = true;
  ctx.signal('relay', best);
  ctx.effect({
    id: 18,
    source: 'G18',
    shape: 'line',
    x: at.x,
    z: at.z,
    end: best,
    radius: 0.15,
    remaining: 18,
    duration: 18,
  });
  ctx.observe?.emit('G18', index, { kind: 'action', result: 'proc', reason: 'prime' });
  return true;
}

export const entries = {
  G15: {
    label: t('Night Watch', 'Ночной дозор'),
    description: t(
      'Collect XP within 3 tiles of a property to post your Wasp there for 5 s. It stays until the watch ends.',
      'Подбери опыт в радиусе 3 клеток от здания. Оса останется на посту на 5 с, даже если ты подберёшь ещё опыт.',
    ),
    tuning: {
      ...volleySettings(),
      radius: knob(t('Posting radius', 'Радиус назначения'), 'tiles', 3, 0, 10, 0.1),
      duration: knob(t('Watch duration', 'Время дежурства'), 'ticks', 300, 1),
      damage: knob(t('Wasp damage', 'Урон осы'), 'HP', 8, 0, 100),
      gate: knob(t('Damage per Gate rank', 'Урон за уровень клапана'), '%', 12, 0, 100),
    },
    behavior: { create: nightWatch },
  },
  G16: {
    label: t('Spotter Wasp', 'Оса-наводчица'),
    description: t(
      'Instead of dealing damage, the Wasp marks one target for 2 s. The next paid direct hose hit spends the mark for 14 extra damage.',
      'Вместо урона оса на 2 с метит одну цель. Первое прямое попадание из шланга с расходом воды снимает метку и наносит ещё 14 урона.',
    ),
    tuning: {
      ...volleySettings(),
      duration: knob(t('Mark duration', 'Время действия метки'), 'ticks', 120, 1),
      damage: knob(t('Marked hit bonus', 'Добавочный урон по метке'), 'HP', 14, 0, 100),
    },
    behavior: { create: spotter },
  },
  G17: {
    label: t('Rolling Depot', 'Передвижной склад'),
    description: t(
      'The 24 L cart rolls 5 tiles along your exit path or stops at cover. Travel 3 tiles from departure and collect it after it stops, within 10 s.',
      'Тележка с 24 л едет 5 клеток вслед за тобой или до преграды. Отойди на 3 клетки от места выезда и забери воду после остановки за 10 с.',
    ),
    tuning: {
      distance: knob(t('Roll distance', 'Путь тележки'), 'tiles', 5, 0, 15, 0.1),
      speed: knob(t('Roll speed', 'Скорость тележки'), 'tiles/s', 6, 1, 30, 0.5),
    },
    behavior: { create: depot },
  },
  G18: {
    label: t('Fire Main', 'Пожарная магистраль'),
    description: t(
      'After drawing 40 L, spend the cart’s 24 L on the nearest visible unprimed sprinkler within 5 tiles. If none qualifies, the cart parks as usual.',
      'Набери 40 л и отойди от крана. Ближайший видимый незаряженный разбрызгиватель в радиусе 5 клеток получит 24 л. Если такого нет, тележка останется у крана.',
    ),
    tuning: { range: knob(t('Priming range', 'Дальность зарядки'), 'tiles', 5, 0, 15, 0.1) },
    behavior: { create: () => cart('G18', prime) },
  },
} satisfies Family<'G15' | 'G16' | 'G17' | 'G18'>;
