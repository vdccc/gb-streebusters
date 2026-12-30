import { conductingCells } from '../conduction';
import { cellAt } from '../grid';
import { t } from '../i18n';
import type { Deployable, Enemy, Point, Tile } from '../model';
import { knob, type Family, type Mechanic } from './behavior';
import { clipDistance, type Cover } from './contacts';
import type { CombatContext, Device, Footprint } from './contracts';

type Id = 'S06' | 'S07' | 'S08' | 'S09' | 'S10';
type Ctx = CombatContext;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const point = (p: Point) => ({ x: p.x, z: p.z });
const tell = (ticks = 60) => knob(t('Warning', 'Предупреждение'), 'ticks', ticks, 1, 300);
const range = (tiles: number) => knob(t('Range', 'Радиус'), 'tiles', tiles, 1, 16, 0.25);
const duration = (ticks: number) => knob(t('Duration', 'Длительность'), 'ticks', ticks, 1, 300);

interface Action {
  tell: number;
  update(age: number): boolean;
  release?(): void;
}

type Start = (ctx: Ctx, actor: Enemy) => Action | undefined;

function intervention(start: Start) {
  return {
    create(): Mechanic {
      let action: Action | undefined;
      let owner: Enemy | undefined;
      let began = 0;
      let seekingSince = -1;
      function finish(ctx: Ctx) {
        action?.release?.();
        action = undefined;
        if (!owner) return;
        const state = ctx.status(owner);
        state.attacking = false;
        state.exit = true;
        state.phase = 'exit';
        state.remaining = 0;
      }
      return {
        intent(ctx, { actor }) {
          if (!actor || ctx.status(actor).exit) return;
          if (actor.hp <= 0) return finish(ctx);
          const state = ctx.status(actor);
          if (!action) {
            owner = actor;
            if (seekingSince < 0) seekingSince = ctx.tick;
            const search = ctx.tick - seekingSince;
            if (search >= 300) return finish(ctx);
            if (search % 6) return;
            action = start(ctx, actor);
            if (!action) {
              state.phase = 'seek';
              return;
            }
            began = ctx.tick;
            ctx.signal('latch', actor);
          }
          const age = ctx.tick - began;
          state.attacking = start !== pace;
          state.phase = age < action.tell ? 'announce' : 'commit';
          state.remaining = Math.max(0, action.tell - age);
          if (!action.update(age)) finish(ctx);
        },
        wreck(ctx, unit) {
          if (owner === unit) finish(ctx);
        },
        endWave: finish,
      };
    },
  };
}

function mark(
  ctx: Ctx,
  owner: Enemy,
  source: Id,
  ordinal: number,
  shape: Footprint['shape'],
  from: Point,
  end: Point,
  radius: number,
  ticks: number,
  target?: Enemy,
  active = false,
) {
  const cue: Footprint = {
    id: owner.id * 1000 + ordinal,
    source,
    shape,
    x: from.x,
    z: from.z,
    end: point(end),
    radius,
    remaining: ticks,
    duration: ticks,
    target: target?.id,
  };
  if (active) ctx.effect(cue);
  else ctx.intent(cue);
  return cue;
}

function available(ctx: Ctx, unit: Enemy) {
  return unit.hp > 0 && !ctx.status(unit).received && !unit.windup && !unit.roll;
}

function pace(ctx: Ctx, actor: Enemy): Action | undefined {
  const { tell, duration, radius, bonus } = ctx.rules.mechanic.S06;
  const inReach = (unit: Enemy) => distance(actor, unit) <= radius && ctx.visible(actor, unit);
  const pair = ctx.lights.filter((unit) => available(ctx, unit) && inReach(unit));
  if (!pair.length) return;
  pair.sort((a, b) => distance(actor, a) - distance(actor, b) || a.id - b.id);
  if (pair.length > 2) pair.length = 2;
  let ring = mark(ctx, actor, 'S06', 0, 'ring', actor, actor, radius, tell);
  const arrows = pair.map((unit, i) =>
    mark(ctx, actor, 'S06', i + 1, 'line', actor, unit, 0.12, tell, unit),
  );
  function detach(i: number) {
    arrows[i].remaining = 0;
    const state = ctx.status(pair[i]);
    if (state.speedUntil === end) state.speedUntil = ctx.tick;
    pair.splice(i, 1);
    arrows.splice(i, 1);
  }
  const end = ctx.tick + tell + duration;
  return {
    tell,
    update(age) {
      if (age >= tell + duration) return false;
      if (age === tell)
        ring = mark(ctx, actor, 'S06', 0, 'ring', actor, actor, radius, duration, undefined, true);
      ring.x = ring.end.x = actor.x;
      ring.z = ring.end.z = actor.z;
      for (let i = pair.length - 1; i >= 0; i--) {
        const unit = pair[i];
        if (unit.hp <= 0 || !inReach(unit) || (age <= tell && !available(ctx, unit))) {
          detach(i);
          continue;
        }
        if (age === tell) {
          Object.assign(ctx.status(unit), { received: true, speed: 1 + bonus / 100, speedUntil: end });
          arrows[i] = mark(ctx, actor, 'S06', i + 1, 'line', actor, unit, 0.12, duration, unit, true);
        }
        const arrow = arrows[i];
        arrow.x = actor.x;
        arrow.z = actor.z;
        arrow.end.x = unit.x;
        arrow.end.z = unit.z;
      }
      return pair.length > 0;
    },
    release() {
      ring.remaining = 0;
      while (pair.length) detach(pair.length - 1);
    },
  };
}

