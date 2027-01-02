import { expect, test } from 'bun:test';
import {
  FULL_RUST,
  GRIND_WINDOW,
  RUST_HOLD,
  RUST_STUN,
  isFullyRusted,
  rustStrength,
} from '../corrosion';
import { UNITS } from '../content';
import { Game } from '../game';
import { cellAt } from '../grid';
import { enemyHardness, hardnessDamageScale } from '../hardness';
import { NOZZLES } from '../nozzles';
import { readPair } from '../nozzle-pair';
import { scriptedInput } from '../polygon/controllers';
import { fixture } from '../polygon/fixtures';
import { TrialSession } from '../polygon/session';
import { applyEdits, DEFAULT_RULES, type RuleEdit } from '../rules';
import { SpiderCrane } from '../spider-crane';
import type { Frame } from './behavior';
import type { Enemy, EnemyKind } from '../model';
import { entries as reworked } from './mod-reworked';
import { Hydrogenic, entries, hydrogenicBurstDamage } from './water-charges';

function lane(id: keyof typeof entries, edits: readonly RuleEdit[] = []) {
  const rules = edits.length ? applyEdits(DEFAULT_RULES, edits) : undefined;
  const game = new Game(false, 41, false, 1, 'campaign', {
    trial: true,
    ...(rules ? { rules } : {}),
  });
  for (const tile of game.map.tiles) tile.solid = false;
  game.scenery.impact({ x: 0, z: 0 }, 64, 250);
  Object.assign(game.player, { x: 0.5, z: 0.5, water: 1000, tank: 1000, nozzle: 'conductor' });
  const effect = entries[id].behavior.create();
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
  function spawn(kind: EnemyKind, x: number, z: number, hp = 100) {
    return game.spawnFixture({
      id: `${kind}-${game.enemies.length}`,
      kind,
      hp,
      position: { x, z },
      variant: 'normal',
      controller: 'fixed',
      facing: 0,
      count: 1,
      tick: 0,
      spacing: 0,
    });
  }
  function bot(depth: number, side = 0, kind: EnemyKind = 'clerk', hp = 100) {
    return spawn(kind, 0.5 + depth, 0.5 + side, hp);
  }
  function pressure(target: Enemy, source = 'pulse') {
    const event = {
      target,
      source,
      direct: true,
      secondary: false,
      damage: 0,
      push: 0,
      from: game.player,
    };
    effect.impact!(game.combat, event);
  }
  function select(id: string) {
    Object.assign(game.player, { mutator: id });
  }
  function attached(target: { id: number | string }) {
    for (let i = game.effects.length - 1; i >= 0; i--) {
      const mark = game.effects[i] as unknown as Record<string, unknown>;
      if (
        mark.source === 'W06' &&
        mark.shape === 'disk' &&
        mark.bubble !== true &&
        mark.target === target.id
      )
        return Number(mark.bubbles ?? 0);
    }
    return 0;
  }
  return { game, frame, ticks, spawn, bot, effect, pressure, select, attached };
}

test('all three nozzles share the stock Needle reach', () => {
  const need = 7.6 * NOZZLES.narrow.reach;
  const ranges = (['W04', 'W05', 'W06'] as const).map((id) => entries[id].tuning.range.shipped);
  expect(new Set(ranges).size).toBe(1);
  expect(Math.abs(ranges[0] - need)).toBeLessThan(0.03);
});

type EffectExtra = Record<string, unknown>;
const extra = (mark: unknown) => mark as EffectExtra;

test('Crosscut emits a left and right traveling spike pair on a cadence', () => {
  const { game, frame, effect } = lane('W04');
  frame.held = true;
  effect.fire!(game.combat, frame);
  game.combatTick++;
  const first = game.effects.filter((m) => m.source === 'W04' && m.shape === 'line');
  expect(first).toHaveLength(2);
  expect(first.every((m) => extra(m).spike === 'side')).toBe(true);
  expect(first.some((m) => m.end.z < m.z)).toBe(true);
  expect(first.some((m) => m.end.z > m.z)).toBe(true);
  const borns = new Set<number>(first.map((m) => extra(m).born as number));
  const ids = new Set<number>(first.map((m) => extra(m).spikeId as number));
  const starts = new Map<number, { x: number; z: number }>();
  for (const m of first) starts.set(extra(m).spikeId as number, { x: m.end.x, z: m.end.z });

  game.effects.length = 0;
  frame.held = false;
  effect.fire!(game.combat, frame);
  game.combatTick++;
  const second = game.effects.filter((m) => m.source === 'W04' && m.shape === 'line');
  for (const m of second) {
    const id = extra(m).spikeId as number;
    borns.add(extra(m).born as number);
    ids.add(id);
    const start = starts.get(id);
    if (!start) continue;
    const moved = Math.hypot(m.end.x - start.x, m.end.z - start.z);
    expect(moved).toBeGreaterThan(0.2);
    expect(moved).toBeLessThanOrEqual(22 / 60 + 1e-6);
  }

  for (let i = 0; i < 30; i++) {
    game.effects.length = 0;
    effect.fire!(game.combat, frame);
    game.combatTick++;
    for (const m of game.effects.filter((m) => m.source === 'W04' && m.shape === 'line'))
      borns.add(extra(m).born as number);
  }
  const interval = entries.W04.tuning.spikeInterval.shipped;
  const times = [...borns].sort((a, b) => a - b);
  expect(times.length).toBeGreaterThanOrEqual(4);
  expect(times[0]).toBe(0);
  for (let i = 1; i < times.length; i++) expect(times[i]! - times[i - 1]!).toBe(interval);
  expect(ids.size).toBeGreaterThanOrEqual(2);
});

test('Crosscut spikes strike enemies on both flanks for little damage', () => {
  const { bot, ticks } = lane('W04');
  const left = bot(2.25, -1.5);
  const right = bot(2.25, 1.5);
  ticks(1);
  ticks(50, false);
  expect(left.hp).toBeLessThan(100);
  expect(right.hp).toBeLessThan(100);
  expect(100 - left.hp).toBeLessThanOrEqual(2 * entries.W04.tuning.damage.shipped);
  expect(100 - right.hp).toBeLessThanOrEqual(2 * entries.W04.tuning.damage.shipped);
  expect(left.hp).toBeGreaterThan(90);
  expect(right.hp).toBeGreaterThan(90);
});

test('Crosscut basic tuning keeps light spikes on a moderate cadence and cadence costs', () => {
  const tuning = entries.W04.tuning;
  expect(tuning.cost.shipped).toBe(6.7);
  expect(tuning.interval.shipped).toBe(48);
  expect(tuning.damage.shipped).toBe(7.3);
  expect(tuning.spikeInterval.shipped).toBe(7);
  expect(tuning.spikeReach.shipped).toBe(2.1);
  expect(tuning.spikeSpeed.shipped).toBe(22);
  // Still clearly slower than the old every-tick side spikes.
  expect(tuning.spikeInterval.shipped).toBeGreaterThanOrEqual(5);

  const { game, ticks } = lane('W04');
  ticks(120);
  // Three launches in 2 s at 6.7 L each prove the 48-tick ball cadence stayed intact.
  expect(1000 - game.player.water).toBeCloseTo(20.1, 5);
});

