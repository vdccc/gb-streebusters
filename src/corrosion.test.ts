import { expect, test } from 'bun:test';
import { idle } from '../scripts/qa-drive';
import { FULL_RUST, RUST_STUN, rustStrength } from './corrosion';
import { Fight } from './fight';
import { HOSE_SPEED, JET_SPEED } from './flight';
import { equippedGadgets } from './gadgets';
import { Game, STEP } from './game';
import type { EnemyKind } from './model';

const spray = { ...idle, spray: true };

function lane(kind: EnemyKind, rust: number, cooldown = 5) {
  const game = new Game(false, 23);
  const fight = new Fight(game);
  Object.assign(game.player, { x: 0.5, z: -0.5, aim: { x: -7, z: -0.5 }, nozzle: 'narrow' });
  fight['spawn'](kind, { x: -5.5, z: -0.5 });
  const unit = fight.enemies[0];
  unit.cooldown = cooldown;
  game.survivors.rank.rust = rust;
  return { game, fight, unit };
}

// Slower hulls meet the same packets on different ticks. Compare the total
// impulse before drag, then start the rust hold at the final impact.
function drive(kind: EnemyKind, rank: number) {
  const { unit, fight } = lane(kind, rank);
  const travel = Math.ceil(6 / (HOSE_SPEED * STEP));
  let push = 0;
  let dryTicks = 0;
  let onsetX = 0;
  let releaseHp = 0;
  let wetDrive = 0;

  for (let tick = 0; tick < 110 + travel; tick++) {
    const { hp, vx } = unit;
    fight.step(STEP, tick < 110 ? spray : idle);
    push += unit.vx / (1 - 6 * STEP) - vx;
    dryTicks = unit.hp < hp ? 0 : dryTicks + 1;
    if (!dryTicks) wetDrive = unit.travelX!;
    if (tick === 41) onsetX = unit.x;
    if (tick === 109) releaseHp = unit.hp;
  }
  expect(unit.hp).toBeLessThan(releaseHp);
  return { unit, fight, push, dryTicks, onsetX, wetDrive };
}

test.each(['permit', 'fund', 'market'] as const)('Rust Injector scales only the %s drive', (kind) => {
  const plain = drive(kind, 0);
  const rust = drive(kind, 1);
  expect(rust.onsetX).toBe(plain.onsetX);
  expect(rust.unit.hp).toBe(plain.unit.hp);
  expect(rust.push).toBeCloseTo(plain.push, 8);
  expect(rust.wetDrive).toBeCloseTo(plain.wetDrive * 0.64, 8);
  expect(rust.wetDrive).toBeGreaterThan(0);
  expect(rust.unit.x).toBeLessThan(plain.unit.x);
  for (let i = rust.dryTicks; i < 30; i++) rust.fight.step(STEP, idle);
  expect(rustStrength(rust.unit.corrosion)).toBeCloseTo(1);
  for (let i = 0; i < 30; i++) rust.fight.step(STEP, idle);
  expect(rustStrength(rust.unit.corrosion)).toBeCloseTo(0.5, 1);
  for (let i = 0; i < 76; i++) rust.fight.step(STEP, idle);
  expect(rust.unit.corrosion).toBe(0);
  rust.fight.clear();
  rust.fight['spawn'](kind, rust.unit);
  expect(rust.fight.enemies[0].corrosion).toBeUndefined();
});

test.each(['clerk', 'courier', 'sludge'] as const)(
  'focused spray kills %s with matched damage until corrosion slows',
  (kind) => {
    const plain = lane(kind, 0);
    const rust = lane(kind, 1);
    for (let i = 0; i < 240 && plain.fight.enemies.length; i++) {
      for (const { fight } of [plain, rust]) fight.step(STEP, spray);
      expect(rust.unit.hp).toBe(plain.unit.hp);
      if (rustStrength(rust.unit.corrosion) === 0) expect(rust.unit.x).toBe(plain.unit.x);
    }
    expect(plain.fight.enemies).toHaveLength(0);
    expect(rust.fight.enemies).toHaveLength(0);
  },
);

