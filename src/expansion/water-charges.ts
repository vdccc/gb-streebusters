import {
  FULL_RUST,
  GRIND_RATE,
  GRIND_WINDOW,
  RUST_GATES,
  RUST_HOLD,
  RUST_STUN,
  isFullyRusted,
  rustStrength,
} from '../corrosion';
import { JET_CORE, inCounterjet } from '../counterjet';
import { impulse } from '../flight';
import { hullEntry } from '../grid';
import { gatedCorrosionRate } from '../hardness';
import { t } from '../i18n';
import type { Enemy, Point } from '../model';
import { soakSeconds } from '../soak';
import { knob, type ContactEvent, type Family, type Frame, type Mechanic } from './behavior';
import type { CombatContext, Footprint } from './contracts';
import { sweepWater, type WaterTarget as Target } from './water-flight';

type Source = 'W04' | 'W05' | 'W06';
type Settings = CombatContext['rules']['mechanic'];
const MASS = { W04: 0.06, W05: 0.032, W06: 0.03 } as const;
const REACH = 9.4;
const HEDGE_DEFAULTS = { spikes: 20, spikeLength: 2.6, damage: 6 } as const;
// M26 ships 20 spikes in the registry; clamp older saved rules up to a real burst.
const HEDGE_MIN_SPIKES = 16;
const BLACKHOLE_DEFAULTS = {
  radius: 4.5,
  spikeDamage: 9,
  pull: 12,
  collapseDamage: 21,
  rebound: 5,
} as const;
const GLAVES_DEFAULTS = { perRing: 6, lifetime: 450, damage: 7.5, interval: 8 } as const;
const OXYGENIC_DEFAULTS = { corrosion: 1, interval: 15, slow: 30 } as const;
// Hydrogenic chain bursts grow convexly with the number of attached bubbles.
// A bubble burst scales with attached count at the shipped base 8:
// N=1..10 use round(0.5N + 0.05N²) → 1, 1, 2, 3, 4, 5, 6, 7, 9, 10 HP. Even at
// max pressure (1.57×) ten bubbles plus contact chip stay below a courier's 18 HP.
// N=11..15 ramp as 10 + 230×((N-10)/5)² → 19, 47, 93, 157, 240 HP, preserving the
// original 240 HP ceiling (30× the base burst knob) at 15 bubbles.
const BURST_CAP_MULTIPLIER = 30;
const BURST_UNIT_BASE = 8;
const BURST_RAMP_START = 10;
const BURST_SMALL_CAP = 10;
const MAX_BOT_BUBBLES = 15;

export function hydrogenicBurstDamage(bubbles: number, base: number) {
  const n = Math.max(0, Math.floor(bubbles));
  if (n <= 0 || base <= 0) return 0;
  const scale = base / BURST_UNIT_BASE;
  if (n <= BURST_RAMP_START) return Math.round((0.5 * n + 0.05 * n * n) * scale);
  const span = (n - BURST_RAMP_START) / (MAX_BOT_BUBBLES - BURST_RAMP_START);
  const t = Math.min(1, span);
  const max = BURST_CAP_MULTIPLIER * BURST_UNIT_BASE;
  return Math.round((BURST_SMALL_CAP + (max - BURST_SMALL_CAP) * t * t) * scale);
}
const KNIFE_RINGS = [1.5, 2.3, 3.1] as const;
// 3.5x the original 0.02 rad/tick orbit spin: knives visibly whirl instead of creeping.
const KNIFE_SPIN = 0.07;
const KNIFE_REACH = 0.25;
const KNIFE_LENGTH = 0.6;
const COLLAPSE_TICKS = 18;
const COLLAPSE_WINDOW = 18;
const COLLAPSE_BUNCH = 0.45;
const CLUSTER_MIN = 0.26;
const CLUSTER_SPAN = 0.34;
// Collision rebound: outward speed decays exponentially (drag 5/s) until nearly still.
const REBOUND_MAX_TICKS = 90;
const REBOUND_DRAG = 5;
const REBOUND_STOP = 0.12;
const REBOUND_SEPARATION = 0.75;
const SIDE_SPIKE_VISUAL = 1.1;
const STICKY_SPIKE_LENGTH = 0.65;
const STICKY_WIDTH = 0.08;
const STICKY_BLOB = 0.2;
// Hydrogenic/Oxygenic blow a continuous cone: each bubble samples a uniform angle
// in [-BUBBLE_SPREAD, +BUBBLE_SPREAD] radians around the player's aim.
const BUBBLE_SPREAD = 0.48;
const BUBBLE_RADIUS = 0.14;
const BUBBLE_ATTACH_RADIUS = 0.16;
const TOROID_SEGMENTS = 8;
const TOROID_WAVES = 4;
const TOROID_RADIUS = 0.55;
const TOROID_WAVE_RADIUS = 0.22;
const TOROID_SPIN = 5.2;

function modTuning<K extends string>(
  ctx: CombatContext,
  id: string,
  defaults: Readonly<Record<K, number>>,
): Record<K, number> {
  const table = ctx.rules.mechanic as unknown as Record<string, Partial<Record<K, number>> | undefined>;
  const raw = table[id];
  const result = { ...defaults } as Record<K, number>;
  if (!raw) return result;
  for (const key of Object.keys(defaults) as K[]) {
    const value = raw[key];
    if (typeof value === 'number' && Number.isFinite(value)) result[key] = value;
  }
  return result;
}

type BossTarget = CombatContext['bossTargets'][number];
type Victim = Enemy | BossTarget;
type Extra = Record<string, unknown>;

function isVictim(target: Target): target is Victim {
  return 'kind' in target || 'maxHp' in target || 'forward' in target;
}

function victims(ctx: CombatContext): Victim[] {
  return [...ctx.units, ...ctx.bossTargets];
}

function hullRadius(ctx: CombatContext, target: Victim) {
  return 'kind' in target ? (ctx.rules.enemy[target.kind]?.radius ?? 0.4) : target.radius;
}

function launch(
  cost: number,
  interval: number,
  range: number,
  speed: number,
  damage: number,
  width = 0.2,
) {
  return {
    cost: knob(t('Launch cost', 'Расход на выстрел'), 'L', cost, 0, 100, 0.1),
    interval: knob(t('Launch interval', 'Интервал выстрелов'), 'ticks', interval, 1),
    speed: knob(t('Flight speed', 'Скорость полёта'), 'tiles/s', speed, 1, 120),
    width: knob(t('Half width', 'Полуширина'), 'tiles', width, 0, 1, 0.01),
    range: knob(t('Range', 'Дальность'), 'tiles', range, 0.1, 20, 0.1),
    damage: knob(t('Impact damage', 'Урон при попадании'), 'HP', damage, 0, 120, 0.1),
  };
}

function force(ctx: CombatContext) {
  return 1 + 0.19 * ctx.game.levels.force;
}

function price(ctx: CombatContext, rules: { cost: number }) {
  return rules.cost * (1 - 0.12 * ctx.game.levels.recycle);
}

function mark(
  ctx: CombatContext,
  id: number,
  source: Source,
  shape: Footprint['shape'],
  at: Point,
  end: Point,
  radius: number,
  duration: number,
  target?: number,
  extra?: Extra,
) {
  ctx.effect({
    id,
    source,
    shape,
    x: at.x,
    z: at.z,
    end: { x: end.x, z: end.z },
    radius,
    duration,
    remaining: duration,
    ...(target === undefined ? {} : { target }),
    ...(extra ?? {}),
  } as Footprint);
}

// A local deterministic stream keeps the 25% bubble pass-through repeatable in trials.
function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type BallMode = 'base' | 'hedge' | 'blackhole';
type SpikeKind = 'side' | 'hedge' | 'sticky';

interface Ball extends Point {
  dx: number;
  dz: number;
  left: number;
  mode: BallMode;
  age: number;
  hits: Set<Target>;
}

interface Spike extends Point {
  kind: SpikeKind;
  dx: number;
  dz: number;
  left: number;
  total: number;
  speed: number;
  width: number;
  damage: number;
  pushScale: number;
  born: number;
  traveled: number;
  visual: number;
  spikeId: number;
  hits?: Set<Target>;
  target?: Victim;
  collapse?: Collapse;
}

interface ClusterBody {
  vx: number;
  vz: number;
  ox: number;
  oz: number;
  anchored: boolean;
}

