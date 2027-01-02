import { expect, test } from 'bun:test';
import { Game } from '../game';
import { SpiderCrane } from '../spider-crane';
import { makeMap } from '../world';
import { planDispatch } from './dispatch';
import { approach, receiverAction, threatenedLot } from './hud';

test('preview follows actual trip order even if a manifest changes its first berth', () => {
  const game = new Game(true);
  game.wave = 11;
  const plan = planDispatch({
    wave: 11,
    seed: 41,
    variationSeed: 1,
    short: true,
    route: 1,
    arc: false,
    circuit: false,
    salvage: false,
  });
  const [first, second, ...rest] = plan.trips;
  game.dispatch = { ...plan, trips: [second, first, ...rest] };
  expect([approach(game, 0), approach(game, 1)]).toEqual(['NE', 'W']);
});

function duel() {
  const game = new Game(false);
  game.wave = 19;
  game.map = makeMap('spillway');
  game.phase = 'combat';
  Object.assign(game.player, { x: 0.5, z: 7.5 });
  const boss = new SpiderCrane(game);
  game.receiver = boss;
  const until = (ready: () => boolean) => {
    for (let tick = 0; tick < 2000; tick++) {
      if (ready()) return;
      boss.beforeMove();
      boss.step();
    }
    throw new Error('unreachable');
  };
  return { game, boss, until };
}

test('crane warnings name the attack and highlight the threatened property', () => {
  const { game, boss, until } = duel();
  game.map.objectives.push({
    x: 0.5,
    z: 6.5,
    w: 3,
    d: 3,
    style: 0,
    name: 'Lane house',
    hp: 150,
    capacity: 150,
  });
  until(() => boss.phase === 'ready');
  expect(receiverAction(boss)).toBe('Crane winding up');
  expect(threatenedLot(boss)).toBe(-1);
  until(() => boss.phase === 'straightWarn');
  expect(receiverAction(boss)).toBe('Straight slam windup');
  expect(threatenedLot(boss)).toBe(3);
  until(() => boss.phase === 'exposed');
  expect(receiverAction(boss)).toBe('Cargo winch exposed');
  expect(threatenedLot(boss)).toBe(-1);
  boss.damage(boss.active!, 100);
  expect(receiverAction(boss)).toBe('Staggered');
  expect(threatenedLot(boss)).toBe(-1);
});

test('an exposed core renders as its own weak point while shutters stay closed earlier', () => {
  const { boss, until } = duel();
  for (const id of [1, 2] as const) {
    until(() => boss.active?.id === id);
    boss.damage(boss.active!, 100);
  }
  until(() => boss.active?.id === 3);
  expect(receiverAction(boss)).toBe('Power core exposed');
  boss.damage(boss.active!, 100);
  expect(receiverAction(boss)).toBe('Shutdown');
});
