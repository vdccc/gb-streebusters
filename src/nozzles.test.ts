import { expect, test } from 'bun:test';
import { UNITS } from './content';
import { JET_RANGE } from './counterjet';
import { HOSE_SPEED, JET_SPEED } from './flight';
import { MOD_IDS, WATER_IDS } from './expansion/ids';
import { Game, STEP } from './game';
import { CONDUCTOR_CAPACITOR_DRAIN, CONDUCTOR_CAPACITOR_MAX } from './movement';
import type { Input } from './model';
import {
  BASE_NOZZLE_ORDER,
  BASE_NOZZLES,
  CASUAL_NOZZLE_ORDER,
  HAMMER_INTERVAL,
  HAMMER_KICK,
  HAMMER_MODS,
  NOZZLES,
  compatible,
  isCasualNozzle,
  orbitRadius,
  rotorOffset,
  rotorWidthGain,
  type NozzleId,
} from './nozzles';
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
const released = { ...spray, spray: false };
const hoseTicks = (distance: number) => Math.ceil(distance / (HOSE_SPEED * STEP));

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
    expect(rear.soak).toBeGreaterThan(0);
    expect(rear.wet).toBe(0);
    expect(rear.directHit).toBeUndefined();
    expect(rear.vx).toBe(0);
    expect(g.player.streamEnd).toEqual({ x: front.x - UNITS.clerk.radius, z: front.z });
    const sprays = g.events.filter((e) => e.kind === 'spray');
    expect(sprays.map((e) => e.at)).toContainEqual(g.player.streamEnd);
    expect(sprays.every((e) => e.at.x <= g.player.streamEnd.x)).toBe(true);
    expect(g.map.tiles[cellAt(4.5, 0.5)].wet).toBe(0);
    front.hp = 0;
    ticks(g, 1);
    expect(rear.hp).toBe(100);
    expect(g.map.tiles[cellAt(4.5, 0.5)].wet).toBe(0);
    ticks(g, hoseTicks(rear.x - g.player.x - UNITS.clerk.radius) - 1);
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

test('all overlapping jets stop at the lead hull even on the lethal tick', () => {
  for (const nozzle of BASE_NOZZLE_ORDER.filter((id) => id !== 'conductor' && id !== 'hammer')) {
    const g = yard(nozzle);
    // Let the warm-up packets pass before inserting the rear hull.
    ticks(g, 8);
    ticks(g, hoseTicks(7.6 * NOZZLES[nozzle].reach), released);
    const front = target(g, 1, 0.5);
    const rear = target(g, 2, 0.5);
    ticks(g, 1);
    const power = nozzle === 'rotary' ? 1.02 : NOZZLES[nozzle].damage;
    expect(front.hp).toBeCloseTo(100 - 33 * STEP * power, 8);
    front.hp = 0.01;
    ticks(g, 1);
    expect(front.hp).toBeLessThanOrEqual(0);
    expect(rear.hp).toBe(100);
    for (const lane of g.player.streamLanes) expect(lane.at.x).toBeLessThanOrEqual(front.x);
  }
});

