import { describe, expect, test } from 'bun:test';
import { Game, STEP } from './game';
import { districtRadius, outsideTown, rimDistance, ISLAND_RADIUS } from './island';
import { cellAt, Flow, frontage, isLandingFile } from './world';
import { DestructionView } from './view-destruction';
import type { InstancedMesh } from 'three';

function expectAccessibleRamps(game: Game) {
  const { berths, objectives, tiles } = game.map;
  const cells = berths.flatMap(({ files }) => files.flat().map(({ x, z }) => cellAt(x, z)));
  const flow = new Flow();
  for (const lot of objectives) {
    flow.clear();
    for (const [i, tile] of tiles.entries()) {
      if (!game.blocked(i) && frontage(lot, tile)) flow.seed(i);
    }
    flow.fill(game.blocked);
    for (const cell of cells) expect(flow.distance[cell]).toBeGreaterThan(0);
  }
}

function nextDistrict(game: Game) {
  for (let i = 0; i < 3; i++) {
    game.skip();
    game.timer = STEP;
    game.step(STEP, { x: 0, z: 0, aim: game.player, spray: false, burst: false, pulse: false });
    expect(game.buyUpgrade(game.choices[0])).toBe(true);
  }
}

test('untouched outer roads, foundations and sea give no clean score, income or pressure', () => {
  const game = new Game(true);
  for (const tile of game.map.tiles) {
    if (!tile.solid && rimDistance(tile, 'croatia') >= ISLAND_RADIUS - 21) tile.dirt = 1;
  }
  const points = game.points;
  game.skip();
  game.timer = 13 * STEP;
  const idle = { x: 0, z: 0, aim: game.player, spray: false, burst: false, pulse: false };
  for (let i = 0; i < 13; i++) game.step(STEP, idle);
  expect(game.phase).toBe('upgrade');
  expect(game.score.clean).toBe(0);
  expect(game.points - points).toBe(18);
  expect(game.pressure).toBeCloseTo(0.58);
});

