import { mkdirSync, writeFileSync } from 'node:fs';
import { BUILD } from '../src/content';
import { scriptedInput } from '../src/polygon/controllers';
import type { TrialEvent } from '../src/polygon/events';
import { confirmationSize, experiment, paired } from '../src/polygon/experiments';
import { fixture } from '../src/polygon/fixtures';
import { streamSeed, TrialRandom } from '../src/polygon/random';
import { pin } from '../src/polygon/replay';
import type { TrialSpec } from '../src/polygon/scenario';
import { TrialSession } from '../src/polygon/session';

const output = process.argv[2] ?? '/tmp/sb-w01';
const design = {
  pilot: 20,
  pilotSeed: 74031,
  confirmationSeed: 280319,
  minimumFresh: 20,
  margin: 5,
  target: 10,
  horizon: 1800,
  distribution:
    'F5 pack; independent column offsets U[-.35,.35), extra approach depth U[0,.75) per Clerk',
  policy: 'Cast tick 0, left 1..45, swap 60, Needle sweep 120..599. Sprinklers at (+/-1,-4).',
  alternative: 'Street Fan: matched press and exploratory hold until Needle swap (60 ticks).',
  safety: ['6.5 L per cast', '1 HP on contact only', 'no side slow', 'finite slow', 'tap reachable'],
};

function save(name: string, value: unknown) {
  writeFileSync(`${output}/${name}.json`, JSON.stringify(value, null, 2));
}

type Arm = 'off' | 'on' | 'sideOff' | 'sideOn' | 'fan' | 'fanHold';
function recipe(base: TrialSpec, arm: Arm): TrialSpec {
  const side = arm === 'sideOff' || arm === 'sideOn';
  const off = arm === 'off' || arm === 'sideOff';
  const { position } = base.player;
  const aim = side ? { x: position.x + 8, z: position.z } : base.player.aim;
  return {
    ...base,
    player: { ...base.player, aim },
    pair: {
      slots: [arm.startsWith('fan') ? 'wide' : 'W01', 'narrow'],
      mutators: ['standard', 'standard'],
      active: 0,
    },
    edits: off ? [{ kind: 'number', key: 'mechanic.W01.slow', value: 0 }] : [],
  };
}

function contested(seed: number): TrialSpec {
  const base = fixture('F5', { variant: 'pack', seed });
  const random = new TrialRandom(seed, 'fixed');
  const lanes = [-2, 0, 2].map((x) => x + 0.7 * random.draw('manifests', 'lane') - 0.35);
  const origin = base.player.position;
  const spawns = base.spawns.map((spawn, i) => {
    const x = origin.x + lanes[i % 3];
    const z = spawn.position.z - 0.75 * random.draw('manifests', 'arrival');
    return { ...spawn, position: { x, z }, waypoints: [{ x, z: origin.z - 5 }] };
  });
  const hp = BUILD.sprinkler.hp;
  const deployables = [-1, 1].map((dx) => ({
    kind: 'sprinkler' as const,
    x: origin.x + dx,
    z: origin.z + 4,
    hp,
    capacity: hp,
  }));
  return { ...base, spawns, deployables };
}

function step(s: TrialSession, arm: Arm) {
  const t = s.combatTick;
  const frame = scriptedInput(s);
  if (s.spec.fixture !== 'F6') {
    frame.pulse = false;
    frame.spray = arm === 'fanHold' ? t < 60 : t === 0;
    frame.x = t > 0 && t <= 45 ? -1 : 0;
  }
  if (s.spec.deployables.length) {
    if (t === 60 && !s.action({ kind: 'swap', slot: 1 })) throw new Error('Swap rejected');
    if (t >= 120 && t < 600) {
      frame.spray = true;
      frame.aim = { x: 0.5, z: 4.5 + 1.5 * Math.sin(t / 18) };
    }
  }
  if (!s.advance(frame)) throw new Error(`${t}: ${s.conflict?.reason ?? 'blocked'}`);
  s.game.events.length = 0;
}

