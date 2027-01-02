import { expect, test } from 'bun:test';
import { Game, STEP } from './game';
import { CONDUCTOR_CAPACITOR_MAX } from './movement';
import type { Input } from './model';
import { readPair } from './nozzle-pair';
import { NOZZLE_ORDER, type Mutator, type NozzleId } from './nozzles';
import { MAX_SPLASHES } from './splash';
import { cellAt } from './world';

const spray: Input = { x: 0, z: 0, aim: { x: 10, z: 0.5 }, spray: true, pulse: false, burst: false };
const idle = { ...spray, spray: false };

function yard(nozzle: NozzleId = 'narrow', mutator: Mutator = 'standard') {
  const game = new Game(true, 23);
  game.skip();
  const fight = game['fight'];
  fight.landings.clear();
  fight['local'].clear();
  fight.airdrops.length = 0;
  game.scenery.impact({ x: 0, z: 0 }, 64, 250);
  for (const tile of game.map.tiles) tile.solid = false;
  Object.assign(game.player, { x: 0.5, z: 0.5, nozzle, mutator });
  return game;
}

function bot(game: Game, x: number, z: number) {
  game['fight']['spawn']('clerk', { x, z });
  const unit = game.enemies.at(-1)!;
  Object.assign(unit, { stun: 5, hp: 100, capacity: 100 });
  return unit;
}

function run(game: Game, ticks: number, input = idle) {
  for (let i = 0; i < ticks; i++) game.step(STEP, input);
}

function launch(game: Game) {
  const primary = bot(game, 3.5, 0.5);
  const neighbor = bot(game, 3.5, 2.9);
  game.step(STEP, spray);
  for (let i = 0; i < 10 && !game.splashes.length; i++) game.step(STEP, idle);
  expect(game.splashes).toHaveLength(1);
  return { primary, neighbor };
}

for (const nozzle of NOZZLE_ORDER.filter((id) => id !== 'conductor' && id !== 'W03' && id !== 'W06')) {
  test(`${nozzle} direct impact launches real drops, never on a dry trigger`, () => {
    const standpipe = nozzle === 'W08';
    const distance = standpipe ? 8.5 : 3.5;
    const aim = standpipe ? { x: distance, z: 0.5 } : spray.aim;
    const input = { ...spray, aim };
    const game = yard(nozzle);
    game.player.aim = { ...aim };
    const primary = bot(game, distance, 0.5);
    const neighbor = bot(game, distance, 2.9);
    game.player.water = 0;
    for (let i = 0; i < 10; i++) game.step(STEP, input);
    expect(game.splashes).toHaveLength(0);
    expect(game.events.some((event) => event.kind === 'waterHit')).toBe(false);
    game.player.water = game.player.tank;
    for (let i = 0; i < 45 && !game.splashes.length; i++) game.step(STEP, input);
    expect(primary.hp).toBeLessThan(100);
    expect(game.splashes.some((drop) => drop.source === nozzle)).toBe(true);
    expect(neighbor.wet).toBe(0);
    expect(neighbor.hp).toBe(100);
  });
}

test('Hydrogenic bubble contact neither launches drops nor soaks before a shock burst', () => {
  const input = { ...spray, aim: { x: 3.5, z: 0.5 } };
  const game = yard('W06');
  game.player.aim = { ...input.aim };
  const primary = bot(game, 3.5, 0.5);
  const neighbor = bot(game, 3.5, 3.5);
  for (let i = 0; i < 120; i++) game.step(STEP, input);
  expect(primary.hp).toBeLessThan(100);
  expect(primary.wet).toBe(0);
  expect(primary.soak ?? 0).toBe(0);
  expect(neighbor.wet).toBe(0);
  expect(game.splashes).toHaveLength(0);
});

