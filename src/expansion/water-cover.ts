import { impulse, projectileMass } from '../flight';
import { cellAt, hullEntry } from '../grid';
import { sweepWater, type WaterTarget } from './water-flight';
import { t } from '../i18n';
import type { Point, ThreatBolt } from '../model';
import { knob, type Family, type Frame, type Mechanic } from './behavior';
import { clipDistance, type Cover } from './contacts';
import type { CombatContext } from './contracts';

type Id = 'W07' | 'W08' | 'W09';
type Tuning = CombatContext['rules']['mechanic'];
const EPS = 1e-6;
const TAU = Math.PI * 2;
// Stock Needle: 7.6-tile hose reach × 1.24 Needle reach multiplier.
const NEEDLE_REACH = Math.round(7.6 * 1.24 * 10) / 10;
// The pipe surfaces half-way and its stream covers the other half, so
// launch + jet match stock Needle reach from the player.
const LANDING = NEEDLE_REACH / 2;
const JET = NEEDLE_REACH - LANDING;

const SPRINKLER = 'M30';
const SPRINKLER_HIT_COOLDOWN = 12;
interface FanTune {
  jets: number;
  spin: number;
  damage: number;
  reach: number;
}
const FAN_FALLBACK: FanTune = { jets: 6, spin: 2.2, damage: 12, reach: 3.5 };
function fanTune(ctx: CombatContext): FanTune {
  // M30 may be registered after this nozzle ships; fall back to shipped defaults.
  const table = ctx.rules.mechanic as unknown as Record<string, Partial<FanTune> | undefined>;
  const tune = table[SPRINKLER];
  return {
    jets: Math.max(2, Math.round(tune?.jets ?? FAN_FALLBACK.jets)),
    spin: tune?.spin ?? FAN_FALLBACK.spin,
    damage: tune?.damage ?? FAN_FALLBACK.damage,
    reach: tune?.reach ?? FAN_FALLBACK.reach,
  };
}

function launch(cost: number, interval: number, range = 4) {
  return {
    cost: knob(t('Launch cost', 'Расход на пуск'), 'L', cost, 0, 60, 0.1),
    interval: knob(t('Launch interval', 'Интервал пуска'), 'ticks', interval, 1),
    range: knob(t('Launch range', 'Дальность пуска'), 'tiles', range, 0.5, 12, 0.1),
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
interface StreamHead extends Point {
  readonly source: Id;
  readonly tune: Tuning;
  readonly mass: number;
}
class Front implements StreamHead {
  x: number;
  z: number;
  dir: Point;
  left: number;
  readonly mass: number;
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
    this.mass = projectileMass(2, 44);
  }
}

function impact(
  ctx: CombatContext,
  front: StreamHead,
  target: WaterTarget,
  damage: number,
  from: Point,
) {
  const force = 1 + 0.19 * ctx.game.levels.force;
  const rule = front.tune[front.source];
  const transfer = rule.push / (front.source === 'W08' ? 11 : 2);
  const push = impulse(front.mass, rule.speed, 1) * transfer;
  ctx.hit(target, damage * force, front.source, push * force, from, true);
}

function fly(ctx: CombatContext, front: Front) {
  const { speed, width } = front.tune[front.source];
  const step = Math.min(speed / 60, front.left);
  const { x, z } = front.dir;
  const coverWidth = front.source === 'W07' ? 0 : width;
  const hit = sweepWater(ctx, front, x, z, step, width, (step * 60) / speed, undefined, coverWidth);
  const burst = front.source === 'W09' && hit.target;
  line(ctx, front.source, burst ? 2 : 0, front, hit.end, width);
  front.left -= hit.distance;
  front.x = hit.end.x;
  front.z = hit.end.z;
  return hit;
}

abstract class Launcher implements Mechanic {
  private ready = 0;
  constructor(readonly source: Id) {}
  protected pay(ctx: CombatContext, frame: Frame) {
    if (!frame.selected || !frame.held || ctx.tick < this.ready) return;
    const tune = ctx.rules.mechanic;
    const rule = tune[this.source];
    if (!ctx.spend(price(ctx, rule.cost), this.source)) return;
    this.ready = ctx.tick + rule.interval;
    frame.paid = true;
    ctx.signal('spray', ctx.player);
    return tune;
  }
  protected launch(ctx: CombatContext, frame: Frame) {
    const tune = this.pay(ctx, frame);
    return tune && new Front(ctx, frame, this.source, tune);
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
      if (hit.target) impact(ctx, front, hit.target, riding ? rule.damage : rule.splash, from);
      this.shots.splice(i, 1);
    }
  }
  override endWave() {
    super.endWave();
    this.shots.length = 0;
  }
}

