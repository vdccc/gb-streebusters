import { expect, test } from 'bun:test';
import { idle } from '../scripts/qa-drive';
import { PULSE_RADIUS } from './fight';
import { equippedGadgets } from './gadgets';
import { Game, STEP } from './game';
import type { EnemyKind } from './model';

const aim = { x: -7.5, z: -0.5 };
function district(wave = 9, rank = 3) {
  const game = new Game(true, 19);
  while (game.wave < wave) game['nextWave']();
  Object.assign(game.player, { x: 0.5, z: -0.5, aim: { ...aim } });
  game.survivors.rank.echo = rank;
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
  [(PULSE_RADIUS * 2) / 3 - 0.001, true],
  [(PULSE_RADIUS * 2) / 3, true],
  [(PULSE_RADIUS * 2) / 3 + 0.001, false],
  [PULSE_RADIUS - 0.1, false],
] as const)(
  'a Pulse kill at %f m only starts an echo in the inclusive inner two-thirds',
  (offset, qualifies) => {
    const { game, bot, echoes } = district();
    game.skip();
    const target = bot('clerk', game.player.x - offset);
    game.step(STEP, { ...idle, pulse: true });
    expect(game.disabled).toBe(1);
    expect(target.hp).toBeCloseTo(1 - 23 * 1.2 * (1 - (offset / PULSE_RADIUS) ** 2));
    expect(echoes()).toHaveLength(qualifies ? 1 : 0);
  },
);

test.each([
  [1, 'clerk', 1.6, 3],
  [2, 'clerk', 2.5, 10],
  [3, 'clerk', 3.2, 15],
  [1, 'replicator', 2.5, 5],
  [2, 'replicator', 3.75, 16],
  [3, 'replicator', 4.7, 24],
  [1, 'market', 3.75, 10],
  [2, 'market', 6, 32],
  [3, 'market', 7.5, 48],
] as const)(
  'rank %i: one %s wreck emits one size-scaled echo with no shove, soak or rust',
  (rank, kind, radius, damage) => {
    // Small echoes fit entirely inside Pulse. Compare to the same Pulse
    // without Echo so its own falloff, shove and soak are accounted for.
    function hit(equipped: number) {
      const { game, bot, echoes } = district(9, equipped);
      game.survivors.rank.rust = 1;
      game.skip();
      bot(kind, -2.9);
      const near = bot('dozer', -2.9 - radius + 0.1, -0.5, 90);
      const far = bot('dozer', -2.9 - 0.6 * (radius + 0.1), -0.5 + 0.8 * (radius + 0.1), 90);
      game.step(STEP, { ...idle, pulse: true });
      return { near, far, echoes };
    }
    const baseline = hit(0);
    const { near, far, echoes } = hit(rank);
    expect(echoes().map((e) => e.strength)).toEqual([radius]);
    expect(near.hp).toBeCloseTo(baseline.near.hp - damage);
    expect(near.vx).toBe(baseline.near.vx);
    expect(near.wet).toBe(baseline.near.wet);
    expect(near.corrosion).toBeUndefined();
    expect(far.hp).toBe(baseline.far.hp);
  },
);

test('same-hop overlap takes only the strongest hit; each relay emits once and ends a cleared wave', () => {
  const { game, bot, fight, echoes } = district();
  game.skip();
  fight.landings.clear();
  bot('clerk', -2.8);
  bot('dozer', -2.8, 0.5);
  const secondary = bot('clerk', -5.5, -0.5, 22);
  const last = bot('clerk', -8.5);
  game.step(STEP, { ...idle, pulse: true, spray: true, aim });
  expect(echoes().map((e) => [e.echoHop, e.strength])).toEqual([
    [1, 3.2],
    [1, 4.7],
    [2, 3.2],
    [3, 3.2],
  ]);
  expect(secondary.hp).toBe(-2);
  expect(last.hp).toBeCloseTo(1 - 15 * 0.65);
  expect(game.disabled).toBe(4);
  expect(game.phase).toBe('upgrade');
});

test('five hops decay, first three stun, and the final kill cannot keep relaying', () => {
  const { game, bot, echoes } = district();
  game.skip();
  const line = Array.from({ length: 7 }, (_, i) => bot('clerk', -2.9 - i * 3));
  const witnesses = line.slice(0, 5).map((u) => bot('dozer', u.x - 1, 2.5, 90));
  game.step(STEP, { ...idle, pulse: true });
  expect(echoes().map((e) => e.echoHop)).toEqual([1, 2, 3, 4, 5]);
  for (const [i, witness] of witnesses.entries()) {
    expect(90 - witness.hp).toBeCloseTo(15 * 0.65 ** i);
    expect(Boolean(witness.stun)).toBe(i < 3);
    expect(line[i + 1].hp).toBeLessThan(0);
    expect(line[i + 1].stun).toBeFalsy();
  }
  expect(line[6].hp).toBe(1);
});