interface Collapse extends Point {
  radius: number;
  phase: 'wait' | 'pull' | 'rebound';
  wait: number;
  left: number;
  pending: number;
  pull: number;
  damage: number;
  rebound: number;
  reboundLeft: number;
  targets: Victim[];
  damaged: Set<Victim>;
  bodies: Map<Victim, ClusterBody>;
}

function crosscut(): Mechanic {
  let ready = 0;
  let serial = 0;
  let spikeSerial = 0;
  const balls: Ball[] = [];
  const spikes: Spike[] = [];
  const collapses: Collapse[] = [];

  function emitBall(ctx: CombatContext, ball: Ball, rules: Settings['W04']) {
    mark(ctx, ++serial, 'W04', 'disk', ball, ball, rules.width * 1.6, 1, undefined, {
      ball: 'spiky',
      mode: ball.mode,
      age: ball.age,
      spin: ball.age * 0.28,
      spikes: ball.mode === 'base' ? 2 : 0,
    });
  }

  function sweepBall(
    ctx: CombatContext,
    ball: Ball,
    from: Point,
    travel: number,
    rules: Settings['W04'],
  ) {
    if (travel <= 1e-9) return;
    const contacts: { target: Target; entry: number; radius: number }[] = [];
    for (const { target, radius } of targets(ctx, ball.hits)) {
      const entry = hullEntry(
        target.x - from.x,
        target.z - from.z,
        ball.dx,
        ball.dz,
        radius + rules.width * 1.6,
        travel,
      );
      if (entry <= travel + 1e-8) contacts.push({ target, entry, radius });
    }
    contacts.sort((a, b) => {
      if (a.entry !== b.entry) return a.entry - b.entry;
      return typeof a.target.id === 'number' && typeof b.target.id === 'number'
        ? a.target.id - b.target.id
        : String(a.target.id).localeCompare(String(b.target.id));
    });
    for (const { target } of contacts) {
      if (ball.hits.has(target)) continue;
      ball.hits.add(target);
      const boost = force(ctx);
      const push = impulse(MASS.W04, rules.speed, 1) * boost * 0.5;
      ctx.hit(target, rules.damage * boost, 'W04', push, ball, true, true);
      ctx.signal('splash', target);
      mark(
        ctx,
        ++serial,
        'W04',
        'ring',
        target,
        target,
        rules.width * 2,
        4,
        typeof target.id === 'number' ? target.id : undefined,
        { spike: 'ball', ball: 'spiky', born: ctx.tick },
      );
    }
  }

  function spawnSideSpikes(ctx: CombatContext, ball: Ball, rules: Settings['W04']) {
    for (const side of [1, -1]) {
      const dx = ball.dz * side;
      const dz = -ball.dx * side;
      spikes.push({
        kind: 'side',
        x: ball.x,
        z: ball.z,
        dx,
        dz,
        left: rules.spikeReach,
        total: rules.spikeReach,
        speed: rules.spikeSpeed,
        width: rules.width,
        damage: rules.damage,
        pushScale: 0.5,
        born: ctx.tick,
        traveled: 0,
        visual: Math.min(rules.spikeReach, SIDE_SPIKE_VISUAL),
        spikeId: ++spikeSerial,
      });
    }
  }

  function hedge(ctx: CombatContext, ball: Ball, rules: Settings['W04']) {
    const tune = modTuning(ctx, 'M26', HEDGE_DEFAULTS);
    const count = Math.max(HEDGE_MIN_SPIKES, Math.round(tune.spikes));
    const length = Math.max(0.1, tune.spikeLength);
    const center = { x: ball.x, z: ball.z };
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      const dx = Math.cos(angle);
      const dz = Math.sin(angle);
      spikes.push({
        kind: 'hedge',
        x: center.x,
        z: center.z,
        dx,
        dz,
        left: length,
        total: length,
        speed: rules.spikeSpeed,
        width: rules.width,
        damage: Math.max(0, tune.damage),
        pushScale: 0,
        born: ctx.tick,
        traveled: 0,
        visual: Math.min(length, 2.6),
        spikeId: ++spikeSerial,
        hits: new Set(),
      });
    }
    mark(ctx, ++serial, 'W04', 'disk', center, center, rules.width * 1.6, 3, undefined, {
      burst: 'hedge',
      spike: 'hedge',
      spikes: count,
    });
  }

  function blackhole(ctx: CombatContext, ball: Ball, rules: Settings['W04']) {
    const tune = modTuning(ctx, 'M27', BLACKHOLE_DEFAULTS);
    const radius = Math.max(0.1, tune.radius);
    const center = { x: ball.x, z: ball.z };
    const trapped = victims(ctx).filter(
      (target) => target.hp > 0 && Math.hypot(target.x - center.x, target.z - center.z) <= radius + 1e-9,
    );
    const collapse: Collapse = {
      x: center.x,
      z: center.z,
      radius,
      phase: 'wait',
      wait: 0,
      left: COLLAPSE_TICKS,
      pending: trapped.length,
      pull: Math.max(0, tune.pull),
      // Stored as base values; Water Under Pressure scales both damage paths on impact.
      damage: Math.max(0, tune.collapseDamage),
      rebound: Math.max(0, tune.rebound),
      reboundLeft: 0,
      targets: trapped,
      damaged: new Set(),
      bodies: new Map(),
    };
    trapped.forEach((target, index) => {
      const id = Math.abs(Number(target.id) || index);
      const bearing = Math.atan2(target.z - center.z, target.x - center.x);
      const fan =
        (index === 0 ? 0 : (index % 2 ? 1 : -1) * Math.ceil(index / 2) * 0.5) + (id % 2 ? 0.12 : -0.12);
      const angle = bearing + fan;
      const dist = CLUSTER_MIN + CLUSTER_SPAN * ((index % 3) / 2) + 0.06 * (id % 2);
      collapse.bodies.set(target, {
        vx: 0,
        vz: 0,
        ox: Math.cos(angle) * dist,
        oz: Math.sin(angle) * dist,
        anchored: !('kind' in target),
      });
      const dx = target.x - center.x;
      const dz = target.z - center.z;
      const gap = Math.hypot(dx, dz);
      spikes.push({
        kind: 'sticky',
        x: center.x,
        z: center.z,
        dx: gap > 1e-8 ? dx / gap : 1,
        dz: gap > 1e-8 ? dz / gap : 0,
        left: gap,
        total: gap,
        speed: rules.spikeSpeed,
        width: STICKY_WIDTH,
        damage: Math.max(0, tune.spikeDamage),
        pushScale: 0,
        born: ctx.tick,
        traveled: 0,
        visual: STICKY_SPIKE_LENGTH,
        spikeId: ++spikeSerial,
        target,
        collapse,
      });
    });
    mark(ctx, ++serial, 'W04', 'ring', center, center, radius, COLLAPSE_TICKS, undefined, {
      collapse: true,
      cluster: true,
      phase: 'wait',
      lump: true,
      blob: STICKY_BLOB,
    });
    if (trapped.length) collapses.push(collapse);
  }

  function explode(ctx: CombatContext, ball: Ball, rules: Settings['W04']) {
    if (ball.mode === 'hedge') hedge(ctx, ball, rules);
    else blackhole(ctx, ball, rules);
  }

  function finishSticky(spike: Spike) {
    if (spike.collapse) spike.collapse.pending = Math.max(0, spike.collapse.pending - 1);
  }

  function updateSpikes(ctx: CombatContext, rules: Settings['W04']) {
    let live = 0;
    for (const spike of spikes) {
      if (spike.kind === 'sticky') {
        const target = spike.target;
        if (!target || target.hp <= 0) {
          finishSticky(spike);
          continue;
        }
        const dx = target.x - spike.x;
        const dz = target.z - spike.z;
        const gap = Math.hypot(dx, dz);
        const step = Math.min(spike.speed / 60, gap);
        if (gap <= 1e-8 || step >= gap - 1e-10) {
          // Water Under Pressure buff (1 + 0.19 × levels.force) scales spike damage.
          const boost = force(ctx);
          const from = spike.collapse ?? spike;
          ctx.hit(target, spike.damage * boost, 'W04', 0, from, true, true);
          ctx.signal('splash', target);
          mark(ctx, ++serial, 'W04', 'disk', target, target, BUBBLE_ATTACH_RADIUS, 4, target.id, {
            spike: 'sticky',
            stuck: true,
            blob: STICKY_BLOB,
            blobAt: 'end',
            spikeId: spike.spikeId,
          });
          mark(ctx, ++serial, 'W04', 'ring', target, target, rules.width * 2, 4, target.id, {
            spike: 'sticky',
            stuck: true,
            blob: STICKY_BLOB,
          });
          finishSticky(spike);
          continue;
        }
        spike.dx = dx / gap;
        spike.dz = dz / gap;
        spike.x += spike.dx * step;
        spike.z += spike.dz * step;
        spike.left = gap - step;
        spike.traveled += step;
        const tail = {
          x: spike.x - spike.dx * STICKY_SPIKE_LENGTH,
          z: spike.z - spike.dz * STICKY_SPIKE_LENGTH,
        };
        mark(ctx, ++serial, 'W04', 'line', tail, spike, STICKY_WIDTH, 1, target.id, {
          spike: 'sticky',
          spikeId: spike.spikeId,
          born: spike.born,
          blob: STICKY_BLOB,
          blobAt: 'end',
          dx: spike.dx,
          dz: spike.dz,
          speed: spike.speed,
          traveled: spike.traveled,
          length: STICKY_SPIKE_LENGTH,
        });
        spikes[live++] = spike;
        continue;
      }
      const step = Math.min(spike.speed / 60, spike.left);
      if (step <= 1e-8) continue;
      const from = { x: spike.x, z: spike.z };
      if (spike.kind === 'hedge') {
        const probe = { x: from.x + spike.dx * step, z: from.z + spike.dz * step };
        const wall = ctx.clip(from, probe, spike.width, 1);
        const travel = Math.min(step, wall);
        const hits = spike.hits ?? (spike.hits = new Set());
        const contacts: { target: Target; entry: number }[] = [];
        for (const { target, radius } of targets(ctx, hits)) {
          const entry = hullEntry(
            target.x - from.x,
            target.z - from.z,
            spike.dx,
            spike.dz,
            radius + spike.width,
            travel,
          );
          if (entry > travel + 1e-8) continue;
          if (!ctx.visible(from, target)) continue;
          contacts.push({ target, entry });
        }
        contacts.sort((a, b) => {
          if (a.entry !== b.entry) return a.entry - b.entry;
          return typeof a.target.id === 'number' && typeof b.target.id === 'number'
            ? a.target.id - b.target.id
            : String(a.target.id).localeCompare(String(b.target.id));
        });
        spike.x = from.x + spike.dx * travel;
        spike.z = from.z + spike.dz * travel;
        spike.traveled += travel;
        spike.left -= travel;
        const tail = {
          x: spike.x - spike.dx * spike.visual,
          z: spike.z - spike.dz * spike.visual,
        };
        const duration = Math.max(2, Math.round(spike.left / Math.max(0.01, spike.speed / 60)));
        mark(ctx, ++serial, 'W04', 'line', tail, spike, spike.width, duration, undefined, {
          spike: 'hedge',
          spikeId: spike.spikeId,
          born: spike.born,
          dx: spike.dx,
          dz: spike.dz,
          speed: spike.speed,
          traveled: spike.traveled,
          length: spike.visual,
          cone: true,
          taper: true,
        });
        const boost = force(ctx);
        for (const contact of contacts) {
          if (!hits.has(contact.target)) {
            hits.add(contact.target);
            ctx.hit(contact.target, spike.damage * boost, 'W04', 0, from, true, true);
            ctx.signal('splash', contact.target);
            mark(
              ctx,
              ++serial,
              'W04',
              'ring',
              contact.target,
              contact.target,
              rules.width * 2,
              4,
              typeof contact.target.id === 'number' ? contact.target.id : undefined,
              { spike: 'hedge', spikeId: spike.spikeId, born: spike.born, targeted: true },
            );
          }
        }
        if (wall < step - 1e-9) {
          ctx.signal('splash', spike);
          continue;
        }
        if (spike.left > 1e-8) spikes[live++] = spike;
        continue;
      }
      const hit = sweepWater(
        ctx,
        spike,
        spike.dx,
        spike.dz,
        step,
        spike.width,
        (step * 60) / spike.speed,
      );
      spike.x = hit.end.x;
      spike.z = hit.end.z;
      spike.traveled += hit.distance;
      spike.left -= hit.distance;
      const tail = {
        x: spike.x - spike.dx * spike.visual,
        z: spike.z - spike.dz * spike.visual,
      };
      const duration = Math.max(2, Math.round(spike.left / Math.max(0.01, spike.speed / 60)));
      mark(ctx, ++serial, 'W04', 'line', tail, spike, spike.width, duration, undefined, {
        spike: spike.kind,
        spikeId: spike.spikeId,
        born: spike.born,
        dx: spike.dx,
        dz: spike.dz,
        speed: spike.speed,
        traveled: spike.traveled,
        length: spike.visual,
      });
      if (hit.target) {
        const boost = force(ctx);
        const push = impulse(MASS.W04, spike.speed, 1) * boost * spike.pushScale;
        ctx.hit(hit.target, spike.damage * boost, 'W04', push, spike, true, true);
        ctx.signal('splash', hit.target);
        mark(
          ctx,
          ++serial,
          'W04',
          'ring',
          hit.target,
          hit.target,
          rules.width * 2,
          4,
          typeof hit.target.id === 'number' ? hit.target.id : undefined,
          { spike: spike.kind, spikeId: spike.spikeId, born: spike.born, targeted: true },
        );
        continue;
      }
      if (hit.blocked) {
        ctx.signal('splash', hit.end);
        continue;
      }
      if (spike.left > 1e-8) spikes[live++] = spike;
    }
    spikes.length = live;
  }

  function startRebound(collapse: Collapse) {
    const live: { target: Victim; body: ClusterBody }[] = [];
    for (const target of collapse.targets) {
      if (target.hp <= 0) continue;
      const body = collapse.bodies.get(target);
      if (!body || body.anchored) continue;
      live.push({ target, body });
    }
    if (collapse.rebound <= 0 || !live.length) return false;
    for (const { target, body } of live) {
      let dx = target.x - collapse.x;
      let dz = target.z - collapse.z;
      let gap = Math.hypot(dx, dz);
      if (gap < 0.05) {
        dx = body.ox;
        dz = body.oz;
        gap = Math.hypot(dx, dz);
      }
      if (gap < 1e-6) {
        dx = 1;
        dz = 0;
        gap = 1;
      }
      body.vx = (dx / gap) * collapse.rebound;
      body.vz = (dz / gap) * collapse.rebound;
    }
    // Bodies still overlapping after the pull also push each other apart.
    for (let i = 0; i < live.length; i++) {
      for (let j = i + 1; j < live.length; j++) {
        const a = live[i]!;
        const b = live[j]!;
        let dx = a.target.x - b.target.x;
        let dz = a.target.z - b.target.z;
        let gap = Math.hypot(dx, dz);
        if (gap >= REBOUND_SEPARATION) continue;
        if (gap < 1e-6) {
          dx = a.body.ox - b.body.ox;
          dz = a.body.oz - b.body.oz;
          gap = Math.hypot(dx, dz);
        }
        if (gap < 1e-6) {
          dx = 1;
          dz = 0;
          gap = 1;
        }
        const push = collapse.rebound * 0.5 * (1 - gap / REBOUND_SEPARATION);
        const ux = dx / gap;
        const uz = dz / gap;
        a.body.vx += ux * push;
        a.body.vz += uz * push;
        b.body.vx -= ux * push;
        b.body.vz -= uz * push;
      }
    }
    const cap = collapse.rebound * 1.5;
    for (const { body } of live) {
      const speed = Math.hypot(body.vx, body.vz);
      if (speed > cap) {
        body.vx = (body.vx / speed) * cap;
        body.vz = (body.vz / speed) * cap;
      }
    }
    return true;
  }

  function stepRebound(ctx: CombatContext, collapse: Collapse) {
    const dt = 1 / 60;
    const drag = 1 / (1 + REBOUND_DRAG * dt);
    let moving = 0;
    for (const target of collapse.targets) {
      if (target.hp <= 0) continue;
      const body = collapse.bodies.get(target);
      if (!body || body.anchored) continue;
      body.vx *= drag;
      body.vz *= drag;
      if (Math.hypot(body.vx, body.vz) < REBOUND_STOP) {
        body.vx = 0;
        body.vz = 0;
        continue;
      }
      moving++;
      ctx.move(target, body.vx * dt, body.vz * dt, hullRadius(ctx, target));
    }
    collapse.reboundLeft--;
    if (!moving) collapse.reboundLeft = 0;
  }

  function stepCollapse(ctx: CombatContext, collapse: Collapse) {
    const dt = 1 / 60;
    if (collapse.phase === 'wait') {
      collapse.wait++;
      if (collapse.pending > 0 && collapse.wait < COLLAPSE_WINDOW) {
        mark(ctx, ++serial, 'W04', 'ring', collapse, collapse, collapse.radius, 1, undefined, {
          collapse: true,
          cluster: true,
          lump: true,
          phase: 'wait',
          pending: collapse.pending,
        });
        return;
      }
      collapse.phase = 'pull';
      collapse.wait = 0;
    }
    if (collapse.phase === 'pull') {
      const final = collapse.left <= 1;
      const accel = collapse.pull * 8;
      const maxSpeed = collapse.pull * 2.5;
      for (const target of collapse.targets) {
        if (target.hp <= 0) continue;
        const body = collapse.bodies.get(target);
        if (!body) continue;
        const slotX = collapse.x + body.ox;
        const slotZ = collapse.z + body.oz;
        if (!body.anchored && collapse.pull > 0) {
          const dx = slotX - target.x;
          const dz = slotZ - target.z;
          const gap = Math.hypot(dx, dz);
          const desired = Math.min(maxSpeed, gap * 12);
          const tvx = gap > 1e-8 ? (dx / gap) * desired : 0;
          const tvz = gap > 1e-8 ? (dz / gap) * desired : 0;
          body.vx += Math.max(-accel * dt, Math.min(accel * dt, tvx - body.vx));
          body.vz += Math.max(-accel * dt, Math.min(accel * dt, tvz - body.vz));
          const drag = 1 / (1 + 3 * dt);
          body.vx *= drag;
          body.vz *= drag;
          if (gap > 1e-8) ctx.move(target, body.vx * dt, body.vz * dt, hullRadius(ctx, target));
        }
        if (collapse.damaged.has(target)) continue;
        const bunched = body.anchored
          ? final
          : Math.hypot(target.x - slotX, target.z - slotZ) <= COLLAPSE_BUNCH || final;
        if (!bunched) continue;
        collapse.damaged.add(target);
        // Water Under Pressure buff (1 + 0.19 × levels.force) scales collapse damage.
        ctx.hit(target, collapse.damage * force(ctx), 'W04', 0, collapse, true, true);
        ctx.signal('splash', target);
        mark(
          ctx,
          ++serial,
          'W04',
          'ring',
          target,
          target,
          COLLAPSE_BUNCH * 2,
          4,
          typeof target.id === 'number' ? target.id : undefined,
          { collapse: true, cluster: true, lump: true, phase: 'pull' },
        );
      }
      collapse.left--;
      if (collapse.left > 0) {
        mark(
          ctx,
          ++serial,
          'W04',
          'ring',
          collapse,
          collapse,
          Math.max(0.2, collapse.radius * (collapse.left / COLLAPSE_TICKS)),
          1,
          undefined,
          {
            collapse: true,
            cluster: true,
            lump: true,
            phase: 'pull',
            pull: collapse.pull,
            left: collapse.left,
          },
        );
        return;
      }
      if (!startRebound(collapse)) return;
      collapse.phase = 'rebound';
      collapse.reboundLeft = REBOUND_MAX_TICKS;
      mark(
        ctx,
        ++serial,
        'W04',
        'ring',
        collapse,
        collapse,
        Math.max(0.2, collapse.radius * 0.6),
        8,
        undefined,
        {
          collapse: true,
          cluster: true,
          lump: true,
          phase: 'rebound',
          rebound: collapse.rebound,
        },
      );
      return;
    }
    stepRebound(ctx, collapse);
  }

  return {
    fire(ctx, frame) {
      const rules = ctx.rules.mechanic.W04;
      const modifier = ctx.player.mutator as string;
      if (frame.selected && frame.held && ctx.tick >= ready) {
        if (ctx.spend(price(ctx, rules), 'W04')) {
          frame.paid = true;
          ready = ctx.tick + rules.interval;
          balls.push({
            x: ctx.player.x,
            z: ctx.player.z,
            dx: frame.aim.x,
            dz: frame.aim.z,
            left: rules.range,
            mode: modifier === 'M26' ? 'hedge' : modifier === 'M27' ? 'blackhole' : 'base',
            age: 0,
            hits: new Set(),
          });
          ctx.signal('spray', ctx.player);
        }
      }

      let liveBalls = 0;
      for (const ball of balls) {
        if (ball.mode !== 'base') {
          if (!frame.held || !frame.selected) {
            explode(ctx, ball, rules);
            continue;
          }
          const step = Math.min(rules.speed / 60, ball.left);
          const end = { x: ball.x + ball.dx * step, z: ball.z + ball.dz * step };
          const wall = ctx.clip(ball, end, rules.width, (step * 60) / rules.speed);
          const travel = Math.min(step, wall);
          ball.x += ball.dx * travel;
          ball.z += ball.dz * travel;
          ball.left -= travel;
          ball.age++;
          emitBall(ctx, ball, rules);
          const blocked = wall < step - 1e-9;
          if (blocked) {
            ctx.signal('splash', ball);
            explode(ctx, ball, rules);
            continue;
          }
          if (ball.left <= 1e-8) {
            explode(ctx, ball, rules);
            continue;
          }
          balls[liveBalls++] = ball;
          continue;
        }
        const step = Math.min(rules.speed / 60, ball.left);
        const from = { x: ball.x, z: ball.z };
        const end = { x: ball.x + ball.dx * step, z: ball.z + ball.dz * step };
        const wall = ctx.clip(ball, end, rules.width, (step * 60) / rules.speed);
        const travel = Math.min(step, wall);
        ball.x += ball.dx * travel;
        ball.z += ball.dz * travel;
        ball.left -= travel;
        ball.age++;
        sweepBall(ctx, ball, from, travel, rules);
        emitBall(ctx, ball, rules);
        const cadence = Math.max(1, Math.round(rules.spikeInterval));
        if (ball.age === 1 || (ball.age - 1) % cadence === 0) spawnSideSpikes(ctx, ball, rules);
        const blocked = wall < step - 1e-9;
        if (blocked) ctx.signal('splash', ball);
        if (!blocked && ball.left > 1e-8) balls[liveBalls++] = ball;
      }
      balls.length = liveBalls;

      updateSpikes(ctx, rules);

      let liveCollapses = 0;
      for (const collapse of collapses) {
        stepCollapse(ctx, collapse);
        const alive = collapse.phase === 'rebound' ? collapse.reboundLeft > 0 : collapse.left > 0;
        if (alive) collapses[liveCollapses++] = collapse;
      }
      collapses.length = liveCollapses;
    },
    endWave() {
      balls.length = spikes.length = collapses.length = 0;
      ready = 0;
    },
  };
}