function serviceArea(ctx: Ctx, p: Point, radius: number) {
  for (const tap of ctx.game.map.taps) if (tap.active && distance(tap, p) < 1.85 + radius) return true;
  for (const b of ctx.game.deployables)
    if (b.kind === 'tap' && b.hp > 0 && distance(b, p) < 1.85 + radius) return true;
  return false;
}

function wick(ctx: Ctx, actor: Enemy): Action | undefined {
  const { tell, range } = ctx.rules.mechanic.S07;
  const { game } = ctx;
  const cells = new Int16Array(25),
    parents = new Int8Array(25),
    depths = new Uint8Array(25);
  function circuit(box: Deployable) {
    return conductingCells(game.map, cellAt(box.x, box.z), game.blocked, cells, parents, depths);
  }
  function eligible(tile: Tile) {
    return tile.ground === 'road' && !serviceArea(ctx, tile, 0.5) && distance(actor, tile) <= range;
  }
  for (const box of game.deployables) {
    if (box.kind !== 'cabinet' || box.hp <= 0 || distance(actor, box) > range + 3) continue;
    const count = circuit(box);
    const pair: Tile[] = [];
    for (let i = 1; i < count && pair.length < 2; i++) {
      const tile = game.map.tiles[cells[i]];
      if (eligible(tile)) pair.push(tile);
    }
    if (pair.length !== 2) continue;
    const marks = pair.map((tile, i) => mark(ctx, actor, 'S07', i, 'box', tile, tile, 0.5, tell));
    return {
      tell,
      update(age) {
        if (box.hp <= 0) return false;
        if (age < tell) return true;
        const n = circuit(box);
        for (const tile of pair) {
          const slot = cells.indexOf(cellAt(tile.x, tile.z));
          if (slot <= 0 || slot >= n || !eligible(tile)) return false;
        }
        for (const tile of pair) tile.wet = 0;
        ctx.signal('skid', pair[0]);
        return false;
      },
      release() {
        for (const cue of marks) cue.remaining = 0;
      },
    };
  }
}

function tarp(ctx: Ctx, actor: Enemy): Action | undefined {
  const { tell, duration, offset } = ctx.rules.mechanic.S08;
  const dx = ctx.player.x - actor.x,
    dz = ctx.player.z - actor.z;
  const acrossX = Math.abs(dx) <= Math.abs(dz);
  const center = {
    x: actor.x + (acrossX ? 0 : Math.sign(dx) * offset),
    z: actor.z + (acrossX ? Math.sign(dz) * offset : 0),
  };
  const halfX = acrossX ? 0.5 : 0.05,
    halfZ = acrossX ? 0.05 : 0.5;
  const bounds = {
    minX: center.x - halfX,
    maxX: center.x + halfX,
    minZ: center.z - halfZ,
    maxZ: center.z + halfZ,
  };
  const screen: Cover = { id: actor.id * 1000, kind: 'screen', current: bounds, previous: bounds };
  const from = { x: bounds.minX, z: bounds.minZ },
    to = { x: bounds.maxX, z: bounds.maxZ };
  if (acrossX) from.z = to.z = center.z;
  else from.x = to.x = center.x;
  const screens = [screen];
  function safe() {
    if (serviceArea(ctx, center, 0.5) || !ctx.visible(actor, center)) return false;
    for (const p of [from, center, to]) {
      const cell = cellAt(p.x, p.z);
      if (ctx.game.blocked(cell) || ctx.game.map.tiles[cell].reserved) return false;
    }
    for (const unit of ctx.units) {
      if (!unit.windup || !unit.impact) continue;
      const d = distance(unit, unit.impact);
      if (
        d &&
        clipDistance(
          unit.x,
          unit.z,
          (unit.impact.x - unit.x) / d,
          (unit.impact.z - unit.z) / d,
          d,
          screens,
        ) <= d
      )
        return false;
    }
    return true;
  }
  if (!safe()) return;
  let cue = mark(ctx, actor, 'S08', 0, 'line', from, to, 0.05, tell);
  return {
    tell,
    update(age) {
      if (age === tell) {
        if (!safe()) return false;
        ctx.game.covers.push(screen);
        cue = mark(ctx, actor, 'S08', 0, 'line', from, to, 0.05, duration, undefined, true);
        ctx.signal('clack', center);
      }
      return age < tell + duration;
    },
    release() {
      cue.remaining = 0;
      const i = ctx.game.covers.indexOf(screen);
      if (i >= 0) ctx.game.covers.splice(i, 1);
    },
  };
}

