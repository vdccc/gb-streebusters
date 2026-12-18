import { expect, test } from 'bun:test';
import { equippedGadgets } from './gadgets';
import { Game, STEP } from './game';
import { idle } from '../scripts/qa-drive';

test('new cockpit slots stay empty for construction, civic bonuses, offers and one-shot supplies', () => {
  const game = new Game(true, 13);
  expect(equippedGadgets(game)).toEqual([]);
  Object.assign(game.levels, { sprinkler: 2, barrier: 3, economy: 1, helper: 1, permit: 1 });
  game.select('sprinkler');
  game.skip();
  game.survivors.level = 2;
  game.survivors.xp = game.survivors.goal;
  game.step(STEP, idle);
  expect(game.openFieldDraft()).toBe(true);
  expect(equippedGadgets(game)).toEqual([]);
  expect(game.chooseFieldCard('patch')).toBe(true);
  expect(equippedGadgets(game)).toEqual([]);
});

test('acquired ranks update in place and evolutions replace their base gadget', () => {
  const game = new Game(true, 24);
  // Seed 24 offers a Wasp on three successive drafts. Queue all five
  // together; the later drafts must see new ranks and eligible evolutions.
  for (let wave = 2; wave <= 4; wave++) game.survivors.startWave();
  game.skip();
  game.survivors.xp = 8 + 10 + 15 + 20 + 27;
  game.step(STEP, idle);
  expect(game.survivors.pending).toBe(5);
  for (const rank of [1, 2, 3]) {
    expect(game.openFieldDraft()).toBe(true);
    expect(game.chooseFieldCard('rotor')).toBe(true);
    expect(equippedGadgets(game)).toEqual([{ id: 'rotor', name: 'Meter Wasp', rank, evolved: false }]);
  }
  Object.assign(game.survivors.rank, { ring: 3, gate: 1, coil: 2, magnet: 2 });
  game.levels.tank = 3;
  for (const card of ['wing', 'surge'] as const) {
    expect(game.openFieldDraft()).toBe(true);
    expect(game.survivors.choices).not.toContain('rotor');
    expect(game.chooseFieldCard(card)).toBe(true);
  }
  expect(equippedGadgets(game)).toEqual([
    { id: 'wing', name: 'Wasp Fleet', rank: 3, evolved: true },
    { id: 'surge', name: 'Gutter Surge', rank: 3, evolved: true },
    { id: 'gate', name: 'Pressure Gate', rank: 1, evolved: false },
    { id: 'coil', name: 'Return Coil', rank: 2, evolved: false },
    { id: 'magnet', name: 'Salvage Reel', rank: 2, evolved: false },
    { id: 'tank', name: 'Context Window', rank: 3, evolved: false },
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

test('eight HUD slots keep gear priority and do not limit owned upgrades', () => {
  const game = new Game(true, 13);
  Object.assign(game.survivors.rank, {
    rotor: 1,
    ring: 1,
    echo: 1,
    rust: 1,
    kickturn: 1,
    bumper: 1,
    gate: 1,
    coil: 1,
    magnet: 1,
  });
  game.levels.tank = 3;
  expect(equippedGadgets(game).map((g) => g.id)).toEqual([
    'rotor',
    'ring',
    'echo',
    'rust',
    'kickturn',
    'bumper',
    'gate',
    'coil',
  ]);
  expect(game.survivors.rank.magnet).toBe(1);
  expect(game.levels.tank).toBe(3);
});
