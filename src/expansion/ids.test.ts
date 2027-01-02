import { expect, test } from 'bun:test';
import { ATTACK_IDS, GEAR_IDS, MOD_IDS, SUPPORT_IDS, WATER_IDS, isExpansionId } from './ids';

const families = [
  ['W', WATER_IDS, 12, []],
  ['M', MOD_IDS, 30, [6, 15]],
  ['G', GEAR_IDS, 18, [6]],
  ['A', ATTACK_IDS, 15, []],
  ['S', SUPPORT_IDS, 15, [3, 15]],
] as const;

for (const [prefix, ids, count, retired] of families) {
  test(`${prefix} preserves catalogue order and rejects out-of-range replay IDs`, () => {
    const expected = Array.from(
      { length: count },
      (_, i) => prefix + String(i + 1).padStart(2, '0'),
    ).filter((_, i) => !(retired as readonly number[]).includes(i + 1));
    expect<readonly string[]>(ids).toEqual(expected);
    expect(expected.every(isExpansionId)).toBe(true);
    expect(isExpansionId(`${prefix}00`)).toBe(false);
    expect(isExpansionId(prefix + (count + 1))).toBe(false);
  });
}

test('import never coerces malformed IDs, localized names or base equipment into expansion IDs', () => {
  for (const value of ['w01', 'W1', ' W01', 'W01\n', 'W001', 'Foam Loom', 'narrow', ['G01'], null, 1]) {
    expect(isExpansionId(value)).toBe(false);
  }
});
