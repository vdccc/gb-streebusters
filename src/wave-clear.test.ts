import { expect, test } from 'bun:test';
import { idle } from '../scripts/qa-drive';
import { DROP_COUNT, DROP_WARNING } from './airdrop';
import { JET_SPEED } from './flight';
import { Game, STEP } from './game';
import { cellAt } from './world';

test.each([
  { short: true, roster: 40 },
  { short: false, roster: 140 },
])(
  'a fast clear counts every scheduled ship, not the remaining timer (short: $short)',
  ({ short, roster }) => {
    const game = new Game(short, 19);
    game.skip();
    const limit = game.timer;
    let elapsed = 0;
    let longestGap = 0;
    let lastLanding = 0;
    for (; elapsed < limit && game.phase === 'combat'; elapsed += STEP) {
      for (const unit of game.enemies) unit.hp = 0;
      game.step(STEP, idle);
      if (game.enemies.length) {
        longestGap = Math.max(longestGap, elapsed - lastLanding);
        lastLanding = elapsed;
      }
    }
    expect(game.phase).toBe('upgrade');
    expect(game.disabled).toBe(roster);
    expect(game.completed).toBe(1);
    expect(game.events.filter((e) => e.kind === 'shutdown')).toHaveLength(roster);
    expect(elapsed).toBeLessThan(limit - 1);
    // Only the normal approach and ramp animation, not an idle convoy delay.
    expect(longestGap).toBeLessThan(3.5);
    expect(elapsed - lastLanding).toBeCloseTo(2 * STEP);
    expect(game.landings).toHaveLength(0);
    expect(game.airdrops).toHaveLength(0);
  },
);

test('finish a committed flyover, but never wait for the next one', () => {
  const game = new Game(true, 21);
  game.wave = 2;
  game.skip();
  for (let i = 0; i < 5 / STEP && !game.airdrops.length; i++) game.step(STEP, idle);
  expect(game.airdrops).toHaveLength(1);
  const warning = game.timer;
  let waitedForDrop = false;
  for (let i = 0; i < (DROP_WARNING + 0.1) / STEP && game.airdrops.length; i++) {
    for (const unit of game.enemies) unit.hp = 0;
    game.step(STEP, idle);
    if (!game.enemies.length && game.airdrops.length) waitedForDrop = true;
  }
  expect(waitedForDrop).toBe(true);
  expect(warning - game.timer).toBeCloseTo(DROP_WARNING);
  expect(game.phase).toBe('combat');
  expect(game.enemies.filter((unit) => unit.airdropped)).toHaveLength(DROP_COUNT);
  for (const unit of game.enemies) unit.hp = 0;
  game.step(STEP, idle);
  expect(game.phase).toBe('upgrade');
  expect(game.events.filter((e) => e.kind === 'flyover')).toHaveLength(1);
  expect(game.events.filter((e) => e.kind === 'airdrop')).toHaveLength(1);
});

function lastPack(prepare?: (game: Game) => void) {
  const game = new Game(true, 19);
  prepare?.(game);
  game.skip();
  for (let i = 0; i < 7 / STEP && game.enemies.length < 40; i++) game.step(STEP, idle);
  expect(game.enemies).toHaveLength(40);
  for (const unit of game.enemies) unit.hp = 0;
  return game;
}

test('the last Pulse kill opens the report without waiting for empty hulls to leave', () => {
  const game = lastPack();
  expect(game.landings.some((v) => v.phase === 'depart')).toBe(true);
  Object.assign(game.enemies[0], { hp: 1, x: game.player.x + 0.8, z: game.player.z });
  game.step(STEP, { ...idle, pulse: true });
  expect(game.disabled).toBe(40);
  expect(game.phase).toBe('upgrade');
});

test('a final body check settles both wrecks once, crediting only the existing mark', () => {
  const game = lastPack();
  const [victim, launcher] = game.enemies;
  Object.assign(game.player, { x: 0.5, z: 0.5 });
  Object.assign(launcher, { kind: 'clerk', x: 4.85, z: 0.5, hp: 8, directHit: 0.5 });
  Object.assign(victim, { kind: 'clerk', x: 5.7, z: 0.5, hp: 8 });
  launcher.stun = victim.stun = 1;
  const arrival = Math.ceil((launcher.x - game.player.x) / (JET_SPEED * STEP));
  game.step(STEP, { ...idle, burst: true, aim: { x: 10, z: 0.5 } });
  for (let tick = 1; tick < arrival; tick++) {
    expect(game.phase).toBe('combat');
    expect([launcher.hp, victim.hp]).toEqual([8, 8]);
    game.step(STEP, idle);
  }

  expect(game.phase).toBe('upgrade');
  expect(game.disabled).toBe(40);
  expect(game.events.filter((e) => e.kind === 'skid')).toHaveLength(1);
  const wrecks = game.events.filter((e) => e.kind === 'shutdown');
  expect(wrecks).toHaveLength(40);
  expect(wrecks.filter((e) => e.streak)).toHaveLength(1);
});

