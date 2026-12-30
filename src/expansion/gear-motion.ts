import { cellAt } from '../grid';
import { t } from '../i18n';
import type { Enemy, Point, ThreatBolt } from '../model';
import { knob, type Family, type Mechanic } from './behavior';
import type { CombatContext, Footprint } from './contracts';

type MotionId = 'G05' | 'G06' | 'G07' | 'G08' | 'G09' | 'G10';

function cue(
  ctx: CombatContext,
  source: MotionId,
  duration: number,
  radius: number,
  from: Point = ctx.player,
  to: Point = from,
): Footprint {
  const mark: Footprint = {
    id: ctx.tick * 100 + Number(source.slice(1)),
    source,
    x: from.x,
    z: from.z,
    end: { x: to.x, z: to.z },
    shape: from === to ? 'ring' : 'line',
    radius,
    remaining: duration,
    duration,
  };
  ctx.effect(mark);
  return mark;
}

function besideWall(ctx: CombatContext, gap: number) {
  const { x, z, glideVelocity: v } = ctx.player;
  if (!v.x && !v.z) return false;
  const horizontal = Math.abs(v.x) > Math.abs(v.z);
  // Use the nearest face, not the centre of its tile. A corner ahead isn't alongside.
  const normal = horizontal ? z : x;
  const first = Math.floor(normal);
  for (let offset = 1; offset <= Math.ceil(gap); offset++) {
    const low = first - offset,
      high = first + offset;
    if (
      normal - low - 1 <= gap &&
      ctx.game.map.tiles[horizontal ? cellAt(x, low) : cellAt(low, z)]?.solid
    )
      return true;
    if (
      high - normal <= gap &&
      ctx.game.map.tiles[horizontal ? cellAt(x, high) : cellAt(high, z)]?.solid
    )
      return true;
  }
  return false;
}

function curbRunner(): Mechanic {
  let parallel = 0,
    spent = false,
    until = 0,
    steer = 1;
  let mark: Footprint | undefined;
  function reset() {
    parallel = until = 0;
    spent = false;
    if (mark) mark.remaining = 0;
    mark = undefined;
  }
  return {
    preMove(ctx) {
      if (!ctx.player.gliding) return reset();
      if (ctx.tick < until) ctx.modifiers.steer = steer;
    },
    postMove(ctx) {
      const p = ctx.player;
      if (!p.gliding) return reset();
      if (spent) return;
      const rules = ctx.rules.mechanic.G05;
      const { x, z } = p.glideVelocity;
      if (
        Number.isFinite(p.dashAge) ||
        Math.min(Math.abs(x), Math.abs(z)) > 0.1 * Math.max(Math.abs(x), Math.abs(z)) ||
        !besideWall(ctx, rules.gap)
      ) {
        parallel = 0;
        return;
      }
      if (++parallel < rules.charge) return;
      spent = true;
      until = ctx.tick + 1 + rules.duration;
      steer = rules.steer;
      mark = cue(ctx, 'G05', rules.duration, 0.6);
      ctx.signal('skid', p);
    },
    endWave: reset,
  };
}

function ballastShoes(): Mechanic {
  let neutral = 0,
    until = 0,
    ready = 0;
  let mark: Footprint | undefined;
  function release() {
    neutral = until = 0;
    if (mark) mark.remaining = 0;
    mark = undefined;
  }
  return {
    preMove(ctx, { input }) {
      if (input.x || input.z) return release();
      if (ctx.tick < until) {
        ctx.modifiers.drift = 0;
        return;
      }
      const lane = ctx.game.machinery;
      if (
        ctx.tick < ready ||
        input.spray ||
        input.burst ||
        input.pulse ||
        !lane ||
        !('driftAt' in lane) ||
        !lane.driftAt(ctx.player)
      ) {
        neutral = 0;
        return;
      }
      const r = ctx.rules.mechanic.G06;
      if (++neutral < r.charge) return;
      neutral = 0;
      ctx.modifiers.drift = 0;
      until = ctx.tick + r.duration;
      ready = ctx.tick + r.cooldown;
      mark = cue(ctx, 'G06', r.duration, 0.55);
      ctx.signal('latch', ctx.player);
    },
    endWave: release,
  };
}

