import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { BUILD } from '../src/content';
import { forkRecipes } from '../src/expansion/gear-forks';
import {
  ATTACK_IDS,
  GEAR_IDS,
  MOD_IDS,
  SUPPORT_IDS,
  WATER_IDS,
  type ExpansionId,
  type GearId,
  type ModId,
  type WaterId,
} from '../src/expansion/ids';
import { cellAt } from '../src/grid';
import { readPair, tune } from '../src/nozzle-pair';
import { BASE_NOZZLE_ORDER, type NozzleId } from '../src/nozzles';
import { BUILD_ID, canonical } from '../src/polygon/edits';
import {
  binary,
  clearance,
  experiment,
  paired,
  type Experiment,
  type Arm,
  type Endpoint,
} from '../src/polygon/experiments';
import { fixture } from '../src/polygon/fixtures';
import { importJSON } from '../src/polygon/io';
import { streamSeed } from '../src/polygon/random';
import type { Recording } from '../src/polygon/replay';
import type { TrialSpec } from '../src/polygon/scenario';
import type { RuleEdit } from '../src/rules';

type Mode = 'aa' | 'paired' | 'factorial';
type Metric = Experiment['metric'];
type Street = TrialSpec['fixture'];
const margins: Record<Metric, number> = {
  retained: 4,
  effective: 6,
  mechHp: 3,
  waterSpent: 1,
  rear: 10,
  exposure: 15,
};
const guardrails = [
  'legal positions and dependencies',
  'balanced damage and water',
  'identical exogenous commands for scripted pairs',
];
function probe(name: string, a: TrialSpec, b: TrialSpec, metric: Metric, script?: string): Experiment {
  return { name, arms: [{ spec: a }, { spec: b }], script, metric, margin: margins[metric], guardrails };
}
function change(spec: TrialSpec, ...changes: RuleEdit[]): TrialSpec {
  const edits = new Map(spec.edits.map((e) => [e.key, e]));
  for (const edit of changes) edits.set(edit.key, edit);
  return { ...spec, edits: [...edits.values()] };
}
function fitting(spec: TrialSpec, id: NozzleId): TrialSpec {
  return { ...spec, pair: readPair(null, id) };
}
function foam(seed: number, script: 'across' | 'beside', arrival = 1515): Experiment {
  const spec = fixture('F5', { seed, variant: 'pack' });
  const timing = streamSeed(seed, 'manifests', 'arrival') % 61;
  const lane = ((streamSeed(seed, 'targets', 'offset') % 9) - 4) * 0.1;
  const spawns = spec.spawns.slice(0, 3).map((s, i) => {
    const offset = lane + 0.1 * (1 - i);
    return {
      ...s,
      tick: arrival + timing,
      position: { ...s.position, x: s.position.x + offset },
      waypoints: s.waypoints!.map((p) => ({ ...p, x: p.x + offset })),
    };
  });
  const b = { ...spec, spawns };
  const a = change(b, { key: 'mechanic.W01.slow', kind: 'number', value: 0 });
  return {
    ...probe(`W01-F5-${script}`, a, b, 'retained', script),
    margin: 5,
    guardrails: [
      ...guardrails,
      'same price',
      'no slow beside route',
      'no permanent immobilization',
      'tap access',
    ],
  };
}
function stitch(spec: TrialSpec, script?: string) {
  const a = fitting(spec, 'narrow');
  const b = { ...a, pair: tune(a.pair, 0, 'M01') };
  return probe(
    `M01-${spec.fixture}-${script ?? spec.variant}`,
    a,
    b,
    spec.fixture === 'F2' ? 'rear' : 'effective',
    script,
  );
}
function* anchors(seed: number): Generator<Experiment> {
  const across = foam(seed, 'across');
  yield across;
  yield foam(seed, 'beside');
  const loom = across.arms[1].spec;
  yield probe('W01-F5-fan', fitting(loom, 'wide'), loom, 'retained', 'across');
  for (const id of ['F3', 'F6'] as const) {
    const b = fitting(fixture(id, { seed }), 'W01');
    yield probe(
      `W01-${id}`,
      change(b, { key: 'mechanic.W01.slow', kind: 'number', value: 0 }),
      b,
      id === 'F3' ? 'mechHp' : 'waterSpent',
    );
  }
  for (const variant of ['tow', 'mirror', 'opposite', 'occluded']) {
    const a = fixture('F5', { seed, variant });
    yield probe(`G01-F5-${variant}`, a, { ...a, kit: ['G01'] }, 'retained');
  }
  for (const variant of ['line', 'offset', 'third', 'wall'])
    yield stitch(fixture('F2', { seed, variant }));
  yield stitch(fixture('F2', { seed }), 'flutter');
  yield stitch(fixture('F1', { seed }));
  yield stitch(fixture('F4', { seed }));
  for (const variant of ['current', 'current-off'])
    for (const script of ['strafe', 'still']) {
      const b = fixture('F8', { seed, variant });
      const a = change(b, { key: 'mechanic.A01.tracking', kind: 'number', value: 1 });
      yield probe(`A01-${variant}-${script}`, a, b, 'mechHp', script);
    }
  for (const branch of [1, 2, 3]) {
    const a = fixture('F7', { seed, variant: `receiver-${branch}-exposed` });
    yield probe(
      `B1-${branch}-automatic`,
      a,
      { ...a, kit: ['rotor', 'rotor', 'rotor', 'ring'] },
      'effective',
      'fire',
    );
  }
  const boss = fixture('F7', { seed, variant: 'receiver' });
  const dry = { ...boss, control: 'reactive' as const, horizon: 3600 };
  yield probe('B1-refill', dry, { ...dry, player: { ...dry.player, water: 0 } }, 'retained');
  const shutter = fixture('F7', { seed, variant: 'receiver-miss' });
  yield probe('B1-shutter', shutter, { ...shutter, kit: ['rotor', 'ring'] }, 'effective');
}

