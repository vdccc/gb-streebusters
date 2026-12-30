import { cellAt } from '../grid';
import { t } from '../i18n';
import type { Enemy, Point } from '../model';
import { knob, type Family, type Mechanic } from './behavior';
import type { CombatContext, Device, Footprint } from './contracts';
import type { Strip } from './intents';

type Id = 'S01' | 'S02' | 'S03' | 'S04' | 'S05';
const ticks = t('ticks', 'тактов');
const tiles = t('tiles', 'кл.');
const tell = (n: number) => knob(t('Warning', 'Предупреждение'), ticks, n, 1, 180);
const reach = (n: number) => knob(t('Escort range', 'Дальность поддержки'), tiles, n, 0.5, 20, 0.5);
const deviceHP = knob(t('Device health', 'Прочность устройства'), 'HP', 6, 1, 60);
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const point = ({ x, z }: Point) => ({ x, z });

function eligible(ctx: CombatContext, unit: Enemy) {
  return unit.hp > 0 && unit.windup <= 0 && !ctx.status(unit).received;
}

function nearest(ctx: CombatContext, actor: Enemy, range: number, accepts?: (unit: Enemy) => boolean) {
  let chosen: Enemy | undefined;
  for (const light of ctx.lights) {
    if (!eligible(ctx, light) || (accepts && !accepts(light))) continue;
    const gap = distance(actor, light);
    if (gap > range || (gap === range && chosen && light.id > chosen.id)) continue;
    chosen = light;
    range = gap;
  }
  return chosen;
}

class Order {
  private marks: Footprint[] = [];
  private devices: Device[] = [];
  strike = 0;
  end = 0;
  countered = false;
  cleanup?: () => void;
  advance?: () => boolean;

  constructor(
    readonly ctx: CombatContext,
    readonly actor: Enemy,
    readonly source: Id,
  ) {}

  reserve(warning: number, duration: number, strips: Strip[] = []) {
    const { ctx, actor, source } = this;
    const strike = ctx.tick + warning;
    const end = strike + duration;
    if (!ctx.reserve({ actorId: actor.id, kind: source, strike, end, strips })) return false;
    this.strike = strike;
    this.end = end;
    ctx.signal('latch', actor);
    return true;
  }

  mark(from: Point, to: Point, radius: number, until: number, target?: Enemy) {
    const duration = until - this.ctx.tick;
    const mark: Footprint = {
      ...point(from),
      end: point(to),
      radius,
      duration,
      remaining: duration,
      shape: from === to ? 'ring' : 'line',
      source: this.source,
      id: this.actor.id * 1000 + this.marks.length + 1,
      target: target?.id,
    };
    this.marks.push(mark);
    if (this.ctx.tick < this.strike) this.ctx.intent(mark);
    else this.ctx.effect(mark);
    return mark;
  }

  device(at: Point, hp: number, radius: number) {
    const owner = this.actor.id;
    const body: Device = {
      ...point(at),
      source: this.source,
      id: owner * 1000 + this.devices.length + 1,
      owner,
      radius,
      hp,
      remaining: this.end - this.ctx.tick,
    };
    this.devices.push(body);
    this.ctx.devices.push(body);
    return body;
  }

  finish() {
    this.cleanup?.();
    for (const device of this.devices) device.remaining = 0;
    for (const mark of this.marks) mark.remaining = 0;
    const status = this.ctx.status(this.actor);
    status.exit = true;
    status.attacking = false;
    status.phase = 'exit';
    status.remaining = 0;
    this.ctx.release(this.actor.id);
  }
}

