import { t } from '../i18n';
import type { Enemy, Point } from '../model';
import { knob, type ContactEvent, type Family, type Mechanic, type Pattern } from './behavior';
import type { CombatContext } from './contracts';

type Hammer = 'M13' | 'M14' | 'M15';
type Conductor = 'M16' | 'M17' | 'M18';

function trace(ctx: CombatContext, source: Hammer | Conductor, from: Enemy, to: Point, id: number) {
  ctx.effect({
    source,
    id,
    x: from.x,
    z: from.z,
    end: { x: to.x, z: to.z },
    shape: 'line',
    radius: 0.1,
    duration: 9,
    remaining: 9,
  });
}

// Keep a short ordered prefix. Every jump starts at the primary, never the last victim.
function neighbors(
  ctx: CombatContext,
  starter: Enemy,
  out: Enemy[],
  radius: number,
  limit: number,
  mode: 'splash' | 'fork' | 'far',
) {
  out.length = 0;
  const sign = mode === 'far' ? -1 : 1;
  for (const unit of ctx.units) {
    if (unit === starter || unit.hp <= 0) continue;
    if (mode !== 'splash' && (unit.wet <= 0 || unit.kind === 'drone')) continue;
    const gap = (starter.x - unit.x) ** 2 + (starter.z - unit.z) ** 2;
    if (gap > radius * radius) continue;

    let index = 0;
    for (const other of out) {
      const d = (starter.x - other.x) ** 2 + (starter.z - other.z) ** 2;
      if ((gap - d) * sign < 0 || (gap === d && unit.id < other.id)) break;
      index++;
    }
    if (index >= limit || !ctx.visible(starter, unit)) continue;
    for (let i = Math.min(limit - 1, out.length); i > index; i--) out[i] = out[i - 1];
    out[index] = unit;
  }
}

function gap(pattern: Pattern) {
  pattern.gap = true;
  pattern.recoil = pattern.cost = 0;
}

function doubleKnock(): Mechanic {
  let ready = 0;
  let echo = -1;
  let slug: Pattern | undefined;
  return {
    preMove(_, frame) {
      if (!frame.selected) slug = undefined;
    },
    pattern(ctx, frame, shot) {
      if (!frame.selected) slug = undefined;
      if (slug && ctx.tick === echo) {
        Object.assign(shot, slug);
        slug = undefined;
        ctx.signal('clack', ctx.player);
        return;
      }
      if (!frame.selected || !frame.held || ctx.tick < ready || !funded(ctx, shot)) return gap(shot);

      const tune = ctx.rules.mechanic.M13;
      echo = ctx.tick + tune.delay;
      ready = echo + tune.rest;
      shot.damage *= tune.strength;
      shot.push *= tune.strength;
      shot.propDamage *= tune.strength;
      slug = { ...shot, cost: 0, recoil: 0 };
      ctx.signal('clack', ctx.player);
    },
    endWave() {
      ready = 0;
      slug = undefined;
    },
  };
}

function kerbKick(ctx: CombatContext, event: ContactEvent, heading: number) {
  const bot = event.target;
  if (bot.kind === 'drone' || ctx.rules.enemy[bot.kind].mass > 1) {
    event.push = 0;
    return;
  }
  const x = Math.sin(heading);
  const z = -Math.cos(heading);
  const offset = (bot.x - event.from.x) * x + (bot.z - event.from.z) * z;
  const side = offset < -1e-8 ? -1 : 1;
  event.from = { x: bot.x - x * side, z: bot.z - z * side };
  trace(ctx, 'M15', bot, { x: bot.x + x * side, z: bot.z + z * side }, bot.id);
}

function hammer(id: 'M14' | 'M15'): Mechanic {
  let ready = 0;
  let launched = -1;
  let heading = 0;
  const targets: Enemy[] = [];
  return {
    pattern(ctx, frame, shot) {
      if (!frame.selected || !frame.held || ctx.tick < ready || !funded(ctx, shot)) return gap(shot);
      ready = ctx.tick + ctx.rules.mechanic[id].cycle;
      heading = shot.heading;
      launched = ctx.tick;
    },
    impact(ctx, hit) {
      if (hit.secondary || !hit.direct || hit.source !== 'hammer' || launched !== ctx.tick) return;
      launched = -1;
      const power = hit.damage;
      hit.damage *= ctx.rules.mechanic[id].strength;
      if (id === 'M15') return kerbKick(ctx, hit, heading);

      const tune = ctx.rules.mechanic.M14;
      neighbors(ctx, hit.target, targets, tune.radius, tune.targets, 'splash');
      for (const unit of targets) {
        trace(ctx, id, hit.target, unit, unit.id);
        ctx.hit(unit, power * tune.splash, id, 0, hit.target);
      }
      targets.length = 0;
    },
    endWave() {
      launched = -1;
      ready = 0;
    },
  };
}

function erase(ctx: CombatContext, starter: Enemy) {
  const radius = ctx.rules.mechanic.M18.radius;
  let nearest: CombatContext['bolts'][number] | undefined;
  let limit = radius * radius;
  for (const bolt of ctx.bolts) {
    const d = (starter.x - bolt.x) ** 2 + (starter.z - bolt.z) ** 2;
    if (bolt.returned || d > limit || (nearest && d === limit) || !ctx.visible(starter, bolt)) continue;
    nearest = bolt;
    limit = d;
  }
  if (!nearest) return false;
  trace(ctx, 'M18', starter, nearest, starter.id);
  ctx.removeBolt(nearest);
  return true;
}