test('W03 Baller launches drops only on its range-limit burst, never on a dry trigger', () => {
  const input = { ...spray, aim: { x: 10, z: 0.5 } };
  const game = yard('W03');
  game.player.aim = { ...input.aim };
  const primary = bot(game, 3.5, 0.5);
  const neighbor = bot(game, 10.5, 4.5);
  game.player.water = 0;
  for (let i = 0; i < 10; i++) game.step(STEP, input);
  expect(game.splashes).toHaveLength(0);
  expect(game.events.some((event) => event.kind === 'waterHit')).toBe(false);
  // Let the weak dry-trickle packets clear before testing the paid Baller.
  run(game, 16);
  game.player.water = game.player.tank;
  primary.hp = primary.capacity;
  // The ball rolls for ~24 ticks before its burst at 9.5 tiles; no drops land before then.
  for (let i = 0; i < 20; i++) game.step(STEP, input);
  expect(primary.hp).toBe(primary.capacity);
  expect(game.splashes).toHaveLength(0);
  let burst = false;
  for (let i = 0; i < 25 && !burst; i++) {
    game.events.length = 0;
    game.step(STEP, input);
    burst = game.events.some((event) => event.kind === 'burst');
  }
  expect(burst).toBeTrue();
  expect(primary.hp).toBeLessThan(100);
  expect(game.splashes.some((drop) => drop.source === 'W03')).toBeTrue();
  expect(neighbor.hp).toBe(100);
});

test('Conductor arcs a target for a little damage without launching water drops', () => {
  const game = yard('conductor');
  const primary = bot(game, 3.5, 0.5);
  game.step(STEP, spray);
  expect(primary.hp).toBeCloseTo(99.68, 8);
  expect(game.events.filter((event) => event.kind === 'arc')).toHaveLength(1);
  expect(game.splashes).toHaveLength(0);
  expect(primary.wet).toBe(0);
  expect(game.player.water).toBe(game.player.tank);
  expect(game.liters).toBe(0);
  expect(game.player.capacitor).toBeLessThan(CONDUCTOR_CAPACITOR_MAX);
});

test.each(['gau', 'railgun'] as const)('Hammer %s splashes only from a paid impact', (mod) => {
  const game = yard('hammer', mod);
  bot(game, 3.5, 0.5);
  const neighbor = bot(game, 3.5, 2.9);
  for (let i = 0; i < 100 && !game.splashes.length; i++) game.step(STEP, spray);
  expect(game.splashes[0]?.source).toBe(mod);
  run(game, 14);
  expect(neighbor.soak).toBeGreaterThan(0);
  expect(neighbor.wet).toBe(0);
  expect(neighbor.hp).toBe(100);
});

test('a paid hit launches finite droplets that only wet, after release and a real swap', () => {
  const game = yard();
  const pair = readPair({ slots: ['narrow', 'conductor'] });
  game.equip(pair);
  game.survivors.rank.rust = 1;
  const { primary, neighbor } = launch(game);
  const untouched = bot(game, 3.5, 4.5);
  const hp = primary.hp;
  const drop = game.splashes[0];
  expect(drop.travel).toBe(0);
  expect(drop.mass).toBeGreaterThan(0);
  game.equip({ ...pair, active: 1 });
  game.step(STEP, idle);
  expect(drop.travel).toBeCloseTo(16 * STEP);
  run(game, 5);
  expect(neighbor.wet).toBe(0);
  run(game, 6);
  expect(primary.hp).toBe(hp);
  expect(neighbor.soak).toBeGreaterThan(0);
  expect(neighbor.wet).toBe(0);
  expect([neighbor.hp, neighbor.vx, neighbor.vz]).toEqual([100, 0, 0]);
  expect(neighbor.directHit).toBeUndefined();
  expect(neighbor.corrosion).toBeUndefined();
  expect(untouched.wet).toBe(0);
  expect(game.splashes).toHaveLength(0);
  expect(game.events.some((event) => event.kind === 'arc')).toBe(false);
  primary.wet = 1;
  neighbor.wet = 1;
  game.step(STEP, spray);
  run(game, 5);
  expect(neighbor.hp).toBe(94);
  expect(untouched.wet).toBe(0);
  expect(untouched.hp).toBeCloseTo(99.76, 8);
  expect(game.events.filter((event) => event.kind === 'arc')).toHaveLength(3);
});

test.each(['wall', 'screen', 'intercept', 'dodge'] as const)(
  'splash arrival checks the current lane: %s',
  (mode) => {
    const game = yard();
    const { neighbor } = launch(game);
    run(game, 1);
    if (mode === 'wall') game.map.tiles[cellAt(3.5, 1.5)].solid = true;
    if (mode === 'screen') {
      const bounds = { minX: 3, maxX: 4, minZ: 1.5, maxZ: 1.55 };
      game.covers.push({ id: 1, kind: 'screen', current: bounds, previous: bounds });
    }
    if (mode === 'dodge') neighbor.x += 1.5;
    const blocker = mode === 'intercept' ? bot(game, 3.5, 1.8) : undefined;
    run(game, 16);
    expect(neighbor.wet).toBe(0);
    expect(neighbor.hp).toBe(100);
    if (blocker) {
      expect(blocker.soak).toBeGreaterThan(0);
      expect(blocker.wet).toBe(0);
      expect(blocker.hp).toBe(100);
    }
    expect(game.splashes).toHaveLength(0);
  },
);