function targets(ctx: CombatContext, hits: Set<Target>) {
  const list: { target: Target; entry: number; radius: number }[] = [];
  for (const unit of ctx.units)
    if (unit.hp > 0 && !hits.has(unit))
      list.push({ target: unit, entry: 0, radius: ctx.rules.enemy[unit.kind]?.radius ?? 0.4 });
  for (const device of ctx.devices)
    if (device.remaining > 0 && !hits.has(device))
      list.push({ target: device, entry: 0, radius: device.radius });
  for (const face of ctx.bossTargets)
    if (face.hp > 0 && !hits.has(face)) list.push({ target: face, entry: 0, radius: face.radius });
  return list;
}

interface Knife extends Point {
  id: number;
  spawnTick: number;
  angle: number;
  radius: number;
  ring: number;
  slot: number;
  spin: number;
  left: number;
}

interface WaveCast extends Point {
  origin: Point;
  aim: Point;
  time: number;
  u: number;
  leg: 'out' | 'back';
  hits: Set<Target>;
  totalHits: number;
  spin: number;
}

function returnMain(): Mechanic {
  let ready = 0;
  let serial = 0;
  let knifeSerial = 0;
  let knifeId = 0;
  const casts: WaveCast[] = [];
  const knives: Knife[] = [];

  function spawnKnife(ctx: CombatContext, rules: Settings['W05']) {
    const tune = modTuning(ctx, 'M28', GLAVES_DEFAULTS);
    const interval = Math.max(1, Math.round(tune.interval));
    const cost = price(ctx, rules) * Math.min(1, interval / Math.max(1, rules.interval));
    if (!ctx.spend(cost, 'W05')) return false;
    const perRing = Math.max(1, Math.round(tune.perRing));
    const ring = Math.floor(knifeSerial / perRing) % KNIFE_RINGS.length;
    const slot = knifeSerial % perRing;
    knifeSerial++;
    const angle = (slot / perRing) * Math.PI * 2 + ring * (Math.PI / perRing);
    const knife: Knife = {
      id: ++knifeId,
      spawnTick: ctx.tick,
      x: ctx.player.x,
      z: ctx.player.z,
      angle,
      radius: KNIFE_RINGS[ring],
      ring,
      slot,
      spin: ring % 2 ? -KNIFE_SPIN : KNIFE_SPIN,
      left: Math.max(1, Math.round(tune.lifetime)),
    };
    const existing = knives.findIndex((other) => other.ring === ring && other.slot === slot);
    if (existing >= 0) knives[existing] = knife;
    else knives.push(knife);
    ctx.signal('spray', ctx.player);
    return true;
  }

  function spawnCast(ctx: CombatContext, frame: Frame, rules: Settings['W05']) {
    if (!ctx.spend(price(ctx, rules), 'W05')) return false;
    casts.push({
      x: ctx.player.x,
      z: ctx.player.z,
      origin: { x: ctx.player.x, z: ctx.player.z },
      aim: { x: frame.aim.x, z: frame.aim.z },
      time: 0,
      u: 0,
      leg: 'out',
      hits: new Set(),
      totalHits: 0,
      spin: 0,
    });
    ctx.signal('spray', ctx.player);
    return true;
  }

  function updateKnives(ctx: CombatContext, rules: Settings['W05']) {
    const tune = modTuning(ctx, 'M28', GLAVES_DEFAULTS);
    const boost = force(ctx);
    const push = impulse(MASS.W05, rules.speed, 1) * boost * 0.35;
    const damage = Math.max(0, tune.damage) * boost;
    let live = 0;
    for (const knife of knives) {
      if (--knife.left <= 0) continue;
      knife.angle += knife.spin;
      const cos = Math.cos(knife.angle);
      const sin = Math.sin(knife.angle);
      const edge = {
        x: ctx.player.x + cos * knife.radius,
        z: ctx.player.z + sin * knife.radius,
      };
      const orbit = Math.min(knife.radius, ctx.clip(ctx.player, edge, 0.05));
      knife.x = ctx.player.x + cos * orbit;
      knife.z = ctx.player.z + sin * orbit;
      let target: Target | undefined;
      let best = Infinity;
      for (const unit of ctx.units) {
        if (unit.hp <= 0) continue;
        const gap = Math.hypot(unit.x - knife.x, unit.z - knife.z) - hullRadius(ctx, unit);
        if (gap > KNIFE_REACH || gap >= best) continue;
        if (!ctx.visible(knife, unit)) continue;
        best = gap;
        target = unit;
      }
      for (const device of ctx.devices) {
        if (device.remaining <= 0) continue;
        const gap = Math.hypot(device.x - knife.x, device.z - knife.z) - device.radius;
        if (gap > KNIFE_REACH || gap >= best) continue;
        if (!ctx.visible(knife, device)) continue;
        best = gap;
        target = device;
      }
      for (const face of ctx.bossTargets) {
        if (face.hp <= 0) continue;
        const gap = Math.hypot(face.x - knife.x, face.z - knife.z) - face.radius;
        if (gap > KNIFE_REACH || gap >= best) continue;
        if (!ctx.visible(knife, face)) continue;
        best = gap;
        target = face;
      }
      if (target) {
        ctx.hit(target, damage, 'W05', push, knife, true, true);
        ctx.signal('splash', target);
        mark(
          ctx,
          ++serial,
          'W05',
          'ring',
          target,
          target,
          KNIFE_REACH,
          3,
          typeof target.id === 'number' ? target.id : undefined,
          { spike: 'knife', knife: knife.id, ring: knife.ring },
        );
        continue;
      }
      const sign = knife.spin < 0 ? -1 : 1;
      const tx = -Math.sin(knife.angle) * sign;
      const tz = Math.cos(knife.angle) * sign;
      const half = KNIFE_LENGTH / 2;
      const tail = { x: knife.x - tx * half, z: knife.z - tz * half };
      const tip = { x: knife.x + tx * half, z: knife.z + tz * half };
      mark(ctx, ++serial, 'W05', 'line', tail, tip, 0.09, 1, undefined, {
        spike: 'knife',
        taper: true,
        knife: knife.id,
        spawnTick: knife.spawnTick,
        orbit: knife.radius,
        ring: knife.ring,
        angle: knife.angle,
        spin: knife.spin,
        length: KNIFE_LENGTH,
      });
      knives[live++] = knife;
    }
    knives.length = live;
  }

  function updateCasts(ctx: CombatContext, rules: Settings['W05']) {
    const dt = 1 / 60;
    const range = Math.max(0.1, rules.range);
    const outSpeed = Math.max(0.01, rules.speed);
    const backSpeed = Math.max(0.01, rules.returnSpeed);
    const outTotal = (2 * range) / outSpeed;
    const aOut = (outSpeed * outSpeed) / (2 * range);
    const backTotal = (2 * range) / backSpeed;
    const aBack = (backSpeed * backSpeed) / range;
    const halfBack = range / backSpeed;
    const limit = Math.max(1, Math.round(rules.limit));
    let live = 0;
    for (const cast of casts) {
      const prevU = cast.u;
      const prevCenter = {
        x: cast.origin.x + cast.aim.x * prevU,
        z: cast.origin.z + cast.aim.z * prevU,
      };
      const prevSpin = cast.spin;
      const time = cast.time + dt;
      let u = prevU;
      let v = 0;
      let leg = cast.leg;
      let done = false;
      if (time <= outTotal) {
        u = Math.min(range, outSpeed * time - 0.5 * aOut * time * time);
        v = Math.max(0, outSpeed - aOut * time);
        leg = 'out';
      } else {
        const returnTime = time - outTotal;
        if (returnTime >= backTotal) {
          u = 0;
          v = 0;
          leg = 'back';
          done = true;
        } else {
          if (cast.leg === 'out') {
            cast.hits = new Set();
            cast.leg = 'back';
          }
          leg = 'back';
          if (returnTime <= halfBack) {
            u = range - 0.5 * aBack * returnTime * returnTime;
            v = -aBack * returnTime;
          } else {
            const tau = returnTime - halfBack;
            u = range / 2 - backSpeed * tau + 0.5 * aBack * tau * tau;
            v = -(backSpeed - aBack * tau);
          }
          u = Math.max(0, u);
        }
      }
      cast.time = time;
      cast.u = u;
      const sign = u > prevU + 1e-12 ? 1 : u < prevU - 1e-12 ? -1 : 0;
      let newCenter = {
        x: cast.origin.x + cast.aim.x * u,
        z: cast.origin.z + cast.aim.z * u,
      };
      const centerStep = Math.hypot(newCenter.x - prevCenter.x, newCenter.z - prevCenter.z);
      let blocked = false;
      if (centerStep > 1e-9) {
        const wall = ctx.clip(prevCenter, newCenter, rules.width, 1);
        if (wall < centerStep - 1e-9) {
          blocked = true;
          const travel = Math.max(0, wall);
          const ux = (newCenter.x - prevCenter.x) / centerStep;
          const uz = (newCenter.z - prevCenter.z) / centerStep;
          newCenter = { x: prevCenter.x + ux * travel, z: prevCenter.z + uz * travel };
          cast.u = prevU + sign * travel;
        }
      }
      cast.x = newCenter.x;
      cast.z = newCenter.z;
      cast.spin = (prevSpin + TOROID_SPIN * (leg === 'back' ? -1 : 1) * dt) % (Math.PI * 2);
      const previous: Point[] = [];
      const current: Point[] = [];
      for (let i = 0; i < TOROID_SEGMENTS; i++) {
        const base = (i / TOROID_SEGMENTS) * Math.PI * 2;
        const before = prevSpin + base;
        const after = cast.spin + base;
        previous.push({
          x: prevCenter.x + Math.cos(before) * TOROID_RADIUS,
          z: prevCenter.z + Math.sin(before) * TOROID_RADIUS,
        });
        current.push({
          x: newCenter.x + Math.cos(after) * TOROID_RADIUS,
          z: newCenter.z + Math.sin(after) * TOROID_RADIUS,
        });
      }
      const candidates: {
        target: Target;
        entry: number;
        from: Point;
        ux: number;
        uz: number;
        segment: number;
      }[] = [];
      const pool = targets(ctx, cast.hits);
      for (let i = 0; i < TOROID_SEGMENTS; i++) {
        const moveX = current[i]!.x - previous[i]!.x;
        const moveZ = current[i]!.z - previous[i]!.z;
        const move = Math.hypot(moveX, moveZ);
        if (move <= 1e-9) continue;
        const ux = moveX / move;
        const uz = moveZ / move;
        for (const { target, radius } of pool) {
          const entry = hullEntry(
            target.x - previous[i]!.x,
            target.z - previous[i]!.z,
            ux,
            uz,
            radius + rules.width,
            move,
          );
          if (entry <= move + 1e-8)
            candidates.push({ target, entry, from: previous[i]!, ux, uz, segment: i });
        }
      }
      candidates.sort((a, b) => {
        if (a.entry !== b.entry) return a.entry - b.entry;
        return typeof a.target.id === 'number' && typeof b.target.id === 'number'
          ? a.target.id - b.target.id
          : String(a.target.id).localeCompare(String(b.target.id));
      });
      for (const contact of candidates) {
        if (cast.totalHits >= limit) break;
        if (cast.hits.has(contact.target)) continue;
        cast.hits.add(contact.target);
        cast.totalHits++;
        const boost = force(ctx);
        const push = impulse(MASS.W05, Math.max(1, Math.abs(v)), 1) * boost;
        ctx.hit(contact.target, rules.damage * boost, 'W05', push, newCenter, true, true);
        ctx.signal('splash', contact.target);
        mark(
          ctx,
          ++serial,
          'W05',
          'ring',
          contact.target,
          {
            x: contact.target.x + contact.ux * 0.2,
            z: contact.target.z + contact.uz * 0.2,
          },
          rules.width,
          4,
          typeof contact.target.id === 'number' ? contact.target.id : undefined,
          {
            toroid: true,
            waves: TOROID_WAVES,
            wave: contact.segment % TOROID_WAVES,
            segment: contact.segment,
            segments: TOROID_SEGMENTS,
            returning: leg === 'back',
          },
        );
      }
      const dirX = cast.aim.x * (leg === 'back' ? -1 : 1);
      const dirZ = cast.aim.z * (leg === 'back' ? -1 : 1);
      for (let i = 0; i < TOROID_SEGMENTS; i++) {
        const at = current[i]!;
        const angle = cast.spin + (i / TOROID_SEGMENTS) * Math.PI * 2;
        mark(
          ctx,
          ++serial,
          'W05',
          'ring',
          at,
          { x: at.x + dirX * TOROID_WAVE_RADIUS, z: at.z + dirZ * TOROID_WAVE_RADIUS },
          TOROID_WAVE_RADIUS,
          1,
          undefined,
          {
            toroid: true,
            waves: TOROID_WAVES,
            wave: i % TOROID_WAVES,
            segment: i,
            segments: TOROID_SEGMENTS,
            ring: TOROID_RADIUS,
            angle,
            phase: leg,
            spin: cast.spin,
            speed: Math.abs(v),
            u: cast.u,
            centerX: newCenter.x,
            centerZ: newCenter.z,
            returning: leg === 'back',
          },
        );
      }
      if (blocked) {
        ctx.signal('splash', newCenter);
        continue;
      }
      if (done) {
        mark(ctx, ++serial, 'W05', 'disk', cast.origin, cast.origin, rules.width * 0.6, 1, undefined, {
          toroid: true,
          arrival: true,
          waves: TOROID_WAVES,
        });
        continue;
      }
      casts[live++] = cast;
    }
    casts.length = live;
  }

  return {
    fire(ctx, frame) {
      const rules = ctx.rules.mechanic.W05;
      const glaves = ctx.player.mutator === 'M28';
      if (glaves) {
        if (frame.selected && frame.held && ctx.tick >= ready) {
          if (spawnKnife(ctx, rules)) {
            frame.paid = true;
            const tune = modTuning(ctx, 'M28', GLAVES_DEFAULTS);
            ready = ctx.tick + Math.max(1, Math.round(tune.interval));
          }
        }
      } else if (frame.selected && frame.held && ctx.tick >= ready) {
        if (spawnCast(ctx, frame, rules)) {
          frame.paid = true;
          ready = ctx.tick + rules.interval;
        }
      }
      if (glaves || knives.length) updateKnives(ctx, rules);
      updateCasts(ctx, rules);
    },
    endWave() {
      casts.length = 0;
      knives.length = 0;
      knifeSerial = 0;
      knifeId = 0;
      ready = 0;
    },
  };
}

