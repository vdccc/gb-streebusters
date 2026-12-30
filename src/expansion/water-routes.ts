import { cellAt } from '../grid';
import { t } from '../i18n';
import type { Enemy, Point } from '../model';
import { isSlipstream } from '../movement';
import { knob, type Family, type Frame, type Mechanic } from './behavior';
import { clipSegment } from './contacts';
import type { CombatContext, Device, Footprint } from './contracts';
import type { Coupling } from './receiver';

type Route = 'W10' | 'W11' | 'W12';
type Settings = CombatContext['rules']['mechanic'];
type Hull = Enemy | Coupling | Device;

function launch(cost: number, interval: number, reach: number, damage: number) {
  return {
    cost: knob(t('Launch cost', 'Расход на выстрел'), 'L', cost, 0, 100, 0.1),
    interval: knob(t('Shot interval', 'Интервал выстрелов'), 'ticks', interval, 1),
    reach: knob(t('Range', 'Дальность'), 'tiles', reach, 0.1, 30, 0.1),
    speed: knob(t('Jet speed', 'Скорость струи'), 'tiles/s', 44, 1, 120),
    width: knob(t('Jet radius', 'Радиус струи'), 'tiles', 0.2, 0.01, 2, 0.01),
    damage: knob(t('Damage', 'Урон'), 'HP', damage, 0, 300, 0.1),
  };
}

export const entries = {
  W10: {
    label: t('Slipway', 'Слип'),
    description: t(
      'Paint a wet path to the first hit. Glide along it to save water.',
      'Смочи дорогу до первого попадания. Скользи по следу, чтобы сэкономить воду.',
    ),
    tuning: {
      ...launch(2, 60, 12, 6),
      film: knob(t('Film duration', 'Время действия плёнки'), 'ticks', 120, 1),
      radius: knob(t('Film half-width', 'Полуширина следа'), 'tiles', 0.5, 0.1, 2, 0.1),
    },
    behavior: { create: slipway },
  },
  W11: {
    label: t('Drawstring', 'Стяжка'),
    description: t(
      'Tag two different bots. The hose cuts the first bot to cross it. Cover or distance snaps it.',
      'Пометь двух разных ботов. Шланг ударит первого, кто его пересечёт. Преграды и натяжение рвут шланг.',
    ),
    tuning: {
      ...launch(4, 18, 4, 18),
      window: knob(t('Tag window', 'Срок метки'), 'ticks', 60, 1),
      duration: knob(t('Hose duration', 'Срок действия шланга'), 'ticks', 48, 1),
      separation: knob(t('Breaking distance', 'Длина до разрыва'), 'tiles', 6, 0.1, 30, 0.1),
    },
    behavior: { create: drawstring },
  },
  W12: {
    label: t('Rebate Reel', 'Возвратная катушка'),
    description: t(
      'Damage a bot or open coupling, then catch the water pouch flying back. Cover spills it.',
      'Повреди бота или открытую муфту и подбери отлетевший назад пакет воды. О преграду пакет разобьётся.',
    ),
    tuning: {
      ...launch(10, 48, 5, 18),
      refund: knob(t('Pouch capacity', 'Объём пакета'), 'L', 4, 0, 100, 0.1),
      back: knob(t('Return distance', 'Дальность отскока'), 'tiles', 2, 0, 10, 0.1),
      lifetime: knob(t('Collection window', 'Срок сбора'), 'ticks', 60, 1),
      pickup: knob(t('Collection radius', 'Радиус сбора'), 'tiles', 0.5, 0.1, 2, 0.1),
    },
    behavior: { create: rebateReel },
  },
} satisfies Family<Route>;

interface Round<I extends Route> extends Point {
  id: number;
  origin: Point;
  dx: number;
  dz: number;
  remaining: number;
  paid: number;
  rules: Settings[I];
}

function entry(shot: Round<Route>, target: Hull, radius: number) {
  const x = target.x - shot.x,
    z = target.z - shot.z;
  const along = x * shot.dx + z * shot.dz;
  const square = radius * radius - (x * shot.dz - z * shot.dx) ** 2;
  if (square < 0) return Infinity;
  const offset = Math.sqrt(square);
  return along + offset < 0 ? Infinity : Math.max(0, along - offset);
}

