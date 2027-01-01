import { expect, test } from 'bun:test';
import { Game, STEP } from '../game';
import { cellAt } from '../grid';
import { NOZZLES } from '../nozzles';
import type { Frame, Pattern } from './behavior';
import { entries } from './mod-lanes';

const input = { x: 0, z: 0, aim: { x: 11.5, z: 0.5 }, spray: true, pulse: false, burst: false };
const frame: Frame = { input, aim: { x: 1, z: 0 }, selected: true, paid: true, held: true, rank: 1 };
const needle = 33 * STEP * NOZZLES.narrow.damage;

function yard(mutator: keyof typeof entries | 'standard') {
  const game = new Game(false, 41, false, 1, 'campaign', { trial: true });
  game.phase = 'combat';
  game.map.objectives = [];
  game.map.taps = [];
  for (const tile of game.map.tiles) tile.solid = false;
  game.scenery.restore([]);
  const nozzle = mutator >= 'M04' && mutator !== 'standard' ? 'triple' : 'narrow';
  Object.assign(game.player, { x: 0.5, z: 0.5, nozzle, mutator });
  return game;
}

function plate(game: Game, depth: number, offset = 0, controller: 'fixed' | 'passive' = 'fixed') {
  return game.spawnFixture({
    id: `plate-${depth}-${offset}`,
    kind: 'clerk',
    variant: 'normal',
    controller,
    position: { x: 0.5 + depth, z: 0.5 + offset },
    hp: 100,
    facing: 0,
    tick: 0,
    count: 1,
    spacing: 0,
  });
}

function fire(game: Game, ticks: number) {
  for (let i = 0; i < ticks; i++) game.step(STEP, input);
}

function shot(): Pattern {
  return {
    angles: NOZZLES.triple.angles,
    heading: 0,
    damage: 1,
    push: 1,
    width: 0.2,
    reach: 8,
    spread: 0.04,
    propDamage: 1,
    gap: false,
    rotorPhase: 0,
    rotorRadius: 0,
    pierce: 0,
    secondaryScale: 1,
    cost: 1,
    recoil: 0,
  };
}

test('Stitch spends through six silent ticks, pierces only once and keeps abrasion on the lead hull', () => {
  const game = yard('M01');
  const third = plate(game, 7.5);
  const rear = plate(game, 6);
  const front = plate(game, 3);
  game.survivors.rank.rust = 1;
  fire(game, 11);
  const a = front.hp,
    b = rear.hp;
  fire(game, 1);
  expect(a - front.hp).toBeCloseTo(needle * 1.2, 8);
  expect(b - rear.hp).toBeCloseTo(needle * 0.75, 8);
  expect(front.corrosion).toBeGreaterThan(0);
  expect(rear.corrosion ?? 0).toBe(0);

  const water = game.player.water;
  fire(game, 6);
  expect(water - game.player.water).toBeCloseTo(6 * 7.92 * STEP, 8);
  for (let i = 0; i < 10; i++) game.step(STEP, { ...input, spray: false });
  const first = front.hp,
    second = rear.hp;
  expect(100 - first).toBeCloseTo(12 * needle * 1.2, 8);
  expect(100 - second).toBeCloseTo(12 * needle * 0.75, 8);
  game.survivors.rank.abrasion = 1;
  fire(game, 1);
  for (let i = 0; i < 10; i++) game.step(STEP, { ...input, spray: false });
  expect(first - front.hp).toBeGreaterThan(needle * 1.2);
  expect(second - rear.hp).toBeCloseTo(needle * 0.75, 8);
  expect(third.hp).toBe(100);
});

test('Stitch cannot reach through cover or bend to an offset second hull', () => {
  const game = yard('M01');
  plate(game, 3);
  const hidden = plate(game, 6),
    offset = plate(game, 4, 1.5);
  game.map.tiles[cellAt(5.5, 0.5)].solid = true;
  fire(game, 30);
  expect(hidden.hp).toBe(100);
  expect(offset.hp).toBe(100);
});

test('Sight Glass needs 24 consecutive contacts on the same pool; missed, released or swapped frames break it', () => {
  const ctx = yard('M02').combat;
  const mod = entries.M02.behavior.create();
  function tick(pool?: string, current = frame) {
    const spray = shot();
    mod.pattern!(ctx, current, spray);
    const scale = pool === undefined ? 0 : mod.contact!(ctx, pool);
    mod.settle!(ctx, current);
    return [spray.width, spray.spread, spray.push, scale];
  }
  const normal = [0.2, 0.04, 0.5, 1];
  for (const stop of [frame, { ...frame, held: false }, { ...frame, selected: false }]) {
    for (let i = 0; i < 24; i++) expect(tick('face')).toEqual(normal);
    expect(tick('face')).toEqual([0.1, 0.02, 0.5, 1.3]);
    tick(undefined, stop);
  }
  for (let i = 0; i < 24; i++) tick('face');
  expect(tick('escort')[3]).toBe(1);
  expect(tick('escort')).toEqual(normal);
});

