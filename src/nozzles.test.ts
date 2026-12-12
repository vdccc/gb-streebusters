import { expect, test } from 'bun:test';
import { UNITS } from './content';
import { Game, STEP } from './game';
import type { Input } from './model';
import { NOZZLES, NOZZLE_ORDER, type NozzleId } from './nozzles';
import { cellAt, distance } from './world';

const spray: Input = {
  x: 0,
  z: 0,
  aim: { x: 11.5, z: 0.5 },
  spray: true,
  pulse: false,
  burst: false,
  refill: false,
};
function yard(nozzle: NozzleId) {
  const g = new Game();
  for (const tile of g.map.tiles) tile.solid = false;
  g.scenery.impact({ x: 0, z: 0 }, 64, 250);
  Object.assign(g.player, { x: 0.5, z: 0.5, nozzle });
  return g;
}
function ticks(g: Game, n: number, input: Input = spray) {
  for (let i = 0; i < n; i++) g.stepPractice(STEP, input);
}
function target(g: Game, x: number, z: number) {
  const unit: Game['enemies'][number] = {
    x,
    z,
    kind: 'clerk',
    hp: 100,
    capacity: 100,
    livery: 7,
    id: g.enemies.length + 1,
    facing: 0,
    wet: 0,
    windup: 0,
    vx: 0,
    vz: 0,
    cooldown: 0,
    waypoint: -1,
    windupDamage: 0,
    spawnClock: 1,
    offspring: 0,
    replica: false,
    escort: false,
    pursuingPlayer: false,
    target: null,
  };
  g.enemies.push(unit);
  return unit;
}

test('needle, trident and fan hit different actual formations', () => {
  for (const nozzle of ['narrow', 'triple', 'wide'] as const) {
    const g = yard(nozzle);
    const center = target(g, 4.5, 0.5);
    const fork = target(g, 4.5, 0.5 + 4 * Math.tan(0.31));
    const flank = target(g, 4.5, 0.5 - 4 * Math.tan(0.54));
    ticks(g, 26);
    expect(center.hp < 100).toBe(true);
    expect(fork.hp < 100).toBe(nozzle !== 'narrow');
    expect(flank.hp < 100).toBe(nozzle === 'wide');
    const count = nozzle === 'narrow' ? 1 : nozzle === 'triple' ? 3 : 5;
    expect(g.player.streamLanes).toHaveLength(count);
    expect(
      g.events
        .filter((e) => e.kind === 'spray')
        .slice(-count)
        .map((e) => e.lane),
    ).toEqual(Array.from({ length: count }, (_, i) => i));
  }
});

test('the first living bot shields the line regardless of spawn order; water resumes after death', () => {
  for (const rearFirst of [true, false]) {
    const g = yard('narrow');
    const front = target(g, 2.5, 0.5);
    const rear = target(g, 5.5, 0.5);
    if (rearFirst) g.enemies.reverse();
    ticks(g, 21);
    expect(front.hp).toBeLessThan(100);
    expect(rear.hp).toBe(100);
    expect(rear.wet).toBe(0);
    expect(rear.vx).toBe(0);
    expect(g.player.streamEnd).toEqual({ x: front.x - UNITS.clerk.radius, z: front.z });
    expect(g.events.filter((e) => e.kind === 'spray').at(-1)?.at).toEqual(g.player.streamEnd);
    expect(g.map.tiles[cellAt(4.5, 0.5)].wet).toBe(0);
    front.hp = 0;
    ticks(g, 1);
    expect(rear.hp).toBeLessThan(100);
    expect(g.player.streamEnd.x).toBeCloseTo(rear.x - UNITS.clerk.radius);
    expect(g.map.tiles[cellAt(4.5, 0.5)].wet).toBeGreaterThan(0);
  }
});

test('a larger hull with a farther center can be the first contact on the edge of a jet', () => {
  const g = yard('narrow');
  const small = target(g, 3.5, 0.5);
  const large = target(g, 3.6, 0.9);
  large.kind = 'dozer';
  ticks(g, 12);
  const outside = 0.4 - (NOZZLES.narrow.width + 3.1 * NOZZLES.narrow.flare);
  const chord = Math.sqrt(UNITS.dozer.radius ** 2 - outside ** 2);
  expect(g.player.streamEnd.x).toBeCloseTo(large.x - chord, 8);
  expect(large.hp).toBeLessThan(100);
  expect(small.hp).toBe(100);
});