function retrace(ctx: CombatContext, dx: number, dz: number) {
  const p = ctx.player;
  ctx.modifiers.retracing = true;
  p.glideVelocity.x = p.glideVelocity.z = 0;
  p.dashAge = Infinity;
  p.gliding = p.boosted = p.thrusting = false;
  const slices = Math.ceil(Math.hypot(dx, dz) / 0.12);
  for (let i = 0; i < slices; i++) {
    const x = p.x + dx / slices,
      z = p.z + dz / slices;
    ctx.move(p, dx / slices, dz / slices, 0.25);
    if (Math.abs(x - p.x) + Math.abs(z - p.z) > 1e-8) return false;
  }
  return true;
}

function surveyPeg(): Mechanic {
  const origin = { x: 0, z: 0 };
  let until = 0,
    steps = 0,
    dx = 0,
    dz = 0;
  let startX = 0,
    startZ = 0;
  let mark: Footprint | undefined;
  function start(ctx: CombatContext, input: Point) {
    const p = ctx.player;
    const x = origin.x - p.x,
      z = origin.z - p.z;
    const gap = Math.hypot(x, z),
      stick = Math.hypot(input.x, input.z);
    if (!gap || stick < 0.5 || x * input.x + z * input.z <= gap * stick * 0.5) return;
    const rules = ctx.rules.mechanic.G07;
    if (!ctx.spend(rules.cost, 'G07')) return;
    until = 0;
    steps = rules.duration;
    const scale = Math.min(1, rules.distance / gap) / steps;
    dx = x * scale;
    dz = z * scale;
    mark = cue(ctx, 'G07', steps, 0.12, p, { x: p.x + dx * steps, z: p.z + dz * steps });
    ctx.signal('wake', p);
  }
  return {
    preMove(ctx, { input }) {
      const p = ctx.player;
      if (!steps && ctx.tick < until && !input.dash) start(ctx, input);
      if (steps) {
        --steps;
        if (!retrace(ctx, dx, dz)) {
          steps = 0;
          if (mark) mark.remaining = 0;
        }
      } else if (input.dash && !p.dashTime) {
        startX = p.x;
        startZ = p.z;
      }
    },
    postMove(ctx) {
      const p = ctx.player;
      if (!Number.isFinite(p.dashAge)) return;
      if (p.dashAge === 0) {
        origin.x = startX;
        origin.z = startZ;
      }
      until = p.dashTime ? 0 : ctx.tick + 1 + ctx.rules.mechanic.G07.window;
    },
    endWave() {
      until = steps = 0;
      mark = undefined;
    },
  };
}

function falseCab(): Mechanic {
  let ready = 0,
    until = 0,
    range = 0;
  let cab: Footprint | undefined;
  return {
    dodge(ctx) {
      if (ctx.tick < ready) return;
      const r = ctx.rules.mechanic.G08;
      ready = ctx.tick + r.cooldown;
      until = ctx.tick + r.duration;
      range = r.range;
      cab = cue(ctx, 'G08', r.duration, 0.45);
    },
    redirect(ctx, actor, pattern) {
      if (
        !cab ||
        ctx.tick >= until ||
        actor.kind !== 'dozer' ||
        actor.roller ||
        actor.hp <= 0 ||
        actor.windup > 0 ||
        actor.threat
      )
        return;
      const gap = Math.hypot(actor.x - cab.x, actor.z - cab.z);
      if (!gap || gap > range || !ctx.visible(actor, cab) || !ctx.visible(actor, ctx.player)) return;
      const heading = Math.atan2(cab.z - actor.z, cab.x - actor.x);
      const from = { x: actor.x, z: actor.z };
      const strips = pattern.offsets.map((offset) => {
        const x = Math.cos(heading + offset),
          z = Math.sin(heading + offset);
        const distance = ctx.clip(from, {
          x: from.x + x * pattern.travel,
          z: from.z + z * pattern.travel,
        });
        return { from, to: { x: from.x + x * distance, z: from.z + z * distance }, radius: 0.2 };
      });
      const strike = ctx.tick + Math.ceil(pattern.windup * 60);
      if (!ctx.reserve({ actorId: actor.id, kind: 'dozer', strike, end: strike + 1, strips })) return;
      until = 0;
      cab.target = actor.id;
      return cab.end;
    },
    endWave() {
      cab = undefined;
      until = 0;
    },
  };
}