test('Crosscut basic kills a close clerk quickly and sustains real damage against heavy hulls', () => {
  const near = lane('W04');
  const clerk = near.bot(2.25, 0, 'clerk', 20);
  near.ticks(90);
  expect(clerk.hp).toBeLessThanOrEqual(0);

  const heavy = lane('W04');
  const dozer = heavy.bot(2.25, 0, 'dozer', 92);
  heavy.ticks(180);
  const dealt = 92 - dozer.hp;
  expect(dealt).toBeGreaterThanOrEqual(78);
  expect(dealt).toBeLessThanOrEqual(92);
});

test('Crosscut side spikes cover both close flanks and reach the extended flank', () => {
  const sustained = lane('W04');
  const left = sustained.bot(2.25, -1.5);
  const right = sustained.bot(2.25, 1.5);
  sustained.ticks(120);
  for (const target of [left, right]) {
    expect(100 - target.hp).toBeGreaterThanOrEqual(18);
    expect(100 - target.hp).toBeLessThanOrEqual(26);
  }

  const extended = lane('W04');
  const far = extended.bot(2.25, 2.5);
  extended.ticks(60);
  expect(far.hp).toBeLessThan(100);
});

test('Crosscut buff does not scale Hedge or Blackhole mutator damage', () => {
  const hedge = lane('W04');
  hedge.select('M26');
  const target = hedge.spawn('clerk', 3.0, 0.5);
  hedge.ticks(1);
  hedge.ticks(12, false);
  expect(target.hp).toBeCloseTo(94, 5);

  const blackhole = lane('W04');
  blackhole.select('M27');
  const victim = blackhole.spawn('clerk', 0.75, 3.0);
  blackhole.ticks(1);
  blackhole.ticks(1, false);
  blackhole.ticks(120, false);
  expect(victim.hp).toBeCloseTo(70, 5);
});

test('Return Main launches a toroid of wave projectiles with ring and wave metadata', () => {
  const { game, ticks } = lane('W05');
  ticks(1);
  const waves = game.effects.filter(
    (m) => m.source === 'W05' && m.shape === 'ring' && extra(m).toroid === true,
  );
  expect(waves.length).toBeGreaterThanOrEqual(8);
  expect(new Set(waves.map((m) => extra(m).segment)).size).toBe(8);
  expect(new Set(waves.map((m) => extra(m).wave)).size).toBe(4);
  for (const wave of waves) {
    expect(extra(wave).waves).toBe(4);
    expect(extra(wave).segments).toBe(8);
    expect(extra(wave).ring).toBeCloseTo(0.55, 5);
    expect(extra(wave).angle).toBeGreaterThanOrEqual(0);
    expect(extra(wave).angle).toBeLessThan(Math.PI * 2 + 1e-6);
    expect(extra(wave).phase).toBe('out');
  }
  const angles = waves.map((m) => extra(m).angle as number).sort((a, b) => a - b);
  expect(angles[7] - angles[0]).toBeGreaterThan(5);
  const xs = waves.map((m) => m.x);
  expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.5);
});

test('Return Main hits at most five enemies and damages the same enemy only once per pass', () => {
  const line = lane('W05');
  const targets = [1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5].map((depth) => line.bot(depth));
  line.ticks(1);
  line.ticks(100, false);
  const damaged = targets.filter((target) => target.hp < 100);
  expect(damaged).toHaveLength(5);
  expect(targets.slice(5).map((target) => target.hp)).toEqual([100, 100]);

  const single = lane('W05');
  const one = single.bot(3);
  single.ticks(1);
  single.ticks(100, false);
  expect(one.hp).toBeCloseTo(100 - 2 * entries.W05.tuning.damage.shipped, 6);
});

test('Return Main slows near range and accelerates back to its launch point', () => {
  const { game, frame, effect } = lane('W05');
  frame.held = false;
  const samples: { u: number; speed: number; phase: string; x: number }[] = [];
  for (let i = 0; i < 110; i++) {
    game.effects.length = 0;
    frame.held = i === 0;
    frame.paid = false;
    effect.fire!(game.combat, frame);
    game.combatTick++;
    const wave = game.effects.find(
      (m) =>
        m.source === 'W05' &&
        m.shape === 'ring' &&
        extra(m).toroid === true &&
        extra(m).segment === 0 &&
        extra(m).returning !== undefined,
    );
    if (!wave) continue;
    samples.push({
      u: extra(wave).u as number,
      speed: extra(wave).speed as number,
      phase: extra(wave).phase as string,
      x: wave.x,
    });
  }
  const outbound = samples.filter((sample) => sample.phase === 'out');
  const inbound = samples.filter((sample) => sample.phase === 'back');
  expect(outbound.length).toBeGreaterThan(20);
  expect(inbound.length).toBeGreaterThan(20);
  expect(outbound[0]!.speed).toBeGreaterThan(30);
  expect(outbound[outbound.length - 1]!.speed).toBeLessThan(3);
  expect(outbound.some((sample, i) => i > 0 && sample.speed < outbound[i - 1]!.speed - 0.1)).toBe(true);
  expect(Math.max(...outbound.map((sample) => sample.u))).toBeGreaterThan(9.3);
  expect(inbound[0]!.speed).toBeLessThan(3);
  expect(inbound.some((sample, i) => i > 0 && sample.speed > inbound[i - 1]!.speed + 0.1)).toBe(true);
  expect(Math.max(...inbound.map((sample) => sample.speed))).toBeGreaterThan(10);
  expect(inbound[inbound.length - 1]!.u).toBeLessThan(0.2);
  expect(Math.abs(inbound[inbound.length - 1]!.x - 0.5)).toBeLessThan(0.7);
  const speeds = samples.map((sample) => sample.speed);
  for (let i = 1; i < speeds.length; i++)
    expect(Math.abs(speeds[i]! - speeds[i - 1]!)).toBeLessThan(2.5);
});

test('Hydrogenic bubbles pass over walls', () => {
  const { game, bot, ticks } = lane('W06', [
    { kind: 'number', key: 'mechanic.W06.missChance', value: 0 },
  ]);
  for (const z of [-1, 0, 1]) game.map.tiles[cellAt(2.5, 0.5 + z)].solid = true;
  const behind = bot(4);
  ticks(1);
  ticks(30, false);
  expect(behind.hp).toBeLessThan(100);
});

test('Hydrogenic tuning ships a dense, tiny-damage stream at 8.5 L/s', () => {
  const tuning = entries.W06.tuning;
  expect(tuning.bubbles.shipped).toBe(10);
  expect(tuning.cost.shipped).toBeCloseTo(0.085, 10);
  expect(tuning.damage.shipped).toBeCloseTo(0.1, 10);
  expect(tuning.interval.shipped).toBe(6);
  expect(tuning.burst.shipped).toBe(8);
  expect(tuning.capacity.shipped).toBe(15);
  expect(tuning.capacityMax.shipped).toBe(15);
  // 10 bubbles per emission at 10 emissions/s: ~10x the old one-bubble density,
  // 8.5 L/s total (170 L over 20 s).
  expect(tuning.bubbles.shipped * tuning.cost.shipped).toBeCloseTo(0.85, 10);
  const perSecond = tuning.bubbles.shipped / (tuning.interval.shipped / 60);
  expect(perSecond).toBeCloseTo(100, 10);
  expect(perSecond * tuning.cost.shipped).toBeCloseTo(8.5, 10);
});