function conductor(id: Conductor): Mechanic {
  const targets: Enemy[] = [];
  let ready = 0;
  let paid = -1;
  return {
    pattern(ctx, frame, shot) {
      if (frame.selected && frame.held && funded(ctx, shot)) paid = ctx.tick;
    },
    impact(ctx, hit) {
      if (!hit.direct || hit.secondary || hit.source !== 'conductor' || paid !== ctx.tick) return;
      if (ctx.tick < ready || hit.target.wet <= 0) return;
      const rules = ctx.rules.mechanic;
      if (id === 'M18') {
        if (!erase(ctx, hit.target)) return;
      } else {
        const fork = id === 'M16';
        neighbors(
          ctx,
          hit.target,
          targets,
          rules[id].radius,
          fork ? rules.M16.targets : 1,
          fork ? 'fork' : 'far',
        );
        if (!targets.length) return;
      }

      ready = ctx.tick + rules[id].recharge;
      const kit = ctx.game.survivors;
      const charged = kit.capacitorCharge > 0;
      if (charged) kit.capacitorCharge--;
      ctx.signal('crackle', hit.target);
      if (id === 'M18') return;
      const power = rules[id].damage + (charged ? rules[id].bonus : 0);
      for (const unit of targets) {
        trace(ctx, id, hit.target, unit, unit.id);
        ctx.hit(unit, power, id, 0, hit.target);
      }
      targets.length = 0;
    },
    endWave() {
      paid = -1;
      ready = 0;
    },
  };
}

function funded(ctx: CombatContext, shot: Pattern) {
  return !shot.gap && ctx.player.water > 0 && shot.cost <= ctx.player.water;
}

const cycle = knob(t('Beat interval', 'Период удара'), 'ticks', 29, 1, 120);
const recharge = knob(t('Recharge', 'Перезарядка'), 'ticks', 24, 1, 120);
const bonus = knob(t('Capacitor bonus', 'Бонус конденсатора'), 'HP', 3, 0, 30);
const strength = (value: number) => knob(t('Direct strength', 'Сила удара'), '×', value, 0, 2, 0.05);
const radius = (value: number) => knob(t('Range', 'Радиус'), 'tiles', value, 0.5, 12, 0.1);
const targets = (value: number) => knob(t('Target limit', 'Число целей'), '', value, 1, value);

export const entries = {
  M13: {
    label: t('Double Knock', 'Двойной стук'),
    description: t(
      'Fire two 60% slugs along the same heading. Move to shift the second shot.',
      'Два залпа по 60% в одном направлении. Шагни в сторону, чтобы сместить второй.',
    ),
    tuning: {
      strength: strength(0.6),
      delay: knob(t('Second slug', 'Второй залп'), 'ticks', 12, 1, 60),
      rest: knob(t('Rest after pair', 'Пауза после пары'), 'ticks', 24, 1, 120),
    },
    behavior: { create: doubleKnock },
  },
  M14: {
    label: t('Bell Mouth', 'Раструб'),
    description: t(
      'Hit for 65%, splashing two nearby bots for 30% each. Cover blocks splash.',
      'Удар на 65%. Брызги задевают двух соседей на 30% каждого. Стены защищают от брызг.',
    ),
    tuning: {
      cycle,
      strength: strength(0.65),
      splash: knob(t('Splash damage', 'Урон брызг'), '×', 0.3, 0, 2, 0.05),
      radius: radius(1.5),
      targets: targets(2),
    },
    behavior: { create: () => hammer('M14') },
  },
  M15: {
    label: t('Kerb Jack', 'Домкрат'),
    description: t(
      'Kick one light bot sideways instead of forward. Half damage.',
      'Сбей одного лёгкого бота вбок вместо толчка вперёд. Урон вдвое меньше.',
    ),
    tuning: { cycle, strength: strength(0.5) },
    behavior: { create: () => hammer('M15') },
  },
  M16: {
    label: t('Busbar', 'Шина'),
    description: t(
      'Fork from a wet bot to three wet neighbors for 5 each. No further jumps.',
      'От мокрого бота разряд бьёт по трём мокрым соседям на 5. Дальше ток не идёт.',
    ),
    tuning: {
      recharge,
      bonus,
      radius: radius(3),
      targets: targets(3),
      damage: knob(t('Fork damage', 'Урон ветви'), 'HP', 5, 0, 60),
    },
    behavior: { create: () => conductor('M16') },
  },
  M17: {
    label: t('Long Lead', 'Длинный провод'),
    description: t(
      'From a wet bot, hit only the farthest visible wet bot within 4.5 tiles for 12.',
      'От мокрого бота разряд бьёт только по самому дальнему видимому мокрому боту в радиусе 4,5 клетки. Урон 12.',
    ),
    tuning: {
      recharge,
      bonus,
      radius: radius(4.5),
      damage: knob(t('Arc damage', 'Урон дуги'), 'HP', 12, 0, 60),
    },
    behavior: { create: () => conductor('M17') },
  },
  M18: {
    label: t('Circuit Breaker', 'Автомат'),
    description: t(
      'Instead of chaining, erase one visible enemy bolt within two tiles of a wet bot.',
      'Вместо цепного разряда уничтожь один видимый снаряд врага в двух клетках от мокрого бота.',
    ),
    tuning: { recharge, radius: radius(2) },
    behavior: { create: () => conductor('M18') },
  },
} satisfies Family<Hammer | Conductor>;
