import { t } from '../i18n';
import type { Enemy, Point } from '../model';
import type { Salvage } from '../survivors';
import { knob, type Family, type Mechanic } from './behavior';
import type { CombatContext, Device, Footprint } from './contracts';

type Role = 'S11' | 'S12' | 'S13' | 'S14' | 'S15';
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

function lotFor(ctx: CombatContext, clerk: Enemy) {
  const lots = ctx.game.map.objectives;
  let count = 0,
    nearest = Infinity,
    index = -1;
  for (let i = 0; i < lots.length; i++) {
    if (lots[i].hp <= 0) continue;
    count++;
    const d = distance(clerk, lots[i]);
    if (d >= nearest) continue;
    nearest = d;
    index = i;
  }
  return count >= 2 ? index : -1;
}

function eligible(ctx: CombatContext, role: Role, unit: Enemy) {
  if (unit.hp <= 0 || ctx.status(unit).received) return false;
  if (role === 'S11')
    return unit.kind === 'clerk' && !unit.windup && !unit.impact && !unit.threat && !unit.stun;
  return role !== 'S13' || unit.wet > 0;
}

function intervention(role: Role): Mechanic {
  let owner: Enemy | undefined;
  let phase: 'seek' | 'warn' | 'active' | 'exit' = 'seek';
  let start = -1,
    strike = 0,
    end = 0,
    property = -1,
    close = 0;
  let boom: Device | undefined;
  const escorts: Enemy[] = [];
  const parcels: Salvage[] = [];
  const marks: Footprint[] = [];

  function finish(ctx: CombatContext) {
    if (!owner || phase === 'exit') return;
    if (phase === 'active' && escorts.length) {
      const status = ctx.status(escorts[0]);
      if (role === 'S11') {
        status.property = undefined;
        status.propertyUntil = undefined;
      } else {
        status.arcShield = false;
        status.floorShield = false;
        status.shieldUntil = undefined;
      }
    }
    if (phase === 'active') for (const drop of parcels) drop.held = false;
    if (boom) boom.hp = 0;
    for (const mark of marks) mark.remaining = 0;
    ctx.release(owner.id);
    phase = 'exit';
    Object.assign(ctx.status(owner), { exit: true, attacking: false, phase, remaining: 0 });
  }

  function select(ctx: CombatContext, actor: Enemy) {
    escorts.length = parcels.length = 0;
    if (role === 'S14') {
      const limit = ctx.rules.mechanic.S14.limit;
      for (const drop of ctx.game.survivors.drops) {
        if (drop.kind !== 'xp' || drop.pulling || drop.held) continue;
        parcels.push(drop);
        if (parcels.length === limit) break;
      }
      return parcels.length > 0;
    }
    const lights = ctx.lights;
    const limit = role === 'S13' ? ctx.rules.mechanic.S13.limit : 1;
    while (escorts.length < limit) {
      let best: Enemy | undefined;
      for (const unit of lights) {
        if (escorts.includes(unit) || !eligible(ctx, role, unit)) continue;
        if (!best || distance(actor, unit) < distance(actor, best)) best = unit;
      }
      if (!best) break;
      escorts.push(best);
    }
    if (!escorts.length) return false;
    if (role !== 'S11') return true;
    property = lotFor(ctx, escorts[0]);
    return property >= 0;
  }

  function paint(ctx: CombatContext, actor: Enemy) {
    for (const mark of marks) mark.remaining = 0;
    marks.length = 0;
    const warning = phase === 'warn';
    const duration = warning ? strike - ctx.tick : end - ctx.tick;
    const targets = role === 'S14' ? parcels : escorts;
    for (const target of targets) {
      const at = role === 'S11' ? ctx.game.map.objectives[property] : target;
      const shape = role === 'S11' ? 'box' : role === 'S15' ? 'line' : 'ring';
      const mark: Footprint = {
        id: actor.id * 1000 + marks.length + 1,
        source: role,
        shape,
        x: at.x,
        z: at.z,
        end: { x: at.x, z: at.z },
        radius: role === 'S11' ? 1.5 : 0.5,
        duration,
        remaining: duration,
        target: target.id,
      };
      marks.push(mark);
      if (warning) ctx.intent(mark);
      else ctx.effect(mark);
    }
  }

  function track() {
    if (role === 'S11' || role === 'S14') return;
    for (let i = 0; i < marks.length; i++) {
      const m = marks[i],
        unit = escorts[i];
      const half = role === 'S15' ? 0.5 : 0;
      m.x = unit.x - half;
      m.end.x = unit.x + half;
      m.z = m.end.z = unit.z;
      if (boom) {
        boom.x = unit.x;
        boom.z = unit.z;
        m.radius = 0.1;
      }
    }
  }

  function announce(ctx: CombatContext, actor: Enemy) {
    if (start < 0) start = ctx.tick;
    const tuning = ctx.rules.mechanic[role];
    if (ctx.tick - start >= tuning.seek) return finish(ctx);
    if (!select(ctx, actor)) return;
    strike = ctx.tick + tuning.tell;
    end = strike + ('duration' in tuning ? tuning.duration : 1);
    if (!ctx.reserve({ actorId: actor.id, kind: role, strike, end, strips: [] })) return;

    phase = 'warn';
    close = ctx.rules.mechanic.S11.close;
    if (role === 'S15') {
      const target = escorts[0];
      boom = {
        id: actor.id * 1000 + 1,
        owner: actor.id,
        source: role,
        x: target.x,
        z: target.z,
        radius: 0.5,
        hp: ctx.rules.mechanic.S15.boomHp,
        remaining: end - ctx.tick,
      };
      ctx.devices.push(boom);
    }
    paint(ctx, actor);
    ctx.signal('latch', actor);
  }

  function reclaimed(ctx: CombatContext) {
    const clerk = escorts[0];
    return (
      ctx.game.map.objectives[property].hp <= 0 ||
      (distance(ctx.player, clerk) <= close && ctx.visible(ctx.player, clerk))
    );
  }

  function commit(ctx: CombatContext, actor: Enemy) {
    if (role === 'S13') {
      for (const light of escorts) {
        if (!eligible(ctx, role, light)) continue;
        light.wet = 0;
        ctx.status(light).received = true;
        ctx.signal('clack', light);
      }
      return finish(ctx);
    }
    if (role === 'S14') {
      const drops = ctx.game.survivors.drops;
      let keep = 0;
      for (const drop of parcels) {
        if (drop.kind !== 'xp' || drop.pulling || drop.held || !drops.includes(drop)) continue;
        drop.held = true;
        parcels[keep++] = drop;
      }
      parcels.length = keep;
      if (!keep) return finish(ctx);
    } else {
      const target = escorts[0];
      if (!eligible(ctx, role, target)) return finish(ctx);
      if (role === 'S11' && (reclaimed(ctx) || lotFor(ctx, target) < 0)) return finish(ctx);
      const status = ctx.status(target);
      status.received = true;
      if (role === 'S11') {
        status.property = property;
        status.propertyUntil = end;
      } else {
        status.shieldUntil = end;
        if (role === 'S12') status.arcShield = true;
        else status.floorShield = true;
      }
    }
    phase = 'active';
    paint(ctx, actor);
    ctx.signal('relay', actor);
  }

  function spent(ctx: CombatContext) {
    if (ctx.tick >= end) return true;
    if (role === 'S14') return false;
    if (escorts[0].hp <= 0) return true;
    if (role === 'S11') return reclaimed(ctx);
    const status = ctx.status(escorts[0]);
    return role === 'S12' ? !status.arcShield : !status.floorShield;
  }

  return {
    intent(ctx, { actor }) {
      if (!actor || phase === 'exit') return;
      owner = actor;
      if (actor.hp <= 0 || (boom && boom.hp <= 0)) return finish(ctx);
      if (phase === 'seek') announce(ctx, actor);
      else if (phase === 'warn' && ctx.tick >= strike) commit(ctx, actor);
      else if (phase === 'active' && spent(ctx)) return finish(ctx);
      const status = ctx.status(actor);
      status.phase = phase;
      status.attacking = phase === 'warn' || phase === 'active';
      status.remaining = status.attacking ? (phase === 'warn' ? strike : end) - ctx.tick : 0;
      track();
    },
    preMove(ctx) {
      if (phase === 'active' && spent(ctx)) finish(ctx);
    },
    impact(ctx, event) {
      if (role === 'S14' && event.target === owner && event.paidSlot !== undefined && event.direct)
        finish(ctx);
    },
    wreck(ctx, unit) {
      if (unit === owner || (phase === 'active' && escorts[0] === unit)) finish(ctx);
    },
    endWave: finish,
  };
}

