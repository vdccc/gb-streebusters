import { expect, test } from 'bun:test';
import { Fight } from './fight';
import { JET_SPEED } from './flight';
import { Game, STEP } from './game';
import { ScrapStreak } from './streak';

const idle = { x: 0, z: 0, aim: { x: 0.5, z: 12.5 }, spray: false, refill: false, burst: false };

test('streak milestones pay score, cap each bonus and retain a longest chain after expiry', () => {
  const streak = new ScrapStreak();
  streak.add();
  streak.step(2.2);
  streak.add();
  expect(streak.bonus).toBe(0);
  expect(streak.badge).toBeNull();
  streak.add();
  expect(streak.badge).toBe('CHAIN REACTION');
  expect(streak.bonus).toBe(6);
  while (streak.count < 16) streak.add();
  expect(streak.badge).toBe('OVERPRESSURE');
  const bank = streak.bonus;
  streak.add();
  expect(streak.bonus - bank).toBe(24);
  streak.step(2.4);
  expect(streak.count).toBe(0);
  expect(streak.best).toBe(17);
  expect(streak.bonus).toBe(bank + 24);
});

test('hose multikills count as a streak; unattended side gear does not', () => {
  const game = new Game(true, 3, false);
  const fight = new Fight(game);
  const controls = { ...idle, pulse: false };
  game.skip();
  Object.assign(game.player, { x: 0.5, z: 5.5, aim: controls.aim });
  fight.begin(11);
  for (let i = 0; i < 120 && !fight.enemies.length; i++) fight.step(STEP, controls);
  const template = fight.enemies[0];
  expect(template).toBeDefined();
  fight.clear();
  for (let i = 0; i < 3; i++) fight.enemies.push({ ...template, id: i + 100, x: i - 0.5, z: 7, hp: 8 });
  fight.step(STEP, { ...controls, burst: true });
  expect(fight.enemies).toHaveLength(3);
  expect(game.streak.count).toBe(0);
  const lastArrival = Math.ceil(Math.hypot(1, 1.5) / (JET_SPEED * STEP));
  for (let tick = 1; tick < lastArrival; tick++) fight.step(STEP, controls);
  expect(fight.enemies).toHaveLength(0);
  expect(game.streak.count).toBe(3);
  expect(game.score.chain).toBe(6);
  const fourth = { ...template, id: 104, x: 0.5, z: 6.5, hp: 8 };
  fight.enemies.push(fourth);
  fight.sideHit(fourth, 15);
  fight.step(STEP, controls);
  expect(fight.enemies).toHaveLength(0);
  expect(game.streak.count).toBe(3);
  expect(game.score.chain).toBe(6);
  expect(game.disabled).toBe(4);
});
