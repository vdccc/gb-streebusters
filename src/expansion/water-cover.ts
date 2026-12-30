import { cellAt } from '../grid';
import { t } from '../i18n';
import type { Enemy, Point, ThreatBolt } from '../model';
import { knob, type Family, type Frame, type Mechanic } from './behavior';
import { clipDistance, type Cover } from './contacts';
import type { CombatContext, Device } from './contracts';
import type { Coupling } from './receiver';

type Id = 'W07' | 'W08' | 'W09';
type Hull = Enemy | Coupling | Device;
type Tuning = CombatContext['rules']['mechanic'];
const EPS = 1e-6;

function launch(cost: number, interval: number) {
  return {
    cost: knob(t('Launch cost', 'Расход на пуск'), 'L', cost, 0, 60, 0.1),
    interval: knob(t('Launch interval', 'Интервал пуска'), 'ticks', interval, 1),
    range: knob(t('Launch range', 'Дальность пуска'), 'tiles', 4, 0.5, 12, 0.1),
    speed: knob(t('Front speed', 'Скорость струи'), 'tiles/s', 44, 5, 120),
    width: knob(t('Jet half-width', 'Полуширина струи'), 'tiles', 0.2, 0.05, 1, 0.05),
  };
}
function length(name: string, value: number) {
  return knob(name, 'tiles', value, 0.5, 10, 0.1);
}
function duration(value: number) {
  return knob(t('Duration', 'Длительность'), 'ticks', value, 1);
}
const damage = knob(t('Impact damage', 'Урон при попадании'), 'HP', 18, 0, 200, 0.1);
const push = knob(t('Impulse', 'Толчок'), 'tiles/s', 2, 0, 20, 0.1);

function point(at: Point, dir: Point, d: number) {
  return { x: at.x + dir.x * d, z: at.z + dir.z * d };
}
function price(ctx: CombatContext, liters: number) {
  return liters * (1 - 0.12 * ctx.game.levels.recycle);
}
function line(ctx: CombatContext, source: Id, id: number, at: Point, end: Point, radius: number) {
  ctx.effect({ id, source, x: at.x, z: at.z, shape: 'line', end, radius, remaining: 1, duration: 1 });
}

// A front's origin, heading and tune belong to its launch, not the current slot.
class Front implements Point {
  x: number;
  z: number;
  dir: Point;
  left: number;
  constructor(
    ctx: CombatContext,
    frame: Frame,
    readonly source: Id,
    readonly tune: Tuning,
  ) {
    this.x = ctx.player.x;
    this.z = ctx.player.z;
    this.dir = { ...frame.aim };
    this.left = tune[source].range;
  }
}

function entry(at: Point, dir: Point, hull: Point, radius: number) {
  const dx = hull.x - at.x,
    dz = hull.z - at.z;
  const side = dx * dir.z - dz * dir.x;
  if (Math.abs(side) > radius) return Infinity;
  const forward = dx * dir.x + dz * dir.z;
  const chord = Math.sqrt(radius * radius - side * side);
  return forward + chord < 0 ? Infinity : Math.max(0, forward - chord);
}

function trace(ctx: CombatContext, at: Point, dir: Point, limit: number, width: number, motion = 0) {
  const probe = limit + EPS;
  const solid = ctx.clip(at, point(at, dir, probe), 0, motion);
  let distance = Math.min(solid, limit);
  let target: Hull | undefined;
  function consider(hull: Hull, radius: number) {
    if (hull.hp <= 0) return;
    const d = entry(at, dir, hull, width + radius);
    if (d > distance || d >= solid || (target && d === distance && target.id <= hull.id)) return;
    if (!ctx.visible(at, hull)) return;
    distance = d;
    target = hull;
  }
  for (const u of ctx.units) consider(u, ctx.rules.enemy[u.kind].radius);
  for (const device of ctx.devices) consider(device, device.radius);
  const face = ctx.game.receiver?.active;
  if (face) consider(face, face.radius);
  return { distance, target, blocked: !target && solid <= limit, end: point(at, dir, distance) };
}

function impact(
  ctx: CombatContext,
  front: Front,
  target: Hull,
  damage: number,
  push: number,
  from: Point,
) {
  const force = 1 + 0.19 * ctx.game.levels.force;
  ctx.hit(target, damage * force, front.source, push * force, from, true);
}

function fly(ctx: CombatContext, front: Front) {
  const { speed, width } = front.tune[front.source];
  const step = Math.min(speed / 60, front.left);
  const hit = trace(ctx, front, front.dir, step, width, (step * 60) / speed);
  line(ctx, front.source, 0, front, hit.end, width);
  front.left -= hit.distance;
  front.x = hit.end.x;
  front.z = hit.end.z;
  return hit;
}

