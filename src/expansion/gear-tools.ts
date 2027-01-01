import { impulse, projectileMass } from '../flight';
import { cellAt } from '../grid';
import { t } from '../i18n';
import type { Enemy, Point } from '../model';
import { knob, type Family, type Frame, type Mechanic } from './behavior';
import type { CombatContext, Footprint } from './contracts';
import { sweepWater } from './water-flight';

type CartId = 'G11' | 'G17' | 'G18';
type Tool = 'G11' | 'G12' | 'G13' | 'G14';

function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function ranked(rank: number, values: { first: number; second: number; third: number }) {
  return rank === 1 ? values.first : rank === 2 ? values.second : values.third;
}

function readyAt(ctx: CombatContext, ticks: number) {
  return ctx.tick + Math.ceil(ticks / (1 + 0.12 * ctx.game.survivors.rank.coil));
}

function mark(
  ctx: CombatContext,
  source: Tool | 'G17' | 'G18',
  at: Point,
  end: Point,
  duration: number,
  radius: number,
  target?: number,
): Footprint {
  const cue: Footprint = {
    source,
    id: ctx.tick,
    x: at.x,
    z: at.z,
    end: { x: end.x, z: end.z },
    shape: at === end ? 'ring' : 'line',
    radius,
    remaining: duration,
    duration,
    target,
  };
  ctx.effect(cue);
  return cue;
}

function heading(before: Point, after: Point, frame: Frame) {
  let x = after.x - before.x,
    z = after.z - before.z;
  if (!x && !z) ({ x, z } = frame.input);
  const length = Math.hypot(x, z);
  return length ? { x: x / length, z: z / length } : { x: frame.aim.x, z: frame.aim.z };
}

/** A fork changes the destination of the same deposit, never the visit or debit. */
export function cart(
  id: CartId = 'G11',
  departure?: (ctx: CombatContext, position: Point, heading: Point) => boolean,
  roll?: (ctx: CombatContext, position: Point) => boolean,
): Mechanic {
  const before = { x: 0, z: 0 };
  let tap: Point | undefined;
  let drawn = 0,
    ready = 0;
  let active:
    | {
        cue: Footprint;
        position: Point;
        origin: Point;
        expires: number;
        stock: number;
        leave: number;
        armed: boolean;
        moving: boolean;
      }
    | undefined;

  function discard(ctx: CombatContext, collect = false) {
    if (!active) return;
    const { stock, cue } = active;
    active = undefined;
    cue.remaining = 0;
    ctx.observe?.resource(id, 'cart', stock, 0, 'cart');
    if (collect) {
      ctx.refund(stock, id);
      ctx.signal('hoist', cue);
    } else
      ctx.observe?.emit(id, 'cart', {
        kind: 'action',
        result: 'cancelled',
        reason: 'expired',
        cost: stock,
      });
  }

  function update(ctx: CombatContext) {
    if (!active) return;
    if (ctx.tick >= active.expires) return discard(ctx);
    const { position, origin, cue } = active;
    if (active.moving) active.moving = roll!(ctx, position);
    cue.x = cue.end.x = position.x;
    cue.z = cue.end.z = position.z;
    if (distance(ctx.player, origin) >= active.leave) active.armed = true;
    if (!active.moving && active.armed && distance(ctx.player, position) <= cue.radius)
      discard(ctx, true);
  }

  function park(ctx: CombatContext, frame: Frame, visit: number) {
    const { player } = ctx;
    const rules = ctx.rules.mechanic.G11;
    const stock = ranked(id === 'G11' ? frame.rank : 3, rules);
    if (active || ctx.tick < ready || visit + 1e-8 < rules.draw || player.water <= stock) return;
    const origin = { x: player.x, z: player.z };
    const position = { ...origin };
    ready = readyAt(ctx, rules.recharge);
    const water = player.water;
    player.water -= stock;
    ctx.observe?.resource(id, 'water', water, player.water);
    ctx.observe?.emit(id, 'mech', { kind: 'action', result: 'proc', cost: stock });
    if (departure?.(ctx, position, heading(before, player, frame))) return;
    ctx.observe?.resource(id, 'cart', 0, stock, 'cart');
    const cue = mark(ctx, id, position, position, rules.lifetime, rules.pickup);
    active = {
      cue,
      position,
      origin,
      expires: ctx.tick + rules.lifetime,
      stock,
      leave: rules.leave,
      armed: false,
      moving: !!roll,
    };
    ctx.signal('latch', position);
  }

  return {
    preMove(ctx) {
      before.x = ctx.player.x;
      before.z = ctx.player.z;
    },
    draw(ctx, liters) {
      if (liters <= 0) return;
      const current = ctx.game.closestTap();
      if (!current) return;
      if (tap !== current) drawn = 0;
      tap = current;
      drawn += liters;
    },
    postMove(ctx, frame) {
      update(ctx);
      if (!tap || ctx.game.closestTap() === tap) return;
      const visit = drawn;
      tap = undefined;
      drawn = 0;
      park(ctx, frame, visit);
    },
    endWave(ctx) {
      discard(ctx);
      tap = undefined;
      drawn = ready = 0;
    },
  };
}