test('Hydrogenic blows a dense steady stream while held and stops on release', () => {
  const { game, ticks } = lane('W06');
  const { interval, cost, bubbles } = entries.W06.tuning;
  const perEmission = bubbles.shipped;
  const water = game.player.water;
  const born = new Map<number, number>();
  const collect = () => {
    for (const m of game.effects)
      if (m.source === 'W06' && m.shape === 'disk' && extra(m).bubble === true)
        born.set(extra(m).bubbleId as number, extra(m).born as number);
  };
  const emissions = new Map<number, Set<number>>();
  for (let tick = 0; tick < interval.shipped * 5; tick++) {
    ticks(1, true);
    for (const m of game.effects)
      if (m.source === 'W06' && m.shape === 'disk' && extra(m).bubble === true) {
        const at = extra(m).born as number;
        const ids = emissions.get(at) ?? new Set<number>();
        ids.add(extra(m).bubbleId as number);
        emissions.set(at, ids);
      }
    collect();
  }
  expect(interval.shipped).toBe(6);
  expect([...emissions.keys()].sort((a, b) => a - b)).toEqual([
    0,
    interval.shipped,
    interval.shipped * 2,
    interval.shipped * 3,
    interval.shipped * 4,
  ]);
  for (const ids of emissions.values()) expect(ids.size).toBe(perEmission);
  expect(born.size).toBe(5 * perEmission);
  expect(game.player.water).toBeCloseTo(water - 5 * cost.shipped * perEmission, 6);
  // Five emissions at 0.85 L each.
  expect(water - game.player.water).toBeCloseTo(4.25, 6);

  const count = born.size;
  const held = game.combatTick;
  for (let tick = 0; tick < interval.shipped * 2; tick++) {
    ticks(1, false);
    collect();
  }
  expect(born.size).toBe(count);
  expect([...born.values()].every((value) => value < held)).toBe(true);
  const stillFlying = game.effects.filter(
    (m) => m.source === 'W06' && m.shape === 'disk' && extra(m).bubble === true,
  );
  expect(stillFlying.length).toBeGreaterThan(0);
});

test('Hydrogenic dense stream keeps active bubbles bounded within the visual pool', () => {
  const { game, ticks } = lane('W06');
  let peak = 0;
  for (let tick = 0; tick < 600; tick++) {
    game.effects.length = 0;
    ticks(1, true);
    const active = game.effects.filter(
      (m) => m.source === 'W06' && m.shape === 'disk' && extra(m).bubble === true,
    );
    peak = Math.max(peak, active.length);
  }
  // 10 bubbles per emission at a 6-tick cadence plateau around 73 in flight.
  expect(peak).toBeGreaterThan(50);
  expect(peak).toBeLessThanOrEqual(120);
  expect(peak).toBeLessThan(384); // Soap bubbles instanced pool capacity
});

test('Hydrogenic samples every bubble direction uniformly across the fan cone', () => {
  const { game, ticks } = lane('W06', [
    { kind: 'number', key: 'mechanic.W06.interval', value: 1 },
    { kind: 'number', key: 'mechanic.W06.cost', value: 0 },
  ]);
  const sequence = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];
  game.random = () => sequence.shift()!;
  const angles = new Map<number, number>();
  ticks(1, true);
  for (const m of game.effects)
    if (m.source === 'W06' && extra(m).bubble === true && extra(m).born === 0)
      angles.set(extra(m).bubbleId as number, extra(m).angle as number);
  expect(angles.size).toBe(entries.W06.tuning.bubbles.shipped);
  expect(new Set(angles.values()).size).toBe(10);
  expect([...angles.values()].map((a) => Math.round(a * 1000) / 1000)).toEqual(
    [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9].map(
      (r) => Math.round((r * 2 - 1) * 0.48 * 1000) / 1000,
    ),
  );

  const trial = lane('W06', [
    { kind: 'number', key: 'mechanic.W06.interval', value: 1 },
    { kind: 'number', key: 'mechanic.W06.cost', value: 0 },
  ]);
  const buckets = [0, 0, 0, 0, 0, 0];
  const samples: number[] = [];
  for (let tick = 0; tick < 300; tick++) {
    trial.game.effects.length = 0;
    trial.ticks(1, true);
    const marks = trial.game.effects.filter(
      (m) => m.source === 'W06' && extra(m).bubble === true && extra(m).born === tick,
    );
    expect(marks).toHaveLength(entries.W06.tuning.bubbles.shipped);
    for (const mark of marks) {
      const angle = extra(mark).angle as number;
      samples.push(angle);
      expect(angle).toBeGreaterThanOrEqual(-0.48 - 1e-9);
      expect(angle).toBeLessThanOrEqual(0.48 + 1e-9);
      const bucket = Math.min(5, Math.floor(((angle + 0.48) / 0.96) * 6));
      buckets[bucket]!++;
    }
  }
  expect(samples).toHaveLength(3000);
  expect(Math.min(...samples)).toBeLessThan(-0.46);
  expect(Math.max(...samples)).toBeGreaterThan(0.46);
  expect(Math.abs(samples.reduce((a, b) => a + b, 0) / samples.length)).toBeLessThan(0.03);
  for (const count of buckets) {
    expect(count).toBeGreaterThan(410);
    expect(count).toBeLessThan(590);
  }
});

test('Hydrogenic bubbles slow with distance and expire', () => {
  const { game, ticks } = lane('W06');
  ticks(1);
  const first = game.effects.find(
    (m) => m.source === 'W06' && m.shape === 'disk' && extra(m).bubble === true,
  )!;
  const bubbleId = extra(first).bubbleId as number;
  const speeds: number[] = [extra(first).speed as number];
  const traveled: number[] = [extra(first).traveled as number];
  for (let i = 0; i < 80; i++) {
    game.effects.length = 0;
    ticks(1, false);
    const mark = game.effects.find((m) => m.source === 'W06' && extra(m).bubbleId === bubbleId);
    if (!mark) break;
    speeds.push(extra(mark).speed as number);
    traveled.push(extra(mark).traveled as number);
  }
  expect(speeds.length).toBeGreaterThan(10);
  expect(speeds.length).toBeLessThan(70);
  for (let i = 1; i < speeds.length; i++) expect(speeds[i]!).toBeLessThan(speeds[i - 1]!);
  expect(speeds[speeds.length - 1]!).toBeLessThan(speeds[0]! * 0.25);
  expect(traveled[traveled.length - 1]!).toBeGreaterThan(4);
  expect(Math.max(...traveled)).toBeLessThan(entries.W06.tuning.range.shipped + 0.2);
});

test('Hydrogenic marks bubbled enemies with persistent attach markers and bubble counts', () => {
  const { game, bot, ticks } = lane('W06', [
    { kind: 'number', key: 'mechanic.W06.missChance', value: 0 },
  ]);
  const target = bot(2, 0, 'market', 1000);
  target.open = true;
  ticks(20);
  game.effects.length = 0;
  ticks(1, false);
  const attach = game.effects.filter(
    (m) =>
      m.source === 'W06' && m.shape === 'disk' && extra(m).bubble !== true && m.target === target.id,
  );
  expect(attach).toHaveLength(1);
  expect(attach[0]!.x).toBeCloseTo(target.x, 5);
  expect(attach[0]!.z).toBeCloseTo(target.z, 5);
  expect(attach[0]!.radius).toBeCloseTo(0.16, 5);
  expect(attach[0]!.duration).toBe(1);
  expect(extra(attach[0]!).bubbles as number).toBeGreaterThan(0);
  expect(extra(attach[0]!).attached).toBe(extra(attach[0]!).bubbles);
  expect(extra(attach[0]!).oxygenic).toBe(false);
});