abstract class Launcher implements Mechanic {
  private ready = 0;
  constructor(readonly source: Id) {}
  protected launch(ctx: CombatContext, frame: Frame) {
    if (!frame.selected || !frame.held || ctx.tick < this.ready) return;
    const tune = ctx.rules.mechanic;
    const rule = tune[this.source];
    if (!ctx.spend(price(ctx, rule.cost), this.source)) return;
    this.ready = ctx.tick + rule.interval;
    frame.paid = true;
    ctx.signal('spray', ctx.player);
    return new Front(ctx, frame, this.source, tune);
  }
  endWave() {
    this.ready = 0;
  }
}

// The face ends at the first missing grid cell, not at the end of a row's bounding box.
function fixedLength(ctx: CombatContext, at: Point, dir: Point, normal: Point, max: number) {
  const inside = point(at, normal, -EPS);
  const along = dir.x ? inside.x * dir.x : inside.z * dir.z;
  let d = 0;
  while (d < max) {
    const tile = point(inside, dir, d + EPS);
    if (!ctx.game.shotBlocked(cellAt(tile.x, tile.z))) break;
    d = Math.floor(along + d + EPS) + 1 - along;
  }
  return Math.min(max, d);
}

function sideOf(front: Front, cover: Cover | undefined, fraction: number) {
  const { x, z, dir } = front;
  const b = cover?.previous;
  const px = cover ? x - fraction * (cover.current.minX - cover.previous.minX) : x;
  const pz = cover ? z - fraction * (cover.current.minZ - cover.previous.minZ) : z;
  const edgeX = b ? Math.min(Math.abs(px - b.minX), Math.abs(px - b.maxX)) : Math.abs(x - Math.round(x));
  const edgeZ = b ? Math.min(Math.abs(pz - b.minZ), Math.abs(pz - b.maxZ)) : Math.abs(z - Math.round(z));
  if (Math.min(edgeX, edgeZ) > EPS || Math.abs(edgeX - edgeZ) < EPS) return;
  const normal = edgeX < edgeZ ? { x: -Math.sign(dir.x), z: 0 } : { x: 0, z: -Math.sign(dir.z) };
  const tangent = edgeX < edgeZ ? { x: 0, z: Math.sign(dir.z) } : { x: Math.sign(dir.x), z: 0 };
  if (!(tangent.x || tangent.z) || !(normal.x || normal.z)) return;
  return { normal, tangent };
}

function ride(ctx: CombatContext, front: Front, from: Point, distance: number) {
  const rule = front.tune.W07;
  const probe = distance + EPS;
  const cover = ctx.covers.find(
    (c) =>
      clipDistance(from.x, from.z, front.dir.x, front.dir.z, probe, [c], 0, (probe * 60) / rule.speed) <=
      probe,
  );
  if (cover?.kind === 'screen') return false;
  const fraction = (distance * 60) / rule.speed;
  const side = sideOf(front, cover, fraction);
  if (!side) return false;
  const { normal, tangent } = side;
  let length: number = rule.ride;
  if (cover) {
    const b = cover.current;
    front.x += (1 - fraction) * (b.minX - cover.previous.minX);
    front.z += (1 - fraction) * (b.minZ - cover.previous.minZ);
    const edge = tangent.x ? (tangent.x > 0 ? b.maxX : b.minX) : tangent.z > 0 ? b.maxZ : b.minZ;
    length = Math.min(length, (edge - (tangent.x ? front.x : front.z)) * (tangent.x || tangent.z));
  } else length = fixedLength(ctx, front, tangent, normal, length);
  if (length <= EPS) return false;
  front.dir = tangent;
  front.left = length;
  front.x += normal.x * EPS;
  front.z += normal.z * EPS;
  return cover ?? true;
}

class Runner extends Launcher {
  private shots: { front: Front; riding: boolean | Cover }[] = [];
  fire(ctx: CombatContext, frame: Frame) {
    const shot = this.launch(ctx, frame);
    if (shot) this.shots.push({ front: shot, riding: false });
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const state = this.shots[i];
      const { front, riding } = state;
      if (typeof riding === 'object') {
        front.x += riding.current.minX - riding.previous.minX;
        front.z += riding.current.minZ - riding.previous.minZ;
      }
      const from = { x: front.x, z: front.z };
      const hit = fly(ctx, front);
      if (!hit.blocked && !hit.target && front.left > EPS) continue;
      ctx.signal('splash', front);
      if (hit.blocked && !riding) {
        state.riding = ride(ctx, front, from, hit.distance);
        if (state.riding) continue;
      }
      const rule = front.tune.W07;
      if (hit.target)
        impact(ctx, front, hit.target, riding ? rule.damage : rule.splash, riding ? rule.push : 0, from);
      this.shots.splice(i, 1);
    }
  }
  override endWave() {
    super.endWave();
    this.shots.length = 0;
  }
}

