import { t } from '../i18n';
import type { Enemy, Point, Signal } from '../model';
import { knob, type Family, type Mechanic } from './behavior';
import type { CombatContext, Device, Footprint, Status } from './contracts';
import type { Strip } from './intents';

type Kind = 'A01' | 'A02' | 'A03' | 'A04' | 'A05';
interface Cast {
  ctx: CombatContext;
  actor: Enemy;
  status: Status;
  source: Kind;
  start: number;
  origin: Point;
  axis: Point;
  damage: number;
  scripted: boolean;
  distance: number;
}
interface Sequence {
  duration: number;
  step(age: number): void;
  finish?(): void;
}

const ticks = t('ticks', 'такты');
const tiles = t('tiles', 'кл.');
const recovery = knob(t('Recovery', 'Пауза'), ticks, 90, 1);
const tell = (n: number) => knob(t('Warning', 'Предупреждение'), ticks, n, 1);
const reach = (n: number) => knob(t('Reach', 'Дальность'), tiles, n, 1, 24, 0.1);
const radius = (n: number) => knob(t('Impact radius', 'Радиус удара'), tiles, n, 0.1, 2, 0.05);
const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const copy = ({ x, z }: Point) => ({ x, z });
function offset(p: Point, dir: Point, distance: number, side = 0) {
  return { x: p.x + dir.x * distance - dir.z * side, z: p.z + dir.z * distance + dir.x * side };
}
function clipped(ctx: CombatContext, from: Point, axis: Point, distance: number) {
  const end = offset(from, axis, distance);
  const length = ctx.clip(from, end);
  return length >= distance ? end : offset(from, axis, length);
}
function reserve(c: Cast, strips: Strip[], warning: number, duration: number, cue: Signal) {
  const { ctx, actor, source, start } = c;
  if (
    !ctx.reserve({
      actorId: actor.id,
      kind: source,
      strike: start + warning,
      end: start + duration,
      strips,
    })
  )
    return false;
  actor.facing = Math.atan2(c.axis.x, c.axis.z);
  ctx.signal(cue, actor);
  return true;
}
function mark(c: Cast, ordinal: number, strip: Strip, duration: number): Footprint {
  const { from, to, radius } = strip;
  const footprint: Footprint = {
    id: c.actor.id * 1000 + ordinal,
    source: c.source,
    x: from.x,
    z: from.z,
    end: copy(to),
    radius,
    shape: from === to ? 'disk' : 'line',
    duration,
    remaining: duration,
  };
  c.ctx.intent(footprint);
  return footprint;
}

function machine(source: Kind, prepare: (cast: Cast) => Sequence | undefined): Mechanic {
  let active: Sequence | undefined;
  let start = 0;
  let ready = 0;
  let owner: Enemy | undefined;
  let state: Status | undefined;
  function stop(ctx: CombatContext) {
    active?.finish?.();
    active = undefined;
    ready = 0;
    if (!owner) return;
    for (const device of ctx.devices) {
      if (device.owner !== owner.id) continue;
      device.hp = 0;
      device.remaining = 0;
    }
    ctx.release(owner.id);
    if (!state) return;
    state.attacking = false;
    state.phase = 'recovery';
    state.remaining = 0;
  }
  return {
    intent(ctx, frame) {
      const actor = frame.actor!;
      owner = actor;
      state = ctx.status(actor);
      if (actor.hp <= 0) {
        stop(ctx);
        return;
      }
      if (active && ctx.tick >= start + active.duration) {
        active.finish?.();
        active = undefined;
      }
      if (!active && ctx.tick < ready) {
        state.phase = 'recovery';
        state.attacking = true;
        state.remaining = ready - ctx.tick;
        return;
      }
      if (!active) {
        state.attacking = false;
        state.phase = 'seek';
        if (ctx.tick < (state.commitTick ?? 0)) {
          state.attacking = true;
          return;
        }
        if ((actor.stun ?? 0) > 0) return;
        const target = state.aim ?? ctx.player;
        const distance = gap(actor, target);
        if (!state.aim && distance > ctx.rules.mechanic[source].reach) return;
        const axis = distance
          ? { x: (target.x - actor.x) / distance, z: (target.z - actor.z) / distance }
          : { x: Math.sin(actor.facing), z: Math.cos(actor.facing) };
        start = ctx.tick;
        const damage = ctx.rules.enemy[source].hit * (1 + ctx.game.pressure * 0.07);
        active = prepare({
          ctx,
          actor,
          status: state,
          source,
          start,
          origin: copy(actor),
          axis,
          damage,
          scripted: !!state.aim,
          distance,
        });
        if (!active) return;
        state.aim = undefined;
        state.commitTick = undefined;
        ready = start + active.duration + ctx.rules.mechanic[source].recovery;
      }
      state.attacking = true;
      state.remaining = active.duration - (ctx.tick - start);
      active.step(ctx.tick - start);
    },
    wreck(ctx, unit) {
      if (owner === unit) stop(ctx);
    },
    endWave(ctx) {
      stop(ctx);
    },
  };
}

