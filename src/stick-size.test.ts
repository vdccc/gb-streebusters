import { expect, test } from 'bun:test';
import { applyStickScale, clampStickScale, STICK_SCALE } from './stick-size';
import { load, save } from './storage';

test('joystick scale defaults to 1.25 and clamps saved values to the slider range', () => {
  expect(STICK_SCALE.default).toBe(1.25);
  expect(clampStickScale(undefined)).toBe(1.25);
  expect(clampStickScale(null)).toBe(1.25);
  expect(clampStickScale(Number.NaN)).toBe(1.25);
  expect(clampStickScale('1.5')).toBe(1.25);
  expect(clampStickScale(0.1)).toBe(0.75);
  expect(clampStickScale(4)).toBe(1.75);
  expect(clampStickScale(1.23)).toBe(1.25);
});

test('applying the joystick scale updates the CSS variable and persists with settings', () => {
  const values = new Map<string, string>();
  const root = { style: { setProperty: (name: string, value: string) => values.set(name, value) } };
  expect(applyStickScale(root, 9)).toBe(1.75);
  expect(values.get('--stick-scale')).toBe('1.75');

  const items = new Map<string, string>();
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
    },
  });
  try {
    save('settings', { volume: 0.6, stickScale: 1.5 });
    const saved = load<{ stickScale?: number }>('settings', {});
    expect(saved.stickScale).toBe(1.5);
    expect(clampStickScale(saved.stickScale)).toBe(1.5);
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});
