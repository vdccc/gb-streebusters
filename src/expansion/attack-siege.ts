import { impulse, kickMech, projectileMass } from '../flight';
import { cellAt } from '../grid';
import { t } from '../i18n';
import type { Enemy, Objective, Point } from '../model';
import { knob, type Family, type Mechanic } from './behavior';
import type { CombatContext, Device, Footprint } from './contracts';
import { clipSegment } from './contacts';

type Siege = 'A11' | 'A12' | 'A13' | 'A14' | 'A15';
type Start = (ctx: CombatContext, actor: Enemy, damage: number) => Attack | undefined;
interface Attack {
  recovery: number;
  step(): boolean;
  clear(): void;
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
function along(a: Point, b: Point, length: number) {
  const scale = length / (distance(a, b) || 1);
  return { x: a.x + (b.x - a.x) * scale, z: a.z + (b.z - a.z) * scale };
}

function machine(id: Siege, start: Start) {
  return {
    create(): Mechanic {
      let attack: Attack | undefined;
      let ready = 0;
      return {
        intent(ctx, { actor }) {
          if (!actor) return;
          const state = ctx.status(actor);
          state.attacking = true;
          if (ctx.tick < ready) {
            state.remaining = ready - ctx.tick;
            return;
          }
          if (!attack) {
            state.phase = undefined;
            state.remaining = undefined;
            state.attacking = false;
            if (actor.hp <= 0 || actor.stun || actor.windup > 0) return;
            attack = start(ctx, actor, ctx.rules.enemy[id].hit * (1 + ctx.game.pressure * 0.07));
            if (!attack) return;
            state.attacking = true;
          }
          if (!attack.step()) return;
          attack.clear();
          ctx.release(actor.id);
          ready = ctx.tick + attack.recovery;
          state.phase = 'recovery';
          state.remaining = attack.recovery;
          attack = undefined;
        },
        endWave() {
          attack?.clear();
          attack = undefined;
          ready = 0;
        },
      };
    },
  };
}

function lock(
  ctx: CombatContext,
  actor: Enemy,
  source: Siege,
  from: Point,
  end: Point,
  radius: number,
  warn: number,
  active: number,
  propertyIndex?: number,
) {
  const strike = ctx.tick + warn;
  const origin = { x: from.x, z: from.z };
  if (
    !ctx.reserve({
      actorId: actor.id,
      kind: source,
      strike,
      end: strike + active,
      propertyIndex,
      strips: [{ from: origin, to: end, radius }],
    })
  )
    return;
  actor.facing = Math.atan2(end.x - actor.x, end.z - actor.z);
  const state = ctx.status(actor);
  state.aim = end;
  state.commitTick = ctx.tick;
  const devices: Device[] = [];
  const marks: Footprint[] = [];
  ctx.signal('compress', actor);
  return {
    strike,
    phase(name: string, until: number) {
      state.phase = name;
      state.remaining = until - ctx.tick;
    },
    mark(shape: Footprint['shape'], point: Point, size: number, duration: number, to: Point = point) {
      const mark: Footprint = {
        id: actor.id * 1000 + 100 + marks.length,
        source,
        shape,
        x: point.x,
        z: point.z,
        end: to,
        radius: size,
        remaining: duration,
        duration,
        target: propertyIndex,
      };
      marks.push(mark);
      ctx.intent(mark);
      return mark;
    },
    device(point: Point, size: number, hp: number, duration: number) {
      const device: Device = {
        id: actor.id * 1000 + devices.length + 1,
        source,
        owner: actor.id,
        x: point.x,
        z: point.z,
        hp,
        radius: size,
        remaining: duration + 1,
      };
      devices.push(device);
      ctx.devices.push(device);
      return device;
    },
    clear() {
      for (const device of devices) device.hp = 0;
      for (const mark of marks) mark.remaining = 0;
      state.aim = undefined;
      state.commitTick = undefined;
    },
  };
}

function shock(ctx: CombatContext, at: Point, momentum: number) {
  const gap = distance(at, ctx.player);
  if (!gap) return;
  kickMech(ctx.player, (ctx.player.x - at.x) / gap, (ctx.player.z - at.z) / gap, momentum);
}

const bellows: Start = (ctx, actor, damage) => {
  const k = ctx.rules.mechanic.A11;
  if (distance(actor, ctx.player) > k.travel + k.radius || !ctx.visible(actor, ctx.player)) return;
  const origin = { x: actor.x, z: actor.z };
  const center = along(origin, ctx.player, k.travel);
  const flight = Math.ceil((60 * k.travel) / k.speed);
  const ring = lock(ctx, actor, 'A11', center, center, k.radius, k.warn + flight, 1);
  if (!ring) return;
  ring.mark('ring', center, k.radius, k.warn + flight);
  ring.mark('ring', center, Math.max(0, k.radius - k.width), k.warn + flight);
  const capsule = ring.mark('line', origin, 0.16, k.warn + flight, center);
  const launch = ring.strike - flight;
  return {
    recovery: k.recovery,
    clear: ring.clear,
    step() {
      if (ctx.tick < launch) {
        ring.phase('compress', launch);
        return actor.hp <= 0;
      }
      if (ctx.tick === launch) {
        if (actor.hp <= 0) return true;
        ctx.signal('volley', origin);
        capsule.shape = 'disk';
        capsule.end = { x: origin.x, z: origin.z };
      }
      ring.phase('flight', ring.strike);
      const fraction = Math.min(1, ((ctx.tick - launch) * k.speed) / (60 * k.travel));
      const next = capsule.end;
      next.x = origin.x + (center.x - origin.x) * fraction;
      next.z = origin.z + (center.z - origin.z) * fraction;
      if (ctx.clip(capsule, next, 0.16, true) + 1e-6 < distance(capsule, next)) return true;
      capsule.x = next.x;
      capsule.z = next.z;
      if (ctx.tick < ring.strike) return false;
      ctx.signal('burst', center);
      const gap = distance(ctx.player, center);
      if (gap <= k.radius && gap >= k.radius - k.width && ctx.visible(center, ctx.player)) {
        ctx.hurt(damage, 'A11');
        shock(ctx, center, impulse(projectileMass(4, 10), k.speed, 1));
      }
      return true;
    },
  };
};

const hotCart: Start = (ctx, actor, damage) => {
  const k = ctx.rules.mechanic.A12;
  if (distance(actor, ctx.player) > k.range || !ctx.visible(actor, ctx.player)) return;
  const center = { x: ctx.player.x, z: ctx.player.z };
  if (ctx.game.map.taps.some((tap) => tap.active && distance(tap, center) <= k.radius + 1.85)) return;
  const pour = lock(ctx, actor, 'A12', center, center, k.radius, k.warn, k.duration);
  if (!pour) return;
  pour.mark('disk', center, k.radius, k.warn);
  const until = pour.strike + k.duration;
  let pool: Device | undefined;
  let inside = false;
  return {
    recovery: k.recovery,
    clear: pour.clear,
    step() {
      if (!pool) {
        if (actor.hp <= 0) return true;
        pour.phase('tip', pour.strike);
        if (ctx.tick < pour.strike) return false;
        pool = pour.device(center, k.radius, k.hp, k.duration);
        pour.mark('disk', center, k.radius, k.duration);
        ctx.signal('sludge', center);
      }
      if (pool.hp <= 0 || ctx.tick >= until) return true;
      pour.phase('pool', until);
      const touching = distance(ctx.player, center) <= k.radius && ctx.visible(center, ctx.player);
      if (touching && !inside) ctx.hurt(damage, 'A12');
      inside = touching;
      return false;
    },
  };
};

function edgeDistance(p: Point, lot: Objective) {
  return Math.hypot(
    Math.max(0, Math.abs(p.x - lot.x) - lot.w / 2),
    Math.max(0, Math.abs(p.z - lot.z) - lot.d / 2),
  );
}
function nearestLot(ctx: CombatContext, actor: Enemy, range: number) {
  const lots = ctx.game.map.objectives;
  let best = -1;
  for (let i = 0; i < lots.length; i++) {
    if (!ctx.game.attackable(i)) continue;
    const d = edgeDistance(actor, lots[i]);
    if (d > range || (best >= 0 && d === range)) continue;
    best = i;
    range = d;
  }
  return best;
}

const cutter: Start = (ctx, actor, damage) => {
  const k = ctx.rules.mechanic.A13;
  const index = nearestLot(ctx, actor, k.range);
  if (index < 0) return;
  const lot = ctx.game.map.objectives[index];
  const sx = actor.x >= lot.x ? 1 : -1;
  const sz = actor.z >= lot.z ? 1 : -1;
  const corner = { x: lot.x + (sx * lot.w) / 2, z: lot.z + (sz * lot.d) / 2 };
  const left = { x: corner.x + sx * 0.5, z: corner.z - sz * 0.5 };
  const right = { x: corner.x - sx * 0.5, z: corner.z + sz * 0.5 };
  if (ctx.game.blocked(cellAt(left.x, left.z)) || ctx.game.blocked(cellAt(right.x, right.z))) return;
  if (!ctx.visible(actor, left) && !ctx.visible(actor, right)) return;
  const clamp = lock(ctx, actor, 'A13', corner, corner, 0, k.warn, 1, index);
  if (!clamp) return;
  const jaws = [left, right].map((point) => ({
    device: clamp.device(point, 0.38, k.hp, k.warn),
    mark: clamp.mark('line', actor, 0.18, k.warn, point),
  }));
  ctx.signal('latch', corner);
  return {
    recovery: k.recovery,
    clear: clamp.clear,
    step() {
      if (actor.hp <= 0 || !ctx.game.attackable(index)) return true;
      clamp.phase('clamp', clamp.strike);
      let intact = 0;
      for (const jaw of jaws) {
        if (jaw.device.hp <= 0) jaw.mark.remaining = 0;
        else intact++;
      }
      if (!intact) return true;
      if (ctx.tick < clamp.strike) return false;
      for (const jaw of jaws) {
        if (jaw.device.hp <= 0) continue;
        ctx.game.damageObjective(index, damage / 2);
        ctx.signal('clack', jaw.device);
      }
      return true;
    },
  };
};

function blast(
  ctx: CombatContext,
  at: Point,
  source: 'A14' | 'A15',
  damage: number,
  radius: number,
  index: number,
  momentum: number,
  blocked = false,
) {
  ctx.signal('burst', at);
  if (distance(at, ctx.player) <= radius && ctx.visible(at, ctx.player)) {
    ctx.hurt(damage, source);
    shock(ctx, at, momentum);
  }
  if (!blocked && edgeDistance(at, ctx.game.map.objectives[index]) <= radius)
    ctx.game.damageObjective(index, damage);
}

function landing(ctx: CombatContext, actor: Enemy, lot: Objective) {
  let target: Point | undefined;
  let best = Infinity;
  for (const sign of [-1, 1]) {
    for (const point of [
      { x: lot.x + sign * (lot.w / 2 + 0.5), z: lot.z },
      { x: lot.x, z: lot.z + sign * (lot.d / 2 + 0.5) },
    ]) {
      const gap = distance(actor, point);
      if (gap >= best || ctx.game.blocked(cellAt(point.x, point.z))) continue;
      best = gap;
      target = point;
    }
  }
  return target;
}

const mortar: Start = (ctx, actor, damage) => {
  const k = ctx.rules.mechanic.A14;
  const index = nearestLot(ctx, actor, k.range);
  if (index < 0) return;
  const target = landing(ctx, actor, ctx.game.map.objectives[index]);
  if (!target) return;
  const speed = (7 * 60) / k.flight;
  const flight = Math.max(1, Math.ceil((distance(actor, target) * 60) / speed));
  const momentum = impulse(projectileMass(3, (7 * 60) / 36), speed, 1);
  const lob = lock(ctx, actor, 'A14', target, target, k.radius, flight + k.fuse, 1, index);
  if (!lob) return;
  const land = lob.strike - k.fuse;
  const route = lob.mark('line', actor, 0.16, flight, target);
  lob.mark('disk', target, k.radius, flight);
  let parcel: Device | undefined;
  let danger: Footprint | undefined;
  const origin = { x: actor.x, z: actor.z };
  return {
    recovery: k.recovery,
    clear: lob.clear,
    step() {
      if (ctx.tick < land) {
        lob.phase('lob', land);
        const fraction = 1 - (land - ctx.tick) / flight;
        route.x = origin.x + (target.x - origin.x) * fraction;
        route.z = origin.z + (target.z - origin.z) * fraction;
        return false;
      }
      if (!parcel) {
        // The arc clears intervening walls, but a newly occupied landing site is solid.
        if (
          ctx.game.blocked(cellAt(target.x, target.z)) ||
          clipSegment(target, target, 0.32, ctx.covers, false)
        )
          return true;
        parcel = lob.device(target, 0.32, k.hp, k.fuse);
        parcel.pushable = true;
        danger = lob.mark('disk', parcel, k.radius, k.fuse);
        ctx.signal('latch', parcel);
      }
      lob.phase('fuse', lob.strike);
      if (danger) {
        danger.x = parcel.x;
        danger.z = parcel.z;
      }
      if (ctx.tick < lob.strike) return false;
      blast(ctx, parcel, 'A14', damage, k.radius, index, momentum);
      return true;
    },
  };
};

function wheelContact(ctx: CombatContext, wheel: Device, next: Point) {
  let first = clipSegment(wheel, next, wheel.radius, ctx.covers);
  let cell: number | undefined;
  const left = Math.floor(Math.min(wheel.x, next.x) - wheel.radius);
  const right = Math.floor(Math.max(wheel.x, next.x) + wheel.radius);
  const top = Math.floor(Math.min(wheel.z, next.z) - wheel.radius);
  const bottom = Math.floor(Math.max(wheel.z, next.z) + wheel.radius);
  for (let x = left; x <= right; x++)
    for (let z = top; z <= bottom; z++) {
      const id = cellAt(x, z);
      if (!ctx.game.blocked(id)) continue;
      const box = { minX: x, minZ: z, maxX: x + 1, maxZ: z + 1 };
      const contact = clipSegment(wheel, next, wheel.radius, [
        { id, kind: 'screen', previous: box, current: box },
      ]);
      if (!contact || (first && contact.fraction >= first.fraction)) continue;
      first = contact;
      cell = id;
    }
  if (first) return { at: first.point, cell };
}

const dolly: Start = (ctx, actor, damage) => {
  const k = ctx.rules.mechanic.A15;
  const index = nearestLot(ctx, actor, k.range);
  if (index < 0) return;
  const lot = ctx.game.map.objectives[index];
  const origin = { x: actor.x, z: actor.z };
  const lane = lock(ctx, actor, 'A15', origin, lot, k.radius, k.warn, k.duration + 1, index);
  if (!lane) return;
  const route = lane.mark('line', origin, 0.3, k.warn + k.duration, lot);
  const velocity = along(origin, lot, k.speed / 60);
  const momentum = impulse(projectileMass(5, 6), k.speed, 1);
  const dx = velocity.x - origin.x,
    dz = velocity.z - origin.z;
  const until = lane.strike + k.duration;
  let wheel: Device | undefined;
  const next = { x: 0, z: 0 };
  return {
    recovery: k.recovery,
    clear: lane.clear,
    step() {
      if (!wheel) {
        if (actor.hp <= 0) return true;
        lane.phase('lower', lane.strike);
        if (ctx.tick < lane.strike) return false;
        wheel = lane.device(origin, 0.3, k.hp, k.duration);
        ctx.signal('spool', wheel);
        return false;
      }
      if (wheel.hp <= 0) return true;
      lane.phase('roll', until);
      next.x = wheel.x + dx;
      next.z = wheel.z + dz;
      const contact = wheelContact(ctx, wheel, next);
      if (contact) {
        const { at, cell } = contact;
        const item = cell === undefined ? undefined : ctx.game.obstacle(cell);
        if (item) ctx.game.damageBuild(item, damage);
        const tile = cell === undefined ? undefined : ctx.game.map.tiles[cell];
        const building = tile && edgeDistance(tile, lot) === 0;
        blast(ctx, at, 'A15', damage, k.radius, index, momentum, !building);
        return true;
      }
      route.x = wheel.x = next.x;
      route.z = wheel.z = next.z;
      if (ctx.tick < until) return false;
      blast(ctx, wheel, 'A15', damage, k.radius, index, momentum);
      return true;
    },
  };
};

const recovery = knob(t('Recovery', 'Восстановление'), 'ticks', 90, 1);
const warn = (ticks: number) => knob(t('Warning', 'Предупреждение'), 'ticks', ticks, 1);
const range = (tiles: number) => knob(t('Range', 'Дальность'), 'tiles', tiles, 1, 30, 0.25);
const hp = (value: number) => knob(t('Durability', 'Прочность'), 'HP', value, 1, 100);
const speed = (value: number) => knob(t('Speed', 'Скорость'), 'tiles/s', value, 1, 30, 0.5);
const radius = knob(t('Blast radius', 'Радиус взрыва'), 'tiles', 1.25, 0.5, 4, 0.05);
export const entries = {
  A11: {
    label: t('Bellows', 'Мехи'),
    description: t(
      'A capsule bursts in a hollow ring. Step inside or back away.',
      'Капсула взрывается кольцом. Встань в центр или отойди за край.',
    ),
    tuning: {
      warn: warn(48),
      travel: knob(t('Flight distance', 'Дальность полёта'), 'tiles', 3, 1, 10, 0.25),
      speed: speed(10),
      radius: knob(t('Outer radius', 'Внешний радиус'), 'tiles', 1.5, 0.5, 4, 0.05),
      width: knob(t('Ring width', 'Ширина кольца'), 'tiles', 0.45, 0.05, 0.45, 0.05),
      recovery,
    },
    behavior: machine('A11', bellows),
  },
  A12: {
    label: t('Hot Cart', 'Литейная тележка'),
    description: t(
      'Burns once each time you enter the pool. Rinse it away or go around.',
      'Лужа обжигает при каждом входе. Смой её или объедь.',
    ),
    tuning: {
      warn: warn(60),
      range: range(5),
      duration: knob(t('Pool lifetime', 'Время до остывания'), 'ticks', 90, 1),
      radius: knob(t('Pool radius', 'Радиус лужи'), 'tiles', 1.25, 0.25, 4, 0.05),
      hp: hp(6),
      recovery,
    },
    behavior: machine('A12', hotCart),
  },
  A13: {
    label: t('Bolt Cutter', 'Болторез'),
    description: t(
      'Two jaws bite the building. Break one to halve the damage, both to stop it.',
      'Две клешни вгрызаются в здание. Сбей одну — урон сократится вдвое. Сбей обе — здание уцелеет.',
    ),
    tuning: { warn: warn(120), range: range(3), hp: hp(12), recovery },
    behavior: machine('A13', cutter),
  },
  A14: {
    label: t('Mail Mortar', 'Почтовый миномёт'),
    description: t(
      'A parcel arcs over cover. Push it away from the building before the fuse runs out.',
      'Посылка перелетает через укрытие. Оттолкни её струёй от здания до взрыва.',
    ),
    tuning: {
      flight: knob(t('Flight over 7 tiles', 'Полёт на 7 клеток'), 'ticks', 36, 1),
      fuse: knob(t('Fuse', 'Запал'), 'ticks', 90, 1),
      range: range(10),
      radius,
      hp: hp(6),
      recovery,
    },
    behavior: machine('A14', mortar),
  },
  A15: {
    label: t('Demolition Dolly', 'Тележка подрывника'),
    description: t(
      'The wheel explodes on the first obstacle. Destroy it with spray or block it with a planter.',
      'Колесо взрывается при первом ударе. Разбей его струёй или поставь на пути клумбу.',
    ),
    tuning: {
      warn: warn(60),
      duration: knob(t('Motor lifetime', 'Время работы мотора'), 'ticks', 180, 1),
      speed: speed(6),
      range: range(14),
      hp: hp(6),
      radius,
      recovery,
    },
    behavior: machine('A15', dolly),
  },
} satisfies Family<Siege>;
