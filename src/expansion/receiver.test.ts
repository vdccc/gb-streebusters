import { expect, test } from 'bun:test';
import { Game } from '../game';
import type { Point } from '../model';
import { applyEdits } from '../rules';
import { makeMap } from '../world';
import { applyHit } from './effects';
import { Receiver } from './receiver';
import { HEADER, VALVES, ValveBank, type ValveId } from './valves';

const apron = { x: 0.5, z: 10.5 };
const west = VALVES[1];
const exit = { x: west.x, z: west.z + 2 };

function duel(short = false) {
  const game = new Game(short);
  game.wave = 19;
  game.map = makeMap('spillway');
  game.player.water = 0;
  const valves = new ValveBank();
  valves.divert(1, 120);
  const boss = new Receiver(game, valves);
  function run(ticks: number, position: Point) {
    for (let i = 0; i < ticks; i++) {
      boss.beforeMove();
      game.player.x = position.x;
      game.player.z = position.z;
      boss.step();
    }
  }
  return { boss, valves, game, run, player: game.player, lots: game.map.objectives };
}

test('dry west return locks before movement and accepts exactly 120 close Needle contacts', () => {
  const { boss, run, player, valves, lots } = duel();
  const face = boss.couplings[1];
  expect(face.x).toBeCloseTo(HEADER.x - 1.65);
  expect(face.z).toBe(HEADER.z);
  expect(face.radius).toBe(0.65);
  expect(valves.pads[0].diverted).toBe(0);
  const hp = lots.map((lot) => lot.hp);
  run(126, apron);
  run(24, west);
  expect(boss.phase).toBe('track');
  run(60, exit);
  expect(boss.phase).toBe('lock');
  expect(boss.heading).toEqual({ x: -1, z: 0 });
  expect(boss.candidate).toBe(2);
  run(1, exit);
  expect(boss.routed).toBe(2);
  expect(boss.length).toBe(7);
  expect(valves.pads[1].primed).toBe(false);
  run(41, exit);
  expect(boss.phase).toBe('return');
  expect(boss.damage(face, 100)).toBe(0);

  const hit = () =>
    applyHit(
      {
        kind: 'coupling',
        id: 2,
        poolId: 2,
        owner: face,
        geometry: face,
        damage: (amount) => boss.damage(face, amount),
      },
      { amount: (33 * 1.1) / 60, source: 'needle', direct: true },
    );
  for (let i = 0; i < 119; i++) {
    run(1, exit);
    hit();
  }
  expect(boss.ageTicks).toBe(371);
  expect(face.hp).toBeCloseTo(0.605);
  run(1, exit);
  expect(hit().killed).toBe(true);
  expect(boss.active).toBeUndefined();
  expect(boss.damage(face, 1)).toBe(0);
  expect(boss.remaining).toBe(90);
  expect(player.water).toBe(0);
  expect(lots.map((lot) => lot.hp)).toEqual(hp);
  run(90, exit);
  expect(boss.phase).toBe('exposed');
  run(90, exit);
  expect(boss.phase).toBe('recovery');
  expect(boss.ageTicks).toBe(552);
});

const orders: ValveId[][] = [
  [1, 2, 3],
  [1, 3, 2],
  [2, 1, 3],
  [2, 3, 1],
  [3, 1, 2],
  [3, 2, 1],
];
for (const short of [false, true]) {
  for (const order of orders) {
    test(`break ${order.join(' → ')} with unchanged deadlines (short=${short})`, () => {
      const { boss, valves, run, player } = duel(short);
      for (let i = 0; i < order.length; i++) {
        if (i) {
          run(299, apron);
          expect(boss.ageTicks).toBe(552 * i + 120 * (i - 1));
          run(72, apron);
          expect(boss.phase).toBe('warn');
          expect(boss.relief).toBe(order[0]);
          run(48, apron);
        }
        const id = order[i];
        run(150, VALVES[id - 1]);
        run(103, apron);
        const face = boss.couplings[id - 1];
        expect(boss.active).toBe(face);
        expect(boss.damage(boss.couplings[id % 3], 500)).toBe(0);
        expect(boss.damage(face, 500)).toBeCloseTo(72.6);
        expect(valves.pads[id - 1].broken).toBe(true);
        expect(boss.done).toBe(i === 2);
        expect(boss.active).toBeUndefined();
      }
      const age = boss.ageTicks;
      run(500, west);
      expect(boss.ageTicks).toBe(age);
      expect(boss.breakOrder).toEqual(order);
      expect(player.hp).toBe(100);
    });
  }
}