const waterStreets: Record<WaterId, Street> = {
  W01: 'F3',
  W02: 'F3',
  W03: 'F6',
  W04: 'F3',
  W05: 'F2',
  W06: 'F3',
  W07: 'F4',
  W08: 'F4',
  W09: 'F3',
  W10: 'F6',
  W11: 'F3',
  W12: 'F1',
};
const modStreets: Record<ModId, Street> = {
  M01: 'F2',
  M02: 'F1',
  M03: 'F2',
  M04: 'F2',
  M05: 'F1',
  M06: 'F1',
  M07: 'F3',
  M08: 'F3',
  M09: 'F3',
  M10: 'F2',
  M11: 'F2',
  M12: 'F2',
  M13: 'F1',
  M14: 'F3',
  M15: 'F3',
  M16: 'F3',
  M17: 'F3',
  M18: 'F6',
  M19: 'F1',
  M20: 'F6',
  M21: 'F3',
};
const gearStreets: Record<GearId, Street> = {
  G01: 'F5',
  G02: 'F1',
  G03: 'F6',
  G04: 'F5',
  G05: 'F4',
  G06: 'F8',
  G07: 'F4',
  G08: 'F3',
  G09: 'F6',
  G10: 'F3',
  G11: 'F6',
  G12: 'F5',
  G13: 'F2',
  G14: 'F5',
  G15: 'F5',
  G16: 'F1',
  G17: 'F6',
  G18: 'F6',
};
const variants: Partial<Record<ExpansionId, string>> = {
  G01: 'tow',
  G02: 'swap',
  G03: 'riveter',
  G05: 'corner',
  G06: 'current',
  G07: 'corner',
  G08: 'ranged',
  G09: 'riveter',
  G13: 'heavy',
  M18: 'riveter',
  W03: 'riveter',
  W07: 'prop',
  W08: 'car',
};
function gearProbe(id: GearId, seed: number) {
  let a = fitting(fixture(gearStreets[id], { seed, variant: variants[id] }), 'narrow');
  const { x, z } = a.player.position;
  if (id === 'G04' || id === 'G15') {
    const dots = id === 'G04' ? [0, 3.2, 6.4] : [0];
    a = {
      ...a,
      salvage: dots.map((offset, i) => ({
        x: x + offset,
        z: id === 'G15' ? z + 3.8 : z,
        origin: { x: x + offset, z: id === 'G15' ? z + 3.8 : z },
        kind: 'xp',
        id: i + 1,
        value: 1,
        pulling: false,
      })),
    };
  }
  if (id === 'G05') {
    for (let i = -14; i < 2; i++) a.terrain.tiles[cellAt(x + i, z - 3)].solid = true;
    a = { ...a, player: { ...a.player, position: { x: x - 12, z: z - 2.2 } } };
  }
  if (id === 'G08')
    a = {
      ...a,
      spawns: [
        ...a.spawns,
        ...[-4, 4].map((dx) => ({
          ...a.spawns[0],
          id: `dozer${dx}`,
          kind: 'dozer' as const,
          controller: 'ai' as const,
          position: { x: x + dx, z },
          waypoints: undefined,
        })),
      ],
    };
  if (id === 'G13') {
    const [heavy, rear] = a.spawns;
    a = { ...a, spawns: [{ ...heavy, hp: 22, facing: Math.PI }, rear] };
  }
  if (id === 'G18')
    a = {
      ...a,
      deployables: [
        {
          kind: 'sprinkler',
          x: x - 3,
          z: z - 2,
          hp: BUILD.sprinkler.hp,
          capacity: BUILD.sprinkler.hp,
          primed: false,
        },
      ],
    };
  if (Object.hasOwn(forkRecipes, id)) {
    const parts = forkRecipes[id as keyof typeof forkRecipes];
    a = { ...a, kit: parts.flatMap(([part, rank]) => Array.from({ length: rank }, () => part)) };
  }
  const metric =
    a.fixture === 'F5'
      ? 'retained'
      : a.fixture === 'F6'
        ? 'waterSpent'
        : a.fixture === 'F1' || a.fixture === 'F2'
          ? 'effective'
          : 'mechHp';
  return probe(id, a, { ...a, kit: [...a.kit, id] }, metric, id);
}
export function* catalogue(seed: number): Generator<Experiment> {
  for (const id of WATER_IDS) {
    const street = fixture(waterStreets[id], { seed, variant: variants[id] });
    const b = fitting(street, id);
    const a =
      id === 'W01'
        ? change(b, { kind: 'number', key: 'mechanic.W01.slow', value: 0 })
        : fitting(b, 'narrow');
    yield probe(
      id,
      a,
      b,
      id === 'W10' || id === 'W12'
        ? 'waterSpent'
        : id === 'W03' || id === 'W01'
          ? 'mechHp'
          : 'effective',
      id,
    );
  }
  for (const [index, id] of MOD_IDS.entries()) {
    const base = BASE_NOZZLE_ORDER[Math.floor(index / 3)] ?? 'narrow';
    let a = fitting(fixture(modStreets[id], { seed, variant: variants[id] }), base);
    const p = a.player.position;
    if (id === 'M06')
      a = {
        ...a,
        spawns: [
          ...a.spawns,
          { ...a.spawns[0], id: 'behind', controller: 'passive', position: { x: p.x, z: p.z + 2 } },
        ],
      };
    if (id === 'M08') a.terrain.tiles[cellAt(p.x, p.z - 3)].dirt = 1;
    if (id === 'M17') a = { ...a, spawns: a.spawns.map((s) => ({ ...s, status: { wet: 1 } })) };
    const b = { ...a, pair: tune(a.pair, 0, id) };
    yield probe(
      id,
      a,
      b,
      id === 'M01' ? 'rear' : 'effective',
      id === 'M07' || id === 'M08' ? 'fire' : id,
    );
  }
  for (const id of GEAR_IDS) yield gearProbe(id, seed);
  for (const id of [...ATTACK_IDS, ...SUPPORT_IDS]) {
    const b = fixture('F8', { seed, variant: id });
    const support = id.startsWith('S');
    const spawns = support ? b.spawns.slice(1) : b.spawns.map((s) => ({ ...s, kind: 'clerk' as const }));
    const a = { ...b, spawns };
    yield probe(
      id,
      a,
      b,
      support || ['A13', 'A14', 'A15'].includes(id) ? 'retained' : 'mechHp',
      support ? 'fire' : 'still',
    );
  }
}