test('a ranged drop adds soak at impact after release and Conductor then jumps to a soaked hull', () => {
  const game = yard();
  const pair = readPair({ slots: ['narrow', 'conductor'] });
  game.equip(pair);
  const primary = bot(game, 3.5, 0.5);
  const neighbor = bot(game, 11, 0.5);
  primary.stun = neighbor.stun = 0;
  const shielded = bot(game, 3.5, -6.5);
  game.map.tiles[cellAt(3.5, -3.5)].solid = true;
  game.map.tiles[cellAt(4.5, -3.5)].solid = true;
  game.step(STEP, spray);
  for (let i = 0; i < 10 && !game.splashes.length; i++) game.step(STEP, idle);
  expect(game.splashes).toHaveLength(1);
  expect(primary.soak).toBeGreaterThan(0);
  expect(primary.wet).toBe(0);
  game.equip({ ...pair, active: 1 });
  run(game, 22);
  expect(game.splashes[0].travel).toBeCloseTo(22 * 16 * STEP);
  expect(neighbor.wet).toBe(0);
  run(game, 6);
  expect(neighbor.x).toBeLessThan(11);
  expect(neighbor.soak).toBeGreaterThan(0);
  expect(neighbor.wet).toBe(0);
  expect(neighbor.hp).toBe(100);
  expect(neighbor.directHit).toBeUndefined();
  expect(shielded.soak ?? 0).toBe(0);
  expect(shielded.wet).toBe(0);
  expect(game.splashes).toHaveLength(0);
  Object.assign(primary, { x: 3.5, z: 0.5, stun: 5, wet: 1 });
  Object.assign(neighbor, { x: 6.5, z: 0.5, stun: 5, wet: 1 });
  game.events.length = 0;
  game.step(STEP, spray);
  expect(neighbor.hp).toBe(94);
  expect(shielded.hp).toBe(100);
  expect(game.events.filter((event) => event.kind === 'arc')).toHaveLength(2);
  expect(game.events.filter((event) => event.kind === 'crackle')).toHaveLength(1);
});

test('a wall raised during a seven-tile flight catches the water before the target', () => {
  const game = yard();
  bot(game, 3.5, 0.5);
  const neighbor = bot(game, 3.5, 7.5);
  game.step(STEP, spray);
  run(game, 16);
  expect(game.splashes[0].travel).toBeGreaterThan(2);
  game.map.tiles[cellAt(3.5, 5.5)].solid = true;
  run(game, 17);
  expect(neighbor.wet).toBe(0);
  expect(neighbor.hp).toBe(100);
  expect(game.splashes).toHaveLength(0);
});

test('a queue behind a near hull cannot monopolize the three launch lanes', () => {
  const game = yard();
  bot(game, 3.5, 0.5);
  const near = bot(game, 3.5, 2);
  const hidden = [bot(game, 3.5, 3), bot(game, 3.5, 4)];
  const left = bot(game, 3.5, -4.5);
  const right = bot(game, 7.5, 4.5);
  game.step(STEP, spray);
  run(game, 6);
  expect(game.splashes).toHaveLength(3);
  run(game, 20);
  expect([near, left, right].every((unit) => (unit.soak ?? 0) > 0 && unit.wet === 0)).toBe(true);
  expect([near, left, right].every((unit) => unit.hp === 100)).toBe(true);
  expect(hidden.map((unit) => unit.wet)).toEqual([0, 0]);
});