test('Pilot Hole doubles prop damage, not bot damage, and a breaking prop still shields its lane', () => {
  function trial(mod: 'standard' | 'M03') {
    const game = yard(mod);
    game.scenery.restore([
      {
        kind: 'sawhorse',
        cell: cellAt(3.5, 0.5),
        x: 3.5,
        z: 0.5,
        hp: 100,
        capacity: 100,
        stage: 0,
        angle: 0,
      },
    ]);
    const rear = plate(game, 6);
    fire(game, 12);
    return { game, prop: game.scenery.props[0], rear };
  }
  const stock = trial('standard');
  const { game, prop, rear } = trial('M03');
  expect(100 - prop.hp).toBeCloseTo(2 * (100 - stock.prop.hp), 8);
  prop.hp = 0.01;
  fire(game, 1);
  expect(prop.hp).toBeLessThanOrEqual(0);
  expect(rear.hp).toBe(100);
  for (let i = 0; i < 8 && rear.hp === 100; i++) fire(game, 1);
  expect(100 - rear.hp).toBeCloseTo(needle * 0.85, 8);
});

test('Crossroads rejoins behind a blocked centre lane without stacking hits or keeping wide flanks', () => {
  const game = yard('M04');
  game.player.z = 0.8;
  const east = { ...input, aim: { x: 11.5, z: 0.8 } };
  const middle = plate(game, 4, 0.3);
  const wide = plate(game, 5, 0.3 + 5 * Math.tan(0.31));
  game.map.tiles[cellAt(2.5, 0.5)].solid = true;
  for (let i = 0; i < 12; i++) game.step(STEP, east);
  expect(middle.hp).toBeLessThan(100);
  game.map.tiles[cellAt(2.5, 0.5)].solid = false;
  const hp = middle.hp;
  game.step(STEP, east);
  expect(hp - middle.hp).toBeCloseTo(33 * STEP * NOZZLES.triple.damage, 8);
  expect(wide.hp).toBe(100);
});

test('Ratchet advances one strand per eight paid ticks and does not restart on a swap', () => {
  const ctx = yard('M05').combat;
  const mod = entries.M05.behavior.create();
  for (const angle of [-0.31, 0, 0.31, -0.31]) {
    for (let i = 0; i < 8; i++) {
      const p = shot();
      mod.pattern!(ctx, frame, p);
      expect(p.angles).toEqual([angle]);
      expect(p.push).toBe(2);
      expect(p.damage).toBe(1);
    }
    mod.settle?.(ctx, { ...frame, selected: false, paid: false });
  }
});

test('Tailpipe shoves only the nearest pursuer, without damage or Rust, retaining two forward strands', () => {
  const game = yard('M06');
  game.survivors.rank.rust = 1;
  const first = plate(game, -1.5, 0, 'passive');
  const next = plate(game, -3, 0, 'passive');
  const centre = plate(game, 4);
  const left = plate(game, 4, -4 * Math.tan(0.31));
  const right = plate(game, 4, 4 * Math.tan(0.31));
  fire(game, 9);
  expect(first.x).toBeLessThan(-1);
  expect(first.hp).toBe(100);
  expect(first.corrosion ?? 0).toBe(0);
  expect(next.x).toBe(-2.5);
  expect(centre.hp).toBeLessThan(100);
  expect(left.hp).toBeLessThan(100);
  expect(right.hp).toBe(100);
});

test('Tailpipe cannot shove through a rear wall or reach as far as a forward lane', () => {
  const game = yard('M06');
  const far = plate(game, -6, 0, 'passive');
  fire(game, 15);
  expect(far.x).toBe(-5.5);
  // Let shots already beyond the future barricade leave the street.
  for (let i = 0; i < 10; i++) game.step(STEP, { ...input, spray: false });
  const near = plate(game, -3, 0, 'passive');
  game.map.tiles[cellAt(-1.5, 0.5)].solid = true;
  fire(game, 5);
  expect(near.x).toBe(-2.5);
});

test('Releasing Stitch in the paid gap cannot restart its burst', () => {
  const game = yard('M01');
  plate(game, 3);
  fire(game, 13);
  game.step(STEP, { ...input, spray: false });
  fire(game, 5);
  expect(game.player.streamLanes).toHaveLength(0);
  fire(game, 1);
  expect(game.player.streamLanes).toHaveLength(1);
});
