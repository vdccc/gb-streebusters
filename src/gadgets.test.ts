import { expect, test } from 'bun:test';
import { equippedGadgets, GadgetCache } from './gadgets';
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
  // Leave the Wasp as the only uncapped side tool, then spend the last
  // two queued picks after the evolution gate opens.
  const kit = game.survivors;
  kit.startWave();
  Object.assign(kit.rank, {
    ring: 3,
    gate: 3,
    coil: 3,
    magnet: 3,
    bearings: 3,
    kickturn: 1,
    bumper: 1,
    abrasion: 1,
  });
  kit.returnJet = kit.breakaway = kit.capacitor = true;
  game.skip();
  game.survivors.xp = 8 + 10 + 15 + 20 + 27;
  game.step(STEP, idle);
  expect(game.survivors.pending).toBe(5);
  for (const rank of [1, 2, 3]) {
    expect(game.openFieldDraft()).toBe(true);
    expect(game.chooseFieldCard('rotor')).toBe(true);
    expect(equippedGadgets(game).find((g) => g.id === 'rotor')).toEqual({
      id: 'rotor',
      name: 'Meter Wasp',
      rank,
      evolved: false,
    });
  }
  kit.startWave();
  kit.startWave();
  game.levels.tank = 3;
  for (const card of ['wing', 'surge'] as const) {
    expect(game.openFieldDraft()).toBe(true);
    expect(game.survivors.choices).not.toContain('rotor');
    expect(game.chooseFieldCard(card)).toBe(true);
  }
  expect(equippedGadgets(game)).toEqual([
    { id: 'returnJet', name: 'Return to Sender', rank: 1, evolved: false },
    { id: 'breakaway', name: 'Breakaway Planter', rank: 1, evolved: false },
    { id: 'capacitor', name: 'Capacitor Bank', rank: 1, evolved: false },
    { id: 'wing', name: 'Wasp Fleet', rank: 3, evolved: true },
    { id: 'surge', name: 'Gutter Surge', rank: 3, evolved: true },
    { id: 'abrasion', name: 'Abrasive Jet', rank: 1, evolved: false },
    { id: 'kickturn', name: 'Kickturn', rank: 2, evolved: false },
    { id: 'bumper', name: 'Momentum Plow', rank: 1, evolved: false },
    { id: 'gate', name: 'Pressure Gate', rank: 3, evolved: false },
    { id: 'coil', name: 'Return Coil', rank: 3, evolved: false },
    { id: 'magnet', name: 'Salvage Reel', rank: 3, evolved: false },
    { id: 'bearings', name: 'Turbine Bearings', rank: 3, evolved: false },
    { id: 'tank', name: 'Context Window', rank: 3, evolved: false },
  ]);
  expect(kit.rank.magnet).toBe(3);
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
  const cache = new GadgetCache();
  const initial = cache.read(game);
  expect(initial.map((g) => g.id)).toEqual([
    'rotor',
    'ring',
    'echo',
    'rust',
    'kickturn',
    'bumper',
    'gate',
    'coil',
    'magnet',
    'tank',
  ]);
  expect(cache.read(game)).toBe(initial);
  game.survivors.rank.magnet++;
  expect(cache.read(game)[8].rank).toBe(2);
  game.levels.reserve++;
  expect(cache.read(game).at(-1)?.id).toBe('reserve');
  expect(cache.read(game)[4]).toMatchObject({ id: 'kickturn', rank: 2 });
  game.survivors.capacitor = true;
  const owned = cache.read(game);
  expect(owned[0]).toMatchObject({ id: 'capacitor', rank: 1 });
  expect(owned.slice(1).map((g) => g.id)).toEqual([...initial.map((g) => g.id), 'reserve']);
  game.survivors.capacitorCharge = 3;
  expect(cache.read(game)).toBe(owned);
  expect(cache.read(new Game(true, 13))).toEqual([]);
});

test('live rack follows forks, permanent unlocks and the installed impeller, not the pickup', () => {
  const game = new Game(true, 13);
  const kit = game.survivors;
  const cache = new GadgetCache();
  const ids = () => cache.read(game).map((g) => g.id);
  Object.assign(kit.rank, { ring: 3, magnet: 1 });
  expect(ids()).toEqual(['ring', 'magnet']);
  kit.basin = true;
  expect(ids()).toEqual(['basin', 'magnet']);
  kit.returnJet = true;
  expect(ids()).toEqual(['returnJet', 'basin', 'magnet']);
  kit.breakaway = true;
  kit.impeller = 'carried';
  expect(ids()).toEqual(['returnJet', 'breakaway', 'basin', 'magnet']);
  game.fitImpeller('clutch');
  expect(ids()).toEqual(['returnJet', 'breakaway', 'basin', 'magnet', 'clutch']);
});

test('the rack tracks Bearings ranks and replaces the same slot with Wake Rider', () => {
  const game = new Game(true);
  const kit = game.survivors;
  const cache = new GadgetCache();
  kit.rank.gate = 1;
  expect(cache.read(game).map((g) => g.id)).toEqual(['gate']);
  for (const rank of [1, 2, 3]) {
    kit.rank.bearings = rank;
    expect(cache.read(game)[1]).toMatchObject({ id: 'bearings', rank, evolved: false });
  }
  kit.rider = true;
  const evolved = cache.read(game);
  expect(evolved).toEqual([
    { id: 'gate', name: 'Pressure Gate', rank: 1, evolved: false },
    { id: 'rider', name: 'Wake Rider', rank: 3, evolved: true },
  ]);
  expect(cache.read(game)).toBe(evolved);
});

test('the rack updates installed tool ranks and replaces the Cart and Wasp without duplicate slots', () => {
  const game = new Game(true, 41);
  const cache = new GadgetCache();
  const kit = game.survivors;
  for (const rank of [1, 2, 3]) {
    kit.install('G11');
    kit.install('rotor');
    expect(cache.read(game).map((g) => [g.id, g.rank])).toEqual([
      ['G11', rank],
      ['rotor', rank],
    ]);
  }
  kit.install('gate');
  kit.install('coil');
  kit.install('G16');
  kit.install('G18');
  const items = cache.read(game);
  expect(items.map((g) => g.id)).toEqual(['G18', 'G16', 'gate', 'coil']);
  expect(items.filter((g) => g.evolved).map((g) => g.rank)).toEqual([3, 3]);
  expect(cache.read(game)).toBe(items);
});