test('Hydrogenic marks bubbled boss parts at their own positions', () => {
  const { game, ticks } = lane('W06', [{ kind: 'number', key: 'mechanic.W06.missChance', value: 0 }]);
  const crane = new SpiderCrane(game);
  crane.phase = 'exposed';
  crane.exposedPart = 1;
  const face = crane.couplings[0];
  Object.assign(face, { x: 2.2, z: 0.5, hp: 1000 });
  game.receiver = crane;
  ticks(30);
  game.effects.length = 0;
  ticks(1, false);
  const attach = game.effects.find(
    (m) => m.source === 'W06' && m.shape === 'disk' && extra(m).bubble !== true && m.target === face.id,
  );
  expect(attach).toBeDefined();
  expect(attach!.x).toBeCloseTo(face.x, 5);
  expect(attach!.z).toBeCloseTo(face.z, 5);
  expect(extra(attach!).bubbles as number).toBeGreaterThan(0);
});

test('Hydrogenic saturates every hull at 15 bubbles', () => {
  const small = lane('W06', [{ kind: 'number', key: 'mechanic.W06.missChance', value: 0 }]);
  const clerk = small.bot(3, 0, 'clerk', 1000);
  small.ticks(320, true);
  expect(small.attached(clerk)).toBe(15);
  expect(1000 - clerk.hp).toBeCloseTo(15 * entries.W06.tuning.damage.shipped, 6);
  expect(1000 - clerk.hp).toBeLessThan(2);

  const large = lane('W06', [{ kind: 'number', key: 'mechanic.W06.missChance', value: 0 }]);
  const market = large.bot(4, 0, 'market', 1000);
  market.open = true;
  large.ticks(320, true);
  const rules = large.game.rules;
  const hullScale = hardnessDamageScale(enemyHardness('market', rules.enemy.market.mass), 0, {
    momentum: 0,
    width: rules.mechanic.W06.width,
    pressure: 1,
  });
  expect(large.attached(market)).toBe(15);
  expect(1000 - market.hp).toBeCloseTo(15 * entries.W06.tuning.damage.shipped * hullScale, 5);
  expect(1000 - market.hp).toBeLessThan(2);
});

test('Hydrogenic bubbles attach and saturate without soaking the hull', () => {
  const { bot, ticks, attached } = lane('W06', [
    { kind: 'number', key: 'mechanic.W06.missChance', value: 0 },
  ]);
  const target = bot(3, 0, 'clerk', 1000);
  ticks(320, true);
  expect(attached(target)).toBe(15);
  expect(target.wet).toBe(0);
  expect(target.soak ?? 0).toBe(0);
  expect(target.soakTick).toBeUndefined();
  expect(1000 - target.hp).toBeCloseTo(15 * entries.W06.tuning.damage.shipped, 6);
});

test('Hydrogenic burst is tiny up to 10 bubbles, ramps 11-15 and caps at 240 HP', () => {
  const base = entries.W06.tuning.burst.shipped;
  const table = Array.from({ length: 16 }, (_, n) => hydrogenicBurstDamage(n, base));
  expect(table).toEqual([0, 1, 1, 2, 3, 4, 5, 6, 7, 9, 10, 19, 47, 93, 157, 240]);
  expect(hydrogenicBurstDamage(5, base)).toBeGreaterThan(hydrogenicBurstDamage(1, base));
  expect(hydrogenicBurstDamage(5, base)).toBeLessThanOrEqual(6);
  expect(hydrogenicBurstDamage(10, base) * 1.57).toBeLessThan(18);
  expect(hydrogenicBurstDamage(11, base)).toBeGreaterThan(hydrogenicBurstDamage(10, base));
  expect(hydrogenicBurstDamage(15, base)).toBe(240);
  expect(hydrogenicBurstDamage(20, base)).toBe(240);
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]) {
    const run = lane('W06', [
      { kind: 'number', key: 'mechanic.W06.missChance', value: 0 },
      { kind: 'number', key: 'mechanic.W06.capacity', value: n },
      { kind: 'number', key: 'mechanic.W06.capacityMax', value: n },
    ]);
    const target = run.bot(3, 0, 'clerk', 10000);
    run.ticks(500, true);
    expect(run.attached(target)).toBe(n);
    expect(target.wet).toBe(0);
    const before = target.hp;
    run.pressure(target);
    expect(before - target.hp).toBeCloseTo(hydrogenicBurstDamage(n, base), 5);
    expect(target.wet).toBeGreaterThan(0);
  }
});

test('full-health light bots survive 1-10 bubble bursts at base and maximum pressure', () => {
  const base = entries.W06.tuning.burst.shipped;
  const contact = entries.W06.tuning.damage.shipped;
  expect([1, 2, 5, 10, 11, 15].map((n) => hydrogenicBurstDamage(n, base))).toEqual([
    1, 1, 4, 10, 19, 240,
  ]);
  for (const force of [0, 3]) {
    const boost = 1 + 0.19 * force;
    for (const kind of ['courier', 'clerk', 'sludge'] as const) {
      const hp = UNITS[kind].hp;
      for (let n = 1; n <= 10; n++) {
        const run = lane('W06', [
          { kind: 'number', key: 'mechanic.W06.missChance', value: 0 },
          { kind: 'number', key: 'mechanic.W06.capacity', value: n },
          { kind: 'number', key: 'mechanic.W06.capacityMax', value: n },
        ]);
        run.game.levels.force = force;
        const target = run.bot(3, 0, kind, hp);
        run.ticks(320, true);
        expect(run.attached(target)).toBe(n);
        expect(target.hp).toBeGreaterThan(0);
        run.pressure(target);
        expect(target.hp).toBeGreaterThan(0);
        expect(target.hp).toBeCloseTo(hp - (hydrogenicBurstDamage(n, base) + n * contact) * boost, 4);
      }
    }
  }
});

test('Hydrogenic chain detonations scale by each victim own attached bubbles', () => {
  const { game, bot, ticks, pressure, attached } = lane('W06', [
    { kind: 'number', key: 'mechanic.W06.missChance', value: 0 },
  ]);
  const small = bot(3, 0, 'clerk', 10000);
  const medium = bot(4, 0, 'sludge', 10000);
  ticks(500, true);
  expect(attached(small)).toBe(15);
  expect(attached(medium)).toBe(15);
  const before = [small.hp, medium.hp];
  pressure(small);
  expect(game.events.filter((event) => event.kind === 'burst')).toHaveLength(2);
  const blast =
    hydrogenicBurstDamage(15, entries.W06.tuning.burst.shipped) +
    hydrogenicBurstDamage(15, entries.W06.tuning.burst.shipped);
  expect(small.hp).toBeCloseTo(before[0] - blast, 5);
  expect(medium.hp).toBeCloseTo(before[1] - blast, 5);
  expect(small.wet).toBeGreaterThan(0);
  expect(medium.wet).toBeGreaterThan(0);
  expect(medium.soak).toBeCloseTo(1, 5);
});