test('a small wreck killing a boss expands reach without increasing damage', () => {
  const { game, bot, echoes } = district();
  game.skip();
  bot('clerk', -2.9);
  bot('permit', -5.5);
  const far = bot('dozer', -11.5, -0.5, 90);
  game.step(STEP, { ...idle, pulse: true });
  expect(echoes().map((e) => e.strength)).toEqual([3.2, 7.5]);
  expect(far.hp).toBeCloseTo(90 - 15 * 0.65);
  expect(far.stun).toBeGreaterThan(0);
});

test('an overlapping relay never extends the stun; drive pauses for 18 ticks then resumes', () => {
  const { game, bot } = district();
  game.skip();
  bot('clerk', -2.9);
  bot('clerk', -6);
  const survivor = bot('clerk', -5, -0.5, 40);
  survivor.travelX = 1;
  game.step(STEP, { ...idle, pulse: true });
  expect(survivor.hp).toBeCloseTo(40 - 15 - 15 * 0.65);
  expect(survivor.stun).toBeCloseTo(0.3 - STEP);
  for (let i = 1; i < 18; i++) game.step(STEP, idle);
  expect(survivor.stun).toBe(0);
  expect(survivor.x).toBe(-5);
  game.step(STEP, idle);
  expect(survivor.x).toBeGreaterThan(-5);
});