interface Jet extends Point {
  head: StreamHead;
  dx: number;
  dz: number;
  left: number;
  damage: number;
}

// Each paid slice keeps its launch bearing. Steering the next one cannot turn water in flight.
class JetStream {
  private readonly packets: Jet[] = [];
  private live = 0;

  launch(head: StreamHead, dir: Point, left: number, damage: number) {
    const index = this.live++;
    const packet = this.packets[index];
    if (!packet) {
      this.packets.push({ head, x: head.x, z: head.z, dx: dir.x, dz: dir.z, left, damage });
      return;
    }
    packet.head = head;
    packet.x = head.x;
    packet.z = head.z;
    packet.dx = dir.x;
    packet.dz = dir.z;
    packet.left = left;
    packet.damage = damage;
  }

  advance(ctx: CombatContext) {
    for (let i = this.live - 1; i >= 0; i--) {
      const packet = this.packets[i];
      const { head, dx, dz } = packet;
      const { speed, width } = head.tune[head.source];
      const step = Math.min(packet.left, speed / 60);
      const hit = sweepWater(ctx, packet, dx, dz, step, width, (step * 60) / speed);
      line(ctx, head.source, 2, packet, hit.end, width);
      packet.left -= hit.distance;
      if (hit.target) impact(ctx, head, hit.target, packet.damage, packet);
      if (hit.target || hit.blocked || packet.left <= EPS) {
        this.packets[i] = this.packets[--this.live];
        this.packets[this.live] = packet;
      } else {
        packet.x = hit.end.x;
        packet.z = hit.end.z;
      }
    }
  }

  clear() {
    this.packets.length = this.live = 0;
  }
}

// The pipe tunnels under everything and surfaces at the nearest open ground to its range.
function risepoint(ctx: CombatContext, from: Point, dir: Point, distance: number) {
  for (let d = distance; d > EPS; d -= 0.1) {
    const at = point(from, dir, d);
    if (!ctx.game.shotBlocked(cellAt(at.x, at.z))) return at;
  }
  return { x: from.x, z: from.z };
}

interface Tunnel {
  readonly from: Point;
  readonly dir: Point;
  readonly landing: Point;
  left: number;
  readonly tune: Tuning;
}