const shooters: Record<string, true> = {
  dozer: true,
  developer: true,
  replicator: true,
  A02: true,
  A08: true,
  A09: true,
};
function closestShooter(ctx: CombatContext) {
  let nearest: Enemy | undefined,
    distance = Infinity;
  for (const actor of ctx.units) {
    if (actor.hp <= 0 || actor.roller || !shooters[actor.kind]) continue;
    const gap = Math.hypot(actor.x - ctx.player.x, actor.z - ctx.player.z);
    if (!gap || gap > distance || (gap === distance && nearest && actor.id > nearest.id)) continue;
    if (!ctx.visible(ctx.player, actor)) continue;
    nearest = actor;
    distance = gap;
  }
  return nearest;
}

function tapAt(ctx: CombatContext) {
  const p = ctx.player;
  for (const tap of ctx.game.map.taps)
    if (tap.active && Math.hypot(tap.x - p.x, tap.z - p.z) < 1.85) return tap;
  for (const tap of ctx.game.deployables)
    if (tap.kind === 'tap' && tap.hp > 0 && Math.hypot(tap.x - p.x, tap.z - p.z) < 1.85) return tap;
}

function crosses(screen: Footprint, bolt: ThreatBolt) {
  const vx = screen.end.x - screen.x,
    vz = screen.end.z - screen.z;
  const det = bolt.dx * vz - bolt.dz * vx;
  const x = screen.x - bolt.x,
    z = screen.z - bolt.z;
  if (Math.abs(det) < 1e-10) return false;
  const along = (x * vz - z * vx) / det;
  const across = (x * bolt.dz - z * bolt.dx) / det;
  return along >= 0 && along <= (bolt.travel ?? 0) && across >= 0 && across <= 1;
}

function stormShutter(): Mechanic {
  let tap: Point | undefined,
    used = false,
    total = 0,
    last = -Infinity;
  let screen: Footprint | undefined,
    until = 0;
  function visit(next?: Point) {
    if (next === tap) return;
    tap = next;
    used = false;
    total = 0;
  }
  return {
    draw(ctx, liters) {
      visit(tapAt(ctx));
      if (!tap || used || liters <= 0) return;
      if (ctx.tick - last > 1) total = 0;
      last = ctx.tick;
      total += liters;
      const r = ctx.rules.mechanic.G09;
      if (total + 1e-8 < r.liters) return;
      used = true;
      const target = closestShooter(ctx);
      if (!target) return;
      const p = ctx.player;
      const gap = Math.hypot(target.x - p.x, target.z - p.z);
      const dx = (target.x - p.x) / gap,
        dz = (target.z - p.z) / gap;
      const x = p.x + dx * Math.min(gap, 0.85),
        z = p.z + dz * Math.min(gap, 0.85);
      const a = (dz * r.width) / 2,
        b = (-dx * r.width) / 2;
      if (screen) screen.remaining = 0;
      screen = cue(ctx, 'G09', r.duration, 0.05, { x: x - a, z: z - b }, { x: x + a, z: z + b });
      screen.target = target.id;
      until = ctx.tick + r.duration;
      ctx.signal('latch', p);
    },
    settle(ctx) {
      if (tap) visit(tapAt(ctx));
    },
    intercept(ctx, bolt) {
      if (!screen || ctx.tick >= until || !crosses(screen, bolt)) return false;
      screen.remaining = 0;
      screen = undefined;
      ctx.signal('clack', bolt);
      return true;
    },
    endWave() {
      visit();
      screen = undefined;
    },
  };
}

function crumpleZone(): Mechanic {
  let ready = 0,
    cut = false;
  return {
    preMove(ctx, { input }) {
      if (!input.glide) cut = false;
      if (cut) ctx.modifiers.cutThrust = true;
    },
    absorb(ctx, damage) {
      const p = ctx.player;
      if (cut || !p.gliding || damage <= 0 || p.hurt > 0 || ctx.tick < ready) return 0;
      const r = ctx.rules.mechanic.G10;
      cut = true;
      ready = ctx.tick + r.cooldown;
      p.thrusting = p.boosted = p.gliding = false;
      p.dashTime = p.dashChain = 0;
      p.dashAge = Infinity;
      p.glideVelocity.x *= r.retain;
      p.glideVelocity.z *= r.retain;
      ctx.signal('compress', p);
      cue(ctx, 'G10', 12, 0.75);
      return Math.min(damage, r.absorb);
    },
    endWave() {
      cut = false;
    },
  };
}