interface Bubble extends Point {
  id: number;
  born: number;
  dx: number;
  dz: number;
  angle: number;
  fan: number;
  speed: number;
  total: number;
  left: number;
  life: number;
  age: number;
  seen: Set<Victim>;
  oxygenic: boolean;
}

interface Stuck {
  target: Victim;
  expiries: number[];
  nextCorrode: number;
  oxygenic: boolean;
}

export class Hydrogenic implements Mechanic {
  private ready = 0;
  private serial = 0;
  private bubbleSerial = 0;
  private fanSerial = 0;
  private bubbles: Bubble[] = [];
  private stuck = new Map<Victim, Stuck>();
  private readonly roll = random(0x48594452);

  fire(ctx: CombatContext, frame: Frame) {
    const rules = ctx.rules.mechanic.W06;
    if (frame.selected && frame.held && ctx.tick >= this.ready) {
      const count = Math.max(1, Math.round(rules.bubbles));
      if (ctx.spend(price(ctx, rules) * count, 'W06')) {
        frame.paid = true;
        this.ready = ctx.tick + rules.interval;
        const d = Math.hypot(frame.aim.x, frame.aim.z) || 1;
        const baseX = frame.aim.x / d;
        const baseZ = frame.aim.z / d;
        const oxygenic = this.isOxygenic(ctx);
        for (let i = 0; i < count; i++) {
          // Independent uniform sample over the full cone arc for every bubble.
          const angle = (ctx.game.random() * 2 - 1) * BUBBLE_SPREAD;
          const cos = Math.cos(angle);
          const sin = Math.sin(angle);
          this.bubbles.push({
            id: ++this.bubbleSerial,
            born: ctx.tick,
            x: ctx.player.x,
            z: ctx.player.z,
            dx: baseX * cos - baseZ * sin,
            dz: baseX * sin + baseZ * cos,
            angle,
            fan: this.fanSerial++,
            speed: rules.speed,
            total: rules.range,
            left: rules.range,
            life: rules.expiry,
            age: 0,
            seen: new Set(),
            oxygenic,
          });
        }
        ctx.signal('spray', ctx.player);
      }
    }
    this.expire(ctx);
    let live = 0;
    for (const bubble of this.bubbles)
      if (this.advance(ctx, bubble, rules)) this.bubbles[live++] = bubble;
    this.bubbles.length = live;
    this.attachMarkers(ctx);
    if (this.isOxygenic(ctx) || [...this.stuck.values()].some((stuck) => stuck.oxygenic))
      this.corrode(ctx, rules);
  }

