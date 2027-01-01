import { expect, test } from 'bun:test';
import { UNITS } from './content';
import { Fight } from './fight';
import { JET_SPEED } from './flight';
import { Game, STEP } from './game';
import type { EnemyKind } from './model';
import { cellAt, NO_CELL } from './world';

const idle = { x: 0, z: 0, aim: { x: 9.5, z: 0.5 }, spray: false, burst: false, pulse: false };

function yard(short = false) {
  const game = new Game(short, 67, false);
  game.skip();
  for (const tile of game.map.tiles) tile.solid = false;
  game.scenery.impact({ x: 0, z: 0 }, 64, 250);
  const fight = new Fight(game);
  Object.assign(game.player, { x: 0.5, z: 0.5, aim: { ...idle.aim }, nozzle: 'narrow' });
  function add(kind: EnemyKind, x = 3.5, z = 0.5, id = 1) {
    const unit: Fight['enemies'][number] = {
      x,
      z,
      kind,
      id,
      hp: UNITS[kind].hp,
      capacity: UNITS[kind].hp,
      facing: 0,
      wet: 0,
      windup: 0,
      livery: 111,
      vx: 0,
      vz: 0,
      cooldown: 0,
      waypoint: NO_CELL,
      windupDamage: 0,
      spawnClock: 5,
      offspring: 0,
      replica: false,
      escort: false,
      pursuingPlayer: false,
      target: null,
    };
    fight.enemies.push(unit);
    return unit;
  }
  return { game, fight, add };
}

test.each(['clerk', 'courier', 'sludge'] as const)(
  'focused Needle contact pops a full-size %s in about half a second',
  (kind) => {
    const { fight, add } = yard();
    const bot = add(kind);
    let contact = 0;
    for (let i = 0; i < 120 && bot.hp > 0; i++) {
      fight.step(STEP, { ...idle, spray: true });
      if (bot.hp < bot.capacity) contact++;
    }
    expect(bot.hp).toBeLessThanOrEqual(0);
    expect(contact * STEP).toBeGreaterThanOrEqual(0.45);
    expect(contact * STEP).toBeLessThanOrEqual(0.6);
  },
);

test('a dry pack splits left and right, leads a glide, then loses the angle under direct fire', () => {
  function approach(id: number, glide: number, soaking: boolean) {
    const { game, fight, add } = yard();
    const bot = add('courier', 5.5, 0.5, id);
    add('clerk', -10.5, 0.5, 100);
    game.player.gliding = glide !== 0;
    game.player.glideVelocity.z = glide;
    if (soaking) bot.directHit = 0.95;
    for (let i = 0; i < 15; i++) fight.step(STEP, idle);
    return bot.z - 0.5;
  }
  const left = approach(1, 0, false);
  const right = approach(2, 0, false);
  expect(left).toBeLessThan(-0.1);
  expect(right).toBeGreaterThan(0.1);
  expect(approach(1, 13, false)).toBeGreaterThan(0);
  expect(approach(2, -13, false)).toBeLessThan(0);
  expect(Math.abs(approach(2, 0, true))).toBeLessThan(0.001);
});

test('a full-speed sweep counts each kill once at its own streak tier and throws scrap forward', () => {
  const { game, fight, add } = yard();
  game.survivors.rank.bumper = 3;
  for (let i = 0; i < 18; i++) game.streak.add();
  for (const [id, kind] of (['clerk', 'sludge', 'courier'] as const).entries()) {
    const bot = add(kind, 1.5 + id, 0.5, id + 1);
    // Stage three finishing blows to isolate streak tiers from damage tuning.
    bot.hp = 5;
  }
  const heavy = add('dozer', 4.5, 0.5, 4);
  fight.ramGlide(game.player, { x: 5.5, z: 0.5 }, 13);
  fight.step(STEP, idle);
  expect(fight.enemies).toEqual([heavy]);
  expect(heavy.hp).toBeGreaterThan(0);
  expect(game.streak.count).toBe(21);
  const wrecks = game.events.filter((e) => e.kind === 'shutdown');
  expect(wrecks.map((e) => e.streak)).toEqual([19, 20, 21]);
  expect(wrecks.every((e) => e.from && e.from.x === e.at.x - 1)).toBe(true);
  expect(game.scrap.parts.length).toBe(17);
  expect(game.scrap.parts.every((p) => p.vx > 0)).toBe(true);
  const passive = add('clerk', -2.5, 0.5, 10);
  fight.sideHit(passive, 100);
  fight.step(STEP, idle);
  expect(game.streak.count).toBe(21);
  expect(game.events.filter((e) => e.kind === 'shutdown').at(-1)?.streak).toBe(0);
});