function kite(): Mechanic {
  let rank = 1,
    ready = 0;
  let last: Point | undefined;
  let cue: Footprint | undefined;
  function street(ctx: CombatContext) {
    const index = cellAt(ctx.player.x, ctx.player.z);
    const tile = ctx.game.map.tiles[index];
    if (tile && !ctx.game.blocked(index) && (tile.ground === 'road' || tile.ground === 'paving'))
      last = tile;
  }
  return {
    preMove(ctx, frame) {
      rank = frame.rank;
      street(ctx);
    },
    postMove(ctx) {
      street(ctx);
    },
    approach(ctx, unit) {
      if (!last || ctx.tick < ready || unit.hp <= 0 || unit.windup > 0 || unit.roll) return;
      if (unit.kind !== 'clerk' && unit.kind !== 'courier' && unit.kind !== 'sludge') return;
      const rules = ctx.rules.mechanic.G12;
      const { game, player } = ctx;
      const goal = game.map.objectives[game.navigation.target[cellAt(unit.x, unit.z)]];
      if (!goal || goal.hp <= 0 || distance(player, goal) > rules.range) return;
      if ('pursuingPlayer' in unit && unit.pursuingPlayer) {
        const towardGoal =
          (goal.x - unit.x) * (player.x - unit.x) + (goal.z - unit.z) * (player.z - unit.z);
        if (towardGoal <= 0) return;
      }
      if (game.blocked(cellAt(last.x, last.z))) return;
      const status = ctx.status(unit);
      if (status.attacking || (status.lureUntil ?? 0) > ctx.tick) return;
      const duration = ranked(rank, rules);
      status.lure = { x: last.x, z: last.z };
      status.lureUntil = ctx.tick + duration;
      ready = readyAt(ctx, rules.recharge);
      cue = mark(ctx, 'G12', unit, last, duration, 0.2, unit.id);
      ctx.observe?.emit('G12', unit.id, { kind: 'status', status: 'lure', duration });
      ctx.signal('spool', last);
    },
    endWave() {
      if (cue) cue.remaining = 0;
      last = cue = undefined;
      ready = 0;
    },
  };
}

const PLATE_SPEED = 20;
const PLATE_MASS = projectileMass(4, PLATE_SPEED);

interface Plate {
  body: Footprint;
  origin: Point;
  ux: number;
  uz: number;
  remaining: number;
  damage: number;
}