test.each(['M16', 'M17', 'M18'] as const)('%s falls back to a standard Conductor stream', (mod) => {
  const game = yard();
  const pair = readPair({ slots: ['narrow', 'conductor'], mutators: ['standard', mod] });
  expect(pair.mutators).toEqual(['standard', 'standard']);
  game.equip(pair);
  const primary = bot(game, 3.5, 0.5);
  const pack = [bot(game, 3.5, 1.6), bot(game, 3.5, -0.9), bot(game, 5, 2)];
  run(game, 90, spray);
  Object.assign(primary, { x: 3.5, z: 0.5, vx: 0, vz: 0 });
  expect(pack.every((unit) => unit.wet > 0 && unit.hp === 100)).toBe(true);
  game.equip({ ...pair, active: 1 });
  game.survivors.capacitorCharge = 2;
  game.threats.push({
    x: 3,
    z: 2,
    dx: 1,
    dz: 0,
    mass: 0.1,
    speed: 1,
    damage: 5,
    remaining: 5,
    pass: 'new',
  });
  run(game, 8, spray);
  expect(pack.map((unit) => unit.hp)).toEqual([91, 91, 91]);
  expect(game.survivors.capacitorCharge).toBe(1);
  expect(game.threats).toHaveLength(1);
});

test('Storm Grate emits drops on its wet flank but not from damaging dry lanes', () => {
  const game = yard('wide', 'M08');
  const center = bot(game, 4.5, 0.5);
  const flank = bot(game, 4.5, 0.5 - 4 * Math.tan(0.48));
  const side = bot(game, 4.5, -3);
  run(game, 9, spray);
  expect(center.hp).toBeLessThan(100);
  expect(center.wet).toBe(0);
  expect(flank.hp).toBe(100);
  expect(flank.soak).toBeGreaterThan(0);
  expect(flank.wet).toBe(0);
  expect(game.splashes.some((drop) => drop.uz < 0 && drop.z < flank.z)).toBe(true);
  expect(game.splashes.every((drop) => Math.abs(drop.z - center.z) > 0.5)).toBe(true);
  run(game, 6);
  expect(side.soak).toBeGreaterThan(0);
  expect(side.wet).toBe(0);
  expect(side.hp).toBe(100);
});

test('aiming outside the Conductor cone shoots empty air without zapping or spending a Bank charge', () => {
  const game = yard('conductor');
  const neighbor = bot(game, 0.5, 5.5);
  game.survivors.capacitorCharge = 2;
  const water = game.player.water;
  run(game, 35, spray);
  expect(game.splashes).toHaveLength(0);
  expect(game.events.filter((event) => event.kind === 'arc')).toHaveLength(35);
  expect(game.events.some((event) => event.kind === 'waterHit')).toBe(false);
  expect(game.events.some((event) => event.kind === 'crackle')).toBe(false);
  expect(neighbor.wet).toBe(0);
  expect(neighbor.hp).toBe(100);
  expect(game.survivors.capacitorCharge).toBe(2);
  expect(game.player.water).toBe(water);
  expect(game.liters).toBe(0);
  expect(game.player.capacitor).toBeLessThan(CONDUCTOR_CAPACITOR_MAX);
  expect(game.player.spraying).toBe(true);
});

test.each(['narrow', 'wide', 'rotary'] as const)(
  'held %s hits give a single restrained cue per 36 ticks and only on impact',
  (nozzle) => {
    const game = yard(nozzle, nozzle === 'rotary' ? 'octo' : 'standard');
    const primary = bot(game, 1.8, 0.5);
    const cues: number[] = [];
    let ready = 0;
    for (let tick = 0; tick < 84; tick++) {
      const before = primary.hp;
      game.events.length = 0;
      game.step(STEP, spray);
      const expected = primary.hp < before && tick >= ready;
      if (expected) ready = tick + 36;
      expect(game.events.filter((e) => e.kind === 'waterHit')).toHaveLength(expected ? 1 : 0);
      for (const event of game.events) {
        if (event.kind !== 'waterHit') continue;
        expect(primary.hp).toBeLessThan(before);
        cues.push(tick);
      }
      expect(game.splashes).toHaveLength(0);
    }
    expect(cues).toHaveLength(3);
    game.events.length = 0;
    run(game, 48);
    expect(game.events.some((event) => event.kind === 'waterHit')).toBe(false);
  },
);

