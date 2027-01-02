import { expect, test } from 'bun:test';
import {
  castZap,
  DEFAULT_ZAP_CONFIG,
  ZAP_COOLDOWN_SECONDS,
  ZAP_JUMP_RANGE,
  ZAP_RANGE_CAP,
  ZAP_RANGE_SCALE,
  ZAP_SOAKED_DAMAGE,
  ZAP_UNSOAKED_DAMAGE,
  ZAP_UNSOAKED_SLOW,
  ZAP_UNSOAKED_SLOW_SECONDS,
  zapReach,
  ZapStream,
  type ZapConfig,
  type ZapInput,
  type ZapTarget,
  type ZapTickResult,
} from './zap';

const ORIGIN = { x: 0, z: 0 };

function bot(id: number, x: number, z: number, wet = false, radius = 0): ZapTarget {
  return { id, x, z, radius, wet };
}

function lcg(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function sequence(values: readonly number[]) {
  let index = 0;
  return () => values[index++ % values.length];
}

test('an unsoaked primary zaps every peer within jump range and stops after one layer', () => {
  const targets = [bot(1, 1, 0), bot(2, 3, 0), bot(3, 5, 0), bot(4, 10, 0)];
  const pulse = castZap({ origin: ORIGIN, primaryId: 1, targets, rng: () => 0 });

  expect(pulse.primaryId).toBe(1);
  expect(pulse.arcs.map((arc) => [arc.jump, arc.fromId, arc.toId])).toEqual([
    [0, null, 1],
    [1, 1, 2],
    [1, 1, 3],
  ]);
  expect(pulse.arcs).toHaveLength(3);
  for (const [index, expected] of [0.32, 0.24, 0.24].entries())
    expect(pulse.arcs[index].damage).toBeCloseTo(expected, 8);
  expect(pulse.arcs[0].soaked).toBe(false);
  expect(pulse.arcs[0].from).toEqual(ORIGIN);
  expect(pulse.arcs[0].to).toEqual({ x: 1, z: 0 });
  expect(pulse.effects.map((effect) => effect.id)).toEqual([1, 2, 3]);
  expect(pulse.effects).toHaveLength(3);
  for (const [index, expected] of [0.32, 0.24, 0.24].entries())
    expect(pulse.effects[index].damage).toBeCloseTo(expected, 8);
  expect(pulse.effects[0].scramble).toEqual({ dx: 1, dz: 0, duration: 0.9, speed: 1.6 });
  expect(pulse.effects[1].scramble).toEqual({ dx: 1, dz: 0, duration: 0.9, speed: 1.6 });
  for (const effect of pulse.effects)
    expect(effect.slow).toEqual({
      amount: ZAP_UNSOAKED_SLOW,
      duration: ZAP_UNSOAKED_SLOW_SECONDS,
    });
  expect(pulse.arcs.some((arc) => arc.toId === 4)).toBe(false);
  expect(pulse.effects.some((effect) => effect.id === 4)).toBe(false);
});

test('a soaked primary chains three jumps with linearly decaying significant damage', () => {
  const targets = [
    bot(1, 2, 0, true),
    bot(2, 5, 0, true),
    bot(3, 8, 0, true),
    bot(4, 11, 0, true),
    bot(5, 14, 0, true),
  ];
  const pulse = castZap({
    origin: ORIGIN,
    primaryId: 1,
    targets,
    config: { jumpRange: 4 },
    rng: () => 0.5,
  });

  expect(pulse.arcs.map((arc) => arc.jump)).toEqual([0, 1, 2, 3]);
  expect(pulse.arcs.map((arc) => arc.toId)).toEqual([1, 2, 3, 4]);
  expect(pulse.arcs.map((arc) => arc.fromId)).toEqual([null, 1, 2, 3]);
  expect(pulse.arcs.map((arc) => arc.damage)).toEqual([8, 6, 4, 2]);
  expect(pulse.arcs.every((arc) => arc.soaked)).toBe(true);
  expect(pulse.effects.map((effect) => effect.damage)).toEqual([8, 6, 4, 2]);
  expect(pulse.effects.every((effect) => effect.slow === null)).toBe(true);

  const dry = castZap({
    origin: ORIGIN,
    primaryId: 1,
    targets: [bot(1, 2, 0)],
    rng: () => 0,
  });
  expect(dry.arcs[0].damage).toBeCloseTo(ZAP_UNSOAKED_DAMAGE, 8);
  expect(dry.arcs[0].damage).toBeCloseTo(0.32, 8);
  expect(pulse.arcs[0].damage / dry.arcs[0].damage).toBeCloseTo(25, 8);
  expect(ZAP_SOAKED_DAMAGE / ZAP_UNSOAKED_DAMAGE).toBeCloseTo(25, 8);
});

test('chain selection chooses the fewest-jump path and breaks ties by distance then id', () => {
  const targets = [bot(1, 0, 0, true), bot(2, 2, 0, true), bot(3, 4.8, 0, true), bot(4, 2, 4.9, true)];
  const pulse = castZap({
    origin: { x: -1, z: 0 },
    primaryId: 1,
    targets,
    config: { jumpRange: 5 },
    rng: () => 0,
  });

  // C is directly in range of A (jump 1) even though B is closer to C;
  // D is only reachable through B (jump 2).
  expect(pulse.arcs.map((arc) => [arc.toId, arc.fromId, arc.jump, arc.damage])).toEqual([
    [1, null, 0, 8],
    [2, 1, 1, 6],
    [3, 1, 1, 6],
    [4, 2, 2, 4],
  ]);

  const tied = [bot(1, 1, 0, true), bot(7, 3, 2, true), bot(3, 3, -2, true)];
  const forward = castZap({
    origin: ORIGIN,
    primaryId: 1,
    targets: tied,
    config: { jumpRange: 4 },
    rng: () => 0,
  });
  const reversed = castZap({
    origin: ORIGIN,
    primaryId: 1,
    targets: [...tied].reverse(),
    config: { jumpRange: 4 },
    rng: () => 0,
  });
  expect(forward.arcs.map((arc) => arc.toId)).toEqual([1, 3, 7]);
  expect(reversed.arcs.map((arc) => arc.toId)).toEqual([1, 3, 7]);
});

test('a soaked primary branches to every peer in each layer with linear damage falloff', () => {
  const targets = [
    bot(1, 1, 0, true),
    bot(2, 2, 2, true),
    bot(3, 2, -2, true),
    bot(4, 0, 1, true),
    bot(5, 4, 2.5, true),
    bot(6, 4, -2.5, true),
    bot(7, 1, 4, true),
    bot(8, 3.5, 5.5, true),
    bot(9, 6, 2.5, true),
    bot(10, 8.5, 2.5, true),
  ];
  const pulse = castZap({
    origin: ORIGIN,
    primaryId: 1,
    targets,
    config: { jumpRange: 3 },
    rng: () => 0,
  });

  expect(pulse.arcs.map((arc) => [arc.jump, arc.fromId, arc.toId])).toEqual([
    [0, null, 1],
    [1, 1, 4],
    [1, 1, 2],
    [1, 1, 3],
    [2, 2, 5],
    [2, 3, 6],
    [2, 2, 7],
    [3, 5, 9],
    [3, 7, 8],
  ]);
  expect(pulse.arcs.map((arc) => arc.damage)).toEqual([8, 6, 6, 6, 4, 4, 4, 2, 2]);
  expect(new Set(pulse.arcs.map((arc) => arc.toId)).size).toBe(9);
  expect(pulse.arcs.some((arc) => arc.toId === 10)).toBe(false);
  expect(pulse.effects).toHaveLength(9);
  expect(pulse.effects.map((effect) => effect.damage)).toEqual([8, 6, 6, 6, 4, 4, 4, 2, 2]);
});

test('a branching graph uses the least-jump path and deterministic parent ties', () => {
  const targets = [
    bot(1, 0, 0, true),
    bot(2, 2, 0, true),
    bot(3, 0, 2, true),
    bot(4, 2, 2, true),
    bot(5, 4, 2, true),
    bot(6, -1.5, 1.5, true),
  ];
  const pulse = castZap({
    origin: ORIGIN,
    primaryId: 1,
    targets,
    config: { jumpRange: 2.5 },
    rng: () => 0,
  });

  // 6 is directly reachable from the primary, so it stays at jump 1 instead of
  // taking the shorter jump-2 edge from 2. 4 ties between 2 and 3; the earlier
  // layer-1 source (2) owns the parent arc.
  expect(pulse.arcs.map((arc) => [arc.jump, arc.fromId, arc.toId])).toEqual([
    [0, null, 1],
    [1, 1, 2],
    [1, 1, 3],
    [1, 1, 6],
    [2, 2, 4],
    [3, 4, 5],
  ]);
  expect(pulse.arcs.map((arc) => arc.damage)).toEqual([8, 6, 6, 6, 4, 2]);
});

test('no bot is zapped twice in one pulse, including duplicate target entries', () => {
  const targets = [bot(1, 0, 0, true), bot(2, 2, 0, true), bot(2, 2.5, 0, true), bot(3, 4, 0, true)];
  const pulse = castZap({
    origin: { x: -1, z: 0 },
    primaryId: 1,
    targets,
    config: { jumpRange: 5 },
    rng: () => 0,
  });

  expect(pulse.arcs.map((arc) => arc.toId)).toEqual([1, 2, 3]);
  expect(new Set(pulse.arcs.map((arc) => arc.toId)).size).toBe(3);
  expect(new Set(pulse.effects.map((effect) => effect.id)).size).toBe(3);
});

test('primary acquisition respects reduced reach, hull radius, aim cone and line of sight', () => {
  expect(zapReach(DEFAULT_ZAP_CONFIG.range)).toBe(7);
  const far = castZap({ origin: ORIGIN, targets: [bot(1, 7.001, 0)], rng: () => 0 });
  expect(far.primaryId).toBeNull();
  expect(far.arcs).toEqual([]);

  const inside = castZap({ origin: ORIGIN, targets: [bot(1, 6.999, 0)], rng: () => 0 });
  expect(inside.primaryId).toBe(1);

  const radiusTip = castZap({
    origin: ORIGIN,
    targets: [bot(1, 7.4, 0, false, 0.5)],
    rng: () => 0,
  });
  expect(radiusTip.primaryId).toBe(1);
  const radiusTooFar = castZap({
    origin: ORIGIN,
    targets: [bot(1, 7.51, 0, false, 0.5)],
    rng: () => 0,
  });
  expect(radiusTooFar.primaryId).toBeNull();

  const outsideCone = castZap({
    origin: ORIGIN,
    aim: { x: 1, z: 0 },
    targets: [bot(1, 0, 3)],
    rng: () => 0,
  });
  expect(outsideCone.primaryId).toBeNull();

  const aimsAtRay = castZap({
    origin: ORIGIN,
    aim: { x: 10, z: 0 },
    targets: [bot(1, 2, 1), bot(2, 6, 0)],
    rng: () => 0,
  });
  expect(aimsAtRay.primaryId).toBe(2);

  const nearest = castZap({
    origin: ORIGIN,
    targets: [bot(1, 2, 1), bot(2, 6, 0)],
    rng: () => 0,
  });
  expect(nearest.primaryId).toBe(1);

  const blocked = castZap({
    origin: ORIGIN,
    targets: [bot(1, 2, 0), bot(2, 3, 0)],
    visible: (_from, to) => to.x < 2.5,
    rng: () => 0,
  });
  expect(blocked.primaryId).toBe(1);
  expect(blocked.arcs.map((arc) => arc.toId)).toEqual([1]);

  expect(
    castZap({
      origin: ORIGIN,
      primaryId: 2,
      targets: [bot(1, 1, 0), bot(2, 7.01, 0)],
      rng: () => 0,
    }).primaryId,
  ).toBeNull();
  expect(
    castZap({
      origin: ORIGIN,
      primaryId: 2,
      targets: [bot(1, 1, 0), bot(2, 2, 0)],
      visible: (_from, to) => to.x < 2,
      rng: () => 0,
    }).primaryId,
  ).toBeNull();
});

test('primary reach scales the raw nozzle reach down and caps it at 7 tiles', () => {
  expect(ZAP_RANGE_SCALE).toBe(0.7);
  expect(ZAP_RANGE_CAP).toBe(7);
  const stock = 7.6 * 1.24;
  expect(zapReach(stock)).toBeCloseTo(6.5968, 6);
  expect(zapReach(100)).toBe(7);
  expect(zapReach(0)).toBe(0);

  const inside = castZap({
    origin: ORIGIN,
    targets: [bot(1, 6.5, 0)],
    config: { range: stock },
    rng: () => 0,
  });
  expect(inside.primaryId).toBe(1);
  const outside = castZap({
    origin: ORIGIN,
    targets: [bot(1, 6.7, 0)],
    config: { range: stock },
    rng: () => 0,
  });
  expect(outside.primaryId).toBeNull();
});

test('default chain jumps use 4.5 tiles of surface gap from the struck target', () => {
  expect(ZAP_JUMP_RANGE).toBe(4.5);
  expect(DEFAULT_ZAP_CONFIG.jumpRange).toBe(4.5);
  const primary = bot(1, 2, 0, true, 0.5);
  const edge = bot(2, 2 + 0.5 + 4.5 + 0.5, 0, true, 0.5);
  const beyond = bot(3, 2 - (0.5 + 4.5 + 0.5 + 0.01), 0, true, 0.5);
  const pulse = castZap({
    origin: { x: -1, z: 0 },
    primaryId: 1,
    targets: [primary, edge, beyond],
    rng: () => 0,
  });
  expect(pulse.arcs.map((arc) => [arc.toId, arc.jump])).toEqual([
    [1, 0],
    [2, 1],
  ]);
});

test('chain expansion measures from the struck target, not the caster origin', () => {
  const primary = bot(1, 6.2, 0, true, 0.5);
  const nearCaster = bot(2, 0.5, 0, true, 0.5);
  const farFromCaster = bot(3, 6.2 + 0.5 + 4.4 + 0.5, 0, true, 0.5);
  const pulse = castZap({
    origin: ORIGIN,
    primaryId: 1,
    targets: [primary, nearCaster, farFromCaster],
    rng: () => 0,
  });
  expect(pulse.primaryId).toBe(1);
  expect(pulse.arcs.map((arc) => [arc.toId, arc.jump])).toEqual([
    [1, 0],
    [3, 1],
  ]);
});

test('a soaked primary branches to every peer inside the default 4.5-tile radius', () => {
  const primary = bot(1, 2, 0, true, 0.5);
  const left = bot(2, 2, 2.4, true, 0.5);
  const right = bot(3, 2, -2.4, true, 0.5);
  const behind = bot(4, 2 - 0.5 - 4.5 - 0.5, 0, true, 0.5);
  const outside = bot(5, 2 + 0.5 + 4.5 + 0.5 + 0.01, 0, true, 0.5);
  const pulse = castZap({
    origin: ORIGIN,
    primaryId: 1,
    targets: [primary, left, right, behind, outside],
    rng: () => 0,
  });
  expect(pulse.arcs.map((arc) => [arc.toId, arc.jump])).toEqual([
    [1, 0],
    [2, 1],
    [3, 1],
    [4, 1],
  ]);
  expect(pulse.arcs.map((arc) => arc.damage)).toEqual([8, 6, 6, 6]);
  expect(pulse.effects.map((effect) => effect.id)).toEqual([1, 2, 3, 4]);
});

test('chain jumps respect jumpRange between hull surfaces', () => {
  const targets = [bot(1, 0, 0, true, 0.5), bot(2, 3.9, 0, true, 0.5), bot(3, 8.2, 0, true, 0.5)];
  const pulse = castZap({
    origin: { x: -1, z: 0 },
    primaryId: 1,
    targets,
    config: { jumpRange: 3 },
    rng: () => 0,
  });
  expect(pulse.arcs.map((arc) => arc.toId)).toEqual([1, 2]);
});

test('scramble commands are seeded, unit-length and deterministic', () => {
  const targets = [bot(1, 2, 0, true), bot(2, 4, 0, true), bot(3, 6, 0, true), bot(4, 8, 0, true)];
  const input = (rng: () => number): ZapInput => ({
    origin: ORIGIN,
    primaryId: 1,
    targets,
    config: { jumpRange: 3 },
    rng,
  });

  const first = castZap(input(lcg(7)));
  const same = castZap(input(lcg(7)));
  const different = castZap(input(lcg(8)));
  expect(first).toEqual(same);
  expect(first.effects.map((effect) => effect.scramble)).not.toEqual(
    different.effects.map((effect) => effect.scramble),
  );
  expect(first.effects).toHaveLength(4);
  for (const effect of first.effects) {
    expect(Math.hypot(effect.scramble.dx, effect.scramble.dz)).toBeCloseTo(1);
    expect(effect.scramble.duration).toBe(DEFAULT_ZAP_CONFIG.scrambleSeconds);
    expect(effect.scramble.speed).toBe(DEFAULT_ZAP_CONFIG.scrambleSpeed);
  }

  const fixed = castZap(input(sequence([0, 0.25, 0.5, 0.75])));
  expect(fixed.effects.map((effect) => effect.id)).toEqual([1, 2, 3, 4]);
  expect(fixed.effects[0].scramble.dx).toBeCloseTo(1);
  expect(fixed.effects[0].scramble.dz).toBeCloseTo(0);
  expect(fixed.effects[1].scramble.dx).toBeCloseTo(0);
  expect(fixed.effects[1].scramble.dz).toBeCloseTo(1);
  expect(fixed.effects[2].scramble.dx).toBeCloseTo(-1);
  expect(fixed.effects[2].scramble.dz).toBeCloseTo(0);
  expect(fixed.effects[3].scramble.dx).toBeCloseTo(0);
  expect(fixed.effects[3].scramble.dz).toBeCloseTo(-1);
});

test('continuous stream emits a beam every tick and fires damage on the cooldown', () => {
  expect(ZAP_COOLDOWN_SECONDS).toBe(0.125);
  expect(DEFAULT_ZAP_CONFIG.cooldownSeconds).toBe(0.125);
  const stream = new ZapStream({ rng: () => 0 });
  const targets = [bot(1, 2, 0), bot(2, 4, 0)];
  const input = { held: true, origin: ORIGIN, targets };
  const results: ZapTickResult[] = [];
  for (let i = 0; i < 16; i++) results.push(stream.tick(input));

  expect(results.map((result) => result.tick)).toEqual([...Array(16).keys()]);
  expect(results.every((result) => result.active)).toBe(true);
  expect(results.every((result) => result.arcs.length > 0)).toBe(true);
  expect(results.filter((result) => result.fired).map((result) => result.tick)).toEqual([0, 8, 15]);

  const quiet = results[1];
  expect(quiet.arcs.map((arc) => [arc.toId, arc.jump, arc.damage])).toEqual([
    [1, 0, 0],
    [2, 1, 0],
  ]);
  expect(quiet.effects).toEqual([]);

  for (const index of [0, 8, 15]) {
    expect(results[index].arcs).toHaveLength(2);
    expect(results[index].arcs[0].damage).toBeCloseTo(0.32, 8);
    expect(results[index].arcs[1].damage).toBeCloseTo(0.24, 8);
    expect(results[index].effects.every((effect) => effect.slow?.amount === 0.3)).toBe(true);
  }
  expect(results[0].effects.map((effect) => effect.id)).toEqual([1, 2]);
  expect(results[8].effects).toHaveLength(2);
  expect(results[8].time).toBeCloseTo(8 / 60);
  expect(results[15].effects).toHaveLength(2);
  expect(results[15].time).toBeCloseTo(0.25);
});

test('default discharge cadence fires twice per 0.25 s while arcs stay continuous', () => {
  const stream = new ZapStream({ rng: () => 0 });
  const targets = [bot(1, 2, 0)];
  const input = { held: true, origin: ORIGIN, targets };
  const fired: number[] = [];
  let damage = 0;
  for (let i = 0; i < 60; i++) {
    const result = stream.tick(input);
    expect(result.arcs).toHaveLength(1);
    if (result.fired) {
      fired.push(result.tick);
      damage += result.arcs[0].damage;
      expect(stream.cooldown).toBeGreaterThan(0);
      expect(stream.cooldown).toBeLessThanOrEqual(ZAP_COOLDOWN_SECONDS);
    }
  }
  expect(fired).toEqual([0, 8, 15, 23, 30, 38, 45, 53]);
  expect(damage).toBeCloseTo(2.56, 8);

  stream.stop();
  expect(stream.cooldown).toBeCloseTo(0.125, 8);

  stream.reset();
  stream.tick(input);
  expect(stream.cooldown).toBeCloseTo((7.5 - 1) / 60, 8);
});

test('dry pulses mostly debuff: a clerk survives sustained fire while soaked takes heavy damage', () => {
  const simulate = (wet: boolean, ticks: number) => {
    const stream = new ZapStream({ rng: () => 0 });
    const target = bot(1, 2, 0, wet);
    let hp = 100;
    let pulses = 0;
    let scrambled = 0;
    let slowed = 0;
    for (let tick = 0; tick < ticks; tick++) {
      const result = stream.tick({ held: true, origin: ORIGIN, targets: [target] });
      if (!result.fired) continue;
      pulses++;
      const [effect] = result.effects;
      hp -= effect.damage;
      if (Math.hypot(effect.scramble.dx, effect.scramble.dz) > 0.99) scrambled++;
      if (effect.slow?.amount === ZAP_UNSOAKED_SLOW) slowed++;
    }
    return { hp, pulses, scrambled, slowed };
  };

  const dry = simulate(false, 240);
  expect(dry.pulses).toBe(32);
  expect(dry.hp).toBeCloseTo(100 - 32 * 0.32, 8);
  expect(dry.hp).toBeGreaterThan(80);
  expect(dry.scrambled).toBe(32);
  expect(dry.slowed).toBe(32);

  const soaked = simulate(true, 240);
  expect(soaked.pulses).toBe(32);
  expect(soaked.hp).toBeCloseTo(100 - 32 * 8, 8);
  expect(soaked.hp).toBeLessThan(0);
  expect(soaked.scrambled).toBe(32);
  expect(soaked.slowed).toBe(0);
});

test('a soaked chain leaves a dry peer with tiny damage and the slow debuff', () => {
  const pulse = castZap({
    origin: ORIGIN,
    primaryId: 1,
    targets: [bot(1, 2, 0, true), bot(2, 3, 0)],
    rng: () => 0,
  });
  expect(pulse.effects.map((effect) => [effect.id, effect.damage, effect.soaked, effect.slow])).toEqual([
    [1, 8, true, null],
    [2, 0.24, false, { amount: ZAP_UNSOAKED_SLOW, duration: ZAP_UNSOAKED_SLOW_SECONDS }],
  ]);

  const custom = castZap({
    origin: ORIGIN,
    primaryId: 1,
    targets: [bot(1, 2, 0)],
    config: { slow: 0.5, slowSeconds: 2 },
    rng: () => 0,
  });
  expect(custom.effects[0].slow).toEqual({ amount: 0.5, duration: 2 });
});

test('continuous stream re-acquires moved targets and drops an empty board', () => {
  const stream = new ZapStream({ rng: () => 0, config: { cooldownSeconds: 1 } });
  const targets: ZapTarget[] = [bot(1, 2, 0), bot(2, 6, 0)];
  const input = { held: true, origin: ORIGIN, targets };

  const first = stream.tick(input);
  expect(first.primaryId).toBe(1);
  expect(first.arcs[0].to).toEqual({ x: 2, z: 0 });

  targets[0].x = 30;
  targets[1].x = 3;
  const second = stream.tick(input);
  expect(second.primaryId).toBe(2);
  expect(second.arcs[0].to).toEqual({ x: 3, z: 0 });
  expect(second.arcs[0].to).not.toBe(targets[1]);

  targets[0].x = 50;
  targets[1].x = 60;
  const empty = stream.tick(input);
  expect(empty.active).toBe(false);
  expect(empty.fired).toBe(false);
  expect(empty.primaryId).toBeNull();
  expect(empty.arcs).toEqual([]);
  expect(empty.effects).toEqual([]);

  targets[1].x = 4;
  const back = stream.tick(input);
  expect(back.active).toBe(true);
  expect(back.primaryId).toBe(2);
  expect(back.arcs[0].to).toEqual({ x: 4, z: 0 });
  expect(back.fired).toBe(false);
});

test('stream stops when released, re-arms on stop and resets at wave end', () => {
  const stream = new ZapStream({ rng: () => 0 });
  const targets = [bot(1, 2, 0), bot(2, 4, 0)];
  const held = { held: true, origin: ORIGIN, targets };
  const released = { ...held, held: false };

  expect(stream.tick(held).fired).toBe(true);
  const off = stream.tick(released);
  expect(off).toMatchObject({ active: false, fired: false, primaryId: null, arcs: [], effects: [] });

  for (let i = 2; i < 8; i++) stream.tick(released);
  expect(stream.tick(held).fired).toBe(true);

  stream.stop();
  const afterStop = stream.tick(held);
  expect(afterStop.active).toBe(true);
  expect(afterStop.fired).toBe(false);

  stream.endWave();
  const fresh = stream.tick(held);
  expect(fresh.tick).toBe(0);
  expect(fresh.fired).toBe(true);

  stream.stop();
  stream.reset();
  expect(stream.ticks).toBe(0);
  expect(stream.tick(held).fired).toBe(true);
});

test('step advances fixed 60 Hz ticks with a frame accumulator', () => {
  const stream = new ZapStream({ rng: () => 0 });
  const targets = [bot(1, 2, 0), bot(2, 4, 0)];
  const input = { held: true, origin: ORIGIN, targets };

  expect(stream.step(1 / 120, input)).toEqual([]);
  const first = stream.step(1 / 120, input);
  expect(first.map((result) => result.tick)).toEqual([0]);
  expect(first[0].fired).toBe(true);

  const batch = stream.step(0.05, input);
  expect(batch.map((result) => result.tick)).toEqual([1, 2, 3]);
  expect(batch.some((result) => result.fired)).toBe(false);

  const idle = stream.step(0.25, { ...input, held: false });
  expect(idle).toHaveLength(15);
  expect(idle.every((result) => !result.active && !result.fired)).toBe(true);

  const resumed = stream.step(1 / 60, input);
  expect(resumed.map((result) => result.tick)).toEqual([19]);
  expect(resumed[0].fired).toBe(true);
  const afterGap = stream.tick(input);
  expect(afterGap.tick).toBe(20);
  expect(afterGap.fired).toBe(false);
});

test('held stream fires empty-air arcs toward aim and reduced range without damage, RNG or effects', () => {
  let calls = 0;
  const rng = () => {
    calls++;
    return 0;
  };
  const stream = new ZapStream({ rng, config: { range: 8 } });
  const expectedRange = zapReach(8);
  expect(expectedRange).toBeCloseTo(5.6, 6);
  const input = { held: true, origin: ORIGIN, aim: { x: 0, z: 4 }, targets: [] };
  const first = stream.tick(input);
  expect(first).toMatchObject({ active: false, fired: false, primaryId: null, effects: [] });
  expect(first.arcs).toEqual([
    {
      fromId: null,
      from: ORIGIN,
      toId: null,
      to: { x: 0, z: expectedRange },
      jump: 0,
      damage: 0,
      soaked: false,
    },
  ]);
  const second = stream.tick(input);
  expect(second.arcs).toHaveLength(1);
  expect(second.arcs[0].to).toEqual({ x: 0, z: expectedRange });
  expect(second.effects).toEqual([]);
  const released = stream.tick({ ...input, held: false });
  expect(released.arcs).toEqual([]);
  const resumed = stream.tick(input);
  expect(resumed.arcs).toHaveLength(1);
  expect(calls).toBe(0);

  const defaults = new ZapStream({ rng: () => 0 });
  const defaultArc = defaults.tick({ held: true, origin: ORIGIN, aim: { x: 0, z: 4 }, targets: [] });
  expect(defaultArc.arcs[0].to).toEqual({ x: 0, z: 7 });
});

test('empty-air arcs clip at walls and skip when aim has no direction', () => {
  const stream = new ZapStream({ config: { range: 8 } });
  const clipped = stream.tick({
    held: true,
    origin: ORIGIN,
    aim: { x: 0, z: 4 },
    targets: [],
    visible: (_from, to) => to.z <= 3,
  });
  expect(clipped.arcs).toHaveLength(1);
  expect(clipped.arcs[0].to.x).toBeCloseTo(0);
  expect(clipped.arcs[0].to.z).toBeCloseTo(3, 2);
  expect(clipped.fired).toBe(false);
  const wallBeyondReach = stream.tick({
    held: true,
    origin: ORIGIN,
    aim: { x: 0, z: 4 },
    targets: [],
    visible: (_from, to) => to.z <= 10,
  });
  expect(wallBeyondReach.arcs[0].to.z).toBeCloseTo(zapReach(8), 6);
  const blocked = stream.tick({
    held: true,
    origin: ORIGIN,
    aim: { x: 0, z: 4 },
    targets: [],
    visible: () => false,
  });
  expect(blocked.arcs).toEqual([]);
  const noAim = stream.tick({ held: true, origin: ORIGIN, targets: [] });
  expect(noAim.arcs).toEqual([]);
  const pointAim = stream.tick({
    held: true,
    origin: ORIGIN,
    aim: ORIGIN,
    targets: [],
  });
  expect(pointAim.arcs).toEqual([]);
});

test('empty boards, blocked targets and dead targets are safe and do not consume RNG', () => {
  let calls = 0;
  const rng = () => {
    calls++;
    return 0;
  };

  expect(castZap({ origin: ORIGIN, targets: [], rng })).toEqual({
    primaryId: null,
    arcs: [],
    effects: [],
  });
  expect(castZap({ origin: ORIGIN, targets: [bot(1, 2, 0)], visible: () => false, rng })).toEqual({
    primaryId: null,
    arcs: [],
    effects: [],
  });

  const deadTargets = [bot(1, 2, 0), bot(2, 4, 0)];
  deadTargets[0].hp = 0;
  deadTargets[1].alive = false;
  expect(castZap({ origin: ORIGIN, targets: deadTargets, rng })).toEqual({
    primaryId: null,
    arcs: [],
    effects: [],
  });
  expect(calls).toBe(0);

  const stream = new ZapStream({ rng });
  const missing = stream.tick({ held: true, origin: ORIGIN, targets: [] });
  expect(missing).toMatchObject({
    active: false,
    fired: false,
    primaryId: null,
    arcs: [],
    effects: [],
  });
  expect(calls).toBe(0);
});

test('inputs and config are never mutated and output points are snapshots', () => {
  const origin = Object.freeze({ x: 0, z: 0 });
  const targets = Object.freeze([
    Object.freeze(bot(1, 2, 0, true)),
    Object.freeze(bot(2, 4, 0, true)),
    Object.freeze(bot(3, 6, 0)),
  ]);
  const config: Partial<ZapConfig> = Object.freeze({ jumpRange: 3, soakedDamage: 12 });
  const before = JSON.stringify({ origin, targets, config });

  const pulse = castZap({ origin, primaryId: 1, targets, config, rng: () => 0 });
  expect(pulse.arcs.map((arc) => arc.toId)).toEqual([1, 2, 3]);
  expect(pulse.arcs[0].to).not.toBe(targets[0]);
  expect(pulse.arcs[0].from).not.toBe(origin);

  const stream = new ZapStream({ config, rng: () => 0 });
  stream.step(0.05, { held: true, origin, targets, visible: () => true });

  expect(JSON.stringify({ origin, targets, config })).toBe(before);
});