test('same telegraph and strike timing through buildup; Pulse, Counterjet and side hits never apply it', () => {
  const plain = lane('fund', 0, 0);
  const rust = lane('fund', 1, 0);
  let warned = false;
  for (let i = 0; i < 100; i++) {
    for (const { fight } of [plain, rust]) fight.step(STEP, spray);
    expect(rust.unit.windup).toBe(plain.unit.windup);
    if (rust.unit.windup) warned = true;
    if (warned && !rust.unit.windup) break;
  }
  expect(warned).toBe(true);
  expect(rust.unit.windup).toBe(0);
  expect(rustStrength(rust.unit.corrosion)).toBeGreaterThan(0);
  expect(rust.game.player.hp).toBeLessThan(100);
  expect(rust.game.player.hp).toBe(plain.game.player.hp);

  const { game, fight, unit } = lane('fund', 1);
  unit.x = -1.5;
  fight.sideHit(unit, 1);
  fight.step(STEP, { ...idle, pulse: true });
  const beforeJet = unit.hp;
  fight.step(STEP, { ...idle, burst: true });
  expect(unit.hp).toBe(beforeJet);
  const arrival = Math.ceil(Math.abs(unit.x - game.player.x) / (JET_SPEED * STEP));
  for (let tick = 1; tick < arrival; tick++) fight.practiceHose(STEP, idle);
  expect(unit.hp).toBeLessThan(beforeJet);
  expect(unit.soak).toBeGreaterThan(0);
  expect(unit.corrosion).toBeUndefined();
});

test('third pick offers Rust I, with cockpit priority and no early repeat ranks', () => {
  const game = new Game(false, 19);
  const kit = game.survivors;
  kit.startWave();
  kit.xp = 120;
  game.step(STEP, idle);
  for (const level of [2, 3, 4]) {
    expect(game.openFieldDraft()).toBe(true);
    expect(kit.draftLevel).toBe(level);
    if (level === 3) expect(kit.choices).toContain('patch');
    expect(game.chooseFieldCard(level === 4 ? 'rust' : kit.choices[0])).toBe(true);
  }
  Object.assign(kit.rank, { rotor: 1, ring: 1, gate: 1, coil: 1, magnet: 1, bumper: 0 });
  expect(equippedGadgets(game).map((g) => g.id)).toEqual([
    ...(kit.breakaway ? ['breakaway' as const] : []),
    ...(kit.capacitor ? ['capacitor' as const] : []),
    'rotor',
    'ring',
    'rust',
    'gate',
    'coil',
    'magnet',
  ]);
  expect(game.openFieldDraft()).toBe(true);
  expect(kit.choices).not.toContain('rust');
  expect(kit.reroll()).toBe(true);
  expect(kit.choices).not.toContain('rust');
  expect(new Game().survivors.rank.rust).toBe(0);
});

test.each([
  [2, 0.58],
  [3, 0.52],
] as const)('Rust %i slows only drive at saturation, never stunning', (rank, ratio) => {
  const plain = drive('market', 0);
  const rust = drive('market', rank);
  expect(rust.unit.hp).toBe(plain.unit.hp);
  expect(rust.wetDrive).toBeCloseTo(plain.wetDrive * ratio, 8);
  expect(rust.unit.stun).toBeUndefined();
});

test('rank IV stuns for half a second at saturation, and only rearms when fully dry', () => {
  const { unit, fight } = lane('market', 4, 50);
  unit.hp = 1500;
  const tick = (input: typeof spray) => {
    unit.x = -5.5;
    fight.step(STEP, input);
  };
  for (let i = 0; i < 120 && (unit.corrosion ?? 0) < FULL_RUST - 2 * STEP; i++) {
    tick(spray);
    expect(unit.stun).toBeUndefined();
  }
  for (let i = 0; i < 6 && !unit.stun; i++) tick(spray);
  expect(unit.stun).toBeGreaterThan(0);
  expect(unit.corrosion).toBeCloseTo(FULL_RUST);
  const heldCooldown = unit.cooldown;
  let frames = 1;
  while (unit.stun) {
    expect(unit.travelX).toBe(0);
    expect(unit.cooldown).toBe(heldCooldown);
    tick(spray);
    frames++;
  }
  expect(frames).toBe(Math.round(RUST_STUN / STEP));
  for (let i = 0; i < 75; i++) {
    tick(spray);
    expect(unit.stun).toBe(0);
  }
  expect(unit.travelX!).toBeGreaterThan(0);
  expect(unit.cooldown).toBeLessThan(heldCooldown);
  // A partial break lets some corrosion fade; that does not rearm the stun.
  for (let i = 0; i < 50; i++) tick(idle);
  expect(unit.corrosion!).toBeLessThan(FULL_RUST);
  expect(unit.corrosion!).toBeGreaterThan(0);
  for (let i = 0; i < 100; i++) {
    tick(spray);
    expect(unit.stun).toBe(0);
  }
  for (let i = 0; i < 140; i++) tick(idle);
  expect(unit.corrosion).toBe(0);
  for (let i = 0; i < 135 && !unit.stun; i++) tick(spray);
  expect(unit.stun).toBeGreaterThan(0);
});

