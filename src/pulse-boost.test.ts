import { expect, test } from 'bun:test';
import { idle } from '../scripts/qa-drive';
import { UNITS } from './content';
import { Game, STEP } from './game';
import { cellAt } from './world';

test('Space boosts both Pulse damage and impulse by 20%, before the wet-only Basin bonus', () => {
  for (const [radius, force, basin, wet] of [
    [2, 0, false, 1],
    [2, 0, true, 0],
    [2, 0, true, 1],
    [2.45, 2, true, 1],
  ] as const) {
    const game = new Game(true, 67, false);
    game.skip();
    for (let n = 0; n < 300 && !game.enemies.length; n++) game.step(STEP, idle);
    const bot = game.enemies[0];
    expect(bot).toBeDefined();
    Object.assign(bot, { x: 0.5 + radius, z: 0.5, kind: 'dozer', hp: 92, vx: 0, vz: 0, wet });
    Object.assign(game.player, { x: 0.5, z: 0.5 });
    const water = game.player.water;
    game.survivors.basin = basin;
    game.levels.force = force;
    game.step(STEP, { ...idle, pulse: true });
    const multiplier = 1.2 * (1 + force * 0.19);
    const oldDamage = 19 * (1 - (radius / 2.7) ** 2);
    const oldPush = 7.3 * Math.min(1, (2.7 - radius) / 0.9) ** 3;
    const basinBonus = basin && wet ? 1.5 : 1;
    expect(92 - bot.hp).toBeCloseTo(oldDamage * multiplier, 5);
    // Velocity receives drag after the same frame's impact.
    const impulse = (bot.vx * UNITS.dozer.mass) / (1 - 6 * STEP);
    expect(impulse).toBeCloseTo(oldPush * multiplier * basinBonus, 5);
    expect(game.player.water).toBe(water - 8);
    expect(game.player.pulseCooldown).toBe(5);
  }
});

test('Space adds 20% demolition damage inside the smaller 2.7-tile core only', () => {
  for (const radius of [1, 3]) {
    const game = new Game(false, 67, false);
    game.skip();
    const drum = game.scenery.props.find((prop) => prop.kind === 'drum')!;
    Object.assign(game.player, { x: drum.x - radius, z: drum.z });
    game.step(STEP, { ...idle, pulse: true });
    const oldDamage = radius < 2.7 ? 24 * (1 - (0.45 * radius) / 2.7) : 0;
    expect(drum.capacity - drum.hp).toBeCloseTo(1.2 * oldDamage, 5);
  }
});

function relayField(...heads: number[]) {
  const game = new Game(false, 19);
  Object.assign(game.player, { x: 0.5, z: -0.5 });
  game.select('sprinkler');
  for (const x of heads) expect(game.place({ x, z: -0.5 })).toBe(true);
  game.skip();
  return game;
}

function headPulses(game: Game) {
  return game.events.filter((e) => e.kind === 'pulse' && e.strength !== undefined);
}

test.each(['tie', 'near', 'blocked', 'dead'])('relay targets one visible live head: %s', (scenario) => {
  const game = relayField(2.5, -1.5);
  const [right, left] = game.deployables;
  if (scenario === 'near') game.player.x += 0.1;
  if (scenario === 'blocked') game.map.tiles[cellAt(-0.5, -0.5)].solid = true;
  if (scenario === 'dead') left.hp = 0;
  game.step(STEP, { ...idle, pulse: true });
  const winner = scenario === 'tie' ? left : right;
  expect(game.events.filter((e) => e.kind === 'relay').map((e) => e.at.x)).toEqual([winner.x]);
  for (let i = 1; i < 24; i++) game.step(STEP, idle);
  expect(headPulses(game).map((e) => e.at.x)).toEqual([winner.x]);
});

test.each(['destroyed', 'ended', 'defeat', 'unfunded', 'cooldown', 'distant'])(
  'relay does not fire or transfer to a second head after %s',
  (scenario) => {
    const game = relayField(2.5, -1.5);
    const left = game.deployables[1];
    if (scenario === 'unfunded') game.player.water = 7.99;
    if (scenario === 'cooldown') game.player.pulseCooldown = 1;
    if (scenario === 'distant') game.player.z += 6;
    game.step(STEP, { ...idle, pulse: true });
    const primed = ['destroyed', 'ended', 'defeat'].includes(scenario);
    expect(game.events.some((e) => e.kind === 'relay')).toBe(primed);
    if (scenario === 'destroyed') game.damageBuild(left, left.hp);
    if (scenario === 'ended') game.timer = 0;
    if (scenario === 'defeat') game.player.hp = 0;
    for (let i = 1; i < 24; i++) game.step(STEP, idle);
    expect(headPulses(game)).toHaveLength(0);
  },
);

test('a head four tiles away fires on the next service tick, outside manual damage and Echo', () => {
  const game = relayField(-3.5);
  game.survivors.rank.echo = 3;
  game['fight']['spawn']('clerk', game.deployables[0]);
  const bot = game.enemies[0];
  bot.hp = 1;
  bot.stun = 1;
  game.step(STEP, { ...idle, pulse: true });
  for (let n = 1; n < 11; n++) game.step(STEP, idle);
  expect(bot.hp).toBe(1);
  expect(bot.directHit).toBeFalsy();
  expect(headPulses(game)).toHaveLength(0);
  game.step(STEP, idle);
  expect(bot.hp).toBeCloseTo(1 - 6.5 * 0.2 - 5);
  expect(headPulses(game).map((e) => e.at.x)).toEqual([-3.5]);
  expect(game.disabled).toBe(1);
  expect(game.echoFronts).toHaveLength(0);
});

test('a relay finishing a marked Pulse survivor inside 1.8 tiles cannot start an Echo', () => {
  const game = relayField(-1.5);
  game.survivors.rank.echo = 3;
  game['fight']['spawn']('clerk', { x: -1, z: -0.5 });
  const bot = game.enemies[0];
  game.step(STEP, { ...idle, pulse: true });
  expect(bot.directHit).toBeGreaterThan(0);
  expect(bot.hp).toBeGreaterThan(0);
  for (let n = 1; n < 20; n++) game.step(STEP, idle);
  expect(game.disabled).toBe(1);
  expect(game.events.some((e) => e.kind === 'echo')).toBe(false);
});

test.each([false, true])('relay overlap counts the strongest hit only (reversed=%s)', (reverse) => {
  const game = reverse ? relayField(-4.5, -3.5) : relayField(-3.5, -4.5);
  game['fight']['spawn']('clerk', { x: -4, z: -0.5 });
  const bot = game.enemies[0];
  bot.stun = 1;
  game.step(0.2, { ...idle, pulse: true });
  expect(bot.hp).toBe(bot.capacity);
  game.step(0.1, idle);
  expect(bot.capacity - bot.hp).toBeCloseTo((6.5 * 0.2 + 5) * 0.75);
  expect(headPulses(game).map((e) => e.at.x)).toEqual([-3.5]);
});

test('a scheduled injection and relay on the same head share one service tick', () => {
  const game = relayField(2.5, -1.5);
  game.levels.sprinkler = 3;
  for (let n = 0; n < 24; n++) game.step(0.2, idle);
  expect(headPulses(game)).toHaveLength(0);
  game.step(0.2, { ...idle, pulse: true });
  expect(
    headPulses(game)
      .map((e) => e.at.x)
      .sort(),
  ).toEqual([-1.5, 2.5]);
});
