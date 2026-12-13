import { expect, test } from 'bun:test';
import { idle } from '../scripts/qa-drive';
import { Game, STEP } from './game';
import type { EnemyKind } from './model';

const aim = { x: -7.5, z: -0.5 };
function district(wave = 9) {
  const game = new Game(true, 19);
  while (game.wave < wave) game['nextWave']();
  Object.assign(game.player, { x: 0.5, z: -0.5, aim: { ...aim } });
  const fight = game['fight'];
  function bot(kind: EnemyKind, x: number, z = -0.5, hp = 1) {
    fight['spawn'](kind, { x, z });
    const unit = game.enemies.at(-1)!;
    unit.hp = hp;
    return unit;
  }
  return { game, fight, bot, echoes: () => game.events.filter((e) => e.kind === 'echo') };
}

test.each([
  ['clerk', 2.5, 15],
  ['replicator', 3.75, 24],
  ['market', 6, 48],
] as const)(
  'one %s wreck emits one size-scaled echo with no shove, soak or rust',
  (kind, radius, damage) => {
    const { game, bot, echoes } = district();
    game.survivors.rank.rust = 1;
    game.skip();
    bot(kind, -1.5);
    const near = bot('dozer', -1.5 - radius + 0.1, -0.5, 90);
    const far = bot('dozer', -1.5, -0.5 + radius + 0.1, 90);
    for (let i = 0; i < 20 && !echoes().length; i++) game.step(STEP, { ...idle, aim, spray: true });
    expect(echoes().map((e) => e.strength)).toEqual([radius]);
    expect(near.hp).toBe(90 - damage);
    expect(near.vx).toBe(0);
    expect(near.wet).toBe(0);
    expect(near.corrosion).toBeUndefined();
    expect(far.hp).toBe(90);
  },
);

test('one echo per direct Pulse kill across simultaneous shots, strongest only; last echoes end wave', () => {
  const { game, bot, fight, echoes } = district();
  game.skip();
  fight.landings.clear();
  const a = bot('clerk', -3.5);
  const b = bot('dozer', -3.5, 0.5);
  const secondary = bot('clerk', -5.5, -0.5, 22);
  const unchained = bot('clerk', -7.5);
  game.step(STEP, { ...idle, pulse: true, spray: true, aim });
  expect(echoes().map((e) => e.strength)).toEqual([2.5, 3.75]);
  expect(a.hp).toBeLessThanOrEqual(0);
  expect(b.hp).toBeLessThanOrEqual(0);
  expect(secondary.hp).toBe(-2);
  expect(unchained.hp).toBe(1);
  expect(game.disabled).toBe(3);
  expect(game.phase).toBe('combat');
  game.player.burstCharge = 1;
  unchained.x = -1.5;
  const last = bot('clerk', -0.5, 1.55);
  game.step(STEP, { ...idle, aim, releaseBurst: true });
  expect(last.hp).toBe(-14);
  expect(echoes()).toHaveLength(3);
  expect(game.disabled).toBe(5);
  expect(game.phase).toBe('upgrade');
});

test('the first living bot still blocks the hose; a later gear kill cannot use a direct assist', () => {
  const { game, bot, fight, echoes } = district();
  game.skip();
  const first = bot('dozer', -1.5, -0.5, 90);
  const second = bot('clerk', -3.5, -0.5, 20);
  for (let i = 0; i < 10; i++) game.step(STEP, { ...idle, aim, spray: true });
  expect(first.directHit).toBeGreaterThan(0);
  expect(second.hp).toBe(20);
  fight.sideHit(first, 100);
  game.step(STEP, idle);
  expect(game.disabled).toBe(1);
  expect(echoes()).toHaveLength(0);
  expect(second.hp).toBe(20);
});

test('no effect before Northbank; full-speed direct ram earns one echo from wave 7', () => {
  for (const wave of [1, 6, 7, 9, 10]) {
    const { game, bot, fight, echoes } = district(wave);
    game.skip();
    bot('clerk', 0.5);
    fight.ramGlide({ x: 0.2, z: -0.5 }, game.player, 13);
    game.step(STEP, idle);
    expect(game.disabled).toBe(1);
    expect(echoes()).toHaveLength(wave >= 7 ? 1 : 0);
  }
});

test('a barricade shields a nearby bot from the echo and takes no collateral damage', () => {
  const { game, bot, echoes } = district();
  game.select('barrier');
  expect(game.place({ x: -2.5, z: -0.5 })).toBe(true);
  const wall = game.deployables[0];
  game.skip();
  bot('clerk', -1.5);
  const shielded = bot('clerk', -3.5);
  const clear = bot('clerk', -0.5, 1.55);
  game.player.burstCharge = 1;
  game.step(STEP, { ...idle, aim, releaseBurst: true });
  expect(echoes()).toHaveLength(1);
  expect(shielded.hp).toBe(1);
  expect(clear.hp).toBe(-14);
  expect(wall.hp).toBe(wall.capacity);
});
