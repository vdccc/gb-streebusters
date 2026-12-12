import { expect, test } from 'bun:test';
import { equip, readPair } from './nozzle-pair';
import { NOZZLE_ORDER } from './nozzles';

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
    expect(readPair(bad)).toEqual({ slots: ['narrow', 'wide'], active: 0 });
  }
  expect(readPair(null, 'wide').slots).toEqual(['wide', 'narrow']);
  expect(readPair(null, 'hammer').slots).toEqual(['hammer', 'wide']);
  expect(readPair({ slots: ['triple', 'rotary'], active: 52 }).active).toBe(0);
});

test('both slots can equip all five nozzles, exchange without duplicates and restore the active slot', () => {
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