function support(id: Id, seek: (order: Order) => void): Mechanic {
  let order: Order | undefined;
  let started = 0;
  let finished = false;
  function finish() {
    if (!finished) order?.finish();
    finished = true;
  }
  return {
    intent(ctx, { actor }) {
      if (!actor || finished) return;
      if (!order) {
        order = new Order(ctx, actor, id);
        started = ctx.tick;
      }
      if (actor.hp <= 0) return finish();
      const status = ctx.status(actor);
      if (!order.advance) {
        status.phase = 'seek';
        seek(order);
        if (!order.advance) {
          if (ctx.tick - started >= 180) finish();
          return;
        }
      }
      const warning = ctx.tick < order.strike;
      status.attacking = true;
      status.phase = warning ? 'announce' : 'commit';
      status.remaining = (warning ? order.strike : order.end) - ctx.tick;
      if (ctx.tick >= order.end || !order.advance()) finish();
    },
    impact(_ctx, event) {
      if (
        id === 'S02' &&
        order &&
        event.target === order.actor &&
        event.paidSlot !== undefined &&
        event.direct &&
        !event.secondary &&
        order.ctx.tick <= order.strike
      )
        order.countered = true;
    },
    wreck(_ctx, unit) {
      if (order?.actor === unit) finish();
    },
    endWave: finish,
  };
}

function sludge(order: Order) {
  const { actor, ctx } = order;
  const spec = ctx.rules.mechanic.S01;
  const lead = nearest(ctx, actor, spec.range);
  if (!lead) return;
  const east = lead.z < 0;
  const x = Math.floor(lead.x) + 0.5 + (east ? 1 : -1) * spec.lead;
  const z = Math.floor(lead.z) + 0.5;
  for (let i = -1; i <= 1; i++) if (ctx.game.blocked(cellAt(x, z + i))) return;
  const strip = { from: { x, z: z - 1 }, to: { x, z: z + 1 }, radius: 0.5 };
  if (!order.reserve(spec.warning, spec.duration, [strip])) return;
  order.mark(strip.from, strip.to, strip.radius, order.strike);
  const ribs: { body: Device; unit?: Enemy; ring?: Footprint }[] = [];
  let release = order.end;
  let caught = 0;
  function free(unit: Enemy) {
    const status = ctx.status(unit);
    if (status.heldUntil === release && ctx.tick < release) status.heldUntil = ctx.tick;
  }
  order.cleanup = () => {
    for (const rib of ribs) if (rib.unit) free(rib.unit);
  };
  order.advance = () => {
    if (ctx.tick < order.strike) return true;
    if (!ribs.length) {
      for (let i = -1; i <= 1; i++) ribs.push({ body: order.device({ x, z: z + i }, spec.hp, 0.5) });
      ctx.signal('sludge', strip.from);
    }
    let intact = false;
    for (const rib of ribs) {
      if (rib.body.hp > 0) {
        intact = true;
        continue;
      }
      if (rib.unit) {
        free(rib.unit);
        if (rib.ring) rib.ring.remaining = 0;
        rib.unit = undefined;
      }
    }
    if (!intact) return false;
    if (ctx.tick >= release || caught >= 2) return true;
    for (const unit of ctx.lights) {
      if (!eligible(ctx, unit) || Math.abs(unit.x - x) > 0.5) continue;
      const rib = ribs[Math.floor(unit.z - z + 1.5)];
      if (!rib || rib.unit || rib.body.hp <= 0) continue;
      if (!caught) release = Math.min(order.end, ctx.tick + spec.hold);
      rib.unit = unit;
      const status = ctx.status(unit);
      status.received = true;
      status.heldUntil = release;
      rib.ring = order.mark(unit, unit, 0.55, release, unit);
      if (++caught === 2) break;
    }
    return true;
  };
}

function property(ctx: CombatContext, unit: Enemy) {
  const lots = ctx.game.map.objectives;
  const index = ctx.status(unit).property ?? ctx.game.navigation.target[cellAt(unit.x, unit.z)];
  if (lots[index]?.hp > 0) return index;
  let nearest = -1;
  for (let i = 0; i < lots.length; i++) {
    if (lots[i].hp <= 0) continue;
    if (nearest < 0 || distance(unit, lots[i]) < distance(unit, lots[nearest])) nearest = i;
  }
  return nearest;
}

function deviation(unit: Enemy, a: Point, b: Point) {
  const dx = b.x - a.x,
    dz = b.z - a.z;
  const length = dx * dx + dz * dz;
  if (!length) return distance(a, unit);
  const f = Math.min(1, Math.max(0, ((unit.x - a.x) * dx + (unit.z - a.z) * dz) / length));
  return Math.hypot(unit.x - a.x - f * dx, unit.z - a.z - f * dz);
}