test('overlapping jets stop on the same body without stacking damage or punching through a kill', () => {
  for (const nozzle of NOZZLE_ORDER) {
    const g = yard(nozzle);
    ticks(g, 8);
    const front = target(g, 1, 0.5);
    const rear = target(g, 2, 0.5);
    ticks(g, 1);
    expect(front.hp).toBeCloseTo(100 - 33 * STEP * NOZZLES[nozzle].damage, 8);
    front.hp = 0.01;
    ticks(g, 1);
    expect(front.hp).toBeLessThanOrEqual(0);
    expect(rear.hp).toBe(100);
    for (const lane of g.player.streamLanes) expect(lane.at.x).toBeLessThanOrEqual(front.x);
  }
});

test('a blocked trident lane leaves both flanks independent', () => {
  const g = yard('triple');
  const rear = target(g, 5.5, 0.5);
  const front = target(g, 3.5, 0.5);
  const right = target(g, 5.5, 0.5 + 5 * Math.tan(0.31));
  ticks(g, 25);
  const [center, free, fork] = g.player.streamLanes;
  expect(front.hp).toBeLessThan(100);
  expect(right.hp).toBeLessThan(100);
  expect(rear.hp).toBe(100);
  expect(center.at.x).toBeCloseTo(front.x - UNITS.clerk.radius);
  expect(free.at.x).toBeGreaterThan(7);
  expect(fork.at.x).toBeCloseTo(right.x - UNITS.clerk.radius * Math.cos(0.31));
});

test('a clanker shields a breakable fixture until the jet has a clear path', () => {
  const g = new Game();
  const prop = g.scenery.props.find((p) => p.kind === 'sawhorse')!;
  Object.assign(g.player, { x: prop.x - 1, z: prop.z, nozzle: 'narrow' });
  const blocker = target(g, prop.x - 0.6, prop.z);
  const input = { ...spray, aim: prop };
  ticks(g, 4, input);
  expect(blocker.hp).toBeLessThan(100);
  expect(prop.hp).toBe(prop.capacity);
  blocker.hp = 0;
  ticks(g, 1, input);
  expect(prop.hp).toBeLessThan(prop.capacity);
});

test('each trident fork is clipped separately; wall stops hits and washing but the clear lane continues', () => {
  const g = yard('triple');
  g.map.tiles[cellAt(3.5, 0.5)].solid = true;
  const behind = target(g, 5.5, 0.5);
  const exposed = target(g, 5.5, 2.1);
  ticks(g, 30);
  const [middle, left, right] = g.player.streamLanes;
  expect(middle.at.x).toBeCloseTo(3);
  expect(left.at.x).toBeGreaterThan(7);
  expect(right.at.x).toBeCloseTo(exposed.x - UNITS.clerk.radius * Math.cos(0.31));
  expect(behind.hp).toBe(100);
  expect(exposed.hp).toBeLessThan(100);
  expect(g.map.tiles[cellAt(5.5, 0.5)].wet).toBe(0);
  expect(g.map.tiles[cellAt(right.at.x, right.at.z)].wet).toBeGreaterThan(0);
  expect(g.map.tiles[cellAt(exposed.x, exposed.z)].wet).toBe(0);
});

test('inertia affects range, aiming and hits, not just stream art', () => {
  const g = yard('narrow');
  const east = target(g, 4.5, 0.5),
    north = target(g, 0.5, 4.5);
  ticks(g, 1);
  expect(distance(g.player, g.player.streamEnd)).toBeLessThan(1);
  expect(east.hp).toBe(100);
  ticks(g, 22);
  expect(east.hp).toBeLessThan(100);
  const before = east.hp;
  const turn = { ...spray, aim: { x: 0.5, z: 11.5 } };
  ticks(g, 1, turn);
  expect(east.hp).toBeLessThan(before);
  expect(north.hp).toBe(100);
  ticks(g, 32, turn);
  expect(north.hp).toBeLessThan(100);
  expect(g.player.streamEnd.x).toBeCloseTo(0.5, 1);
  ticks(g, 1, { ...turn, spray: false });
  expect(g.player.streamLanes).toHaveLength(0);
});

test('rotor sweeps without input; hammer alternates recoil and rest; water is metered per valve, not lane', () => {
  for (const nozzle of NOZZLE_ORDER) {
    const g = yard(nozzle);
    const center = target(g, 2, nozzle === 'rotary' ? -2 : 0.5);
    ticks(g, 8);
    const end = g.player.streamLanes[0].at.z;
    const kick = center.vx;
    ticks(g, 8);
    if (nozzle === 'hammer') {
      expect(kick).toBeGreaterThan(6);
      expect(g.player.streamLanes).toHaveLength(0);
      const rest = g.player.water;
      ticks(g, 4);
      expect(rest).toBe(g.player.water);
    }
    if (nozzle === 'rotary') {
      expect(Math.abs(g.player.streamLanes[0].at.z - end)).toBeGreaterThan(0.3);
      expect(g.player.streamLanes).toHaveLength(2);
    }
    ticks(g, nozzle === 'hammer' ? 100 : 104);
    expect(g.liters).toBeGreaterThan(14);
    expect(g.liters).toBeLessThan(21);
    expect(g.liters + g.player.water).toBeCloseTo(g.player.tank, 8);
    g.player.water = 0.01;
    ticks(g, 60);
    expect(g.player.water).toBe(0);
    expect(g.liters).toBeLessThan(21.01);
  }
});