test('a recoil-speed coast sweeps each hull once and cannot punch through a wall', () => {
  const { game, add } = yard();
  const p = game.player;
  const heavy = add('dozer', 1.4);
  const light = add('clerk', 2, 0.5, 2);
  const screened = add('clerk', 4.5, 0.5, 3);
  light.hp = 5;
  game.enemies.push(heavy, light, screened);
  game.map.tiles[cellAt(3.5, 0.5)].solid = true;
  p.gliding = true;
  p.glideVelocity.x = 17;
  const water = p.water;
  game.step(0.3, idle);

  expect(p.x).toBeGreaterThan(2.4);
  expect(p.x).toBeLessThanOrEqual(2.75);
  expect(p.glideVelocity.x).toBe(0);
  expect(p.water).toBe(water);
  expect(heavy.hp).toBeGreaterThan(0);
  expect(heavy.hp).toBeLessThan(heavy.capacity);
  expect(light.hp).toBeLessThanOrEqual(0);
  expect(screened.hp).toBe(screened.capacity);
  expect(game.events.filter((e) => e.kind === 'ram')).toHaveLength(2);
  expect(game.events.filter((e) => e.kind === 'shutdown')).toHaveLength(1);
});

function dashYard() {
  const { game, add } = yard();
  const p = game.player;
  p.gliding = true;
  p.glideVelocity.x = 11;
  return { game, p, add };
}

test('only the first lethal dash buys a fresh, paid redirect in the same glide', () => {
  const { game, p, add } = dashYard();
  const water = p.water;
  game.enemies.push(add('clerk', 1.3));
  game.step(STEP, { ...idle, dash: true });
  expect(game.disabled).toBe(1);
  expect(p.glideVelocity.x).toBeCloseTo(24 - 1.25);
  expect(p.dashChain).toBe(1);
  const turn = { ...idle, z: 1, dash: true };
  game.step(STEP, turn); // Still dashing: this edge cannot spend the follow-up.
  for (let i = 2; i < 12; i++) game.step(STEP, idle);
  expect(p.water).toBe(water - 12);
  expect(p.dashCooldown).toBeCloseTo(1.4);
  expect(p.z).toBe(0.5);

  const corner = p.x;
  game.enemies.push(add('courier', corner, p.z + 0.8, 2));
  game.step(STEP, turn);
  expect(game.disabled).toBe(2);
  expect(p.dashChain).toBe(2);
  expect(p.dashCooldown).toBeCloseTo(1.6 - STEP);
  for (let i = 1; i < 12; i++) game.step(STEP, idle);
  game.step(STEP, { ...idle, x: -1, dash: true });
  expect(p.x).toBeCloseTo(corner, 2);
  expect(p.z).toBeGreaterThan(5);
  expect(p.water).toBe(water - 24);
  expect(p.dashTime).toBe(0);
  expect(game.events.filter((e) => e.kind === 'dash')).toHaveLength(2);
});