function advance(ctx: CombatContext, shot: Round<Route>) {
  const { width, speed } = shot.rules;
  const step = Math.min(shot.remaining, speed / 60);
  const to = { x: shot.x + shot.dx * (step + 1e-8), z: shot.z + shot.dz * (step + 1e-8) };
  const stop = ctx.clip(shot, to, width, (step * 60) / speed);
  let nearest = stop;
  let target: Hull | undefined;
  for (const unit of ctx.units) {
    if (unit.hp <= 0) continue;
    const at = entry(shot, unit, ctx.rules.enemy[unit.kind].radius + width);
    if (at > step || at >= stop || at > nearest || (at === nearest && target && target.id < unit.id))
      continue;
    nearest = at;
    target = unit;
  }
  for (const device of ctx.devices) {
    if (device.hp <= 0 || device.remaining <= 0) continue;
    const at = entry(shot, device, device.radius + width);
    if (at > step || at >= stop || at > nearest || (at === nearest && target && target.id < device.id))
      continue;
    nearest = at;
    target = device;
  }
  const face = ctx.game.receiver?.active;
  if (face) {
    const at = entry(shot, face, face.radius + width);
    if (at <= step && at < nearest) {
      nearest = at;
      target = face;
    }
  }
  const traveled = Math.min(step, nearest);
  shot.x += shot.dx * traveled;
  shot.z += shot.dz * traveled;
  shot.remaining = nearest <= step ? 0 : shot.remaining - traveled;
  return target;
}

function launcher<I extends Route>(
  source: I,
  land: (ctx: CombatContext, shot: Round<I>, target: Hull) => void,
  trail?: (ctx: CombatContext, shot: Round<I>, from: Point) => void,
) {
  const shots: Round<I>[] = [];
  let next = 0,
    serial = 0;
  function fire(ctx: CombatContext, frame: Frame, locked = false) {
    if (!locked && frame.selected && frame.held && ctx.tick >= next) {
      const rules = ctx.rules.mechanic[source];
      const paid = rules.cost * (1 - 0.12 * ctx.game.levels.recycle);
      if (ctx.spend(paid, source)) {
        const { x, z } = ctx.player;
        frame.paid = true;
        next = ctx.tick + rules.interval;
        shots.push({
          id: ++serial,
          x,
          z,
          origin: { x, z },
          dx: frame.aim.x,
          dz: frame.aim.z,
          remaining: rules.reach,
          paid,
          rules,
        });
        ctx.signal('spray', ctx.player);
      }
    }
    let keep = 0;
    for (const shot of shots) {
      const from = { x: shot.x, z: shot.z };
      const target = advance(ctx, shot);
      if (trail) trail(ctx, shot, from);
      else
        ctx.effect({
          ...from,
          id: shot.id,
          source,
          shape: 'line',
          end: { x: shot.x, z: shot.z },
          radius: shot.rules.width,
          remaining: 1,
          duration: 1,
        });
      if (target) land(ctx, shot, target);
      if (shot.remaining > 1e-8) shots[keep++] = shot;
    }
    shots.length = keep;
  }
  function reset() {
    shots.length = 0;
    next = serial = 0;
  }
  return { fire, reset };
}

function separation(x: number, z: number, dx: number, dz: number) {
  const square = dx * dx + dz * dz;
  const t = square ? Math.max(0, Math.min(1, (x * dx + z * dz) / square)) : 0;
  return Math.hypot(x - t * dx, z - t * dz);
}