  private isOxygenic(ctx: CombatContext) {
    return ctx.player.mutator === 'M29';
  }

  settle(ctx: CombatContext) {
    this.expire(ctx);
  }

  wreck(_ctx: CombatContext, unit: Enemy) {
    this.stuck.delete(unit);
  }

  impact(ctx: CombatContext, event: ContactEvent) {
    if (event.source !== 'pulse' && event.source !== 'counterjet') return;
    if (this.isOxygenic(ctx)) return;
    const target: Target = event.target;
    if (!isVictim(target) || target.hp <= 0) return;
    if (this.stuck.get(target)?.oxygenic) return;
    this.chain(ctx, target);
  }

  ability(ctx: CombatContext, source: 'pulse' | 'counterjet') {
    if (this.isOxygenic(ctx)) return;
    const active = new Set<Victim>(victims(ctx));
    for (const stuck of [...this.stuck.values()]) {
      if (stuck.oxygenic) continue;
      if (!this.stuck.has(stuck.target) || stuck.target.hp <= 0) continue;
      if (!active.has(stuck.target) || !this.inReach(ctx, stuck.target, source)) continue;
      this.chain(ctx, stuck.target);
    }
  }

  endWave() {
    this.bubbles.length = 0;
    this.stuck.clear();
    this.ready = 0;
    this.fanSerial = 0;
  }