test.each([0, 0.4])('a Dozer clips a dash before the next hull even with %f s ram lock', (lock) => {
  const { game, p, add } = dashYard();
  // Both hulls enter the first 0.2-tile slice. The Clerk's center is closer but its edge is later.
  const light = add('clerk', 1.12, 0, 1);
  const heavy = add('dozer', 1.29, 1.1, 2);
  heavy.ramCooldown = lock;
  game.enemies.push(light, heavy);
  game.step(STEP, { ...idle, dash: true });
  expect(p.x).toBeCloseTo(1.29 - Math.sqrt((0.29 + UNITS.dozer.radius) ** 2 - 0.6 ** 2));
  expect(p.glideVelocity.x).toBe(0);
  expect(p.dashTime).toBe(0);
  expect(p.dashCooldown).toBeGreaterThan(1.5);
  expect(light.hp).toBe(light.capacity);
  expect(heavy.hp < heavy.capacity).toBe(!lock);
  expect(game.events.filter((e) => e.kind === 'ram')).toHaveLength(lock ? 0 : 1);
});

test('an overlapping heavy resolves the initial impact once without advancing the dash', () => {
  const { game, p, add } = dashYard();
  const heavy = add('dozer', 1.3);
  game.enemies.push(heavy);
  game.step(STEP, { ...idle, dash: true });
  expect(p.x).toBe(0.5);
  expect(p.dashTime).toBe(0);
  expect(heavy.hp).toBeLessThan(heavy.capacity);
  expect(game.events.filter((e) => e.kind === 'ram')).toHaveLength(1);
});

test('a corner screens a heavy from dash contact without stopping the mech', () => {
  const { game, p, add } = dashYard();
  const screened = add('dozer', 1.01, -0.2);
  game.map.tiles[cellAt(0.5, -0.5)].solid = true;
  game.enemies.push(screened);
  game.step(STEP, { ...idle, dash: true });
  expect(screened.hp).toBe(screened.capacity);
  expect(p.x).toBeCloseTo(0.9);
  expect(p.dashTime).toBeGreaterThan(0);
});

test('a simultaneous Pulse kill is not a lethal ram and cannot fund a chain', () => {
  const { game, p, add } = dashYard();
  const light = add('clerk', 2.2);
  light.hp = 1;
  game.enemies.push(light);
  game.step(STEP, { ...idle, dash: true, pulse: true });
  expect(game.disabled).toBe(1);
  expect(p.dashTime).toBeGreaterThan(0);
  expect(p.dashChain).toBe(0);
});

test.each(['wall', 'dozer'])('hitting a %s forfeits an earned dash chain', (blocker) => {
  const { game, p, add } = dashYard();
  game.enemies.push(add('clerk', 1.3));
  game.step(STEP, { ...idle, dash: true });
  expect(p.dashChain).toBe(1);

  if (blocker === 'wall') game.map.tiles[cellAt(2.5, 0.5)].solid = true;
  else game.enemies.push(add('dozer', 2.5, p.z, 2));
  for (let i = 0; i < 4; i++) game.step(STEP, idle);
  expect(p.x).toBeLessThanOrEqual(1.75);
  expect(p.glideVelocity.x).toBe(0);
  expect(p.dashTime).toBe(0);
  expect(p.dashChain).toBe(0);
  expect(p.dashCooldown).toBeGreaterThan(1);
});

test('a wet heavy impact still blocks launch acceleration on the next thrust', () => {
  const { game, add } = yard();
  const p = game.player;
  Object.assign(game.map.tiles[cellAt(p.x, p.z)], { ground: 'road', wet: 0.8, dirt: 0, claimed: false });
  p.gliding = true;
  p.glideVelocity.x = 11;
  game.enemies.push(add('dozer', 1.2));
  const drive = { ...idle, glide: true, x: 1 };
  const start = p.x;
  game.step(STEP, drive);
  expect(p.boosted).toBe(true);
  const impactSpeed = (p.x - start) / STEP;
  const retained = (11 + 12 * STEP) * (1 - 3 / impactSpeed);
  expect(p.glideVelocity.x).toBeCloseTo(retained);
  game.step(STEP, drive);
  expect(p.glideVelocity.x).toBeCloseTo(retained + 12 * STEP);
  expect(game.events.filter((e) => e.kind === 'ram')).toHaveLength(1);
});

