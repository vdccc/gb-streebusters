import { describe, expect, test } from 'bun:test';
import { Game, STEP } from './game';
import { cellAt, Flow } from './world';

describe('street fixtures', () => {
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
    // Stand just inland of a crate on the south-quay approach.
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
