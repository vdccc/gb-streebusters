import { expect, test } from 'bun:test';
import { BURST_LITERS, Fight, PULSE_LITERS, PULSE_SECONDS } from './fight';
import { JET_SPEED } from './flight';
import { Game, STEP } from './game';
import { equippedGadgets } from './gadgets';
import { FieldKit, recipeStatus } from './survivors';
import { idle } from '../scripts/qa-drive';

const origin = { x: 0, z: 0 };
function draft(kit: FieldKit) {
  kit.xp = kit.goal;
  kit.tick(STEP, origin, [], () => {});
  expect(kit.openDraft()).toBe(true);
  return kit.choices;
}

test('Basin requires Bell III and a Reel regardless of wave', () => {
  for (const [wave, ring, magnet] of [
    [1, 3, 1],
    [4, 2, 1],
    [4, 3, 0],
    [4, 3, 1],
    [5, 3, 3],
  ]) {
    const kit = new FieldKit(25);
    for (let i = 0; i < wave; i++) kit.startWave();
    Object.assign(kit.rank, { ring, magnet });
    expect(draft(kit).includes('basin')).toBe(ring === 3 && magnet > 0);
  }
});

test('both Bell forks and Fleet fit one draft; choosing either fork closes the other', () => {
  for (const choice of ['surge', 'basin'] as const) {
    const game = new Game(true, 10);
    const kit = game.survivors;
    for (let i = 1; i < 4; i++) kit.startWave();
    Object.assign(kit.rank, { ring: 3, gate: 1, magnet: 1, rotor: 3, coil: 1 });
    kit.level = 4;
    expect(draft(kit)).toEqual(['surge', 'basin', 'wing']);
    expect(kit.choose(choice)).toBe(true);
    expect(recipeStatus(kit, choice)).toBe('owned');
    expect(recipeStatus(kit, choice === 'basin' ? 'surge' : 'basin')).toBe('excluded');
    expect(kit.rank.ring).toBe(3);
    if (choice === 'basin')
      expect(equippedGadgets(game)[1]).toEqual({
        id: 'basin',
        name: 'Catch Basin',
        rank: 3,
        evolved: true,
      });
    expect(draft(kit)).toContain('wing');
    expect(kit.choices).not.toContain('surge');
    expect(kit.choices).not.toContain('basin');
  }
});

test('seven ready recipes keep both Bell forks together and rotate solos only on real draws', () => {
  const kit = new FieldKit(10);
  for (let i = 0; i < 4; i++) kit.startWave();
  Object.assign(kit.rank, {
    ring: 3,
    magnet: 1,
    gate: 1,
    rotor: 3,
    coil: 1,
    bearings: 3,
    abrasion: 1,
    rust: 1,
  });
  kit.level = 5;
  expect(draft(kit)).toEqual(['surge', 'basin', 'wing']);
  expect(kit.choose('rider')).toBe(false);
  expect(kit.closeDraft()).toBe(true);
  expect(kit.openDraft()).toBe(true);
  expect(kit.choices).toEqual(['surge', 'basin', 'wing']);
  expect(kit.reroll()).toBe(true);
  expect(kit.choices).toEqual(['surge', 'basin', 'rider']);
  expect(kit.reroll()).toBe(false);
  expect(kit.choose('rider')).toBe(true);
  kit.clearDistrict();
  kit.startWave();
  expect(draft(kit)).toEqual(['surge', 'basin', 'grinding']);
  expect(kit.choose('basin')).toBe(true);
  expect(draft(kit)).toEqual(['G15', 'G16', 'wing']);
  expect(kit.choose('wing')).toBe(true);
  expect(draft(kit)).toEqual(['grinding', 'echo', 'patch']);
});

test('a lone fork joins the FIFO and leaves it when the second fork qualifies', () => {
  const kit = new FieldKit(14);
  for (let i = 0; i < 4; i++) kit.startWave();
  Object.assign(kit.rank, {
    ring: 3,
    gate: 1,
    rotor: 3,
    coil: 1,
    bearings: 3,
    abrasion: 1,
    rust: 1,
  });
  kit.level = 5;
  expect(draft(kit)).toEqual(['surge', 'wing', 'rider']);
  kit.rank.magnet = 1;
  expect(kit.reroll()).toBe(true);
  expect(kit.choices).toEqual(['surge', 'basin', 'grinding']);
  expect(kit.choose('grinding')).toBe(true);
  expect(draft(kit)).toEqual(['surge', 'basin', 'G16']);
});