function plate(ctx: CombatContext, unit: Enemy, rank: number): Plate {
  const rules = ctx.rules.mechanic.G13;
  const duration = Math.ceil((60 * rules.reach) / PLATE_SPEED);
  const body = mark(ctx, 'G13', unit, unit, duration + 1, 0.18);
  body.shape = 'disk';
  ctx.signal('clack', unit);
  return {
    body,
    origin: { x: unit.x, z: unit.z },
    ux: Math.sin(unit.facing),
    uz: Math.cos(unit.facing),
    remaining: rules.reach,
    damage: ranked(rank, rules) * (1 + 0.12 * ctx.game.survivors.rank.gate),
  };
}

function advancePlate(ctx: CombatContext, shot: Plate) {
  const { body, ux, uz } = shot;
  const step = PLATE_SPEED / 60;
  const span = Math.min(step, shot.remaining);
  const hit = sweepWater(ctx, body, ux, uz, span, body.radius, span / step);
  body.end.x = body.x;
  body.end.z = body.z;
  body.x = hit.end.x;
  body.z = hit.end.z;
  shot.remaining -= hit.distance;
  if (!hit.target && !hit.blocked && shot.remaining > 1e-8) return true;
  body.remaining = 0;
  if (hit.target) {
    const push = impulse(PLATE_MASS, PLATE_SPEED, 1);
    ctx.hit(hit.target, shot.damage, 'G13', push, shot.origin);
  }
  return false;
}

function press(): Mechanic {
  const plates: Plate[] = [];
  let ready = 0,
    rank = 1;
  return {
    preMove(_ctx, frame) {
      rank = frame.rank;
    },
    wreck(ctx, unit, source) {
      if (ctx.tick < ready || /^G\d\d$/.test(source)) return;
      if (source === 'rotor' || source === 'ring' || source === 'wing' || source === 'echo') return;
      if (source === 'automatic') return;
      const rules = ctx.rules.mechanic.G13;
      if (ctx.rules.enemy[unit.kind].mass < 2 || distance(unit, ctx.player) > rules.range) return;
      ready = readyAt(ctx, rules.recharge);
      plates.push(plate(ctx, unit, rank));
    },
    settle(ctx) {
      let keep = 0;
      for (const shot of plates) if (advancePlate(ctx, shot)) plates[keep++] = shot;
      plates.length = keep;
    },
    endWave() {
      for (const shot of plates) shot.body.remaining = 0;
      plates.length = 0;
      ready = 0;
    },
  };
}

function adjuster(): Mechanic {
  let rank = 1,
    ready = 0,
    claims = 0;
  let pending:
    | { cue: Footprint; index: number; due: number; restore: number; recharge: number }
    | undefined;
  function review(ctx: CombatContext, settle: boolean) {
    if (!pending) return;
    const { cue, index, due, restore, recharge } = pending;
    const lot = ctx.game.map.objectives[index];
    if (lot.hp > 0 && distance(ctx.player, lot) <= cue.radius) {
      if (!settle || ctx.tick < due) return;
      const before = lot.hp;
      if (ctx.heal(lot, restore) > 0) {
        claims++;
        ready = readyAt(ctx, recharge);
        ctx.observe?.resource('G14', 'hp', before, lot.hp, index);
        ctx.signal('build', lot);
      }
    }
    cue.remaining = 0;
    pending = undefined;
  }
  return {
    preMove(_ctx, frame) {
      rank = frame.rank;
    },
    property(ctx, index, loss) {
      const rules = ctx.rules.mechanic.G14;
      if (pending || loss <= 0 || ctx.tick < ready || claims >= rules.limit) return;
      const lot = ctx.game.map.objectives[index];
      if (lot.hp <= 0 || distance(ctx.player, lot) > rules.range) return;
      const cue = mark(ctx, 'G14', lot, lot, rules.delay, rules.range, index);
      const restore = Math.min(loss, ranked(rank, rules));
      pending = { cue, index, due: ctx.tick + rules.delay, restore, recharge: rules.recharge };
    },
    postMove(ctx) {
      review(ctx, false);
    },
    settle(ctx) {
      review(ctx, true);
    },
    endWave() {
      if (pending) pending.cue.remaining = 0;
      pending = undefined;
      claims = ready = 0;
    },
  };
}

