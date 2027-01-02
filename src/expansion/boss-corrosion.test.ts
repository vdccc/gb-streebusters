import { expect, test } from 'bun:test';
import {
  FULL_RUST,
  GRIND_WINDOW,
  RUST_HOLD,
  RUST_STUN,
  isFullyRusted,
  rustSlow,
  rustStrength,
} from '../corrosion';
import { Game } from '../game';
import { CORROSION_SOFTEN } from '../hardness';
import { applyEdits, DEFAULT_RULES, type RuleEdit } from '../rules';
import { SpiderCrane } from '../spider-crane';
import { ThreatRack } from '../threats';
import { Yokai } from '../yokai';
import type { Frame } from './behavior';
import { entries, hydrogenicBurstDamage } from './water-charges';

function lane(extra: readonly RuleEdit[] = []) {
  const rules = applyEdits(DEFAULT_RULES, [
    { kind: 'number', key: 'mechanic.W06.missChance', value: 0 },
    ...extra,
  ]);
  const game = new Game(false, 41, false, 1, 'campaign', { trial: true, rules });
  for (const tile of game.map.tiles) tile.solid = false;
  game.scenery.impact({ x: 0, z: 0 }, 64, 250);
  Object.assign(game.player, { x: 0.5, z: 0.5, water: 1000, tank: 1000, nozzle: 'conductor' });
  const effect = entries.W06.behavior.create();
  const frame: Frame = {
    aim: { x: 1, z: 0 },
    selected: true,
    held: true,
    paid: false,
    rank: 1,
    input: {
      x: 0,
      z: 0,
      aim: { x: 12, z: 0.5 },
      spray: true,
      pulse: false,
      burst: false,
      refill: false,
    },
  };
  function ticks(n: number, held = true, selected = true) {
    frame.selected = selected;
    frame.held = held;
    for (let i = 0; i < n; i++) {
      frame.paid = false;
      effect.fire!(game.combat, frame);
      game.combatTick++;
    }
  }
  function ability(source: 'pulse' | 'counterjet') {
    effect.ability!(game.combat, source);
  }
  function select(id: string) {
    Object.assign(game.player, { mutator: id });
  }
  return { game, effect, frame, ticks, ability, select };
}

function exposedCrane(game: Game) {
  const boss = new SpiderCrane(game);
  boss.phase = 'exposed';
  boss.exposedPart = 1;
  const face = boss.couplings[0];
  Object.assign(face, { x: 2.2, z: 0.5, hp: 1000 });
  game.receiver = boss;
  return { boss, face };
}

function yokaiBody(game: Game) {
  const boss = new Yokai(game);
  game.yokai = boss;
  boss.x = 0.5;
  boss.z = 0.5;
  for (const part of boss.targets) Object.assign(part, { x: -20, z: -20 });
  const body = boss.parts.body;
  Object.assign(body, { x: 3, z: 0.5, hp: 1000, capacity: 1000 });
  return { boss, body };
}

test('Oxygenic corrodes, slows and softens a crane coupling without exploding', () => {
  const { game, ticks, ability, select } = lane();
  select('M29');
  const { boss, face } = exposedCrane(game);
  ticks(1);
  ticks(130, false);
  expect(face.corrosion).toBeCloseTo(FULL_RUST, 5);
  expect(isFullyRusted(face.corrosion)).toBe(true);
  expect(face.rustRank).toBe(1);
  expect(face.stun ?? 0).toBe(0);
  expect(face.rustStunned).toBe(false);
  expect(boss.actionSlow).toBeCloseTo(rustSlow(1) * rustStrength(face.corrosion), 5);
  expect(boss.actionSlow).toBeGreaterThan(0.3);
  const attached = face.hp;
  ability('pulse');
  ability('counterjet');
  expect(face.hp).toBe(attached);
  expect(game.events.filter((event) => event.kind === 'burst')).toHaveLength(0);

  face.hp = 100;
  const dealt = boss.damage(face, 10);
  expect(dealt).toBeCloseTo(10 * (1 + CORROSION_SOFTEN), 5);
  expect(dealt).toBeGreaterThan(10);
});