test('Conductor zaps the lead hull and jumps to the hull behind it', () => {
  const g = yard('conductor');
  const front = target(g, 1, 0.5);
  const rear = target(g, 2, 0.5);
  ticks(g, 1);
  expect(front.hp).toBeCloseTo(99.68, 8);
  expect(rear.hp).toBeCloseTo(99.76, 8);
  const arcs = g.events.filter((event) => event.kind === 'arc');
  expect(arcs).toHaveLength(2);
  expect(arcs[1].from).toMatchObject({ x: 1, z: 0.5 });
  expect(arcs[1].at).toMatchObject({ x: 2, z: 0.5 });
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

test('innate nozzle pressure ranks direct knockback at the muzzle', () => {
  const shove = (id: NozzleId) => {
    const game = yard(id);
    const unit = target(game, 1, 0.5);
    ticks(game, 2);
    return unit.vx;
  };
  const ranked = (['hammer', 'rotary', 'narrow', 'triple', 'wide'] as const).map(shove);
  for (let i = 1; i < ranked.length; i++) expect(ranked[i]).toBeLessThan(ranked[i - 1]);
  expect(shove('conductor')).toBe(0);
});

test('Twin Rotor reaches both flanks, but neither strand washes through a wall', () => {
  const game = yard('rotary');
  const left = target(game, 6.5, 2.4);
  const right = target(game, 6.5, -1.4);
  const outside = target(game, 2.5, 2.4);
  ticks(game, 66);
  expect(left.hp).toBeLessThan(100);
  expect(right.hp).toBeLessThan(100);
  expect(outside.hp).toBe(100);

  const blocked = yard('rotary');
  for (const tile of blocked.map.tiles) if (tile.x === 3.5) tile.solid = true;
  const rear = target(blocked, 6.5, 2.4);
  ticks(blocked, 66);
  expect(rear.hp).toBe(100);
  expect(blocked.map.tiles[cellAt(5, 0)].wet).toBe(0);
  for (const lane of blocked.player.streamLanes) expect(lane.at.x).toBeCloseTo(3);
});

test('Twin Rotor retains pressure as the orbit widens but still rewards close aim', () => {
  function contact(distance: number) {
    const game = yard('rotary');
    const unit = target(game, 0.5 + distance, 0.5);
    for (let i = 0; i < 60 && unit.hp === 100; i++) ticks(game, 1);
    expect(unit.hp).toBeLessThan(100);
    return { damage: 100 - unit.hp, push: unit.vx };
  }
  const near = contact(0.5);
  // Solve 0.18x + 0.04x² = 0.32, measured from the end of the throat.
  const double = contact(0.5 + (Math.sqrt(0.18 ** 2 + 4 * 0.04 * 0.32) - 0.18) / 0.08);
  expect(double.damage).toBeCloseTo(near.damage * 0.9, 8);
  expect(double.push).toBeCloseTo(near.push * 0.9, 8);
  const far = contact(6);
  expect(far.damage).toBeLessThan(double.damage);
  expect(far.push).toBeLessThan(double.push);
});

test('coincident hulls share one deterministic blocker, not one victim per strand', () => {
  for (const reverse of [false, true]) {
    const g = yard('rotary');
    g.survivors.rank.rust = 1;
    const first = target(g, 0.75 + UNITS.clerk.radius, 0.5);
    const tied = target(g, first.x, first.z);
    const rear = target(g, 2.5, 0.5);
    if (reverse) g.enemies.reverse();
    ticks(g, 1);
    expect(first.hp).toBeLessThan(100);
    expect(tied.hp).toBe(100);
    expect(first.corrosion).toBeCloseTo(STEP, 8);
    expect(tied.corrosion ?? 0).toBe(0);
    expect(rear.hp).toBe(100);
    for (const lane of g.player.streamLanes) expect(lane.spiral?.length).toBeCloseTo(0.25, 8);
    first.hp = 0;
    ticks(g, 10);
    expect(tied.hp).toBeLessThan(100);
    expect(rear.hp).toBe(100);
  }
});

test.each(['standard', 'quad', 'octo'] as const)('Rotor resolves converging %s strands once', (mod) => {
  const count = mod === 'quad' ? 4 : mod === 'octo' ? 8 : 2;
  for (const force of [0, 2]) {
    const g = yard('rotary');
    g.player.mutator = mod;
    g.levels.force = force;
    g.survivors.rank.rust = 1;
    ticks(g, 8);
    ticks(g, hoseTicks(7.6 * NOZZLES.rotary.reach), released);
    const unit = target(g, 2, 0.5);
    ticks(g, 60);
    expect(g.player.streamLanes).toHaveLength(count);
    ticks(g, hoseTicks(1.5) - 1, released);
    expect(unit.corrosion).toBeCloseTo(1, 8);
    const dps = (100 - unit.hp) / (1 + force * 0.19);
    if (count === 2) {
      expect(dps).toBeGreaterThan(29);
      expect(dps).toBeLessThan(36.3);
    } else expect(dps).toBeCloseTo(36.3, 8);
  }
});

test('all four strands lose no pressure at range when they meet on a broad hull', () => {
  const game = yard('rotary');
  game.player.mutator = 'quad';
  game.levels.width = 3;
  ticks(game, 12);
  ticks(game, hoseTicks(7.6 * NOZZLES.rotary.reach), released);
  const unit = target(game, 3, 0.5);
  ticks(game, hoseTicks(2.5 - UNITS.clerk.radius) - 1);
  expect(unit.hp).toBe(100);
  ticks(game, 1);
  expect(100 - unit.hp).toBeCloseTo(36.3 * STEP, 8);
});

test.each(['quad', 'octo'] as const)('%s strands clip independently on either flank', (mod) => {
  const g = yard('rotary');
  g.player.mutator = mod;
  for (const tile of g.map.tiles) if (tile.x === 4.5 && tile.z > 0) tile.solid = true;
  const behind = target(g, 5.5, 2);
  const clear = target(g, 4.5, -0.5);
  ticks(g, 50);
  expect(behind.hp).toBe(100);
  expect(clear.hp).toBeLessThan(100);
});

test('both rotor strands stop at a breaking prop and wash the shared throat only once', () => {
  const game = new Game();
  const prop = game.scenery.props.find((p) => p.kind === 'sawhorse')!;
  Object.assign(game.player, { x: prop.x - 1, z: prop.z, nozzle: 'rotary' });
  const road = game.map.tiles[cellAt(game.player.x, game.player.z)];
  road.dirt = 1;
  const input = { ...spray, aim: prop };
  ticks(game, 1, input);
  expect(prop.capacity - prop.hp).toBeCloseTo(33 * STEP * NOZZLES.rotary.damage, 8);
  expect(road.dirt).toBeCloseTo(1 - 1.45 * STEP, 8);
  prop.hp = 0.01;
  ticks(game, 1, input);
  expect(prop.hp).toBe(0);
  for (const lane of game.player.streamLanes) expect(lane.spiral?.length).toBeCloseTo(0.5);
  ticks(game, 1, input);
  for (const lane of game.player.streamLanes) expect(lane.spiral!.length).toBeGreaterThan(0.5);
});

test('rotor practice crosses all three plates and restarts from the same phase without abilities', () => {
  const g = new Game();
  const input = { ...spray, pulse: true, burst: true, aim: { x: 0.5, z: 18.5 } };
  Object.assign(g.player, { x: 0.5, z: 8.5, nozzle: 'rotary' });
  for (let shot = 0; shot < 2; shot++) {
    const misses = new Set([-1.28, 0, 1.28]);
    const before = g.liters;
    for (let tick = 0; tick * STEP < 1.44; tick++) {
      g.stepPractice(Math.min(STEP, 1.44 - tick * STEP), input);
      if (!tick) {
        const fresh = g.flights.find((f) => f.lane === 0 && f.travel <= HOSE_SPEED * STEP);
        expect(fresh?.phase).toBeCloseTo(7.5 * STEP);
      }
      for (const { spiral, width } of g.player.streamLanes) {
        if (!spiral || spiral.length < 4) continue;
        const x = -rotorOffset(4, spiral.phase) * spiral.scale;
        for (const plate of misses) if (Math.abs(plate - x) <= width) misses.delete(plate);
      }
    }
    expect(misses.size).toBe(0);
    expect(g.liters - before).toBeCloseTo(9 * 1.44 * NOZZLES.rotary.consumption, 8);
    g.stepPractice(0, { ...spray, spray: false });
    expect(g.player.streamLanes).toHaveLength(0);
  }
});

test('a swap drops old spiral geometry and Hammer fires steady slugs without a valve beat', () => {
  const g = yard('rotary');
  ticks(g, 4);
  g.player.nozzle = 'narrow';
  ticks(g, 1);
  expect(g.player.streamLanes[0].spiral).toBeUndefined();

  g.player.nozzle = 'hammer';
  g.player.mutator = 'standard';
  ticks(g, 1);
  expect(g.player.spraying).toBe(true);
  expect(g.player.streamLanes).toHaveLength(0);
  expect(g.player.rounds).toHaveLength(1);
  ticks(g, Math.round(HAMMER_INTERVAL / STEP));
  expect(g.player.rounds!.length).toBeGreaterThan(1);
  ticks(g, 1, { ...spray, spray: false });
  expect(g.player.spraying).toBe(false);
  expect(g.player.rounds!.length).toBeGreaterThan(0);
});

test.each(['standard', 'saver'] as const)(
  'Hammer kicks once per slug through a release and swap (%s)',
  (modifier) => {
    const game = yard('hammer');
    game.skip();
    const p = game.player;
    p.gliding = true;
    p.glideVelocity.x = 13;
    p.mutator = modifier;
    const period = Math.round(HAMMER_INTERVAL / STEP);
    for (let tick = 0; tick < 35; tick++) {
      if (tick === 2) game.stopHose();
      p.nozzle = tick === 4 ? 'narrow' : 'hammer';
      const coast = p.glideVelocity.x - 12 * STEP;
      game.step(STEP, tick === 2 ? { ...spray, spray: false } : spray);
      const kick = tick % period === 0 && tick !== 4 ? HAMMER_KICK : 0;
      expect(p.glideVelocity.x).toBeCloseTo(coast - kick, 8);
      if (tick === 0) expect(p.x).toBeCloseTo(0.5 + (STEP * (13 + coast)) / 2, 8);
    }
  },
);

test('a dry Hammer cannot kick, and starting at rest never stores recoil for a glide', () => {
  const game = yard('hammer');
  game.skip();
  const p = game.player;
  game.step(STEP, spray);
  expect(p.glideVelocity.x).toBe(0);
  p.gliding = true;
  p.glideVelocity.x = 13;
  game.step(STEP, spray);
  expect(p.glideVelocity.x).toBeCloseTo(13 - 12 * STEP);
  p.water = 0;
  for (let i = 2; i < 35; i++) game.step(STEP, spray);
  expect(p.glideVelocity.x).toBeCloseTo(13 - 34 * 12 * STEP);
});

test('a funded Hammer beat ends Dash after movement and caps the resulting glide', () => {
  const game = yard('hammer');
  game.skip();
  const p = game.player;
  p.gliding = true;
  p.glideVelocity.x = 10;
  game.step(STEP, { ...spray, dash: true, aim: { x: -8, z: 0.5 } });
  expect(p.x).toBeCloseTo(0.5 + 24 * STEP);
  expect(p.dashTime).toBe(0);
  expect(p.glideVelocity.x).toBeCloseTo(17);
  expect(p.gliding).toBe(true);
});

test('leaving combat clears a live spiral even on an immediate defeat', () => {
  for (const lose of [false, true]) {
    const game = yard('rotary');
    game.skip();
    game.step(STEP, spray);
    expect(game.player.streamLanes[0].spiral).toBeDefined();
    if (lose) game.player.hp = 0;
    else game.timer = STEP;
    game.step(STEP, spray);
    expect(game.phase).toBe(lose ? 'defeat' : 'upgrade');
    expect(game.player.spraying).toBe(false);
    expect(game.player.streamLanes).toHaveLength(0);
  }
});

test('the hammer fires steady slugs; water is metered per slug, not lane', () => {
  for (const nozzle of BASE_NOZZLE_ORDER.filter((id) => id !== 'conductor')) {
    const g = yard(nozzle);
    const center = target(g, 2, nozzle === 'rotary' ? -2 : 0.5);
    ticks(g, 8);
    const end = g.player.streamLanes[0]?.at.z;
    const kick = center.vx;
    ticks(g, 8);
    if (nozzle === 'hammer') {
      expect(kick).toBeGreaterThan(6);
      expect(g.player.streamLanes).toHaveLength(0);
      expect(g.player.rounds?.length).toBeGreaterThan(0);
      const water = g.player.water;
      ticks(g, 1);
      expect(g.player.water).toBeCloseTo(water, 8);
    }
    if (nozzle === 'rotary') {
      const [a, b] = g.player.streamLanes;
      expect(Math.abs(a.at.z - end!)).toBeGreaterThan(0.3);
      expect(a.at.z + b.at.z).toBeCloseTo(2 * g.player.z, 8);
      expect(a.at.x).toBeCloseTo(b.at.x, 8);
    }
    ticks(g, nozzle === 'hammer' ? 99 : 104);
    expect(g.liters).toBeGreaterThan(14);
    expect(g.liters).toBeLessThan(21);
    expect(g.liters + g.player.water).toBeCloseTo(g.player.tank, 8);
    g.player.water = 0.01;
    ticks(g, 60);
    expect(g.player.water).toBe(0);
    expect(g.liters).toBeLessThan(21.01);
  }
});

test('one hammer slug pierces a line of three bots and stops before the fourth', () => {
  const g = yard('hammer');
  g.survivors.rank.rust = 1;
  const [first, second, third, fourth] = [2, 3, 4, 5].map((x) => target(g, x, 0.5));
  ticks(g, 1);
  expect(first.hp).toBe(100);
  expect(g.player.rounds![0].speed).toBeGreaterThan(0);
  expect(g.player.rounds![0].mass).toBeGreaterThan(0);
  ticks(g, 40, released);
  expect(first.soak ?? 0).toBeGreaterThan(0);
  expect(first.corrosion ?? 0).toBeGreaterThan(0);
  const damage = [first, second, third].map((unit) => 100 - unit.hp);
  expect(damage.every((value) => value > 0)).toBe(true);
  expect(damage[0]).toBeGreaterThan(damage[1]);
  expect(damage[1]).toBeGreaterThan(damage[2]);
  expect(fourth.hp).toBe(100);
});

test('one hammer slug kills a short line of weakened bots and stops at walls', () => {
  const g = yard('hammer');
  const bots = [1.5, 2.5, 3.5].map((x) => target(g, x, 0.5));
  for (const bot of bots) bot.hp = 1;
  ticks(g, 1);
  ticks(g, 40, released);
  expect(bots.every((bot) => bot.hp <= 0)).toBe(true);

  const walled = yard('hammer');
  const front = target(walled, 1.5, 0.5);
  const behind = target(walled, 3.5, 0.5);
  walled.map.tiles[cellAt(2.5, 0.5)].solid = true;
  ticks(walled, 1);
  ticks(walled, 40, released);
  expect(front.hp).toBeLessThan(100);
  expect(behind.hp).toBe(100);
});

test('hammer slug shove decays through hulls and heavier hulls absorb more momentum', () => {
  const light = yard('hammer');
  const lightLine = [1.5, 2.5, 3.5].map((x) => target(light, x, 0.5));
  ticks(light, 1);
  ticks(light, 40, released);
  expect(lightLine[0].vx).toBeGreaterThan(lightLine[1].vx);
  expect(lightLine[1].vx).toBeGreaterThan(lightLine[2].vx);
  expect(lightLine[2].vx).toBeGreaterThan(0);

  const heavy = yard('hammer');
  const heavyFront = target(heavy, 1.5, 0.5);
  heavyFront.kind = 'dozer';
  const heavyRear = target(heavy, 2.5, 0.5);
  ticks(heavy, 1);
  ticks(heavy, 40, released);
  const lightRearDamage = 100 - lightLine[1].hp;
  const heavyRearDamage = 100 - heavyRear.hp;
  expect(heavyRearDamage).toBeGreaterThan(0);
  expect(heavyRearDamage).toBeLessThan(lightRearDamage);
  expect(heavyRear.vx).toBeLessThan(lightLine[1].vx);
});

test('sustained per-target pressure trades damage for coverage and keeps hammer cadence balanced', () => {
  // At close range the converged rotor leads, the hammer's continuous slugs
  // sit just above the three ~27 DPS primary jets.
  const sustained = (id: NozzleId) => {
    const g = yard(id);
    const unit = target(g, 1, 0.5);
    unit.hp = unit.capacity = 1000;
    ticks(g, 144);
    return (unit.capacity - unit.hp) / (144 * STEP);
  };
  const damage = (['narrow', 'rotary', 'triple', 'hammer', 'wide'] as const).map(sustained);
  expect(damage[0]).toBeCloseTo(27.06);
  expect(damage[1]).toBeCloseTo(33.66);
  expect(damage[2]).toBeCloseTo(27.06);
  expect(damage[3]).toBeCloseTo(28.09125);
  expect(damage[4]).toBeCloseTo(27.06);
});

test('Conductor streams continuous arcs, fires pulses and meters water', () => {
  const game = yard('conductor');
  const left = target(game, 4.5, -0.78);
  const right = target(game, 4.5, 1.78);
  const center = target(game, 4.5, 0.5);
  for (const unit of [left, center, right]) {
    unit.wet = 1;
    unit.hp = unit.capacity = 400;
  }
  const held = 90;
  const water = game.player.water;
  expect(water).toBe(300);
  ticks(game, held);
  expect(game.player.streamLanes).toHaveLength(0);
  expect(game.player.spraying).toBe(true);
  expect(game.events.filter((e) => e.kind === 'arc')).toHaveLength(3 * held);
  expect(game.events.filter((e) => e.kind === 'crackle')).toHaveLength(12);
  expect(game.player.water).toBe(water);
  expect(game.liters).toBe(0);
  const flow = game.rules.nozzle.conductor.consumption;
  expect(game.player.capacitor).toBeCloseTo(
    CONDUCTOR_CAPACITOR_MAX - CONDUCTOR_CAPACITOR_DRAIN * flow * (held / 60),
    8,
  );
  expect(center.hp).toBeCloseTo(400 - 12 * 8, 8);
  expect([left.hp, right.hp]).toEqual([400 - 12 * 6, 400 - 12 * 6]);
  expect(center.corrosion).toBeUndefined();
  const charge = game.player.capacitor;
  ticks(game, 15, released);
  expect(game.player.capacitor).toBe(charge);
  expect(game.events.filter((e) => e.kind === 'arc')).toHaveLength(3 * held);
  expect(game.player.spraying).toBe(false);
});

test('a stale Flow Saver on Conductor neither fits nor discounts capacitor drain', () => {
  const game = yard('conductor');
  game.player.mutator = 'saver';
  const held = 60;
  ticks(game, held);
  expect(game.player.spraying).toBe(true);
  expect(game.player.capacitor).toBeCloseTo(
    CONDUCTOR_CAPACITOR_MAX -
      CONDUCTOR_CAPACITOR_DRAIN * game.rules.nozzle.conductor.consumption * (held / 60),
    8,
  );
  expect(game.player.water).toBe(300);
});

test.each([false, true])('Street Fan primes a wet starter and three jumps (charged=%s)', (charged) => {
  const game = yard('wide');
  game.skip();
  const kit = game.survivors;
  if (charged) {
    kit.capacitor = true;
    for (const x of [1.5, 2.5, 3.5]) {
      game.threats.push({
        x,
        z: 0.5,
        dx: -1,
        dz: 0,
        speed: 9,
        mass: 0.1,
        damage: 10,
        remaining: 8,
        pass: 'new',
      });
    }
    game.step(STEP, { ...spray, burst: true });
    expect(game.threats).toHaveLength(3);
    for (let caught = 1; caught <= 3; caught++) {
      game.step(STEP, released);
      expect(kit.capacitorCharge).toBe(caught);
    }
    expect(game.threats).toHaveLength(0);
    expect(game.liters).toBe(19);
    const travel = Math.ceil(JET_RANGE / (JET_SPEED * STEP));
    for (let tick = 4; tick < travel; tick++) game.step(STEP, released);
    expect(kit.capacitorCharge).toBe(3);
  }
  const pack = [0.5, 1.4, 2.3, -0.5].map((z) => {
    const unit = target(game, 4.5, z);
    unit.stun = 2;
    return unit;
  });
  for (let i = 0; i < 65; i++) game.step(STEP, spray);
  for (const unit of pack) expect(unit.wet).toBeGreaterThan(0);
  const fanTravel = hoseTicks(7.6 * NOZZLES.wide.reach);
  for (let tick = 1; tick < fanTravel; tick++) game.step(STEP, released);
  const before = pack.map((unit) => unit.hp);
  game.stopHose();
  game.player.nozzle = 'conductor';
  game.events.length = 0;
  game.step(STEP, spray);
  expect(pack[0].hp).toBeLessThan(before[0]);
  const losses = pack.map((unit, i) => before[i] - unit.hp);
  const primary = charged ? 11 : 8;
  const jump = charged ? 9 : 6;
  expect(losses[0]).toBeCloseTo(primary, 8);
  expect(losses.slice(1)).toEqual([jump, jump, jump]);
  expect(kit.capacitorCharge).toBe(charged ? 2 : 0);
  expect(game.events.filter((e) => e.kind === 'crackle')).toHaveLength(1);
  const arcs = game.events.filter((e) => e.kind === 'arc');
  expect(arcs).toHaveLength(pack.length);
  for (const unit of pack) expect(arcs.filter((edge) => distance(edge.at, unit) < 0.1)).toHaveLength(1);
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
  ticks(g, hoseTicks(7.6 * NOZZLES.narrow.reach), released);
  const unit = target(g, 1.5, 1);
  unit.hp = 0.01;
  ticks(g, 1, input);
  expect(unit.hp).toBeLessThanOrEqual(0);
  expect(g.player.streamLanes).toHaveLength(1);
  expect(g.player.streamEnd.x).toBeLessThan(1.5);
  ticks(g, hoseTicks(Math.hypot(2.5, 1.25)), input);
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

test('GAU spins up and resets after release', () => {
  const g = yard('hammer');
  g.player.mutator = 'gau';
  ticks(g, 60);
  const first = g.liters;
  expect(g.player.rounds![0].range).toBeCloseTo(12.35);
  expect(g.player.rounds!.length).toBeGreaterThan(1);
  ticks(g, 60);
  expect(g.liters - first).toBeGreaterThan(first);
  ticks(g, 1, { ...spray, spray: false });
  expect(g.player.hammerCharge).toBe(0);
});
test('Railgun cancels early and pierces only aligned targets before cover', () => {
  const g = yard('hammer');
  g.player.mutator = 'railgun';
  const a = target(g, 3, 0.5),
    b = target(g, 10, 0.5),
    side = target(g, 6, 1.5),
    behind = target(g, 14, 0.5);
  a.hp = b.hp = 200;
  g.map.tiles[cellAt(12, 0.5)].solid = true;
  ticks(g, 59);
  ticks(g, 1, { ...spray, spray: false });
  ticks(g, 59);
  expect(g.liters).toBe(0);
  expect(a.hp).toBe(200);
  ticks(g, 1);
  expect(g.liters).toBe(18);
  for (const unit of [a, b]) {
    expect(unit.hp).toBe(130);
    expect(unit.vx).toBeCloseTo(16 / UNITS[unit.kind].mass);
  }
  expect(side.hp).toBe(100);
  expect(behind.hp).toBe(100);
});

test('Railgun passes through two hulls and stops at the third surface in shot order', () => {
  const g = yard('hammer');
  g.player.mutator = 'railgun';
  const fourth = target(g, 9.5, 0.5);
  const third = target(g, 7.5, 0.5);
  const first = target(g, 3.5, 0.5);
  const second = target(g, 5.5, 0.5);
  ticks(g, 60);
  for (const unit of [first, second, third]) expect(unit.hp).toBe(30);
  expect(fourth.hp).toBe(100);
  expect(g.player.railShot!.at.x).toBeCloseTo(third.x - UNITS.clerk.radius);
});

test('Railgun clips both hull edges but misses outside the beam and smaller airdrops', () => {
  const g = yard('hammer');
  g.player.mutator = 'railgun';
  const left = target(g, 3, 0.5 - UNITS.clerk.radius);
  const right = target(g, 5, 0.5 + UNITS.clerk.radius);
  const outside = target(g, 7, 0.5 + UNITS.clerk.radius + 0.06);
  const mini = target(g, 9, 0.5 + UNITS.clerk.radius);
  mini.airdropped = true;
  ticks(g, 60);
  expect([left.hp, right.hp, outside.hp, mini.hp]).toEqual([30, 30, 100, 100]);
});

test('Railgun kills spray forward once per wreck, not through walls or from fragment kills', () => {
  const g = yard('hammer');
  g.player.mutator = 'railgun';
  target(g, 3.5, 0.5).hp = 70;
  const flank = target(g, 6.5, 1.5);
  const fragmentKill = target(g, 6.5, -0.5);
  fragmentKill.hp = 10;
  const rear = target(g, 2.5, 1.5);
  const wide = target(g, 5.5, 2.5);
  const distant = target(g, 10.5, 1.5);
  const covered = target(g, 7.5, 2.5);
  g.map.tiles[cellAt(6.5, 2.5)].solid = true;
  ticks(g, 60);
  expect(flank.hp).toBe(100);
  expect(fragmentKill.hp).toBe(10);
  ticks(g, hoseTicks(HAMMER_MODS.railgun.shrapnel.range), released);
  expect(flank.hp).toBe(76);
  expect(fragmentKill.hp).toBeLessThanOrEqual(0);
  for (const unit of [rear, wide, distant, covered]) expect(unit.hp).toBe(100);
  expect(g.events.filter((e) => e.kind === 'shrapnel')).toHaveLength(1);
});

test('each pierced Railgun kill emits its own cone', () => {
  const g = yard('hammer');
  g.player.mutator = 'railgun';
  target(g, 4.5, 0.5).hp = 70;
  target(g, 3.5, 0.5).hp = 70;
  const flank = target(g, 7.5, 1.5);
  ticks(g, 60);
  expect(flank.hp).toBe(100);
  ticks(g, hoseTicks(HAMMER_MODS.railgun.shrapnel.range), released);
  expect(flank.hp).toBe(52);
});

test('GAU rounds fly independently after release and only hit on arrival', () => {
  const g = yard('hammer');
  g.player.mutator = 'gau';
  const enemy = target(g, 10, 0.5);
  ticks(g, 16);
  expect(g.player.rounds!.length).toBe(2);
  expect(enemy.hp).toBe(100);
  ticks(g, 10, { ...spray, spray: false });
  expect(enemy.hp).toBeCloseTo(97.95);
  ticks(g, 16, { ...spray, spray: false });
  expect(enemy.hp).toBeCloseTo(95.9);
});

test.each([false, true])('Railgun waits a full second before recharging, swap=%s', (swap) => {
  const g = yard('hammer');
  g.player.mutator = 'railgun';
  ticks(g, 60);
  if (swap) {
    g.player.nozzle = 'narrow';
    ticks(g, 15, { ...spray, spray: false });
    g.player.nozzle = 'hammer';
  }
  ticks(g, swap ? 45 : 60);
  expect(g.player.hammerCharge).toBe(0);
  ticks(g, 59);
  expect(g.liters).toBe(18);
  ticks(g, 1);
  expect(g.liters).toBe(36);
});

test.each([false, true])(
  'Railgun discharge moves the grounded mech backward until blocked (wall=%s)',
  (wall) => {
    const g = yard('hammer');
    const p = g.player;
    p.mutator = 'railgun';
    if (wall) g.map.tiles[cellAt(-0.5, 0.5)].solid = true;
    ticks(g, 59);
    expect(p.x).toBe(0.5);
    expect(p.glideVelocity.x).toBe(0);
    ticks(g, 1);
    expect(g.events.filter((e) => e.kind === 'railshot')).toHaveLength(1);
    ticks(g, 12, { ...spray, spray: false });
    if (wall) expect(p.x).toBeGreaterThan(0);
    else expect(p.x).toBeLessThan(-0.5);
    expect(p.z).toBeCloseTo(0.5);
    expect(p.gliding).toBe(false);
    expect(g.liters).toBe(18);
  },
);

test('Washboard is Polygon-only and excluded from casual play', () => {
  expect(isCasualNozzle('W02')).toBe(false);
  expect(CASUAL_NOZZLE_ORDER).not.toContain('W02');
});

test('Chain Conductor drops its old mutators and matches stock Needle reach', () => {
  expect(BASE_NOZZLES.conductor.reach).toBe(BASE_NOZZLES.narrow.reach);
  expect(BASE_NOZZLES.conductor.reach).toBe(1.24);
  for (const mod of ['M16', 'M17', 'M18', 'saver', 'bank', 'quad'] as const) {
    expect(compatible('conductor', mod)).toBe('standard');
  }
});

test('reworked water weapons accept only their own mutators and keep Standard', () => {
  const water: Partial<Record<(typeof WATER_IDS)[number], string[]>> = {
    W01: ['M22', 'M23', 'M24', 'M25'],
    W04: ['M26', 'M27'],
    W05: ['M28'],
    W06: ['M29'],
    W08: ['M30'],
  };
  for (const id of WATER_IDS) {
    const allowed = water[id] ?? [];
    for (const mod of MOD_IDS)
      expect(compatible(id, mod)).toBe(allowed.includes(mod) ? mod : 'standard');
    expect(compatible(id, 'standard')).toBe('standard');
    expect(compatible(id, 'saver')).toBe('standard');
  }
});

test('spiral expansion tapers to 75% at the stock mouth and saturates beyond it', () => {
  const oldRadius = (distance: number) => {
    const d = Math.max(0, distance - 0.5);
    return d * (0.18 + 0.04 * d);
  };
  expect(orbitRadius(4)).toBeCloseTo(oldRadius(4), 8);
  expect(orbitRadius(8) / oldRadius(8)).toBeCloseTo(0.75, 8);
  const maxReach = (7.6 + 3 * 1.5) * NOZZLES.rotary.reach;
  const capped = orbitRadius(maxReach);
  expect(capped).toBeGreaterThan(orbitRadius(8));
  expect(capped / orbitRadius(8)).toBeLessThan(1.25);
  expect(capped / oldRadius(maxReach)).toBeLessThan(0.6);
});

test('Twin Rotor width growth saturates; reach upgrades do not widen it without limit', () => {
  const g = yard('rotary');
  g.levels.reach = 3;
  g.levels.width = 3;
  ticks(g, 1);
  expect(g.player.streamLanes[0].spiral?.scale).toBeCloseTo(rotorWidthGain(3), 8);
  expect(rotorWidthGain(3)).toBeLessThan(1.6);
  const flight = g.flights.find((p) => p.source === 'rotary')!;
  expect(flight.range).toBeCloseTo((7.6 + 3 * 1.5) * NOZZLES.rotary.reach, 8);
  const baseRange = 7.6 * NOZZLES.rotary.reach;
  expect(orbitRadius(flight.range) / orbitRadius(baseRange)).toBeLessThan(1.25);
  expect((orbitRadius(flight.range) * rotorWidthGain(3)) / orbitRadius(baseRange)).toBeLessThan(1.6);
  const far = target(g, 10, 0.5);
  ticks(g, 80);
  expect(far.hp).toBeLessThan(100);
});

test('other nozzles keep their own width and reach upgrade scaling', () => {
  const g = yard('narrow');
  g.levels.reach = 3;
  g.levels.width = 3;
  ticks(g, 1);
  const flight = g.flights[0];
  expect(flight.range).toBeCloseTo((7.6 + 3 * 1.5) * NOZZLES.narrow.reach, 8);
  const expectedWidth =
    NOZZLES.narrow.width * (1 + 0.2 * 3) + flight.travel * NOZZLES.narrow.flare * (1 + 0.25 * 3);
  expect(flight.width).toBeCloseTo(expectedWidth, 8);
});
