import { describe, expect, test } from 'bun:test';
import { FieldKit, SALVAGE_CAP } from './survivors';
import { Game, STEP } from './game';
import { idle } from '../scripts/qa-drive';
const p = { x: 0, z: 0 };
const nohit = () => {};
function draft(kit: FieldKit) {
  for (let i = 0; i < 5; i++) kit.drop(p, 2);
  kit.tick(1 / 60, p, [], nohit);
}
describe('field salvage and evolving gear', () => {
  test('salvage waits on the street until collected; the draft stream is independent and repeatable', () => {
    const a = new Game(true, 19),
      b = new Game(true, 19);
    for (let i = 0; i < 100; i++) a.random();
    for (const g of [a, b]) {
      for (let i = 0; i < 5; i++) g.wreck({ x: 9, z: 0 }, 2);
      g.survivors.tick(STEP, p, [], nohit);
      expect(g.survivors.xp).toBe(0);
      g.survivors.tick(STEP, { x: 9, z: 0 }, [], nohit);
      expect(new Set(g.survivors.choices).size).toBe(3);
    }
    expect(a.survivors.choices).toEqual(b.survivors.choices);
    const old = [...a.survivors.choices];
    expect(a.survivors.reroll()).toBe(true);
    expect(a.survivors.choices.every((x) => !old.includes(x))).toBe(true);
    expect(a.survivors.reroll()).toBe(false);
    expect(a.survivors.choose('surge')).toBe(false);
    expect(a.survivors.choose(a.survivors.choices[0])).toBe(true);
    a.survivors.startWave();
    expect(a.survivors.rerolls).toBe(1);
  });
  test('a draft pauses the live clock, and selecting exactly one card resumes the same shift', () => {
    const game = new Game(true, 1);
    game.skip();
    for (let i = 0; i < 5; i++) game.wreck(game.player, 2);
    game.step(STEP, idle);
    expect(game.survivors.choices.length).toBe(3);
    const before = game.timer,
      x = game.player.x;
    game.step(STEP, { ...idle, x: 1 });
    expect(game.timer).toBe(before);
    expect(game.player.x).toBe(x);
    const card = game.survivors.choices[0];
    expect(game.chooseFieldCard(card)).toBe(true);
    expect(game.chooseFieldCard(card)).toBe(false);
    game.step(STEP, idle);
    expect(game.timer).toBeLessThan(before);
  });
  test('bonus magnets pull distant drops; an elite cache preserves overflow XP for subsequent drafts', () => {
    const kit = new FieldKit(14);
    for (let i = 0; i < 16; i++) kit.drop({ x: 9, z: 0 }, 2);
    kit.drop(p, 2);
    expect(kit.drops.at(-1)?.kind).toBe('magnet');
    kit.tick(0.02, p, [], nohit);
    expect(kit.drops.every((d) => d.pulling)).toBe(true);
    kit.clearDistrict();
    kit.drop(p, 18);
    expect(kit.drops[0].kind).toBe('cache');
    kit.tick(0.01, p, [], nohit);
    expect(kit.level).toBe(2);
    expect(kit.xp).toBe(8);
    kit.choose(kit.choices[0]);
    expect(kit.level).toBe(3);
    expect(kit.choices.length).toBe(3);
  });
  test('cash value is conserved at the hard pickup cap', () => {
    const kit = new FieldKit(15);
    for (let i = 0; i < SALVAGE_CAP * 3; i++) kit.drop({ x: i % 15, z: i % 10 }, 2);
    expect(kit.drops.length).toBe(SALVAGE_CAP);
    expect(kit.drops.reduce((sum, d) => sum + d.value, 0)).toBe(SALVAGE_CAP * 3);
  });
  test('pairing a max drone with a coil unlocks a three-target evolution rather than duplicate hits', () => {
    const kit = new FieldKit(6);
    kit.rank.rotor = 3;
    kit.rank.coil = 1;
    draft(kit);
    expect(kit.choices).toContain('wing');
    kit.choose('wing');
    const enemies = [1, 3, 4, 8].map((x) => ({ x, z: 0, hp: 100 }));
    kit.tick(0.3, p, enemies, (e, n) => (e.hp -= n));
    expect(enemies.map((e) => e.hp)).toEqual([84, 84, 84, 100]);
    expect(kit.beams.length).toBe(3);
  });
  test('Gutter Surge produces a delayed outer ring, respects prerequisites and ignores downed units', () => {
    const kit = new FieldKit(8);
    kit.rank.ring = 3;
    draft(kit);
    expect(kit.choices).not.toContain('surge');
    kit.choose(kit.choices[0]);
    kit.rank.gate = 1;
    for (let i = 0; i < 8; i++) kit.drop(p, 2);
    kit.tick(0.3, p, [], nohit);
    expect(kit.choices).toContain('surge');
    kit.choose('surge');
    const enemies = [
      { x: 1, z: 0, hp: 100 },
      { x: 4, z: 0, hp: 100 },
      { x: 1, z: 0, hp: 0 },
    ];
    kit.tick(0.3, p, enemies, (e, n) => (e.hp -= n));
    expect(enemies[0].hp).toBeLessThan(100);
    expect(enemies[1].hp).toBe(100);
    kit.tick(0.4, p, enemies, (e, n) => (e.hp -= n));
    expect(enemies[1].hp).toBeLessThan(100);
    expect(enemies[2].hp).toBe(0);
  });
});
