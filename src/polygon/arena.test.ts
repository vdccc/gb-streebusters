import { expect, test } from 'bun:test';
import type { Input, Point } from '../model';
import { readPair, type NozzlePair } from '../nozzle-pair';
import { ARENA_RESPAWN_TICKS, arena } from './arena';
import { edit } from './edits';
import { LiveStats } from './live-stats';
import { metrics } from './metrics';
import { validateScenario } from './scenario';
import { TrialSession } from './session';

const idle = (aim: Point): Input => ({
  x: 0,
  z: 0,
  aim: { ...aim },
  spray: false,
  pulse: false,
  burst: false,
});
const firing = (aim: Point): Input => ({ ...idle(aim), spray: true });
const frontAim = { x: 0.5, z: -2.5 };

function live(session: TrialSession) {
  session.action({ kind: 'resume' });
  return session;
}

function killFront(session: TrialSession) {
  for (let i = 0; i < 300; i++) {
    session.advance(firing(frontAim));
    if (!session.game.enemies.some((u) => u.fixture?.id === 'front')) return session.combatTick;
  }
  throw new Error('front dummy survived');
}

test('arena is a valid manual yard with packs of stationary respawning dummies', () => {
  const spec = arena();
  expect(validateScenario(spec)).toEqual([]);
  expect(spec.control).toBe('manual');
  expect(spec.phase).toBe('combat');
  expect(spec.respawn).toBe(ARENA_RESPAWN_TICKS);
  expect(spec.spawns.length).toBeGreaterThanOrEqual(12);
  expect(spec.spawns.every((s) => s.controller === 'dummy')).toBeTrue();
  expect(spec.spawns[0].id).toBe('front');
  expect(spec.spawns[0].position).toEqual(frontAim);
  expect(spec.terrain.taps.some((t) => t.active)).toBeTrue();
});

test('dummies never home or chase the mech and weapon forces do not reset the run', () => {
  const session = live(new TrialSession(arena()));
  const start = new Map(session.game.enemies.map((u) => [u.fixture!.id, { x: u.x, z: u.z }]));
  const player = { x: session.game.player.x, z: session.game.player.z };
  for (let i = 0; i < 90; i++) session.advance(idle(frontAim));
  for (const unit of session.game.enemies) {
    const at = start.get(unit.fixture!.id)!;
    expect(unit.x).toBeCloseTo(at.x, 6);
    expect(unit.z).toBeCloseTo(at.z, 6);
  }
  expect(session.game.player.x).toBe(player.x);
  expect(session.game.player.z).toBe(player.z);
  expect(session.game.player.hp).toBe(100);
});

test('dummy physics and statuses still tick without homing', () => {
  const session = live(new TrialSession(arena()));
  const unit = session.game.enemies.find((u) => u.fixture?.id === 'east-lead')!;
  const seat = { ...unit.fixture!.position };
  unit.wet = 1;
  unit.corrosion = 1.2;
  unit.stun = 0.5;
  unit.vx = 3;
  for (let i = 0; i < 90; i++) session.advance(idle(frontAim));
  expect(unit.x).toBeGreaterThan(seat.x + 0.2);
  expect(unit.z).toBeCloseTo(seat.z, 6);
  expect(Math.hypot(unit.vx, unit.vz)).toBeLessThan(0.05);
  expect(unit.wet).toBeLessThan(1);
  expect(unit.corrosion ?? 0).toBeLessThan(1.2);
  expect(unit.stun ?? 0).toBe(0);
  expect(unit.hp).toBe(unit.capacity);
});