test('the Rust introduction reserves space ahead of the Bell pair without rotating Fleet', () => {
  const kit = new FieldKit(9);
  for (let i = 0; i < 4; i++) kit.startWave();
  Object.assign(kit.rank, { ring: 3, magnet: 1, gate: 1, rotor: 3, coil: 1, bearings: 3 });
  kit.level = 3;
  expect(draft(kit)).toEqual(['surge', 'basin', 'rust']);
  expect(kit.choose('rust')).toBe(true);
  expect(draft(kit)).toEqual(['surge', 'basin', 'wing']);
});

test('Bell still rings but never echoes or reels salvage automatically with Basin', () => {
  const kit = new FieldKit(21);
  Object.assign(kit.rank, { ring: 3, magnet: 1 });
  kit.basin = true;
  kit.drop({ x: 5, z: 0 }, 2);
  const hits: number[] = [];
  const enemies = [
    { x: 2, z: 0, hp: 100 },
    { x: 4, z: 0, hp: 100 },
  ];
  for (let i = 0; i < 60; i++) kit.tick(STEP, origin, enemies, (_, damage) => hits.push(damage));
  expect(hits).toEqual([7]);
  expect(kit.drops[0].pulling).toBe(false);
});

function trial(basin: boolean, wet: number, water = 100, cooldown = 0, counterjet = false) {
  const game = new Game(true, 18);
  const fight = new Fight(game);
  Object.assign(game.player, { x: 0.5, z: 0.5, aim: { x: 8, z: 0.5 }, water, pulseCooldown: cooldown });
  for (const tile of game.map.tiles) tile.solid = false;
  const kit = game.survivors;
  Object.assign(kit.rank, { ring: 3, magnet: 1 });
  kit.basin = basin;
  kit.drop({ x: 5.5, z: 0.5 }, 2);
  kit.drop({ x: 16.5, z: 0.5 }, 2);
  const bot: Fight['enemies'][number] = {
    x: 2.5,
    z: 0.5,
    kind: 'clerk',
    hp: 100,
    capacity: 100,
    id: 1,
    facing: 0,
    wet,
    livery: 1,
    windup: 0,
    vx: 0,
    vz: 0,
    cooldown: 1,
    waypoint: -1,
    windupDamage: 0,
    spawnClock: 1,
    offspring: 0,
    replica: false,
    escort: false,
    pursuingPlayer: false,
    target: null,
  };
  fight.enemies.push(bot);
  if (counterjet) {
    fight.step(STEP, { ...idle, burst: true });
    expect(bot.hp).toBe(100);
    for (let i = 1; i < Math.ceil(2 / (JET_SPEED * STEP)); i++) fight.step(STEP, idle);
  } else fight.step(STEP, { ...idle, pulse: true });
  return { kit, bot, p: game.player };
}
test('only an affordable, ready manual Pulse pulls local drops; no free XP or recharge', () => {
  expect(trial(false, 1).kit.drops[0].pulling).toBe(false);
  expect(trial(true, 1, 0).kit.drops[0].pulling).toBe(false);
  expect(trial(true, 1, 100, 2).kit.drops[0].pulling).toBe(false);
  const { p, kit } = trial(true, 1);
  expect(kit.drops.map((d) => d.pulling)).toEqual([true, false]);
  expect(kit.xp).toBe(0);
  expect(p.water).toBe(100 - PULSE_LITERS);
  expect(p.pulseCooldown).toBe(PULSE_SECONDS);
  kit.tick(1, p, [], () => {});
  expect(kit.xp).toBe(1);
});

test('only previously wet enemies get extra knockback, never extra damage', () => {
  const base = trial(false, 1).bot;
  const wet = trial(true, 1).bot;
  const dry = trial(true, 0).bot;
  expect(wet.hp).toBeLessThan(100);
  expect(wet.hp).toBe(base.hp);
  expect(dry.hp).toBe(base.hp);
  expect(wet.vx).toBeGreaterThan(base.vx);
  expect(dry.vx).toBeCloseTo(base.vx);
});

test('right-click Counterjet deals some damage but cannot trigger Catch Basin', () => {
  const { p, kit, bot } = trial(true, 1, 100, 0, true);
  expect(p.water).toBe(100 - BURST_LITERS);
  expect(p.pulseCooldown).toBe(0);
  expect(kit.drops.every((drop) => !drop.pulling)).toBe(true);
  expect(bot.hp).toBeLessThan(100);
});
