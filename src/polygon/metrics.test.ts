import { expect, test } from 'bun:test';
import { Game, STEP } from '../game';
import { calibration } from './calibration.test-helper';
import { scriptedInput } from './controllers';
import { fixture } from './fixtures';
import { Ledger } from './ledger';
import { Metrics, measure, metrics } from './metrics';
import { Observation } from './observe';
import { TrialSession } from './session';

function trace() {
  const meter = new Metrics();
  const ledger = new Ledger(meter);
  let tick = 0;
  const observe = new Observation(ledger, () => tick);
  return {
    meter,
    ledger,
    observe,
    at(time: number) {
      tick = time;
    },
  };
}

test('Pulse family: roots are an alternative view, not an extra damage award', () => {
  const { ledger, observe, at, meter } = trace();
  const pulse = observe.activate('mech', 'pulse', undefined, 1, 2);
  observe.emit(pulse, 'mech', { kind: 'action', result: 'accepted', cost: 8 });
  observe.resource(pulse, 'water', 8, 0);
  at(12);
  observe.impact(pulse, 'unit', 4, 25, 0, 50, { mitigated: 10, absorbed: 5 });
  at(42);
  observe.impact(observe.activate('mech', 'echo', pulse), 'unit', 5, 30, 18, 12);
  const before = measure(ledger.events, 42);
  expect(before).toMatchObject({
    effective: 25,
    peakDps: null,
    openingDps: null,
    raw: 40,
    overkill: 10,
    kills: 1,
  });
  const report = meter.read(1800);
  expect(report).toEqual(measure(ledger.events, 1800));
  expect(report).toMatchObject({
    effective: 37,
    peakDps: 37,
    peakStart: 0,
    rollingDps: 0,
    firstHit: 12,
    firstKill: 12,
    hpPerLiter: 4.625,
  });
  expect(report.openingDps).toBeCloseTo(12.33, 2);
  expect(report.sustainedDps).toBeCloseTo(1.23, 2);
  expect(report.roots[pulse.root]).toBe(37);
  expect(report.sources.echo.hpPerLiter).toBeNull();
  expect(report.activations[pulse.activation]).toMatchObject({
    targets: [4],
    effective: 25,
    accepted: true,
    waterSpent: 8,
  });
});

test('moving crest uses simultaneous damage, with threshold ties assigned to the first complete window', () => {
  const { observe, at, meter, ledger } = trace();
  for (const [tick, amount] of [
    [0, 7],
    [59, 3],
    [60, 8],
    [119, 3],
    [180, 10],
  ]) {
    at(tick);
    observe.impact(tick === 0 ? 'echo' : 'pulse', 'unit', 1, 20, 20 - amount, amount);
  }
  const streamed = meter.read(181);
  expect(streamed).toMatchObject({ peakDps: 11, peakStart: 1, openingDps: 7, rollingDps: 10 });
  expect(streamed.sources.pulse.peakDps).toBe(11);
  expect(streamed.sources.echo.peakDps).toBe(7);
  expect(measure(ledger.events, 60).rollingDps).toBe(10);
  expect(measure(ledger.events, 61).rollingDps).toBe(11);
});

test('the same early failure pads a fixed trial but has no incomplete windows in encounter play', () => {
  const { meter, observe } = trace();
  observe.impact('needle', 'unit', 1, 100, 90, 10);
  observe.impact('rivet', 'mech', 'mech', 8, 0, 10, { actorId: 7 });
  const encounter = meter.read(30);
  expect(encounter).toMatchObject({
    effective: 10,
    kills: 0,
    sustainedDps: 20,
    openingDps: null,
    rollingDps: null,
    peakDps: null,
  });
  expect(encounter.incoming.mech).toMatchObject({ effective: 8, overkill: 2, kills: 1 });
  expect(meter.read(30, 1800)).toMatchObject({
    elapsedTicks: 30,
    sustainedDps: 1 / 3,
    openingDps: 10 / 3,
    peakDps: 10,
    peakStart: 0,
  });
});

test('overlapping control counts actual victim-ticks up to death, not announced lengths', () => {
  const { meter, observe, at } = trace();
  observe.emit('W01', 7, { kind: 'status', status: 'slow', duration: 36 });
  at(10);
  observe.emit('W01', 7, { kind: 'status', status: 'slow', duration: 36 });
  observe.emit('pulse', 7, { kind: 'status', status: 'stun', duration: 8, distance: -1 });
  observe.emit('W01', 8, { kind: 'status', status: 'slow', duration: 36 });
  at(19);
  observe.impact('needle', 'unit', 7, 3, 0, 4);
  const result = meter.read(30, 1800);
  expect(result.statuses.durations).toMatchObject({ impaired: 40, slow: 40, stun: 8 });
  expect(result.statuses.displacement[7]).toBe(-1);
});