test('Oxygenic uses all fitted corrosion gear on crane couplings', () => {
  const fallback = lane();
  fallback.select('M29');
  const plain = exposedCrane(fallback.game);
  fallback.ticks(1);
  fallback.ticks(130, false);
  expect(plain.face.corrosion).toBeCloseTo(FULL_RUST, 5);
  expect(plain.face.rustRank).toBe(1);
  expect(plain.boss.actionSlow).toBeCloseTo(rustSlow(1), 5);
  expect(plain.boss.stunned).toBe(false);

  const geared = lane();
  geared.select('M29');
  geared.game.survivors.rank.rust = 4;
  geared.game.survivors.grinding = true;
  const fitted = exposedCrane(geared.game);
  geared.ticks(1);
  geared.ticks(130, false);
  expect(fitted.face.corrosion).toBeCloseTo(FULL_RUST, 5);
  expect(fitted.face.rustStunned).toBe(true);
  expect(fitted.face.stun).toBeCloseTo(RUST_STUN, 5);
  expect(fitted.face.rustHold).toBeGreaterThanOrEqual(GRIND_WINDOW);
  expect(fitted.boss.actionSlow).toBeCloseTo(rustSlow(4), 5);
  expect(fitted.boss.stunned).toBe(true);
});

test('Grinding Paste speeds Oxygenic corrosion on crane couplings', () => {
  function measure(grinding: boolean) {
    const run = lane();
    run.select('M29');
    run.game.survivors.rank.rust = 1;
    run.game.survivors.grinding = grinding;
    const { face } = exposedCrane(run.game);
    run.ticks(1);
    run.ticks(40, false);
    return face.corrosion ?? 0;
  }
  expect(measure(true)).toBeGreaterThan(measure(false) * 1.4);
});

test('rust slows the crane clock, rank IV freezes it, and decay clears the state', () => {
  const slow = lane();
  const { boss, face } = exposedCrane(slow.game);
  const full = boss.remaining;
  face.corrosion = FULL_RUST;
  face.rustRank = 1;
  face.rustHold = RUST_HOLD;
  boss.step();
  expect(boss.remaining).toBeCloseTo(full - (1 - rustSlow(1)), 6);

  face.stun = RUST_STUN;
  face.rustStunned = true;
  const held = boss.remaining;
  for (let i = 0; i < 30; i++) boss.step();
  expect(boss.remaining).toBe(held);
  expect(face.stun).toBe(0);
  boss.step();
  expect(boss.remaining).toBeLessThan(held);

  face.rustHold = 0;
  face.corrosion = 0.01;
  boss.step();
  expect(face.corrosion).toBe(0);
  expect(face.rustStunned).toBe(false);
  expect(boss.actionSlow).toBe(0);
});

test('rusted, stunned crane parts still break and reach shutdown without a softlock', () => {
  const { game } = lane();
  const boss = new SpiderCrane(game);
  game.receiver = boss;
  for (const face of boss.couplings) {
    face.corrosion = FULL_RUST;
    face.rustRank = 4;
    face.rustStunned = true;
  }
  let stunned = false;
  let guard = 0;
  while (!boss.done && guard++ < 6000) {
    boss.beforeMove();
    boss.step();
    const active = boss.active;
    if (!active) continue;
    if (!stunned) {
      active.stun = RUST_STUN;
      stunned = true;
    }
    boss.damage(active, 1000);
  }
  expect(boss.done).toBe(true);
  expect(guard).toBeLessThan(6000);
  expect(boss.phase).toBe('shutdown');
  expect(boss.active).toBeUndefined();
});

