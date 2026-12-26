import { expect, test } from 'bun:test';
import { BUILD, UPGRADES } from './content';
import { Game, STEP } from './game';
import type { Input, Point, UpgradeId } from './model';
import { cellAt, Flow } from './world';

const idle: Input = {
  x: 0,
  z: 0,
  aim: { x: 0, z: 0 },
  spray: false,
  refill: false,
  burst: false,
  pulse: false,
};

function standAt(game: Game, point: Point) {
  game.player.x = point.x;
  game.player.z = point.z;
}

function pressAt(game: Game, point: Point) {
  standAt(game, point);
  return game.interact();
}

function nextShift(game: Game, choice?: UpgradeId) {
  game.skip();
  game.timer = STEP;

  const random = game.random;
  if (choice) {
    const pool = (Object.keys(UPGRADES) as UpgradeId[]).filter((id) => game.levels[id] < 3);
    const roll = (pool.indexOf(choice) + 0.5) / pool.length;
    game.random = () => roll;
  }
  game.step(STEP, idle);
  game.random = random;

  expect(game.buyUpgrade(choice ?? game.choices[0])).toBe(true);
  expect(game.phase).toBe('prep');
}

function checkReachable(game: Game, ...sites: Point[]) {
  const flow = new Flow();
  flow.clear();
  flow.seed(cellAt(game.map.start.x, game.map.start.z));
  flow.fill(game.blocked);
  for (const site of sites) {
    const cell = cellAt(site.x, site.z);
    expect(game.blocked(cell)).toBe(false);
    expect(flow.distance[cell]).toBeGreaterThanOrEqual(0);
  }
}

test('terminal grants, street pickups and repairs remain independent', () => {
  const game = new Game(true);
  const initial = game.points;
  expect(pressAt(game, game.map.helper)).toBe(true);
  expect(game.points).toBe(initial + 5);
  nextShift(game, 'width');
  expect(game.pickup).not.toBeNull();
  const beforePickup = game.points;
  pressAt(game, game.pickup!);
  expect(game.pickup).toBeNull();
  expect(game.points).toBe(beforePickup + 9);

  const square = game.map.objectives[2];
  game.damageObjective(2, 20);
  pressAt(game, square);
  expect(square.hp).toBe(square.capacity);
});

test('economy increases wave grants and utility sites stay reachable across districts', () => {
  const game = new Game(true);
  const baseline = new Game(true);
  nextShift(game, 'economy');
  nextShift(baseline, 'width');

  const beforeResolution = game.points;
  const baselinePoints = baseline.points;
  nextShift(game, 'reach');
  nextShift(baseline, 'reach');
  expect(game.points - beforeResolution).toBe(baseline.points - baselinePoints + 2);

  const pressure = game.pressure;
  nextShift(game, 'width');

  expect(game.map.district).toBe('europe');
  expect(game.pressure).toBeGreaterThan(pressure);
  nextShift(game, 'force');
  expect(game.map.taps[1].active).toBe(false);
  checkReachable(game, game.map.taps[0], game.map.helper, game.pickup!);
  nextShift(game, 'reach');
  nextShift(game, 'force');
  expect(game.map.district).toBe('canada');
  expect(game.map.taps[1].active).toBe(false);
  expect(game.map.tiles.some(({ ground }) => ground === 'construction')).toBe(true);
  nextShift(game, 'refill');
  checkReachable(game, game.map.taps[0], game.map.helper, game.pickup!);
});

test('keeps unused repair permits across districts, but spends one only on a successful repair', () => {
  const game = new Game(true);
  nextShift(game, 'permit');
  nextShift(game, 'width');
  nextShift(game, 'reach');

  const square = game.map.objectives[2];
  game.damageObjective(2, 90);
  const damaged = square.hp;
  game.points = 3;
  standAt(game, square);
  expect(game.interaction?.label).toContain('4 CP');
  game.interact();
  expect(square.hp).toBe(damaged);
  expect(game.points).toBe(3);

  game.points = 30;
  game.interact();
  expect(square.hp).toBeGreaterThan(damaged);
  expect(game.points).toBe(26);
  expect(game.interaction?.label).toContain('10 CP');
  game.interact();
  expect(square.hp).toBe(square.capacity);
  expect(game.points).toBe(16);

  nextShift(game, 'permit');
  game.damageObjective(2, 12);
  const beforeRepair = game.points;
  pressAt(game, square);
  expect(game.points).toBe(beforeRepair - 4);
});