test('parking and reclaim move existing stock, expiry and overflow do not enter the action denominator', () => {
  const { observe, at, meter } = trace();
  observe.resource('tap', 'water', 0, 40);
  observe.resource('G11', 'water', 40, 28);
  observe.resource('G11', 'cart', 0, 12, 'cart');
  expect(meter.read(1).water).toMatchObject({ inflow: 40, closing: 28, cart: 12, spent: 0 });
  at(1);
  observe.resource('G11', 'cart', 12, 0, 'cart');
  observe.resource('G11', 'water', 28, 38, 'mech', 2);
  observe.resource('pulse', 'water', 38, 30);
  at(2);
  observe.resource('G11', 'water', 30, 18);
  observe.resource('G11', 'cart', 0, 12, 'cart');
  at(3);
  observe.resource('G11', 'cart', 12, 0, 'cart');
  const report = meter.read(4);
  expect(report.water).toMatchObject({
    inflow: 40,
    cart: 0,
    spent: 8,
    closing: 18,
    overflow: 2,
    lost: 14,
    reclaimed: 10,
    parked: 24,
  });
  expect(report.sources.G11.waterSpent).toBe(0);
  expect(report.waterSpent).toBe(8);
  expect(() => observe.resource('test', 'water', 19, 0)).toThrow('event 9 at tick 3');
});

test('live Pulse finishes a sprayed target exactly once, including the final debit', () => {
  const ledger = new Ledger();
  const { game, input, target } = calibration(ledger);
  game.player.z = target.z - 2;
  target.hp = 13;
  game.player.water = 40;
  for (let i = 0; i < 16; i++) game.step(STEP, input);
  expect(target.hp).toBeGreaterThan(0);
  game.step(STEP, { ...input, spray: false, pulse: true });
  const report = measure(ledger.events, game.combatTick);
  expect(report.kills).toBe(1);
  expect(report.effective).toBeCloseTo(13);
  expect(report.sources.narrow.effective).toBeGreaterThan(0);
  expect(report.sources.pulse.kills).toBe(1);
  const cast = Object.values(report.activations).find((c) => c.source === 'pulse' && c.accepted);
  expect(cast).toMatchObject({ waterSpent: 8, hits: 1, targets: [target.id] });
  expect(report.waterSpent).toBeCloseTo(40 - game.player.water);
});

test('live dry trickle persists after the last partial liter; no implied free water', () => {
  const meter = new Metrics();
  const { game, input } = calibration(new Ledger(meter, false));
  game.player.water = 0.1;
  for (let i = 0; i < 30; i++) game.step(STEP, input);
  const first = meter.read(30);
  for (let i = 0; i < 60; i++) game.step(STEP, input);
  const last = meter.read(90);
  expect(last.water).toMatchObject({ opening: 0.1, closing: 0, spent: 0.1 });
  expect(last.statuses.durations.dry).toBeGreaterThanOrEqual(89);
  expect(last.abilities.pulse.durations.unaffordable).toBe(90);
  expect(last.effective).toBeGreaterThan(first.effective);
  expect(last.rollingDps).toBeCloseTo(last.effective - first.effective);
  expect(last.rollingDps).toBeLessThan(36.3);
});

test('a real parried Railgun cannot earn damage or kill credit', () => {
  const ledger = new Ledger();
  const game = new Game(false, 41, false, 1, 'yokai', { observer: ledger });
  const boss = game.yokai!;
  game.skip();
  Object.assign(game.player, { x: boss.x, z: boss.z + 6, nozzle: 'hammer', mutator: 'railgun' });
  const input = { x: 0, z: 0, aim: boss, spray: true, burst: false, pulse: false };
  for (let i = 0; i < 60; i++) game.step(STEP, input);
  expect(boss.parry).toBeGreaterThan(0);
  const report = measure(ledger.events, 60);
  expect(report.waterSpent).toBeGreaterThan(0);
  expect(report).toMatchObject({ effective: 0, kills: 0, peakDps: 0, firstKill: null });
});

