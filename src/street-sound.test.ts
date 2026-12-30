import { expect, test } from 'bun:test';
import { ATTACK_IDS, SUPPORT_IDS } from './expansion/ids';
import type { IntentLock } from './expansion/intents';
import { Receiver } from './expansion/receiver';
import { Spillway } from './expansion/spillway';
import { VALVES } from './expansion/valves';
import { Game } from './game';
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
  expect(onset).toHaveLength(31);
  expect(new Set(onset).size).toBe(30);
  street.combatTick = 45;
  cues.sample(street);
  expect(cues.notes).toEqual([]);
  locks.pop(); // Countered before the first shot.
  street.combatTick++;
  cues.sample(street);
  const releases = cues.notes.map((note) => JSON.stringify(note));
  expect(releases).toHaveLength(30);
  expect(new Set([...onset, ...releases]).size).toBe(60);
  street.combatTick += 15;
  cues.sample(street);
  expect(cues.notes).toEqual([]);
});

function duel(onPad: boolean) {
  const game = new Game();
  const machinery = new Spillway();
  const receiver = new Receiver(game, machinery.valves);
  const street = { locks: [], combatTick: 0, receiver, machinery };
  const cues = new StreetCues();
  const pad = VALVES[1];
  game.player.x = pad.x;
  game.player.z = pad.z + (onPad ? 0 : 2);
  function advance(tick: number) {
    while (street.combatTick < tick) {
      receiver.beforeMove();
      receiver.step();
      street.combatTick++;
      cues.sample(street);
    }
    return [...cues.notes];
  }
  return { advance, cues, street, receiver };
}

test('real charge, lock, routing, exposure and branch break have separate nonrepeating cues', () => {
  const { advance, cues, street, receiver } = duel(true);
  expect(advance(23)).toEqual([]);
  const prime = advance(24);
  expect(advance(25)).toEqual([]);
  const track = advance(79);
  const tracking = cues.sample(street);
  expect(tracking).toBeGreaterThan(0);
  expect(cues.sample(street, true)).toBe(0);
  expect(cues.sample(street)).toBe(tracking);
  expect(cues.notes).toEqual([]);
  const lock = advance(151);
  expect(cues.sample(street)).toBeGreaterThan(tracking);
  const success = advance(211);
  expect(cues.sample(street)).toBe(0);
  const open = advance(253);
  receiver.damage(receiver.active!, 100);
  cues.sample(street);
  const broken = [...cues.notes];
  cues.sample(street);
  expect(cues.notes).toEqual([]);
  const missed = duel(false).advance(211);
  const voices = [prime, track, lock, success, open, broken, missed];
  for (const voice of voices) expect(voice).toHaveLength(1);
  expect(new Set(voices.map((voice) => JSON.stringify(voice))).size).toBe(7);
});

test('leaving the street silences a running pump; a fresh run plays its own lock', () => {
  const { advance, cues, street } = duel(false);
  const locked = advance(151);
  expect(cues.sample(street)).toBeGreaterThan(0);
  expect(cues.sample()).toBe(0);
  expect(cues.notes).toEqual([]);
  const next = duel(false);
  next.advance(151);
  cues.sample(next.street);
  expect(cues.notes).toEqual(locked);
});
