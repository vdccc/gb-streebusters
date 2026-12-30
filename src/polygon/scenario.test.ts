import { expect, test } from 'bun:test';
import { MAX_ENEMIES } from '../content';
import { Game } from '../game';
import { readPair } from '../nozzle-pair';
import { DEFAULT_RULES } from '../rules';
import { cellAt, makeMap } from '../world';
import {
  expandSpawns,
  SpawnSchedule,
  spawnConflict,
  validateScenario,
  type SpawnSpec,
  type TrialSpec,
} from './scenario';

const seat: SpawnSpec = {
  id: 'front',
  kind: 'clerk',
  variant: 'normal',
  controller: 'ai',
  position: { x: 0.5, z: 2.5 },
  facing: 0,
  tick: 0,
  count: 1,
  spacing: 0,
};

function trial(...spawns: SpawnSpec[]): TrialSpec {
  const terrain = makeMap('croatia');
  return {
    version: 1,
    build: 'test',
    rulesFingerprint: 'default',
    edits: [],
    fixture: 'F2',
    variant: 'line',
    start: 'campaign',
    route: 1,
    wave: 1,
    short: false,
    seed: 41,
    variationSeed: 41,
    terrain,
    props: [],
    spawns,
    phase: 'combat',
    setup: [],
    player: {
      position: terrain.start,
      aim: seat.position,
      velocity: { x: 0, z: 0 },
      hp: 100,
      water: 300,
      tank: 300,
      pulseCooldown: 0,
      burstCooldown: 0,
      dashCooldown: 0,
    },
    kit: [],
    pair: readPair(null),
    upgrades: {},
    deployables: [],
    salvage: [],
    points: 0,
    reserves: 0,
    pressure: 0,
    horizon: 1800,
    terminal: 'horizon',
    director: 'fixed',
    control: 'scripted',
    sandbox: false,
  };
}

test('one ramp emits stable IDs at authored ticks and rejects a collision with a generated ID', () => {
  const group = { ...seat, count: 4, spacing: 30 };
  const spec = trial(group);
  expect(validateScenario(spec)).toEqual([]);
  expect(expandSpawns(spec.spawns).map((s) => [s.id, s.tick])).toEqual([
    ['front', 0],
    ['front:2', 30],
    ['front:3', 60],
    ['front:4', 90],
  ]);
  expect(validateScenario(trial(group, { ...seat, id: 'front:3', tick: 120 }))).toContain(
    'Duplicate id front:3',
  );
  expect(validateScenario({ ...spec, horizon: 90 }).join()).toContain('outside horizon');
  expect(validateScenario(trial({ ...group, count: MAX_ENEMIES + 1 })).join()).toContain('budget');
});

test('rejects non-finite fields, missing dependencies and impossible encounter starts', () => {
  const spec = trial({ ...seat, kind: 'S11', facing: NaN });
  const errors = validateScenario({ ...spec, encounter: 'receiver', pressure: Infinity });
  expect(errors.join()).toContain('pressure');
  expect(errors.join()).toContain('facing');
  expect(errors.join()).toContain('Receiver wave');
  expect(errors.join()).toContain('missing Clerk');
  expect(validateScenario(trial({ ...seat, kind: 'S14' })).join()).toContain('salvage');
  expect(validateScenario(trial({ ...seat, controller: 'approach' })).join()).toContain('waypoints');
});

test('checks whole tuned hulls, not just center tiles, and keeps protected routes open', () => {
  const spec = trial(seat);
  spec.terrain.tiles[cellAt(1.5, 2.5)].solid = true;
  expect(validateScenario(spec)).toEqual([]);
  const enemy = { ...DEFAULT_RULES.enemy, clerk: { ...DEFAULT_RULES.enemy.clerk, radius: 0.6 } };
  expect(validateScenario(spec, spec.terrain, { ...DEFAULT_RULES, enemy })).toContain(
    'front: intersects terrain',
  );
  const tap = spec.terrain.taps[0];
  for (const [x, z] of [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ])
    spec.terrain.tiles[cellAt(tap.x + x, tap.z + z)].solid = true;
  expect(validateScenario(spec)).toContain('Protected tap unreachable');
});

test('simultaneous and pinned hulls cannot overlap, later mobile seats can share a ramp', () => {
  const other = { ...seat, id: 'rear', position: { x: 1.2, z: 2.5 } };
  expect(validateScenario(trial(seat, other))).toContain('rear: overlaps front');
  expect(validateScenario(trial({ ...seat, controller: 'fixed' }, { ...other, tick: 60 }))).toContain(
    'rear: overlaps front',
  );
  expect(validateScenario(trial(seat, { ...other, tick: 60 }))).toEqual([]);
});

test('airdrop seats must be one full courier pack', () => {
  const seats = Array.from(
    { length: 5 },
    (_, i): SpawnSpec => ({
      ...seat,
      id: `drop:${i}`,
      kind: 'courier',
      variant: 'airdrop',
      position: { x: i - 1.5, z: 2.5 },
    }),
  );
  expect(validateScenario(trial(...seats))).toEqual([]);
  expect(validateScenario(trial(...seats.slice(1))).join()).toContain('airdrop');
});

test('a live conflict pauses the whole batch and retry never duplicates the first seat', () => {
  const game = new Game();
  const blocked = { ...seat, id: 'second', position: { x: game.player.x, z: game.player.z } };
  const schedule = new SpawnSchedule([seat, blocked]);
  const conflict = schedule.due(0, game);
  expect(conflict).toEqual({ ok: false, tick: 0, id: 'second', reason: 'overlaps mech' });
  game.player.x += 1;
  expect(schedule.due(0, game)).toBe(conflict);
  schedule.resume();
  expect(schedule.due(0, game)).toEqual({ ok: true, spawns: [seat, blocked] });
  expect(schedule.due(0, game)).toEqual({ ok: true, spawns: [] });
  expect(schedule.pending).toBeFalse();
});

test('live reservations include incoming flights; a close legal placement needs no transport margin', () => {
  const game = new Game();
  const near = { ...seat, position: { x: game.player.x + 0.7, z: game.player.z } };
  expect(spawnConflict(near, game)).toBeUndefined();
  const drop = { id: 1, x: 0, z: 0, remaining: 1, duration: 1, sites: [] };
  const street = {
    blocked: game.blocked,
    player: game.player,
    enemies: game.enemies,
    airdrops: [drop],
    rules: game.rules,
  };
  expect(spawnConflict(near, street, MAX_ENEMIES - 5)).toContain('budget');
  expect(spawnConflict(near, street, MAX_ENEMIES - 6)).toBeUndefined();
});