// Probe each slide on a detached point so a blocked path never moves a passenger halfway.
function clear(ctx: Ctx, unit: Enemy, from: Point, to: Point) {
  const radius = ctx.rules.enemy[unit.kind].radius;
  const at = point(from);
  const steps = Math.ceil(distance(from, to) * 8);
  for (let i = 0; i < steps; i++) {
    ctx.move(at, (to.x - from.x) / steps, (to.z - from.z) / steps, radius);
    if (serviceArea(ctx, at, radius)) return false;
  }
  if (distance(at, to) > 1e-6 || distance(ctx.player, to) < radius + 0.25) return false;
  for (const other of ctx.units) {
    if (unit === other || other.hp <= 0) continue;
    if (distance(to, other) < radius + ctx.rules.enemy[other.kind].radius) return false;
  }
  return true;
}

function winch(ctx: Ctx, actor: Enemy): Action | undefined {
  const { tell, range, pull, duration } = ctx.rules.mechanic.S09;
  for (const unit of ctx.lights) {
    if (!available(ctx, unit) || unit.hp >= unit.capacity || distance(actor, unit) > range) continue;
    const connected = () =>
      unit.hp > 0 && !unit.windup && distance(actor, unit) <= range && ctx.visible(actor, unit);
    if (!connected()) continue;
    const destination = () => {
      const scale = pull / distance(actor, unit);
      return { x: unit.x + (actor.x - unit.x) * scale, z: unit.z + (actor.z - unit.z) * scale };
    };
    if (distance(actor, unit) <= pull || !clear(ctx, unit, unit, destination())) continue;
    let cable = mark(ctx, actor, 'S09', 0, 'line', actor, unit, 0.08, tell, unit);
    const end = ctx.tick + tell + duration;
    let stepX = 0,
      stepZ = 0;
    return {
      tell,
      update(age) {
        if (!connected() || age >= tell + duration) return false;
        if (age <= tell && (!available(ctx, unit) || unit.hp >= unit.capacity)) return false;
        if (age === tell) {
          if (distance(actor, unit) <= pull) return false;
          const to = destination();
          if (!clear(ctx, unit, unit, to)) return false;
          stepX = (to.x - unit.x) / duration;
          stepZ = (to.z - unit.z) / duration;
          Object.assign(ctx.status(unit), { received: true, heldUntil: end });
          cable = mark(ctx, actor, 'S09', 0, 'line', actor, unit, 0.08, duration, unit, true);
          ctx.signal('spool', actor);
        }
        if (age >= tell) ctx.move(unit, stepX, stepZ, ctx.rules.enemy[unit.kind].radius);
        cable.x = actor.x;
        cable.z = actor.z;
        cable.end.x = unit.x;
        cable.end.z = unit.z;
        return true;
      },
      release() {
        cable.remaining = 0;
        if (ctx.status(unit).heldUntil === end) ctx.status(unit).heldUntil = ctx.tick;
      },
    };
  }
}

function shortcut(ctx: Ctx, unit: Enemy, entrance: Point, exit: Point) {
  for (const lot of ctx.game.map.objectives) if (lot.hp > 0 && distance(lot, exit) <= 3.6) return false;
  const reach = (ctx.rules.enemy[unit.kind].radius + 0.76) * 1.1;
  return (
    distance(exit, ctx.player) > reach && ctx.visible(entrance, exit) && clear(ctx, unit, entrance, exit)
  );
}

