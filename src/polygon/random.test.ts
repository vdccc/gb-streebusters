import { expect, test } from 'bun:test';
import { cargoKey, descendantKey, streamSeed, TrialRandom } from './random';

test('UTF-8 stream keys and stock xorshift/kit LCG first draws', () => {
  expect(streamSeed(41, 'targets', 'цель')).toBe(4146026236);
  const random = new TrialRandom(41, 'fixed');
  expect(random.draw('map', 'a')).toBe(1996247642 / 4294967296);
  expect(random.draw('draft', 'a')).toBe(4019223177 / 4294967296);
  const snapshot = random.snapshot();
  random.draw('draft', 'a');
  expect(snapshot.positions[0].draws).toBe(1);
  expect(random.snapshot().positions[0].draws).toBe(2);
});

test('a reordered fixed kill list, extra offspring and effects leave later cargo unchanged', () => {
  const seats = Array.from({ length: 100 }, (_, seat) => cargoKey(11, 1, seat));
  const a = new TrialRandom(41, 'fixed');
  const b = new TrialRandom(41, 'fixed');
  const forward = seats.map((seat) => a.pickup(seat, 3));
  b.pickup(descendantKey(seats[0], 1), 3);
  b.draw('cosmetic', seats[0]);
  b.draw('targets', descendantKey(seats[0], 2));
  const reverse = seats.reverse().map((seat) => b.pickup(seat, 3));
  expect(forward).toContain('magnet');
  expect(reverse.reverse()).toEqual(forward);
  const next = cargoKey(11, 2, 0);
  expect(a.draw('manifests', next)).toBe(b.draw('manifests', next));
  expect(a.draw('targets', next)).toBe(b.draw('targets', next));
});

test('live magnets follow actual kills; a seventeenth cache takes precedence', () => {
  const random = new TrialRandom(41, 'live');
  const kill = (seat: number) => random.pickup(cargoKey(11, 1, seat), seat === 16 ? 16 : 3);
  for (let i = 0; i < 16; i++) expect(kill(i)).toBe('xp');
  expect(kill(16)).toBe('cache');
  for (let i = 33; i > 17; i--) expect(kill(i)).toBe('xp');
  expect(kill(17)).toBe('magnet');
  expect(random.snapshot().magnets).toEqual([cargoKey(11, 1, 17)]);
});