test('Oxygenic attaches to Yokai parts, corrodes the case and survives swapping away', () => {
  const { game, ticks, ability, select } = lane();
  select('M29');
  const { boss, body } = yokaiBody(game);
  ticks(1);
  ticks(30, false);
  expect(body.corrosion ?? 0).toBeGreaterThan(0);
  expect(boss.rust).toBeGreaterThan(0);
  const beforeSwap = body.corrosion!;

  select('standard');
  ticks(100, false, false);
  expect(body.corrosion).toBeGreaterThan(beforeSwap);
  expect(body.corrosion).toBeCloseTo(FULL_RUST, 5);
  expect(isFullyRusted(body.corrosion)).toBe(true);
  expect(boss.rust).toBeCloseTo(1, 5);
  expect(boss.actionSlow).toBeCloseTo(rustSlow(1), 5);

  const attached = body.hp;
  ability('pulse');
  ability('counterjet');
  expect(body.hp).toBe(attached);
  expect(game.events.filter((event) => event.kind === 'burst')).toHaveLength(0);

  body.hp = 1000;
  const before = body.hp;
  boss.damage(body, 10, 0, null);
  expect(before - body.hp).toBeCloseTo(10 * (1 + CORROSION_SOFTEN), 6);
});

test('Oxygenic gear effects and rank IV stun work on Yokai parts', () => {
  function measure(grinding: boolean) {
    const run = lane();
    run.select('M29');
    run.game.survivors.rank.rust = 1;
    run.game.survivors.grinding = grinding;
    const { body } = yokaiBody(run.game);
    run.ticks(1);
    run.ticks(40, false);
    return body.corrosion ?? 0;
  }
  expect(measure(true)).toBeGreaterThan(measure(false) * 1.4);

  const { game, ticks, select } = lane();
  select('M29');
  game.survivors.rank.rust = 4;
  game.survivors.grinding = true;
  const { boss, body } = yokaiBody(game);
  ticks(1);
  ticks(130, false);
  expect(body.corrosion).toBeCloseTo(FULL_RUST, 5);
  expect(body.rustStunned).toBe(true);
  expect(body.stun).toBeCloseTo(RUST_STUN, 5);
  expect(body.rustHold).toBeGreaterThanOrEqual(GRIND_WINDOW);
  expect(boss.actionSlow).toBeCloseTo(rustSlow(4), 5);
  expect(boss.stunned).toBe(true);

  boss.action = 'slash';
  boss.winding = true;
  boss.progress = 0;
  const threats = new ThreatRack();
  for (let i = 0; i < 10; i++) boss.step(1 / 60, threats, () => {}, false);
  expect(boss.progress).toBe(0);
  for (let i = 0; i < 20; i++) boss.step(1 / 60, threats, () => {}, false);
  expect(body.stun).toBe(0);
  expect(boss.progress).toBe(0);
  boss.step(1 / 60, threats, () => {}, false);
  expect(boss.progress).toBeGreaterThan(0);
});

test('Oxygenic corrodes and softens a Yokai limb part without rusting the case', () => {
  const { game, ticks, select } = lane();
  select('M29');
  const boss = new Yokai(game);
  game.yokai = boss;
  boss.x = 0.5;
  boss.z = 0.5;
  for (const part of boss.targets) Object.assign(part, { x: -20, z: -20 });
  const arm = boss.parts.arm;
  Object.assign(arm, { x: 3, z: 0.5, hp: 1000, capacity: 1000 });
  ticks(1);
  ticks(120, false);
  expect(arm.corrosion).toBeCloseTo(FULL_RUST, 5);
  expect(boss.rust).toBe(0);
  expect(boss.actionSlow).toBeCloseTo(rustSlow(1), 5);
  arm.hp = 1000;
  boss.damage(arm, 10, 0, null);
  expect(1000 - arm.hp).toBeCloseTo(10 * (1 + CORROSION_SOFTEN), 6);
});

type EffectExtra = Record<string, unknown>;
const extra = (mark: unknown) => mark as EffectExtra;