test('a held jet only launches a new volley at dry targets on a fresh impact', () => {
  const game = yard();
  const { neighbor } = launch(game);
  run(game, 10, spray);
  expect(neighbor.soak).toBeGreaterThan(0);
  expect(neighbor.wet).toBe(0);
  expect(game.events.some((event) => event.kind === 'splash' || event.kind === 'waterHit')).toBe(false);
  for (let i = 0; i < 160 && neighbor.wet <= 0; i++) game.step(STEP, spray);
  expect(neighbor.wet).toBeGreaterThan(0);
  game.events.length = 0;
  run(game, 40, spray);
  expect(game.events.some((event) => event.kind === 'splash')).toBe(false);
  expect(game.splashes).toHaveLength(0);
  run(game, 180);
  expect(neighbor.wet).toBe(0);
  for (let i = 0; i < 15 && !game.splashes.length; i++) game.step(STEP, spray);
  expect(game.splashes).toHaveLength(1);
});

test('already-soaked neighbors do not attract drops and drying cannot trigger an idle jet', () => {
  const game = yard();
  bot(game, 3.5, 0.5);
  const neighbor = bot(game, 3.5, 2.9);
  neighbor.wet = 1;
  game.step(STEP, spray);
  run(game, 5);
  expect(game.splashes).toHaveLength(0);
  expect(game.events.filter((event) => event.kind === 'waterHit')).toHaveLength(1);
  run(game, 170);
  expect(neighbor.wet).toBe(0);
  expect(game.events.filter((event) => event.kind === 'waterHit')).toHaveLength(1);
  game.step(STEP, spray);
  run(game, 5);
  expect(game.splashes).toHaveLength(1);
});

test('Fan volleys reserve each dry recipient once, even across adjacent primary contacts', () => {
  const game = yard('wide');
  bot(game, 4.5, -0.5);
  bot(game, 4.5, 1.5);
  const receiver = bot(game, 1, 5);
  let aiming = 0;
  for (let i = 0; i < 32; i++) {
    game.step(STEP, spray);
    for (const shot of game.splashes) {
      if (shot.travel) continue;
      if (Math.abs(shot.x + shot.ux * shot.range - receiver.x) < 0.01) aiming++;
    }
  }
  expect(aiming).toBe(1);
  expect(receiver.soak).toBeGreaterThan(0);
  expect(receiver.wet).toBe(0);
  expect(receiver.hp).toBe(100);
});

test('a late interception releases the intended recipient for the next physical hit', () => {
  const game = yard();
  const { neighbor } = launch(game);
  const blocker = bot(game, 3.5, 1.8);
  run(game, 12);
  expect(blocker.soak).toBeGreaterThan(0);
  expect(blocker.wet).toBe(0);
  expect(neighbor.wet).toBe(0);
  blocker.x -= 2;
  run(game, 25);
  game.step(STEP, spray);
  run(game, 15);
  expect(neighbor.soak).toBeGreaterThan(0);
  expect(neighbor.wet).toBe(0);
  expect(neighbor.hp).toBe(100);
});

test.each(['wall', 'range'])('GAU %s expiry is not a water hit or a splash', (mode) => {
  const game = yard('hammer', 'gau');
  if (mode === 'wall') game.map.tiles[cellAt(3.5, 0.5)].solid = true;
  bot(game, 4.5, 1.8);
  run(game, 24, spray);
  run(game, 24);
  expect(game.liters).toBeGreaterThan(0);
  expect(game.events.some((event) => event.kind === 'splash' || event.kind === 'waterHit')).toBe(false);
  expect(game.splashes).toHaveLength(0);
});

test('draft pauses airborne drops; practice reset abandons the previous volley', () => {
  const game = yard();
  game.survivors.xp = game.survivors.goal;
  launch(game);
  expect(game.openFieldDraft()).toBe(true);
  run(game, 25);
  expect(game.splashes[0].travel).toBe(0);
  expect(game.closeFieldDraft()).toBe(true);
  game.resetPractice([], 4);
  expect(game.splashes).toHaveLength(0);
  const replacement = bot(game, 3.5, 2.9);
  for (let i = 0; i < 20; i++) game.stepPractice(STEP, idle);
  expect(replacement.wet).toBe(0);
});

test.each(['triple', 'wide', 'rotary'] as const)(
  '%s crosses all three plates and keeps full reach',
  (nozzle) => {
    const game = yard(nozzle);
    game.resetPractice([-1.28, 0, 1.28], 4);
    const input = { ...spray, aim: { x: 0.5, z: 12 } };
    let reach = 0;
    game.stepPractice(0, idle);
    expect(game.splashes).toHaveLength(0);
    for (let i = 0; i < 86; i++) {
      game.stepPractice(STEP, input);
      for (const pose of game.flights) reach = Math.max(reach, pose.travel);
    }
    expect(reach).toBeCloseTo(7.6 * game.rules.nozzle[nozzle].reach);
    expect(game.enemies.every((plate) => plate.directHit && plate.hp < plate.capacity)).toBe(true);
  },
);

