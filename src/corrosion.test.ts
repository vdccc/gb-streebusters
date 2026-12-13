import { expect, test } from 'bun:test';
import { idle } from '../scripts/qa-drive';
import { rustStrength } from './corrosion';
import { Fight } from './fight';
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

test.each(['permit', 'fund', 'market'] as const)('Rust Injector scales only the %s drive', (kind) => {
  const plain = lane(kind, 0);
  const rust = lane(kind, 1);
  for (let i = 0; i < 110; i++) {
    plain.fight.step(STEP, spray);
    rust.fight.step(STEP, spray);
    if (i === 41) expect(rust.unit.x).toBe(plain.unit.x);
  }
  expect(rust.unit.hp).toBe(plain.unit.hp);
  expect(rust.unit.vx).toBeCloseTo(plain.unit.vx, 8);
  expect(rust.unit.travelX).toBeCloseTo(plain.unit.travelX! * 0.64, 8);
  expect(rust.unit.travelX!).toBeGreaterThan(0);
  expect(rust.unit.x).toBeLessThan(plain.unit.x);
  for (let i = 0; i < 30; i++) rust.fight.step(STEP, idle);
  expect(rustStrength(rust.unit.corrosion)).toBeCloseTo(1);
  for (let i = 0; i < 30; i++) rust.fight.step(STEP, idle);
  expect(rustStrength(rust.unit.corrosion)).toBeCloseTo(0.5, 1);
  for (let i = 0; i < 76; i++) rust.fight.step(STEP, idle);
  expect(rust.unit.corrosion).toBe(0);
  rust.fight.clear();
  rust.fight['spawn'](kind, rust.unit);
  expect(rust.fight.enemies[0].corrosion).toBeUndefined();
});

test.each(['clerk', 'courier', 'sludge'] as const)('focused spray kills %s before the slow', (kind) => {
  const plain = lane(kind, 0);
  const rust = lane(kind, 1);
  for (let i = 0; i < 60 && plain.fight.enemies.length; i++) {
    for (const { fight } of [plain, rust]) fight.step(STEP, spray);
    expect(rust.unit.hp).toBe(plain.unit.hp);
    expect(rust.unit.x).toBe(plain.unit.x);
  }
  expect(rust.fight.enemies).toHaveLength(0);
  expect(rustStrength(rust.unit.corrosion)).toBe(0);
});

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
  game.player.burstCharge = 1;
  fight.step(STEP, { ...idle, releaseBurst: true });
  expect(unit.wet).toBeGreaterThan(0);
  expect(unit.corrosion).toBeUndefined();
});

test('third pick offers the passive once, with room in a full cockpit and no repeat ranks', () => {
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
  Object.assign(kit.rank, { rotor: 1, ring: 1, gate: 1, coil: 1, magnet: 1 });
  expect(equippedGadgets(game).map((g) => g.id)).toEqual(['rotor', 'ring', 'rust', 'gate']);
  expect(game.openFieldDraft()).toBe(true);
  expect(kit.choices).not.toContain('rust');
  expect(kit.reroll()).toBe(true);
  expect(kit.choices).not.toContain('rust');
  expect(new Game().survivors.rank.rust).toBe(0);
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
