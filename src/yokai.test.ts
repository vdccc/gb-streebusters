import { expect, test } from 'bun:test';
import { idle } from '../scripts/qa-drive';
import { Game, STEP } from './game';
import type { Input } from './model';
import { cellAt, distance } from './world';
import { SLASH_ANGLE, THRUST_TRIGGER, THRUST_DISTANCE } from './yokai';

function advance(game: Game, seconds: number, input: Input = idle) {
  for (let i = 0; i < Math.round(seconds / STEP); i++) game.step(STEP, input);
}

test.each([false, true])('only Yokai practice starts with ten upgrades (short=%s)', (short) => {
  const practice = new Game(short, undefined, false, 1, 'yokai');
  const campaign = new Game(short, undefined, false, 1);
  expect(practice.player.tank).toBe(campaign.player.tank);
  expect(practice.levels).toEqual(campaign.levels);
  expect(campaign.openFieldDraft()).toBe(false);
  for (let i = 10; i > 0; i--) {
    expect(practice.survivors.pending).toBe(i);
    expect(practice.openFieldDraft()).toBe(true);
    const choices = practice.survivors.choices;
    expect(choices).toHaveLength(3);
    expect(practice.chooseFieldCard(choices[i % 3])).toBe(true);
  }
  expect(practice.openFieldDraft()).toBe(false);
});

function duel(seed?: number) {
  const game = new Game(false, seed, false, 1, 'yokai');
  expect(game.completed).toBe(0);
  expect(game.map.district).toBe('canada');
  expect(game.phase).toBe('prep');
  const boss = game.yokai!;
  expect(game.enemies).toHaveLength(0);
  expect(game.landings).toHaveLength(0);
  game.skip();
  return { game, boss, player: game.player };
}

test('reflected spray grows from contact at incoming speed without dealing damage', () => {
  const { game, player, boss } = duel();
  Object.assign(player, { x: boss.x, z: boss.z + 6 });
  expect(boss.deflect(player, boss.x, boss.z + 1, 0, -1, false, { speed: 12, mass: 0.2 })).toBe(true);
  expect(boss.deflection.length).toBe(0);
  advance(game, 2 * STEP);
  expect(boss.deflection.length).toBeCloseTo(0.4);
  expect(player.hp).toBe(100);
});

test('a frontal Railgun discharge deflects and starts a counterthrust on the firing tick', () => {
  const { game, player, boss } = duel();
  Object.assign(player, { x: boss.x, z: boss.z + 6, nozzle: 'hammer', mutator: 'railgun' });
  const shot = { ...idle, aim: boss, spray: true };
  advance(game, 59 * STEP, shot);
  expect(boss.countering).toBe(false);
  game.step(STEP, shot);
  expect(player.railShot?.age).toBe(0);
  expect(boss.parry).toBeGreaterThan(0);
  expect(boss.deflection.length).toBeGreaterThan(0);
  expect(boss.deflection.length).toBeLessThan(2.8);
  expect(boss.countering).toBe(true);
  expect(boss.winding).toBe(false);
  expect(boss.action).toBe('thrust');
  for (const part of boss.targets) expect(part.hp).toBe(part.capacity);
});

test.each(['rear', 'broken arm', 'recovery', 'windup'])('Railgun against Yokai: %s', (state) => {
  const { game, player, boss } = duel();
  const { body, arm } = boss.parts;
  const z = boss.z + (state === 'rear' ? -5 : 5);
  Object.assign(player, { x: boss.x, z, nozzle: 'hammer', mutator: 'railgun', hammerCharge: 1 - STEP });
  if (state === 'broken arm') boss.damage(arm, arm.hp);
  if (state === 'recovery') boss.action = 'recover';
  if (state === 'windup') {
    boss.action = 'slash';
    boss.winding = true;
  }
  game.step(STEP, { ...idle, aim: body, spray: true });
  const parried = state === 'windup' || state === 'broken arm';
  expect(boss.countering).toBe(parried);
  expect(body.capacity - body.hp).toBe(parried ? 0 : 28);
});

test.each([false, true])('sword arm retains short-mode scaling (short=%s)', (short) => {
  const game = new Game(short, 1, false, 1, 'yokai');
  expect(game.yokai!.parts.arm.hp).toBe(Math.round(160 * (short ? 0.72 : 1)));
});

