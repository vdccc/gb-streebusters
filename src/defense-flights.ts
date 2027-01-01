import { clipDistance } from './expansion/contacts';
import { impulse, kickMech, projectileMass } from './flight';
import type { Game } from './game';
import { cellAt } from './grid';
import type { Building, Objective, Point } from './model';

const SPRAY_SPEED = 12;
const DROP_SPEED = 12.5;
const TAU = 2 * Math.PI;
const SPOKES = Array.from({ length: 96 }, (_, i) => ({
  x: Math.cos((TAU * i) / 96),
  z: Math.sin((TAU * i) / 96),
}));

function inside(building: Building | undefined, x: number, z: number) {
  return (
    building && Math.abs(x - building.x) < building.w / 2 && Math.abs(z - building.z) < building.d / 2
  );
}

// Traverse only this tick's segment. The target building is a legal landing
// site, not a wall in front of its own centre.
function obstruction(
  game: Game,
  x: number,
  z: number,
  ux: number,
  uz: number,
  length: number,
  motion: number,
  blocked: Game['shotBlocked'],
  lot?: Objective,
  roof?: Building,
) {
  const cover = game.covers.length
    ? clipDistance(x, z, ux, uz, length, game.covers, 0, motion)
    : Infinity;
  const sx = Math.sign(ux);
  const sz = Math.sign(uz);
  let col = Math.floor(x);
  let row = Math.floor(z);
  let t = 0;
  while (t <= length && t < cover) {
    const tile = cellAt(col, row);
    if (blocked(tile) && !inside(lot, col + 0.5, row + 0.5) && !inside(roof, col + 0.5, row + 0.5))
      return t;
    const tx = sx ? (col + (sx > 0 ? 1 : 0) - x) / ux : Infinity;
    const tz = sz ? (row + (sz > 0 ? 1 : 0) - z) / uz : Infinity;
    if (tx <= tz) col += sx;
    if (tz <= tx) row += sz;
    t = Math.min(tx, tz);
  }
  return cover;
}

class SludgePacket {
  readonly kind = 'drone';
  readonly from: Point;
  private readonly roof?: Building;
  readonly range: number;
  speed = DROP_SPEED;
  mass = projectileMass(2.4, DROP_SPEED);
  progress = 0;
  x: number;
  z: number;

  constructor(
    game: Game,
    at: Point,
    readonly impact: Point,
    readonly damage: number,
    readonly lot?: Objective,
  ) {
    this.x = at.x;
    this.z = at.z;
    this.from = { x: at.x, z: at.z };
    // A drone may release a drop above a roof before crossing its edge.
    if (game.shotBlocked(cellAt(at.x, at.z))) {
      const beneath = (b: Building) => inside(b, at.x, at.z);
      this.roof = game.map.buildings.find(beneath) ?? game.map.objectives.find(beneath);
    }
    // Include the fall from drone height, even for a vertical drop.
    this.range = Math.hypot(impact.x - at.x, impact.z - at.z, 1.1);
  }

  advance(game: Game, dt: number) {
    const step = dt * this.speed;
    const length = Math.min(step, (1 - this.progress) * this.range);
    const dx = (this.impact.x - this.from.x) / this.range;
    const dz = (this.impact.z - this.from.z) / this.range;
    const stop = obstruction(
      game,
      this.x,
      this.z,
      dx,
      dz,
      length,
      length / step,
      game.shotBlocked,
      this.lot,
      this.roof,
    );
    if (stop <= length) {
      game.signal('hit', { x: this.x + dx * stop, z: this.z + dz * stop }, 0.4);
      return 'blocked';
    }

    this.progress = Math.min(1, this.progress + step / this.range);
    this.x = this.from.x + dx * this.progress * this.range;
    this.z = this.from.z + dz * this.progress * this.range;
    if (this.progress < 1) return 'flying';
    return 'landed';
  }

  kick(game: Game) {
    const dx = (this.impact.x - this.from.x) / this.range;
    const dz = (this.impact.z - this.from.z) / this.range;
    kickMech(game.player, dx, dz, this.mass * this.speed);
  }
}