test('Clanker grants a useful low-water perk after a wait without resetting on district change', () => {
  const game = new Game(true);
  const initial = game.points;
  pressAt(game, game.map.helper);
  pressAt(game, game.map.helper);
  expect(game.points).toBe(initial + 5);

  nextShift(game, 'helper');
  game.player.water = 0;
  pressAt(game, game.map.helper);
  expect(game.levels.refill).toBe(0);
  nextShift(game, 'helper');
  pressAt(game, game.map.helper);
  pressAt(game, game.map.helper);
  expect(game.levels.refill).toBe(1);
  standAt(game, game.map.taps[0]);
  game.step(STEP, { ...idle, refill: true });
  expect(game.player.water).toBeGreaterThan(STEP * 48);

  nextShift(game, 'helper');
  const enteringEurope = game.points;
  pressAt(game, game.map.helper);
  expect(game.points).toBe(enteringEurope);
  expect(game.levels.refill).toBe(2);
  nextShift(game, 'force');
  pressAt(game, game.map.helper);
  expect(game.levels.refill).toBe(3);
  nextShift(game, 'width');
  pressAt(game, game.map.helper);
  expect(game.levels.recycle).toBe(0);
  expect(game.levels.sprinkler).toBe(0);
});

test('the pavement below occupied windows is available for field works', () => {
  const game = new Game(true);
  game.select('barrier');
  expect(game.place({ x: -7.5, z: 7.5 })).toBe(true);
});

test('surviving walls and planters retain HP and occupancy until the crew leaves the district', () => {
  const game = new Game(true);
  const site = { x: 3.5, z: 6.5 };
  const cell = cellAt(site.x, site.z);
  game.select('barrier');
  const beforeBuild = game.points;
  expect(game.place(site)).toBe(true);
  expect(beforeBuild - game.points).toBeLessThan(BUILD.planter.cost);
  expect(game.blocked(cell)).toBe(true);
  game.select('planter');
  expect(game.place({ x: 4.5, z: 6.5 })).toBe(true);

  const [wall, planter] = game.deployables;
  game.damageBuild(wall, 20);
  game.damageBuild(planter, 8);
  nextShift(game, 'width');
  expect(game.obstacle(cell)).toBe(wall);
  expect(game.blocked(cell)).toBe(true);
  expect(game.obstacle(cell + 1)).toBe(planter);
  expect(game.blocked(cell + 1)).toBe(true);
  expect(wall.hp).toBe(BUILD.barrier.hp - 20);
  expect(planter.hp).toBe(BUILD.planter.hp - 8);

  game.damageBuild(wall, wall.hp);
  nextShift(game, 'barrier');
  expect(game.blocked(cell)).toBe(false);
  expect(game.deployables).toEqual([planter]);
  expect(planter.hp).toBe(BUILD.planter.hp - 8 + 40);
  game.select('barrier');
  expect(game.place(site)).toBe(true);
  nextShift(game, 'width');
  expect(game.map.district).toBe('europe');
  expect(game.deployables).toHaveLength(0);
  expect(game.obstacle(cell)).toBeUndefined();
  expect(game.obstacle(cell + 1)).toBeUndefined();
});

test.each([true, false])('Northbank does not drain barricade HP over time (short=%s)', (short) => {
  const game = new Game(short);
  game.wave = 8;
  nextShift(game, 'width');
  expect(game.map.district).toBe('canada');
  game.select('barrier');
  expect(game.place({ x: 3.5, z: 6.5 })).toBe(true);
  const wall = game.deployables[0];
  game.skip();
  for (let i = 0; i < 1 / STEP; i++) game.step(STEP, idle);
  expect(game.enemies).toHaveLength(0);
  expect(wall.hp).toBe(wall.capacity);
});

test('a corner placement cannot trap the worker inside the new barricade', () => {
  const game = new Game(true);
  const site = { x: 3.5, z: 6.5 };
  game.select('barrier');
  standAt(game, { x: 2.79, z: 5.79 });
  const before = game.points;
  expect(game.place(site)).toBe(false);
  expect(game.points).toBe(before);
  standAt(game, game.map.start);
  expect(game.place(site)).toBe(true);
});

test('can repair a damaged field tap while it automatically refills the tank', () => {
  const game = new Game(true);
  const site = { x: 3.5, z: 6.5 };
  game.select('tap');
  expect(game.place(site)).toBe(true);
  const [tap] = game.deployables;
  game.damageBuild(tap, 15);
  game.player.water -= 1;
  standAt(game, tap);
  expect(game.interaction?.kind).toBe('repair');
  game.interact();
  expect(tap.hp).toBe(tap.capacity);
  game.step(STEP * 2, idle);
  expect(game.player.water).toBe(game.player.tank);
});

