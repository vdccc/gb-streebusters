import { expect, test } from 'bun:test';
import { StreetImpact } from './view-impact';
import type { GameEvent } from './model';

const at = { x: 0, z: 0 };
const shutdown: GameEvent = { kind: 'shutdown', at };

test('thrust onset kicks opposite the glide direction and settles without sustained shake', () => {
  const impact = new StreetImpact();
  impact.step(1 / 60, [{ kind: 'glide', at, from: { x: -1, z: 0 } }], at, false);
  expect(impact.x).toBeLessThan(-4);
  expect(impact.y).toBe(0);
  impact.step(0.35, [], at, false);
  expect(Math.hypot(impact.x, impact.y)).toBe(0);
});

test('motion opt-out clears in-flight and newly triggered shakes immediately', () => {
  const impact = new StreetImpact();
  const stamp: GameEvent[] = [{ kind: 'stamp', at }];
  impact.step(0.01, stamp, at, false);
  expect(Math.abs(impact.y)).toBeGreaterThan(8);
  impact.step(0.01, stamp, at, true);
  expect(Math.hypot(impact.x, impact.y)).toBe(0);
  impact.step(0.01, [], at, false);
  expect(Math.hypot(impact.x, impact.y)).toBe(0);
});

test('automatic jets, splash damage and isolated shutdowns do not rattle the view', () => {
  const impact = new StreetImpact();
  impact.step(
    0.016,
    [
      { kind: 'spray', at },
      { kind: 'splash', at },
      { kind: 'hit', at, strength: 0.4 },
      { kind: 'pulse', at, strength: 1.6 },
      shutdown,
    ],
    at,
    false,
  );
  impact.step(0.3, [shutdown], at, false);
  expect(Math.hypot(impact.x, impact.y)).toBe(0);
});

test('chains have one small kick and a quiet interval, even at sixty kills per second', () => {
  const impact = new StreetImpact();
  let strongest = 0,
    quiet = 0;
  for (let i = 0; i < 60; i++) {
    impact.step(1 / 60, [shutdown], at, false);
    const amplitude = Math.hypot(impact.x, impact.y);
    strongest = Math.max(strongest, amplitude);
    if (!amplitude) quiet++;
  }
  expect(strongest).toBeGreaterThan(2);
  expect(strongest).toBeLessThan(4);
  expect(quiet).toBeGreaterThan(10);
});

test('drop thunder kicks hardest at its locked landing zone, loses strength at distance and promptly settles', () => {
  const close = new StreetImpact(),
    far = new StreetImpact();
  const landing: GameEvent[] = [{ kind: 'airdrop', at }];
  close.step(0.016, landing, at, false);
  far.step(0.016, landing, { x: 14, z: 0 }, false);
  expect(-close.y).toBeGreaterThan(12);
  expect(-far.y).toBeLessThan(-close.y * 0.5);
  close.step(0.34, [], at, false);
  expect(close.x).toBe(0);
  expect(close.y).toBe(0);
});

test('ram has a stronger kick, without stacking recoil between near-simultaneous hits', () => {
  const impact = new StreetImpact();
  const ram: GameEvent = { kind: 'ram', at, from: { x: -1, z: 0 } };
  impact.step(1 / 60, [ram, ram, ram], at, false);
  expect(impact.x).toBeCloseTo(-6.7);
  impact.step(0.06, [ram], at, false);
  expect(Math.hypot(impact.x, impact.y)).toBeLessThan(3);
  impact.step(0.3, [], at, false);
  expect(Math.hypot(impact.x, impact.y)).toBe(0);
});
