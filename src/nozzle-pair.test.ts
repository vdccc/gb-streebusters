import { expect, test } from 'bun:test';
import { MOD_IDS, WATER_IDS, type ModId } from './expansion/ids';
import { Game } from './game';
import { casualPair, equip, readPair, tune, type NozzlePair } from './nozzle-pair';
import { BASE_NOZZLE_ORDER, compatible, MUTATORS, NOZZLE_ORDER } from './nozzles';

test('casual games reject Polygon-only fittings and still accept Swivel Standpipe', () => {
  const game = new Game();
  game.equip(readPair({ slots: ['W08', 'wide'] }));
  expect(game.player.nozzle).toBe('W08');
  for (const id of ['W07', 'W09', 'W10', 'W11', 'W12']) {
    game.equip(readPair({ slots: ['narrow', id], active: 1 }));
    expect(game.player.nozzle).toBe('W08');
  }
});

test('garage migration preserves legal slot, tuning and active index without duplicate fittings', () => {
  const saved = readPair({ slots: ['W12', 'narrow'], active: 1, mutators: ['standard', 'bank'] });
  expect(casualPair(saved)).toEqual({ ...saved, slots: ['wide', 'narrow'] });
  expect(saved.slots[0]).toBe('W12');
  const other = readPair({ slots: ['wide', 'W09'], mutators: ['saver', 'standard'] });
  expect(casualPair(other)).toEqual({ ...other, slots: ['wide', 'narrow'] });
  expect(casualPair(readPair({ slots: ['W10', 'W11'] }))).toEqual(readPair(null));
  expect(casualPair(readPair(null, 'W07'))).toEqual(readPair(null));
  expect(casualPair(readPair(null, 'W08')).slots).toEqual(['W08', 'wide']);
});

test.each(['quad', 'octo'] as const)('%s follows the rotor through swaps and saves', (mod) => {
  const pair = tune(readPair({ slots: ['rotary', 'wide'] }), 0, mod);
  const swapped = readPair(equip(pair, 1, 'rotary'));
  expect(swapped.mutators).toEqual(['standard', mod]);
  for (const id of NOZZLE_ORDER) {
    if (id === 'rotary') continue;
    expect(equip(swapped, 1, id).mutators[1]).toBe('standard');
    expect(compatible(id, mod)).toBe('standard');
  }
});

test('a new or corrupted loadout starts with focus and crowd control, preserving old fittings', () => {
  for (const bad of [
    undefined,
    null,
    false,
    'wide',
    { slots: 'narrow' },
    { slots: ['new', 'wide'] },
    { slots: ['triple', 'triple'] },
  ]) {
    expect(readPair(bad)).toEqual({
      slots: ['narrow', 'wide'],
      mutators: ['standard', 'standard'],
      active: 0,
    });
  }
  expect(readPair(null, 'wide').slots).toEqual(['wide', 'narrow']);
  expect(readPair(null, 'hammer').slots).toEqual(['hammer', 'wide']);
  expect(readPair({ slots: ['triple', 'rotary'], active: 52 }).active).toBe(0);
});

test('a saved cast fitting drops incompatible mods without losing the other slot’s signature', () => {
  for (const id of WATER_IDS) {
    const saved: NozzlePair = { slots: ['narrow', id], mutators: ['M01', 'M19'], active: 1 };
    expect(readPair(saved, 'hammer')).toEqual({ ...saved, mutators: ['M01', 'standard'] });
  }
});

test('every base accepts its own signatures and shared mods; water fittings accept only their listed mutators', () => {
  const signatures: Record<(typeof BASE_NOZZLE_ORDER)[number], ModId[]> = {
    narrow: ['M01', 'M02', 'M03'],
    triple: ['M04', 'M05'],
    wide: ['M07', 'M08', 'M09'],
    rotary: ['M10', 'M11', 'M12'],
    hammer: ['M13', 'M14'],
    conductor: [],
  };
  const shared: ModId[] = ['M19', 'M20', 'M21'];
  for (const id of BASE_NOZZLE_ORDER) {
    const allowed = [...signatures[id], ...shared];
    expect(MOD_IDS.filter((mod) => compatible(id, mod) === mod)).toEqual(allowed);
    for (const mod of allowed) {
      const pair = tune(equip(readPair(null), 0, id), 0, mod);
      const exchanged = equip(pair, 1, id);
      expect(exchanged.mutators).toEqual(['standard', mod]);
      expect(readPair(exchanged)).toEqual(exchanged);
    }
  }
  const water: Partial<Record<(typeof WATER_IDS)[number], ModId[]>> = {
    W01: ['M22', 'M23', 'M24', 'M25'],
    W04: ['M26', 'M27'],
    W05: ['M28'],
    W06: ['M29'],
    W08: ['M30'],
  };
  for (const id of WATER_IDS) {
    const allowed = water[id] ?? [];
    expect(MOD_IDS.filter((mod) => compatible(id, mod) === mod)).toEqual(allowed);
    for (const mod of MOD_IDS)
      expect(compatible(id, mod)).toBe(allowed.includes(mod) ? mod : 'standard');
    for (const mod of Object.keys(MUTATORS))
      expect(compatible(id, mod)).toBe(allowed.includes(mod as ModId) ? (mod as ModId) : 'standard');
  }
});