test('a Switchbox can be serviced but never refills the mech or moves districts', () => {
  const game = new Game(true);
  game.select('cabinet');
  expect(game.place({ x: 3.5, z: 6.5 })).toBe(true);
  const [box] = game.deployables;
  game.damageBuild(box, 12);
  game.player.water -= 10;
  standAt(game, box);
  expect(game.interaction?.kind).toBe('repair');
  game.interact();
  expect(box.hp).toBe(24);
  game.step(STEP, idle);
  expect(game.player.water).toBe(game.player.tank - 10);

  nextShift(game);
  expect(game.deployables).toContain(box);
  nextShift(game);
  nextShift(game);
  expect(game.map.district).toBe('europe');
  expect(game.deployables).toHaveLength(0);
  expect(game.obstacle(cellAt(box.x, box.z))).toBeUndefined();
});

test('forecasts the incoming wave and changes local advice when water is low', () => {
  const game = new Game(true);
  expect(game.forecast).toContain('Wave 1');
  game.player.water = 5;
  expect(game.forecast).toContain('Refill at the west blue tap');
  game.skip();
  expect(game.forecast).toContain('Wave 2');
  expect(game.forecast).toContain('Dozers');
});

test.each(['Neon', 'Hydrogen'])(
  '%s can convey new warnings without spamming identical ones',
  (speaker) => {
    const game = new Game(true);
    const warning = 'Refill at the west tap.';
    game.say(speaker, warning, STEP);
    game.step(STEP, idle);
    expect(game.notice).toBeNull();
    game.say(speaker, warning);
    expect(game.notice).toBeNull();
    game.say(speaker, 'Inspectors target field equipment.');
    expect(game.notice?.text).toContain('Inspectors');

    game.timer = 65;
    game.step(60, idle);
    game.say(speaker, warning);
    expect(game.notice?.text).toBe(warning);
  },
);

test('prep banter and policy end at dispatch, even on a boss wave', () => {
  const game = new Game(true);
  nextShift(game);
  expect(game.notice?.subtitle).toBe(true);
  game.skip();
  expect(game.notice).toBeNull();
  nextShift(game);
  expect(game.notice?.text).toContain('15%');
  expect(game.forecast).toContain('Permit Office');
  game.timer = STEP;
  game.step(STEP, idle);
  expect(game.phase).toBe('combat');
  expect(game.notice).toBeNull();

  game.player.water = 1;
  for (let i = 0; i < 4 / STEP && !game.enemies.length; i++) game.step(STEP, idle);
  expect(game.enemies.some((unit) => unit.kind === 'permit')).toBe(true);
  expect(game.notice).toBeNull();
  game.damageObjective(0, game.map.objectives[0].hp);
  expect(game.events.some((event) => event.kind === 'claim')).toBe(true);
  expect(game.notice).toBeNull();
});

test('combat pickups grant CP without advice and Clanker grants last until play resumes', () => {
  const game = new Game(true);
  nextShift(game);
  game.skip();
  const points = game.points;
  expect(pressAt(game, game.pickup!)).toBe(false);
  expect(game.points).toBe(points + 9);
  expect(game.notice).toBeNull();
  expect(pressAt(game, game.map.helper)).toBe(true);
  expect(game.points).toBe(points + 14);
  expect(game.notice?.grant).toBe(true);
  game.step(STEP, idle);
  expect(game.notice).toBeNull();
});

test('combat taps only report active filling, including when a reserve tops off the tank', () => {
  const game = new Game(true);
  game.buyEmergencyTank();
  standAt(game, game.map.taps[0]);
  game.skip();
  expect(game.interaction).toBeNull();
  game.step(STEP, { ...idle, spray: true });
  expect(game.interaction).toBeNull();
  game.player.water -= 5;
  game.step(STEP, idle);
  expect(game.interaction).toEqual({ kind: 'refill', label: 'Refilling' });
  game.step(STEP, { ...idle, burst: true });
  expect(game.interaction).toBeNull();
  game.step(STEP, idle);
  expect(game.player.refilling).toBe(true);
  expect(game.useEmergencyTank()).toBe(true);
  expect(game.interaction).toBeNull();
});

test('residents are scenery in all three districts, not an interaction or income source', () => {
  const game = new Game(true);
  for (const district of ['croatia', 'europe', 'canada'] as const) {
    if (district !== 'croatia') for (let i = 0; i < 3; i++) nextShift(game);
    expect(game.map.district).toBe(district);
    const home = game.map.buildings.find((lot) => lot.inhabited)!;
    const points = game.points;
    const score = game.score;
    for (const x of [-7.5, -4.5]) {
      const door = { x, z: 7.5 };
      expect(home.z + home.d / 2).toBe(door.z - 0.5);
      standAt(game, door);
      expect(game.interaction).toBeNull();
      game.interact();
      standAt(game, game.map.taps[0]);
      expect(game.interaction?.kind).toBe('refill');
      game.interact();
      pressAt(game, door);
      expect(game.interaction).toBeNull();
      standAt(game, game.map.helper);
      expect(game.interaction?.kind).toBe('helper');
    }
    expect(game.points).toBe(points);
    expect(game.score).toEqual(score);
  }
});
