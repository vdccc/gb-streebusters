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
    expect(target.hp).toBeCloseTo(1 - 19 * 1.2 * (1 - (offset / PULSE_RADIUS) ** 2));
    expect(echoes()).toHaveLength(qualifies ? 1 : 0);
  },
);

// A long windup keeps range fixtures stationary without pausing combat.
function hold<T extends object>(unit: T) {
  Object.assign(unit, { target: { type: 'area' }, windup: 9 });
  return unit;
}

function advance(game: Game, ticks: number) {
  for (let i = 0; i < ticks; i++) game.step(STEP, idle);
}

test.each([
  [1, 'clerk', 2.4, 12],
  [2, 'clerk', 3.2, 22],
  [3, 'clerk', 4, 36],
  [1, 'replicator', 3, 18],
  [2, 'replicator', 4, 34],
  [3, 'replicator', 5, 52],
  [1, 'market', 3.75, 30],
  [2, 'market', 6, 52],
  [3, 'market', 7.5, 78],
] as const)(
  'rank %i: one %s wreck hits only on arrival at 10 m/s; no shove, soak or rust',
  (rank, kind, radius, damage) => {
    const { game, bot, echoes } = district(9, rank);
    game.survivors.rank.rust = 1;
    game.skip();
    bot(kind, -1);
    const near = hold(bot('dozer', -1 - radius + 0.07, -0.5, 90));
    const far = hold(bot('dozer', -1 - 0.8 * (radius + 0.1), -0.5 + 0.6 * (radius + 0.1), 90));
    game.step(STEP, { ...idle, pulse: true });
    expect(echoes().map((e) => e.strength)).toEqual([radius]);
    expect(game.echoFronts[0].radius).toBe(0);
    const ticks = Math.ceil((radius - 0.07) / (10 * STEP));
    advance(game, ticks - 1);
    expect(near.hp).toBe(90);
    expect(game.echoFronts[0].radius).toBeCloseTo((ticks - 1) * 10 * STEP);
    advance(game, 1);
    expect(near.hp).toBe(90 - damage);
    expect(near.vx).toBe(0);
    expect(near.wet).toBe(0);
    expect(near.corrosion).toBeUndefined();
    advance(game, 10);
    expect(far.hp).toBe(90);
    expect(game.echoFronts).toHaveLength(0);
  },
);

test('simultaneous arrivals take only the strongest hit; each relay emits once and ends a cleared wave', () => {
  const { game, bot, fight, echoes } = district();
  game.skip();
  fight.landings.clear();
  bot('clerk', -1, -1);
  bot('dozer', -1, 0);
  const secondary = hold(bot('clerk', -4, -0.5, 45));
  const last = hold(bot('clerk', -7));
  game.step(STEP, { ...idle, pulse: true });
  advance(game, 19);
  expect(secondary.hp).toBe(-7);
  expect(last.hp).toBe(1);
  advance(game, 20);
  expect(echoes().map((e) => [e.echoHop, e.strength])).toEqual([
    [1, 4],
    [1, 5],
    [2, 4],
    [3, 4],
  ]);
  expect(last.hp).toBeCloseTo(1 - 52 * 0.65);
  expect(game.disabled).toBe(4);
  expect(game.phase).toBe('upgrade');
  expect(game.echoFronts).toHaveLength(0);
});

test('five hops decay, first three stun, and the final kill cannot keep relaying', () => {
  const { game, bot, echoes } = district();
  game.skip();
  const line = Array.from({ length: 7 }, (_, i) => hold(bot('clerk', -1 - i * 3.6)));
  const witnesses = line.slice(0, 5).map((u) => hold(bot('dozer', u.x - 1.6, 2.7, 90)));
  game.step(STEP, { ...idle, pulse: true });
  for (const [i, witness] of witnesses.entries()) {
    advance(game, 22);
    expect(90 - witness.hp).toBeCloseTo(36 * 0.65 ** i);
    expect(Boolean(witness.stun)).toBe(i < 3);
    expect(line[i + 1].hp).toBeLessThan(0);
    expect(line[i + 1].stun).toBeFalsy();
  }
  expect(echoes().map((e) => e.echoHop)).toEqual([1, 2, 3, 4, 5]);
  expect(line[6].hp).toBe(1);
});