test('windup and tracking pause while shove still moves the shooter and its rails; fired bolts keep flying', () => {
  const { game, bot, fight } = district(2, 1);
  game.skip();
  const shooter = bot('dozer', -3.5, -0.5, 92);
  shooter.cooldown = 0;
  game.step(STEP, idle);
  const fan = shooter.threat!;
  expect(fan).toBeDefined();
  const heading = fan.heading;
  game.player.z += 0.5;
  bot('clerk', -2.8, 0.75);
  game.step(STEP, { ...idle, pulse: true });
  expect(shooter.stun).toBeGreaterThan(0);
  for (let i = 1; i < 18; i++) game.step(STEP, idle);
  expect(shooter.stun).toBe(0);
  expect(shooter.windup).toBe(fan.duration);
  expect(shooter.threat).toBe(fan);
  expect(shooter.x).toBeLessThan(-3.5);
  expect(fan.from.x).toBeCloseTo(shooter.x);
  expect(fan.heading).toBe(heading);
  for (let i = 0; i < Math.ceil(fan.duration / STEP); i++) game.step(STEP, idle);
  expect(fight.threats.bolts).toHaveLength(3);
  const bolt = fight.threats.bolts[1];
  const x = bolt.x;
  fight['stunUnit'](shooter, 0.3);
  game.step(STEP, idle);
  expect(bolt.x).toBeGreaterThan(x);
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

test('only an equipped manual Pulse earns a ring, even on the first and last islands', () => {
  for (const wave of [1, 6, 7, 9, 10])
    for (const rank of [0, 1]) {
      const { game, bot, echoes } = district(wave, rank);
      game.skip();
      bot('clerk', 0.5);
      game.step(STEP, { ...idle, pulse: true });
      expect(game.disabled).toBe(1);
      expect(echoes()).toHaveLength(rank);
    }
});

test.each(['hose', 'ram', 'Counterjet', 'gear'])(
  'Pulse assist with %s finisher never echoes',
  (source) => {
    const { game, bot, fight, echoes } = district();
    game.skip();
    const target = bot('clerk', -1.5, -0.5, 24);
    game.step(STEP, { ...idle, pulse: true });
    expect(target.hp).toBeGreaterThan(0);
    expect(target.hp).toBeLessThan(1);
    if (source === 'gear') fight.sideHit(target, 10);
    if (source === 'ram') fight.ramGlide(game.player, target, 13);
    if (source === 'Counterjet') game.player.burstCharge = 1;
    for (let i = 0; i < 20 && target.hp > 0; i++)
      game.step(STEP, { ...idle, aim, spray: source === 'hose', releaseBurst: source === 'Counterjet' });
    game.step(STEP, idle);
    expect(game.disabled).toBe(1);
    expect(echoes()).toHaveLength(0);
  },
);

test('early access, predictable rank-ups, no free ranks or conflicts with the regular offers', () => {
  for (let seed = 1; seed <= 64; seed++) {
    const game = new Game(false, seed);
    const kit = game.survivors;
    for (let level = 2; level <= 10; level++) {
      kit.xp = kit.goal;
      if (level > 2) game['nextWave']();
      game.step(STEP, idle);
      expect(game.openFieldDraft()).toBe(true);
      expect(new Set(kit.choices).size).toBe(3);
      if (level === 2) expect(kit.choices.some((c) => c === 'ring' || c === 'rotor')).toBe(true);
      if (level === 4) expect(kit.choices).toContain('rust');
      if (level % 2 === 1)
        expect(kit.choices.some((c) => ['patch', 'voucher', 'flush'].includes(c))).toBe(true);
      const expected = [2, 6, 8].includes(level);
      expect(kit.choices.includes('echo')).toBe(expected);
      expect(game.chooseFieldCard(expected ? 'echo' : kit.choices[0])).toBe(true);
      expect(kit.rank.echo).toBe(level < 6 ? 1 : level < 8 ? 2 : 3);
      expect(equippedGadgets(game).find((g) => g.id === 'echo')?.rank).toBe(kit.rank.echo);
    }
  }
});

test('banked past KIT 10 on Luka: late gates wait for a fresh hand, even on odd levels', () => {
  const game = new Game(false, 91);
  const kit = game.survivors;
  kit.xp = 1000;
  game.step(STEP, idle);
  game['nextWave']();
  expect(kit.level).toBeGreaterThan(10);
  for (let level = 2; level <= 12; level++) {
    if (level === 11) while (game.wave < 7) game['nextWave']();
    expect(game.openFieldDraft()).toBe(true);
    expect(kit.draftLevel).toBe(level);
    if (level === 8) {
      const first = [...kit.choices];
      game.closeFieldDraft();
      while (game.wave < 4) game['nextWave']();
      expect(game.openFieldDraft()).toBe(true);
      expect(kit.choices).toEqual(first);
    }
    const offered = [2, 9, 11].includes(level);
    expect(kit.choices.includes('echo')).toBe(offered);
    if (level % 2) expect(kit.choices.some((c) => ['patch', 'voucher', 'flush'].includes(c))).toBe(true);
    expect(game.chooseFieldCard(offered ? 'echo' : kit.choices[0])).toBe(true);
    expect(kit.rank.echo).toBe(level < 9 ? 1 : level < 11 ? 2 : 3);
  }
});

test('queued at low KIT on Northbank: each rank still waits for its own KIT minimum', () => {
  const game = new Game(true, 12);
  const kit = game.survivors;
  kit.xp = 155;
  while (game.wave < 7) game['nextWave']();
  for (let level = 2; level <= 8; level++) {
    expect(game.openFieldDraft()).toBe(true);
    const offered = [2, 6, 8].includes(level);
    expect(kit.choices.includes('echo')).toBe(offered);
    if (level === 4) expect(kit.choices).toContain('rust');
    expect(game.chooseFieldCard(offered ? 'echo' : kit.choices[0])).toBe(true);
  }
  expect(kit.rank.echo).toBe(3);
});

test('a full evolution and supply hand defers a milestone; redraw can decline the later offer', () => {
  const { game } = district(4, 1);
  const kit = game.survivors;
  Object.assign(kit.rank, { ring: 3, magnet: 1, gate: 1 });
  kit.level = 8;
  kit.xp = 120;
  game.step(STEP, idle);
  expect(game.openFieldDraft()).toBe(true);
  expect(kit.choices).toEqual(['surge', 'basin', 'patch']);
  expect(game.chooseFieldCard('patch')).toBe(true);
  expect(game.openFieldDraft()).toBe(true);
  expect(kit.choices).toEqual(['surge', 'basin', 'echo']);
  expect(kit.reroll()).toBe(true);
  expect(kit.choices).not.toContain('echo');
  expect(kit.rank.echo).toBe(1);
});

test('passing Echo is allowed and redraw does not reinsert it', () => {
  const game = new Game(true, 19);
  const kit = game.survivors;
  kit.xp = 8;
  game.step(STEP, idle);
  expect(game.openFieldDraft()).toBe(true);
  expect(kit.choices).toContain('echo');
  expect(kit.reroll()).toBe(true);
  expect(kit.choices).not.toContain('echo');
  expect(game.chooseFieldCard(kit.choices[0])).toBe(true);
  while (game.wave < 9) game['nextWave']();
  expect(kit.rank.echo).toBe(0);
});

test('a barricade shields a nearby bot from the echo and takes no collateral damage', () => {
  const { game, bot, echoes } = district();
  game.select('barrier');
  expect(game.place({ x: -5.5, z: -0.5 })).toBe(true);
  const wall = game.deployables[0];
  game.skip();
  game.player.x = -1.1;
  bot('clerk', -4.5);
  const shielded = bot('clerk', -6.5);
  const clear = bot('clerk', -5.35, 2.55, 20);
  game.step(STEP, { ...idle, pulse: true });
  expect(echoes()).toHaveLength(1);
  expect(shielded.hp).toBe(1);
  expect(clear.hp).toBe(5);
  expect(clear.stun).toBeGreaterThan(0);
  expect(shielded.stun).toBeFalsy();
  expect(wall.hp).toBe(wall.capacity);
});
