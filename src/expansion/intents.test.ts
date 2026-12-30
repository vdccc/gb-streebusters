import { expect, test } from 'bun:test';
import { IntentBoard, type IntentLock, type StreetSafety } from './intents';

const lane = { from: { x: -4, z: 0 }, to: { x: 4, z: 0 }, radius: 0.5 };
const street: StreetSafety = {
  tick: 0,
  player: { x: 0, z: 0 },
  walkSpeed: 4,
  radius: 0.4,
  blocked: () => false,
  refill: [],
  scheduled: [],
  usablePads: [],
};
const attack: IntentLock = { actorId: 7, kind: 'A01', strike: 48, end: 78, strips: [lane] };

test('dry walking exit must clear the full hull before impact and stay open', () => {
  const board = new IntentBoard();
  expect(board.reserve({ ...attack, strike: 13 }, street)).toBe(false);
  expect(board.reserve(attack, { ...street, blocked: (_x, z) => Math.abs(z) > 0.8 })).toBe(false);
  const scheduled: IntentLock[] = [
    { ...attack, actorId: 21, kind: 'A04', strips: [{ ...lane, radius: 4 }] },
  ];
  expect(board.reserve(attack, { ...street, scheduled })).toBe(false);
  expect(board.reserve(attack, street)).toBe(true);
  expect(board.reserve({ ...attack, kind: 'S01', actorId: 3 }, street)).toBe(false);
  board.release(attack.actorId);
  expect(board.reserve({ ...attack, kind: 'S01', actorId: 3 }, street)).toBe(true);
});

test('separate crossing, refill and last pad reservations survive same-tick contenders', () => {
  const board = new IntentBoard();
  const cross = { from: { x: 0, z: -5 }, to: { x: 0, z: 5 }, radius: 0.1 };
  const roller: IntentLock = { ...attack, actorId: 8, kind: 'roller', strips: [cross] };
  expect(board.reserve({ ...attack, kind: 'A02' }, { ...street, scheduled: [roller] })).toBe(false);
  for (const kind of ['A10', 'A12'] as const)
    expect(board.reserve({ ...attack, kind }, { ...street, refill: [cross] })).toBe(false);
  const pile: IntentLock = { ...attack, kind: 'A03' };
  expect(board.reserve(pile, { ...street, usablePads: [street.player] })).toBe(false);
  expect(board.reserve(pile, { ...street, usablePads: [street.player, cross.to] })).toBe(true);
});

test('stable priority protects a siege commitment until cancellation or expiry', () => {
  const board = new IntentBoard();
  const first: IntentLock = { ...attack, propertyIndex: 0, kind: 'A13' };
  const second: IntentLock = { ...first, actorId: 10, kind: 'A14' };
  const winners: number[] = [];
  board.commit([second, first], street, (lock) => winners.push(lock.actorId));
  expect(winners).toEqual([7]);
  expect(board.reserve(second, street)).toBe(false);
  expect(board.reserve({ ...second, strike: 120, end: 190 }, { ...street, tick: first.end })).toBe(true);
});

test('live caps include uncommitted bodies but release dead ones immediately', () => {
  const board = new IntentBoard();
  const enemies = [
    { hp: 1, kind: 'S01' },
    { hp: 1, kind: 'A01' },
    { hp: 1, kind: 'A03' },
  ];
  expect(board.canAdmit('A11', enemies)).toBe(false);
  expect(board.canAdmit('S08', enemies)).toBe(false);
  expect(board.canAdmit('sludge', enemies)).toBe(true);
  enemies[0].hp = enemies[1].hp = 0;
  expect(board.canAdmit('S08', enemies)).toBe(true);
  expect(board.canAdmit('A11', enemies)).toBe(true);
});