function* campaign(seed: number, control: 'reactive' | 'optimized') {
  for (const short of [false, true])
    for (const director of ['fixed', 'live'] as const) {
      const spec = {
        ...fixture('campaign', { seed, short, route: (seed % 6) + 1 }),
        control,
        director,
        horizon: 180000,
      };
      const a = change(spec, { kind: 'choice', key: 'trial.director.mode', value: director });
      const base = probe(`campaign-${short ? 'short' : 'normal'}-${director}`, a, a, 'retained');
      yield {
        ...base,
        arms: [
          { spec: a, latePair: readPair(null, 'wide') },
          { spec: a, latePair: readPair(null, 'W01') },
        ],
      };
    }
}

function imported(recording: Recording, candidate?: Recording): Experiment {
  const a = recording.spec;
  if (candidate) return { ...probe('import', a, candidate.spec, 'retained'), recording };
  if (a.pair.slots[a.pair.active] === 'narrow') {
    const mod = a.pair.mutators[a.pair.active] === 'M01' ? 'standard' : 'M01';
    return {
      ...probe(
        'import',
        a,
        { ...a, pair: tune(a.pair, a.pair.active, mod) },
        a.fixture === 'F2' ? 'rear' : 'effective',
      ),
      recording,
    };
  }
  return {
    ...probe('import', a, change(a, { kind: 'number', key: 'player.mech.speed', value: 6 }), 'retained'),
    recording,
  };
}
function design(plan: Experiment, mode: Mode) {
  if (mode === 'aa') return { ...plan, arms: plan.arms.slice(0, 1) };
  if (mode === 'paired') return plan;
  const extra = plan.arms.some(({ spec }) => spec.kit.includes('gate')) ? 'coil' : 'gate';
  const second = plan.arms.map(({ spec, latePair }): Arm => {
    if (spec.kit.includes(extra)) throw new Error('Factorial requires a free second factor');
    return { spec: { ...spec, kit: [...spec.kit, extra] }, latePair };
  });
  return { ...plan, arms: [...plan.arms, ...second] };
}