test('the last Switchbox strike settles once, preserves a live mark and resets recovery', () => {
  const game = lastPack((prep) => {
    prep.select('cabinet');
    expect(prep.place({ x: 2.5, z: 0.5 })).toBe(true);
  });
  const [box] = game.deployables;
  game.survivors.rank.echo = 1;
  Object.assign(game.player, { x: 3.5, z: -0.5 });
  for (const x of [2.5, 3.5, 4.5]) game.map.tiles[cellAt(x, 0.5)].wet = 1;
  const [marked, unmarked] = game.enemies;
  const target = { kind: 'clerk', z: 0.5, hp: 8, stun: 1 };
  Object.assign(marked, target, { x: 3.5, directHit: 0.5 });
  Object.assign(unmarked, target, { x: 4.5 });
  for (let i = 0; i < 12 && game.phase === 'combat'; i++) game.step(STEP, idle);

  expect(game.phase).toBe('upgrade');
  expect(game.disabled).toBe(40);
  expect(game.events.filter((e) => e.kind === 'crackle')).toHaveLength(1);
  expect(game.events.some((e) => e.kind === 'echo')).toBe(false);
  const wrecks = game.events.filter((e) => e.kind === 'shutdown');
  expect(wrecks).toHaveLength(40);
  expect(wrecks.filter((e) => e.streak)).toHaveLength(1);
  expect(box.chargeCooldown ?? 0).toBe(0);
});

test('a Roller settles an already-updated victim immediately and its own crash clears the wave', () => {
  const game = new Game(true, 19);
  game.select('barrier');
  expect(game.place({ x: 6.5, z: 0.5 })).toBe(true);
  game.survivors.rank.echo = 1;
  game.skip();
  const fight = game['fight'];
  fight.landings.clear();
  Object.assign(game.player, { x: 4.5, z: 0.5 });
  fight['spawn']('dozer', { x: 0.5, z: 0.5 }, false, false, false, false, true);
  fight['spawn']('clerk', { x: 3.5, z: 0.5 });
  const [roller, victim] = game.enemies;
  Object.assign(roller, { cooldown: 0, hp: 20 });
  Object.assign(victim, { stun: 2, hp: 16 });
  game.step(STEP, idle);
  expect(roller.roll).toBeDefined();
  game.player.z += 2;

  for (let i = 0; i < 90 && victim.hp > 0; i++) game.step(STEP, idle);
  expect(game.disabled).toBe(1);
  expect(game.enemies).toEqual([roller]);
  expect(game.phase).toBe('combat');
  expect(game.echoFronts).toHaveLength(0);

  for (let i = 0; i < 30 && roller.hp > 0; i++) game.step(STEP, idle);
  expect(game.phase).toBe('upgrade');
  expect(game.disabled).toBe(2);
  const wrecks = game.events.filter((e) => e.kind === 'shutdown');
  expect(wrecks).toHaveLength(2);
  expect(wrecks.some((e) => e.streak)).toBe(false);
  expect(game.echoFronts).toHaveLength(0);
});

test('the last Bell kills settle once, with the earned pick banked past the wave report', () => {
  const game = lastPack();
  game.survivors.rank.ring = 1;
  game.survivors.xp = game.survivors.goal;
  for (const dx of [-1, 1]) {
    Object.assign(game.enemies[dx + 1], { hp: 1, x: game.player.x + dx, z: game.player.z });
  }
  game.step(STEP, idle);
  expect(game.disabled).toBe(40);
  expect(game.phase).toBe('upgrade');
  expect(game.completed).toBe(1);
  expect(game.survivors.pending).toBe(1);
  expect(game.survivors.choices).toHaveLength(0);
  expect(game.openFieldDraft()).toBe(false);
  expect(game.buyUpgrade(game.choices[0])).toBe(true);
  expect(game.openFieldDraft()).toBe(true);
  expect(game.chooseFieldCard(game.survivors.choices[0])).toBe(true);
  expect(game.phase).toBe('prep');
  expect(game.survivors.pending).toBe(0);
  expect(game.completed).toBe(1);
  expect(game.events.filter((e) => e.kind === 'shutdown')).toHaveLength(40);
});

test('a simultaneous loss still beats the last kill', () => {
  const game = lastPack();
  game.player.hp = 0;
  game.step(STEP, idle);
  expect(game.phase).toBe('defeat');
  expect(game.completed).toBe(0);
});