  private expire(ctx: CombatContext) {
    for (const [target, stuck] of this.stuck) {
      if (target.hp <= 0 || (!('kind' in target) && !ctx.bossTargets.includes(target))) {
        this.stuck.delete(target);
        continue;
      }
      let keep = 0;
      for (const expiry of stuck.expiries) if (expiry > ctx.tick) stuck.expiries[keep++] = expiry;
      stuck.expiries.length = keep;
      if (!keep) this.stuck.delete(target);
    }
  }

  private advance(ctx: CombatContext, bubble: Bubble, rules: Settings['W06']) {
    const dt = 1 / 60;
    bubble.age++;
    bubble.life--;
    if (bubble.life <= 0) return false;
    const decel = (rules.speed * rules.speed) / (2 * Math.max(0.1, rules.range));
    bubble.speed = Math.max(0, bubble.speed - decel * dt);
    const step = Math.min(bubble.speed * dt, bubble.left);
    if (step <= 1e-8 || bubble.speed <= 1e-8) return false;
    const from = { x: bubble.x, z: bubble.z };
    const encounters: { target: Victim; entry: number; radius: number }[] = [];
    const consider = (target: Victim, radius: number) => {
      if (target.hp <= 0 || bubble.seen.has(target)) return;
      const entry = hullEntry(
        target.x - from.x,
        target.z - from.z,
        bubble.dx,
        bubble.dz,
        radius + rules.width,
        step,
      );
      if (entry <= step + 1e-8) encounters.push({ target, entry, radius });
    };
    for (const unit of ctx.units) consider(unit, ctx.rules.enemy[unit.kind]?.radius ?? 0.4);
    for (const boss of ctx.bossTargets) consider(boss, boss.radius);
    encounters.sort((a, b) => {
      if (a.entry !== b.entry) return a.entry - b.entry;
      return typeof a.target.id === 'number' && typeof b.target.id === 'number'
        ? a.target.id - b.target.id
        : String(a.target.id).localeCompare(String(b.target.id));
    });
    for (const { target } of encounters) {
      bubble.seen.add(target);
      if (this.attach(ctx, bubble, target, rules)) return false;
    }
    bubble.x = from.x + bubble.dx * step;
    bubble.z = from.z + bubble.dz * step;
    bubble.left -= step;
    this.mark(ctx, 'disk', bubble, bubble, BUBBLE_RADIUS, 1, undefined, {
      bubble: true,
      bubbleId: bubble.id,
      born: bubble.born,
      fan: bubble.fan,
      angle: bubble.angle,
      speed: bubble.speed,
      traveled: bubble.total - bubble.left,
      oxygenic: bubble.oxygenic,
    });
    return bubble.left > 1e-8 && bubble.speed > 1e-6;
  }

