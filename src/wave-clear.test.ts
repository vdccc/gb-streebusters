import { expect, test } from 'bun:test';
import { idle } from '../scripts/qa-drive';
import { DROP_COUNT, DROP_WARNING } from './airdrop';
import { Game, STEP } from './game';

test.each([
  { short: true, roster: 40 },
  { short: false, roster: 140 },
])(
  'a fast clear counts every scheduled ship, not the remaining timer (short: $short)',
  ({ short, roster }) => {
    const game = new Game(short, 19);
    game.skip();
    const limit = game.timer;
    let elapsed = 0;
    let longestGap = 0;
    let lastLanding = 0;
    for (; elapsed < limit && game.phase === 'combat'; elapsed += STEP) {
      for (const unit of game.enemies) unit.hp = 0;
      game.step(STEP, idle);
      if (game.enemies.length) {
        longestGap = Math.max(longestGap, elapsed - lastLanding);
        lastLanding = elapsed;
      }
    }
    expect(game.phase).toBe('upgrade');
    expect(game.disabled).toBe(roster);
    expect(game.completed).toBe(1);
    expect(game.events.filter((e) => e.kind === 'shutdown')).toHaveLength(roster);
    expect(elapsed).toBeLessThan(limit - 1);
    // Only the normal approach and ramp animation, not an idle convoy delay.
    expect(longestGap).toBeLessThan(3.5);
    expect(elapsed - lastLanding).toBeCloseTo(2 * STEP);
    expect(game.landings).toHaveLength(0);
    expect(game.airdrops).toHaveLength(0);
  },
);

test('finish a committed flyover, but never wait for the next one', () => {
  const game = new Game(true, 21);
  game.wave = 2;
  game.skip();
  for (let i = 0; i < 5 / STEP && !game.airdrops.length; i++) game.step(STEP, idle);
  expect(game.airdrops).toHaveLength(1);
  const warning = game.timer;
  let waitedForDrop = false;
  for (let i = 0; i < (DROP_WARNING + 0.1) / STEP && game.airdrops.length; i++) {
    for (const unit of game.enemies) unit.hp = 0;
    game.step(STEP, idle);
    if (!game.enemies.length && game.airdrops.length) waitedForDrop = true;
  }
  expect(waitedForDrop).toBe(true);
  expect(warning - game.timer).toBeCloseTo(DROP_WARNING);
  expect(game.phase).toBe('combat');
  expect(game.enemies.filter((unit) => unit.airdropped)).toHaveLength(DROP_COUNT);
  for (const unit of game.enemies) unit.hp = 0;
  game.step(STEP, idle);
  expect(game.phase).toBe('upgrade');
  expect(game.events.filter((e) => e.kind === 'flyover')).toHaveLength(1);
  expect(game.events.filter((e) => e.kind === 'airdrop')).toHaveLength(1);
});

function lastPack() {
  const game = new Game(true, 19);
  game.skip();
  for (let i = 0; i < 7 / STEP && game.enemies.length < 40; i++) game.step(STEP, idle);
  expect(game.enemies).toHaveLength(40);
  for (const unit of game.enemies) unit.hp = 0;
  return game;
}

test('the last Pulse kill opens the report without waiting for empty hulls to leave', () => {
  const game = lastPack();
  expect(game.landings.some((v) => v.phase === 'depart')).toBe(true);
  Object.assign(game.enemies[0], { hp: 1, x: game.player.x + 0.8, z: game.player.z });
  game.step(STEP, { ...idle, pulse: true });
  expect(game.disabled).toBe(40);
  expect(game.phase).toBe('upgrade');
});

test('the last Bell kills settle once, with the earned pick banked past the wave report', () => {
  const game = lastPack();
  game.survivors.rank.ring = 1;
  game.survivors.xp = game.survivors.goal;
  for (const dx of [-1, 1]) {
    Object.assign(game.enemies[dx + 1], { hp: 1, x: game.player.x + dx, z: game.player.z });
  }
  game.step(STEP, idle);
  expect(game.disabled).toBe(40);
  expect(game.phase).toBe('upgrade');
  expect(game.completed).toBe(1);
  expect(game.survivors.pending).toBe(1);
  expect(game.survivors.choices).toHaveLength(0);
  expect(game.openFieldDraft()).toBe(false);
  expect(game.buyUpgrade(game.choices[0])).toBe(true);
  expect(game.openFieldDraft()).toBe(true);
  expect(game.chooseFieldCard(game.survivors.choices[0])).toBe(true);
  expect(game.phase).toBe('prep');
  expect(game.survivors.pending).toBe(0);
  expect(game.completed).toBe(1);
  expect(game.events.filter((e) => e.kind === 'shutdown')).toHaveLength(40);
});

test('a simultaneous loss still beats the last kill', () => {
  const game = lastPack();
  game.player.hp = 0;
  game.step(STEP, idle);
  expect(game.phase).toBe('defeat');
  expect(game.completed).toBe(0);
});