class Standpipe extends Launcher {
  private readonly jets = new JetStream();
  private readonly fanCooldown = new Map<WaterTarget, number>();
  private tunnel?: Tunnel;
  private pipe?: StreamHead;
  private rising = 0;
  private age = 0;
  private angle = 0;
  private pipeAt(at: Point, tune: Tuning): StreamHead {
    return { x: at.x, z: at.z, source: 'W08', tune, mass: projectileMass(11 / 60, 44) };
  }
  private steer(ctx: CombatContext, frame: Frame, pipe: Point) {
    const px = ctx.player.x,
      pz = ctx.player.z;
    const reach = Math.hypot(frame.input.aim.x - px, frame.input.aim.z - pz);
    // Live frames already face the reticle. A test frame that only turns frame.aim
    // still steers toward the same reticle distance in its new heading.
    const aim =
      reach > EPS
        ? { x: px + frame.aim.x * reach, z: pz + frame.aim.z * reach }
        : { x: pipe.x + frame.aim.x, z: pipe.z + frame.aim.z };
    const dx = aim.x - pipe.x,
      dz = aim.z - pipe.z;
    const length = Math.hypot(dx, dz);
    return length > EPS ? { x: dx / length, z: dz / length } : { x: frame.aim.x, z: frame.aim.z };
  }
  private bury(ctx: CombatContext, frame: Frame, tune: Tuning) {
    const rule = tune.W08;
    const dir = { x: frame.aim.x, z: frame.aim.z };
    const from = { x: ctx.player.x, z: ctx.player.z };
    this.tunnel = {
      from,
      dir,
      landing: risepoint(ctx, from, dir, rule.range),
      left: rule.range,
      tune,
    };
    this.pipe = undefined;
    this.rising = 0;
    this.age = 0;
    this.angle = 0;
    this.fanCooldown.clear();
  }
  private travel(ctx: CombatContext) {
    const tunnel = this.tunnel!;
    const rule = tunnel.tune.W08;
    const step = Math.min(rule.burrow / 60, tunnel.left);
    tunnel.left -= step;
    if (tunnel.left > EPS) {
      line(ctx, 'W08', 0, ctx.player, point(tunnel.from, tunnel.dir, rule.range - tunnel.left), 0.04);
      return false;
    }
    this.tunnel = undefined;
    const pipe = (this.pipe = this.pipeAt(tunnel.landing, tunnel.tune));
    this.age = 0;
    this.rising = rule.rise;
    line(ctx, 'W08', 0, ctx.player, pipe, 0.04);
    ctx.signal('latch', pipe);
    return this.rising > 0;
  }
  private charge(ctx: CombatContext, pipe: StreamHead) {
    const live = ctx.rules.mechanic.W08;
    const flow = price(ctx, live.flow / 60);
    if (ctx.spend(flow, 'W08')) return true;
    line(ctx, 'W08', -1, ctx.player, pipe, 0.04);
    ctx.signal('clack', pipe);
    this.retract();
    return false;
  }
  private fanHit(ctx: CombatContext, pipe: StreamHead, target: WaterTarget, damage: number) {
    const ready = this.fanCooldown.get(target) ?? -Infinity;
    if (ctx.tick < ready) return;
    this.fanCooldown.set(target, ctx.tick + SPRINKLER_HIT_COOLDOWN);
    impact(ctx, pipe, target, damage, pipe);
  }
  private rotate(ctx: CombatContext, pipe: StreamHead) {
    const fan = fanTune(ctx);
    const rule = pipe.tune.W08;
    // M30 still ships reach 3.5 from the old single-stage range; keep W08's
    // jet reach as the floor so the fan + landing matches stock Needle reach,
    // while a larger M30 reach knob still extends it.
    const reach = Math.max(rule.jet, fan.reach);
    for (let i = 0; i < fan.jets; i++) {
      const angle = this.angle + (i * TAU) / fan.jets;
      const hit = sweepWater(ctx, pipe, Math.cos(angle), Math.sin(angle), reach, rule.width, 1);
      line(ctx, 'W08', 2, pipe, hit.end, rule.width);
      if (hit.target) this.fanHit(ctx, pipe, hit.target, fan.damage);
    }
    this.angle = (this.angle + fan.spin / 60) % TAU;
  }
  private emit(ctx: CombatContext, frame: Frame, pipe: StreamHead) {
    const rule = pipe.tune.W08;
    const mutator: string = ctx.player.mutator;
    this.age++;
    if (mutator === SPRINKLER) this.rotate(ctx, pipe);
    else
      this.jets.launch(pipe, this.steer(ctx, frame, pipe), rule.jet, ctx.rules.mechanic.W08.damage / 60);
    line(ctx, 'W08', 1, ctx.player, pipe, 0.04);
    if (this.age >= rule.duration) this.retract();
  }
  private retract() {
    this.pipe = undefined;
    this.rising = 0;
    this.age = 0;
    this.angle = 0;
    this.fanCooldown.clear();
  }
  private clear() {
    this.tunnel = undefined;
    this.retract();
    this.jets.clear();
  }
  fire(ctx: CombatContext, frame: Frame) {
    if (!frame.held || !frame.selected) {
      this.clear();
      return;
    }
    // Charge the active stream before advancing packets: its hits are this tick's paid hits.
    if (this.pipe && this.rising === 0) {
      const pipe = this.pipe;
      if (this.charge(ctx, pipe)) {
        this.jets.advance(ctx);
        if (this.pipe === pipe) this.emit(ctx, frame, pipe);
      } else this.jets.advance(ctx);
      return;
    }
    this.jets.advance(ctx);
    if (!this.pipe && !this.tunnel) {
      const tune = this.pay(ctx, frame);
      if (!tune) return;
      this.bury(ctx, frame, tune);
    }
    if (this.tunnel) {
      const wait = this.travel(ctx);
      if (this.tunnel || wait) return;
      if (this.pipe) {
        const pipe = this.pipe;
        if (this.charge(ctx, pipe)) this.emit(ctx, frame, pipe);
      }
      return;
    }
    if (this.pipe) {
      this.rising--;
      if (this.rising > 0) {
        line(ctx, 'W08', 0, ctx.player, this.pipe, 0.04);
        return;
      }
      const pipe = this.pipe;
      if (this.charge(ctx, pipe)) this.emit(ctx, frame, pipe);
    }
  }
  override endWave() {
    super.endWave();
    this.clear();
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
    const x0 = front.x - from.x;
    const z0 = front.z - from.z;
    const endpoint = (d: number) =>
      hullEntry(x0 + side.x * d, z0 + side.z * d, dx / travel, dz / travel, radius) <= travel;
    return endpoint(-this.left) || endpoint(this.right);
  }
}