  private attach(ctx: CombatContext, bubble: Bubble, target: Victim, rules: Settings['W06']) {
    const stuck = this.stuck.get(target);
    const expiries = stuck?.expiries ?? [];
    const capacity = this.capacity(ctx, target, rules);
    const miss = Math.max(0, Math.min(1, rules.missChance / 100));
    if (this.roll() < miss) return false;
    if (expiries.length >= capacity) return false;
    expiries.push(ctx.tick + rules.expiry);
    if (!stuck)
      this.stuck.set(target, { target, expiries, nextCorrode: ctx.tick, oxygenic: bubble.oxygenic });
    else if (bubble.oxygenic) stuck.oxygenic = true;
    const boost = force(ctx);
    // Bubble contact deals chip damage only. Shock bursts are the only soak source,
    // so preserve the hull's soak state around the shared hit pipeline.
    const soaked =
      'kind' in target ? { wet: target.wet, soak: target.soak, soakTick: target.soakTick } : undefined;
    ctx.hit(target, rules.damage * boost, 'W06', 0, bubble, true, false);
    if (soaked && 'kind' in target && target.hp > 0) {
      target.wet = soaked.wet;
      target.soak = soaked.soak;
      target.soakTick = soaked.soakTick;
    }
    ctx.signal('latch', target);
    this.mark(ctx, 'ring', target, { x: target.x + 0.1, z: target.z }, 0.45, 4, target.id, {
      bubble: true,
      latch: true,
      bubbleId: bubble.id,
    });
    if (target.hp <= 0) this.stuck.delete(target);
    return true;
  }

  private liveCount(stuck: Stuck, tick: number) {
    let live = 0;
    for (const expiry of stuck.expiries) if (expiry > tick) live++;
    return live;
  }

  private attachMarkers(ctx: CombatContext) {
    for (const [target, stuck] of this.stuck) {
      if (target.hp <= 0) continue;
      const count = this.liveCount(stuck, ctx.tick);
      if (!count) continue;
      const id = typeof target.id === 'number' ? target.id : 0;
      ctx.effect({
        id,
        source: 'W06',
        shape: 'disk',
        x: target.x,
        z: target.z,
        end: { x: target.x, z: target.z },
        radius: BUBBLE_ATTACH_RADIUS,
        duration: 1,
        remaining: 1,
        target: id,
        bubbles: count,
        attached: count,
        oxygenic: stuck.oxygenic,
      } as Footprint);
    }
  }

  private capacity(ctx: CombatContext, target: Victim, rules: Settings['W06']) {
    let radius = 0.4;
    let mass = 1;
    if ('kind' in target) {
      const hull = ctx.rules.enemy[target.kind];
      radius = hull?.radius ?? 0.4;
      mass = hull?.mass ?? 1;
    } else {
      radius = target.radius;
    }
    const span = Math.max(0, Math.min(1, Math.max((mass - 1) / 9, (radius - 0.4) / 0.65)));
    const floor = Math.min(MAX_BOT_BUBBLES, rules.capacity);
    const ceiling = Math.min(MAX_BOT_BUBBLES, Math.max(floor, rules.capacityMax));
    return Math.round(floor + (ceiling - floor) * span);
  }

  private corrode(ctx: CombatContext, rules: Settings['W06']) {
    const tune = modTuning(ctx, 'M29', OXYGENIC_DEFAULTS);
    const interval = Math.max(1, Math.round(tune.interval));
    const gear = ctx.game.survivors;
    const gearRank = Math.max(0, Math.floor(gear.rank.rust));
    const fallback = Math.max(1, Math.floor(tune.corrosion));
    const rank = gearRank > 0 ? gearRank : fallback;
    const rate = gatedCorrosionRate('W06', rules.width, 1, rank);
    const exposure = interval / 60;
    const active = this.isOxygenic(ctx);
    for (const [target, stuck] of this.stuck) {
      if (target.hp <= 0) continue;
      if (!active && !stuck.oxygenic) continue;
      if (!('kind' in target) && !ctx.bossTargets.includes(target)) continue;
      if (ctx.tick < stuck.nextCorrode) continue;
      let live = 0;
      for (const expiry of stuck.expiries) if (expiry > ctx.tick) live++;
      if (!live) continue;
      stuck.nextCorrode = ctx.tick + interval;
      if (active) stuck.oxygenic = true;
      const part = target as Victim & {
        corrosion?: number;
        rustHold?: number;
        rustStunned?: boolean;
        rustRank?: number;
        stun?: number;
      };
      const mass = 'kind' in target ? (ctx.rules.enemy[target.kind]?.mass ?? 1) : 10;
      const grinding = gear.grinding && mass >= 3;
      const before = isFullyRusted(part.corrosion);
      part.corrosion = Math.min(
        FULL_RUST,
        (part.corrosion ?? 0) + exposure * (grinding ? GRIND_RATE : 1) * rate,
      );
      part.rustHold = (grinding && isFullyRusted(part.corrosion) ? GRIND_WINDOW : RUST_HOLD) + exposure;
      if (!('kind' in target)) part.rustRank = rank;
      if (grinding && !before && isFullyRusted(part.corrosion)) ctx.signal('splash', target, 1.35);
      if (rank === RUST_GATES.length && isFullyRusted(part.corrosion) && !part.rustStunned) {
        part.rustStunned = true;
        if (part.hp > 0 && !part.stun) part.stun = RUST_STUN;
        ctx.signal('splash', target, 1.2);
      }
      if (!gearRank && 'kind' in target) {
        const status = ctx.status(target);
        status.slow = Math.max(0, Math.min(1, tune.slow / 100)) * rustStrength(part.corrosion);
        status.slowUntil = ctx.tick + interval + 1;
      }
    }
  }