test('Hydrogenic electric discharge bursts and soaks, while Oxygenic refuses', () => {
  const basic = lane('W06', [{ kind: 'number', key: 'mechanic.W06.missChance', value: 0 }]);
  const target = basic.bot(3, 0, 'clerk', 1000);
  basic.ticks(320, true);
  const count = basic.attached(target);
  expect(count).toBe(15);
  const before = target.hp;
  const handler = basic.effect as Hydrogenic;
  expect(handler.discharge(basic.game.combat, target)).toBe(1);
  expect(before - target.hp).toBeCloseTo(
    hydrogenicBurstDamage(count, entries.W06.tuning.burst.shipped),
    5,
  );
  expect(target.wet).toBeGreaterThan(0);
  expect(handler.discharge(basic.game.combat, target)).toBe(0);
  expect(target.hp).toBeCloseTo(
    before - hydrogenicBurstDamage(count, entries.W06.tuning.burst.shipped),
    5,
  );

  const oxy = lane('W06', [{ kind: 'number', key: 'mechanic.W06.missChance', value: 0 }]);
  oxy.select('M29');
  const corroded = oxy.bot(3, 0, 'clerk', 1000);
  oxy.ticks(320, true);
  expect(oxy.attached(corroded)).toBe(15);
  expect(corroded.wet).toBe(0);
  expect(corroded.soak ?? 0).toBe(0);
  const hp = corroded.hp;
  const oxyHandler = oxy.effect as Hydrogenic;
  expect(oxyHandler.discharge(oxy.game.combat, corroded)).toBe(0);
  expect(corroded.hp).toBe(hp);
  expect(corroded.wet).toBe(0);
  expect(corroded.soak ?? 0).toBe(0);
  expect(corroded.corrosion ?? 0).toBeGreaterThan(0);
});

test('Hydrogenic single emissions barely scratch hulls while chain bursts stay heavy', () => {
  const { bot, ticks, pressure, attached } = lane('W06', [
    { kind: 'number', key: 'mechanic.W06.missChance', value: 0 },
  ]);
  const target = bot(2, 0, 'clerk', 1000);
  ticks(1);
  ticks(20, false);
  const scratched = 1000 - target.hp;
  expect(scratched).toBeGreaterThan(0);
  expect(scratched).toBeLessThanOrEqual(
    entries.W06.tuning.bubbles.shipped * entries.W06.tuning.damage.shipped + 1e-9,
  );
  expect(scratched).toBeLessThan(2);
  const count = attached(target);
  expect(count).toBeGreaterThanOrEqual(1);
  expect(count).toBeLessThanOrEqual(entries.W06.tuning.capacity.shipped);
  const before = target.hp;
  pressure(target);
  expect(before - target.hp).toBeCloseTo(
    hydrogenicBurstDamage(count, entries.W06.tuning.burst.shipped),
    5,
  );
  expect(target.wet).toBeGreaterThan(0);
});

test('Hydrogenic passes about one quarter of bubbles through each hull', () => {
  const { game, bot, ticks, effect } = lane('W06', [
    { kind: 'number', key: 'mechanic.W06.interval', value: 1 },
  ]);
  const target = bot(1.5, 0, 'market', 100000);
  target.open = true;
  const rolls = 120;
  const perEmission = entries.W06.tuning.bubbles.shipped;
  let attached = 0;
  for (let i = 0; i < rolls; i++) {
    ticks(1, true);
    ticks(15, false);
    game.effects.length = 0;
    ticks(1, false);
    const marker = game.effects.find(
      (m) =>
        m.source === 'W06' && m.shape === 'disk' && extra(m).bubble !== true && m.target === target.id,
    );
    if (marker) attached += extra(marker).bubbles as number;
    const event = {
      target,
      source: 'pulse',
      direct: true,
      secondary: false,
      damage: 0,
      push: 0,
      from: game.player,
    };
    effect.impact!(game.combat, event); // clear attached bubbles before the next emission
    target.hp = 100000;
  }
  const expected = rolls * perEmission * 0.75;
  expect(Math.abs(attached - expected)).toBeLessThan(rolls * perEmission * 0.05);
});

test('Hydrogenic pulse or counterjet detonates bubbled bots in a chain and consumes bubbles', () => {
  const { game, bot, ticks, pressure, attached } = lane('W06', [
    { kind: 'number', key: 'mechanic.W06.missChance', value: 0 },
  ]);
  const first = bot(3, 0, 'clerk', 1000);
  const second = bot(4, 0, 'clerk', 1000);
  ticks(120);
  ticks(30, false);
  expect(first.hp).toBeLessThan(1000);
  expect(second.hp).toBeLessThan(1000);
  expect(attached(first)).toBe(15);
  expect(attached(second)).toBe(15);
  expect(first.wet).toBe(0);
  expect(second.wet).toBe(0);
  const before = [first.hp, second.hp];
  pressure(first);
  const bursts = game.events.filter((event) => event.kind === 'burst');
  expect(bursts.length).toBe(2);
  const blast = hydrogenicBurstDamage(15, entries.W06.tuning.burst.shipped);
  expect(first.hp).toBeCloseTo(before[0] - 2 * blast, 5);
  expect(second.hp).toBeCloseTo(before[1] - 2 * blast, 5);
  expect(first.wet).toBeGreaterThan(0);
  expect(second.wet).toBeGreaterThan(0);
  expect(first.soak).toBeCloseTo(1, 5);
  const after = [first.hp, second.hp];
  const wet = [first.wet, second.wet];
  pressure(first);
  expect(game.events.filter((event) => event.kind === 'burst').length).toBe(2);
  expect([first.hp, second.hp]).toEqual(after);
  expect([first.wet, second.wet]).toEqual(wet);
});

test('Hydrogenic ability hook reacts to pulse and counterjet for bubbled hulls in reach', () => {
  for (const source of ['pulse', 'counterjet'] as const) {
    const { game, bot, ticks, effect, attached } = lane('W06', [
      { kind: 'number', key: 'mechanic.W06.missChance', value: 0 },
    ]);
    Object.assign(game.player, { aim: { x: 12, z: 0.5 } });
    const target = bot(2, 0, 'clerk', 1000);
    ticks(1);
    ticks(20, false);
    expect(target.hp).toBeLessThan(1000);
    const count = attached(target);
    expect(count).toBeGreaterThanOrEqual(1);
    const before = target.hp;
    effect.ability!(game.combat, source);
    expect(target.hp).toBeCloseTo(
      before - hydrogenicBurstDamage(count, entries.W06.tuning.burst.shipped),
      5,
    );
    expect(target.wet).toBeGreaterThan(0);
    expect(game.events.some((event) => event.kind === 'burst')).toBe(true);
  }
});

test('Hydrogenic bubbles expire after ten seconds and no longer detonate', () => {
  const { bot, ticks, pressure, game } = lane('W06', [
    { kind: 'number', key: 'mechanic.W06.missChance', value: 0 },
  ]);
  const target = bot(3);
  ticks(1);
  ticks(20, false);
  expect(target.hp).toBeLessThan(100);
  const hp = target.hp;
  ticks(entries.W06.tuning.expiry.shipped + 2, false);
  pressure(target);
  expect(target.hp).toBe(hp);
  expect(game.events.some((event) => event.kind === 'burst')).toBe(false);
});

test('Hydrogenic bubbles attach to and damage an exposed boss coupling', () => {
  const session = new TrialSession({
    ...fixture('F7', { variant: 'receiver-1-exposed' }),
    pair: readPair(null, 'W06'),
  });
  const face = session.game.receiver!.active!;
  const hp = face.hp;
  const step = (n: number, held: number) => {
    for (let tick = 0; tick < n; tick++) {
      const input = scriptedInput(session);
      input.spray = tick < held;
      session.advance(input);
    }
  };
  step(1, 1);
  step(17, 17);
  step(32, 0);
  expect(face.hp).toBeLessThan(hp);
});