function slipway(): Mechanic {
  const road: (Footprint & { lastTick: number })[] = [];
  const spray = launcher(
    'W10',
    (ctx, shot, target) => ctx.hit(target, shot.rules.damage, 'W10', 0, shot.origin, true),
    (ctx, shot, from) => {
      const { film, radius } = shot.rules;
      const mark: Footprint & { lastTick: number } = {
        ...from,
        id: shot.id,
        source: 'W10',
        shape: 'line',
        end: { x: shot.x, z: shot.z },
        radius,
        remaining: film,
        duration: film,
        lastTick: ctx.tick + film,
      };
      road.push(mark);
      ctx.effect(mark);
    },
  );
  let enabled = false;
  return {
    fire: spray.fire,
    preMove(ctx) {
      const { x, z } = ctx.player;
      const tile = ctx.game.map.tiles[cellAt(x, z)];
      const dry = !tile.solid && !tile.claimed && !isSlipstream(tile);
      enabled = false;
      let keep = 0;
      for (const strip of road) {
        if (strip.lastTick < ctx.tick) continue;
        road[keep++] = strip;
        if (enabled || !dry) continue;
        if (
          separation(x - strip.x, z - strip.z, strip.end.x - strip.x, strip.end.z - strip.z) <=
          strip.radius
        )
          enabled = true;
      }
      road.length = keep;
      ctx.modifiers.film = enabled;
    },
    postMove(ctx) {
      if (enabled && ctx.player.thrusting)
        ctx.observe?.emit('W10', 'mech', { kind: 'status', status: 'film-glide', duration: 1 });
    },
    endWave() {
      road.length = 0;
      spray.reset();
    },
  };
}

interface Wire {
  a: Enemy;
  b: Enemy;
  until: number;
  shot: Round<'W11'>;
}

// Move to the candidate's reference frame. Neither end can close the gap
// faster than the faster relative endpoint, even when the hose rotates.
function crossing(wire: Wire, unit: Enemy, previous: Map<number, Point>, radius: number) {
  const { a, b } = wire;
  const start = previous.get(unit.id);
  if (!start)
    return separation(unit.x - a.x, unit.z - a.z, b.x - a.x, b.z - a.z) <= radius ? 1 : Infinity;
  const left = previous.get(a.id)!,
    right = previous.get(b.id)!;
  const ax = left.x - start.x,
    az = left.z - start.z,
    bx = right.x - start.x,
    bz = right.z - start.z;
  const vx = a.x - unit.x - ax,
    vz = a.z - unit.z - az,
    wx = b.x - unit.x - bx,
    wz = b.z - unit.z - bz;
  const speed = Math.max(Math.hypot(vx, vz), Math.hypot(wx, wz));
  let f = 0;
  while (f <= 1) {
    const x = ax + f * vx,
      z = az + f * vz;
    const gap = separation(-x, -z, bx + f * wx - x, bz + f * wz - z) - radius;
    if (gap <= 1e-6) return f;
    if (!speed) break;
    f += gap / speed;
  }
  return Infinity;
}

function firstCrossing(ctx: CombatContext, wire: Wire, previous: Map<number, Point>) {
  let best = Infinity,
    first: Enemy | undefined;
  for (const unit of ctx.units) {
    if (unit === wire.a || unit === wire.b || unit.hp <= 0) continue;
    const time = crossing(
      wire,
      unit,
      previous,
      ctx.rules.enemy[unit.kind].radius + wire.shot.rules.width,
    );
    if (time < best || (time === best && first && unit.id < first.id)) {
      first = unit;
      best = time;
    }
  }
  return first;
}