describe('street fixtures', () => {
  test('storage pads and a placed wall leave every file connected to every property', () => {
    const game = new Game(true);
    const view = new DestructionView();
    for (const district of ['croatia', 'europe', 'canada'] as const) {
      if (district !== 'croatia') nextDistrict(game);
      expect(game.map.district).toBe(district);
      const outer = game.scenery.props.filter(outsideTown);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const group = outer.filter((p) => sx * p.x > 0 && sz * p.z > 0);
          expect(group.map((p) => p.kind).sort()).toEqual(['crate', 'drum']);
        }
      }
      for (const prop of game.scenery.props) {
        expect(game.map.tiles[prop.cell].ground).toBe('paving');
        expect(isLandingFile(game.map, prop)).toBe(false);
        expect(game.blocked(prop.cell)).toBe(true);
      }
      view.draw(game.scenery, 0, true);
      for (const batch of view.group.children as InstancedMesh[]) {
        expect(batch.count).toBeLessThanOrEqual(batch.instanceMatrix.count);
      }

      game.refreshRoutes();
      expect(game.gatesForCall()).toHaveLength(district === 'europe' ? 6 : 4);
      expect(game.gatesForCall().some(outsideTown)).toBe(false);
      game.select('barrier');
      for (const berth of game.map.berths) {
        for (const point of berth.files.flat()) expect(game.place(point, false)).toBe(false);
      }
      expect(game.place({ x: 0.5, z: districtRadius(district) - 6.5 }, false)).toBe(true);
      expectAccessibleRamps(game);
    }
  });

  test('actual hose chips a solid sawhorse, then opens a route and build pad', () => {
    const game = new Game();
    const prop = game.scenery.props.find((p) => p.kind === 'sawhorse')!;
    const standing = { x: prop.x - 1, z: prop.z };
    Object.assign(game.player, standing);
    game.select('sprinkler');
    expect(game.place(prop, false)).toBe(false);
    const fire = { x: 0, z: 0, aim: prop, spray: true, pulse: false, burst: false, refill: false };
    game.skip();
    game.step(STEP, fire);
    expect(prop.hp).toBeLessThan(prop.capacity);
    expect(game.blocked(prop.cell)).toBe(true);
    let fired = 1;
    while (fired < 20 && prop.stage === 0) {
      game.step(STEP, fire);
      fired++;
    }
    expect(prop.stage).toBe(1);
    // A standard hose can now clear the whole sawhorse in at most half a second.
    for (; fired < 30; fired++) game.step(STEP, fire);
    expect(prop.stage).toBe(2);
    expect(game.blocked(prop.cell)).toBe(false);
    game.refreshRoutes();
    expect(game.navigation.distance[prop.cell]).toBeGreaterThanOrEqual(0);
    game.phase = 'prep';
    game.select('sprinkler');
    expect(game.place(prop, false)).toBe(true);
    expect(game.map.objectives.every((o) => o.hp === o.capacity)).toBe(true);
  });

  test('clankers break a crate in the opening wave without any player fire', () => {
    const game = new Game(false, 17, false);
    // Stand just inland of a crate on the south approach.
    const crate = game.scenery.propAt(cellAt(-4.5, 9.5))!;
    const building = game.map.buildings[0];
    const foundation = cellAt(building.x, building.z);
    const aim = { x: crate.x, z: crate.z - 1 };
    Object.assign(game.player, aim);
    game.skip();
    expect(crate.kind).toBe('crate');
    expect(game.blocked(crate.cell)).toBe(true);
    for (let i = 0; i < 10 / STEP && crate.stage !== 2; i++) {
      game.step(STEP, { x: 0, z: 0, aim, spray: false, burst: false, pulse: false });
    }
    expect(game.wave).toBe(1);
    expect(crate.stage).toBe(2);
    expect(game.blocked(crate.cell)).toBe(false);
    expect(game.blocked(foundation)).toBe(true);
    game.refreshRoutes();
    expect(game.navigation.distance[crate.cell]).toBeGreaterThanOrEqual(0);
  });

  test('fixtures stay clear of all required sites, support area impacts and reset on a new run', () => {
    const game = new Game();
    const { props } = game.scenery;
    expect(new Set(props.map((p) => p.kind)).size).toBe(3);
    const route = new Flow();
    route.clear();
    route.seed(cellAt(game.player.x, game.player.z));
    route.fill(game.blocked);
    for (const p of [...game.map.taps, ...game.map.gates, game.map.helper])
      expect(route.distance[cellAt(p.x, p.z)]).toBeGreaterThanOrEqual(0);
    game.scenery.impact(props[0], 1, 100);
    expect(props[0].hp).toBe(0);
    expect(props[1].hp).toBe(props[1].capacity);
    const rev = game.scenery.revision;
    game.scenery.impact(props[0], 1, 100);
    expect(game.scenery.revision).toBe(rev);
    expect(new Game().scenery.props[0].stage).toBe(0);
  });
});

