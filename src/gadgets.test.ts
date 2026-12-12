import { expect, test } from 'bun:test';
import { equippedGadgets } from './gadgets';
import { Game } from './game';

test('new cockpit slots stay empty for construction, civic bonuses, offers and one-shot supplies', () => {
  const game = new Game(true, 13);
  expect(equippedGadgets(game)).toEqual([]);
  Object.assign(game.levels, { sprinkler: 2, barrier: 3, economy: 1, helper: 1, permit: 1 });
  game.select('sprinkler');
  game.skip();
  game.survivors.choices = ['patch', 'ring', 'rotor'];
  expect(equippedGadgets(game)).toEqual([]);
  expect(game.chooseFieldCard('patch')).toBe(true);
  expect(equippedGadgets(game)).toEqual([]);
});

test('acquired ranks update in place and evolutions replace their base gadget', () => {
  const game = new Game(true, 13);
  game.skip();
  for (const rank of [1, 2, 3]) {
    game.survivors.choices = ['rotor'];
    expect(game.chooseFieldCard('rotor')).toBe(true);
    expect(equippedGadgets(game)).toEqual([{ id: 'rotor', name: 'Meter Wasp', rank, evolved: false }]);
  }
  Object.assign(game.survivors.rank, { ring: 3, gate: 1, coil: 2, magnet: 2 });
  game.levels.tank = 3;
  for (const card of ['wing', 'surge'] as const) {
    game.survivors.choices = [card];
    expect(game.chooseFieldCard(card)).toBe(true);
  }
  expect(equippedGadgets(game)).toEqual([
    { id: 'wing', name: 'Wasp Fleet', rank: 3, evolved: true },
    { id: 'surge', name: 'Gutter Surge', rank: 3, evolved: true },
    { id: 'gate', name: 'Pressure Gate', rank: 1, evolved: false },
    { id: 'coil', name: 'Return Coil', rank: 2, evolved: false },
  ]);
  expect(game.survivors.rank.magnet).toBe(2);
});

test('mech fittings fill spare slots behind acquired field gear', () => {
  const game = new Game(true, 13);
  game.levels.force = 2;
  game.levels.tank = 1;
  game.survivors.rank.magnet = 1;
  expect(equippedGadgets(game).map(({ id, rank }) => [id, rank])).toEqual([
    ['magnet', 1],
    ['force', 2],
    ['tank', 1],
  ]);
});