test.each([false, true])('broken arm extends recovery after a counter (berserk=%s)', (berserk) => {
  function recovery(broken: boolean) {
    const { game, boss, player } = duel();
    if (broken) boss.damage(boss.parts.arm, 999);
    if (berserk) {
      boss.damage(boss.parts.body, 999);
      advance(game, 1.6);
    }
    Object.assign(player, { x: boss.x, z: boss.z + 6, nozzle: 'hammer', mutator: 'railgun' });
    player.hammerCharge = 1 - STEP;
    game.step(STEP, { ...idle, aim: boss, spray: true });
    expect(boss.countering).toBe(true);
    for (let i = 0; i < 180 && boss.action !== 'recover'; i++) game.step(STEP, idle);
    expect(boss.action).toBe('recover');
    let ticks = 0;
    while (boss.action === 'recover' && ticks++ < 180) game.step(STEP, idle);
    expect(boss.guarding).toBe(true);
    return ticks;
  }
  expect(recovery(true) - recovery(false)).toBeGreaterThan(0.6 / STEP);
});

test('circling spray turns the guard and triggers an immediate uninterrupted counterthrust', () => {
  const { game, player, boss } = duel();
  const spray = { ...idle, aim: boss, spray: true };
  for (let i = 0; i < 100 && !boss.countering; i++) {
    const angle = i * STEP * 1.35;
    player.x = boss.x + 4 * Math.sin(angle);
    player.z = boss.z + 4 * Math.cos(angle);
    game.step(STEP, spray);
  }
  expect(boss.yaw).toBeGreaterThan(1.5);
  expect(boss.action).toBe('thrust');
  expect(boss.countering).toBe(true);
  expect(boss.winding).toBe(false);
  advance(game, 0.35, spray);
  expect(player.hp).toBe(82);
  for (const part of boss.targets) expect(part.hp).toBe(part.capacity);
});

test.each([0, Math.PI / 2, Math.PI, -Math.PI / 2])(
  'counterthrust sheds continuous spray from %f radians',
  (angle) => {
    const { game, player, boss } = duel();
    Object.assign(player, { x: boss.x, z: boss.z + 5 });
    game.survivors.rank.rust = 1;
    const spray = { ...idle, aim: boss, spray: true };
    for (let i = 0; i < 100 && !boss.countering; i++) game.step(STEP, spray);
    expect(boss.countering).toBe(true);
    const start = boss.z;
    for (let i = 0; i < 30 && boss.countering; i++) {
      player.x = boss.x + 4 * Math.sin(angle);
      player.z = boss.z + 4 * Math.cos(angle);
      game.step(STEP, spray);
    }
    expect(boss.action).toBe('recover');
    expect(boss.z).toBeGreaterThan(start);
    expect(boss.rust).toBe(0);
    for (const part of boss.targets) expect(part.hp).toBe(part.capacity);
    Object.assign(player, { x: boss.x, z: boss.z - 4 });
    advance(game, 0.3, spray);
    expect(boss.parts.body.hp).toBeLessThan(boss.parts.body.capacity);
  },
);

test.each([0.08, 0.22, 0.4])('taps with %f second gaps cannot interrupt every attack', (gap) => {
  const { game, player, boss } = duel();
  Object.assign(player, { x: boss.x, z: boss.z + 4 });
  for (let i = 0; i < 12 && player.hp === 100; i++) {
    advance(game, 0.16, { ...idle, aim: boss, spray: true });
    advance(game, gap);
  }
  expect(player.hp).toBeLessThan(100);
});

test('one-tick gaps between bursts cannot keep Yokai in guard', () => {
  const { game, player, boss } = duel();
  Object.assign(player, { x: boss.x, z: boss.z + 4 });
  for (let i = 0; i < 3; i++) {
    advance(game, 0.6, { ...idle, aim: boss, spray: true });
    game.step(STEP, idle);
  }
  expect(player.hp).toBe(82);
});

test('interrupting spray resets the counter charge', () => {
  const { game, player, boss } = duel();
  Object.assign(player, { x: boss.x, z: boss.z + 4 });
  const spray = { ...idle, aim: boss, spray: true };
  advance(game, 0.8, spray);
  expect(boss.counterCharge).toBeGreaterThan(0.5);
  advance(game, 0.1);
  expect(boss.counterCharge).toBeGreaterThan(0.5);
  advance(game, 0.2);
  expect(boss.counterCharge).toBe(0);
  advance(game, 0.6, spray);
  expect(boss.countering).toBe(false);
});

test('a maskless Yokai detours when a clear shot is too narrow for a long thrust', () => {
  const { game, boss, player } = duel(8192);
  boss.damage(boss.parts.body, 999);
  Object.assign(player, { x: boss.x, z: boss.z + 18 });
  advance(game, 1.6);
  boss.damage(boss.parts.mask, 999);
  game.map.tiles[cellAt(boss.x + 1, boss.z + 4)].solid = true;
  const start = boss.x;
  advance(game, 4);
  expect(Math.abs(boss.x - start)).toBeGreaterThan(0.5);
});