test('sustained per-target pressure trades damage for coverage and accounts for hammer downtime', () => {
  // At close range even the moving rotor touches this target. Over five complete
  // hammer cycles the fan should spread the least damage into the same hull.
  const sustained = (id: NozzleId) => {
    const g = yard(id);
    const unit = target(g, 1, 0.5);
    unit.hp = unit.capacity = 1000;
    ticks(g, 144);
    return (unit.capacity - unit.hp) / (144 * STEP);
  };
  const damage = (['narrow', 'triple', 'rotary', 'hammer', 'wide'] as const).map(sustained);
  expect(damage[0]).toBeCloseTo(36.3);
  for (let i = 1; i < damage.length; i++) expect(damage[i]).toBeLessThan(damage[i - 1]);
  expect(damage.at(-1)).toBeCloseTo(21.12);
});

test('Bank Shot reflects off either wall face, clips the second leg to one hull and pushes away from the wall', () => {
  for (const swap of [false, true]) {
    const g = yard('narrow');
    g.player.mutator = 'bank';
    const point = (a: number, b: number) => (swap ? { x: b, z: a } : { x: a, z: b });
    const wall = point(3.5, 1.5);
    g.map.tiles[cellAt(wall.x, wall.z)].solid = true;
    const front = point(1.5, 2.5);
    const rear = point(0.5, 3);
    const shield = target(g, front.x, front.z);
    const behind = target(g, rear.x, rear.z);
    ticks(g, 24, { ...spray, aim: point(10.5, 5.5) });
    const [jet, bounce] = g.player.streamLanes;
    expect(distance(jet.at, point(3, 1.75))).toBeLessThan(0.001);
    expect(distance(jet.at, bounce.from)).toBeLessThan(0.001);
    expect(g.player.streamEnd).toEqual(bounce.at);
    expect(shield.hp).toBeLessThan(100);
    expect(swap ? shield.vz : shield.vx).toBeLessThan(0);
    expect(behind.hp).toBe(100);
    expect(g.map.tiles[cellAt(2.5, 2.1)].wet).toBeGreaterThan(0);
  }
});

test('Bank Shot cannot bounce off a bot, pierce a lethal hit or take a second bounce', () => {
  const g = yard('narrow');
  g.player.mutator = 'bank';
  g.map.tiles[cellAt(3.5, 1.5)].solid = true;
  g.map.tiles[cellAt(1.5, 2.5)].solid = true;
  const input = { ...spray, aim: { x: 10.5, z: 5.5 } };
  ticks(g, 24, input);
  expect(g.player.streamLanes).toHaveLength(2);
  expect(g.player.streamEnd.x).toBeCloseTo(2);
  const unit = target(g, 1.5, 1);
  unit.hp = 0.01;
  ticks(g, 1, input);
  expect(unit.hp).toBeLessThanOrEqual(0);
  expect(g.player.streamLanes).toHaveLength(1);
  expect(g.player.streamEnd.x).toBeLessThan(1.5);
  ticks(g, 1, input);
  expect(g.player.streamLanes).toHaveLength(2);
  g.player.mutator = 'standard';
  ticks(g, 1, input);
  expect(g.player.streamLanes).toHaveLength(1);
});

test('Bank Shot trades reach and water for a turn; Flow Saver trades shove for water but not damage', () => {
  function run(mod: Game['player']['mutator']) {
    const g = yard('narrow');
    g.player.mutator = mod;
    ticks(g, 25);
    const range = distance(g.player, g.player.streamEnd);
    const unit = target(g, 3.5, 0.5);
    ticks(g, 1);
    return { range, water: g.liters, vx: unit.vx!, hp: unit.hp };
  }
  const base = run('standard'),
    saver = run('saver'),
    bank = run('bank');
  expect(bank.range / base.range).toBeCloseTo(0.85);
  expect(bank.water / base.water).toBeCloseTo(1.15);
  expect(saver.water / base.water).toBeCloseTo(0.8);
  expect(saver.vx / base.vx).toBeCloseTo(0.7);
  expect(saver.hp).toBe(base.hp);
});