type Summary = {
  seed: number;
  delta: number;
  outcomes: { tick: number; outcome: Endpoint }[];
  metric: Metric;
  margin: number;
  veto: string[];
  sandbox: boolean;
};
function summarize(rows: Summary[]) {
  const deltas = rows.map((r) => r.delta);
  const endpoints = rows[0].outcomes.map((_, i) => clearance(rows.map((r) => r.outcomes[i])));
  const success = binary(
    rows.map((r) => [r.outcomes[0].outcome === 'clear', r.outcomes[1].outcome === 'clear']),
  );
  const continuous = paired(deltas, rows[0].margin);
  const vetoes = rows.flatMap((r) => r.veto);
  const status = rows.some((r) => r.sandbox) ? 'sandbox' : vetoes.length ? 'veto' : continuous.verdict;
  return {
    metric: rows[0].metric,
    continuous,
    status,
    success,
    endpoints,
    vetoes,
  };
}
function csv(items: unknown[]) {
  return items.map((v) => `"${String(v ?? '').replaceAll('"', '""')}"`).join(',');
}
function checkedInt(key: string, value: string, max: number) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1 || n > max) throw new RangeError(`--${key} must be 1..${max}`);
  return n;
}

interface AuditSample {
  waterSpent: number;
  firstDraw: number | null;
  rear: number;
  effective: number;
  statuses: { durations: Record<string, number> };
  firstMechHit: number | null;
  third: number;
  outcome: Endpoint;
  tick: number;
  retained: number;
  mechHp: number;
  cpSpent: number;
  dry: number;
  firstStrike: number | null;
}
function audit(name: string, { results }: { results: readonly AuditSample[] }) {
  const [a, b] = results;
  const issues = [];
  if (name.startsWith('W01-F5-') && !name.endsWith('fan')) {
    if (Math.abs(a.waterSpent - b.waterSpent) > 1e-6) issues.push('price mismatch');
    if (name.endsWith('beside') && b.statuses.durations.slow) issues.push('slow beside path');
    if (name.endsWith('across') && !b.statuses.durations.slow) issues.push('no crossing');
  }
  if (name === 'W01-F6' && (b.firstDraw === null || b.firstDraw !== a.firstDraw))
    issues.push('tap access');
  if (
    name.startsWith('G01-F5') &&
    (Math.abs(a.waterSpent - 8) > 1e-6 || Math.abs(b.waterSpent - 8) > 1e-6)
  )
    issues.push('Pulse price');
  if (name === 'M01-F2-line' && (!b.rear || a.rear || b.effective - b.rear >= a.effective))
    issues.push('Stitch tradeoff');
  if (['M01-F2-wall', 'M01-F2-offset'].includes(name) && b.rear) issues.push('invalid rear hit');
  if (name === 'M01-F2-third' && b.third) issues.push('invalid third hit');
  if (name.startsWith('A01-')) {
    const risk = (r: AuditSample) => r.firstMechHit !== null && r.firstMechHit < 312;
    if (name.endsWith('strafe') && risk(b)) issues.push('locked sidestep hit');
    if (name.endsWith('still') && !risk(b)) issues.push('stationary target safe');
  }
  if (name === 'B1-refill' && (b.firstDraw === null || b.outcome !== 'clear' || a.outcome !== 'clear'))
    issues.push('dry return or baseline failed');
  if (name === 'B1-shutter' && (a.effective || b.effective)) issues.push('shutter damage');
  return issues;
}

