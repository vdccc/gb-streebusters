import { expect, test } from 'bun:test';
import { FULL_RUST, GRIND_WINDOW } from './corrosion';
import { Game, STEP } from './game';
import { FieldKit, recipeStatus } from './survivors';
import { cellAt } from './world';
import type { EnemyKind, Input } from './model';

const idle: Input = {
  x: 0,
  z: 0,
  aim: { x: 4.5, z: 0.5 },
  spray: false,
  pulse: false,
  burst: false,
};
function lane(kind: EnemyKind = 'market') {
  const game = new Game(true);
  for (const tile of game.map.tiles) tile.solid = false;
  Object.assign(game.player, { x: 0.5, z: 0.5, aim: idle.aim, nozzle: 'narrow' });
  const fight = game['fight'];
  fight['spawn'](kind, { x: 2.5, z: 0.5 });
  return { game, fight, unit: fight.enemies[0] };
}

test('Grinding Paste needs Rust I and Abrasion I and spends one scrap draft, not a wave', () => {
  const kit = new FieldKit(9);
  const point = { x: 0, z: 0 };
  function collect() {
    for (let i = kit.xp; i < kit.goal; i++) kit.drop(point, 2);
    // Let wave one's scrap throttle expire between pickups.
    kit.tick(5, point, [], () => {});
    expect(kit.openDraft()).toBeTrue();
  }

  // This seed offers Abrasion at level 3, then Rust at level 4, all in wave one.
  kit.startWave();
  collect();
  expect(kit.choose(kit.choices[0])).toBeTrue();
  for (const part of ['abrasion', 'rust'] as const) {
    collect();
    expect(kit.choices).not.toContain('grinding');
    expect(kit.choose(part)).toBeTrue();
  }
  expect(recipeStatus(kit, 'grinding')).toBe('eligible');
  collect();
  expect(kit.choose('grinding')).toBeTrue();
  expect(kit.grinding).toBeTrue();
  collect();
  expect(kit.choices).not.toContain('grinding');
});

test('pressurized Narrow reaches full rust earlier and refreshes the 1.2s ram window', () => {
  function frames(grinding: boolean, nozzle: 'narrow' | 'wide') {
    const { game, fight, unit } = lane();
    game.survivors.rank.rust = game.survivors.rank.abrasion = 1;
    game.survivors.grinding = grinding;
    game.player.nozzle = nozzle;
    for (let frame = 1; frame <= 180; frame++) {
      fight.practiceHose(STEP, { ...idle, spray: true });
      if (unit.corrosion === FULL_RUST) return { frame, unit };
    }
    throw Error('failed to saturate');
  }
  const ordinary = frames(false, 'narrow');
  const paste = frames(true, 'narrow');
  expect(paste.frame).toBeLessThan(ordinary.frame - 20);
  expect(paste.unit.rustHold).toBeCloseTo(GRIND_WINDOW + STEP);
  expect(frames(true, 'wide').frame).toBe(frames(false, 'wide').frame);
});

test.each([
  [true, FULL_RUST, 13, false, true],
  [false, FULL_RUST, 13, false, false],
  [true, FULL_RUST - 0.02, 13, false, false],
  [true, FULL_RUST, 8.5, false, false],
  [true, FULL_RUST, 5, false, false],
  [true, FULL_RUST, 13, true, false],
] as const)(
  'rust ram checks evolution %s saturation %f speed %f and cover %s',
  (paste, rust, speed, cover, killed) => {
    const { fight, game, unit } = lane();
    game.survivors.grinding = paste;
    unit.corrosion = rust;
    unit.open = false;
    const from = { x: 0.5, z: 0.5 };
    const to = { x: cover ? 0.9 : 2.2, z: 0.5 };
    if (cover) {
      // A solid tile separates the mech from a bot just beyond that tile's near edge.
      unit.x = 1.65;
      game.map.tiles[cellAt(1.5, 0.5)].solid = true;
    }
    fight.ramGlide(from, to, speed);
    expect(unit.hp <= 0).toBe(killed);
    if (killed) expect(game.events.find((e) => e.kind === 'ram')?.lethalRam).toBe(true);
  },
);

test('only one qualifying Northbank heavy drops the part; collect it in prep and fit it exactly once', () => {
  const { game, fight, unit } = lane('dozer');
  unit.hp = 0;
  fight.step(0, idle);
  expect(game.survivors.impeller).toBe('missing');
  game.wave = 7;
  fight['spawn']('dozer', { x: -0.5, z: 0.5 }, true);
  fight.enemies[0].hp = 0;
  fight.step(0, idle);
  expect(game.survivors.impeller).toBe('missing');
  for (let count = 0; count < 2; count++) {
    fight['spawn']('dozer', game.player);
    fight.enemies[0].hp = 0;
    fight.step(0, idle);
  }
  expect(game.survivors.drops.filter((item) => item.kind === 'impeller')).toHaveLength(1);
  expect(game.fitImpeller('pump')).toBe(false);
  game.step(STEP, idle);
  expect(game.survivors.impeller).toBe('carried');
  expect(game.fitImpeller('pump')).toBe(true);
  expect(game.fitImpeller('clutch')).toBe(false);
  expect(game.survivors.impeller).toBe('pump');
});

