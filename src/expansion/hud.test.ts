import { expect, test } from 'bun:test';
import { Game } from '../game';
import { makeMap } from '../world';
import { planDispatch } from './dispatch';
import { approach, receiverAction, threatenedLot } from './hud';
import { Receiver } from './receiver';
import { VALVES, ValveBank } from './valves';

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
  game.map = makeMap('spillway');
  const boss = new Receiver(game, new ValveBank());
  const until = (tick: number) => {
    while (boss.ageTicks < tick) {
      boss.beforeMove();
      boss.step();
    }
  };
  return { game, boss, until };
}

test('Receiver drops the property warning on a real return and closes a broken hatch immediately', () => {
  const { game, boss, until } = duel();
  const west = VALVES[1];
  game.player.x = west.x;
  game.player.z = west.z;
  until(150);
  game.player.z += 2;
  until(151);
  expect(receiverAction(boss)).toBe('Locked 2');
  expect(threatenedLot(boss)).toBe(2);
  until(211);
  expect(threatenedLot(boss)).toBe(-1);
  until(253);
  expect(receiverAction(boss)).toBe('Open hatch 2');
  boss.damage(boss.active!, 100);
  expect(receiverAction(boss)).toBe('Hatch 2 broken');
  until(553);
  expect(receiverAction(boss)).toBe('Leave pad 2');
});

test('bypass highlights the original intake target only until its damage resolves', () => {
  const { game, boss, until } = duel();
  game.player.x = 0.5;
  game.player.z = 8.5;
  until(1);
  game.damageObjective(2, 30);
  until(311);
  expect(receiverAction(boss)).toBe('Bypass');
  expect(threatenedLot(boss)).toBe(2);
  until(312);
  expect(game.map.objectives[2].hp).toBe(135);
  expect(threatenedLot(boss)).toBe(-1);
});
