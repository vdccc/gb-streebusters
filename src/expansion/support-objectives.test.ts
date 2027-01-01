import { expect, test } from 'bun:test';
import { Game } from '../game';
import { cellAt } from '../grid';
import type { Frame } from './behavior';
import { buildDistrict } from './layout';
import { SPILLWAY, Spillway } from './spillway';
import { entries } from './support-objectives';

function fixture(role: keyof typeof entries) {
  const game = new Game(false, 41, false, 1, 'campaign', { trial: true });
  game.map = buildDistrict(SPILLWAY);
  game.scenery.restore([]);
  Object.assign(game.player, { x: 6.5, z: 0.5, water: 0 });
  const ctx = game.combat;
  const behavior = entries[role].behavior.create();
  function seat(kind: typeof role | 'clerk', x: number, z: number) {
    return game.spawnFixture({
      id: `${kind}-${x}`,
      kind,
      position: { x, z },
      controller: 'passive',
      variant: kind === 'clerk' ? 'escort' : 'normal',
      facing: 0,
      tick: 0,
      count: 1,
      spacing: 0,
      hp: 100,
    });
  }
  const actor = seat(role, 8.5, 2.5);
  const light = seat('clerk', 8.5, 0.5);
  const aim = { x: 0, z: 1 };
  const input = { x: 0, z: 0, aim, spray: false, burst: false, pulse: false };
  const frame: Frame = { input, aim, rank: 1, selected: false, held: false, paid: false, actor };
  function through(tick: number) {
    while (game.combatTick <= tick) {
      behavior.preMove?.(ctx, frame);
      behavior.intent!(ctx, frame);
      game.combatTick++;
    }
  }
  return { game, ctx, actor, behavior, light, seat, through, input };
}

test('Surveyor outlines the chosen lot for 90 ticks, then close bait ends the preference', () => {
  const { game, ctx, light, through } = fixture('S11');
  game.player.x = 4.5;
  through(89);
  expect(ctx.status(light).property).toBeUndefined();
  expect(game.intents[0].shape).toBe('box');
  through(90);
  expect(ctx.status(light).property).toBe(1);
  expect(ctx.status(light).propertyUntil).toBe(270);
  game.player.x = 7;
  through(91);
  expect(ctx.status(light).property).toBeUndefined();
  expect(ctx.status(light).received).toBe(true);
});

for (const reason of ['windup', 'one lot', 'prior buff'])
  test(`Surveyor cancels at commitment: ${reason}`, () => {
    const { game, ctx, light, through } = fixture('S11');
    game.player.x = 4.5;
    through(89);
    if (reason === 'windup') light.windup = 0.25;
    if (reason === 'one lot') game.map.objectives[0].hp = game.map.objectives[2].hp = 0;
    if (reason === 'prior buff') ctx.status(light).received = true;
    through(90);
    expect(ctx.status(light).property).toBeUndefined();
    if (reason === 'windup') expect(light.windup).toBe(0.25);
  });

test('Fuse Caddy leaves a direct hit intact and grounds only the first Conductor link', () => {
  const { game, ctx, light, through, seat, input } = fixture('S12');
  const lead = seat('clerk', 10.5, 0.5);
  Object.assign(game.player, { nozzle: 'conductor', water: 300, x: 10.5, z: -2.5 });
  through(60);
  ctx.hit(light, 2, 'W01', 0, game.player, true);
  const hp = light.hp;
  expect(hp).toBeLessThan(100);
  expect(ctx.status(light).arcShield).toBe(true);
  game.phase = 'combat';
  game.timer = 30;
  light.wet = lead.wet = 5;
  input.aim = { x: lead.x, z: lead.z };
  input.spray = true;
  for (let i = 0; i < 12; i++) game.step(1 / 60, input);
  expect(lead.hp).toBeLessThan(100);
  expect(light.hp).toBe(hp);
  expect(ctx.status(light).arcShield).toBeFalsy();
  for (let i = 0; i < 30; i++) game.step(1 / 60, input);
  expect(light.hp).toBeLessThan(hp);
});

test('Blotter affects only two wet escorts, never pavement or their second soaking', () => {
  const { game, ctx, light, seat, through } = fixture('S13');
  const next = seat('clerk', 10.5, 0.5);
  const last = seat('clerk', 12.5, 0.5);
  const tile = game.map.tiles[cellAt(light.x, light.z)];
  light.wet = next.wet = last.wet = tile.wet = 2;
  through(59);
  expect(light.wet).toBe(2);
  through(60);
  expect([light.wet, next.wet, last.wet, tile.wet]).toEqual([0, 0, 2, 2]);
  ctx.wet(light, 3);
  through(180);
  expect(light.wet).toBe(1);
});

for (const release of ['spray', 'wreck', 'timeout', 'wave end'])
  test(`Parcel Magnet releases in place: ${release}`, () => {
    const { game, behavior, actor, ctx, through } = fixture('S14');
    for (let i = 0; i < 5; i++) game.survivors.drop({ x: i + 4, z: 3.5 }, 2);
    const drops = game.survivors.drops;
    drops[0].pulling = true;
    const before = structuredClone(drops);
    through(60);
    expect(drops.map((d) => !!d.held)).toEqual([false, true, true, true, false]);
    if (release === 'spray')
      behavior.impact!(ctx, {
        target: actor,
        damage: 1,
        push: 0,
        secondary: false,
        direct: true,
        source: 'needle',
        from: game.player,
        paidSlot: 0,
      });
    if (release === 'wreck') behavior.wreck!(ctx, actor, 'needle');
    if (release === 'wave end') behavior.endWave!(ctx);
    if (release === 'timeout') through(240);
    expect(drops.every((d) => !d.held)).toBe(true);
    expect(drops.map(({ id, x, z, value }) => [id, x, z, value])).toEqual(
      before.map(({ id, x, z, value }) => [id, x, z, value]),
    );
  });

test('a suspended parcel survives contact and pays once after release; collected warnings stay gone', () => {
  const { game, through } = fixture('S14');
  const kit = game.survivors;
  const at = { x: 7.5, z: 4.5 };
  kit.drop(at, 2);
  kit.drop(game.player, 2);
  through(59);
  kit.pickup(1 / 60, game.player);
  expect(kit.xp).toBe(1);
  through(239);
  kit.pickup(1 / 60, at);
  expect(kit.xp).toBe(1);
  through(240);
  kit.pickup(1 / 60, at);
  expect(kit.xp).toBe(2);
  expect(kit.drops).toEqual([]);
});

test('an unused fuse expires without qualifying that escort for a second intervention', () => {
  const { ctx, light, through } = fixture('S12');
  through(239);
  expect(ctx.status(light).arcShield).toBe(true);
  through(240);
  expect(ctx.status(light).arcShield).toBeFalsy();
  expect(ctx.status(light).received).toBe(true);
});

for (const counter of [false, true])
  test(`Spill Sock never spends the valve; broken boom: ${counter}`, () => {
    const { game, ctx, light, seat, through } = fixture('S15');
    const other = seat('clerk', 10.5, 0.5);
    through(59);
    if (counter) ctx.devices[0].hp = 0;
    through(60);
    const pump = new Spillway();
    for (let i = 0; i < 144; i++) {
      pump.beforeMove(game);
      pump.step(game);
    }
    expect(pump.valves.pads[2].spent).toBe(true);
    expect(other.x).toBeCloseTo(12.5);
    expect(light.x).toBeCloseTo(counter ? 10.5 : 8.5);
    expect(ctx.status(light).floorShield).toBeFalsy();
    expect(Boolean(ctx.status(light).received)).toBe(!counter);
  });