// Preview the same hull clearance as the dash, not a ray through a tight corner.
function skateLeg(c: Cast, from: Point, axis: Point, distance: number, radius: number) {
  const end = copy(from);
  const count = Math.ceil(distance / 0.2);
  const dx = (axis.x * distance) / count,
    dz = (axis.z * distance) / count;
  for (let i = 0; i < count; i++) {
    const x = end.x,
      z = end.z;
    c.ctx.move(end, dx, dz, radius);
    if (Math.hypot(end.x - x - dx, end.z - z - dz) > 1e-6) return { x, z };
  }
  return end;
}

function skater(c: Cast): Sequence | undefined {
  const { ctx, actor, origin, axis, status, damage } = c;
  const { warning, crossing, skid, reach, exit } = ctx.rules.mechanic.A01;
  const radius = ctx.rules.enemy.A01.radius;
  const bend = skateLeg(c, origin, axis, c.scripted ? Math.min(c.distance, reach) : reach, radius);
  if (gap(origin, bend) <= radius) return;
  const normal = { x: -axis.z, z: axis.x };
  const end = skateLeg(c, bend, normal, exit, radius);
  const duration = warning + crossing + skid;
  const legs = [
    { from: origin, to: bend, radius },
    { from: bend, to: end, radius },
  ];
  if (!reserve(c, legs, warning, duration, 'clack')) return;
  const stripe = mark(c, 1, legs[0], warning + crossing);
  const hook = mark(c, 2, legs[1], duration);
  const tracking = ctx.game.trial && ctx.rules.mechanic.A01.tracking === 1;
  const stride = tracking ? gap(origin, bend) / crossing : 0;
  function redirect(steps: number) {
    const distance = gap(actor, ctx.player);
    if (distance > 1e-6) {
      axis.x = (ctx.player.x - actor.x) / distance;
      axis.z = (ctx.player.z - actor.z) / distance;
    }
    const turn = skateLeg(c, actor, axis, steps * stride, radius);
    Object.assign(bend, turn);
    Object.assign(end, skateLeg(c, turn, { x: -axis.z, z: axis.x }, exit, radius));
    stripe.x = actor.x;
    stripe.z = actor.z;
    Object.assign(stripe.end, turn);
    Object.assign(hook, turn);
    Object.assign(hook.end, end);
  }
  let hit = false;
  let stopped = false;
  return {
    duration,
    step(age) {
      if (age < warning) {
        status.phase = 'rails';
        return;
      }
      const turning = age >= warning + crossing;
      status.phase = turning ? 'skid' : 'crossing';
      if (stopped) return;
      if (age === warning + crossing) ctx.signal('skid', actor);
      const pursue = tracking && !turning;
      const left = warning + crossing - age;
      if (pursue) redirect(left);
      const from = pursue ? actor : legs[Number(turning)].from;
      const to = legs[Number(turning)].to;
      const fraction = pursue ? 1 / left : turning ? (1 - left) / skid : (age - warning + 1) / crossing;
      const x = from.x + (to.x - from.x) * fraction;
      const z = from.z + (to.z - from.z) * fraction;
      actor.facing = Math.atan2(to.x - from.x, to.z - from.z);
      if (ctx.clip(actor, { x, z }, radius) + 1e-6 < Math.hypot(x - actor.x, z - actor.z)) {
        stopped = true;
        stripe.remaining = hook.remaining = 0;
        ctx.release(actor.id);
        return;
      }
      ctx.move(actor, x - actor.x, z - actor.z, radius);
      stopped = Math.hypot(x - actor.x, z - actor.z) > 1e-6;
      if (!hit && gap(actor, ctx.player) <= radius + 0.25 && ctx.visible(actor, ctx.player)) {
        hit = true;
        ctx.hurt(damage, 'A01');
      }
    },
  };
}