test('breaking the arm interrupts the current guard but leaves the next parry available', () => {
  const { game, player, boss } = duel();
  Object.assign(player, { x: boss.x, z: boss.z + 4 });
  const spray = { ...idle, aim: boss, spray: true };
  advance(game, 0.6, spray);
  expect(boss.action).toBe('guard');
  boss.damage(boss.parts.arm, 999);
  advance(game, 0.8, spray);
  expect(boss.counterCharge).toBe(0);
  expect(boss.parts.body.hp).toBeLessThan(boss.parts.body.capacity);
  advance(game, 0.15, spray);
  expect(boss.parry).toBeGreaterThan(0);
  advance(game, 0.35);
  expect(boss.action).toBe('recover');
  advance(game, 0.8);
  expect(boss.action).toBe('recover');
});

test('Yokai turns a paid frontal jet aside, but a flank jet can damage the arm', () => {
  const { game, boss, player } = duel();
  const { mask, arm } = boss.parts;
  Object.assign(player, { x: boss.x, z: boss.z + 4 });
  expect(boss.targets).not.toContain(mask);
  boss.damage(mask, 10);
  advance(game, 0.7, { ...idle, aim: boss, spray: true });
  expect(boss.action).toBe('guard');
  expect(boss.parts.body.hp).toBe(boss.parts.body.capacity);
  expect(player.water).toBeLessThan(player.tank);
  expect(boss.parry).toBeGreaterThan(0);
  expect(boss.deflection.length).toBeGreaterThan(0);
  expect(mask.hp).toBe(mask.capacity);
  expect(distance(player, player.streamEnd)).toBeLessThan(4);
  game.stopHose();
  Object.assign(player, { x: boss.x + 3, z: arm.z });
  advance(game, 0.25, { ...idle, aim: arm, spray: true });
  expect(arm.hp).toBeLessThan(arm.capacity);
  expect(mask.hp).toBe(mask.capacity);
  boss.damage(arm, arm.hp);
  expect(arm.hp).toBe(0);
  expect(boss.parts.left.hp).toBe(boss.parts.left.capacity);
});

test.each([
  ['slash', 4.7, 15],
  ['thrust', 6.8, 18],
] as const)(
  '%s rolls during the tell, lunges with the blade and stops in recovery',
  (action, gap, damage) => {
    const { game, boss, player } = duel();
    const z = boss.z;
    Object.assign(player, { x: boss.x, z: z + gap });
    advance(game, 0.9);
    expect(boss.z).toBe(z);
    advance(game, 0.2);
    expect(boss.action).toBe(action);
    expect(boss.winding).toBe(true);
    expect(boss.z).toBeGreaterThan(z);
    expect(player.hp).toBe(100);
    const landing = boss.z + boss.remainingLunge;
    for (let i = 0; i < 30 && boss.winding; i++) game.step(STEP, idle);
    const launch = boss.z;
    expect(launch).toBeLessThan(landing);
    advance(game, 0.04);
    expect(boss.z).toBeGreaterThan(launch);
    expect(boss.z).toBeLessThan(landing);
    expect(player.hp).toBe(100);
    advance(game, 0.6);
    expect(boss.z).toBeCloseTo(landing, 6);
    expect(player.hp).toBe(100 - damage);
    expect(boss.action).toBe('recover');
    advance(game, 0.4);
    expect(boss.z).toBeCloseTo(landing, 6);
  },
);

test('a quick thrust reaches a frontal target even at the edge of its range', () => {
  const { game, boss, player } = duel();
  // Guard contact starts the attack facing slightly across the approach lane.
  Object.assign(player, { x: boss.x + 0.95, z: boss.z + Math.sqrt(THRUST_TRIGGER ** 2 - 0.95 ** 2) });
  boss.deflect(player, boss.x, boss.z + 1, 0, -1);
  advance(game, 0.6);
  expect(boss.action).toBe('thrust');
  expect(boss.winding).toBe(true);
  advance(game, 0.2);
  expect(boss.winding).toBe(false);
  expect(player.hp).toBe(100);
  advance(game, 0.35);
  expect(player.hp).toBe(82);
});

