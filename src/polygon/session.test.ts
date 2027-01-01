import { expect, test } from 'bun:test';
import { STEP } from '../game';
import type { Input } from '../model';
import { readPair } from '../nozzle-pair';
import { DEFAULT_RULES } from '../rules';
import { makeMap } from '../world';
import type { SpawnSpec, TrialSpec } from './scenario';
import { TrialSession } from './session';
import { Tape } from './tape';

const aim = { x: 0.5, z: -3.5 };
const idle: Input = { x: 0, z: 0, aim, spray: false, pulse: false, burst: false };
const firing = { ...idle, spray: true };
const target: SpawnSpec = {
  id: 'plate',
  kind: 'clerk',
  variant: 'normal',
  controller: 'fixed',
  position: aim,
  facing: 0,
  tick: 0,
  count: 1,
  spacing: 0,
  hp: 100000,
};

function street(overrides: Partial<TrialSpec> = {}): TrialSpec {
  const terrain = makeMap('croatia');
  terrain.objectives = [];
  terrain.taps = [];
  for (const tile of terrain.tiles) {
    tile.solid = false;
    tile.wet = tile.dirt = 0;
  }
  return {
    version: 1,
    build: 'test',
    rulesFingerprint: 'stock',
    fixture: 'F1',
    variant: 'empty',
    start: 'campaign',
    route: 1,
    wave: 1,
    short: false,
    seed: 41,
    variationSeed: 42,
    phase: 'combat',
    terminal: 'horizon',
    horizon: 1800,
    director: 'fixed',
    control: 'scripted',
    sandbox: false,
    terrain,
    props: [],
    spawns: [],
    setup: [],
    edits: [],
    player: {
      position: { x: 0.5, z: 0.5 },
      aim,
      velocity: { x: 0, z: 0 },
      hp: 100,
      water: 300,
      tank: 300,
      pulseCooldown: 0,
      burstCooldown: 0,
      dashCooldown: 0,
    },
    pair: readPair(null),
    kit: [],
    upgrades: {},
    deployables: [],
    salvage: [],
    points: 0,
    reserves: 0,
    pressure: 0,
    ...overrides,
  };
}

test('Polygon can swap to each fitting excluded from the garage', () => {
  for (const id of ['W07', 'W09', 'W10', 'W11', 'W12'] as const) {
    const pair = readPair({ slots: ['narrow', id] });
    const session = new TrialSession(street({ pair }));
    session.action({ kind: 'swap', slot: 1 });
    expect(session.game.player.nozzle).toBe(id);
  }
});

test('paused time has no debt; quarter speed and single steps share one hard cutoff', () => {
  const session = new TrialSession(street({ horizon: 3 }));
  expect(session.play(10, () => idle)).toBe(0);
  expect(session.advance(idle)).toBe(true);
  session.speed = 0.25;
  session.action({ kind: 'resume' });
  expect(session.play(3 * STEP, () => idle)).toBe(0);
  expect(session.play(STEP, () => idle)).toBe(1);
  expect(session.play(1, () => idle)).toBe(1);
  expect(session.reason).toBe('horizon');
  expect(session.game.enemies).toEqual([]);
  expect(session.advance(firing)).toBe(false);
  expect(session.game.player.water).toBe(300);
  expect(session.combatTick).toBe(3);
});

test('a blocked ramp freezes the entire due batch and preserves the rejected opportunity', () => {
  const first = { ...target, tick: 1 };
  const second = { ...first, id: 'blocked', position: { x: 0.5, z: 0.5 } };
  const session = new TrialSession(street({ terminal: 'clear', spawns: [first, second] }));
  session.action({ kind: 'resume' });
  expect(session.play(3 * STEP, () => idle)).toBe(1);
  expect(session.conflict).toMatchObject({ tick: 1, id: 'blocked' });
  expect(session.paused).toBe(true);
  expect(session.game.enemies).toEqual([]);
  expect(session.ledger.events.at(-1)).toMatchObject({ targetId: 'blocked', result: 'rejected' });
  session.game.player.x += 2;
  session.action({ kind: 'resume' });
  expect(session.advance(idle)).toBe(true);
  expect(session.game.enemies.map((u) => u.fixture?.id)).toEqual(['plate', 'blocked']);
});