function drawstring(): Mechanic {
  let tag: Enemy | undefined,
    deadline = 0,
    wire: Wire | undefined;
  const previous = new Map<number, Point>();
  function broken(ctx: CombatContext, w: Wire) {
    const { a, b, shot, until } = w;
    const length = Math.hypot(a.x - b.x, a.z - b.z);
    return (
      ctx.tick >= until ||
      a.hp <= 0 ||
      b.hp <= 0 ||
      length >= shot.rules.separation ||
      ctx.clip(a, b) < length - 1e-8
    );
  }
  function release() {
    wire = undefined;
    previous.clear();
  }
  function remember(ctx: CombatContext) {
    for (const unit of ctx.units) {
      const point = previous.get(unit.id);
      if (point) {
        point.x = unit.x;
        point.z = unit.z;
      } else previous.set(unit.id, { x: unit.x, z: unit.z });
    }
  }
  const spray = launcher('W11', (ctx, shot, target) => {
    if (wire || !('kind' in target) || target === tag) return;
    if (!tag) {
      tag = target;
      deadline = ctx.tick + shot.rules.window;
    } else {
      wire = { a: tag, b: target, until: ctx.tick + shot.rules.duration, shot };
      remember(ctx);
      tag = undefined;
    }
    ctx.signal('latch', target);
  });
  return {
    fire(ctx, frame) {
      if (tag && (tag.hp <= 0 || ctx.tick > deadline)) tag = undefined;
      if (wire && broken(ctx, wire)) release();
      spray.fire(ctx, frame, !!wire);
    },
    settle(ctx) {
      if (tag && tag.hp > 0)
        ctx.effect({
          id: tag.id,
          source: 'W11',
          x: tag.x,
          z: tag.z,
          end: tag,
          shape: 'ring',
          radius: ctx.rules.enemy[tag.kind].radius,
          remaining: 1,
          duration: 1,
          target: tag.id,
        });
      if (!wire) return;
      if (broken(ctx, wire)) return release();
      const { a, b, shot } = wire;
      const victim = firstCrossing(ctx, wire, previous);
      if (victim) {
        ctx.hit(victim, shot.rules.damage, 'W11', 0, a);
        ctx.signal('splash', victim);
        return release();
      }
      ctx.effect({
        id: shot.id,
        source: 'W11',
        x: a.x,
        z: a.z,
        end: b,
        shape: 'line',
        radius: shot.rules.width,
        remaining: 1,
        duration: 1,
        target: b.id,
      });
      remember(ctx);
    },
    endWave() {
      tag = undefined;
      release();
      spray.reset();
    },
  };
}

function rebateReel(): Mechanic {
  const pouches: (Point & { id: number; until: number; liters: number; radius: number })[] = [];
  const spray = launcher('W12', (ctx, shot, target) => {
    const before = target.hp;
    ctx.hit(target, shot.rules.damage, 'W12', 0, shot.origin, true);
    if (target.hp >= before || 'owner' in target) return;
    if (
      'kind' in target &&
      (target.kind === 'permit' || target.kind === 'fund' || target.kind === 'market')
    )
      return;
    const { back, refund, lifetime, pickup } = shot.rules;
    const liters = Math.min(shot.paid, refund);
    if (!liters) return;
    const at = { x: shot.x - shot.dx * back, z: shot.z - shot.dz * back };
    if (ctx.clip(shot, at) < back - 1e-8 || ctx.game.shotBlocked(cellAt(at.x, at.z))) return;
    pouches.push({ ...at, id: shot.id, until: ctx.tick + lifetime, liters, radius: pickup });
    ctx.effect({
      id: shot.id,
      source: 'W12',
      shape: 'line',
      x: shot.x,
      z: shot.z,
      end: at,
      radius: 0.1,
      remaining: 1,
      duration: 1,
    });
    ctx.signal('spring', at);
  });
  return {
    fire: spray.fire,
    settle(ctx) {
      let keep = 0;
      for (const p of pouches) {
        if (
          ctx.tick >= p.until ||
          ctx.game.shotBlocked(cellAt(p.x, p.z)) ||
          clipSegment(p, p, 0, ctx.covers)
        )
          continue;
        if (
          Math.hypot(ctx.player.x - p.x, ctx.player.z - p.z) <= p.radius &&
          ctx.visible(ctx.player, p)
        ) {
          if (ctx.refund(p.liters, 'W12') > 0) ctx.signal('refill', p);
          continue;
        }
        ctx.effect({
          id: p.id,
          source: 'W12',
          shape: 'disk',
          x: p.x,
          z: p.z,
          end: p,
          radius: p.radius,
          remaining: 1,
          duration: 1,
        });
        pouches[keep++] = p;
      }
      pouches.length = keep;
    },
    endWave() {
      pouches.length = 0;
      spray.reset();
    },
  };
}