test('a small wreck killing a boss expands reach without increasing damage', () => {
  const { game, bot, echoes } = district();
  game.skip();
  bot('clerk', -1);
  hold(bot('permit', -4));
  const far = hold(bot('dozer', -10, -0.5, 90));
  game.step(STEP, { ...idle, pulse: true });
  advance(game, 56);
  expect(echoes().map((e) => e.strength)).toEqual([4, 7.5]);
  expect(far.hp).toBeCloseTo(90 - 36 * 0.65);
  expect(far.stun).toBeGreaterThan(0);
});

test('a later overlapping relay cannot stack damage or prolong stun; drive resumes after 18 ticks', () => {
  const { game, bot } = district();
  game.skip();
  bot('clerk', -1);
  hold(bot('clerk', -4.8));
  const survivor = bot('clerk', -3.1, -0.5, 80);
  game.step(STEP, { ...idle, pulse: true });
  for (let i = 0; i < 14 && !survivor.stun; i++) advance(game, 1);
  expect(survivor.hp).toBe(44);
  expect(survivor.stun).toBeCloseTo(0.3 - STEP);
  const x = survivor.x;
  advance(game, 17);
  expect(survivor.stun).toBe(0);
  expect(survivor.x).toBe(x);
  advance(game, 10);
  expect(survivor.x).toBeGreaterThan(x);
  expect(survivor.hp).toBe(44);
});

test('in-flight front pauses during a draft, a retreat can dodge, and wave end drops pending fronts', () => {
  const { game, bot } = district();
  game.skip();
  bot('clerk', -1);
  const moving = hold(bot('dozer', -4, -0.5, 90));
  game.step(STEP, { ...idle, pulse: true });
  game.survivors.xp = game.survivors.goal;
  advance(game, 1);
  expect(game.survivors.openDraft()).toBe(true);
  advance(game, 30);
  expect(game.echoFronts[0].radius).toBeCloseTo(10 * STEP);
  expect(game.chooseFieldCard(game.survivors.choices[0])).toBe(true);
  moving.x = -6;
  advance(game, 26);
  expect(moving.hp).toBe(90);
  game.player.pulseCooldown = 0;
  bot('clerk', -1);
  game.timer = STEP;
  game.step(STEP, { ...idle, pulse: true });
  expect(game.phase).toBe('upgrade');
  expect(game.echoFronts).toHaveLength(0);
});

test('windup and tracking pause on arrival while shove still moves the shooter and its rails; fired bolts keep flying', () => {
  const { game, bot, fight } = district(2, 1);
  game.skip();
  const shooter = bot('dozer', -3, -0.5, 92);
  shooter.cooldown = 0;
  advance(game, 1);
  const fan = shooter.threat!;
  expect(fan).toBeDefined();
  bot('clerk', -1);
  game.step(STEP, { ...idle, pulse: true });
  expect(shooter.stun).toBeFalsy();
  advance(game, 12);
  expect(shooter.stun).toBeGreaterThan(0);
  const heading = fan.heading;
  const windup = shooter.windup;
  shooter.vx = -3;
  game.player.z += 0.5;
  advance(game, 17);
  expect(shooter.stun).toBe(0);
  expect(shooter.windup).toBe(windup);
  expect(shooter.threat).toBe(fan);
  expect(shooter.x).toBeLessThan(-3);
  expect(fan.from.x).toBeCloseTo(shooter.x);
  expect(fan.heading).toBe(heading);
  advance(game, Math.ceil(windup / STEP));
  expect(fight.threats.bolts).toHaveLength(3);
  const bolt = fight.threats.bolts[1];
  const x = bolt.x;
  fight['stunUnit'](shooter, 0.3);
  advance(game, 1);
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
    const target = bot('clerk', -1, -0.5, 16);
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
  game.player.x = -3;
  bot('clerk', -4.5);
  const shielded = hold(bot('clerk', -6.5));
  const clear = hold(bot('clerk', -5.35, 2.55, 41));
  game.step(STEP, { ...idle, pulse: true });
  expect(echoes()).toHaveLength(1);
  advance(game, 21);
  expect(shielded.hp).toBe(1);
  expect(clear.hp).toBe(5);
  expect(clear.stun).toBeGreaterThan(0);
  expect(shielded.stun).toBeFalsy();
  expect(wall.hp).toBe(wall.capacity);
});