test('the outer ten percent is follow-through, not a trigger', () => {
  const { game, player, boss } = duel();
  boss.damage(boss.parts.left, 999);
  boss.damage(boss.parts.right, 999);
  player.x = boss.x;
  for (let i = 0; i < 65; i++) {
    player.z = boss.z + THRUST_TRIGGER + 0.1;
    game.step(STEP, idle);
  }
  expect(boss.action).toBe('hunt');
  player.z = boss.z + THRUST_TRIGGER;
  game.step(STEP, idle);
  expect(boss.action).toBe('thrust');
  player.z = boss.z + THRUST_DISTANCE + 0.1;
  advance(game, 0.8);
  expect(player.hp).toBe(100);
});

test('a committed thrust catches a retreat beyond the trigger range', () => {
  const { game, player, boss } = duel();
  const start = boss.z;
  Object.assign(player, { x: boss.x, z: start + THRUST_TRIGGER });
  advance(game, 1.05);
  expect(boss.action).toBe('thrust');
  player.z = start + THRUST_DISTANCE;
  advance(game, 0.48);
  expect(player.hp).toBe(82);
  expect(boss.z + boss.thrustTip).toBeGreaterThanOrEqual(player.z);
});

test('at the same middle distance Yokai follows a thrust with a longer slash', () => {
  const { game, boss, player } = duel();
  Object.assign(player, { x: boss.x, z: boss.z + 7 });
  advance(game, 1.2);
  expect(boss.action).toBe('thrust');
  advance(game, 0.8);
  player.z = boss.z + 7;
  for (let i = 0; i < 2 / STEP && !boss.winding; i++) game.step(STEP, idle);
  expect(boss.action).toBe('slash');
  expect(boss.winding).toBe(true);
});

test('demolition leaves the duel playable and quadcopter drops refill the main tank automatically', () => {
  const { game, player, boss } = duel();
  const tap = game.map.taps[0];
  game.deployables.push({ kind: 'tap', x: 3, z: 2, hp: 20, capacity: 20 });
  advance(game, 1.3);
  expect(game.map.objectives.every((o) => o.hp === 0)).toBe(true);
  expect(game.map.taps.every((t) => !t.active)).toBe(true);
  expect(game.deployables.some((d) => d.kind === 'tap')).toBe(false);
  expect(game.map.buildings.every((b) => !game.blocked(cellAt(b.x, b.z)))).toBe(true);
  Object.assign(player, { x: tap.x, z: tap.z, water: 10 });
  advance(game, 0.5);
  expect(player.water).toBe(10);
  const pad = boss.supplies.drops[0];
  Object.assign(player, { x: pad.x + 2.1, z: pad.z });
  advance(game, 1.2);
  expect(player.water).toBe(10);
  player.x = pad.x + 2;
  game.step(STEP, idle);
  expect(player.water).toBe(90);
  expect(game.emergencyTanks).toBe(0);
  expect(boss.supplies.drops).not.toContain(pad);
});

test('a full tank preserves the canister and a full reserve rack does not block delivery', () => {
  const { game, player, boss } = duel();
  game.emergencyTanks = game.emergencyTankLimit;
  advance(game, 3);
  const pad = boss.supplies.drops[0];
  Object.assign(player, { x: pad.x, z: pad.z });
  game.step(STEP, idle);
  expect(boss.supplies.drops).toContain(pad);
  player.water -= 20;
  game.step(STEP, idle);
  expect(player.water).toBe(player.tank);
  expect(game.emergencyTanks).toBe(game.emergencyTankLimit);
  expect(boss.supplies.drops).not.toContain(pad);
});

test('the opening strike clears the east snowbank and mill without opening the shoreline', () => {
  const { game, player, boss } = duel();
  const cells = [
    [13.5, 5.5],
    [14.5, 6.5],
    [4.5, -8.5],
    [11.5, 12.5],
    [11.5, 18.5],
  ];
  for (const [x, z] of cells) expect(game.blocked(cellAt(x, z))).toBe(true);
  Object.assign(boss, { x: 16.5, z: 5.5, yaw: -Math.PI / 2 });
  Object.assign(player, { x: 3.5, z: 5.5 });
  advance(game, 2);
  for (const [x, z] of cells) expect(game.blocked(cellAt(x, z))).toBe(false);
  expect(game.blocked(cellAt(34.5, 34.5))).toBe(true);
  expect(boss.x).toBeLessThan(13);
  expect(player.hp).toBe(82);
});

test('a moving Yokai crushes a barricade', () => {
  const game = new Game(false, undefined, false, 1, 'yokai');
  const boss = game.yokai!;
  game.select('barrier');
  const at = { x: boss.x, z: boss.z + 4 };
  expect(game.place(at)).toBe(true);
  game.skip();
  Object.assign(game.player, { x: boss.x, z: boss.z + 10 });
  advance(game, 2.6);
  expect(game.blocked(cellAt(at.x, at.z))).toBe(false);
  expect(boss.z).toBeGreaterThan(at.z);
});