test('Hydrogenic pulse detonates bubbles on an exposed boss coupling', () => {
  const { game, effect, ticks, attached } = lane('W06', [
    { kind: 'number', key: 'mechanic.W06.missChance', value: 0 },
  ]);
  const crane = new SpiderCrane(game);
  crane.phase = 'exposed';
  crane.exposedPart = 1;
  const face = crane.couplings[0];
  Object.assign(face, { x: 2.2, z: 0.5, hp: 1000 });
  game.receiver = crane;
  ticks(1);
  ticks(30, false);
  const hp = face.hp;
  expect(hp).toBeLessThan(1000);
  const count = attached(face);
  expect(count).toBeGreaterThanOrEqual(1);
  effect.ability!(game.combat, 'pulse');
  expect(hp - face.hp).toBeCloseTo(hydrogenicBurstDamage(count, entries.W06.tuning.burst.shipped), 5);
  expect(game.events.filter((event) => event.kind === 'burst')).toHaveLength(1);
  const after = face.hp;
  effect.ability!(game.combat, 'pulse');
  expect(face.hp).toBe(after);
  expect(game.events.filter((event) => event.kind === 'burst')).toHaveLength(1);
});

test('Hedge holds its bubble until release and bursts many long traveling spikes in every direction', () => {
  const { game, frame, ticks, spawn, select } = lane('W04');
  select('M26');
  const front = spawn('clerk', 2.55, 0.5);
  const behind = spawn('clerk', 3.45, 0.5);
  const side = spawn('clerk', 0.75, 2.5);
  const diagonal = spawn('clerk', 2.15, 1.9);
  const far = spawn('clerk', 5.5, 0.5);
  ticks(1);
  expect(frame.paid).toBe(true);
  expect(game.effects.filter((m) => m.source === 'W04' && m.shape === 'line')).toHaveLength(0);
  expect([front, behind, side, diagonal, far].map((target) => target.hp)).toEqual([
    100, 100, 100, 100, 100,
  ]);
  game.effects.length = 0;
  ticks(1, false);
  const lines = game.effects.filter((m) => m.source === 'W04' && m.shape === 'line');
  expect(lines.length).toBeGreaterThanOrEqual(16);
  expect(new Set(lines.map((m) => extra(m).spikeId)).size).toBe(lines.length);
  expect(lines.every((m) => extra(m).spike === 'hedge' && extra(m).cone === true)).toBe(true);
  for (const line of lines) {
    const length = Math.hypot(line.end.x - line.x, line.end.z - line.z);
    expect(length).toBeGreaterThan(1.5);
  }
  expect(lines.filter((m) => m.end.x > m.x).length).toBeGreaterThanOrEqual(5);
  expect(lines.filter((m) => m.end.x < m.x).length).toBeGreaterThanOrEqual(5);
  expect(lines.filter((m) => m.end.z > m.z).length).toBeGreaterThanOrEqual(5);
  expect(lines.filter((m) => m.end.z < m.z).length).toBeGreaterThanOrEqual(5);
  expect([front, behind, side, diagonal, far].map((target) => target.hp)).toEqual([
    100, 100, 100, 100, 100,
  ]);
  ticks(8, false);
  const damaged = [front, behind, side, diagonal];
  for (const target of damaged) {
    expect(target.hp).toBeLessThan(100);
    expect(target.hp).toBeGreaterThanOrEqual(80);
  }
  expect(far.hp).toBe(100);
  const settled = damaged.map((target) => target.hp);
  ticks(10, false);
  expect(damaged.map((target) => target.hp)).toEqual(settled);
  expect(far.hp).toBe(100);
});

test('Hedge explodes at maximum range while fire is held', () => {
  const { ticks, spawn, select } = lane('W04', [
    { kind: 'number', key: 'mechanic.W04.range', value: 2 },
  ]);
  select('M26');
  const target = spawn('clerk', 4.4, 0.5);
  ticks(8);
  expect(target.hp).toBe(100);
  ticks(4);
  expect(target.hp).toBeLessThan(100);
  expect(target.hp).toBeGreaterThanOrEqual(80);
});

test('Blackhole launches sticky spikes through walls, lumps and rebounds every target in radius', () => {
  const { game, ticks, spawn, select } = lane('W04');
  select('M27');
  game.map.tiles[cellAt(2.5, 0.5)].solid = true;
  const behindWall = spawn('clerk', 4.0, 0.5);
  const open = spawn('clerk', 0.75, 3.0);
  const open2 = spawn('clerk', 0.75, 2.2);
  const outside = spawn('clerk', 6.5, 0.5);
  ticks(1);
  expect(game.effects.filter((m) => m.source === 'W04' && m.shape === 'line')).toHaveLength(0);
  expect([behindWall.hp, open.hp, open2.hp, outside.hp]).toEqual([100, 100, 100, 100]);
  game.effects.length = 0;
  ticks(1, false);
  expect([behindWall.hp, open.hp, open2.hp, outside.hp]).toEqual([100, 100, 100, 100]);
  const flying = game.effects.filter(
    (m) => m.source === 'W04' && m.shape === 'line' && extra(m).spike === 'sticky',
  );
  expect(flying).toHaveLength(3);
  expect(flying.every((m) => (extra(m).blob as number) > 0 && m.target !== undefined)).toBe(true);
  expect(flying.some((m) => m.target === behindWall.id)).toBe(true);
  expect(flying.some((m) => m.target === open.id)).toBe(true);
  expect(flying.some((m) => m.target === open2.id)).toBe(true);
  ticks(12, false);
  expect(behindWall.hp).toBeCloseTo(91, 5);
  expect(open.hp).toBeCloseTo(91, 5);
  expect(open2.hp).toBeCloseTo(91, 5);
  expect(outside.hp).toBe(100);

  const center = { x: 0.75, z: 0.5 };
  const targets = [behindWall, open, open2];
  const closest = [Infinity, Infinity, Infinity];
  const reboundStep = [0, 0, 0];
  const previous = targets.map((target) => ({ x: target.x, z: target.z }));
  let sawCluster = game.effects.some(
    (m) =>
      m.source === 'W04' &&
      extra(m).collapse === true &&
      extra(m).lump === true &&
      extra(m).phase !== 'rebound',
  );
  let sawRebound = false;
  let rebounding = false;
  for (let i = 0; i < 120; i++) {
    game.effects.length = 0;
    ticks(1, false);
    if (
      game.effects.some(
        (m) =>
          m.source === 'W04' &&
          extra(m).collapse === true &&
          extra(m).lump === true &&
          extra(m).phase !== 'rebound',
      )
    )
      sawCluster = true;
    if (
      game.effects.some(
        (m) => m.source === 'W04' && extra(m).collapse === true && extra(m).phase === 'rebound',
      )
    )
      sawRebound = true;
    targets.forEach((target, index) => {
      const distance = Math.hypot(target.x - center.x, target.z - center.z);
      if (distance < closest[index]!) closest[index] = distance;
      if (rebounding) {
        const moved = Math.hypot(target.x - previous[index]!.x, target.z - previous[index]!.z);
        if (moved > reboundStep[index]!) reboundStep[index] = moved;
      }
      previous[index] = { x: target.x, z: target.z };
    });
    rebounding = sawRebound;
  }
  expect(sawCluster).toBe(true);
  expect(sawRebound).toBe(true);
  expect(behindWall.hp).toBeCloseTo(70, 5);
  expect(open.hp).toBeCloseTo(70, 5);
  expect(open2.hp).toBeCloseTo(70, 5);
  expect(outside.hp).toBe(100);
  const rebound = reworked.M27.tuning.rebound.shipped;
  for (const [index, target] of targets.entries()) {
    expect(closest[index]!).toBeLessThan(index === 0 ? 3.2 : 0.8);
    const finalDistance = Math.hypot(target.x - center.x, target.z - center.z);
    expect(finalDistance).toBeGreaterThan(closest[index]! + 0.5);
    expect(reboundStep[index]!).toBeGreaterThan(0);
    expect(reboundStep[index]!).toBeLessThanOrEqual((rebound * 1.5) / 60 + 1e-6);
  }
  expect(Math.hypot(open.x - open2.x, open.z - open2.z)).toBeGreaterThan(0.8);
  ticks(20, false);
  expect(behindWall.hp).toBeCloseTo(70, 5);
  expect(open.hp).toBeCloseTo(70, 5);
  expect(open2.hp).toBeCloseTo(70, 5);
});

