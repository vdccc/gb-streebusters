import { describe, expect, test } from 'bun:test';
import { FieldKit, SALVAGE_CAP } from './survivors';
import { Game, STEP } from './game';
import { defenseInput, idle } from '../scripts/qa-drive';
const p = { x: 0, z: 0 };
const nohit = () => {};
function draft(kit: FieldKit) {
  for (let i = kit.xp; i < kit.goal; i++) kit.drop(p, 2);
  kit.tick(1 / 60, p, [], nohit);
  expect(kit.openDraft()).toBe(true);
}
describe('field salvage and evolving gear', () => {
  test('salvage waits on the street until collected; the draft stream is independent and repeatable', () => {
    const a = new Game(true, 19),
      b = new Game(true, 19);
    for (let i = 0; i < 100; i++) a.random();
    for (const g of [a, b]) {
      for (let i = 0; i < g.survivors.goal; i++) g.wreck({ x: 9, z: 0 }, 2);
      g.survivors.tick(STEP, p, [], nohit);
      expect(g.survivors.xp).toBe(0);
      g.survivors.tick(STEP, { x: 9, z: 0 }, [], nohit);
      expect(g.openFieldDraft()).toBe(true);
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
  test('only an explicit draft pauses the live clock; one card resumes the same shift', () => {
    const game = new Game(true, 1);
    game.skip();
    for (let i = 0; i < game.survivors.goal; i++) game.wreck(game.player, 2);
    const start = game.timer;
    game.events.length = 0;
    expect(game.openFieldDraft()).toBe(false);
    game.step(STEP, { ...idle, spray: true });
    expect(game.survivors.pending).toBe(1);
    expect(game.survivors.choices).toHaveLength(0);
    expect(game.events.some((event) => event.kind === 'upgrade')).toBe(false);
    expect(game.player.spraying).toBe(true);
    expect(game.timer).toBeLessThan(start);
    expect(game.survivors.reroll()).toBe(false);
    expect(game.openFieldDraft()).toBe(true);
    expect(game.openFieldDraft()).toBe(false);
    expect(game.survivors.pending).toBe(1);
    expect(game.survivors.choices.length).toBe(3);
    const before = game.timer,
      x = game.player.x;
    game.step(STEP, { ...idle, x: 1 });
    expect(game.timer).toBe(before);
    expect(game.player.x).toBe(x);
    const card = game.survivors.choices[0];
    expect(game.chooseFieldCard(card)).toBe(true);
    expect(game.chooseFieldCard(card)).toBe(false);
    expect(game.survivors.pending).toBe(0);
    expect(game.closeFieldDraft()).toBe(false);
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
    expect(kit.xp).toBe(5);
    expect(kit.openDraft()).toBe(true);
    kit.choose(kit.choices[0]);
    expect(kit.level).toBe(2);
    expect(kit.choices.length).toBe(0);
    expect(kit.goal).toBe(10);
    draft(kit);
    expect(kit.level).toBe(3);
    expect(kit.choices).toContain('patch');
  });
  test('the first pick requires eight salvage, and wave one banks overflow between picks', () => {
    const kit = new FieldKit(14);
    kit.startWave();
    for (let i = 0; i < 7; i++) kit.drop(p, 2);
    kit.tick(STEP, p, [], nohit);
    expect(kit.xp).toBe(7);
    expect(kit.choices).toHaveLength(0);
    for (let i = 0; i < 11; i++) kit.drop(p, 2);
    kit.tick(STEP, p, [], nohit);
    expect(kit.level).toBe(2);
    expect(kit.xp).toBe(10);
    expect(kit.pending).toBe(1);
    expect(kit.choices).toHaveLength(0);
    kit.tick(4.49, p, [], nohit);
    expect(kit.xp).toBe(10);
    expect(kit.choices).toHaveLength(0);
    kit.tick(0.01, p, [], nohit);
    expect(kit.level).toBe(3);
    expect(kit.pending).toBe(2);
    expect(kit.choices).toHaveLength(0);
    expect(kit.xp).toBe(0);
  });
  test('wave two credits banked XP at the original thresholds and spends one queued level at a time', () => {
    const kit = new FieldKit(14);
    kit.startWave();
    for (let i = 0; i < 33; i++) kit.drop(p, 2);
    kit.tick(STEP, p, [], nohit);
    expect(kit.level).toBe(2);
    expect(kit.pending).toBe(1);
    expect(kit.xp).toBe(25);
    kit.endWave();
    kit.startWave();
    expect(kit.level).toBe(4);
    expect(kit.goal).toBe(20);
    expect(kit.xp).toBe(0);
    for (const reward of [2, 3, 4]) {
      expect(kit.pending).toBe(5 - reward);
      expect(kit.choices).toHaveLength(0);
      expect(kit.openDraft()).toBe(true);
      expect(kit.draftLevel).toBe(reward);
      if (reward === 2) expect(kit.choices.some((c) => c === 'rotor' || c === 'ring')).toBe(true);
      if (reward === 3) expect(kit.choices).toContain('patch');
      expect(kit.choose(kit.choices[0])).toBe(true);
    }
    expect(kit.pending).toBe(0);
    expect(kit.openDraft()).toBe(false);
  });
  test('a deferred redraw survives the district change and shares the next reroll with combat', () => {
    const game = new Game(true);
    game.skip();
    game.survivors.xp = 8 + 10;
    game.step(STEP, idle);
    expect(game.openFieldDraft()).toBe(true);
    expect(game.survivors.reroll()).toBe(true);
    const held = [...game.survivors.choices];
    expect(game.closeFieldDraft()).toBe(true);
    expect(game.survivors.reroll()).toBe(false);
    expect(game.chooseFieldCard(held[0])).toBe(false);
    expect(game.survivors.pending).toBe(1);
    for (let wave = 1; wave <= 3; wave++) {
      game.skip();
      game.timer = STEP;
      game.step(STEP, idle);
      expect(game.phase).toBe('upgrade');
      expect(game.openFieldDraft()).toBe(false);
      expect(game.buyUpgrade(game.choices[0])).toBe(true);
      expect(game.survivors.pending).toBe(2);
      expect(game.survivors.draftLevel).toBe(2);
    }
    expect(game.map.district).toBe('europe');
    expect(game.survivors.pending).toBe(2);
    expect(game.openFieldDraft()).toBe(true);
    expect(game.survivors.choices).toEqual(held);
    const prep = game.timer;
    game.skip();
    game.select('sprinkler');
    game.step(STEP, idle);
    expect(game.phase).toBe('prep');
    expect(game.build).toBeNull();
    expect(game.timer).toBe(prep);
    expect(game.survivors.reroll()).toBe(true);
    const redrawn = [...game.survivors.choices];
    expect(game.closeFieldDraft()).toBe(true);
    game.skip();
    expect(game.openFieldDraft()).toBe(true);
    expect(game.survivors.choices).toEqual(redrawn);
    expect(game.survivors.reroll()).toBe(false);
    expect(game.chooseFieldCard(redrawn[0])).toBe(true);
    expect(game.survivors.pending).toBe(1);
    expect(game.survivors.draftLevel).toBe(3);
  });
  test('a banked pick cannot be spent after defeat or carried into a new run', () => {
    const game = new Game(true);
    game.skip();
    game.survivors.xp = game.survivors.goal;
    game.step(STEP, idle);
    game.player.hp = 0;
    expect(game.openFieldDraft()).toBe(false);
    game.step(STEP, idle);
    expect(game.phase).toBe('defeat');
    expect(game.openFieldDraft()).toBe(false);
    expect(game.chooseFieldCard('patch')).toBe(false);
    expect(new Game(true).survivors.pending).toBe(0);
  });
  test('cash value is conserved at the hard pickup cap', () => {
    const kit = new FieldKit(15);
    for (let i = 0; i < SALVAGE_CAP * 3; i++) kit.drop({ x: i % 15, z: i % 10 }, 2);
    expect(kit.drops.length).toBe(SALVAGE_CAP);
    expect(kit.drops.reduce((sum, d) => sum + d.value, 0)).toBe(SALVAGE_CAP * 3);
  });
  test('Wasp Fleet requires the parts and fourth wave, then adds a weaker secondary target', () => {
    const kit = new FieldKit(6);
    kit.rank.rotor = 3;
    kit.rank.coil = 1;
    for (let i = 0; i < 3; i++) kit.startWave();
    draft(kit);
    expect(kit.level).toBe(2);
    expect(kit.choices).not.toContain('wing');
    kit.choose(kit.choices[0]);
    kit.startWave();
    draft(kit);
    expect(kit.choices).toContain('wing');
    kit.choose('wing');
    kit.rank.ring = 0; // Isolate the two Wasp hits from earlier draft choices.
    const enemies = [1, 3, 4, 8].map((x) => ({ x, z: 0, hp: 100 }));
    kit.tick(0.3, p, enemies, (e, n) => (e.hp -= n));
    expect(enemies[0].hp).toBeCloseTo(100 - 8 * (1 + kit.rank.gate * 0.12));
    expect(enemies[1].hp).toBeCloseTo(100 - 4 * (1 + kit.rank.gate * 0.12));
    expect(enemies.slice(2).map((e) => e.hp)).toEqual([100, 100]);
    expect(kit.beams.length).toBe(2);
  });
  test('even a fully equipped Wasp Fleet is short-range, throttled support', () => {
    const kit = new FieldKit(19);
    Object.assign(kit.rank, { rotor: 3, coil: 3, gate: 3 });
    kit.wing = true;
    const enemies = [1, 2, 6].map((x) => ({ x, z: 0, hp: 1000 }));
    let damage = 0;
    for (let i = 0; i < 60 * 15; i++) {
      kit.tick(STEP, p, enemies, (target, hit) => {
        target.hp -= hit;
        damage += hit;
      });
    }
    expect(enemies[2].hp).toBe(1000);
    expect(damage / 15).toBeGreaterThan(10);
    expect(damage / 15).toBeLessThan(15);
  });
  test('even a pre-equipped rank III wasp cannot clear the opening calls without the hose', () => {
    for (const [seed, wave] of [
      [6, 1],
      [19, 2],
      [29, 1],
    ]) {
      const prepared = () => {
        const game = new Game(false, seed, true);
        game.wave = wave;
        game.skip();
        Object.assign(game.survivors.rank, { rotor: 3, coil: 1 });
        return game;
      };
      const passive = prepared();
      let fired = false;
      for (let i = 0; i < 60 * 60 && passive.phase === 'combat'; i++) {
        passive.step(STEP, idle);
        fired ||= passive.survivors.beams.length > 0;
        passive.openFieldDraft();
        const card = passive.survivors.choices[0];
        if (card) passive.chooseFieldCard(card);
      }
      expect(fired).toBe(true);
      expect(passive.disabled).toBeLessThanOrEqual(6);
      expect(passive.enemies.some((enemy) => enemy.hp > 0) || passive.completed === 0).toBe(true);
      const active = prepared();
      for (let i = 0; i < 60 * 60 && active.phase === 'combat'; i++) {
        active.step(STEP, defenseInput(active));
      }
      expect(active.disabled).toBeGreaterThan(passive.disabled * 4);
    }
  });
  test('Gutter Surge reaches the outskirts with a delayed weaker echo rather than double-hitting', () => {
    const kit = new FieldKit(8);
    kit.rank.ring = 3;
    for (let i = 0; i < 4; i++) kit.startWave();
    draft(kit);
    expect(kit.choices).not.toContain('surge');
    kit.choose(kit.choices[0]);
    kit.rank.gate = 1;
    draft(kit);
    expect(kit.choices).toContain('surge');
    kit.choose('surge');
    kit.rank.rotor = 0; // Isolate the Bell from earlier draft choices.
    const enemies = [
      { x: 1, z: 0, hp: 100 },
      { x: 4, z: 0, hp: 100 },
      { x: 4, z: 0, hp: 0 },
    ];
    kit.tick(0.3, p, enemies, (e, n) => (e.hp -= n));
    const innerHp = enemies[0].hp;
    expect(innerHp).toBeLessThan(100);
    expect(enemies[1].hp).toBe(100);
    kit.tick(0.4, p, enemies, (e, n) => (e.hp -= n));
    expect(enemies[0].hp).toBe(innerHp);
    expect(100 - enemies[1].hp).toBeCloseTo((100 - innerHp) / 2);
    expect(enemies[2].hp).toBe(0);
  });
  test('a maxed Gutter Surge damages a crowd but cannot hold a call without the hose', () => {
    const game = new Game(false, 19, true);
    game.wave = 4;
    game.skip();
    game.survivors.surge = true;
    Object.assign(game.survivors.rank, { ring: 3, gate: 3, coil: 3 });
    for (let i = 0; i < 60 * 60 && game.phase === 'combat'; i++) {
      game.step(STEP, idle);
      game.openFieldDraft();
      const card = game.survivors.choices[0];
      if (card) game.chooseFieldCard(card);
    }
    expect(game.disabled).toBeGreaterThan(10);
    expect(game.completed).toBe(0);
  });
});
