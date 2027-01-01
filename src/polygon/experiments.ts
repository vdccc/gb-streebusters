import { STEP } from '../game';
import type { Input, Tile } from '../model';
import type { NozzlePair } from '../nozzle-pair';
import { scriptedInput } from './controllers';
import type { TrialEvent } from './events';
import { Metrics } from './metrics';
import { ReactivePolicy, idle } from './policies';
import { replayB, type Recording } from './replay';
import type { TrialSpec } from './scenario';
import { TrialSession } from './session';

// t = sqrt(df) tan(theta). The central probability is the integral of cos^(df-1)
// from 0 to theta divided by the same integral to pi/2. Reduce powers two at a time.
function central(t: number, df: number) {
  const theta = Math.atan(t / Math.sqrt(df));
  const sin = Math.sin(theta),
    cos = Math.cos(theta);
  const odd = df % 2 === 1;
  let area = odd ? theta : sin,
    norm = odd ? Math.PI / 2 : 1;
  let term = sin * cos * (odd ? 1 : cos);
  for (let n = odd ? 2 : 3; n < df; n += 2) {
    area = (term + (n - 1) * area) / n;
    norm *= (n - 1) / n;
    term *= cos * cos;
  }
  return area / norm;
}
export function critical95(df: number) {
  if (!Number.isSafeInteger(df) || df < 1) throw new RangeError('degrees of freedom');
  let low = 0,
    high = 13;
  for (let i = 0; i < 46; i++) {
    const mid = (low + high) / 2;
    if (central(mid, df) < 0.95) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

export function paired(deltas: readonly number[], margin: number) {
  let n = 0,
    mean = 0,
    m2 = 0;
  for (const d of deltas) {
    if (!Number.isFinite(d)) throw new RangeError('Non-finite difference');
    const error = d - mean;
    mean += error / ++n;
    m2 += error * (d - mean);
  }
  const sd = n > 1 ? Math.sqrt(m2 / (n - 1)) : null;
  const radius = sd === null ? null : (critical95(n - 1) * sd) / Math.sqrt(n);
  const interval = radius === null ? null : ([mean - radius, mean + radius] as const);
  let verdict = 'inconclusive';
  if (interval && sd) {
    if (interval[0] > margin) verdict = 'above';
    if (interval[1] < margin) verdict = 'below';
  }
  return { n, mean: n ? mean : null, sd, interval, margin, verdict };
}

export function byParticipant(rows: readonly { label: string; a: number; b: number }[], margin: number) {
  const people = new Map<string, { sum: number; n: number }>();
  for (const { label, a, b } of rows) {
    const item = people.get(label) ?? { sum: 0, n: 0 };
    item.sum += b - a;
    item.n++;
    people.set(label, item);
  }
  return paired(
    Array.from(people.values(), (v) => v.sum / v.n),
    margin,
  );
}

export function confirmationSize(sd: number, gap = 5) {
  if (!Number.isFinite(sd) || sd <= 0 || !Number.isFinite(gap) || gap <= 0)
    throw new RangeError('Uninformative pilot');
  const approximate = Math.ceil(((2.8 * sd) / gap) ** 2);
  let refined = Math.max(2, approximate);
  while (refined < (((critical95(refined - 1) + 0.841621) * sd) / gap) ** 2) refined++;
  return { approximate, refined };
}

// Conditional exact two-sided McNemar: scale binomial masses by the mode to avoid 2^-n underflow.
function discordanceP(up: number, down: number) {
  const n = up + down,
    mid = Math.floor(n / 2),
    tail = Math.min(up, down);
  if (mid === tail) return 1;
  let sum = n % 2 ? 2 : 1,
    mass = 1,
    extreme = 0;
  for (let k = mid; k > 0; k--) {
    mass *= k / (n - k + 1);
    sum += 2 * mass;
    if (k - 1 <= tail) extreme += 2 * mass;
  }
  return extreme / sum;
}

export function binary(pairs: readonly (readonly [boolean, boolean])[], reportSeed = 20261230) {
  let up = 0,
    down = 0,
    both = 0;
  for (const [a, b] of pairs) {
    if (a && b) both++;
    else if (b) up++;
    else if (a) down++;
  }
  const n = pairs.length;
  let state = reportSeed >>> 0;
  const draws: number[] = [];
  // Percentile bootstrap, sampling whole pairs; the signed difference has three possible values.
  for (let i = 0; n >= 2 && i < 4096; i++) {
    let total = 0;
    for (let j = 0; j < n; j++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const slot = (state / 4294967296) * n;
      if (slot < up) total++;
      else if (slot < up + down) total--;
    }
    draws.push(total / n);
  }
  draws.sort((a, b) => a - b);
  return {
    n,
    both,
    neither: n - up - down - both,
    up,
    down,
    p: n ? discordanceP(up, down) : null,
    difference: n ? (up - down) / n : null,
    interval: draws.length ? [draws[102], draws[3993]] : null,
    reportSeed,
  };
}

export function binarySize(discordance: number, effect: number) {
  if (!(effect > 0 && effect <= discordance && discordance <= 1))
    throw new RangeError('Invalid pilot discordance or effect');
  return Math.ceil(
    ((1.96 * Math.sqrt(discordance) + 0.841621 * Math.sqrt(discordance - effect ** 2)) / effect) ** 2,
  );
}

export type Endpoint = 'clear' | 'defeat' | 'censored' | 'disconnect';
export function clearance(rows: readonly { tick: number; outcome: Endpoint }[]) {
  const n = rows.length;
  const times = new Map<number, Record<Endpoint, number>>();
  for (const { tick, outcome } of rows) {
    const at = times.get(tick) ?? { clear: 0, defeat: 0, censored: 0, disconnect: 0 };
    at[outcome]++;
    times.set(tick, at);
  }
  let clear = 0,
    defeat = 0,
    disconnect = 0,
    censored = 0;
  const curve = Array.from(times.keys())
    .sort((a, b) => a - b)
    .map((tick) => {
      const at = times.get(tick)!;
      clear += at.clear;
      defeat += at.defeat;
      disconnect += at.disconnect;
      censored += at.censored;
      return { tick, clear, defeat, disconnect, censored, fraction: clear / n };
    });
  return {
    n,
    curve,
    clear,
    defeat,
    disconnect,
    censored,
    bounds: n ? [clear / n, (clear + disconnect) / n] : null,
  };
}

export function factorial(neither: number, a: number, b: number, both: number) {
  return {
    interaction: both - a - b + neither,
    addAToB: both - b,
    addBToA: both - a,
    aloneA: a - neither,
    aloneB: b - neither,
  };
}

// A/A compares two live graphs rather than serializing snapshots. Preserve insertion order,
// object sharing and typed array contents, even where JSON would erase Infinity or a Map.
function tileMismatch(a: Tile[], b: Tile[]) {
  for (let i = 0; i < a.length; i++) {
    const l = a[i],
      r = b[i];
    if (
      l.wet !== r.wet ||
      l.dirt !== r.dirt ||
      l.claimed !== r.claimed ||
      l.solid !== r.solid ||
      l.ground !== r.ground ||
      l.x !== r.x ||
      l.z !== r.z ||
      l.landingFile !== r.landingFile ||
      l.reserved !== r.reserved ||
      l.shotTransparent !== r.shotTransparent
    )
      return i;
  }
  return -1;
}

function different(
  a: unknown,
  b: unknown,
  path: string,
  seen = new Map<object, object>(),
): string | undefined {
  if (Object.is(a, b) || (typeof a === 'function' && typeof b === 'function')) return;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || a.constructor !== b.constructor)
    return path;
  if (seen.has(a)) return seen.get(a) === b ? undefined : path;
  seen.set(a, b);
  if ((a instanceof Set && b instanceof Set) || (a instanceof Map && b instanceof Map)) {
    if (a.size !== b.size) return `${path}.size`;
    const other = b.values();
    if (a instanceof Map && b instanceof Map) {
      const key = different(Array.from(a.keys()), Array.from(b.keys()), `${path}.keys`, seen);
      if (key) return key;
    }
    let index = 0;
    for (const v of a.values()) {
      const diff = different(v, other.next().value, `${path}[${index++}]`, seen);
      if (diff) return diff;
    }
    return;
  }
  if (ArrayBuffer.isView(a) && ArrayBuffer.isView(b)) {
    const left = new Uint8Array(a.buffer, a.byteOffset, a.byteLength),
      right = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
    if (left.length !== right.length) return `${path}.length`;
    for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return `${path}.byte[${i}]`;
    return;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return `${path}.length`;
    if (path.endsWith('.tiles')) {
      const i = tileMismatch(a, b);
      if (i < 0) return;
      return different(a[i], b[i], `${path}[${i}]`, seen);
    }
  }
  for (const key of Object.keys(a)) {
    if (path === 'game' && ['events', 'notice', 'scoring', 'observer'].includes(key)) continue;
    // Historic casts and root totals grow throughout a trial. Check their ordered mutations
    // via events at each tick, then compare their complete values at the report boundary.
    if (path === 'metrics.activity' && (key === 'casts' || key === 'roots')) continue;
    const left = Reflect.get(a, key),
      right = Reflect.get(b, key);
    if (Object.is(left, right)) continue;
    const diff = different(left, right, `${path}.${key}`, seen);
    if (diff) return diff;
  }
  if (Object.keys(a).length !== Object.keys(b).length) return `${path}.keys`;
}

export interface Arm {
  spec: TrialSpec;
  latePair?: NozzlePair;
}
export interface Experiment {
  name: string;
  arms: readonly Arm[];
  script?: string;
  recording?: Recording;
  metric: 'retained' | 'effective' | 'mechHp' | 'waterSpent' | 'rear' | 'exposure';
  margin: number;
  guardrails: readonly string[];
}

class Sample {
  readonly session: TrialSession;
  meter?: Metrics;
  readonly policy?: ReactivePolicy;
  readonly recent: TrialEvent[] = [];
  readonly waves: {
    tick: number;
    wave: number;
    points: number;
    reserves: number;
    water: number;
    hp: number;
    level: number;
  }[] = [];
  lastEvent?: TrialEvent;
  dry = 0;
  exposure = 0;
  firstDraw: number | null = null;
  firstStrike: number | null = null;
  hits = 0;
  firstMechHit: number | null = null;
  firstRearHit: number | null = null;
  third = 0;
  thirdId?: number;
  rear = 0;
  rearId?: number;
  distance = 0;
  constructor(arm: Arm, recording?: Recording) {
    const { spec } = arm;
    // replayB constructs and resets a session. Never carry spawn/setup events across that reset.
    const options = {
      record: false,
      observer: () => {
        this.meter = new Metrics();
        this.lastEvent = undefined;
        this.recent.length = 0;
        return this;
      },
    };
    this.session = recording ? replayB(recording, spec, options) : new TrialSession(spec, options);
    const { game } = this.session;
    this.rearId = game.enemies[1]?.id;
    this.thirdId = game.enemies[2]?.id;
    if (!recording && (spec.control === 'reactive' || spec.control === 'optimized'))
      this.policy = new ReactivePolicy(spec.control === 'optimized', arm.latePair);
  }
  record(event: TrialEvent) {
    this.meter!.record(event);
    this.recent.push(event);
    this.lastEvent = event;
    if (event.kind !== 'impact' || !event.effective) return;
    if (event.pool === 'property') this.firstStrike ??= event.tick;
    if (event.pool === 'mech') {
      this.hits++;
      this.firstMechHit ??= event.tick;
    }
    if (event.pool === 'unit' && event.targetId === this.rearId) {
      this.rear += event.effective;
      this.firstRearHit ??= event.tick;
    }
    if (event.pool === 'unit' && event.targetId === this.thirdId) this.third += event.effective;
  }
  get finished() {
    const { session: s } = this;
    return !!s.reason || (s.cursor !== undefined && s.cursor >= this.tapeLength);
  }
  tapeLength = 0;
  input(script?: string) {
    const s = this.session;
    if (s.cursor !== undefined) return idle(s.spec.player.aim);
    if (this.policy) return this.policy.frame(s);
    if (script === 'G02' && s.combatTick === 30 && !s.action({ kind: 'swap', slot: 1 }))
      throw new Error('Blocked G02 swap');
    return probeInput(s, script);
  }
  step(input: Input, quarter = false) {
    const s = this.session,
      g = s.game;
    const { x, z } = g.player;
    if (g.receiver?.active) this.exposure++;
    if (g.phase === 'combat' && g.player.water <= 0) this.dry++;
    if (quarter) {
      for (let i = 0; i < 3; i++)
        if (s.play(STEP, () => input) !== 0) throw new Error(`Quarter-speed drift at ${s.combatTick}`);
    }
    const ok = quarter ? s.play(STEP, () => input) > 0 : s.advance(input);
    if (!ok && !this.finished)
      throw new Error(`Tick ${s.combatTick}: ${s.conflict?.reason ?? g.phase + ' blocked'}`);
    this.distance += Math.hypot(g.player.x - x, g.player.z - z);
    if (g.player.refilling) this.firstDraw ??= s.combatTick - 1;
    if (this.waves.at(-1)?.wave !== g.wave)
      this.waves.push({
        tick: s.combatTick,
        wave: g.wave,
        points: g.points,
        reserves: g.emergencyTanks,
        water: g.player.water,
        hp: g.player.hp,
        level: g.survivors.level,
      });
  }
  summary() {
    const s = this.session,
      g = s.game;
    const report = this.meter!.summary(s);
    const outcome: Endpoint =
      s.reason === 'defeat' ? 'defeat' : !s.reason || s.reason === 'horizon' ? 'censored' : 'clear';
    return {
      ...report,
      retained: s.reason === 'defeat' ? 0 : report.propertyHp,
      outcome,
      tick: s.combatTick,
      slots: s.spec.kit.length,
      dry: this.dry,
      firstDraw: this.firstDraw,
      firstStrike: this.firstStrike,
      hits: this.hits,
      firstMechHit: this.firstMechHit,
      firstRearHit: this.firstRearHit,
      third: this.third,
      exposure: this.exposure,
      rear: this.rear,
      distance: this.distance,
      wave: g.wave,
      waves: this.waves,
      points: g.points,
      reserves: g.emergencyTanks,
      streams: g.trialRandom?.snapshot(),
    };
  }
}

function probeInput(s: TrialSession, script?: string) {
  const t = s.combatTick;
  const frame = scriptedInput(s);
  const p = s.spec.player.position;
  switch (script) {
    case 'across':
    case 'beside':
      frame.x = 0;
      frame.z = 0;
      frame.spray = t === s.spec.spawns[0].tick;
      frame.aim = { x: p.x + (script === 'beside' ? 8 : 0), z: p.z - (script === 'across' ? 8 : 0) };
      break;
    case 'strafe':
      frame.x = t >= 258 && t < 277 ? 1 : 0;
      break;
    case 'still':
      frame.spray = false;
      break;
    case 'flutter':
      frame.spray = t < 180 && t % 18 !== 13;
      break;
    case 'W04':
      frame.spray = t < 25;
      frame.x = 0;
      break;
    case 'W06':
      frame.spray = t < 40;
      frame.x = 0;
      break;
    case 'W10':
      frame.spray = t === 0;
      frame.glide = t > 0 && t <= 32;
      frame.z = frame.glide ? -1 : 0;
      break;
    case 'W11':
      frame.spray = t === 0 || t === s.game.rules.mechanic.W11.interval;
      frame.aim = { x: p.x + (t === 0 ? -2 : 2), z: p.z - 6 };
      frame.x = 0;
      break;
    case 'G03':
      frame.spray = false;
      frame.pulse = t === 0 || t === 301;
      frame.burst = t === 1 || t === 302;
      break;
    case 'G04':
      frame.x = t < 75 ? 1 : 0;
      frame.pulse = false;
      frame.spray = false;
      break;
    case 'G06':
      frame.z = t < 45 ? -1 : 0;
      frame.spray = t >= 100 && t < 200;
      break;
    case 'G07':
      frame.glide = t < 48;
      frame.dash = t === 8;
      frame.x = t < 24 ? 1 : t < 48 ? -1 : 0;
      break;
    case 'G08':
    case 'G10':
      frame.glide = t < 120;
      frame.dash = t === 55;
      frame.x = 0;
      frame.z = t < 120 ? -1 : 0;
      break;
    case 'G12':
    case 'G14':
    case 'G15':
      frame.x = 0;
      frame.z = t < 41 ? 1 : 0;
      break;
    case 'W02':
      frame.x = t < 34 ? -1 : 0;
      break;
    case 'W03':
      frame.spray = t === 135;
      frame.aim = { x: p.x - 4, z: p.z - 6 };
      break;
    case 'W12':
      frame.spray = t === 0;
      frame.z = t >= 10 && t < 52 ? -1 : 0;
      break;
    case 'G05':
      frame.spray = false;
      frame.glide = t < 90;
      frame.x = t < 65 ? 1 : 0;
      frame.z = t >= 65 && t < 90 ? -1 : 0;
      break;
    case 'M09':
      frame.spray = t < 180;
      frame.x = t < 45 ? 1 : 0;
      break;
    case 'M14':
    case 'M15':
    case 'M16':
    case 'M17':
    case 'M21':
    case 'W09':
      frame.spray = t < 180;
      frame.x = 0;
      break;
    case 'M12':
      frame.glide = t < 60;
      frame.x = t < 30 ? 1 : t < 60 ? -1 : 0;
      break;
    case 'M18':
      frame.burst = t === 60;
      frame.spray = t > 60;
      break;
    case 'fire':
      frame.spray = t < 180;
      break;
  }
  return frame;
}

function state(s: Sample) {
  const g = s.session.game;
  const { x, z, hp, water, pulseCooldown, burstCooldown } = g.player;
  return {
    x,
    z,
    hp,
    water,
    pulseCooldown,
    burstCooldown,
    points: g.points,
    disabled: g.disabled,
    units: g.enemies.map((u) => [u.id, u.x, u.z, u.hp, u.wet, u.windup]),
    properties: g.map.objectives.map((o) => o.hp),
    effects: g.effects,
    intents: g.intents,
    threats: g.threats,
    phase: g.phase,
    receiver: g.receiver?.phase,
  };
}

interface Difference {
  tick: number;
  field: string;
  left?: TrialEvent;
  right?: TrialEvent;
}
function divergence(
  a: Sample,
  b: Sample,
  first: Partial<Record<'action' | 'contact' | 'state', Difference>>,
  tick: number,
  left?: Input,
  right?: Input,
) {
  const diff = (field: string) => ({ tick, field, left: a.lastEvent, right: b.lastEvent });
  if (!first.action) {
    const action =
      different(left, right, 'input') ??
      different(
        a.recent.filter((e) => e.kind === 'action' || e.kind === 'decision'),
        b.recent.filter((e) => e.kind === 'action' || e.kind === 'decision'),
        'action',
      );
    if (action) first.action = diff(action);
  }
  if (!first.contact) {
    const contact = different(
      a.recent.filter((e) => e.kind === 'impact'),
      b.recent.filter((e) => e.kind === 'impact'),
      'impact',
    );
    if (contact) first.contact = diff(contact);
  }
  if (!first.state) {
    const field = different(state(a), state(b), 'state');
    if (field) first.state = diff(field);
  }
}

function check(a: Sample, b: Sample, tick: number) {
  const field =
    different(a.session.game, b.session.game, 'game') ??
    different(a.recent, b.recent, 'events') ??
    different(a.meter, b.meter, 'metrics') ??
    different(a.session.pair, b.session.pair, 'pair') ??
    different(a.session.cursor, b.session.cursor, 'cursor');
  if (field)
    throw new Error(
      `A/A mismatch ${JSON.stringify({ tick, field, event: [a.lastEvent, b.lastEvent], streams: [a.session.game.trialRandom?.snapshot(), b.session.game.trialRandom?.snapshot()] })}`,
    );
}

function samples(experiment: Experiment, aa: boolean) {
  const arms = aa ? [experiment.arms[0], experiment.arms[0]] : experiment.arms;
  return arms.map((arm) => {
    const sample = new Sample(arm, experiment.recording);
    sample.tapeLength = experiment.recording?.tape.length ?? 0;
    sample.recent.length = 0;
    return sample;
  });
}

function run(experiment: Experiment, aa: boolean, reverse = false) {
  const group = samples(experiment, aa);
  const [a, b] = group;
  const first: Partial<Record<'action' | 'contact' | 'state', Difference>> = {};
  const order = reverse ? group.slice().reverse() : group;
  const slow = aa ? b : undefined;
  if (slow) {
    slow.session.speed = 0.25;
    slow.session.action({ kind: 'resume' });
    check(a, b, -1);
  }
  const limit = Math.max(...group.map((s) => s.session.spec.horizon)) + 60000;
  for (let step = 0; group.some((s) => !s.finished); step++) {
    if (step > limit) throw new Error('No progress through preparation');
    const tick = Math.max(a.session.combatTick, b.session.combatTick);
    let left, right;
    for (const sample of order) {
      sample.recent.length = 0;
      if (sample.finished) continue;
      const input = sample.input(experiment.script);
      if (sample === a) left = input;
      if (!aa && left && sample !== a && !sample.policy && different(left, input, 'input'))
        throw new Error(`Unpaired scripted input at tick ${tick}`);
      if (sample === b) right = input;
      sample.step(input, sample === slow);
      if (sample !== slow || step % 4 === 3) sample.session.game.events.length = 0;
    }
    if (aa) check(a, b, tick);
    else divergence(a, b, first, tick, left, right);
  }
  const results = group.map((sample) => sample.summary());
  if (aa && different(results[0], results[1], 'report')) throw new Error('A/A report mismatch');
  return { results, first };
}

export function experiment(plan: Experiment, mode: 'aa' | 'paired' | 'factorial') {
  const count = mode === 'factorial' ? 4 : mode === 'paired' ? 2 : 1;
  if (plan.arms.length !== count) throw new Error(`${mode} needs ${count} arms`);
  const { spec } = plan.arms[0];
  for (const arm of plan.arms) {
    for (const key of [
      'build',
      'rulesFingerprint',
      'seed',
      'variationSeed',
      'control',
      'short',
      'route',
      'director',
      'horizon',
    ] as const) {
      if (arm.spec[key] !== spec[key]) throw new Error(`Unpaired ${key}`);
    }
    if (arm.spec.control === 'manual' && !plan.recording)
      throw new Error('Manual trial requires a recording');
  }
  if (mode === 'aa') {
    const forward = run(plan, true);
    const reversed = run(plan, true, true);
    if (different(forward.results, reversed.results, 'results')) throw new Error('A/A order effect');
    return { ...forward, delta: 0 };
  }
  const output = run(plan, false);
  const [a, b, c, d] = output.results;
  const delta = b[plan.metric] - a[plan.metric];
  const interaction = d
    ? Object.fromEntries(
        (['retained', 'waterSpent', 'cpSpent', 'slots'] as const).map((key) => [
          key,
          factorial(a[key], b[key], c[key], d[key]),
        ]),
      )
    : undefined;
  return { ...output, delta, interaction };
}
