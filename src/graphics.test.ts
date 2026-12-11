import { expect, test } from 'bun:test';
import { GraphicsQuality, graphicsMode, pixelDensity } from './graphics';

const frames = (quality: GraphicsQuality, count: number, time: number) => {
  for (let i = 0; i < count; i++) quality.sample(time);
};

test('auto lowers detail on sustained frame drops and recovers more slowly', () => {
  const quality = new GraphicsQuality();
  expect(quality.tier).toBe('ultra');
  frames(quality, 60, 1 / 30);
  expect(quality.tier).toBe('balanced');
  frames(quality, 60, 1 / 30);
  expect(quality.tier).toBe('performance');
  frames(quality, 100, 1 / 60);
  expect(quality.tier).toBe('performance');
  frames(quality, 425, 1 / 60);
  expect(quality.tier).toBe('balanced');
});

test('manual modes never adapt, and suspend gaps do not count', () => {
  const quality = new GraphicsQuality();
  frames(quality, 50, 1);
  expect(quality.tier).toBe('ultra');
  quality.select('balanced');
  frames(quality, 500, 1 / 25);
  expect(quality.tier).toBe('balanced');
  quality.select('auto');
  expect(quality.tier).toBe('ultra');
  expect(graphicsMode('invalid saved mode')).toBe('auto');
});

test('profiles cap pixel density and guard high-resolution back buffers', () => {
  expect(pixelDensity('ultra', 800, 500, 1.5)).toBe(1.5);
  expect(pixelDensity('performance', 1280, 720, 1)).toBe(0.76);
  expect(1920 * 1080 * pixelDensity('balanced', 1920, 1080, 3) ** 2).toBeCloseTo(2_000_000);
});