function riveter(c: Cast): Sequence | undefined {
  const { ctx, actor, origin, axis, status, damage } = c;
  const { warning, spacing, speed, reach, exposed } = ctx.rules.mechanic.A02;
  const last = warning + 2 * spacing;
  const ray = { from: origin, to: offset(origin, axis, reach), radius: 0.1 };
  const travel = Math.ceil((60 * reach) / speed);
  if (!reserve(c, [ray], warning, last + travel + 1, 'latch')) return;
  const line = mark(c, 1, { ...ray, to: clipped(ctx, origin, axis, reach) }, last + 1);
  actor.open = true;
  const sight = copy(ray.to);
  let cancelled = false;
  function track(lock: boolean) {
    const distance = gap(origin, ctx.player);
    if (!distance) return;
    axis.x = (ctx.player.x - origin.x) / distance;
    axis.z = (ctx.player.z - origin.z) / distance;
    actor.facing = Math.atan2(axis.x, axis.z);
    sight.x = origin.x + axis.x * reach;
    sight.z = origin.z + axis.z * reach;
    if (!lock || gap(sight, ray.to) < 1e-6) return;

    // A changed line needs its own walking exit before the first bolt arrives.
    ctx.release(actor.id);
    const flight = Math.floor((60 * Math.max(0, Math.min(reach, distance) - 0.35)) / speed);
    cancelled = !ctx.reserve({
      actorId: actor.id,
      kind: 'A02',
      strike: ctx.tick + flight,
      end: c.start + last + travel + 1,
      strips: [{ ...ray, to: sight }],
    });
    if (cancelled) line.remaining = 0;
  }
  return {
    duration: last + 1 + exposed,
    finish() {
      actor.open = false;
    },
    step(age) {
      status.phase = age < warning ? 'peek' : age <= last ? 'burst' : 'exposed';
      if (age > last) return;
      if (!c.scripted && age <= warning) track(age === warning);
      if (cancelled) {
        status.phase = 'exposed';
        return;
      }
      const length = Math.min(reach, ctx.clip(origin, sight, ray.radius));
      line.end.x = origin.x + length * axis.x;
      line.end.z = origin.z + length * axis.z;
      if (age < warning || (age - warning) % spacing) return;
      ctx.signal('volley', origin);
      ctx.shoot(actor, origin, sight, damage / 3, speed);
    },
  };
}

function pileDriver(c: Cast): Sequence | undefined {
  const { ctx, origin, axis, status, damage } = c;
  const { warning, spacing, reach, radius } = ctx.rules.mechanic.A03;
  const beats: Strip[] = [];
  for (let i = 1; i <= 4; i++) {
    const point = offset(origin, axis, (reach * i) / 4);
    if (ctx.clip(origin, point) + 1e-6 < gap(origin, point)) break;
    beats.push({ from: point, to: point, radius });
  }
  const duration = warning + (beats.length - 1) * spacing + 1;
  if (!beats.length || !reserve(c, beats, warning, duration, 'compress')) return;
  const marks = beats.map((beat, i) => mark(c, i + 1, beat, warning + i * spacing));
  let spent = false;
  let blocked = false;
  return {
    duration,
    step(age) {
      status.phase = age < warning ? 'lift' : 'strike';
      if (blocked || age < warning || (age - warning) % spacing) return;
      const index = (age - warning) / spacing;
      const point = beats[index].from;
      if (ctx.clip(origin, point) + 1e-6 < gap(origin, point)) {
        blocked = true;
        for (let i = index; i < marks.length; i++) marks[i].remaining = 0;
        ctx.release(c.actor.id);
        return;
      }
      ctx.signal('ram', point);
      if (!spent && gap(ctx.player, point) <= radius + 0.25 && ctx.visible(point, ctx.player)) {
        spent = true;
        ctx.hurt(damage, 'A03');
      }
    },
  };
}