test('a killed dummy respawns with full health and cleared statuses while stats accumulate', () => {
  const session = live(new TrialSession(arena()));
  const game = session.game;
  const ledger = session.ledger;
  const stats = new LiveStats();
  const front = session.game.enemies.find((u) => u.fixture?.id === 'front')!;
  front.wet = 0.8;
  front.corrosion = 2;
  front.stun = 1;
  const deathTick = killFront(session);
  expect(session.game.enemies.some((u) => u.fixture?.id === 'front')).toBeFalse();
  expect(session.game.enemies).toHaveLength(11);
  expect(session.respawns).toBe(0);
  for (let i = 0; i < ARENA_RESPAWN_TICKS + 4; i++) session.advance(idle(frontAim));
  const respawned = session.game.enemies.find((u) => u.fixture?.id === 'front')!;
  expect(respawned).toBeDefined();
  expect(session.respawns).toBe(1);
  expect(session.game.enemies).toHaveLength(12);
  expect(session.combatTick).toBeGreaterThanOrEqual(deathTick + ARENA_RESPAWN_TICKS);
  expect(session.game).toBe(game);
  expect(session.ledger).toBe(ledger);
  expect(respawned.hp).toBe(respawned.capacity);
  expect(respawned.hp).toBeGreaterThan(0);
  expect(respawned.wet).toBe(0);
  expect(respawned.corrosion ?? 0).toBe(0);
  expect(respawned.stun ?? 0).toBe(0);
  expect({ x: respawned.x, z: respawned.z }).toEqual(respawned.fixture!.position);
  const view = stats.read(session);
  expect(view.damage).toBeGreaterThan(0);
  expect(view.hits).toBeGreaterThan(0);
  expect(view.kills).toBeGreaterThanOrEqual(1);
  expect(view.waterSpent).toBeGreaterThan(0);
  expect(view.respawns).toBe(1);
  expect(view.alive).toBe(12);
  expect(metrics(session).effective).toBeGreaterThan(0);
  const before = session.combatTick;
  stats.clear(session);
  const cleared = stats.read(session);
  expect(cleared.damage).toBe(0);
  expect(cleared.kills).toBe(0);
  expect(cleared.respawns).toBe(0);
  expect(cleared.waterSpent).toBe(0);
  expect(cleared.sources).toEqual([]);
  expect(session.combatTick).toBe(before);
  expect(session.game).toBe(game);
  expect(session.game.enemies).toHaveLength(12);
});

test('respawn waits for a free seat instead of leaking or throwing', () => {
  const session = live(new TrialSession(arena()));
  const deathTick = killFront(session);
  const { x, z } = session.game.player;
  Object.assign(session.game.player, frontAim);
  for (let i = 0; i < ARENA_RESPAWN_TICKS + 10; i++) session.advance(idle(frontAim));
  expect(session.game.enemies).toHaveLength(11);
  expect(session.respawns).toBe(0);
  Object.assign(session.game.player, { x, z });
  session.advance(idle(frontAim));
  expect(session.respawns).toBe(1);
  expect(session.game.enemies).toHaveLength(12);
  expect(session.combatTick).toBeGreaterThan(deathTick + ARENA_RESPAWN_TICKS);
});

test('live equip switches nozzle and mutator without resetting clock, position, enemies or stats', () => {
  const session = live(new TrialSession(arena()));
  for (let i = 0; i < 20; i++) session.advance(idle(frontAim));
  killFront(session);
  const game = session.game;
  const tick = session.combatTick;
  const player = { x: game.player.x, z: game.player.z };
  const ids = game.enemies.map((u) => u.id);
  const damage = metrics(session).effective;
  const pair: NozzlePair = {
    slots: ['hammer', 'wide'],
    mutators: ['railgun', 'standard'],
    active: 0,
  };
  expect(session.liveEquip(pair)).toBeTrue();
  expect(session.game).toBe(game);
  expect(session.combatTick).toBe(tick);
  expect(game.player.nozzle).toBe('hammer');
  expect(game.player.mutator).toBe('railgun');
  expect(session.pair).toEqual(pair);
  expect(game.enemies.map((u) => u.id)).toEqual(ids);
  expect({ x: game.player.x, z: game.player.z }).toEqual(player);
  expect(metrics(session).effective).toBe(damage);
  session.advance(idle(frontAim));
  expect(session.combatTick).toBe(tick + 1);
  expect(
    session.liveEquip({ slots: ['hammer', 'hammer'], mutators: ['railgun', 'standard'], active: 0 }),
  ).toBeFalse();
});

test('live weapon tweaks change next shots without restarting the simulation', () => {
  const measure = (damage: number | undefined, atTick: number) => {
    const spec = arena();
    const spawns = spec.spawns.map((s) =>
      s.id === 'front' ? { ...s, hp: 100000, capacity: 100000 } : s,
    );
    const session = live(new TrialSession({ ...spec, spawns, pair: readPair(null) }));
    for (let i = 0; i < atTick; i++) session.advance(idle(frontAim));
    const game = session.game;
    const tick = session.combatTick;
    if (damage !== undefined)
      edit(session, [{ key: 'nozzle.narrow.damage', kind: 'number', value: damage }]);
    expect(session.game).toBe(game);
    expect(session.combatTick).toBe(tick);
    const before = metrics(session).effective;
    for (let i = 0; i < 60; i++) session.advance(firing(frontAim));
    return metrics(session).effective - before;
  };
  const base = measure(undefined, 10);
  const boosted = measure(2, 10);
  expect(base).toBeGreaterThan(0);
  expect(boosted).toBeGreaterThan(base * 1.4);
});
