import { expect, test } from 'bun:test';
import { CALL_ORDER } from './calls';
import { afterDefense, CAMPAIGN_WAVES, extensionDistrict, extensionWave } from './progression';

test('each extension district has three consecutive defenses after Yokai', () => {
  for (const [first, district] of [
    [11, 'lockworks'],
    [14, 'exchange'],
    [17, 'spillway'],
  ] as const) {
    for (let wave = first; wave < first + 3; wave++) {
      expect(extensionWave(wave)).toBe(wave - 10);
      expect(extensionDistrict(wave)).toBe(district);
    }
  }
});

test('original defenses, invalid numbers and a synthetic wave 20 have no extension encounter', () => {
  for (const wave of [-1, 0, 1, 9, 10, 11.5, 20, Infinity, NaN]) {
    expect(extensionWave(wave)).toBe(0);
    expect(extensionDistrict(wave)).toBeUndefined();
  }
});

test('only the tenth and final campaign defenses open duels instead of upgrades', () => {
  expect(CAMPAIGN_WAVES).toBe(19);
  for (let wave = 1; wave <= CAMPAIGN_WAVES; wave++) {
    const next = wave === 10 ? 'yokai' : wave === 19 ? 'receiver' : 'upgrade';
    expect(afterDefense(wave, false)).toBe(next);
  }
});

test('One Call finishes at its last address without entering either duel', () => {
  for (let wave = 1; wave < CALL_ORDER.length; wave++) {
    expect(afterDefense(wave, true)).toBe('upgrade');
  }
  expect(afterDefense(CALL_ORDER.length, true)).toBe('finish');
  expect(afterDefense(19, true)).toBe('finish');
});