function timing(tell = 60) {
  return {
    tell: knob(t('Warning', 'Предупреждение'), 'ticks', tell, 1),
    seek: knob(t('Search time', 'Время поиска'), 'ticks', 180, 1),
  };
}
const duration = () => knob(t('Effect duration', 'Длительность эффекта'), 'ticks', 180, 1);
export const entries = {
  S11: {
    label: t('Claim Surveyor', 'Землемер'),
    description: t(
      'Marks a lot for one idle Clerk. Move close to draw it away.',
      'Отмечает дом для свободного клерка. Подойдите ближе, чтобы отвлечь его.',
    ),
    tuning: {
      ...timing(90),
      duration: duration(),
      close: knob(t('Bait distance', 'Дистанция приманки'), 'tiles', 2, 0.5, 6, 0.1),
    },
    behavior: { create: () => intervention('S11') },
  },
  S12: {
    label: t('Fuse Caddy', 'Предохранитель'),
    description: t(
      'A copper kite grounds one chain arc. Spray the protected bot directly.',
      'Медный змей гасит одну дугу цепного разряда. Бейте по боту прямой струёй.',
    ),
    tuning: { ...timing(), duration: duration() },
    behavior: { create: () => intervention('S12') },
  },
  S13: {
    label: t('Blotter', 'Промокашка'),
    description: t(
      'Dries two light bots once, not the road. Soak them again.',
      'Один раз сушит двух лёгких ботов, но не дорогу. Намочите их снова.',
    ),
    tuning: { ...timing(), limit: knob(t('Lights', 'Лёгкие боты'), 'bots', 2, 1, 2) },
    behavior: { create: () => intervention('S13') },
  },
  S14: {
    label: t('Parcel Magnet', 'Посылочный магнит'),
    description: t(
      'Suspends up to three loose salvage pieces in place. Spray the magnet to free them.',
      'Удерживает на месте до трёх трофеев. Облейте магнит, чтобы забрать их.',
    ),
    tuning: {
      ...timing(),
      duration: duration(),
      limit: knob(t('Salvage limit', 'Лимит трофеев'), 'drops', 3, 1, 3),
    },
    behavior: { create: () => intervention('S14') },
  },
  S15: {
    label: t('Spill Sock', 'Боновый заслон'),
    description: t(
      'Shields one bot from a single redirected floor jet. Spray the boom first.',
      'Защищает бота от одной ответной струи из клапана. Сначала сбейте заслон водой.',
    ),
    tuning: {
      ...timing(),
      duration: duration(),
      boomHp: knob(t('Boom strength', 'Прочность заслона'), 'HP', 6, 1, 60),
    },
    behavior: { create: () => intervention('S15') },
  },
} satisfies Family<Role>;