test('a thrust removes street props from collision as well as the scene', () => {
  const { game, boss, player } = duel();
  const prop = game.scenery.props.find((p) => p.x === 4.5 && p.z === 7.5)!;
  Object.assign(boss, { x: prop.x - 4, z: prop.z, yaw: Math.PI / 2 });
  Object.assign(player, { x: prop.x + 6, z: prop.z });
  advance(game, 2.6);
  expect(prop.hp).toBe(0);
  expect(game.blocked(prop.cell)).toBe(false);
  expect(boss.x).toBeGreaterThan(prop.x);
});

test('distant pursuit accelerates and a trackless hull moves only on the sword pull', () => {
  for (const tracks of [2, 0]) {
    const { game, boss, player } = duel();
    if (!tracks) {
      boss.damage(boss.parts.left, 999);
      boss.damage(boss.parts.right, 999);
    }
    const start = boss.z;
    Object.assign(player, { x: boss.x, z: start + 28 });
    advance(game, 0.8);
    if (!tracks) {
      expect(boss.crawlPhase).toBeGreaterThan(0);
      expect(boss.z).toBe(start);
    }
    advance(game, 0.8);
    expect(boss.z - start).toBeGreaterThan(tracks ? 6 : 1.7);
  }
});

test('trackless Yokai follows three flame jets with a dodgeable long thrust', () => {
  const { game, boss, player } = duel();
  for (const part of [boss.parts.left, boss.parts.right, boss.parts.body]) boss.damage(part, 999);
  Object.assign(player, { x: boss.x, z: boss.z + 21 });
  let jets = 0;
  for (let i = 0; i < 14 / STEP && boss.action !== 'thrust'; i++) {
    game.step(STEP, idle);
    if (boss.action === 'flame' && !boss.winding && boss.progress === 0) jets++;
  }
  expect(jets).toBe(3);
  expect(boss.action).toBe('thrust');
  const heading = boss.yaw;
  player.x += 8;
  advance(game, 0.4);
  expect(boss.yaw).toBeGreaterThan(heading);
  expect(boss.yaw - heading).toBeLessThan(0.16);
  const locked = boss.yaw;
  const hp = player.hp;
  player.x -= 16;
  advance(game, 0.4);
  expect(boss.yaw).toBe(locked);
  expect(player.hp).toBe(hp);
});

test('a narrow approach blocks an otherwise clear thrust and stops the tracks', () => {
  const { game, boss, player } = duel();
  Object.assign(player, { x: boss.x, z: boss.z + 7 });
  const start = boss.z;
  advance(game, 0.75);
  game.map.tiles[cellAt(boss.x + 1, start + 3)].solid = true;
  advance(game, 0.6);
  expect(boss.action).toBe('thrust');
  advance(game, 1);
  expect(boss.z).toBeLessThan(start + 2);
  expect(player.hp).toBe(100);
});

test('thrust locks its heading and keeps its stroke after both tracks break', () => {
  const { game, boss, player } = duel();
  Object.assign(player, { x: boss.x, z: boss.z + 6 });
  const z = boss.z;
  advance(game, 1.02);
  const stroke = boss.remainingLunge;
  boss.damage(boss.parts.left, boss.parts.left.hp);
  boss.damage(boss.parts.right, boss.parts.right.hp);
  expect(boss.remainingLunge).toBe(stroke);
  advance(game, 0.7, { ...idle, x: 1 });
  expect(boss.action).toBe('recover');
  expect(boss.yaw).toBe(0);
  expect(player.hp).toBe(100);
  expect(boss.z).toBeGreaterThan(z);
  expect(boss.z).toBeGreaterThanOrEqual(z + stroke - 1e-8);
});

test('a long-range thrust hits once, can be dodged, and cannot pass through a wall', () => {
  for (const mode of ['hit', 'dodge', 'wall'] as const) {
    const { game, boss, player } = duel();
    Object.assign(player, { x: boss.x, z: boss.z + 10 });
    const barrier = cellAt(boss.x, boss.z + 8);
    advance(game, 1.02);
    if (mode === 'wall') game.map.tiles[barrier].solid = true;
    expect(boss.action).toBe('thrust');
    expect(boss.winding).toBe(true);
    const yaw = boss.yaw;
    if (mode === 'dodge') advance(game, 0.5, { ...idle, x: 1 });
    advance(game, mode === 'dodge' ? 0.3 : 0.8);
    expect(boss.yaw).toBe(yaw);
    expect(player.hp).toBe(mode === 'hit' ? 82 : 100);
    if (mode === 'wall') expect(boss.z).toBeLessThan(player.z - 2);
  }
});

