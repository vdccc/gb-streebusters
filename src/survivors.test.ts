import { describe, expect, test } from 'bun:test';
import { FieldKit, isGearCard, recipeStatus, SALVAGE_CAP, type FieldCard } from './survivors';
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
  test('Turbine Bearings appear in the ordinary pool and cap at rank III', () => {
    const kit = new FieldKit(33);
    kit.startWave();
    Object.assign(kit.rank, { ring: 3, rotor: 3, gate: 3, coil: 3, magnet: 3 });
    for (const rank of [1, 2, 3]) {
      draft(kit);
      expect(kit.choose('bearings')).toBe(true);
      expect(kit.rank.bearings).toBe(rank);
      kit.tick(4.5, p, [], nohit);
    }
    draft(kit);
    expect(kit.choices).not.toContain('bearings');
    expect(kit.reroll()).toBe(true);
    expect(new Set(kit.choices).size).toBe(3);
    expect(kit.choices).not.toContain('bearings');
  });
  test('Capacitor Bank enters the ordinary pool on wave two and can only be picked once', () => {
    const kit = new FieldKit(37);
    kit.startWave();
    // Leave room for every eligible gadget so a missing or repeated offer cannot hide in the shuffle.
    Object.assign(kit.rank, {
      rotor: 3,
      ring: 3,
      gate: 3,
      coil: 3,
      magnet: 3,
      bearings: 3,
      abrasion: 1,
    });
    draft(kit);
    expect(kit.choices).not.toContain('capacitor');
    expect(kit.choose('capacitor')).toBe(false);
    expect(kit.choose('echo')).toBe(true);

    kit.endWave();
    kit.startWave();
    kit.returnJet = kit.breakaway = true;
    kit.rank.bumper = kit.rank.kickturn = 1;
    draft(kit);
    expect(kit.capacitor).toBe(false);
    expect(kit.choose('capacitor')).toBe(true);
    expect(kit.capacitor).toBe(true);
    expect(kit.capacitorCharge).toBe(0);
    draft(kit);
    expect(kit.choices).not.toContain('capacitor');
    expect(kit.reroll()).toBe(true);
    expect(kit.choices).not.toContain('capacitor');

    kit.capacitorCharge = 3;
    kit.clearDistrict();
    kit.startWave();
    expect(kit.capacitorCharge).toBe(3);
    const fresh = new FieldKit(37);
    expect(fresh.capacitor).toBe(false);
    expect(fresh.capacitorCharge).toBe(0);
  });
  test('Wake Rider requires wave four, Bearings III and a Gate; Paste needs only rank I', () => {
    const kit = new FieldKit(8);
    Object.assign(kit.rank, { bearings: 2, gate: 1, abrasion: 1, rust: 1 });
    expect(recipeStatus(kit, 'rider', 4)).toBe('locked');
    kit.rank.bearings++;
    expect(recipeStatus(kit, 'rider', 3)).toBe('locked');
    kit.rank.gate = 0;
    expect(recipeStatus(kit, 'rider', 4)).toBe('locked');
    kit.rank.gate++;
    for (let wave = 1; wave <= 4; wave++) kit.startWave();
    draft(kit);
    expect(kit.choices.slice(0, 2)).toEqual(['rider', 'grinding']);
    expect(kit.choices.some((id) => id === 'rotor' || id === 'ring')).toBe(true);
    expect(kit.choose('rider')).toBe(true);
    expect(recipeStatus(kit, 'rider', 4)).toBe('owned');
    draft(kit);
    expect(kit.choices).not.toContain('rider');
    expect(kit.choices).toContain('grinding');
    expect(kit.choices).toContain('patch');
    expect(kit.choices).toContain('echo');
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
      let crossfire = 0;
      for (let i = 0; i < 60 * 60 && passive.phase === 'combat'; i++) {
        passive.events.length = 0;
        passive.step(STEP, idle);
        fired ||= passive.survivors.beams.length > 0;
        // A Dozer can wreck its own escort even when the crew does nothing.
        for (const wreck of passive.events) {
          if (wreck.kind !== 'shutdown') continue;
          const { x, z } = wreck.at;
          if (passive.survivors.beams.some((beam) => beam.x === x && beam.z === z)) continue;
          const struck = passive.events.some((e) => e.kind === 'clack' && e.at.x === x && e.at.z === z);
          if (struck) crossfire++;
        }
        passive.openFieldDraft();
        const card = passive.survivors.choices[0];
        if (card) passive.chooseFieldCard(card);
      }
      expect(fired).toBe(true);
      expect(passive.disabled - crossfire).toBeLessThanOrEqual(6);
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

describe('extension gear', () => {
  test('held salvage is inert until released, and receipt preserves the drop coordinates', () => {
    const kit = new FieldKit(41);
    const receipts: number[] = [];
    kit.onPickup = (drop) => receipts.push(drop.origin!.x);
    kit.drop({ x: 2, z: 0 }, 2);
    const coin = kit.drops[0];
    coin.held = true;
    kit.drop(p, 16);
    kit.pickup(1, p);
    expect(receipts).toEqual([0]);
    expect(coin.pulling).toBe(false);
    coin.held = false;
    kit.pickup(STEP, p);
    expect(coin.x).toBeLessThan(2);
    expect(receipts).toEqual([0]);
    kit.pickup(1, p);
    kit.pickup(1, p);
    expect(receipts).toEqual([0, 2]);
  });

  test('an extra start for Yokai cannot unlock gear; a held hand crosses the gate intact', () => {
    const kit = new FieldKit(41);
    for (let wave = 1; wave <= 10; wave++) kit.startWave(wave);
    kit.startWave(10);
    kit.startWave(11);
    draft(kit);
    const held = kit.choices;
    expect(held.some(isGearCard)).toBe(false);
    kit.closeDraft();
    kit.startWave(12);
    kit.openDraft();
    expect(kit.choices).toBe(held);
    kit.reroll();
    const next = kit.choices.filter(isGearCard);
    expect(next).toHaveLength(1);
    kit.closeDraft();
    kit.startWave(13);
    kit.openDraft();
    kit.reroll();
    expect(kit.choices.filter(isGearCard)).toHaveLength(1);
    expect(kit.choices).not.toContain(next[0]);
  });

  test('rotation exposes every passive once and prioritizes acquired tools up to rank III', () => {
    const kit = new FieldKit(41);
    kit.startWave(11);
    kit.startWave(12);
    kit.xp = 5000;
    kit.pickup(0, p);
    let offers = 0;
    const pending = new Map<FieldCard, number>();
    while (offers < 22 && kit.pending) {
      kit.openDraft();
      const slots = kit.choices.filter(isGearCard);
      expect(slots.length).toBeLessThanOrEqual(1);
      const id = slots[0];
      if (!id) {
        kit.choose(kit.choices[0]);
        continue;
      }
      if (offers % 2 && pending.size) expect(pending.has(id)).toBe(true);
      if (pending.has(id)) pending.delete(id);
      expect(kit.choose(id)).toBe(true);
      if (kit.gear[id]! < kit.gearLimit(id)) pending.set(id, offers);
      offers++;
    }
    expect(Object.keys(kit.gear)).toHaveLength(14);
    for (const id of ['G11', 'G12', 'G13', 'G14'] as const) expect(kit.gear[id]).toBe(3);
    kit.openDraft();
    expect(kit.choices.some(isGearCard)).toBe(false);
  });

  for (const group of [
    ['wing', 'G15', 'G16'],
    ['G17', 'G18'],
  ] as const) {
    for (const selected of group) {
      test(`${selected} is obtainable from wave one and permanently excludes its siblings`, () => {
        const kit = new FieldKit(41);
        kit.startWave(1);
        kit.xp = 12000;
        kit.pickup(0, p);
        const cart = selected === 'G17' || selected === 'G18';
        const base = cart ? 'G11' : 'rotor';
        const parts: FieldCard[] = cart ? ['bearings', 'coil'] : ['magnet', 'gate', 'coil'];
        for (let wave = 2; wave <= 12; wave++) kit.startWave(wave);
        for (let i = 0; i < 50; i++) {
          if (kit.cardRank(base) === 3 && parts.every((id) => kit.cardRank(id))) break;
          kit.openDraft();
          const pick =
            kit.choices.find((id) => id === base || parts.includes(id)) ??
            kit.choices.find((id) => id === 'patch' || id === 'flush' || id === 'voucher') ??
            kit.choices.find((id) => id !== 'wing')!;
          expect(kit.choose(pick)).toBe(true);
        }
        expect(kit.cardRank(base)).toBe(3);
        for (const id of parts) expect(kit.cardRank(id)).toBeGreaterThan(0);
        if (selected !== 'wing') expect(recipeStatus(kit, selected, 13)).toBe('locked');
        kit.startWave(selected === 'wing' ? 13 : 14);
        for (let i = 0; i < 6; i++) {
          kit.openDraft();
          if (kit.choose(selected)) break;
          kit.choose(kit.choices.find((id) => !group.some((sibling) => sibling === id))!);
        }
        expect(kit.cardRank(selected)).toBe(1);
        expect(kit.cardRank(base)).toBe(3);
        expect(kit.waspDisabled).toBe(selected === 'G15' || selected === 'G16');
        kit.startWave(15);
        kit.openDraft();
        for (const id of group) {
          expect(recipeStatus(kit, id, 15)).toBe(id === selected ? 'owned' : 'excluded');
          expect(kit.choices).not.toContain(id);
        }
      });
    }
  }
});
