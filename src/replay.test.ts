import { describe, expect, test } from 'bun:test';
import { BUILD } from './content';
import { Game, STEP } from './game';
import type { Input, Point } from './model';
import type { NozzlePair } from './nozzle-pair';
import {
  ReplayError,
  ReplayRecorder,
  ReplaySession,
  analyzeReplay,
  parseReplay,
  serializeReplay,
  setupFromGame,
  stateDigest,
  type ReplayActionBody,
  type ReplaySnapshot,
} from './replay';

const idle: Input = {
  x: 0,
  z: 0,
  aim: { x: 0.5, z: -6 },
  spray: false,
  refill: false,
  burst: false,
  pulse: false,
  glide: false,
  dash: false,
};

const pair: NozzlePair = {
  slots: ['narrow', 'wide'],
  mutators: ['standard', 'saver'],
  active: 0,
};

function freeSite(game: Game): Point {
  const from = game.map.start;
  const tiles = game.map.tiles
    .filter((tile) => tile.x >= from.x - 4 && tile.x <= from.x + 4)
    .filter((tile) => tile.z >= from.z - 4 && tile.z <= from.z + 4)
    .sort((a, b) => Math.hypot(a.x - from.x, a.z - from.z) - Math.hypot(b.x - from.x, b.z - from.z));
  for (const tile of tiles) if (game.placementAt(tile)?.valid) return tile;
  throw new Error('No free placement site');
}

function fixedInput(partial: Partial<Input> = {}): Input {
  return {
    ...idle,
    aim: { ...idle.aim },
    ...partial,
    ...(partial.aim ? { aim: { ...partial.aim } } : {}),
  };
}

function recordScriptedRun() {
  const seed = 0x12345678;
  const variationSeed = 0x9abcdef0;
  const game = new Game(true, seed, false, 3, 'campaign', { variationSeed });
  game.equip(pair);
  const setup = setupFromGame(game, pair);
  const recorder = new ReplayRecorder(game, pair, {
    id: 'fixture-replay',
    name: 'Fixture replay',
    createdAt: '2027-01-02T12:00:00.000Z',
  });
  const action = (body: ReplayActionBody) => recorder.recordAction(game, body);
  const step = (input: Input) => {
    recorder.beforeStep(input);
    game.step(STEP, input);
    recorder.afterStep(game);
  };

  // Prep: equip the standby fitting, select and place a sprinkler, move, then start the wave.
  const swapped: NozzlePair = { ...pair, active: 1 };
  game.equip(swapped);
  action({ kind: 'equip', pair: swapped });
  game.select('sprinkler');
  action({ kind: 'select', build: 'sprinkler' });
  const site = freeSite(game);
  expect(game.place(site, false)).toBe(true);
  const placed = game.deployables.at(-1)!;
  action({ kind: 'place', build: 'sprinkler', x: placed.x, z: placed.z });
  expect(game.buyEmergencyTank(false)).toBe(true);
  action({ kind: 'buyTank', all: false });
  for (let i = 0; i < 8; i++) step(fixedInput({ x: 1, z: i < 4 ? 0 : 1, aim: { x: 2.5, z: 1.5 } }));
  game.stopHose();
  game.player.thrusting = false;
  game.player.moving = false;
  action({ kind: 'clearInput' });
  game.skip();
  action({ kind: 'skip' });

  // Wave one: aim at the closest enemy while spraying and pulsing; run until the wave resolves.
  let combatSteps = 0;
  let usedTank = false;
  while (game.phase === 'combat' && combatSteps < 900) {
    if (!usedTank && game.canUseTank) {
      expect(game.useEmergencyTank()).toBe(true);
      action({ kind: 'useTank' });
      usedTank = true;
    }
    const target = game.enemies
      .slice()
      .sort(
        (a, b) =>
          Math.hypot(a.x - game.player.x, a.z - game.player.z) -
          Math.hypot(b.x - game.player.x, b.z - game.player.z),
      )[0];
    const input = fixedInput({
      x: combatSteps % 90 < 45 ? -1 : 0,
      z: combatSteps % 120 < 60 ? 0.5 : -0.5,
      aim: target ? { x: target.x, z: target.z } : { x: 2.5, z: 1.5 },
      spray: !!target && combatSteps % 3 !== 0,
      burst: combatSteps % 137 === 13,
      pulse: combatSteps % 211 === 29,
      glide: combatSteps % 150 < 20,
    });
    step(input);
    combatSteps++;
  }
  expect(combatSteps).toBeGreaterThan(60);
  expect(usedTank).toBe(true);
  expect(game.phase).toBe('upgrade');
  const upgrade = game.choices[0];
  expect(game.buyUpgrade(upgrade)).toBe(true);
  action({ kind: 'upgrade', upgrade });
  expect(game.phase).toBe('prep');
  expect(game.wave).toBe(2);

  // Wave two: start prep combat and take a short deterministic slice.
  game.skip();
  action({ kind: 'skip' });
  for (let i = 0; i < 45; i++) step(fixedInput({ z: -1, aim: { x: 1, z: -4 }, spray: i % 2 === 0 }));

  const file = recorder.toFile(game);
  return { game, recorder, setup, file };
}