test('Pulse stays inside the close ring, tapering damage and especially shove to zero', () => {
  const { game, fight, add } = yard();
  const start = game.player.water;
  const bots = [0.8, 1.35, 2.3, 2.65, 2.7].map((r, i) => add('dozer', 0.5 + r, 0.5, i + 1));
  fight.step(0, { ...idle, pulse: true });
  const loss = bots.map((bot) => bot.capacity - bot.hp);
  expect(loss[0]).toBeGreaterThan(20);
  expect(loss[1]).toBeCloseTo(17.1);
  expect(loss[2]).toBeGreaterThan(5);
  expect(loss[2]).toBeLessThan(10);
  expect(loss[3]).toBeGreaterThan(0);
  expect(loss[3]).toBeLessThan(1.1);
  expect(loss[4]).toBe(0);
  expect(bots[0].vx).toBeGreaterThan(0);
  expect(bots[2].vx).toBeLessThan(bots[0].vx * 0.25);
  expect(game.player.water).toBe(start - 8);
  expect(game.player.pulseCooldown).toBe(5);
});

function bowl(game: Game, launcher: Fight['enemies'][number], fixed = false) {
  const arrival = Math.ceil((launcher.x - game.player.x) / (JET_SPEED * STEP));
  game.step(0, { ...idle, burst: true });
  // Preserve the exact entry gap or tie when testing the collision solver in isolation.
  for (let tick = 1; tick < arrival; tick++) {
    if (fixed) game.stepPractice(STEP, idle);
    else game.step(STEP, idle);
  }
  expect(launcher.hp).toBe(launcher.capacity);
  expect(launcher.vx).toBe(0);
  game.step(STEP, idle);
}

test.each([false, true])(
  'Counterjet bowls two dry contacts on separate ticks (reverse: %s)',
  (reverse) => {
    const { game, add } = yard();
    // Only the courier is within the five-tile shove, outside the damage core.
    const first = add('courier', 4.85);
    const others = [5.67, 6.51, 7.35].map((x, i) => add('clerk', x, 0.5, i + 2));
    const line = [first, ...others];
    for (const bot of line) bot.stun = 1;
    game.enemies.push(...line);
    if (reverse) game.enemies.reverse();
    const losses = () => line.map((bot) => bot.capacity - bot.hp);

    bowl(game, first);
    expect(losses()).toEqual([8, 8, 0, 0]);
    expect(first.vx).toBeCloseTo(0);
    const speed = (45 * (1 - (4.35 / 5) ** 3)) / UNITS.courier.mass;
    expect(others[0].vx).toBeCloseTo(speed * 0.6);
    const skids = game.events.filter((e) => e.kind === 'skid');
    expect(skids).toHaveLength(1);
    const { from, at } = skids[0];
    expect(from!.x).toBeLessThan(at.x);
    game.step(STEP, idle);
    expect(losses()).toEqual([8, 16, 8, 0]);
    for (let i = 0; i < 15; i++) game.step(STEP, idle);
    expect(losses()).toEqual([8, 16, 8, 0]);
    expect(game.events.filter((e) => e.kind === 'skid')).toHaveLength(2);
    expect(line.every((bot) => !bot.directHit && !bot.wet)).toBe(true);
  },
);

test.each(['dozer', 'inspector'] as const)('a %s absorbs a collision without damage', (kind) => {
  const { game, add } = yard();
  const first = add('clerk', 4.85);
  const stop = add(kind, 4.85 + UNITS.clerk.radius + UNITS[kind].radius + 0.05, 0.5, 2);
  game.enemies.push(stop, first);
  bowl(game, first, true);
  expect(first.hp).toBe(first.capacity - 12);
  expect(first.vx).toBeCloseTo(0);
  expect(stop.hp).toBe(stop.capacity);
  expect(stop.vx).toBeCloseTo(0);
});