test.each([
  [10, 'thrust'],
  [4, 'slash'],
  [7, 'thrust'],
] as const)('broken tracks stop ordinary rolling but keep attack travel at %i tiles', (gap, action) => {
  const { game, player, boss } = duel();
  Object.assign(player, { x: boss.x, z: boss.z + gap });
  const z = boss.z;
  boss.damage(boss.parts.left, 999);
  boss.damage(boss.parts.right, 999);
  advance(game, 0.9);
  expect(boss.z).toBe(z);
  advance(game, 0.2);
  expect(boss.action).toBe(action);
  expect(boss.z).toBeGreaterThan(z);
  advance(game, 1.4);
  expect(player.hp).toBeLessThan(100);
});

test.each(['rust', 'damage'])(
  'losing the case to %s only exposes the cards after the sword exchange',
  (method) => {
    const { game, boss, player } = duel();
    const { body, core, left, right, arm } = boss.parts;
    // Survive repeated spins with the unupgraded practice hose.
    boss.damage(arm, arm.hp);
    boss.damage(left, left.hp);
    boss.damage(right, right.hp);
    if (method === 'rust') game.survivors.rank.rust = 1;
    Object.assign(player, { x: boss.x, z: boss.z - 3.5 });
    const spray = { ...idle, spray: true, aim: boss };
    // Stay behind the turning machine; a frontal shot would hit its mask.
    for (let i = 0; i < 12 / STEP && !boss.berserk; i++) {
      player.x = boss.x - 3.5 * Math.sin(boss.yaw);
      player.z = boss.z - 3.5 * Math.cos(boss.yaw);
      game.step(STEP, spray);
    }
    expect(body.hp).toBe(0);
    expect(boss.rust).toBeCloseTo(method === 'rust' ? 1 : 0);
    if (method === 'rust') expect(game.timer).toBeLessThan(2);
    else expect(game.timer).toBeGreaterThan(5);
    expect(game.evicted).toBe(false);
    expect(boss.action).toBe('draw');
    expect(boss.drop?.age).toBeGreaterThan(0);
    advance(game, 1.4, spray);
    expect(core.hp).toBe(core.capacity);
    advance(game, 0.3, spray);
    expect(boss.targets).toContain(boss.parts.mask);
    expect(core.hp).toBeLessThan(core.capacity);
    expect(game.phase).toBe('combat');
  },
);

function spinDuel(berserk: boolean) {
  const run = duel();
  const { game, player, boss } = run;
  if (berserk) boss.damage(boss.parts.body, 999);
  Object.assign(player, { x: boss.x, z: boss.z + 4 });
  advance(game, berserk ? 1.86 : 0.9);
  player.z = boss.z - 4;
  advance(game, 0.2);
  expect(boss.action).toBe('spin');
  expect(boss.winding).toBe(true);
  return run;
}

test.each([false, true])('three accelerating rotations with one warning, berserk=%s', (berserk) => {
  const { game, boss, player } = spinDuel(berserk);
  for (let i = 0; i < 60 && boss.winding; i++) game.step(STEP, idle);
  const start = boss.bladeAngle;
  const turns = [0, 0, 0];
  for (let i = 0; i < 150 && boss.action === 'spin'; i++) {
    expect(boss.winding).toBe(false);
    const turn = Math.floor((start - boss.bladeAngle + 1e-8) / (2 * Math.PI));
    turns[turn]++;
    game.step(STEP, idle);
  }
  expect(turns[0]).toBeGreaterThan(turns[1]);
  expect(turns[1]).toBeGreaterThan(turns[2]);
  expect(turns[2]).toBeGreaterThan(0);
  expect(boss.action).toBe('recover');
  expect(player.hp).toBe(34);
});

test.each([false, true])('never starts a spin in the forward sector, berserk=%s', (berserk) => {
  const { game, boss, player } = duel();
  if (berserk) boss.damage(boss.parts.body, 999);
  Object.assign(player, { x: boss.x, z: boss.z + 4 });
  for (let i = 0; i < 360; i++) {
    game.step(STEP, idle);
    expect(boss.action).not.toBe('spin');
  }
});

test.each([
  [11.5, 78],
  [11.51, 100],
])('spin boundary at %f tiles matches its warning', (radius, hp) => {
  const { game, boss, player } = spinDuel(true);
  expect(boss.reach).toBe(11.5);
  Object.assign(player, { x: boss.x, z: boss.z + radius });
  advance(game, 1.1);
  expect(player.hp).toBe(hp);
});