class Standpipe extends Launcher {
  private head?: Front;
  private age = 0;
  private latched = false;
  fire(ctx: CombatContext, frame: Frame) {
    if (!frame.held || !frame.selected) {
      this.head = undefined;
      this.latched = false;
      return;
    }
    if (!this.latched) {
      this.head = this.launch(ctx, frame);
      this.latched = !!this.head;
      this.age = 0;
    }
    const head = this.head;
    if (!head) return;
    if (head.left > EPS) {
      const hit = fly(ctx, head);
      if (hit.blocked || hit.target) {
        ctx.signal('splash', head);
        this.head = undefined;
        return;
      }
      if (head.left > EPS) return;
    }
    const rule = head.tune.W08;
    const length = Math.hypot(head.x - ctx.player.x, head.z - ctx.player.z);
    const d = ctx.clip(ctx.player, head);
    const feed = d + EPS >= length && ctx.visible(ctx.player, head);
    const flow = price(ctx, ctx.rules.mechanic.W08.flow / 60);
    if (!feed || !ctx.spend(flow, 'W08')) {
      const stop = point(
        ctx.player,
        { x: head.x - ctx.player.x, z: head.z - ctx.player.z },
        length ? d / length : 0,
      );
      line(ctx, 'W08', -1, ctx.player, stop, 0.04);
      ctx.signal('clack', stop);
      this.head = undefined;
      return;
    }
    const remaining = rule.duration - this.age++;
    const reach = Math.min(rule.jet, (rule.speed * this.age) / 60);
    const hit = trace(ctx, head, frame.aim, reach, rule.width);
    line(ctx, 'W08', 1, ctx.player, { x: head.x, z: head.z }, 0.04);
    line(ctx, 'W08', 2, head, hit.end, rule.width);
    if (hit.target)
      impact(ctx, head, hit.target, ctx.rules.mechanic.W08.damage / 60, rule.push / 60, head);
    if (remaining === 1) this.head = undefined;
  }
  override endWave() {
    super.endWave();
    this.latched = false;
    this.head = undefined;
  }
}

class Curtain {
  readonly side: Point;
  left = 0;
  right = 0;
  constructor(
    readonly front: Front,
    readonly until: number,
  ) {
    this.side = { x: -front.dir.z, z: front.dir.x };
  }
  update(ctx: CombatContext) {
    const half = this.front.tune.W09.span / 2;
    this.left = ctx.clip(this.front, point(this.front, this.side, -half));
    this.right = ctx.clip(this.front, point(this.front, this.side, half));
    line(
      ctx,
      'W09',
      1,
      point(this.front, this.side, -this.left),
      point(this.front, this.side, this.right),
      0.05,
    );
  }
  crosses(from: Point, to: Point, radius: number) {
    const { front, side } = this;
    const x = from.x - front.x,
      z = from.z - front.z;
    const dx = to.x - from.x,
      dz = to.z - from.z;
    const depth = x * front.dir.x + z * front.dir.z;
    const change = dx * front.dir.x + dz * front.dir.z;
    const f = change ? Math.max(0, Math.min(1, -depth / change)) : 0;
    const lateral = (x + dx * f) * side.x + (z + dz * f) * side.z;
    const gap = Math.max(0, -this.left - lateral, lateral - this.right);
    if (gap * gap + (depth + change * f) ** 2 <= radius * radius) return true;
    const travel = Math.hypot(dx, dz);
    if (!travel) return false;
    const dir = { x: dx / travel, z: dz / travel };
    return (
      entry(from, dir, point(front, side, -this.left), radius) <= travel ||
      entry(from, dir, point(front, side, this.right), radius) <= travel
    );
  }
}

