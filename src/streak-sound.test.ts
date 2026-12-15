import { expect, test } from 'bun:test';
import type { GameEvent } from './model';
import { streakZapTier } from './sound';

const at = { x: 0, z: 0 };
const kill = (streak: number): GameEvent => ({ kind: 'shutdown', at, streak });

test('electric audio takes the highest qualifying shutdown once, not incidental contacts', () => {
  expect(streakZapTier([kill(0), kill(9), { kind: 'ram', at, streak: 21 }])).toBe(0);
  expect(streakZapTier([kill(9), kill(10), kill(19)])).toBe(1);
  expect(streakZapTier([kill(20), kill(10), kill(0)])).toBe(2);
});