test('the mask fires a water-blockable jet after the spin', () => {
  const { game, boss, player } = spinDuel(true);
  const { mask } = boss.parts;
  player.z = boss.z - 13;
  for (let i = 0; i < 180 && boss.action === 'spin'; i++) game.step(STEP, idle);
  player.x = boss.x + Math.sin(boss.yaw) * 5;
  player.z = boss.z + Math.cos(boss.yaw) * 5;
  advance(game, 1.1);
  const flameStart = boss.z;
  expect(boss.action).toBe('flame');
  expect(boss.winding).toBe(true);
  advance(game, 0.85, { ...idle, aim: mask, spray: true });
  expect(boss.z).toBeGreaterThan(flameStart);
  expect(game.flameJet?.clash).toBeDefined();
  expect(player.hp).toBe(100);
  boss.damage(mask, mask.hp);
  game.step(STEP, idle);
  expect(game.flameJet).toBeUndefined();
  expect(boss.action).toBe('recover');
});

test('mask closes from 27 tiles until a stationary target is inside actual flame reach', () => {
  const { game, boss, player } = duel(1);
  boss.damage(boss.parts.body, 999);
  Object.assign(player, { x: boss.x, z: boss.z + 27 });
  for (let i = 0; i < 300 && boss.action !== 'flame'; i++) game.step(STEP, idle);
  expect(boss.action).toBe('flame');
  expect(boss.reach).toBeCloseTo(25.26);
  expect(player.z - boss.z).toBeLessThanOrEqual(boss.reach);
  advance(game, 1.25);
  expect(player.hp).toBeLessThan(100);
});

test('after long-range fire Yokai closes for a thrust instead of repeating fire', () => {
  const { game, boss, player } = duel(1);
  boss.damage(boss.parts.body, 999);
  Object.assign(player, { x: boss.x, z: boss.z + 17 });
  advance(game, 3);
  expect(boss.action).toBe('flame');
  advance(game, 1);
  for (let i = 0; i < 300 && !boss.winding; i++) game.step(STEP, idle);
  expect(boss.action).toBe('thrust');
});

test.each([true, false])('long-range berserk choice respects working tracks: %s', (mobile) => {
  const { game, boss, player } = duel(8192);
  if (!mobile) {
    boss.damage(boss.parts.left, 999);
    boss.damage(boss.parts.right, 999);
  }
  boss.damage(boss.parts.body, 999);
  Object.assign(player, { x: boss.x, z: boss.z + 21 });
  advance(game, 2.1);
  expect(boss.action).toBe(mobile ? 'thrust' : 'flame');
  expect(boss.winding).toBe(true);
  expect(boss.remainingLunge + boss.reach).toBeGreaterThanOrEqual(distance(boss, player));
  advance(game, 1.2);
  expect(player.hp).toBeLessThan(100);
});

test('mask fire reaches distant targets for one second and turns behind a sidestep', () => {
  const { game, boss, player } = duel(1);
  boss.damage(boss.parts.body, 999);
  Object.assign(player, { x: boss.x, z: boss.z + 21 });
  for (let i = 0; i < 200 && !game.flameJet; i++) game.step(STEP, idle);
  advance(game, 0.1);
  expect(game.flameJet!.length).toBeLessThan(10);
  expect(player.hp).toBe(100);
  advance(game, 0.4);
  expect(game.flameJet!.length).toBeCloseTo(24);
  expect(player.hp).toBeLessThan(100);
  player.x += 7;
  advance(game, 0.2);
  expect(boss.yaw).toBeGreaterThan(0);
  expect(boss.yaw).toBeLessThan(Math.atan2(7, 21));
  expect(game.flameJet!.dx).toBeCloseTo(Math.sin(boss.yaw));
  advance(game, 0.28);
  expect(game.flameJet).toBeDefined();
  advance(game, 0.02);
  expect(game.flameJet).toBeUndefined();
});

test('berserk thrust chains two opposite cuts without a recovery between strikes', () => {
  const game = new Game(false, 8192, false, 1, 'yokai');
  game.skip();
  const boss = game.yokai!;
  boss.damage(boss.parts.body, 999);
  Object.assign(game.player, { x: boss.x, z: boss.z + 10 });
  advance(game, 2.1);
  expect(boss.action).toBe('thrust');
  const phases = new Set<string>();
  const dashes: number[] = [];
  let start = 0;
  for (let i = 0; i < 100; i++) {
    game.step(STEP, idle);
    if (boss.action === 'recover') break;
    if (boss.action === 'thrust') continue;
    expect(boss.action).toBe('slash');
    if (boss.winding && boss.progress === 0) start = boss.z;
    if (!boss.winding && boss.progress === 0) dashes.push(boss.z - start);
    if (!boss.winding) phases.add(boss.backhand ? 'backhand' : 'forehand');
  }
  expect([...phases]).toEqual(['forehand', 'backhand']);
  expect(dashes).toHaveLength(2);
  for (const dash of dashes) expect(dash).toBeGreaterThan(1);
  expect(boss.action).toBe('recover');
  expect(game.player.hp).toBeLessThan(82);
});