test('F1: incremental UI samples, streamed experiment and retained tape agree through clear and reset', () => {
  const spec = fixture('F1');
  const front = { ...spec.spawns[0], hp: 42 };
  const recipe = { ...spec, terminal: 'clear' as const, spawns: [front] };
  let collector = new Metrics();
  const session = new TrialSession(recipe, { observer: () => collector });
  const input = { x: 0, z: 0, spray: true, burst: false, pulse: false, aim: front.position };
  for (let i = 0; i < 60; i++) {
    session.advance(input);
    if (i % 7 === 0) metrics(session);
  }
  const a = metrics(session);
  expect(a.waterSpent).toBeCloseTo(7.92);
  expect(a.unresolved).toEqual([session.game.enemies[0].id]);
  expect(a.peakDps).toBeGreaterThan(0);
  expect(a).toEqual(collector.summary(session));
  for (let i = 0; i < 60 && !session.reason; i++) session.advance(input);
  const b = metrics(session);
  expect(b).toEqual(collector.summary(session));
  expect(b.reason).toBe('clear');
  expect(b.effective).toBeCloseTo(42);
  expect(b.priorityKill).toBe(b.elapsedTicks - 1);
  expect(b.openingDps).toBeNull();
  expect(b.rollingDps).toBeCloseTo(measure(session.ledger.events, b.elapsedTicks).rollingDps!);
  expect(a.kills).toBe(0);
  collector = new Metrics();
  session.reset();
  expect(metrics(session)).toMatchObject({
    effective: 0,
    waterSpent: 0,
    elapsedTicks: 0,
    peakDps: null,
    reason: null,
  });
});

test('phase, defense and opportunity counts separate breaks, hits, arrival cost and repair', () => {
  const { observe, at, meter } = trace();
  const spawn = { role: 'clerk', opportunity: 'manifest-3', cost: 2 };
  observe.emit('clerk', 4, { kind: 'arrival', ...spawn });
  observe.emit('clerk', 4, { kind: 'spawn', ...spawn });
  observe.emit('clerk', 4, { kind: 'status', status: 'contact', duration: 1 });
  observe.emit('receiver', 2, { kind: 'phase', phase: 'exposed', wave: 19 });
  at(2);
  observe.impact('needle', 'coupling', 2, 40, 36, 4);
  observe.impact('sprinkler', 'coupling', 2, 36, 34, 2);
  observe.impact('strike', 'property', 0, 150, 144, 6, { actorId: 4 });
  observe.resource('repair', 'hp', 144, 150, 0);
  observe.resource('repair', 'cp', 100, 88);
  at(5);
  observe.emit('receiver', 2, { kind: 'phase', phase: 'bypass', wave: 19 });
  const result = meter.read(10);
  expect(result).toMatchObject({
    effective: 6,
    propertyLoss: 6,
    cpSpent: 12,
    firstBreach: 2,
    paidSpend: 2,
    bodies: 1,
    failedRedirects: 1,
  });
  expect(result.openings).toEqual([{ pad: 2, start: 0, usefulTicks: 1, hpLost: 6 }]);
  expect(result.threats[4].delay).toBe(2);
});

test('F6 real tap and cart reconcile while parked, then stock expires once', () => {
  const session = new TrialSession(fixture('F6', { variant: 'cart' }));
  for (let i = 0; i < 570; i++) session.advance(scriptedInput(session));
  const { water } = metrics(session);
  expect(water.cart).toBe(12);
  expect(water.spent).toBeCloseTo(39.6);
  expect(water.inflow).toBeCloseTo(water.received.tap);
  expect(40 + water.inflow - water.spent).toBeCloseTo(session.game.player.water + 12);
  for (let i = 0; i < 600; i++) session.advance(scriptedInput(session));
  const final = metrics(session);
  expect(final.water).toMatchObject({ lost: 12, cart: 0, reclaimed: 0 });
  expect(final.sources.G11.waterSpent).toBe(0);
});

test('passive uptime excludes ineligible intervals and a rejected use does not imply readiness', () => {
  const { observe, at, meter } = trace();
  observe.emit('tool', 'mech', { kind: 'status', status: 'active', duration: 30 });
  at(20);
  observe.emit('tool', 'mech', { kind: 'status', status: 'eligible', duration: 40 });
  at(40);
  observe.emit('tool', 'mech', { kind: 'status', status: 'active', duration: 30 });
  observe.emit('tool', 'mech', { kind: 'action', result: 'rejected', reason: 'unaffordable' });
  const tool = meter.read(70).abilities.tool;
  expect(tool.uptime).toBe(0.75);
  expect(tool.rejections.unaffordable).toBe(1);
  expect(tool.lastReady).toBeNull();
});

test('F7 mid-opening checkpoint counts contact ticks, not the pre-roll or jet travel', () => {
  const session = new TrialSession(fixture('F7', { variant: 'receiver-2-exposed' }));
  const pump = session.game.receiver!;
  const hp = pump.couplings[1].hp;
  for (let i = 0; i < 50; i++) session.advance(scriptedInput(session));
  const result = metrics(session);
  expect(result.phase).toBe('exposed');
  expect(result.openings).toHaveLength(1);
  const opening = result.openings[0];
  expect(opening).toMatchObject({ pad: 2, start: 0 });
  expect(opening.usefulTicks).toBeGreaterThan(0);
  expect(opening.usefulTicks).toBeLessThan(50);
  expect(opening.hpLost).toBeCloseTo(hp - pump.couplings[1].hp);
  expect(result.effective).toBeCloseTo(opening.hpLost);
});
