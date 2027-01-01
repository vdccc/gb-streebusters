import { expect, test } from 'bun:test';
import {
  MIX_MENU,
  MIX_NORMAL,
  MusicMixState,
  clampUnit,
  equalPowerFade,
  reverbImpulse,
} from './music-mix';

test('clamps mix progress and menu transitions without jumping or overshooting', () => {
  expect(clampUnit(-1)).toBe(0);
  expect(clampUnit(0.25)).toBe(0.25);
  expect(clampUnit(2)).toBe(1);
  expect(clampUnit(Number.NaN)).toBe(0);

  const mix = new MusicMixState();
  expect(mix.target).toEqual(MIX_NORMAL);
  expect(mix.setMenu(false, 0)).toBe(false);
  expect(mix.setMenu(true, 10)).toBe(true);
  expect(mix.preview(9)).toEqual(MIX_NORMAL);
  expect(mix.preview(10)).toEqual(MIX_NORMAL);
  const middle = mix.preview(10.35);
  expect(middle.dry).toBeGreaterThan(MIX_MENU.dry);
  expect(middle.dry).toBeLessThan(MIX_NORMAL.dry);
  expect(middle.wet).toBeGreaterThan(MIX_NORMAL.wet);
  expect(middle.wet).toBeLessThan(MIX_MENU.wet);
  expect(middle.tone).toBeGreaterThan(MIX_MENU.tone);
  expect(middle.tone).toBeLessThan(MIX_NORMAL.tone);
  expect(mix.preview(100)).toEqual(MIX_MENU);
  expect(mix.setMenu(true, 100)).toBe(false);
  expect(mix.setMenu(false, 100)).toBe(true);
  expect(mix.preview(100)).toEqual(MIX_MENU);
  expect(mix.preview(100.7)).toEqual(MIX_NORMAL);
});

test('repeated menu flips stay bounded, monotonic within a ramp, and continuous', () => {
  const mix = new MusicMixState();
  mix.setMenu(true, 0, 1);
  let previous = mix.preview(0);
  for (let step = 1; step <= 10; step++) {
    const next = mix.preview(step / 10);
    expect(next.dry).toBeLessThanOrEqual(previous.dry);
    expect(next.wet).toBeGreaterThanOrEqual(previous.wet);
    expect(next.tone).toBeLessThanOrEqual(previous.tone);
    expect(next.dry).toBeGreaterThanOrEqual(MIX_MENU.dry);
    expect(next.dry).toBeLessThanOrEqual(MIX_NORMAL.dry);
    expect(next.wet).toBeGreaterThanOrEqual(MIX_NORMAL.wet);
    expect(next.wet).toBeLessThanOrEqual(MIX_MENU.wet);
    expect(next.tone).toBeGreaterThanOrEqual(MIX_MENU.tone);
    expect(next.tone).toBeLessThanOrEqual(MIX_NORMAL.tone);
    previous = next;
  }
  const partial = mix.preview(0.4);
  expect(mix.setMenu(false, 0.4, 1)).toBe(true);
  expect(mix.preview(0.4)).toEqual(partial);
  expect(mix.preview(0.9).dry).toBeGreaterThan(partial.dry);
  expect(mix.preview(0.9).dry).toBeLessThanOrEqual(MIX_NORMAL.dry);
  expect(mix.preview(1.4)).toEqual(MIX_NORMAL);
  const flipped = mix.preview(1.1);
  expect(mix.setMenu(true, 1.1, 0)).toBe(true);
  expect(mix.preview(1.1)).toEqual(MIX_MENU);
  expect(flipped.dry).toBeGreaterThanOrEqual(MIX_MENU.dry);
});

test('equal-power crossfade is monotonic, bounded, and keeps constant power', () => {
  const { incoming, outgoing } = equalPowerFade(16);
  expect(incoming).toHaveLength(16);
  expect(outgoing).toHaveLength(16);
  expect(incoming[0]).toBe(0);
  expect(outgoing[0]).toBeCloseTo(0.72, 5);
  expect(incoming[15]).toBeCloseTo(0.72, 5);
  expect(outgoing[15]).toBe(0);
  for (let i = 0; i < incoming.length; i++) {
    expect(incoming[i]).toBeGreaterThanOrEqual(0);
    expect(incoming[i]).toBeLessThanOrEqual(0.72 + 1e-6);
    expect(outgoing[i]).toBeGreaterThanOrEqual(0);
    expect(outgoing[i]).toBeLessThanOrEqual(0.72 + 1e-6);
    expect(incoming[i] * incoming[i] + outgoing[i] * outgoing[i]).toBeCloseTo(0.72 * 0.72, 3);
    if (i > 0) {
      expect(incoming[i]).toBeGreaterThanOrEqual(incoming[i - 1]);
      expect(outgoing[i]).toBeLessThanOrEqual(outgoing[i - 1]);
    }
  }
});

test('reverb impulse is deterministic, stereo, bounded, and decays', () => {
  const [left, right] = reverbImpulse(22050, 2, 3);
  const [againLeft, againRight] = reverbImpulse(22050, 2, 3);
  expect(left).toHaveLength(44100);
  expect(right).toHaveLength(44100);
  expect(Buffer.from(left.buffer).equals(Buffer.from(againLeft.buffer))).toBe(true);
  expect(Buffer.from(right.buffer).equals(Buffer.from(againRight.buffer))).toBe(true);
  expect(Buffer.from(left.buffer).equals(Buffer.from(right.buffer))).toBe(false);
  let leftPeak = 0;
  let firstHalf = 0;
  let secondHalf = 0;
  const half = left.length / 2;
  for (let i = 0; i < left.length; i++) {
    leftPeak = Math.max(leftPeak, Math.abs(left[i]));
    if (i < half) firstHalf += left[i] * left[i];
    else secondHalf += left[i] * left[i];
  }
  expect(leftPeak).toBeLessThanOrEqual(1);
  expect(leftPeak).toBeGreaterThan(0.01);
  expect(firstHalf).toBeGreaterThan(secondHalf * 4);
  expect(Math.abs(left[left.length - 1])).toBeLessThan(0.0001);
  expect(Math.abs(right[right.length - 1])).toBeLessThan(0.0001);
  expect(left[0]).toBe(0);
});