function stapler(c: Cast): Sequence | undefined {
  const { ctx, origin, axis, status, damage } = c;
  const { warning, reach, radius, offset: lateral } = ctx.rules.mechanic.A04;
  const jaws: Strip[] = [];
  for (const side of [-lateral, lateral]) {
    const from = offset(origin, axis, 0, side);
    if (!ctx.visible(origin, from)) continue;
    jaws.push({ from, to: clipped(ctx, from, axis, reach), radius });
  }
  const duration = warning + 1;
  if (!jaws.length || !reserve(c, jaws, warning, duration, 'clack')) return;
  jaws.forEach((jaw, i) => mark(c, i + 1, jaw, warning));
  return {
    duration,
    step(age) {
      status.phase = age < warning ? 'raised' : 'slam';
      if (age < warning) return;
      ctx.signal('ram', origin);
      for (const { from, to } of jaws) {
        const dx = ctx.player.x - from.x,
          dz = ctx.player.z - from.z;
        const along = dx * axis.x + dz * axis.z;
        const nearest = Math.max(0, Math.min(along, gap(from, to)));
        if (Math.hypot(dx - nearest * axis.x, dz - nearest * axis.z) > radius + 0.25) continue;
        if (!ctx.visible(from, ctx.player)) continue;
        ctx.hurt(damage, 'A04');
        break;
      }
    },
  };
}

function cableCar(c: Cast): Sequence | undefined {
  const { ctx, actor, origin, axis, status, damage } = c;
  const { duration, speed, spacing, radius, hp } = ctx.rules.mechanic.A05;
  const hull = ctx.rules.enemy.A05.radius;
  const step = speed / 60;
  const preview = { from: origin, to: clipped(ctx, origin, axis, step * duration), radius };
  if (!reserve(c, [preview], Math.min(duration - 1, Math.ceil(spacing / step)), duration, 'spool'))
    return;
  const reel: Device = {
    ...origin,
    id: actor.id * 1000 + 3,
    owner: actor.id,
    source: 'A05',
    radius: 0.26,
    hp,
    remaining: duration,
  };
  ctx.devices.push(reel);
  const links: Footprint[] = [];
  const trail = [origin];
  function follow(age: number) {
    if (gap(trail[trail.length - 1], actor) > 1e-6) trail.push(copy(actor));
    let distance = 0;
    let link = 0;
    for (let i = trail.length - 1; i > 0; i--) {
      const head = trail[i],
        tail = trail[i - 1];
      const length = gap(head, tail);
      while (link < 2 && distance + length >= spacing * (link + 1)) {
        const fraction = (spacing * (link + 1) - distance) / length;
        const spark = (links[link] ??= mark(
          c,
          link + 1,
          { from: origin, to: origin, radius },
          duration - age,
        ));
        link++;
        if (!spark.remaining) continue;
        spark.x = spark.end.x = head.x + (tail.x - head.x) * fraction;
        spark.z = spark.end.z = head.z + (tail.z - head.z) * fraction;
        if (gap(spark, ctx.player) > radius + 0.25 || !ctx.visible(spark, ctx.player)) continue;
        spark.remaining = 0;
        ctx.signal('crackle', spark);
        ctx.hurt(damage / 2, 'A05');
      }
      if (link === 2) {
        trail.splice(0, i - 1);
        break;
      }
      distance += length;
    }
  }
  function finish() {
    ctx.release(actor.id);
    reel.remaining = 0;
    for (const link of links) link.remaining = 0;
  }
  return {
    duration,
    finish,
    step(age) {
      if (status.phase === 'severed') return;
      if (reel.hp <= 0) {
        status.phase = 'severed';
        finish();
        return;
      }
      status.phase = 'pursuit';
      const distance = gap(actor, ctx.player);
      if (distance > 0) {
        axis.x = (ctx.player.x - actor.x) / distance;
        axis.z = (ctx.player.z - actor.z) / distance;
        actor.facing = Math.atan2(axis.x, axis.z);
        const stride = Math.min(step, distance);
        ctx.move(actor, axis.x * stride, axis.z * stride, hull);
      }
      reel.x = actor.x - axis.x * hull;
      reel.z = actor.z - axis.z * hull;
      follow(age);
    },
  };
}

