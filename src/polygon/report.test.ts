import { expect, test } from 'bun:test';
import { calibration } from './calibration.test-helper';
import { Ledger } from './ledger';
import { Observation } from './observe';
import { amount, resolution, Timeline } from './timeline';
import { STEP } from '../game';

test('timeline grows with real contact and never replays old damage into a new sample', () => {
  const ledger = new Ledger();
  const { game, input, target } = calibration(ledger);
  const line = new Timeline(60, target.id);
  for (let i = 0; i < 60; i++) {
    game.step(STEP, input);
    line.append(ledger.events, i + 1);
  }
  const hit = line.contacts.get(target.id)!;
  expect(hit.damage).toBeCloseTo(100000 - target.hp, 6);
  expect(hit.damage).toBeGreaterThan(0);
  expect(line.rows.every((e) => e.targetId === target.id)).toBe(true);
  const prefix = new Timeline(60, target.id);
  prefix.append(ledger.events, hit.first!);
  expect(prefix.contacts.has(target.id)).toBe(false);
  prefix.append(ledger.events, hit.first! + 1);
  expect(prefix.contacts.get(target.id)!.damage).toBeGreaterThan(0);
  expect(prefix.contacts.get(target.id)!.damage).toBeLessThan(hit.damage);
});

test('separate parts on a shared pool retain independent filters, including blocked reasons', () => {
  const ledger = new Ledger();
  const events = new Observation(ledger, () => 0);
  events.impact('needle', 'yokaiPart', 'arm', 50, 50, 5, { poolId: 'case', reason: 'guard' });
  events.impact('pulse', 'yokaiPart', 'body', 50, 46, 4, { poolId: 'case' });
  const view = new Timeline(10, 'arm');
  view.append(ledger.events, 1);
  expect(view.contacts.get('arm')?.first).toBeNull();
  expect(view.contacts.get('body')?.first).toBe(0);
  expect(view.rows).toHaveLength(1);
  expect(resolution(view.rows[0])).toContain('guard');
  expect(amount(view.contacts.get('arm')?.first)).toBe('—');
});

test('adjacent tick zero edits and lock intervals survive timeline compression and source filtering', () => {
  const ledger = new Ledger();
  const events = new Observation(ledger, () => 0);
  events.emit('rail', 1, { kind: 'intent', state: 'lock', duration: 30 });
  events.emit('lab', 1, { kind: 'edit', key: 'test', before: 1, after: 2 });
  events.resource('tap', 'water', 20, 25);
  events.resource('pulse', 'water', 25, 17);
  const view = new Timeline(60);
  view.append(ledger.events, 1);
  const lock = view.bars.get('lock')!;
  expect(lock.indexOf(0)).toBe(lock.length / 2);
  expect(view.bars.get('edit')![0]).toBe(1);
  expect(view.bars.get('refill')![0]).toBe(1);
  const pulse = new Timeline(60, undefined, 'pulse');
  pulse.append(ledger.events, 1);
  expect(pulse.bars.get('refill')!.includes(1)).toBe(false);
  expect(pulse.edits).toBe(1);
});