  /** Electric-discharge hook: burst every bubble-covered victim within `radius` of `at`. */
  discharge(ctx: CombatContext, at: Point, radius = 0) {
    if (this.isOxygenic(ctx)) return 0;
    const targets: Victim[] = [];
    for (const [target, stuck] of this.stuck) {
      if (target.hp <= 0 || stuck.oxygenic || !this.liveCount(stuck, ctx.tick)) continue;
      if (Math.hypot(target.x - at.x, target.z - at.z) > radius + 1e-9) continue;
      targets.push(target);
    }
    let blasts = 0;
    for (const target of targets) {
      if (!this.stuck.has(target)) continue;
      blasts += this.chain(ctx, target);
    }
    return blasts;
  }

  private chain(ctx: CombatContext, first: Victim) {
    const rules = ctx.rules.mechanic.W06;
    const boost = force(ctx);
    const queue: { target: Victim; bubbles: number }[] = [];
    const claimed = new Set<Victim>();
    const claim = (target: Victim) => {
      if (claimed.has(target)) return;
      const stuck = this.stuck.get(target);
      if (!stuck || stuck.oxygenic) return;
      const live = this.liveCount(stuck, ctx.tick);
      this.stuck.delete(target);
      if (!live) return;
      claimed.add(target);
      queue.push({ target, bubbles: live });
    };
    claim(first);
    let blasts = 0;
    while (queue.length) {
      const { target, bubbles } = queue.shift()!;
      const center = { x: target.x, z: target.z };
      for (const other of victims(ctx)) {
        if (other === target || other.hp <= 0) continue;
        if (Math.hypot(other.x - center.x, other.z - center.z) > rules.radius + 1e-9) continue;
        claim(other);
      }
      this.mark(ctx, 'disk', center, center, rules.radius, 10);
      ctx.signal('burst', center);
      const damage = hydrogenicBurstDamage(bubbles, rules.burst) * boost;
      for (const other of victims(ctx)) {
        if (other.hp <= 0) continue;
        if (other !== target && Math.hypot(other.x - center.x, other.z - center.z) > rules.radius + 1e-9)
          continue;
        const push = impulse(MASS.W06, rules.speed, 1) * boost;
        if ('kind' in other && other.hp > 0) {
          const mass = ctx.rules.enemy[other.kind]?.mass ?? 1;
          ctx.wet(other, soakSeconds(mass));
        }
        ctx.hit(other, damage, 'W06', push, center, false, false);
      }
      blasts++;
    }
    return blasts;
  }

  private inReach(ctx: CombatContext, target: Victim, source: 'pulse' | 'counterjet') {
    const p = ctx.player;
    const dx = target.x - p.x;
    const dz = target.z - p.z;
    if (source === 'pulse') {
      if (Math.hypot(dx, dz) >= ctx.rules.ability.pulse.radius) return false;
    } else {
      const ax = p.aim.x - p.x;
      const az = p.aim.z - p.z;
      const norm = Math.hypot(ax, az);
      const ux = norm < 0.03 ? 0 : ax / norm;
      const uz = norm < 0.03 ? -1 : az / norm;
      const forward = dx * ux + dz * uz;
      const lateral = dz * ux - dx * uz;
      if (Math.hypot(dx, dz) >= JET_CORE || !inCounterjet(forward, lateral)) return false;
    }
    return !ctx.covers.length || ctx.visible(p, target);
  }

  private mark(
    ctx: CombatContext,
    shape: Footprint['shape'],
    at: Point,
    end: Point,
    radius: number,
    duration: number,
    target?: number,
    extra?: Extra,
  ) {
    mark(ctx, ++this.serial, 'W06', shape, at, end, radius, duration, target, extra);
  }
}

export const entries = {
  W04: {
    label: t('Crosscut', 'Поперечный рез'),
    description: t(
      'Launch a spiky ball of water that fires travelling spikes to the left and right every few ticks. Each spike deals light damage.',
      'Запуск колючего шара воды, который каждые несколько тиков выпускает летящие шипы влево и вправо. Каждый шип наносит небольшой урон.',
    ),
    tuning: {
      ...launch(6.7, 48, REACH, 15, 7.3),
      spikeReach: knob(t('Spike reach', 'Длина шипов'), 'tiles', 2.1, 0.1, 6, 0.1),
      spikeSpeed: knob(t('Spike speed', 'Скорость шипов'), 'tiles/s', 22, 1, 120),
      spikeInterval: knob(t('Side spike interval', 'Интервал боковых шипов'), 'ticks', 7, 1, 60, 1),
    },
    behavior: { create: crosscut },
  },
  W05: {
    label: t('Return Main', 'Обратная магистраль'),
    description: t(
      'Fire a toroidal formation of water waves that damages up to five enemies. At maximum range it slows, then accelerates back to where it was launched.',
      'Запустите тороидальный строй водяных волн, который задевает до пяти врагов. На пределе дальности он замедляется и разгоняется обратно к точке пуска.',
    ),
    tuning: {
      ...launch(8.5, 60, REACH, 36, 14, 0.45),
      limit: knob(t('Enemy limit', 'Число целей'), 'enemies', 5, 1, 12),
      returnSpeed: knob(t('Return speed', 'Скорость возврата'), 'tiles/s', 20, 1, 120),
    },
    behavior: { create: returnMain },
  },
  W06: {
    label: t('Hydrogenic', 'Гидрогеник'),
    description: t(
      'While the trigger is held, continuously blow a dense cone of soap bubbles in uniformly random directions. Bubbles barely scratch on contact, float over obstacles, slow with distance and cling to bots. A quarter of bubbles pass through a bot; every hull holds up to 15 bubbles, and bubbles last 10 seconds. Bubbles do not soak on contact. Pulse or Counterjet detonates bubbled bots in a heavy chain explosion: up to 10 bubbles stay under light-bot health (1 bubble 1 HP, 5 bubbles 4 HP, 10 bubbles 10 HP), then 11–15 bubbles ramp steeply to a 240 HP maximum, and the blast soaks.',
      'Пока спусковой крючок зажат, непрерывно выпускайте плотный конус мыльных пузырей в равномерно случайных направлениях. Пузыри почти не наносят урона при контакте, перелетают препятствия, замедляются с расстоянием и прилипают к ботам. Четверть пузырей пролетает сквозь бота; каждый корпус вмещает до 15 пузырей, пузыри живут 10 секунд. Прилипание не пропитывает корпус. Импульс или Противоток подрывает покрытых ботов мощной цепной реакцией: до 10 пузырей урон не убивает лёгкого бота (1 пузырь — 1 ОЗ, 5 — 4 ОЗ, 10 — 10 ОЗ), затем 11–15 пузырей резко растут до потолка 240 ОЗ, а взрыв пропитывает попавших под него.',
    ),
    tuning: {
      // Dense continuous stream: 10 bubbles every 6 ticks (100/s). Each bubble
      // costs 0.085 L, so an emission costs 0.85 L (8.5 L/s, 170 L over 20 s).
      ...launch(0.085, 6, REACH, 26, 0.1, 0.6),
      cost: knob(t('Cost per bubble', 'Расход на пузырь'), 'L', 0.085, 0, 10, 0.005),
      damage: knob(t('Bubble contact damage', 'Урон пузыря при контакте'), 'HP', 0.1, 0, 120, 0.01),
      bubbles: knob(t('Bubbles per emission', 'Пузырей за выпуск'), 'bubbles', 10, 1, 30, 1),
      capacity: knob(t('Hull bubble capacity', 'Ёмкость корпуса по пузырям'), 'bubbles', 15, 1, 15),
      capacityMax: knob(
        t('Maximum hull bubble capacity', 'Предельная ёмкость корпуса'),
        'bubbles',
        15,
        1,
        15,
      ),
      expiry: knob(t('Bubble lifetime', 'Срок жизни пузырей'), 'ticks', 600, 1, 600),
      missChance: knob(t('Pass-through chance', 'Шанс пролёта'), '%', 25, 0, 100),
      burst: knob(
        t('Burst damage scale (8 → 240 cap)', 'Масштаб урона взрыва (8 → потолок 240)'),
        'HP',
        8,
        0,
        120,
        0.1,
      ),
      radius: knob(t('Explosion radius', 'Радиус взрыва'), 'tiles', 2.4, 0.1, 10, 0.1),
    },
    behavior: { create: () => new Hydrogenic() },
  },
} satisfies Family<Source>;