function resultRows(
  plan: Experiment,
  results: readonly AuditSample[],
  veto: string[],
  sandbox: boolean,
  file: string,
) {
  const status = veto.length ? 'veto' : sandbox ? 'sandbox' : 'observed';
  return results.map((r, i) => {
    const fields = [plan.name, plan.arms[i]?.spec.seed ?? plan.arms[0].spec.seed, i, status];
    const outcome = [r.outcome, r.tick, r.retained, r.effective, r.rear, r.mechHp];
    const costs = [r.waterSpent, r.cpSpent, r.dry, r.firstDraw, r.firstStrike];
    return csv([...fields, ...outcome, ...costs, veto.join(';'), file + '.json']);
  });
}

function changes(plan: Experiment) {
  const a = plan.arms[0];
  return plan.arms.slice(1).map((arm) => {
    const keys = new Set([...Object.keys(a.spec), ...Object.keys(arm.spec)]);
    const diff = Array.from(keys).filter((k) => {
      const key = k as keyof TrialSpec;
      return arm.spec[key] !== a.spec[key] && canonical(arm.spec[key]) !== canonical(a.spec[key]);
    });
    if (canonical(arm.latePair) !== canonical(a.latePair)) diff.push('latePair');
    return diff;
  });
}

function contrasts(groups: Map<string, Summary[]>, count: number) {
  const comparisons = [
    ['W01-F5-across', 'W01-F5-beside'],
    ['G01-F5-tow', 'G01-F5-opposite'],
    ['M01-F2-line', 'M01-F2-offset'],
    ['A01-current-strafe', 'A01-current-still'],
    ['A01-current-off-strafe', 'A01-current-off-still'],
    ['campaign-short-fixed', 'campaign-short-live'],
    ['campaign-normal-fixed', 'campaign-normal-live'],
  ];
  return Object.fromEntries(
    comparisons.flatMap(([study, control]) => {
      const a = groups.get(study),
        b = groups.get(control);
      if (!a || !b || a.length !== count || b.length !== count) return [];
      const deltas = a.map((r, i) => {
        if (r.seed !== b[i].seed) throw new Error('Unpaired contrast');
        return r.delta - b[i].delta;
      });
      return [[`${study} minus ${control}`, paired(deltas, 0)]];
    }),
  );
}