function marshal(order: Order) {
  const { actor, ctx } = order;
  const spec = ctx.rules.mechanic.S02;
  const unit = nearest(ctx, actor, spec.range, (u) => u.kind === 'clerk');
  if (!unit) return;
  const index = property(ctx, unit);
  if (index < 0) return;
  const lot = ctx.game.map.objectives[index];
  const side = Math.sign(unit.z) || 1;
  const x = unit.x < 0 ? -11.5 : 11.5;
  const entry = { x, z: 4.5 * side };
  const exit = { x, z: Math.sign(lot.z) === side ? lot.z : -4.5 * side };
  if (ctx.game.blocked(cellAt(x, entry.z)) || ctx.game.blocked(cellAt(x, exit.z))) return;
  if (!order.reserve(spec.warning, spec.duration)) return;
  const status = ctx.status(unit);
  const start = point(unit);
  const outline = order.mark(unit, unit, 0.55, order.end, unit);
  const turn = order.mark(start, entry, 0.15, order.end, unit);
  order.mark(entry, exit, 0.15, order.end, unit);
  order.mark(exit, exit, 0.5, order.end, unit);
  let dispatched = false;
  order.cleanup = () => {
    if (!dispatched) return;
    status.route = undefined;
    status.routeUntil = ctx.tick;
    status.propertyUntil = ctx.tick;
  };
  order.advance = () => {
    outline.x = outline.end.x = unit.x;
    outline.z = outline.end.z = unit.z;
    if (order.countered || unit.hp <= 0 || lot.hp <= 0 || unit.windup > 0) return false;
    if (!dispatched) {
      turn.x = unit.x;
      turn.z = unit.z;
      if (
        status.received ||
        distance(unit, start) >
          spec.tolerance + ((ctx.tick - order.strike + spec.warning) * ctx.rules.enemy.clerk.speed) / 60
      )
        return false;
      if (ctx.tick < order.strike) return true;
      dispatched = status.received = true;
      status.route = entry;
      status.routeUntil = status.propertyUntil = order.end;
      status.property = index;
      start.x = unit.x;
      start.z = unit.z;
      ctx.signal('relay', unit);
    }
    if (status.route === entry && distance(unit, entry) < 0.5) status.route = exit;
    const from = status.route === entry ? start : entry;
    return (
      !!status.route &&
      distance(unit, exit) > 0.5 &&
      deviation(unit, from, status.route) <= spec.tolerance
    );
  };
}

function bleed(order: Order) {
  const { actor, ctx } = order;
  const bank = ctx.game.valves;
  if (!bank || ctx.game.receiver) return;
  const spec = ctx.rules.mechanic.S03;
  let pad: (typeof bank.pads)[number] | undefined;
  for (const p of bank.pads) {
    if (!bank.canDivert(p.id) || p.charge) continue;
    if (!pad || distance(actor, p) < distance(actor, pad)) pad = p;
  }
  if (!pad || !order.reserve(spec.warning, spec.duration)) return;
  const chosen = pad;
  const drum = order.device(actor, spec.hp, 0.6);
  order.mark(chosen, drum, 0.18, order.end);
  let diverted = false;
  order.cleanup = () => {
    if (diverted) chosen.diverted = 0;
  };
  order.advance = () => {
    if (drum.hp <= 0 || chosen.occupied || chosen.charge || bank.candidate === chosen.id) return false;
    if (!diverted) {
      if (!bank.canDivert(chosen.id)) return false;
      if (ctx.tick < order.strike) return true;
      diverted = bank.divert(chosen.id, spec.duration);
      if (diverted) ctx.signal('compress', chosen);
    }
    return (
      diverted && chosen.diverted > 0 && bank.pads.some((p) => !p.broken && !p.spent && !p.diverted)
    );
  };
}

