import { expect, test } from 'bun:test';
import { ATTACK_IDS, SUPPORT_IDS } from './expansion/ids';
import type { IntentLock } from './expansion/intents';
import { StreetCues } from './sound';

test('independent lock voices resolve once at the strike, not once per bolt or frame', () => {
  const cues = new StreetCues();
  const locks: IntentLock[] = [...ATTACK_IDS, ...SUPPORT_IDS, 'A02' as const].map((kind, actorId) => ({
    actorId,
    kind,
    strike: 45,
    end: 100,
    strips: [],
  }));
  const street = { locks, combatTick: 1 };
  cues.sample(street);
  const onset = cues.notes.map((note) => JSON.stringify(note));
  expect(onset).toHaveLength(locks.length);
  expect(new Set(onset).size).toBe(locks.length - 1);
  street.combatTick = 45;
  cues.sample(street);
  expect(cues.notes).toEqual([]);
  locks.pop(); // Countered before the first shot.
  street.combatTick++;
  cues.sample(street);
  const releases = cues.notes.map((note) => JSON.stringify(note));
  expect(releases).toHaveLength(locks.length);
  expect(new Set([...onset, ...releases]).size).toBe(locks.length * 2);
  street.combatTick += 15;
  cues.sample(street);
  expect(cues.notes).toEqual([]);
});