function ranks(unit: string, first: number, second: number, third: number) {
  return {
    first: knob(t('Rank I', 'Уровень I'), unit, first, 1),
    second: knob(t('Rank II', 'Уровень II'), unit, second, 1),
    third: knob(t('Rank III', 'Уровень III'), unit, third, 1),
  };
}
function recharge(ticks: number) {
  return knob(t('Recharge', 'Перезарядка'), 'ticks', ticks, 1, 3600);
}
function range(tiles: number) {
  return knob(t('Trigger radius', 'Радиус срабатывания'), 'tiles', tiles, 0.5, 20, 0.1);
}

export const entries = {
  G11: {
    label: t('Relief Cart', 'Водовозка'),
    description: t(
      'Draw 40 L at one tap. On departure, park 12/18/24 L for 10 s. Move 3 tiles away and return to collect it. Recharges in 12 s.',
      'Набери 40 л у одного крана. При отъезде оставь 12/18/24 л на 10 с. Отъедь на 3 клетки и вернись за водой. Перезарядка — 12 с.',
    ),
    tuning: {
      ...ranks('L', 12, 18, 24),
      recharge: recharge(720),
      draw: knob(t('Minimum draw', 'Минимальный набор'), 'L', 40, 1),
      lifetime: knob(t('Cart lifetime', 'Срок хранения'), 'ticks', 600, 1, 3600),
      leave: knob(t('Departure distance', 'Расстояние отъезда'), 'tiles', 3, 1, 20, 0.1),
      pickup: knob(t('Pickup radius', 'Радиус сбора'), 'tiles', 0.5, 0.1, 1, 0.1),
    },
    behavior: { create: () => cart() },
  },
  G12: {
    label: t('Signal Kite', 'Сигнальный змей'),
    description: t(
      'Lure a light approaching a property within 4 tiles to your last clear street tile for 1/1.5/2 s. Does not cancel attacks. Recharges in 7 s.',
      'Если до здания не больше 4 клеток, отвлеки лёгкого бота на 1/1,5/2 с. Он пойдёт к твоей последней свободной клетке на улице. Атаку не прерывает. Перезарядка — 7 с.',
    ),
    tuning: { ...ranks('ticks', 60, 90, 120), recharge: recharge(420), range: range(4) },
    behavior: { create: kite },
  },
  G13: {
    label: t('Wreck Press', 'Пресс для лома'),
    description: t(
      'When a heavy falls within 5 tiles, launch a plate 4 tiles along its heading. The first bot takes 12/18/24 damage. Cover stops it. Recharges in 5 s.',
      'Если тяжёлый бот погиб в радиусе 5 клеток, пластина летит по его курсу на 4 клетки до преграды или первого бота. Урон — 12/18/24. Перезарядка — 5 с.',
    ),
    tuning: {
      ...ranks('HP', 12, 18, 24),
      recharge: recharge(300),
      range: range(5),
      reach: knob(t('Plate reach', 'Дальность пластины'), 'tiles', 4, 0.5, 20, 0.1),
    },
    behavior: { create: press },
  },
  G14: {
    label: t('Claims Adjuster', 'Страховой агент'),
    description: t(
      'Stay within 3 tiles of a damaged property for 2 s to repair up to 4/6/8 HP from that hit. Two claims per wave, 15 s apart.',
      'После удара по зданию оставайся в радиусе 3 клеток ещё 2 с. Верни до 4/6/8 ед. прочности от этого удара. Две выплаты за волну с интервалом 15 с.',
    ),
    tuning: {
      ...ranks('HP', 4, 6, 8),
      recharge: recharge(900),
      range: range(3),
      delay: knob(t('Attendance time', 'Время у здания'), 'ticks', 120, 1),
      limit: knob(t('Claims per wave', 'Выплат за волну'), 'claims', 2, 1, 20, 1, 'reset'),
    },
    behavior: { create: adjuster },
  },
} satisfies Family<Tool>;