test('Pulse moves a surviving hull once per tick, then the wall absorbs its launch', () => {
  const { game, add } = yard();
  const bot = add('clerk', 2.2);
  const screened = add('courier', 4.4, 0.5, 2);
  bot.stun = screened.stun = 1;
  game.enemies.push(bot, screened);
  game.map.tiles[cellAt(3.5, 0.5)].solid = true;
  game.step(STEP, { ...idle, pulse: true });
  const hp = bot.hp;
  expect(bot.x).toBeCloseTo(2.2 + 7.3 * 1.2 * STEP);
  expect(bot.vx).toBeCloseTo(7.3 * 1.2 * 0.9);
  for (let i = 0; i < 6; i++) game.step(STEP, idle);
  expect(bot.hp).toBeCloseTo(hp - 12);
  expect(screened.hp).toBe(screened.capacity);
  expect(game.events.filter((e) => e.kind === 'skid')).toHaveLength(1);
});

test('the first ground hull wins a sweep, breaking identical entries by ID', () => {
  const { game, add } = yard();
  const launcher = add('courier', 4.85, 0.5, 5);
  const drone = add('drone', 5.55, 0.5, 1);
  const farther = add('clerk', 5.84, 0.5, 2);
  const first = add('clerk', 5.7, 0.5, 3);
  const tied = add('clerk', 5.7, 0.5, 4);
  game.enemies.push(drone, farther, tied, first, launcher);
  bowl(game, launcher, true);

  expect(first.hp).toBe(first.capacity - 8);
  for (const bot of [drone, farther, tied]) expect(bot.hp).toBe(bot.capacity);
});

test('an expired launch keeps sliding but no longer damages a late contact', () => {
  const { game, add } = yard();
  const first = add('clerk', 4.85);
  const late = add('clerk', 7.69, 0.5, 2);
  first.stun = late.stun = 1;
  game.enemies.push(first, late);
  bowl(game, first);
  for (let i = 1; i < 20; i++) game.step(STEP, idle);

  expect(late.x - first.x).toBeLessThan(2 * UNITS.clerk.radius);
  expect(late.hp).toBe(late.capacity);
  expect(game.events.some((e) => e.kind === 'skid')).toBe(false);
});

test('crowd separation and unarmed external velocity cannot deal collision damage', () => {
  const { game, add } = yard();
  const pack = Array.from({ length: 8 }, (_, i) => add('clerk', 4 + i * 0.35, 0.5, i + 1));
  pack[0].vx = 18;
  game.enemies.push(...pack);
  for (let i = 0; i < 20; i++) game.step(STEP, idle);
  expect(pack.every((bot) => bot.hp === bot.capacity)).toBe(true);
  expect(game.events.some((e) => e.kind === 'skid')).toBe(false);
});

test('ram spends speed in hull-entry order and runs out inside a dense pack', () => {
  const { game, fight, add } = yard();
  const pack = Array.from({ length: 30 }, (_, i) => add('clerk', 1.5 + i * 0.1, 0.5, i + 1));
  fight.enemies.reverse();
  const retained = fight.ramGlide(game.player, { x: 5.5, z: 0.5 }, 13);
  expect(retained * 13).toBeCloseTo(5.5);
  expect(pack[0].hp).toBeLessThanOrEqual(0);
  expect(pack[1].hp).toBeGreaterThan(0);
  for (let i = 1; i < 5; i++) expect(pack[i].hp).toBeLessThan(pack[i + 1].hp);
  expect(pack.slice(6).every((bot) => bot.hp === bot.capacity && bot.vx > 0 && !bot.wet)).toBe(true);
});