function toll(ctx: Ctx, actor: Enemy): Action | undefined {
  const { tell, range, skip, hp } = ctx.rules.mechanic.S10;
  const { navigation, map } = ctx.game;
  for (const unit of ctx.lights) {
    if (unit.kind !== 'clerk' || !available(ctx, unit) || distance(actor, unit) > range) continue;
    let index = cellAt(unit.x, unit.z);
    const approach = Math.floor((ctx.rules.enemy.clerk.speed * tell) / 60);
    for (let i = 0; i < approach; i++) index = navigation.next(index);
    const entrance = map.tiles[index];
    const next = map.tiles[navigation.next(index)];
    if (next === entrance || serviceArea(ctx, entrance, 0.5)) continue;
    const exit = {
      x: entrance.x + (next.x - entrance.x) * skip,
      z: entrance.z + (next.z - entrance.z) * skip,
    };
    const exitDepth = navigation.distance[cellAt(exit.x, exit.z)];
    if (exitDepth < 1 || exitDepth >= navigation.distance[index] || !shortcut(ctx, unit, entrance, exit))
      continue;
    const gates = [entrance, exit].map(
      (p, i): Device => ({
        ...point(p),
        id: actor.id * 1000 + i,
        source: 'S10',
        owner: actor.id,
        radius: 0.45,
        hp,
        remaining: tell + 1,
      }),
    );
    ctx.devices.push(...gates);
    const cue = mark(ctx, actor, 'S10', 2, 'line', entrance, exit, 0.45, tell, unit);
    return {
      tell,
      update(age) {
        if (!available(ctx, unit) || gates.some((gate) => gate.hp <= 0)) return false;
        if (age < tell) return true;
        if (distance(unit, entrance) > 0.75) return false;
        const dx = exit.x - entrance.x,
          dz = exit.z - entrance.z;
        const landing = { x: unit.x + dx, z: unit.z + dz };
        if (!shortcut(ctx, unit, unit, landing)) return false;
        ctx.move(unit, dx, dz, ctx.rules.enemy.clerk.radius);
        ctx.status(unit).received = true;
        ctx.signal('hoist', exit);
        return false;
      },
      release() {
        cue.remaining = 0;
        for (const gate of gates) gate.hp = 0;
      },
    };
  }
}

export const entries = {
  S06: {
    label: t('Pace Cart', 'Темповик'),
    description: t(
      'Two escorts walk 15% faster for 2 s. Push them out of the drum ring.',
      'Два робота идут на 15% быстрее 2 с. Вытолкни их за кольцо барабана.',
    ),
    tuning: {
      tell: tell(),
      duration: duration(120),
      radius: range(2),
      bonus: knob(t('Walking bonus', 'Прибавка к скорости ходьбы'), '%', 15, 0, 100),
    },
    behavior: intervention(pace),
  },
  S07: {
    label: t('Wick Wagon', 'Промокашка на колёсах'),
    description: t(
      'Dries two road tiles in a Switchbox circuit. Spray the gap to reconnect it.',
      'Сушит две клетки дороги в цепи щитка. Залей разрыв водой, чтобы вернуть ток.',
    ),
    tuning: { tell: tell(), range: range(6) },
    behavior: intervention(wick),
  },
  S08: {
    label: t('Tarpaulin', 'Брезент'),
    description: t(
      'A curtain stops jets and enemy fire for 2 s. Walk through it.',
      'Завеса на 2 с задержит и струи, и вражеские выстрелы. Сквозь неё можно пройти.',
    ),
    tuning: {
      tell: tell(),
      duration: duration(120),
      offset: knob(t('Arm reach', 'Вылет рычага'), 'tiles', 1, 0.75, 3, 0.25),
    },
    behavior: intervention(tarp),
  },
  S09: {
    label: t('Return Winch', 'Лебёдка'),
    description: t(
      'Reels a wounded escort back two tiles. Fire along the cable or let freight cut it.',
      'Тянет раненого робота назад на две клетки. Стреляй вдоль троса или дождись, пока вагон оборвёт его.',
    ),
    tuning: {
      tell: tell(),
      range: range(8),
      duration: duration(12),
      pull: knob(t('Pull distance', 'Длина тяги'), 'tiles', 2, 0.5, 5, 0.25),
    },
    behavior: intervention(winch),
  },
  S10: {
    label: t('Toll Booth', 'Турникет'),
    description: t(
      'A Clerk skips two clear tiles after 1.5 s. Spray either ticket arch.',
      'Через 1,5 с клерк перескочит две свободные клетки. Сбей струёй любую арку.',
    ),
    tuning: {
      tell: tell(90),
      range: range(6),
      skip: knob(t('Shortcut', 'Сокращение пути'), 'tiles', 2, 1, 5),
      hp: knob(t('Arch health', 'Прочность арки'), 'HP', 6, 1, 60),
    },
    behavior: intervention(toll),
  },
} satisfies Family<Id>;
