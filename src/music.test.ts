import { expect, test } from 'bun:test';
import { METAL_RATE, renderMetalScore } from './music';

test('original metal score is deterministic, varied, and both aligned stems have mix headroom', () => {
  const { main, battle } = renderMetalScore();
  const replay = renderMetalScore();
  expect(main.length).toBe(Math.round(16 * 4 * (60 / 156) * METAL_RATE));
  expect(battle.length).toBe(main.length);
  expect(Buffer.from(main.buffer).equals(Buffer.from(replay.main.buffer))).toBe(true);
  expect(Buffer.from(battle.buffer).equals(Buffer.from(replay.battle.buffer))).toBe(true);
  let peak = 0,
    rhythm = 0,
    extra = 0,
    variation = 0;
  const bar = Math.round(main.length / 16);
  for (let n = 0; n < main.length; n++) {
    peak = Math.max(peak, Math.abs(main[n] + battle[n]));
    rhythm += main[n] * main[n];
    extra += battle[n] * battle[n];
    if (n < bar) variation += Math.abs(main[n] - main[n + bar * 8]);
  }
  expect(peak).toBeLessThan(1);
  expect(rhythm / main.length).toBeGreaterThan(0.001);
  expect(extra / main.length).toBeGreaterThan(0.0001);
  expect(variation / bar).toBeGreaterThan(0.03);
});