function repeatability() {
  const session = new TrialSession(recipe(contested(41), 'off'));
  while (!session.reason) step(session, 'off');
  const recording = pin(session);
  save('baseline', recording);
  return experiment(
    {
      name: 'F5 W01 A/A',
      arms: [{ spec: recording.spec }],
      recording,
      metric: 'retained',
      margin: design.margin,
      guardrails: design.safety,
    },
    'aa',
  );
}

class Trace {
  firstDraw: number | null = null;
  firstStrike: number | null = null;
  firstContact: number | null = null;
  spent = 0;
  drawn = 0;
  dry = 0;
  direct = 0;
  slowed = 0;
  openingLiters = 0;
  readonly crossings: Record<number, number> = {};
  survivors300: number | null = null;
  readonly slow = new Map<number, number>();
  readonly arrivals: Record<number, number> = {};
  readonly strikes: number[] = [];
  strip?: { tick: number; x: number; z: number; endX: number; endZ: number; duration: number };

  record(e: TrialEvent) {
    if (e.kind === 'resource' && e.resource === 'water') {
      this.spent += Math.max(0, e.before - e.after);
      this.drawn += Math.max(0, e.after - e.before);
    }
    if (e.kind === 'impact' && e.pool === 'property' && e.effective > 0) {
      this.firstStrike ??= e.tick;
      this.strikes.push(e.tick);
    }
    if (e.kind === 'impact' && e.source === 'W01') this.direct += e.effective;
    if (e.kind !== 'status' || e.source !== 'W01' || e.status !== 'slow') return;
    const id = Number(e.targetId);
    // F6 holds fire: a later direct hit can renew an expired slow.
    if (this.slow.get(id) === e.tick || e.duration !== 36)
      throw new Error(`Unexpected slow at ${e.tick}`);
    this.slow.set(id, e.tick);
  }

  observe(s: TrialSession, tick: number) {
    if (tick === 59) this.openingLiters = this.spent;
    const g = s.game;
    if (!this.strip) {
      const line = g.effects.find((e) => e.source === 'W01' && e.shape === 'line');
      if (line) {
        const { x, z, end, duration } = line;
        this.strip = { tick, x, z, endX: end.x, endZ: end.z, duration };
      }
    }
    if (g.player.refilling) this.firstDraw ??= tick;
    if (g.player.water <= 0) this.dry++;
    if (tick === 299) this.survivors300 = g.enemies.length;
    for (const unit of g.enemies) {
      const start = this.slow.get(unit.id);
      if (start !== undefined && tick > start && tick <= start + 36) this.slowed++;
      if (unit.z >= s.spec.player.position.z - 3) this.arrivals[unit.id] ??= tick;
      if (unit.target?.type === 'property') this.firstContact ??= tick;
      // The scripted columns move south at constant x up to the strip. Test the
      // leading edge of each swept disk, including the round caps at both ends.
      const line = this.strip;
      if (!line || line.z !== line.endZ || tick >= line.tick + line.duration) continue;
      const dx = Math.max(line.x - unit.x, unit.x - line.endX, 0);
      const dz = Math.max(line.z - unit.z, 0);
      if (Math.hypot(dx, dz) <= g.rules.enemy[unit.kind].radius) this.crossings[unit.id] ??= tick;
    }
  }
}

function run(base: TrialSpec, arm: Arm) {
  const trace = new Trace();
  const spec = recipe(base, arm);
  const s = new TrialSession(spec, { record: false, observer: () => trace });
  while (!s.reason) {
    const tick = s.combatTick;
    step(s, arm);
    trace.observe(s, tick);
  }
  const { game } = s;
  if (base.fixture !== 'F6' && !arm.startsWith('fan')) {
    if (trace.openingLiters !== game.rules.mechanic.W01.cost) throw new Error('Cast price');
    const line = trace.strip;
    const side = arm.startsWith('side');
    // The pack starts beyond launch range. Only a crossing, not a direct hit, is possible.
    if (!line || line.duration !== 144 || trace.direct || (side && trace.slow.size))
      throw new Error(`Invalid clear lane: ${base.seed} ${arm}`);
    const actual = [line.x, line.z, line.endX, line.endZ];
    const expected = side ? [5.5, -1.5, 5.5, 2.5] : [-1.5, -4.5, 2.5, -4.5];
    if (actual.some((v, i) => Math.abs(v - expected[i]) > 1e-6)) throw new Error('Strip clipped');
  }
  return {
    ...trace,
    slow: Object.fromEntries(trace.slow),
    reason: s.reason,
    elapsed: s.combatTick,
    retained: s.reason === 'defeat' ? 0 : (game.map.objectives[0]?.hp ?? 0),
    mechHp: game.player.hp,
    water: game.player.water,
    survivors: game.enemies.length,
  };
}

