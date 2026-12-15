import { expect, test } from 'bun:test';
import { idle } from '../scripts/qa-drive';
import { UNITS } from './content';
import { Game, STEP } from './game';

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