const duration = (ticks: number) => knob(t('Duration', 'Длительность'), 'ticks', ticks, 1, 600);
const cooldown = (ticks: number) => knob(t('Recharge', 'Перезарядка'), 'ticks', ticks, 1, 3600);
export const entries = {
  G05: {
    label: t('Curb Runner', 'Вдоль бордюра'),
    description: t(
      'Glide along a wall for 1 s to double steering for 0.6 s. Once per Glide.',
      'Скользи вдоль стены 1 с, чтобы поворачивать вдвое резче на 0,6 с. Один раз за скольжение.',
    ),
    tuning: {
      gap: knob(t('Wall distance', 'Расстояние до стены'), 'tiles', 0.75, 0.25, 3, 0.05),
      charge: knob(t('Wall time', 'Время у стены'), 'ticks', 60, 1, 300),
      duration: duration(36),
      steer: knob(t('Steering', 'Поворот'), '×', 2, 1, 5, 0.1),
    },
    behavior: { create: curbRunner },
  },
  G06: {
    label: t('Ballast Shoes', 'Балластные башмаки'),
    description: t(
      'Stop steering and firing in a current for 0.5 s. Anchor for 1.5 s or until you steer. Recharge: 6 s.',
      'В потоке не рули и не стреляй 0,5 с. Течение не сносит тебя 1,5 с или до начала движения. Перезарядка: 6 с.',
    ),
    tuning: {
      charge: knob(t('Neutral time', 'Время без управления'), 'ticks', 30, 1, 300),
      duration: duration(90),
      cooldown: cooldown(360),
    },
    behavior: { create: ballastShoes },
  },
  G07: {
    label: t('Survey Peg', 'Межевой колышек'),
    description: t(
      'Steer back within 0.5 s after a dash. Spend 6 L to retrace up to 2 tiles without ramming or dodging.',
      'В течение 0,5 с после рывка поверни назад. За 6 л вернись на 2 клетки без тарана и уклонения.',
    ),
    tuning: {
      window: knob(t('Brake window', 'Время на торможение'), 'ticks', 30, 1, 120),
      distance: knob(t('Return distance', 'Путь назад'), 'tiles', 2, 0.1, 8, 0.1),
      duration: duration(15),
      cost: knob(t('Water cost', 'Расход воды'), 'L', 6, 0, 100, 0.5),
    },
    behavior: { create: surveyPeg },
  },
  G08: {
    label: t('False Cab', 'Ложная кабина'),
    description: t(
      'A Perfect Dodge leaves a decoy for 1.5 s. One Dozer within 5 tiles can aim its next burst there. Recharge: 8 s.',
      'Идеальное уклонение оставляет приманку на 1,5 с. Один бульдозер в радиусе 5 клеток может дать по ней следующий залп. Перезарядка: 8 с.',
    ),
    tuning: {
      range: knob(t('Decoy range', 'Радиус приманки'), 'tiles', 5, 0.5, 10, 0.5),
      duration: duration(90),
      cooldown: cooldown(480),
    },
    behavior: { create: falseCab },
  },
  G09: {
    label: t('Storm Shutter', 'Штормовая заслонка'),
    description: t(
      'Draw 60 L without stopping to face a screen toward the nearest visible shooter. Blocks one bolt either way for 2 s, once per visit.',
      'Набери 60 л без перерыва. Щит со стороны ближайшего видимого стрелка на 2 с задержит один снаряд с любой стороны. Один раз за подход.',
    ),
    tuning: {
      liters: knob(t('Continuous draw', 'Непрерывная заправка'), 'L', 60, 1, 300),
      width: knob(t('Screen width', 'Ширина щита'), 'tiles', 2, 0.5, 6, 0.1),
      duration: duration(120),
    },
    behavior: { create: stormShutter },
  },
  G10: {
    label: t('Crumple Zone', 'Зона смятия'),
    description: t(
      'The first hit while gliding absorbs up to 10 damage, halves speed and cuts thrust. Release Glide to restart. Recharge: 12 s.',
      'При скольжении первый удар наносит на 10 урона меньше, скорость падает вдвое, тяга отключается. Отпусти скольжение для перезапуска. Перезарядка: 12 с.',
    ),
    tuning: {
      absorb: knob(t('Damage absorbed', 'Поглощение урона'), 'HP', 10, 1, 100),
      retain: knob(t('Speed retained', 'Остаток скорости'), '×', 0.5, 0, 1, 0.05),
      cooldown: cooldown(720),
    },
    behavior: { create: crumpleZone },
  },
} satisfies Family<MotionId>;