class Spray {
  readonly x: number;
  readonly z: number;
  readonly damage: number;
  readonly cleaning: number;
  readonly range: number;
  readonly mass: number;
  speed = SPRAY_SPEED;
  radius = 0;
  private readonly stops = new Float32Array(SPOKES.length).fill(Infinity);
  private readonly ahead = new Set<Point>();

  constructor(
    game: Game,
    at: Point,
    dt: number,
    readonly pressure: number,
    readonly extra: boolean,
    readonly deposited: Map<Point, number>,
  ) {
    this.x = at.x;
    this.z = at.z;
    const { radius, damage } = game.rules.defense.sprinkler;
    this.range = radius;
    this.damage = (dt * damage + (extra ? 5 : 0)) * pressure;
    this.cleaning = (dt * 0.55 + (extra ? 0.38 : 0)) * pressure;
    this.mass = projectileMass((dt * 0.6 + (extra ? 0.5 : 0)) * pressure, SPRAY_SPEED);
    game.clean(cellAt(at.x, at.z), this.cleaning);
    if (extra) game.signal('pulse', at, radius * (0.65 + pressure * 0.35));
  }

  private reaches(dx: number, dz: number, gap: number) {
    const spoke = Math.round((Math.atan2(dz, dx) / TAU + 1) * SPOKES.length);
    return gap < this.stops[spoke % SPOKES.length];
  }

  advance(game: Game, dt: number) {
    const start = this.radius;
    const step = this.speed * dt;
    this.radius = Math.min(this.range, start + step);
    const length = this.radius - start;
    // Water cut off by a passing screen stays cut off after it moves away.
    for (let i = 0; i < SPOKES.length; i++) {
      if (this.stops[i] !== Infinity) continue;
      const { x, z } = SPOKES[i];
      this.stops[i] =
        start +
        obstruction(
          game,
          this.x + x * start,
          this.z + z * start,
          x,
          z,
          length,
          length / step,
          game.sprinklerBlocked,
        );
    }

    const r = Math.floor(this.radius + 1e-8);
    for (let z = -r; z <= r; z++) {
      for (let x = -r; x <= r; x++) {
        const d2 = x * x + z * z;
        if (d2 <= start * start + 1e-8 || d2 > this.radius * this.radius + 1e-8) continue;
        if (this.reaches(x, z, Math.sqrt(d2))) game.clean(cellAt(this.x + x, this.z + z), this.cleaning);
      }
    }
  }

  contact(unit: Point, previous: number) {
    const dx = unit.x - this.x;
    const dz = unit.z - this.z;
    const gap = Math.hypot(dx, dz);
    if (gap > this.radius + 1e-8) {
      if (gap <= this.range + 1) this.ahead.add(unit);
      return 0;
    }
    if (gap < previous && !this.ahead.has(unit)) return 0;
    if (gap >= this.range || !this.reaches(dx, dz, gap)) return 0;
    // Heads fired together can arrive on different ticks; only top up the
    // strongest dose already delivered to this hull by this volley.
    const paid = this.deposited.get(unit) ?? 0;
    if (paid >= this.damage) return 0;
    this.deposited.set(unit, this.damage);
    return this.damage - paid;
  }

  push(damage: number) {
    return impulse(this.mass, this.speed, 1) * (damage / this.damage);
  }
}

export class DefenseFlights {
  readonly siege: SludgePacket[] = [];
  readonly sprays: Spray[] = [];

  clear() {
    this.siege.length = this.sprays.length = 0;
  }

  drop(game: Game, from: Point, at: Point, damage: number, lot?: Objective) {
    this.siege.push(new SludgePacket(game, from, at, damage, lot));
  }

  spray(game: Game, at: Point, dt: number, pressure: number, extra: boolean) {
    const last = this.sprays.at(-1);
    const deposited = last?.radius === 0 ? last.deposited : new Map<Point, number>();
    this.sprays.push(new Spray(game, at, dt, pressure, extra, deposited));
  }
}