test('walk to the final Bell wreck during prep and spend the resulting pick once', () => {
  const game = lastPack();
  const kit = game.survivors;
  kit.rank.ring = 3;
  // Keep the rest of the ship cargo out of pickup range.
  for (const unit of game.enemies) unit.z = game.player.z + 8;
  kit.xp = kit.goal - 1;
  Object.assign(game.enemies[0], { hp: 1, x: game.player.x + 3, z: game.player.z });
  game.step(STEP, idle);
  expect(game.phase).toBe('upgrade');
  const last = kit.drops.at(-1)!;
  expect(last.kind).toBe('xp');
  expect(last.pulling).toBe(false);
  const time = kit.time;
  game.step(STEP, { ...idle, x: 1 });
  expect(kit.pending).toBe(0);
  expect(game.buyUpgrade(game.choices[0])).toBe(true);
  expect(game.phase).toBe('prep');
  game.step(STEP, idle);
  expect(last.pulling).toBe(false);
  for (let i = 0; i < 60 && !kit.pending; i++) game.step(STEP, { ...idle, x: 1 });
  expect(kit.pending).toBe(1);
  expect(kit.drops).not.toContain(last);
  expect(kit.xp).toBe(last.value - 1);
  expect(kit.choices).toHaveLength(0);
  expect(game.openFieldDraft()).toBe(true);
  kit.drop(game.player, 2);
  game.step(STEP, idle);
  expect(kit.xp).toBe(last.value - 1);
  expect(game.chooseFieldCard(kit.choices[0])).toBe(true);
  for (let i = 0; i < 30; i++) game.step(STEP, idle);
  expect(kit.pending).toBe(0);
  expect(kit.xp).toBe(last.value);
  expect(kit.time).toBe(time);
  expect(kit.ringFlash).toBe(0);
  expect(game.phase).toBe('prep');
});

function emptyStreet(wave = 1) {
  const game = new Game(true, 19);
  const fight = game['fight'];
  game.skip();
  fight.landings.clear();
  fight['local'].clear();
  fight.airdrops.length = 0;
  fight['airdropClock'] = Infinity;
  game.enemies.length = 0;
  game.wave = wave;
  return { game, fight };
}

test('the last expansion attacker cannot clear the wave while its volley is in flight', () => {
  const { game, fight } = emptyStreet();
  Object.assign(game.player, { x: 4.5, z: 0.5 });
  fight['spawn']('A02', { x: 0.5, z: 0.5 });
  const [attacker] = game.enemies;
  for (let i = 0; i < 200 && game.threats.length === 0; i++) game.step(STEP, idle);
  expect(game.phase).toBe('combat');
  expect(game.threats.length).toBeGreaterThan(0);

  attacker.hp = 0;
  game.step(STEP, idle);
  expect(game.enemies).toEqual([]);
  expect(game.phase).toBe('combat');
  expect(game.cleared).toBe(false);
  expect(game.threats.length).toBeGreaterThan(0);

  for (let i = 0; i < 120 && game.phase === 'combat'; i++) game.step(STEP, idle);
  expect(game.phase).toBe('upgrade');
  expect(game.completed).toBe(1);
});

test('the last support machine is not dismissed while it is still active', () => {
  const { game, fight } = emptyStreet(11);
  Object.assign(game.player, { x: 4.5, z: 3.5 });
  fight['spawn']('S01', { x: 0.5, z: 0.5 });
  const [support] = game.enemies;
  game.step(STEP, idle);
  expect(game.phase).toBe('combat');
  expect(game.enemies).toEqual([support]);
  expect(support.hp).toBeGreaterThan(0);

  support.hp = 0;
  game.step(STEP, idle);
  expect(game.phase).toBe('upgrade');
  expect(game.completed).toBe(1);
});

test('Salvage Reel and cache attraction work in untimed prep without activating gear', () => {
  const game = new Game(true, 19, true);
  const kit = game.survivors;
  const { x, z } = game.player;
  kit.rank.rotor = kit.rank.magnet = 1;
  kit.drop({ x: x + 3, z }, 16);
  kit.drop({ x: x + 8, z }, 2);
  game.step(STEP, idle);
  expect(kit.drops.map((drop) => drop.pulling)).toEqual([true, false]);
  for (let i = 0; i < 60; i++) game.step(STEP, idle);
  expect(kit.drops).toHaveLength(0);
  expect(kit.pending).toBe(1);
  expect(kit.xp).toBe(5);
  expect(kit.time).toBe(0);
  expect(kit.drone).toEqual({ x: 0, z: 0 });
  expect(kit.wasps).toHaveLength(0);
});