test('Blackhole spike and collapse damage scale with Water Under Pressure', () => {
  const damage = (force: number) => {
    const { game, ticks, spawn, select } = lane('W04');
    select('M27');
    game.levels.force = force;
    const target = spawn('clerk', 0.75, 3.0);
    ticks(1);
    ticks(1, false);
    let spike = -1;
    let collapse = -1;
    let previous = target.hp;
    for (let i = 0; i < 120 && collapse < 0; i++) {
      ticks(1, false);
      if (spike < 0 && target.hp < previous) spike = previous - target.hp;
      else if (spike >= 0 && target.hp < previous) collapse = previous - target.hp;
      previous = target.hp;
    }
    return { spike, collapse };
  };
  const base = damage(0);
  const boosted = damage(3);
  expect(base.spike).toBeCloseTo(9, 5);
  expect(base.collapse).toBeCloseTo(21, 5);
  const pressure = 1 + 0.19 * 3;
  expect(boosted.spike).toBeCloseTo(9 * pressure, 5);
  expect(boosted.collapse).toBeCloseTo(21 * pressure, 5);
  expect(boosted.spike / base.spike).toBeCloseTo(pressure, 5);
  expect(boosted.collapse / base.collapse).toBeCloseTo(pressure, 5);
});

test('Blackhole spikes and collapses an anchored boss part with pressure scaling and without moving it', () => {
  const bossDamage = (force: number) => {
    const { game, ticks, select } = lane('W04');
    select('M27');
    game.levels.force = force;
    const crane = new SpiderCrane(game);
    crane.phase = 'exposed';
    crane.exposedPart = 1;
    const face = crane.couplings[0];
    Object.assign(face, { x: 2.2, z: 0.5, hp: 1000 });
    game.receiver = crane;
    const x0 = face.x;
    const z0 = face.z;
    ticks(1);
    game.effects.length = 0;
    ticks(1, false);
    const flying = game.effects.filter(
      (m) => m.source === 'W04' && m.shape === 'line' && extra(m).spike === 'sticky',
    );
    const targeted = flying.some((m) => m.target === face.id);
    let spike = -1;
    let collapse = -1;
    let previous = face.hp;
    for (let i = 0; i < 120 && collapse < 0; i++) {
      ticks(1, false);
      if (spike < 0 && face.hp < previous) spike = previous - face.hp;
      else if (spike >= 0 && face.hp < previous) collapse = previous - face.hp;
      previous = face.hp;
    }
    return {
      targeted,
      spike,
      collapse,
      dx: face.x - x0,
      dz: face.z - z0,
    };
  };
  const base = bossDamage(0);
  const boosted = bossDamage(2);
  expect(base.targeted).toBe(true);
  expect(boosted.targeted).toBe(true);
  expect(base.spike).toBeCloseTo(9, 5);
  expect(base.collapse).toBeCloseTo(21, 5);
  const pressure = 1 + 0.19 * 2;
  expect(boosted.spike).toBeCloseTo(9 * pressure, 5);
  expect(boosted.collapse).toBeCloseTo(21 * pressure, 5);
  for (const result of [base, boosted]) {
    expect(result.dx).toBeCloseTo(0, 5);
    expect(result.dz).toBeCloseTo(0, 5);
  }
});

test('Blackhole rebound decelerates smoothly and respects walls', () => {
  const run = (walled: boolean) => {
    const { game, ticks, spawn, select } = lane('W04', [
      { kind: 'number', key: 'mechanic.M27.rebound', value: 12 },
    ]);
    select('M27');
    if (walled) {
      game.map.tiles[cellAt(0.5, 3.5)].solid = true;
      game.map.tiles[cellAt(1.5, 3.5)].solid = true;
    }
    const target = spawn('clerk', 0.75, 1.8);
    ticks(1);
    ticks(1, false);
    let sawRebound = false;
    let rebounding = false;
    let maxStep = 0;
    let minDistance = Infinity;
    let previous = { x: target.x, z: target.z };
    for (let i = 0; i < 120; i++) {
      game.effects.length = 0;
      ticks(1, false);
      if (
        game.effects.some(
          (m) => m.source === 'W04' && extra(m).collapse === true && extra(m).phase === 'rebound',
        )
      )
        sawRebound = true;
      if (rebounding) {
        maxStep = Math.max(maxStep, Math.hypot(target.x - previous.x, target.z - previous.z));
      }
      previous = { x: target.x, z: target.z };
      rebounding = sawRebound;
      minDistance = Math.min(minDistance, Math.hypot(target.x - 0.75, target.z - 0.5));
    }
    return { game, target, sawRebound, maxStep, minDistance };
  };
  const open = run(false);
  const walled = run(true);
  for (const result of [open, walled]) {
    expect(result.sawRebound).toBe(true);
    expect(result.target.hp).toBeCloseTo(70, 5);
    expect(result.minDistance).toBeLessThan(0.8);
    expect(result.maxStep).toBeGreaterThan(0.02);
    expect(result.maxStep).toBeLessThanOrEqual((12 * 1.5) / 60 + 1e-6);
  }
  expect(open.target.z).toBeGreaterThan(2.9);
  expect(walled.target.z).toBeLessThanOrEqual(2.62);
  expect(walled.target.z).toBeGreaterThan(1.6);
  expect(walled.game.map.tiles[cellAt(walled.target.x, walled.target.z)]?.solid).toBe(false);
});

test('Glaves fill three circles around the player in order without firing the base ring', () => {
  const { game, frame, effect, select } = lane('W05');
  select('M28');
  const radii: number[] = [];
  const seen = new Set<number>();
  let rings = 0;
  for (let step = 0; step < 8 * 18; step++) {
    game.effects.length = 0;
    frame.held = true;
    frame.paid = false;
    effect.fire!(game.combat, frame);
    game.combatTick++;
    rings += game.effects.filter((m) => m.shape === 'ring').length;
    for (const mark of game.effects.filter(
      (m) => m.source === 'W05' && m.shape === 'line' && extra(m).spike === 'knife',
    )) {
      const id = extra(mark).knife as number;
      if (seen.has(id)) continue;
      seen.add(id);
      radii.push(extra(mark).orbit as number);
    }
  }
  expect(radii).toHaveLength(18);
  expect(radii.slice(0, 6).every((radius) => Math.abs(radius - 1.5) < 1e-6)).toBe(true);
  expect(radii.slice(6, 12).every((radius) => Math.abs(radius - 2.3) < 1e-6)).toBe(true);
  expect(radii.slice(12, 18).every((radius) => Math.abs(radius - 3.1) < 1e-6)).toBe(true);
  expect(rings).toBe(0);
});