describe('plowing through street fixtures', () => {
  const east = {
    x: 1,
    z: 0,
    aim: { x: 12, z: 5.5 },
    spray: false,
    burst: false,
    pulse: false,
  };

  for (const [kind, x, z, short] of [
    ['sawhorse', 2.5, 8.5, false],
    ['crate', -9.5, 2.5, true],
    ['drum', 3.5, -5.5, false],
  ] as const) {
    test(`a powered glide smashes a ${kind} and carries through without stopping`, () => {
      const game = new Game(short, 17, false);
      const prop = game.scenery.propAt(cellAt(x, z))!;
      expect(prop.kind).toBe(kind);
      Object.assign(game.player, { x: x - 4.5, z });
      game.skip();
      game.events.length = 0;
      const cp = game.points;
      let priorSpeed = 0;
      for (let i = 0; i < 50 && prop.hp > 0; i++) {
        priorSpeed = game.player.glideVelocity.x;
        game.step(STEP, { ...east, glide: true });
      }
      expect(prop.hp).toBe(0);
      expect(prop.stage).toBe(2);
      expect(game.blocked(prop.cell)).toBe(false);
      expect(game.player.glideVelocity.x).toBeGreaterThan(11.5);
      expect(priorSpeed - game.player.glideVelocity.x).toBeGreaterThan(0.45);
      expect(priorSpeed - game.player.glideVelocity.x).toBeLessThanOrEqual(0.75);
      for (let i = 0; i < 12; i++) game.step(STEP, { ...east, glide: true });
      expect(game.player.x).toBeGreaterThan(x + 0.75);
      expect(game.points).toBe(cp);
      expect(game.events.filter((e) => e.kind === 'ram' && e.at.x === x && e.at.z === z)).toHaveLength(
        1,
      );
      expect(game.navigation.distance[prop.cell]).toBeGreaterThanOrEqual(0);
    });
  }

  test('walking and slow gliding do not damage a prop', () => {
    for (const gliding of [false, true]) {
      const game = new Game();
      const prop = game.scenery.props[0];
      Object.assign(game.player, { x: prop.x - 0.8, z: prop.z, gliding });
      if (gliding) game.player.glideVelocity.x = 7;
      for (let i = 0; i < 20; i++) game.step(STEP, east);
      expect(prop.hp).toBe(prop.capacity);
      expect(game.player.x).toBeLessThanOrEqual(prop.x - 0.75);
    }
  });

  test('a mid-speed impact clears light props but cannot break a full drum', () => {
    for (const kind of ['sawhorse', 'drum'] as const) {
      const game = new Game();
      const prop = game.scenery.props.find((p) => p.kind === kind)!;
      Object.assign(game.player, { x: prop.x - 0.8, z: prop.z, gliding: true });
      game.player.glideVelocity.x = 9;
      game.step(STEP, { ...east, glide: true });
      expect(prop.hp).toBe(kind === 'drum' ? prop.capacity : 0);
    }
  });

  test('fast coasting can plow through a prop without spending water', () => {
    const game = new Game();
    const prop = game.scenery.props[0];
    const p = game.player;
    Object.assign(p, { x: prop.x - 0.85, z: prop.z, gliding: true });
    p.glideVelocity.x = 13;
    const water = p.water;
    game.step(STEP, east);
    expect(prop.hp).toBe(0);
    expect(p.water).toBe(water);
    expect(p.glideVelocity.x).toBeGreaterThan(11);
  });

  test.each([false, true])('dash plows only as far as the first heavy (Dozer: %s)', (blocked) => {
    const game = new Game();
    game.skip();
    const prop = game.scenery.propAt(cellAt(2.5, 8.5))!;
    const p = game.player;
    Object.assign(p, { x: 1.64, z: 8.5, gliding: true });
    p.glideVelocity.x = 9;
    // The Dozer's near edge and the sawhorse would both be reached in the first slice.
    if (blocked) game['fight']['spawn']('dozer', { x: 1.91, z: 9.38 });
    game.step(STEP, { ...east, dash: true });
    expect(prop.hp).toBe(blocked ? prop.capacity : 0);
    expect(game.blocked(prop.cell)).toBe(blocked);
    expect(p.glideVelocity.x).toBeCloseTo(blocked ? 0 : 24 - 0.75);
    expect(p.dashTime > 0).toBe(!blocked);
    expect(p.dashChain).toBe(0);
    expect(game.events.filter((e) => e.kind === 'ram')).toHaveLength(1);
  });

  for (const kind of ['planter', 'barrier'] as const) {
    test(`gliding preserves a player-built ${kind}`, () => {
      const game = new Game();
      const at = { x: 7.5, z: 5.5 };
      game.select(kind);
      expect(game.place(at, false)).toBe(true);
      const build = game.obstacle(cellAt(at.x, at.z))!;
      Object.assign(game.player, { x: at.x - 0.85, z: at.z, gliding: true });
      game.player.glideVelocity.x = 13;
      game.step(STEP, { ...east, glide: true });
      expect(build.hp).toBe(build.capacity);
      expect(game.blocked(cellAt(at.x, at.z))).toBe(true);
      expect(game.player.glideVelocity.x).toBe(0);
    });
  }

  test('a solid wall still stops a full-speed glide', () => {
    const game = new Game();
    const at = { x: 7.5, z: 5.5 };
    const cell = cellAt(at.x, at.z);
    game.map.tiles[cell].solid = true;
    Object.assign(game.player, { x: at.x - 0.85, z: at.z, gliding: true });
    game.player.glideVelocity.x = 13;
    game.step(STEP, { ...east, glide: true });
    expect(game.player.x).toBeLessThanOrEqual(at.x - 0.75);
    expect(game.player.glideVelocity.x).toBe(0);
    expect(game.blocked(cell)).toBe(true);
  });
});
