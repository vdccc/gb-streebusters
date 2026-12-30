import { expect, test } from 'bun:test';
import type { Input } from '../model';
import { Tape, TapeCursor, type PlaybackTarget } from './tape';

const prep = { phase: 'prep', combatTick: 0 } as const;
const combat = { phase: 'combat', combatTick: 0 } as const;
const idle: Input = { x: 0, z: 0, aim: { x: 1, z: 0 }, spray: false, pulse: false, burst: false };

test('prep and draft records retain resolved inputs and action order at combat tick zero', () => {
  const tape = new Tape();
  const input = {
    ...idle,
    aim: { x: 10, z: -7 },
    x: -1,
    glide: true,
    dash: true,
    pulse: true,
    burst: true,
  };
  const original = structuredClone(input);
  tape.step(prep, input);
  input.aim.x = 0;
  input.dash = false;
  tape.action(prep, { kind: 'skip' });
  for (const kind of ['openDraft', 'reroll', 'later', 'pause', 'resume'] as const)
    tape.action(combat, { kind });
  tape.step(combat, input);

  const steps: Input[] = [];
  const actions: string[] = [];
  const player: PlaybackTarget = {
    get phase() {
      return actions.includes('skip') ? 'combat' : 'prep';
    },
    combatTick: 0,
    action(action) {
      actions.push(action.kind);
      return true;
    },
    step(frame) {
      steps.push(frame);
      return true;
    },
  };
  const cursor = new TapeCursor(JSON.parse(JSON.stringify(tape.entries)));
  expect(cursor.advance(player)).toBe(true);
  expect(steps).toEqual([original]);
  expect(actions).toEqual([]);
  expect(cursor.advance(player)).toBe(true);
  expect(actions).toEqual(['skip', 'openDraft', 'reroll', 'later', 'pause', 'resume']);
  expect(steps[1]).toEqual(input);
  expect(cursor.advance(player)).toBe(false);
});

test('a rejected draft stops at its index without retrying or stepping', () => {
  const tape = new Tape();
  tape.action(combat, { kind: 'openDraft' });
  tape.action(combat, { kind: 'choose', card: 'rotor' });
  tape.step(combat, idle);
  const cursor = new TapeCursor(tape.entries);
  const attempted: string[] = [];
  const player: PlaybackTarget = {
    ...combat,
    action(action) {
      attempted.push(action.kind);
      return action.kind === 'choose' ? 'missing card' : true;
    },
    step() {
      throw new Error('unexpected step');
    },
  };
  expect(() => cursor.advance(player)).toThrow('tape[1]: choose: missing card');
  expect(() => cursor.advance(player)).toThrow('tape[1]');
  expect(attempted).toEqual(['openDraft', 'choose']);
  expect(cursor.index).toBe(1);
});

test('missing actions and a clock mismatch fail before a later step can run', () => {
  const tape = new Tape();
  const at = { x: 3, z: -2 };
  tape.action(prep, { kind: 'place', build: 'tap', at });
  at.x = 4;
  tape.step(prep, idle);
  const player: PlaybackTarget = {
    ...prep,
    action(action) {
      return action.kind === 'place' && action.at.x === 3;
    },
    step() {
      return false;
    },
  };
  const missing = new TapeCursor(tape.entries.slice(1));
  expect(() => missing.advance(player)).toThrow('tape[0]: missing');
  const late = new TapeCursor(tape.entries);
  expect(() => late.advance({ ...player, combatTick: 1 })).toThrow('tape[0]: expected prep@0');
  const blocked = new TapeCursor(tape.entries);
  expect(() => blocked.advance(player)).toThrow('tape[1]: step: blocked');
});