async function main() {
  const { values: v } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      spec: { type: 'string' },
      candidate: { type: 'string' },
      suite: { type: 'string' },
      mode: { type: 'string', default: 'paired' },
      out: { type: 'string' },
      seed: { type: 'string', default: '41' },
      count: { type: 'string' },
      policy: { type: 'string', default: 'reactive' },
      only: { type: 'string' },
    },
  });
  if (!v.out || !!v.spec === !!v.suite)
    throw new Error(
      'Use --spec export.json [--candidate B.json] or --suite anchors|catalogue|campaign, --mode aa|paired|factorial --out directory',
    );
  if (v.mode !== 'aa' && v.mode !== 'paired' && v.mode !== 'factorial') throw new Error('Unknown mode');
  const mode: Mode = v.mode;
  if (v.suite && !['anchors', 'catalogue', 'campaign'].includes(v.suite))
    throw new Error('Unknown suite');
  if (v.policy !== 'reactive' && v.policy !== 'optimized') throw new Error('Unknown policy');
  if (v.candidate && !v.spec) throw new Error('--candidate requires --spec');
  const initial = checkedInt('seed', v.seed, 0xffffffff);
  const n = checkedInt('count', v.count ?? '1', 10000);
  if (v.spec && n !== 1) throw new Error('Cannot reuse a recording as independent samples');
  const recording = v.spec ? importJSON(await Bun.file(v.spec).text()) : undefined;
  const candidate = v.candidate ? importJSON(await Bun.file(v.candidate).text()) : undefined;
  const out = v.out;
  await mkdir(out, { recursive: true });
  const save = (file: string, data: unknown) =>
    Bun.write(join(out, file + '.json'), JSON.stringify(data));
  const table = [
    csv([
      'study',
      'seed',
      'arm',
      'status',
      'outcome',
      'tick',
      'retained_HP',
      'effective_HP',
      'rear_HP',
      'mech_HP',
      'spent_L',
      'spent_CP',
      'dry_ticks',
      'first_tap_tick',
      'first_strike_tick',
      'error',
      'pair_json',
    ]),
  ];
  let failures = 0,
    serial = 0;
  function plansFor(seed: number) {
    if (recording) return [imported(recording, candidate)];
    if (v.suite === 'catalogue') return catalogue(seed);
    if (v.suite === 'campaign')
      return campaign(seed, v.policy === 'optimized' ? 'optimized' : 'reactive');
    return anchors(seed);
  }
  function* studies(seeds: number[]) {
    for (const seed of seeds)
      for (const plan of plansFor(seed)) if (!v.only || plan.name.startsWith(v.only)) yield plan;
  }
  async function proveRepeatability(base: Experiment) {
    const plan = design(base, 'aa');
    const proof = experiment(plan, 'aa');
    await save('repeatability', { plan, results: proof.results });
  }
  async function batch(stage: string, seeds: number[]) {
    const groups = new Map<string, Summary[]>();
    await save(stage + '-design', {
      build: BUILD_ID,
      options: v,
      mode,
      stage,
      seeds,
      margins,
      guardrails,
      arrival: 1515,
      offset: '-0.4..0.4 by 0.1, row spacing 1.9',
      timing: 'arrival + [0,60] ticks',
      claim: v.policy === 'optimized' ? 'attainable' : 'exploratory',
    });
    for (const base of studies(seeds)) {
      const { name } = base;
      const spec = base.arms[0].spec;
      const file = `${stage}-${++serial}-${name}`;
      let plan = base;
      let repeatable = serial !== 1 || mode === 'aa';
      try {
        if (!repeatable) {
          await proveRepeatability(base);
          repeatable = true;
        }
        plan = design(base, mode);
        const output = experiment(plan, mode);
        const veto = mode === 'aa' ? [] : audit(name, output);
        await save(file, { mode, plan, changes: changes(plan), output, veto });
        const sandbox = !!(
          recording?.sandbox ||
          candidate?.sandbox ||
          plan.arms.some((arm) => arm.spec.sandbox)
        );
        table.push(...resultRows(plan, output.results, veto, sandbox, file));
        const group = groups.get(name) ?? [];
        group.push({
          seed: spec.seed,
          delta: output.delta,
          metric: plan.metric,
          margin: plan.margin,
          veto,
          sandbox,
          outcomes: output.results.map(({ tick, outcome }) => ({ tick, outcome })),
        });
        groups.set(name, group);
        if (veto.length) failures++;
      } catch (error) {
        failures++;
        await save(file, { mode, plan, error: String(error) });
        table.push(
          csv([name, spec.seed, '', 'error', ...Array(11).fill(''), String(error), file + '.json']),
        );
        console.error(file, String(error));
        if (!repeatable || mode === 'aa') throw error;
      }
    }
    const summary = Object.fromEntries(Array.from(groups, ([key, rows]) => [key, summarize(rows)]));
    await save(stage + '-summary', { summary, contrasts: contrasts(groups, seeds.length), failures });
  }
  try {
    const seeds = Array.from({ length: n }, (_, i) => (initial + i) >>> 0);
    await batch('exploratory', recording ? [recording.spec.seed] : seeds);
    if (!serial) throw new Error('No matching experiment');
  } finally {
    await Bun.write(join(out, 'summary.csv'), table.join('\n') + '\n');
  }
  console.log(`${serial} comparisons; ${failures} errors or vetoes. ${out}/summary.csv`);
  if (failures) process.exitCode = 1;
}
if (import.meta.main) await main();