test('reworked water fittings keep their mutators through saves and exchanges', () => {
  const water = {
    W01: ['M22', 'M23', 'M24', 'M25'],
    W04: ['M26', 'M27'],
    W05: ['M28'],
    W06: ['M29'],
    W08: ['M30'],
  } as const;
  for (const [id, mods] of Object.entries(water) as [keyof typeof water, readonly ModId[]][])
    for (const mod of mods) {
      const pair = tune(readPair({ slots: [id, 'narrow'] }), 0, mod);
      expect(pair.mutators).toEqual([mod, 'standard']);
      expect(readPair(JSON.parse(JSON.stringify(pair)))).toEqual(pair);
      const swapped = equip(pair, 1, id);
      expect(swapped).toEqual({ slots: ['narrow', id], mutators: ['standard', mod], active: 0 });
      expect(readPair(JSON.parse(JSON.stringify(swapped)))).toEqual(swapped);
      expect(equip(readPair({ slots: [id, 'W03'] }), 1, 'W03').mutators[1]).toBe('standard');
    }
});

test('both slots can equip all 18 nozzles, exchange without duplicates and restore the active slot', () => {
  expect(NOZZLE_ORDER).toEqual([...BASE_NOZZLE_ORDER, ...WATER_IDS]);
  const pair = readPair({ slots: ['wide', 'narrow'], active: 1 });
  for (const slot of [0, 1] as const) {
    for (const id of NOZZLE_ORDER) {
      const current = equip(pair, slot, id);
      expect(current.slots[slot]).toBe(id);
      expect(current.slots[0]).not.toBe(current.slots[1]);
      expect(current.active).toBe(1);
      expect(readPair(JSON.parse(JSON.stringify(current)))).toEqual(current);
    }
    expect(equip(pair, slot, 'invalid')).toBe(pair);
  }
  expect(equip(pair, 0, 'narrow').slots).toEqual(['narrow', 'wide']);
  expect(pair.slots).toEqual(['wide', 'narrow']);
});

test('Flow Saver follows Fan on a swap but never fits Chain Conductor', () => {
  const pair = readPair({ slots: ['wide', 'conductor'], active: 1 });
  const saved = tune(pair, 0, 'saver');
  expect(saved.mutators).toEqual(['saver', 'standard']);
  expect(tune(pair, 1, 'saver')).toEqual(pair);
  expect(readPair({ slots: ['conductor', 'wide'], mutators: ['saver', 'saver'] })).toEqual({
    slots: ['conductor', 'wide'],
    mutators: ['standard', 'saver'],
    active: 0,
  });
  const swapped = equip(saved, 0, 'conductor');
  expect(swapped).toEqual({ slots: ['conductor', 'wide'], mutators: ['standard', 'saver'], active: 1 });
  expect(readPair(JSON.parse(JSON.stringify(swapped)))).toEqual(swapped);
  expect(equip(swapped, 1, 'conductor')).toEqual(saved);
  for (const modifier of ['bank', 'gau'] as const) {
    expect(tune(pair, 1, modifier)).toEqual(pair);
    expect(readPair({ ...pair, mutators: [modifier, modifier] })).toEqual(pair);
  }
});

test('mutators migrate safely, exchange with their fittings and reject unknown or incompatible values', () => {
  const pair = readPair({ slots: ['narrow', 'wide'], active: 1 });
  expect(pair.mutators).toEqual(['standard', 'standard']);
  const tuned = tune(tune(pair, 0, 'bank'), 1, 'saver');
  expect(readPair(JSON.parse(JSON.stringify(tuned)))).toEqual(tuned);
  expect(equip(tuned, 1, 'narrow').mutators).toEqual(['saver', 'bank']);
  expect(equip(tuned, 0, 'hammer').mutators).toEqual(['standard', 'saver']);
  expect(readPair({ ...pair, mutators: ['oops', 'bank'] })).toEqual(pair);
  expect(tune(pair, 1, 'bank')).toEqual(pair);
});

test('Railgun follows Hammer through exchanges and reloads without replacing Bank Shot', () => {
  const pair = readPair({ slots: ['hammer', 'narrow'], active: 1 });
  const tuned = tune(tune(pair, 1, 'bank'), 0, 'railgun');
  const swapped = equip(tuned, 1, 'hammer');
  expect(swapped).toEqual({ slots: ['narrow', 'hammer'], mutators: ['bank', 'railgun'], active: 1 });
  expect(readPair(JSON.parse(JSON.stringify(swapped)))).toEqual(swapped);
  expect(equip(swapped, 0, 'hammer')).toEqual(tuned);
});

test('incompatible Railgun resets to Standard on replacement, selection and import', () => {
  const tuned = tune(readPair({ slots: ['hammer', 'wide'] }), 0, 'railgun');
  for (const nozzle of NOZZLE_ORDER) {
    if (nozzle === 'hammer') continue;
    const pair = equip(tuned, 0, nozzle);
    expect(pair.mutators[0]).toBe('standard');
    expect(tune(pair, 0, 'railgun')).toEqual(pair);
    expect(readPair({ ...pair, mutators: ['railgun', pair.mutators[1]] })).toEqual(pair);
  }
  const saved = { slots: ['hammer', 'wide'], mutators: ['railgun', 'railgun'] };
  expect(readPair(saved).mutators).toEqual(['railgun', 'standard']);
});