class Gate extends Launcher {
  private shots: Front[] = [];
  private gates: Curtain[] = [];
  private previous = new Map<number, Point>();
  preMove(ctx: CombatContext) {
    if (!this.gates.length) return;
    for (const unit of ctx.units) {
      let p = this.previous.get(unit.id);
      if (!p) {
        p = { x: 0, z: 0 };
        this.previous.set(unit.id, p);
      }
      p.x = unit.x;
      p.z = unit.z;
    }
  }
  fire(ctx: CombatContext, frame: Frame) {
    const shot = this.launch(ctx, frame);
    if (shot) this.shots.push(shot);
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const front = this.shots[i];
      const hit = fly(ctx, front);
      if (!hit.target && !hit.blocked && front.left > EPS) continue;
      if (hit.blocked) {
        front.x -= front.dir.x * EPS;
        front.z -= front.dir.z * EPS;
      }
      this.shots.splice(i, 1);
      this.gates.push(new Curtain(front, ctx.tick + front.tune.W09.duration));
      ctx.signal('latch', front);
    }
    for (let i = this.gates.length - 1; i >= 0; i--) {
      const gate = this.gates[i];
      if (ctx.tick >= gate.until) this.gates.splice(i, 1);
      else gate.update(ctx);
    }
  }
  private burst(ctx: CombatContext, i: number) {
    const { front } = this.gates.splice(i, 1)[0];
    const rule = front.tune.W09;
    const hit = trace(ctx, front, front.dir, rule.jet, rule.width);
    line(ctx, 'W09', 2, front, hit.end, rule.width);
    ctx.signal('burst', front);
    if (hit.target) impact(ctx, front, hit.target, rule.damage, rule.push, front);
  }
  intercept(ctx: CombatContext, bolt: ThreatBolt) {
    if (bolt.returned || !this.gates.length) return false;
    const d = bolt.travel ?? 0;
    const to = { x: bolt.x + bolt.dx * d, z: bolt.z + bolt.dz * d };
    for (let i = 0; i < this.gates.length; i++) {
      if (!this.gates[i].crosses(bolt, to, 0.05)) continue;
      this.burst(ctx, i);
      return true;
    }
    return false;
  }
  settle(ctx: CombatContext) {
    for (let i = this.gates.length - 1; i >= 0; i--) {
      const gate = this.gates[i];
      const fresh = gate.until - ctx.tick === gate.front.tune.W09.duration;
      for (const unit of ctx.units) {
        if (unit.hp <= 0) continue;
        const start = fresh ? unit : (this.previous.get(unit.id) ?? unit);
        if (!gate.crosses(start, unit, ctx.rules.enemy[unit.kind].radius)) continue;
        if (!ctx.visible(gate.front, unit)) continue;
        this.burst(ctx, i);
        break;
      }
    }
  }
  override endWave() {
    super.endWave();
    this.shots.length = 0;
    this.gates.length = 0;
    this.previous.clear();
  }
}

export const entries = {
  W07: {
    label: t('Gutter Runner', 'Желоб'),
    description: t(
      'Graze a wall at an angle to wash the first bot along its face. A square hit only splashes.',
      'Направьте струю под углом к стене, чтобы сбить первого бота вдоль неё. Прямое попадание даёт только брызги.',
    ),
    tuning: {
      ...launch(7, 30),
      ride: length(t('Wall run', 'Путь вдоль стены'), 3),
      splash: knob(t('Direct splash', 'Прямое попадание'), 'HP', 6, 0, 100, 0.1),
      damage,
      push,
    },
    behavior: { create: (): Mechanic => new Runner('W07') },
  },
  W08: {
    label: t('Swivel Standpipe', 'Поворотная колонка'),
    description: t(
      'Hold to plant in open space. Turn your aim to steer the jet. Release or blocked supply shuts it off.',
      'Удерживайте огонь, чтобы поставить колонку на свободном месте. Поворачивайте струю прицелом. Отпустите огонь или перекройте подачу, чтобы остановить струю.',
    ),
    tuning: {
      ...launch(5, 1),
      jet: length(t('Jet reach', 'Дальность струи'), 3),
      duration: duration(90),
      flow: knob(t('Supply rate', 'Расход воды'), 'L/s', 12, 0, 60, 0.1, 'live'),
      damage: knob(t('Cutting damage', 'Урон струи'), 'HP/s', 48, 0, 300, 0.1, 'live'),
      push: knob(t('Continuous push', 'Сила струи'), 'tiles/s²', 11, 0, 100, 0.1),
    },
    behavior: { create: (): Mechanic => new Standpipe('W08') },
  },
  W09: {
    label: t('Sluice Gate', 'Шлюз'),
    description: t(
      'Raise a curtain across a doorway. The first bolt or bot through it triggers one forward jet.',
      'Поставьте водяную завесу поперёк прохода. Первый снаряд или бот в завесе вызовет один выстрел вперёд.',
    ),
    tuning: {
      ...launch(12, 84),
      span: length(t('Curtain span', 'Ширина завесы'), 2),
      duration: duration(48),
      jet: length(t('Burst reach', 'Дальность выброса'), 2),
      damage,
      push,
    },
    behavior: { create: (): Mechanic => new Gate('W09') },
  },
} satisfies Family<Id>;