function clamp(order: Order) {
  const { actor, ctx, source } = order;
  const patch = source === 'S04';
  const { S04, S05 } = ctx.rules.mechanic;
  const spec = patch ? S04 : S05;
  const unit = nearest(
    ctx,
    actor,
    spec.range,
    patch ? (u) => u.kind === 'clerk' && u.hp < u.capacity : undefined,
  );
  if (!unit || !order.reserve(spec.warning, patch ? 1 : S05.duration)) return;
  const status = ctx.status(unit);
  const stamp = order.mark(unit, unit, 0.6, order.end, unit);
  const link = order.mark(actor, unit, 0.12, order.end, unit);
  let clamped = false;
  order.cleanup = () => {
    if (!clamped) return;
    if (status.heldUntil === order.end) status.heldUntil = ctx.tick;
    if (status.braceUntil === order.end) status.braceUntil = ctx.tick;
  };
  order.advance = () => {
    if (unit.hp <= 0) return false;
    stamp.x = link.end.x = unit.x;
    stamp.z = link.end.z = unit.z;
    link.x = actor.x;
    link.z = actor.z;
    if (clamped) return true;
    if (!eligible(ctx, unit) || distance(actor, unit) > spec.range) return false;
    if (ctx.tick < order.strike) return true;
    if (patch) {
      if (ctx.heal(unit, S04.heal) > 0) {
        status.received = true;
        ctx.signal('clack', unit);
      }
      return false;
    }
    clamped = status.received = true;
    status.heldUntil = status.braceUntil = order.end;
    ctx.signal('latch', unit);
    return true;
  };
}

export const entries = {
  S01: {
    label: t('Silt Tender', 'Илоукладчик'),
    description: t(
      'A sludge seam holds two escorts for a joint release. Spray individual ribs to split the pair.',
      'Полоса ила задержит двух роботов и отпустит их вместе. Смойте одно ребро, чтобы разделить пару.',
    ),
    tuning: {
      warning: tell(60),
      range: reach(6),
      lead: knob(t('Lane lead', 'Отступ по ходу'), tiles, 3, 1, 8),
      duration: knob(t('Seam lifetime', 'Срок действия полосы'), ticks, 240, 1),
      hold: knob(t('Joint hold', 'Задержка пары'), ticks, 48, 1, 180),
      hp: deviceHP,
    },
    behavior: { create: (): Mechanic => support('S01', sludge) },
  },
  S02: {
    label: t('Yard Marshal', 'Диспетчер'),
    description: t(
      'Orders one Clerk around the freight car. Hose the Marshal before dispatch or push the Clerk off the turn.',
      'Отправляет клерка в обход вагона. Облейте диспетчера до сигнала или столкните клерка с маршрута.',
    ),
    tuning: {
      warning: tell(72),
      range: reach(8),
      duration: knob(t('Flank duration', 'Время обхода'), ticks, 180, 1),
      tolerance: knob(t('Turn tolerance', 'Отклонение от пути'), tiles, 1, 0.25, 4, 0.25),
    },
    behavior: { create: (): Mechanic => support('S02', marshal) },
  },
  S03: {
    label: t('Bleeder', 'Сливщик'),
    description: t(
      'Drains an idle valve. Stand on the pad or spray the waste drum to stop it.',
      'Сбрасывает давление со свободной площадки. Встаньте на неё или облейте сливной бак.',
    ),
    tuning: {
      warning: tell(90),
      duration: knob(t('Diversion', 'Сброс давления'), ticks, 120, 1, 120),
      hp: deviceHP,
    },
    behavior: { create: (): Mechanic => support('S03', bleed) },
  },
  S04: {
    label: t('Patch Press', 'Ремонтный пресс'),
    description: t(
      'Repairs a wounded Clerk once. Use Pulse to separate them before the stamp lands.',
      'Один раз чинит раненого клерка. Разведите их импульсом до удара пресса.',
    ),
    tuning: { warning: tell(72), range: reach(3), heal: knob(t('Repair', 'Ремонт'), 'HP', 6, 1, 30) },
    behavior: { create: (): Mechanic => support('S04', clamp) },
  },
  S05: {
    label: t('Ballast Jack', 'Балластный домкрат'),
    description: t(
      'Pins an escort in place and halves shove. Keep spraying the stationary target.',
      'Удерживает робота на месте и вдвое ослабляет толчки. Бейте струёй по неподвижной цели.',
    ),
    tuning: {
      warning: tell(60),
      range: reach(4),
      duration: knob(t('Clamp duration', 'Время фиксации'), ticks, 120, 1),
    },
    behavior: { create: (): Mechanic => support('S05', clamp) },
  },
} satisfies Family<Id>;