test('Oxygenic blows continuous bubbles in uniform random cone directions and marks the corroded crane part at its own position', () => {
  const flying = lane([
    { kind: 'number', key: 'mechanic.W06.interval', value: 1 },
    { kind: 'number', key: 'mechanic.W06.cost', value: 0 },
  ]);
  flying.select('M29');
  const sequence = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];
  flying.game.random = () => sequence.shift()!;
  const angles = new Map<number, number>();
  flying.frame.held = true;
  flying.ticks(1);
  expect(flying.frame.paid).toBe(true);
  for (const m of flying.game.effects)
    if (m.source === 'W06' && extra(m).bubble === true && extra(m).born === 0)
      angles.set(extra(m).bubbleId as number, extra(m).angle as number);
  expect(angles.size).toBe(entries.W06.tuning.bubbles.shipped);
  expect([...angles.values()].map((a) => Math.round(a * 1000) / 1000)).toEqual(
    [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9].map(
      (r) => Math.round((r * 2 - 1) * 0.48 * 1000) / 1000,
    ),
  );

  const { game, ticks, select } = lane();
  select('M29');
  const { face } = exposedCrane(game);
  ticks(30);
  expect(face.hp).toBeLessThan(1000);
  game.effects.length = 0;
  ticks(1, false);
  const marker = game.effects.find(
    (m) => m.source === 'W06' && m.shape === 'disk' && extra(m).bubble !== true && m.target === face.id,
  );
  expect(marker).toBeDefined();
  expect(marker!.x).toBeCloseTo(face.x, 5);
  expect(marker!.z).toBeCloseTo(face.z, 5);
  expect(marker!.radius).toBeCloseTo(0.16, 5);
  expect(extra(marker!).bubbles as number).toBeGreaterThan(0);
  expect(extra(marker!).oxygenic).toBe(true);
});

test('basic Hydrogenic still detonates bubbles on a Yokai part', () => {
  const { game, ticks, ability } = lane();
  const { body } = yokaiBody(game);
  ticks(1);
  ticks(30, false);
  expect(body.hp).toBeLessThan(1000);
  let count = 0;
  for (let i = game.effects.length - 1; i >= 0; i--) {
    const mark = game.effects[i] as unknown as Record<string, unknown>;
    if (
      mark.source === 'W06' &&
      mark.shape === 'disk' &&
      mark.bubble !== true &&
      mark.target === body.id
    ) {
      count = Number(mark.bubbles ?? 0);
      break;
    }
  }
  expect(count).toBeGreaterThan(0);
  const attached = body.hp;
  ability('pulse');
  expect(game.events.filter((event) => event.kind === 'burst')).toHaveLength(1);
  expect(attached - body.hp).toBeCloseTo(
    hydrogenicBurstDamage(count, entries.W06.tuning.burst.shipped),
    5,
  );
  const after = body.hp;
  ability('pulse');
  expect(body.hp).toBe(after);
  expect(game.events.filter((event) => event.kind === 'burst')).toHaveLength(1);
});

test('Hydrogenic caps a Yokai part at 15 bubbles and keeps the 240 HP burst ceiling', () => {
  const { game, ticks, ability } = lane();
  const { body } = yokaiBody(game);
  ticks(320, true);
  let count = 0;
  for (let i = game.effects.length - 1; i >= 0; i--) {
    const mark = game.effects[i] as unknown as Record<string, unknown>;
    if (
      mark.source === 'W06' &&
      mark.shape === 'disk' &&
      mark.bubble !== true &&
      mark.target === body.id
    ) {
      count = Number(mark.bubbles ?? 0);
      break;
    }
  }
  expect(count).toBe(15);
  const before = body.hp;
  ability('pulse');
  expect(game.events.filter((event) => event.kind === 'burst')).toHaveLength(1);
  expect(before - body.hp).toBeCloseTo(240, 5);
  expect(before - body.hp).toBeCloseTo(hydrogenicBurstDamage(15, entries.W06.tuning.burst.shipped), 5);
  expect(body.wet).toBeGreaterThan(0);
});
