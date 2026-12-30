import { expect, test } from 'bun:test';
import { Game } from '../game';
import { fixture } from '../polygon/fixtures';
import { Exchange } from './exchange';
import { Lockworks } from './lockworks';
import { Spillway } from './spillway';
import type { IntentLock } from './intents';

function dry(x: number, z: number) {
  const game = new Game(true, 41, false, 1, 'campaign', { trial: true });
  game.configureTrial(fixture('F1'));
  Object.assign(game.player, { x, z, water: 0, pulseCooldown: 5 });
  return game;
}

function strike(x: number, z: number, end: number): IntentLock {
  const center = { x, z };
  return {
    actorId: 7,
    kind: 'A06',
    strike: 8,
    end,
    strips: [{ from: center, to: center, radius: 0.05 }],
  };
}

test('hold the dry exit through a future freight crossing, including the return leg', () => {
  const game = dry(0, 0);
  const freight = (game.machinery = new Exchange());
  const { warn, travel, dwell } = game.rules.hazard.exchange;
  for (const direction of [1, -1] as const) {
    freight.step(game);
    expect(freight.direction).toBe(direction);
    expect(game.combat.reserve(strike(0, 0, warn + travel / 2))).toBe(false);
    expect(game.combat.reserve(strike(0, 0, warn))).toBe(true);
    game.combat.release(7);
    for (let i = 1; i < warn + travel + dwell; i++) freight.step(game);
  }
});

test('a locked discharge blocks a short dry sidestep but a long warning permits escape', () => {
  const game = dry(4.5, 0.5);
  const header = (game.machinery = new Spillway());
  do {
    header.beforeMove(game);
    header.step(game);
  } while (header.phase !== 'locked');
  const lock = strike(4.5, 0.5, header.remaining + 2);
  expect(game.combat.reserve(lock)).toBe(false);
  expect(game.combat.reserve({ ...lock, strike: header.remaining - 1 })).toBe(true);
  expect(header.phase).toBe('locked');
});

test('the alternating current carries every near exit into an already scheduled strike', () => {
  const game = dry(3, -3);
  const canal = (game.machinery = new Lockworks());
  const lock = strike(3, -3, 100);
  lock.strips = [...lock.strips, { from: { x: 4, z: -4 }, to: { x: 4, z: -2 }, radius: 0.1 }];
  for (let i = 0; i < game.rules.hazard.lockworks.warning; i++) canal.step(game);
  expect(game.combat.reserve(lock)).toBe(false);
  canal.reset();
  expect(game.combat.reserve(lock)).toBe(true);
});
