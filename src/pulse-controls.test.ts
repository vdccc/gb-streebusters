import { expect, test } from 'bun:test';
import { readPulseMode } from './pulse-controls';

test('a saved Counterjet is retained; missing or malformed modes fall back to Pulse', () => {
  expect(readPulseMode('counterjet')).toBe('counterjet');
  for (const invalid of [undefined, null, 2, {}, 'anything else', 'pulse']) {
    expect(readPulseMode(invalid)).toBe('pulse');
  }
});