export const entries = {
  A01: {
    label: t('Skater', 'Конькобежец'),
    description: t(
      'Cross behind the bend. The skates follow the marked hook, even on dry roads.',
      'Пройди за поворотом. Коньки идут по разметке даже на сухой дороге.',
    ),
    tuning: {
      warning: tell(48),
      tracking: knob(t('Polygon: track during crossing', 'Полигон: наводиться на ходу'), '', 0, 0, 1),
      reach: reach(8),
      crossing: knob(t('Crossing', 'Пересечение'), ticks, 30, 12),
      skid: knob(t('Skid', 'Занос'), ticks, 24, 8),
      exit: knob(t('Side exit', 'Выход вбок'), tiles, 2, 0.5, 6, 0.1),
      recovery,
    },
    behavior: { create: () => machine('A01', skater) },
  },
  A02: {
    label: t('Riveter', 'Клепальщик'),
    description: t(
      'Dodge all three bolts, then spray the exposed sidecar.',
      'Уклонись от трёх выстрелов, затем бей струёй по открытой люльке.',
    ),
    tuning: {
      warning: tell(48),
      reach: reach(12),
      spacing: knob(t('Bolt interval', 'Интервал выстрелов'), ticks, 15, 1),
      speed: knob(t('Bolt speed', 'Скорость заклёпки'), t('tiles/s', 'кл./с'), 14, 1, 60, 0.5),
      exposed: knob(t('Exposed', 'Открытая люлька'), ticks, 60, 1),
      recovery,
    },
    behavior: { create: () => machine('A02', riveter) },
  },
  A03: {
    label: t('Pile Driver', 'Копёр'),
    description: t(
      'Four strikes in order. Cross the line behind a spent footprint.',
      'Четыре удара подряд. Переходи там, где удар уже прошёл.',
    ),
    tuning: {
      warning: tell(60),
      reach: reach(8),
      radius: radius(0.9),
      spacing: knob(t('Beat interval', 'Интервал ударов'), ticks, 18, 1),
      recovery,
    },
    behavior: { create: () => machine('A03', pileDriver) },
  },
  A04: {
    label: t('Stapler', 'Степлер'),
    description: t(
      'Both jaws slam together. Stand in the gap and spray.',
      'Обе скобы бьют разом. Стой между ними и поливай.',
    ),
    tuning: {
      warning: tell(54),
      reach: reach(6),
      radius: radius(0.35),
      offset: knob(t('Jaw offset', 'Отступ скобы'), tiles, 1.25, 1, 3, 0.05),
      recovery,
    },
    behavior: { create: () => machine('A04', stapler) },
  },
  A05: {
    label: t('Cable Car', 'Буксир'),
    description: t(
      'Only the two trailing links hurt. Round a corner and hose the reel.',
      'Опасны только два звена за буксиром. Заверни за угол и сбей катушку струёй.',
    ),
    tuning: {
      reach: reach(8),
      duration: knob(t('Pursuit', 'Погоня'), ticks, 120, 2),
      speed: knob(t('Pursuit speed', 'Скорость погони'), t('tiles/s', 'кл./с'), 5, 1, 12, 0.1),
      radius: radius(0.3),
      spacing: knob(t('Link spacing', 'Шаг звеньев'), tiles, 1, 0.5, 3, 0.1),
      hp: knob(t('Reel strength', 'Прочность катушки'), 'HP', 6, 1, 100),
      recovery,
    },
    behavior: { create: () => machine('A05', cableCar) },
  },
} satisfies Family<Kind>;