test('scheduled arrivals, slot switches and damage replay exactly after replacing all state', () => {
  const session = new TrialSession(street({ spawns: [{ ...target, tick: 3 }] }));
  session.action({ kind: 'swap', slot: 1 });
  session.advance(idle);
  session.action({ kind: 'swap', slot: 0 });
  for (let i = 0; i < 30; i++) session.advance(firing);
  const original = session.game;
  const events = session.ledger.events;
  expect(original.enemies[0].hp).toBeLessThan(100000);
  const entries = session.tape.entries;
  session.replay(entries);
  expect(session.game).not.toBe(original);
  expect(session.game.player.water).toBe(300);
  for (let i = 0; i < 31; i++) expect(session.advance(idle)).toBe(true);
  expect(session.cursor).toBe(entries.length);
  expect(session.game.enemies[0].hp).toBe(original.enemies[0].hp);
  expect(session.game.player.water).toBe(original.player.water);
  expect(session.ledger.events).toEqual(events);
});

test('invalid replacement and edit batches preserve the current fight and shipped rules', () => {
  const spec = street({ spawns: [target] });
  const session = new TrialSession(spec);
  const game = session.game;
  const damage = { kind: 'number', key: 'nozzle.narrow.damage', value: 0 } as const;
  expect(() => session.reset({ ...spec, setup: [{ kind: 'bottle' }] })).toThrow('setup[0]');
  expect(session.game).toBe(game);
  expect(() =>
    session.action({
      kind: 'edit',
      edits: [damage, { kind: 'number', key: 'player.mech.tank', value: 400 }],
    }),
  ).toThrow('reset required');
  expect(game.rules).toBe(DEFAULT_RULES);
  session.action({ kind: 'edit', edits: [damage] });
  for (let i = 0; i < 30; i++) session.advance(firing);
  expect(game.enemies[0].hp).toBe(100000);
  expect(game.player.water).toBeLessThan(300);
  session.reset();
  expect(session.game.rules.nozzle.narrow.damage).toBeGreaterThan(0);
  expect(session.game.enemies[0].hp).toBe(100000);
});

test('pre-roll leaves a live hose and a fresh measurement clock on every reset', () => {
  const pre = new Tape();
  for (let i = 0; i < 20; i++) pre.step({ phase: 'combat', combatTick: i }, firing);
  const session = new TrialSession(street({ spawns: [target], horizon: 1 }), {
    warmup: { entries: pre.entries, ready: (game) => game.enemies[0].hp < 100000 },
  });
  const hp = session.game.enemies[0].hp;
  expect(session.combatTick).toBe(0);
  session.advance(firing);
  expect(session.game.enemies[0].hp).toBeLessThan(hp);
  expect(session.reason).toBe('horizon');
  expect(session.ledger.events.some((e) => e.tick === 0 && e.kind === 'impact')).toBe(true);
  session.reset();
  expect(session.game.enemies[0].hp).toBe(hp);
  expect(session.ledger.events).toEqual([]);
});

test('prep never runs the combat schedule; clear waits for the last measured kill', () => {
  const session = new TrialSession(
    street({
      phase: 'prep',
      terminal: 'clear',
      spawns: [{ ...target, tick: 2, hp: 1 }],
    }),
  );
  session.advance(idle);
  expect(session.combatTick).toBe(0);
  expect(session.action({ kind: 'skip' })).toBe(true);
  for (let i = 0; i < 30 && !session.reason; i++) session.advance(firing);
  expect(session.reason).toBe('clear');
  expect(session.combatTick).toBeGreaterThan(2);
  expect(session.game.disabled).toBe(1);
});