test('the rank IV stun pauses a committed windup and then lets it resume', () => {
  const { game, unit, fight } = lane('market', 4, 50);
  unit.hp = 1500;
  for (let i = 0; i < 90; i++) fight.step(STEP, spray);
  expect(unit.stun).toBeUndefined();
  const target = { type: 'area' } as const;
  fight['startWindup'](unit, game.player, target);
  for (let i = 0; i < 40 && !unit.stun; i++) fight.step(STEP, spray);
  expect(unit.stun).toBeGreaterThan(0);
  const pausedAt = unit.windup;
  expect(pausedAt).toBeGreaterThan(0);
  expect(unit.target).toBe(target);
  while (unit.stun) {
    fight.step(STEP, idle);
    expect(unit.windup).toBe(pausedAt);
    expect(unit.target).toBe(target);
  }
  fight.step(STEP, idle);
  expect(unit.windup).toBeCloseTo(pausedAt - STEP);
  expect(unit.target).toBe(target);
});

test('stun pauses both stages of a Roller charge; rust slows only the drive', () => {
  const { game, unit, fight } = lane('dozer', 1, 0);
  unit.roller = true;
  fight.step(STEP, idle);
  game.player.z += 2;
  const tick = (frames: number) => {
    for (let i = 0; i < frames; i++) fight.step(STEP, idle);
  };
  unit.stun = RUST_STUN;
  tick(30);
  expect(unit.windup).toBeCloseTo(0.75);
  Object.assign(unit, { corrosion: FULL_RUST, rustHold: 2 });
  tick(46);
  expect(unit.windup).toBe(0);
  const x = unit.x;
  tick(10);
  expect(unit.x - x).toBeCloseTo(12 * STEP * 10 * 0.64);

  const stopped = unit.x;
  const left = unit.roll!.left;
  unit.stun = RUST_STUN;
  tick(30);
  expect(unit.x).toBe(stopped);
  expect(unit.roll!.left).toBe(left);
  tick(1);
  expect(unit.x - stopped).toBeCloseTo(12 * STEP * 0.64);
});

test('banked Rust upgrades follow queued KIT levels and stop at IV', () => {
  const game = new Game(true);
  const kit = game.survivors;
  kit.startWave();
  kit.xp = 1000;
  game.step(STEP, idle);
  const pick = (rust: boolean) => {
    expect(game.openFieldDraft()).toBe(true);
    expect(kit.choices).toHaveLength(3);
    const card = rust ? 'rust' : kit.choices.find((offer) => offer !== 'rust')!;
    if (rust) expect(kit.choices).toContain('rust');
    else expect(kit.choices).not.toContain('rust');
    expect(game.chooseFieldCard(card)).toBe(true);
  };
  pick(false); // KIT 2 can still reserve Echo.
  pick(false); // KIT 3 still has its guaranteed supply.
  pick(true); // KIT 4, Rust I.
  pick(false); // KIT 5 still too early.
  pick(true); // KIT 6, Rust II.
  expect(game.openFieldDraft()).toBe(true);
  const old = [...kit.choices];
  expect(old).not.toContain('rust');
  expect(game.closeFieldDraft()).toBe(true);
  kit.startWave();
  expect(game.openFieldDraft()).toBe(true);
  expect(kit.choices).toEqual(old);
  expect(game.chooseFieldCard(old[0])).toBe(true);
  pick(true); // KIT 8, Rust III.
  pick(false);
  pick(true); // KIT 10, Rust IV.
  expect(kit.rank.rust).toBe(4);
  expect(equippedGadgets(game).find((card) => card.id === 'rust')?.rank).toBe(4);
  while (kit.pending) pick(false);
});

test('a barricade still blocks the spray without corroding or leaking rust to the boss', () => {
  const { game, fight, unit } = lane('market', 1);
  game.select('barrier');
  expect(game.place({ x: -2.5, z: -0.5 })).toBe(true);
  const barrier = game.deployables[0];
  for (let i = 0; i < 120; i++) fight.practiceHose(STEP, spray);
  expect(barrier.hp).toBe(barrier.capacity);
  expect(unit.hp).toBe(unit.capacity);
  expect(unit.corrosion).toBeUndefined();
});

test('overlapping jets deliver one dose per tick, never one per lane', () => {
  const { game, fight, unit } = lane('market', 1);
  game.player.nozzle = 'wide';
  unit.x = -1;
  for (let i = 0; i < 30; i++) fight.practiceHose(STEP, spray);
  expect(game.player.streamLanes).toHaveLength(5);
  expect(unit.corrosion).toBeCloseTo(0.5);
  expect(rustStrength(unit.corrosion)).toBe(0);
});