test('the return slash turns toward a sidestep gradually, then locks its heading', () => {
  const game = new Game(false, 8192, false, 1, 'yokai');
  game.skip();
  const boss = game.yokai!;
  boss.damage(boss.parts.body, 999);
  Object.assign(game.player, { x: boss.x, z: boss.z + 10 });
  advance(game, 2.8);
  expect(boss.action).toBe('slash');
  expect(boss.backhand).toBe(false);
  Object.assign(game.player, { x: boss.x + 3, z: boss.z + 3 });
  const yaw = boss.yaw;
  for (let i = 0; i < 30 && !boss.backhand; i++) game.step(STEP, idle);
  expect(boss.backhand).toBe(true);
  expect(boss.yaw).toBeGreaterThan(yaw);
  expect(boss.yaw).toBeLessThan(Math.PI / 4);
  const turn = boss.yaw;
  advance(game, 0.14);
  expect(boss.winding).toBe(false);
  expect(boss.yaw).toBeGreaterThan(turn);
  const locked = boss.yaw;
  game.player.x = boss.x - 3;
  advance(game, 0.1);
  expect(boss.yaw).toBe(locked);
});

test('berserk ranged attacks can use either blade or mask', () => {
  const moves = new Set<string>();
  for (const seed of [1, 8192]) {
    const game = new Game(false, seed, false, 1, 'yokai');
    game.skip();
    const boss = game.yokai!;
    boss.damage(boss.parts.body, 999);
    Object.assign(game.player, { x: boss.x, z: boss.z + 10 });
    advance(game, 2.1);
    moves.add(boss.action);
  }
  expect(moves).toEqual(new Set(['flame', 'thrust']));
});

test('unopposed mask flame hurts and a fallen mech cannot win by waiting out the clock', () => {
  const { game, boss, player } = duel();
  boss.damage(boss.parts.body, boss.parts.body.hp);
  Object.assign(player, { x: boss.x, z: boss.z + 17, hp: 1 });
  advance(game, 3.2);
  expect(game.phase).toBe('defeat');
  expect(game.yokai).toBeUndefined();
  expect(game.flameJet).toBeUndefined();
  expect(game.evicted).toBe(false);
});

test('an intact sword cannot block frontal body hits during ordinary recovery', () => {
  const { game, boss, player } = duel();
  Object.assign(player, { x: boss.x, z: boss.z + 4 });
  boss.action = 'recover';
  const { body } = boss.parts;
  advance(game, 0.2, { ...idle, aim: body, spray: true });
  expect(boss.parry).toBe(0);
  expect(body.hp).toBeLessThan(body.capacity);
});

test('berserk cuts reacquire a player behind the thrust and across the return arc', () => {
  const game = new Game(false, 8192, false, 1, 'yokai');
  game.skip();
  const boss = game.yokai!,
    p = game.player;
  boss.damage(boss.parts.body, 999);
  Object.assign(p, { x: boss.x, z: boss.z + 10 });
  advance(game, 2.1);
  for (let i = 0; i < 60 && boss.action === 'thrust' && (boss.winding || boss.progress < 0.68); i++)
    game.step(STEP, idle);
  expect(boss.action).toBe('thrust');
  for (const backhand of [false, true]) {
    const bearing = boss.yaw + 2.9;
    Object.assign(p, { x: boss.x + 3 * Math.sin(bearing), z: boss.z + 3 * Math.cos(bearing) });
    for (let i = 0; i < 40; i++) {
      game.step(STEP, idle);
      if (
        boss.action === 'slash' &&
        !boss.winding &&
        boss.backhand === backhand &&
        boss.progress >= (backhand ? 0.25 : 0)
      )
        break;
    }
    expect(boss.action).toBe('slash');
    expect(boss.backhand).toBe(backhand);
    const delta = Math.atan2(p.x - boss.x, p.z - boss.z) - boss.yaw;
    expect(Math.cos(delta)).toBeGreaterThan(Math.cos(SLASH_ANGLE));
    if (!backhand) advance(game, 0.13);
  }
});
