import { expect, test } from 'bun:test';
import { MOD_IDS, WATER_IDS } from './expansion/ids';
import { equip, readGaragePair, readPair, tune, type NozzlePair } from './nozzle-pair';
import { BASE_NOZZLE_ORDER, compatible, MUTATORS, NOZZLE_ORDER } from './nozzles';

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
    expect(readGaragePair(bad)).toEqual({
      slots: ['narrow', 'wide'],
      mutators: ['standard', 'standard'],
      active: 0,
    });
  }
  expect(readGaragePair(null, 'wide').slots).toEqual(['wide', 'narrow']);
  expect(readGaragePair(null, 'hammer').slots).toEqual(['hammer', 'wide']);
  expect(readGaragePair({ slots: ['triple', 'rotary'], active: 52 }).active).toBe(0);
});

test('garage pairs never import cast fittings or late modifiers', () => {
  expect(BASE_NOZZLE_ORDER).toEqual(['narrow', 'triple', 'wide', 'rotary', 'hammer', 'conductor']);
  for (const id of WATER_IDS) {
    expect(readGaragePair({ slots: ['wide', id] }, 'hammer').slots).toEqual(['hammer', 'wide']);
    expect(readGaragePair(null, id).slots).toEqual(['narrow', 'wide']);
  }
  const saved: NozzlePair = { slots: ['narrow', 'hammer'], mutators: ['M01', 'gau'], active: 1 };
  expect(readGaragePair(saved)).toEqual({ ...saved, mutators: ['standard', 'gau'] });
  expect(readPair(saved)).toEqual(saved);
});

test('every base accepts its own three signatures and the three shared mods; casts take only Standard', () => {
  for (const [i, id] of BASE_NOZZLE_ORDER.entries()) {
    const allowed = [...MOD_IDS.slice(i * 3, i * 3 + 3), ...MOD_IDS.slice(18)];
    expect(MOD_IDS.filter((mod) => compatible(id, mod) === mod)).toEqual(allowed);
    for (const mod of allowed) {
      const pair = tune(equip(readPair(null), 0, id), 0, mod);
      const exchanged = equip(pair, 1, id);
      expect(exchanged.mutators).toEqual(['standard', mod]);
      expect(readPair(exchanged)).toEqual(exchanged);
    }
  }
  for (const id of WATER_IDS) {
    for (const mod of Object.keys(MUTATORS)) expect(compatible(id, mod)).toBe('standard');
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

test('Fan and Conductor exchange with Flow Saver but neither accepts a specialized valve', () => {
  const pair = readPair({ slots: ['wide', 'conductor'], active: 1 });
  const saved = tune(pair, 1, 'saver');
  const swapped = equip(saved, 0, 'conductor');
  expect(swapped).toEqual({ slots: ['conductor', 'wide'], mutators: ['saver', 'standard'], active: 1 });
  expect(readPair(JSON.parse(JSON.stringify(swapped)))).toEqual(swapped);
  expect(equip(swapped, 1, 'conductor')).toEqual(saved);
  for (const modifier of ['bank', 'backstop'] as const) {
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

test('Backstop follows Hammer through exchanges and reloads without replacing Bank Shot', () => {
  const pair = readPair({ slots: ['hammer', 'narrow'], active: 1 });
  const tuned = tune(tune(pair, 1, 'bank'), 0, 'backstop');
  const swapped = equip(tuned, 1, 'hammer');
  expect(swapped).toEqual({ slots: ['narrow', 'hammer'], mutators: ['bank', 'backstop'], active: 1 });
  expect(readPair(JSON.parse(JSON.stringify(swapped)))).toEqual(swapped);
  expect(equip(swapped, 0, 'hammer')).toEqual(tuned);
});

test('incompatible Backstop resets to Standard on replacement, selection and import', () => {
  const tuned = tune(readPair({ slots: ['hammer', 'wide'] }), 0, 'backstop');
  for (const nozzle of NOZZLE_ORDER) {
    if (nozzle === 'hammer') continue;
    const pair = equip(tuned, 0, nozzle);
    expect(pair.mutators[0]).toBe('standard');
    expect(tune(pair, 0, 'backstop')).toEqual(pair);
    expect(readPair({ ...pair, mutators: ['backstop', pair.mutators[1]] })).toEqual(pair);
  }
  const saved = { slots: ['hammer', 'wide'], mutators: ['backstop', 'backstop'] };
  expect(readPair(saved).mutators).toEqual(['backstop', 'standard']);
});