test('exposure includes its last tick, closes through recovery and remembers partial damage', () => {
  const { boss, run } = duel();
  run(150, west);
  run(312, exit);
  const face = boss.couplings[1];
  expect(boss.active).toBe(face);
  expect(boss.damage(face, 12)).toBe(12);
  run(1, exit);
  expect(boss.damage(face, 80)).toBe(0);
  run(89, exit);
  run(150, west);
  run(103, exit);
  expect(boss.active?.hp).toBeCloseTo(60.6);
});

test('a held prime routes once and hurts; a routed strip stops at the far pad edge', () => {
  const { boss, run, player, valves } = duel();
  run(211, west);
  expect(player.hp).toBe(100);
  expect(boss.routed).toBe(2);
  run(1, west);
  expect(player.hp).toBe(84);
  run(10, west);
  expect(player.hp).toBe(84);
  expect(boss.routed).toBe(2);
  run(540, west);
  expect(valves.pads[1].spent).toBe(true);
  expect(boss.candidate).toBeUndefined();
  run(1, west);
  expect(boss.routed).toBeUndefined();

  const beyond = duel();
  beyond.run(150, west);
  beyond.run(72, { x: west.x - 1.01, z: west.z });
  expect(beyond.player.hp).toBe(100);
});

test('late entry into a locked one-tile half-width strip is hit during discharge', () => {
  const { run, player } = duel();
  run(150, west);
  run(71, { x: west.x, z: west.z + 1.01 });
  expect(player.hp).toBe(100);
  run(1, { x: west.x, z: west.z + 1 });
  expect(player.hp).toBe(84);
});

test.each([90, 91])('sample at off-tick %i even if a different pad is full', (off) => {
  const { boss, valves, run } = duel();
  run(211 - off, west);
  run(off - 61, { x: west.x - 2, z: west.z });
  run(61, VALVES[0]);
  expect(boss.routed).toBe(off === 90 ? 2 : undefined);
  expect(valves.pads[0].primed).toBe(true);
});

test('late prime cannot rescue a miss or spend a charge after the sample', () => {
  const { boss, run, valves } = duel();
  run(149, apron);
  run(1, west);
  run(38, exit);
  run(34, west);
  expect(boss.routed).toBeUndefined();
  expect(valves.pads[1].primed).toBe(true);
  run(1, exit);
  expect(boss.phase).toBe('bypass');
});

test('baffle clips forecast and lock, but bypass still charges the original tied lot once', () => {
  const { boss, run, player, lots } = duel();
  for (const lot of lots) lot.hp = 80;
  run(150, apron);
  expect(boss.length).toBe(5.5);
  expect(boss.propertyIndex).toBe(0);
  lots[1].hp = 99;
  run(161, apron);
  expect(boss.phase).toBe('bypass');
  expect(boss.length).toBe(5.5);
  expect(player.hp).toBe(100);
  expect(lots[0].hp).toBe(80);
  run(1, apron);
  expect(lots[0].hp).toBe(75);
  run(91, apron);
  expect(lots[0].hp).toBe(75);
  expect(boss.propertyIndex).toBe(1);
  lots[1].hp = 0;
  run(311, apron);
  expect(lots.map((lot) => lot.hp)).toEqual([75, 0, 80]);
});

test('relief strikes the spent floor disk once and alternates by break order after misses', () => {
  const { boss, run, player } = duel();
  for (const id of [3, 1]) {
    run(150, VALVES[id - 1]);
    run(103, apron);
    boss.damage(boss.active!, 100);
    run(299, apron);
    run(72, apron);
    expect(boss.relief).toBe(3);
    run(12, id === 1 ? { x: 8.5, z: 0.5 } : apron);
    run(36, apron);
  }
  expect(player.hp).toBe(90);
  run(402, apron);
  run(72, apron);
  expect(boss.relief).toBe(1);
  run(48 + 402 + 1, apron);
  expect(boss.relief).toBe(3);
});

test('a tuning edit cannot move an announced lock; next intake latches the new schedule', () => {
  const { game, boss, run } = duel();
  run(100, apron);
  game.rules = applyEdits(game.rules, [{ kind: 'number', key: 'boss.receiver.lock', value: 30 }]);
  run(110, apron);
  expect(boss.phase).toBe('lock');
  run(192 + 181, apron);
  expect(boss.phase).toBe('discharge');
});

test('a short discharge cannot spend an unreachable prime or expose its hatch', () => {
  const { game, boss, run, valves } = duel();
  game.rules = applyEdits(game.rules, [{ kind: 'number', key: 'boss.receiver.discharge', value: 1 }]);
  run(210, west);
  expect(boss.candidate).toBeUndefined();
  expect(boss.length).toBeLessThan(HEADER.x - west.x - 1);
  run(2, west);
  expect(valves.pads[1].primed).toBe(true);
  expect(boss.phase).toBe('bypass');
  expect(game.player.hp).toBe(100);
});