describe('deterministic run replay', () => {
  test('records setup, compact inputs and ordered actions with analysis data', () => {
    const { game, recorder, file } = recordScriptedRun();
    expect(file.format).toBe('streetbusters-replay');
    expect(file.version).toBe(1);
    expect(file.engine).toBe(1);
    expect(file.setup).toEqual({
      short: true,
      seed: 0x12345678,
      route: 3,
      start: 'campaign',
      oneCall: false,
      variationSeed: 0x9abcdef0,
      pair,
      rulesFingerprint: file.setup.rulesFingerprint,
    });
    expect(file.meta).toEqual({
      id: 'fixture-replay',
      name: 'Fixture replay',
      createdAt: '2027-01-02T12:00:00.000Z',
      source: 'streetbusters',
    });
    expect(file.inputs.length).toBe(recorder.tick);
    expect(file.inputs.length).toBeGreaterThan(120);
    expect(file.inputs.every((tuple) => tuple.length === 5)).toBe(true);
    const actions = file.actions.map((entry) => entry.kind);
    expect(actions.slice(0, 5)).toEqual(['equip', 'select', 'place', 'buyTank', 'clearInput']);
    expect(actions).toContain('skip');
    expect(actions).toContain('useTank');
    expect(actions).toContain('upgrade');
    expect(
      file.actions.every((entry, index) => index === 0 || entry.at >= file.actions[index - 1].at),
    ).toBe(true);
    const upgradeAction = file.actions.find((entry) => entry.kind === 'upgrade')!;
    expect(upgradeAction.at).toBeGreaterThan(60);
    expect(file.snapshots.length).toBeGreaterThanOrEqual(3);
    expect(file.snapshots[0].tick).toBe(0);
    expect(file.snapshots[1].tick).toBe(60);
    expect(file.snapshots.at(-1)!.tick).toBe(file.inputs.length);
    expect(file.events.some((event) => event.kind === 'build')).toBe(true);
    expect(file.events.some((event) => event.kind === 'waveStart')).toBe(true);
    expect(file.events.some((event) => event.kind === 'waveEnd')).toBe(true);
    expect(file.events.some((event) => event.kind === 'upgradeOffer')).toBe(true);
    expect(file.events.some((event) => event.kind === 'upgrade')).toBe(true);
    expect(file.summary.tick).toBe(file.inputs.length);
    expect(file.summary.actions).toBe(file.actions.length);
    expect(file.summary.complete).toBe(false);
    expect(file.summary.outcome).toBe('incomplete');
    expect(file.summary.digest).toBe(stateDigest(game, recorder.tick));
    expect(file.summary.score.total).toBe(game.score.total);
    expect(file.summary.wavesCompleted).toBe(game.completed);
    expect(file.summary.kills).toBe(game.disabled);
  });

  test('serializes compactly and validates on parse', () => {
    const { file } = recordScriptedRun();
    const text = serializeReplay(file);
    const parsed = parseReplay(text);
    expect(parsed).toEqual(file);
    expect(serializeReplay(parsed)).toBe(text);
    expect(text.length).toBeLessThan(file.inputs.length * 60);
    expect(JSON.parse(text).inputs[0]).toHaveLength(5);
  });

  test('replays from scratch to identical snapshots, events, summary and state digest', () => {
    const { game, recorder, file } = recordScriptedRun();
    const parsed = parseReplay(serializeReplay(file));
    const analysis = analyzeReplay(parsed);
    expect(analysis.snapshots).toEqual(parsed.snapshots);
    expect(analysis.events).toEqual(parsed.events);
    expect(analysis.summary).toEqual(parsed.summary);
    expect(analysis.tick).toBe(parsed.inputs.length);
    expect(stateDigest(analysis.game, analysis.tick)).toBe(parsed.summary.digest);
    expect(analysis.summary.digest).toBe(stateDigest(game, recorder.tick));
    expect(analysis.game.phase).toBe(game.phase);
    expect(analysis.game.player).toEqual(game.player);
    expect(analysis.game.enemies).toEqual(game.enemies);
  });

  test('seek, step and backwards scrubbing match sequential playback exactly', () => {
    const { file } = recordScriptedRun();
    const parsed = parseReplay(serializeReplay(file));
    const total = parsed.inputs.length;
    const checkpoints = [0, 1, 37, 60, 120, Math.floor(total / 2), total - 1, total];

    const sequential = new ReplaySession(parsed);
    const hashes: string[] = [];
    const snaps: ReplaySnapshot[] = [];
    for (let tick = 0; tick <= total; tick++) {
      if (checkpoints.includes(tick)) {
        hashes.push(stateDigest(sequential.game, tick));
        snaps.push(sequential.currentSnapshot());
      }
      if (tick < total) sequential.stepOne();
    }

    for (const [index, tick] of checkpoints.entries()) {
      const direct = new ReplaySession(parsed);
      direct.seek(tick);
      expect(direct.tick).toBe(tick);
      expect(stateDigest(direct.game, tick)).toBe(hashes[index]);
      expect(direct.currentSnapshot()).toEqual(snaps[index]);
      const recorded = parsed.snapshots.find((snapshot) => snapshot.tick === tick);
      if (recorded) expect(direct.currentSnapshot()).toEqual(recorded);
      expect(direct.currentSummary().digest).toBe(hashes[index]);
    }

    const scrub = new ReplaySession(parsed);
    scrub.seek(total);
    expect(scrub.ended).toBe(true);
    expect(scrub.currentSummary()).toEqual(parsed.summary);
    scrub.seek(37);
    expect(scrub.tick).toBe(37);
    expect(stateDigest(scrub.game, 37)).toBe(hashes[checkpoints.indexOf(37)]);
    scrub.seek(total);
    expect(stateDigest(scrub.game, total)).toBe(hashes.at(-1)!);
  });

  test('rejects corrupt and unsupported replay files', () => {
    const { file } = recordScriptedRun();
    const base = JSON.parse(serializeReplay(file)) as Record<string, any>;
    const clone = () => structuredClone(base);
    const bad = (mutate: (draft: Record<string, any>) => void) => {
      const draft = clone();
      mutate(draft);
      expect(() => parseReplay(JSON.stringify(draft))).toThrow(ReplayError);
    };

    expect(() => parseReplay('{nope')).toThrow(/invalid JSON/);
    bad((d) => (d.format = 'other'));
    bad((d) => (d.version = 2));
    bad((d) => (d.engine = 99));
    bad((d) => (d.setup.rulesFingerprint = 'deadbeef'));
    bad((d) => (d.setup.seed = 1.5));
    bad((d) => (d.setup.pair.slots = ['narrow', 'narrow']));
    bad((d) => (d.setup.pair.mutators = ['standard', 'bank']));
    bad((d) => d.inputs.push([0, 0, 0, 0]));
    bad((d) => (d.inputs[0][4] = 64));
    bad((d) => (d.inputs[0][0] = 'x'));
    bad((d) => d.actions.push({ at: 0, kind: 'fly' }));
    bad((d) => (d.actions[0].at = d.inputs.length + 1));
    bad((d) => {
      const first = d.actions[0].at;
      d.actions[0].at = first + 1;
      d.actions.reverse();
    });
    bad((d) => d.actions.push({ at: 0, kind: 'select', build: 'castle' }));
    bad((d) => (d.summary.tick = d.inputs.length - 1));
    bad((d) => (d.summary.actions = d.actions.length + 1));
    bad((d) => (d.snapshots[0].tick = 1));
    bad((d) => d.snapshots.pop());
    bad((d) => (d.events[0].kind = 'nothing'));
    bad((d) => (d.extra = true));
    expect(() => parseReplay('{"__proto__":{"polluted":true},"format":"streetbusters-replay"}')).toThrow(
      ReplayError,
    );
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  test('replaying a tampered action order or rejected action fails cleanly', () => {
    const { file } = recordScriptedRun();
    const parsed = parseReplay(serializeReplay(file));
    const draft = structuredClone(parsed);
    const selectIndex = draft.actions.findIndex((entry) => entry.kind === 'select');
    draft.actions.splice(selectIndex, 1);
    draft.summary.actions = draft.actions.length;
    const mutated = parseReplay(JSON.stringify(draft));
    expect(() => new ReplaySession(mutated)).toThrow(ReplayError);
  });

  test('input and action ordering stays attached to step boundaries', () => {
    const game = new Game(true, 0x12345678, false, 3, 'campaign', { variationSeed: 0x9abcdef0 });
    game.equip(pair);
    const recorder = new ReplayRecorder(game, pair, {
      id: 'order',
      name: 'Order',
      createdAt: '2027-01-02T00:00:00.000Z',
    });
    const step = (input: Input) => {
      recorder.beforeStep(input);
      game.step(STEP, input);
      recorder.afterStep(game);
    };
    step(idle);
    step(fixedInput({ x: 1, spray: true }));
    game.select('barrier');
    recorder.recordAction(game, { kind: 'select', build: 'barrier' });
    step(fixedInput({ pulse: true, glide: true }));
    game.skip();
    recorder.recordAction(game, { kind: 'skip' });
    step(idle);
    const file = recorder.toFile(game);
    expect(file.actions.map((entry) => [entry.at, entry.kind])).toEqual([
      [2, 'select'],
      [3, 'skip'],
    ]);
    const session = new ReplaySession(file);
    const decoded = session.currentSnapshot();
    expect(decoded.tick).toBe(0);
    session.seek(2);
    expect(session.game.build).toBe('barrier');
    expect(session.game.phase).toBe('prep');
    session.seek(3);
    expect(session.game.phase).toBe('combat');
    expect(session.tick).toBe(3);
  });

  test('build-specific replay actions apply at recorded boundaries', () => {
    const game = new Game(true, 0x12345678, false, 3, 'campaign', { variationSeed: 0x9abcdef0 });
    game.equip(pair);
    const recorder = new ReplayRecorder(game, pair, {
      id: 'actions',
      name: 'Actions',
      createdAt: '2027-01-02T00:00:00.000Z',
    });
    game.select('barrier');
    recorder.recordAction(game, { kind: 'select', build: 'barrier' });
    const site = freeSite(game);
    expect(game.place(site, false)).toBe(true);
    const placed = game.deployables.at(-1)!;
    recorder.recordAction(game, { kind: 'place', build: 'barrier', x: placed.x, z: placed.z });
    expect(BUILD.barrier.cost).toBeGreaterThan(0);
    const file = recorder.toFile(game);
    const replay = analyzeReplay(parseReplay(serializeReplay(file)));
    expect(replay.game.deployables.map((item) => [item.kind, item.x, item.z])).toEqual([
      ['barrier', placed.x, placed.z],
    ]);
    expect(replay.events.map((event) => event.kind)).toContain('build');
  });
});