test('Booster Pump ramps up faster without raising the flow ceiling', () => {
  const before = new Game();
  const after = new Game();
  for (const game of [before, after]) {
    const { x, z } = game.map.taps[0];
    Object.assign(game.player, { x, z, water: 0 });
  }
  after.survivors.impeller = 'carried';
  expect(after.fitImpeller('pump')).toBe(true);
  before.step(1, idle);
  after.step(1, idle);
  expect(before.player.water).toBeCloseTo(60);
  expect(after.player.water).toBeCloseTo(68);
  after.step(0.25, idle);
  const refilled = after.player.water;
  after.step(0.25, idle);
  expect(after.player.water - refilled).toBeCloseTo(24);
});

test('Ram Clutch halves the first heavy momentum loss, does not repeat, and resets after walking', () => {
  const { game, fight, unit } = lane('dozer');
  game.survivors.impeller = 'clutch';
  const from = { x: 0.5, z: 0.5 };
  const to = { x: 2.2, z: 0.5 };
  expect(13 * fight.ramGlide(from, to, 13)).toBeCloseTo(11.5);
  unit.ramCooldown = 0;
  expect(13 * fight.ramGlide(from, to, 13)).toBeCloseTo(10);
  game.player.gliding = false;
  game.step(STEP, idle);
  unit.ramCooldown = 0;
  expect(13 * fight.ramGlide(from, to, 13)).toBeCloseTo(11.5);
});

test('a dash redirect cannot rearm Ram Clutch between heavy impacts in one glide', () => {
  const { game, fight, unit } = lane('dozer');
  game.phase = 'combat';
  game.timer = 20;
  game.survivors.impeller = 'clutch';
  const p = game.player;
  p.gliding = true;
  p.glideVelocity.x = 13;
  unit.x = 1.6;
  game.step(STEP, { ...idle, glide: true, x: 1 });
  expect(p.glideVelocity.x).toBeCloseTo(11.5);

  game.step(STEP, { ...idle, dash: true, x: -1 });
  for (let i = 1; i < 12; i++) game.step(STEP, idle);
  expect(p.glideVelocity.x).toBeCloseTo(-13);
  fight['spawn']('dozer', { x: p.x - 1, z: p.z });
  game.step(STEP, { ...idle, glide: true, x: -1 });
  expect(p.glideVelocity.x).toBeCloseTo(-10);
  expect(game.events.filter((e) => e.kind === 'ram')).toHaveLength(2);
});

test('a Grinding Paste dash finishes a rusted boss but cannot chain through it', () => {
  const { game, fight, unit } = lane();
  game.phase = 'combat';
  game.timer = 20;
  game.survivors.grinding = true;
  const p = game.player;
  p.gliding = true;
  p.glideVelocity.x = 10;
  Object.assign(unit, { x: 2, corrosion: FULL_RUST, open: false });
  fight['spawn']('clerk', { x: 3.5, z: 0.5 });
  game.step(STEP, { ...idle, dash: true });
  expect(game.disabled).toBe(1);
  expect(game.events.find((e) => e.kind === 'ram')?.lethalRam).toBe(true);
  expect(p.glideVelocity.x).toBe(0);
  expect(p.dashTime).toBe(0);
  expect(p.dashChain).toBe(0);
});

test('can hose a boss to full rust, release the hose and glide in for the finish with live movement', () => {
  const { game, unit } = lane('market');
  game.wave = 9;
  game.phase = 'combat';
  game.timer = 20;
  // Distance approximates hand-held Narrow usage before committing to a slide.
  Object.assign(unit, { x: 4.6, z: 0.5, cooldown: 8 });
  game.survivors.grinding = true;
  game.survivors.rank.rust = game.survivors.rank.abrasion = 1;
  for (let i = 0; i < 145 && unit.corrosion !== FULL_RUST; i++)
    game.step(STEP, { ...idle, spray: true });
  expect(unit.corrosion).toBe(FULL_RUST);
  expect(unit.hp).toBeGreaterThan(200);
  expect(game.player.hp).toBe(100);
  for (let i = 0; i < Math.ceil(GRIND_WINDOW / STEP) && unit.hp > 0; i++)
    game.step(STEP, { ...idle, glide: true, x: 1 });
  expect(unit.hp).toBeLessThanOrEqual(0);
  expect(game.disabled).toBe(1);
  expect(game.events.find((event) => event.kind === 'ram')?.lethalRam).toBe(true);
});