class Gate extends Launcher {
  private readonly jets = new JetStream();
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
    this.jets.advance(ctx);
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
      const rule = front.tune.W09;
      if (hit.target) {
        ctx.signal('burst', front);
        impact(ctx, front, hit.target, rule.damage, front);
        continue;
      }
      this.gates.push(new Curtain(front, ctx.tick + rule.duration));
      ctx.signal('latch', front);
    }
    for (let i = this.gates.length - 1; i >= 0; i--) {
      const gate = this.gates[i];
      if (ctx.tick >= gate.until) this.consume(ctx, i);
      else gate.update(ctx);
    }
  }
  private consume(ctx: CombatContext, i: number) {
    const gate = this.gates[i];
    this.gates.splice(i, 1);
    const { front } = gate;
    const rule = front.tune.W09;
    this.jets.launch(front, front.dir, rule.jet, rule.damage);
    ctx.signal('burst', front);
  }
  intercept(ctx: CombatContext, bolt: ThreatBolt) {
    if (bolt.returned || !this.gates.length) return false;
    const d = bolt.travel ?? 0;
    const to = { x: bolt.x + bolt.dx * d, z: bolt.z + bolt.dz * d };
    for (let i = 0; i < this.gates.length; i++) {
      if (!this.gates[i].crosses(bolt, to, 0.05)) continue;
      this.consume(ctx, i);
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
        this.consume(ctx, i);
        break;
      }
    }
  }
  override endWave() {
    super.endWave();
    this.shots.length = 0;
    this.jets.clear();
    this.gates.length = 0;
    this.previous.clear();
  }
}

export const entries = {
  W07: {
    label: t('Gutter Runner', 'Желоб'),
    description: t(
      'Fire straight for a direct hit or graze a wall to run along it and hit harder. A square wall hit stops the shot.',
      'Стреляйте прямо или под углом к стене. Вдоль стены струя бьёт сильнее, а при ударе под прямым углом гаснет.',
    ),
    tuning: {
      ...launch(4, 30, 8),
      ride: length(t('Wall run', 'Путь вдоль стены'), 3),
      splash: knob(t('Direct splash', 'Прямое попадание'), 'HP', 15, 0, 100, 0.1),
      damage: knob(t('Wall hit', 'Удар вдоль стены'), 'HP', 22, 0, 200, 0.1),
      push,
    },
    behavior: { create: (): Mechanic => new Runner('W07') },
  },
  W08: {
    label: t('Swivel Standpipe', 'Поворотная колонка'),
    description: t(
      'Hold to tunnel a pipe underground. It surfaces part-way and fires a needle stream you steer with your aim; landing plus jet reach matches the Needle.',
      'Удерживайте огонь, чтобы пустить трубу под землёй. Она поднимется на полпути и выпустит струю-иглу, которую вы ведёте прицелом; подъём и струя вместе дают дальность «Иглы».',
    ),
    tuning: {
      ...launch(3, 30, LANDING),
      range: knob(t('Landing range', 'Дальность подъёма'), 'tiles', LANDING, 0.5, 12, 0.1),
      speed: knob(t('Jet speed', 'Скорость струи'), 'tiles/s', 60, 5, 90),
      burrow: knob(t('Burrow speed', 'Скорость под землёй'), 'tiles/s', 120, 5, 300),
      jet: length(t('Jet reach', 'Дальность струи'), JET),
      rise: knob(t('Rise delay', 'Задержка подъёма'), 'ticks', 4, 0, 30),
      duration: duration(90),
      flow: knob(t('Supply rate', 'Расход воды'), 'L/s', 8, 0, 60, 0.1, 'live'),
      damage: knob(t('Cutting damage', 'Урон струи'), 'HP/s', 37, 0, 300, 0.1, 'live'),
      push: knob(t('Continuous push', 'Сила струи'), 'tiles/s²', 11, 0, 100, 0.1),
    },
    behavior: { create: (): Mechanic => new Standpipe('W08') },
  },
  W09: {
    label: t('Sluice Gate', 'Шлюз'),
    description: t(
      'Burst on contact or set a curtain. It fires forward once when it catches a bolt, a bot crosses or time runs out.',
      'При попадании струя бьёт сразу, иначе ставит завесу. Она один раз стреляет вперёд при перехвате снаряда, проходе бота или по истечении времени.',
    ),
    tuning: {
      ...launch(10, 72),
      span: length(t('Curtain span', 'Ширина завесы'), 2),
      duration: duration(48),
      jet: length(t('Burst reach', 'Дальность выброса'), 4.5),
      damage: knob(t('Burst damage', 'Урон выброса'), 'HP', 36, 0, 200, 0.1),
      push,
    },
    behavior: { create: (): Mechanic => new Gate('W09') },
  },
} satisfies Family<Id>;