function contactControl() {
  const session = new TrialSession(recipe(fixture('F1'), 'on'));
  const { game } = session;
  const target = game.enemies[0];
  const start = target.hp;
  for (let tick = 0; tick < 12; tick++) step(session, 'on');
  const damage = start - target.hp;
  const rule = game.rules.mechanic.W01;
  if (game.liters !== rule.cost || damage !== rule.damage) throw new Error('Loom contact control');
  return { damage, liters: game.liters };
}

function sample(base: TrialSpec) {
  const off = run(base, 'off');
  const on = run(base, 'on');
  const sideOff = run(base, 'sideOff');
  const sideOn = run(base, 'sideOn');
  const fan = run(base, 'fan');
  const fanHold = base.deployables.length ? run(base, 'fanHold') : undefined;
  const across = on.retained - off.retained;
  const beside = sideOn.retained - sideOff.retained;
  if (beside || sideOff.firstStrike !== sideOn.firstStrike) throw new Error('Side effect');
  return {
    seed: base.seed,
    positions: base.spawns.map((s) => s.position),
    off,
    on,
    sideOff,
    sideOn,
    fan,
    fanHold,
    across,
    beside,
    contrast: across - beside,
    vsFan: on.retained - fan.retained,
  };
}

function batch(name: string, seeds: number[]) {
  const rows = seeds.map((seed) => sample(contested(seed)));
  const summary = {
    across: paired(
      rows.map((r) => r.across),
      design.margin,
    ),
    beside: paired(
      rows.map((r) => r.beside),
      0,
    ),
    contrast: paired(
      rows.map((r) => r.contrast),
      0,
    ),
    vsFan: paired(
      rows.map((r) => r.vsFan),
      0,
    ),
    vsFanHold: paired(
      rows.map((r) => r.on.retained - r.fanHold!.retained),
      0,
    ),
    offDefeats: rows.filter((r) => r.off.reason === 'defeat').length,
    onDefeats: rows.filter((r) => r.on.reason === 'defeat').length,
  };
  save(name, { summary, rows });
  console.log(name, JSON.stringify(summary));
  return summary;
}

function seeds(key: number, count: number) {
  return Array.from({ length: count }, (_, i) => streamSeed(key, 'manifests', `pair:${i}`));
}

mkdirSync(output, { recursive: true });
const pilot = seeds(design.pilotSeed, design.pilot);
save('design', { ...design, pilot });
save('aa', repeatability());
const pack = sample(fixture('F3', { variant: 'pack' }));
const lot = sample(fixture('F5', { variant: 'pack' }));
const refill = fixture('F6');
const tap = { off: run(refill, 'off'), on: run(refill, 'on'), fan: run(refill, 'fan') };
save('controls', { contact: contactControl(), pack, lot, tap });
if (tap.on.firstDraw === null || tap.on.firstDraw !== tap.off.firstDraw) throw new Error('Blocked tap');
const result = batch('pilot', pilot);
const size = confirmationSize(result.across.sd ?? 0, design.target - design.margin);
const fresh = seeds(design.confirmationSeed, Math.max(design.minimumFresh, size.refined));
if (new Set([...fresh, ...pilot]).size !== fresh.length + pilot.length) throw new Error('Seed overlap');
save('frozen', { size, fresh });
batch('confirmation', fresh);