test('Needle calibration hits one plate; both other plates soak without registering hits', () => {
  const game = yard();
  game.resetPractice([-1.28, 0, 1.28], 4);
  const center = { ...spray, aim: { x: 0.5, z: 9 } };
  game.stepPractice(STEP, center);
  for (let i = 0; i < 14; i++) game.stepPractice(STEP, idle);
  expect(game.enemies.map((unit) => !!unit.directHit)).toEqual([false, true, false]);
  const [left, middle, right] = game.enemies;
  expect([left.soak ?? 0, right.soak ?? 0].every((value) => value > 0)).toBe(true);
  expect([left.wet, middle.wet, right.wet]).toEqual([0, 0, 0]);
  expect(middle.hp).toBeLessThan(middle.capacity);
  expect([left.hp, right.hp]).toEqual([left.capacity, right.capacity]);
});

test('only neighbors at or inside eight tiles receive a droplet; zero time cannot advance it', () => {
  const game = yard();
  game.resetPractice([-8, 0, 8.001], 4);
  game.stepPractice(STEP, { ...spray, aim: { x: 0.5, z: 9 } });
  for (let i = 0; i < 10 && !game.splashes.length; i++) game.stepPractice(STEP, idle);
  expect(game.splashes).toHaveLength(1);
  const drop = game.splashes[0];
  expect(drop.range).toBe(8);
  game.stepPractice(0, idle);
  expect([drop.x, drop.z, drop.travel]).toEqual([0.5, 4.5, 0]);
  for (let i = 0; i < 30; i++) game.stepPractice(STEP, idle);
  expect(game.enemies[0].soak).toBeGreaterThan(0);
  expect(game.enemies[0].wet).toBe(0);
  expect(game.enemies[2].wet).toBe(0);
});

test('a solo wet starter discharges without a jump and a soaked pulse branches to every peer layer', () => {
  const game = yard('conductor');
  const primary = bot(game, 2, 0.5);
  primary.wet = 1;
  game.survivors.capacitorCharge = 2;
  game.step(STEP, spray);
  run(game, 4);
  expect(primary.hp).toBeCloseTo(100 - 11);
  expect(game.survivors.capacitorCharge).toBe(1);
  const chain = [3, 5.5, 8, 10.5].map((z) => bot(game, primary.x, z));
  run(game, 24);
  for (const unit of [primary, ...chain]) unit.wet = 1;
  game.step(STEP, spray);
  run(game, 4);
  expect(chain.map((unit) => unit.hp)).toEqual([91, 91, 93, 93]);
  expect(game.survivors.capacitorCharge).toBe(0);
});

test('Fan contacts use independent primary cooldowns, not one volley per strand or per tick', () => {
  const game = yard('wide');
  for (const z of [0.5, 1.4, 2.3, -0.5]) bot(game, 4.5, z);
  bot(game, 4.5, 5.5);
  bot(game, 4.5, -4.5);
  const origins = new Map<number, Set<number>>();
  for (let i = 0; i < 15; i++) {
    game.step(STEP, spray);
    expect(game.splashes.length).toBeLessThanOrEqual(MAX_SPLASHES);
    for (const drop of game.splashes) {
      if (drop.travel) continue;
      const volley = origins.get(drop.z) ?? new Set<number>();
      volley.add(drop.id);
      origins.set(drop.z, volley);
    }
  }
  expect(origins.size).toBeGreaterThan(1);
  for (const ids of origins.values()) expect(ids.size).toBeLessThanOrEqual(3);
});

test('switching beats continued Street Fan fire on the same early packed formation', () => {
  function remaining(switchHead: boolean) {
    const game = yard();
    const pair = readPair({ slots: ['wide', 'conductor'] });
    game.equip(pair);
    const pack = [0.5, -0.5, 1.5, 2.5].map((z) => bot(game, 4.5, z));
    run(game, 55, spray);
    if (switchHead) game.equip({ ...pair, active: 1 });
    run(game, 24, spray);
    return pack.reduce((sum, unit) => sum + unit.hp, 0);
  }
  expect(remaining(true)).toBeLessThan(remaining(false) - 10);
});