test('Glaves knives look like water spikes and spin much faster', () => {
  const { game, ticks, select } = lane('W05');
  select('M28');
  ticks(1);
  const first = game.effects.find(
    (m) => m.source === 'W05' && m.shape === 'line' && extra(m).spike === 'knife',
  )!;
  expect(first).toBeDefined();
  expect(extra(first).taper).toBe(true);
  expect(extra(first).length as number).toBeGreaterThanOrEqual(0.5);
  expect(Math.hypot(first.end.x - first.x, first.end.z - first.z)).toBeGreaterThanOrEqual(0.5);
  const angle0 = extra(first).angle as number;
  game.effects.length = 0;
  ticks(1, false);
  const second = game.effects.find(
    (m) => m.source === 'W05' && m.shape === 'line' && extra(m).spike === 'knife',
  )!;
  const angle1 = extra(second).angle as number;
  const delta = (((angle1 - angle0) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  expect(delta).toBeGreaterThan(0.05);
  expect(delta).toBeLessThan(0.09);
});

test('Glaves knives die on the first enemy they touch', () => {
  const { game, ticks, spawn, select } = lane('W05');
  select('M28');
  const target = spawn('clerk', 0.5 + 1.5, 0.5);
  ticks(1);
  expect(target.hp).toBeCloseTo(92.5, 5);
  game.effects.length = 0;
  ticks(1, false);
  expect(target.hp).toBeCloseTo(92.5, 5);
  expect(
    game.effects.filter((m) => m.source === 'W05' && m.shape === 'line' && extra(m).spike === 'knife'),
  ).toHaveLength(0);
});

test('Glaves knives survive 7.5 seconds and then expire', () => {
  const { game, ticks, select } = lane('W05');
  select('M28');
  ticks(1);
  ticks(1, false);
  game.effects.length = 0;
  ticks(447, false);
  expect(
    game.effects.some((m) => m.source === 'W05' && m.shape === 'line' && extra(m).spike === 'knife'),
  ).toBe(true);
  game.effects.length = 0;
  ticks(1, false);
  expect(
    game.effects.some((m) => m.source === 'W05' && m.shape === 'line' && extra(m).spike === 'knife'),
  ).toBe(false);
});

test('Oxygenic suppresses pulse and counterjet detonation while bubbles still corrode', () => {
  const { game, bot, ticks, effect, pressure, select } = lane('W06', [
    { kind: 'number', key: 'mechanic.W06.missChance', value: 0 },
  ]);
  select('M29');
  const first = bot(3);
  const second = bot(4);
  ticks(120);
  ticks(30, false);
  expect(first.hp).toBeLessThan(100);
  expect(second.hp).toBeLessThan(100);
  const before = [first.hp, second.hp];
  expect(first.wet).toBe(0);
  expect(first.soak ?? 0).toBe(0);
  expect(second.wet).toBe(0);
  expect(second.soak ?? 0).toBe(0);
  pressure(first);
  pressure(second, 'counterjet');
  effect.ability!(game.combat, 'pulse');
  effect.ability!(game.combat, 'counterjet');
  expect([first.hp, second.hp]).toEqual(before);
  expect(game.events.filter((event) => event.kind === 'burst')).toHaveLength(0);
  expect(first.wet).toBe(0);
  expect(first.soak ?? 0).toBe(0);
  expect(second.wet).toBe(0);
  expect(second.soak ?? 0).toBe(0);
  expect(first.corrosion ?? 0).toBeGreaterThan(0);
  expect(second.corrosion ?? 0).toBeGreaterThan(0);
});

test('Oxygenic applies corrosion level 1 when no corrosion gear is fitted', () => {
  const { game, bot, ticks, select } = lane('W06', [
    { kind: 'number', key: 'mechanic.W06.missChance', value: 0 },
  ]);
  select('M29');
  expect(game.survivors.rank.rust).toBe(0);
  const target = bot(3, 0, 'clerk', 1000);
  ticks(1);
  ticks(130, false);
  expect(target.corrosion).toBeCloseTo(FULL_RUST, 5);
  expect(isFullyRusted(target.corrosion)).toBe(true);
  expect(target.wet).toBe(0);
  expect(target.soak ?? 0).toBe(0);
  expect(target.stun ?? 0).toBe(0);
  expect('rustHold' in target && typeof target.rustHold === 'number').toBe(true);
  if ('rustHold' in target && typeof target.rustHold === 'number')
    expect(target.rustHold).toBeCloseTo(RUST_HOLD + 15 / 60, 6);
  const status = game.combat.status(target);
  expect(status.slow).toBeCloseTo(
    (reworked.M29.tuning.slow.shipped / 100) * rustStrength(target.corrosion),
    6,
  );
  expect(status.slow).toBeGreaterThan(0.1);
  expect(status.slowUntil).toBeGreaterThan(game.combatTick);
});

test('Oxygenic applies the fitted Rust Injector and Grinding Paste effects', () => {
  const { game, bot, ticks, select } = lane('W06', [
    { kind: 'number', key: 'mechanic.W06.missChance', value: 0 },
  ]);
  select('M29');
  game.survivors.rank.rust = 4;
  game.survivors.grinding = true;
  const target = bot(4, 0, 'market', 100000);
  target.open = true;
  ticks(1);
  ticks(120, false);
  expect(target.corrosion).toBeCloseTo(FULL_RUST, 5);
  expect('rustStunned' in target && target.rustStunned === true).toBe(true);
  expect(target.stun).toBeCloseTo(RUST_STUN, 5);
  expect('rustHold' in target && typeof target.rustHold === 'number').toBe(true);
  if ('rustHold' in target && typeof target.rustHold === 'number')
    expect(target.rustHold).toBeGreaterThanOrEqual(GRIND_WINDOW);
  expect(game.combat.status(target).slow).toBeUndefined();
});

test('Grinding Paste speeds Oxygenic corrosion on heavy hulls only', () => {
  function measure(grinding: boolean, kind: EnemyKind) {
    const { game, bot, ticks, select } = lane('W06', [
      { kind: 'number', key: 'mechanic.W06.missChance', value: 0 },
    ]);
    select('M29');
    game.survivors.rank.rust = 1;
    game.survivors.grinding = grinding;
    const target = bot(4, 0, kind, 100000);
    if (kind === 'market') target.open = true;
    ticks(1);
    ticks(40, false);
    return target.corrosion ?? 0;
  }
  expect(measure(true, 'market')).toBeGreaterThan(measure(false, 'market') * 1.4);
  expect(measure(true, 'clerk')).toBeCloseTo(measure(false, 'clerk'), 6);
});

test('Oxygenic suppresses bubble detonation on an exposed boss coupling', () => {
  const { game, effect, ticks, select } = lane('W06', [
    { kind: 'number', key: 'mechanic.W06.missChance', value: 0 },
  ]);
  select('M29');
  const crane = new SpiderCrane(game);
  crane.phase = 'exposed';
  crane.exposedPart = 1;
  const face = crane.couplings[0];
  Object.assign(face, { x: 2.2, z: 0.5, hp: 1000 });
  game.receiver = crane;
  ticks(1);
  ticks(30, false);
  const attached = face.hp;
  expect(attached).toBeLessThan(1000);
  effect.ability!(game.combat, 'pulse');
  effect.ability!(game.combat, 'counterjet');
  expect(face.hp).toBe(attached);
  expect(game.events.filter((event) => event.kind === 'burst')).toHaveLength(0);
});