test('low-speed glides fan bots out; damage rises continuously with contact speed', () => {
  const { game, fight, add } = yard();
  const left = add('clerk', 2, 0.12, 1);
  const right = add('clerk', 2, 0.88, 2);
  const center = add('clerk', 2, 0.5, 3);
  const from = game.player;
  const to = { x: 3, z: 0.5 };
  expect(fight.ramGlide(from, to, 5)).toBe(1);
  expect(left.vz).toBeLessThan(-1);
  expect(right.vz).toBeGreaterThan(1);
  expect(center.vx).toBeGreaterThan(1);
  expect([left, right, center].every((bot) => bot.hp === bot.capacity)).toBe(true);
  const damage = (speed: number) => {
    fight.enemies.length = 0;
    const target = add('clerk', 2, 0.5);
    target.hp = target.capacity = 100;
    fight.ramGlide(from, to, speed);
    return 100 - target.hp;
  };
  expect(damage(6.5)).toBe(0);
  expect(damage(7)).toBeLessThan(0.2);
  expect(damage(8)).toBeGreaterThan(0.5);
  expect(damage(8)).toBeLessThan(1);
  expect(damage(10)).toBeGreaterThan(damage(8) * 5);
  expect(damage(13)).toBeCloseTo(26.4);
});

test.each(['dozer', 'market'] as const)('ram displaces a %s without crushing it', (kind) => {
  const { game, fight, add } = yard();
  const bot = add(kind, 2.5);
  expect(fight.ramGlide(game.player, { x: 3, z: 0.5 }, 13) * 13).toBeCloseTo(10);
  expect(bot.hp).toBeGreaterThan(bot.capacity * 0.6);
  expect(bot.stun).toBeCloseTo(0.22);
  for (let i = 0; i < 12; i++) fight.step(STEP, idle);
  expect(bot.x).toBeGreaterThan(3.2);
  expect(bot.stun).toBeGreaterThan(0);
});

test.each([0, 1, 2, 3])(
  'held Glide spends momentum and recovers at cruise rate, Momentum Plow %i',
  (rank) => {
    const { game, add } = yard();
    const glide = { ...idle, x: 1, glide: true };
    game.survivors.rank.bumper = rank;
    for (let i = 0; i < 40; i++) game.step(STEP, glide);
    expect(game.player.glideVelocity.x).toBeCloseTo(13);
    for (let i = 0; i < 2; i++) game.enemies.push(add('clerk', game.player.x + 0.6, 0.5, 100 + i));
    game.step(STEP, glide);
    const after = 13 - 2.5 * (1 - 0.15 * rank);
    expect(game.player.glideVelocity.x).toBeCloseTo(after);
    expect(game.events.filter((e) => e.kind === 'ram')).toHaveLength(2);
    game.step(STEP, glide);
    expect(game.player.glideVelocity.x).toBeCloseTo(after + 12 * STEP);
    for (let i = 0; i < 30; i++) game.step(STEP, glide);
    expect(game.player.glideVelocity.x).toBeCloseTo(13);
  },
);

test.each([false, true])('held Glide cannot safely mow down a 30-clerk wall (short: %s)', (short) => {
  const { game, add } = yard(short);
  const glide = { ...idle, x: 1, glide: true };
  game.player.x = -9.5;
  for (let i = 0; i < 40; i++) game.step(STEP, glide);
  expect(game.player.glideVelocity.x).toBeCloseTo(13);
  const pack = Array.from({ length: 30 }, (_, i) =>
    add('clerk', game.player.x + 0.9 + Math.floor(i / 3) * 0.82, 0.5 + ((i % 3) - 1) * 0.72, 101 + i),
  );
  game.enemies.push(...pack);
  let minSpeed = 13;
  for (let i = 0; i < 90; i++) {
    game.step(STEP, glide);
    minSpeed = Math.min(minSpeed, game.player.glideVelocity.x);
  }
  expect(minSpeed).toBeLessThan(6.5);
  expect(pack.filter((bot) => bot.hp <= 0).length).toBeLessThan(10);
  expect(game.player.hp).toBeLessThan(100);
});
