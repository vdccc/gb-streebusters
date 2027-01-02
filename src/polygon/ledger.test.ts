import { expect, test } from 'bun:test';
import { Ledger } from './ledger';
import { Observation } from './observe';
import { calibration } from './calibration.test-helper';
import { STEP } from '../game';
import { applyEdits } from '../rules';

test('Pulse and delayed Echo credit actual HP once, retaining launch slot and rank', () => {
  const ledger = new Ledger();
  let tick = 12;
  const observe = new Observation(ledger, () => tick);
  const pulse = observe.activate('mech', 'pulse', undefined, 0, 2);
  observe.resource(pulse, 'water', 8, 0);
  observe.impact(pulse, 'unit', 4, 25, 0, 50, { mitigated: 10, absorbed: 5, manual: true });
  tick = 42;
  const echo = observe.activate('mech', 'echo', pulse);
  observe.impact(echo, 'unit', 6, 30, 18, 12);

  const impacts = ledger.events.filter((event) => event.kind === 'impact');
  expect(impacts[0]).toMatchObject({ tick: 12, effective: 25, overkill: 10, killed: true });
  expect(ledger.events[2]).toMatchObject({ kind: 'death', poolId: 4, activation: pulse.activation });
  expect(impacts[1]).toMatchObject({
    tick: 42,
    seq: 3,
    slot: 0,
    rank: 2,
    secondary: true,
    parent: pulse.activation,
    root: pulse.root,
  });
  const total = impacts.reduce((sum, hit) => sum + hit.effective, 0);
  expect(total).toBe(37);
  expect(total / 8).toBe(4.625);
});

test('returned bolt changes owner without losing the original shooter or pool identity', () => {
  const ledger = new Ledger();
  const observe = new Observation(ledger, () => 0);
  const shot = observe.activate(9, 'rivet');
  observe.emit(shot, 'mech', { kind: 'intent', state: 'commit', duration: 0 });
  const bounce = observe.activate('mech', 'return', shot);
  const fragment = observe.activate('mech', 'fragment', bounce);
  observe.impact(fragment, 'yokaiPart', 'left', 2, -3, 10, { poolId: 'body', actorId: 9 });
  expect(ledger.events[1]).toMatchObject({
    owner: 'mech',
    actorId: 9,
    root: shot.activation,
    parent: bounce.activation,
    targetId: 'left',
    poolId: 'body',
    effective: 2,
    mitigated: 5,
    overkill: 3,
    after: 0,
  });
});

test('streamed trials report overflow and full blocks without retaining history or crediting kills', () => {
  const sink = new Ledger();
  const ledger = new Ledger(sink, false);
  const observe = new Observation(ledger, () => 3);
  observe.resource('tap', 'water', 300, 300);
  observe.resource('tap', 'water', 300, 300, 'mech', 2);
  observe.impact('needle', 'coupling', 1, 72.6, 72.6, 0.605, { reason: 'shutter' });
  expect(ledger.events).toEqual([]);
  expect(sink.events).toMatchObject([
    { kind: 'resource', overflow: 2 },
    { kind: 'impact', mitigated: 0.605, effective: 0, killed: false, reason: 'shutter' },
  ]);
});

test('stops at the first unbalanced hit or out-of-order event, preserving earlier evidence', () => {
  const ledger = new Ledger();
  const observe = new Observation(ledger, () => 30);
  const options = ['later', 'reroll'];
  observe.emit('draft', 'mech', { kind: 'decision', choice: 'later', options });
  options.pop();
  expect(() => observe.impact('jet', 'unit', 4, 25, 18, 5)).toThrow('event 1 at tick 30');
  expect(ledger.events).toMatchObject([{ options: ['later', 'reroll'] }]);
  const first = ledger.events[0];
  expect(() => ledger.record(first)).toThrow('sequence');
  expect(() => ledger.record({ ...first, seq: 1, tick: 29 })).toThrow('tick 29');
});

test('one second of steady Needle contact conserves stock with observation on and off', () => {
  const ledger = new Ledger();
  const observed = calibration(ledger);
  const control = calibration();
  for (const { game, input } of [observed, control]) {
    for (let i = 0; i < 30; i++) game.step(STEP, input);
  }
  const { game, target, input } = observed;
  const hp = target.hp;
  const water = game.player.water;
  const start = ledger.events.length;
  for (let i = 0; i < 60; i++) {
    game.step(STEP, input);
    control.game.step(STEP, input);
  }
  expect(hp - target.hp).toBeCloseTo(27.06, 6);
  expect(water - game.player.water).toBeCloseTo(8.46, 6);
  expect(control.target.hp).toBe(target.hp);
  expect(control.game.player.water).toBe(game.player.water);
  const events = ledger.events.slice(start);
  expect(events.reduce((n, e) => n + (e.kind === 'impact' ? e.effective : 0), 0)).toBeCloseTo(27.06, 6);
  game.rules = applyEdits(game.rules, [{ kind: 'number', key: 'nozzle.narrow.damage', value: 2 }]);
  game.step(STEP, input);
  expect(control.target.hp - target.hp).toBeCloseTo(1.1, 6);
});
