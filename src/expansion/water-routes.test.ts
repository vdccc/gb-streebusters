import { expect, test } from 'bun:test';
import { Game, STEP } from '../game';
import { cellAt } from '../grid';
import type { Point } from '../model';
import type { TrialEvent } from '../polygon/events';
import { applyEdits } from '../rules';
import { makeMap } from '../world';
import type { Frame } from './behavior';
import { Receiver } from './receiver';
import { ValveBank, VALVES } from './valves';
import { entries } from './water-routes';

const south = { x: 0, z: 1 };
const idle = { x: 0, z: 0, pulse: false, burst: false, spray: false, aim: { x: 0.5, z: 6.5 } };

function street(events?: TrialEvent[]) {
  const game = new Game(false, 41, false, 1, 'campaign', {
    trial: true,
    observer: events ? { record: (e) => events.push(e) } : undefined,
  });
  game.phase = 'combat';
  game.wave = 11;
  game.scenery.restore([]);
  game.map.taps = [];
  game.map.objectives = [];
  for (const tile of game.map.tiles) {
    tile.wet = tile.dirt = 0;
    tile.solid = tile.claimed = false;
    tile.ground = 'road';
  }
  Object.assign(game.player, { x: 0.5, z: 0.5, water: 100, tank: 100 });
  return game;
}

function rig(id: keyof typeof entries) {
  const game = street();
  const tool = entries[id].behavior.create();
  const ctx = game.combat;
  const frame: Frame = { input: idle, held: false, paid: false, selected: true, aim: south, rank: 1 };
  function bot(x: number, z: number, hp = 100) {
    return game.spawnFixture({
      id: `bot-${x}-${z}`,
      kind: 'clerk',
      variant: 'normal',
      position: { x: x + 0.5, z: z + 0.5 },
      facing: 0,
      tick: 0,
      count: 1,
      spacing: 0,
      controller: 'fixed',
      hp,
    });
  }
  function tick(aim?: Point) {
    frame.aim = aim ?? south;
    frame.paid = false;
    frame.held = frame.selected = !!aim;
    game.effects.length = 0;
    tool.preMove?.(ctx, frame);
    tool.fire!(ctx, frame);
    tool.settle?.(ctx, frame);
    game.combatTick++;
  }
  function run(n: number) {
    for (let i = 0; i < n; i++) tick();
  }
  return { game, tick, run, bot, player: game.player };
}

test.each(['W10', 'W11', 'W12'] as const)('%s sustains paid hits at six tiles', (id) => {
  const { game, bot, player } = rig(id);
  player.nozzle = id;
  const target = bot(0, 6, 1000);
  const fire = { ...idle, spray: true };
  for (let i = 0; i < 12; i++) game.step(STEP, fire);
  expect(target.hp).toBeLessThan(1000);
  for (let i = 12; i < 240; i++) game.step(STEP, fire);
  const damage = 1000 - target.hp;
  expect(damage / 4).toBeGreaterThanOrEqual(24);
  expect(damage / 4).toBeLessThanOrEqual(38);
  expect(damage / (100 - player.water)).toBeGreaterThanOrEqual(3);
});

test.each(['W10', 'W11', 'W12'] as const)('%s applies force and recycle once', (id) => {
  const { game, bot, player } = rig(id);
  player.nozzle = id;
  game.levels.force = game.levels.recycle = 1;
  const target = bot(0, 5);
  game.step(STEP, { ...idle, spray: true });
  for (let i = 0; i < 10; i++) game.step(STEP, idle);
  const { damage, cost } = game.rules.mechanic[id];
  expect(100 - target.hp).toBeCloseTo(damage * 1.19);
  expect(100 - player.water).toBeCloseTo(cost * 0.88);
});

test('F6: Slipway first saves water on wet Glide tick 32, not tick 30 or 31', () => {
  const events: TrialEvent[] = [];
  const primed = street(events),
    dry = street();
  primed.player.nozzle = 'W10';
  primed.step(STEP, { ...idle, spray: true });
  dry.step(STEP, idle);
  expect(primed.player.water).toBeCloseTo(98);
  const glide = { ...idle, glide: true, z: 1 };
  for (let n = 1; n <= 32; n++) {
    primed.step(STEP, glide);
    dry.step(STEP, glide);
    const saving = primed.player.water - dry.player.water;
    if (n === 30) expect(saving).toBeCloseTo(-0.1, 7);
    if (n === 31) expect(saving).toBeLessThan(0);
    if (n === 32) expect(saving).toBeGreaterThan(0);
  }
  expect(events.filter((e) => e.kind === 'status' && e.status === 'film-glide')).toHaveLength(32);
});

test('F6: Slipway credits neither existing wet road nor Glide beyond a barrier', () => {
  const events: TrialEvent[] = [];
  const game = street(events);
  game.player.nozzle = 'W10';
  game.map.tiles[cellAt(0.5, 0.5)].wet = 1;
  game.map.tiles[cellAt(0.5, 2.5)].solid = true;
  game.step(STEP, { ...idle, spray: true });
  const glide = { ...idle, glide: true, z: 1 };
  for (let i = 0; i < 6; i++) game.step(STEP, glide);
  expect(game.player.boosted).toBe(true);
  game.player.z = 3.5;
  game.step(STEP, glide);
  expect(game.player.boosted).toBe(false);
  expect(events.some((e) => e.kind === 'status' && e.status === 'film-glide')).toBe(false);
});

test('Slipway travels twelve tiles after swapping, or stops and washes the first hull', () => {
  const open = rig('W10');
  open.tick(south);
  open.run(16);
  expect(open.game.effects[0].end.z).toBeCloseTo(12.5);
  const { tick, bot, run, player } = rig('W10');
  const front = bot(0, 3),
    rear = bot(0, 6);
  tick(south);
  run(15);
  expect(front.hp).toBeLessThan(100);
  expect(front.soak).toBeGreaterThan(0);
  expect(front.wet).toBe(0);
  expect(rear.hp).toBe(100);
  tick(south);
  expect(player.water).toBe(98);
  run(3);
  tick(south);
  expect(player.water).toBe(96);
});

const left = { x: -0.6, z: 0.8 },
  right = { x: 0.6, z: 0.8 };
function pack() {
  const rigged = rig('W11');
  const a = rigged.bot(-1.5, 2),
    b = rigged.bot(1.5, 2),
    c = rigged.bot(0, 4);
  rigged.tick(left);
  rigged.run(23);
  return { ...rigged, a, b, c };
}

test('F3: Drawstring keeps shooting and catches one swept crossing after swapping', () => {
  const { a, b, c, bot, tick, run, player } = pack();
  const later = bot(0, 5);
  tick(right);
  run(23);
  tick(left);
  expect(player.water).toBe(88);
  run(3);
  c.z = later.z = 1;
  tick();
  expect(c.hp).toBeCloseTo(82);
  expect([a.hp, b.hp, later.hp]).toEqual([76, 88, 100]);
  later.z = 4.5;
  tick();
  expect(later.hp).toBe(100);
});

test('F3: repeat tags damage the bot without extending the initial tag window', () => {
  const { tick, run, c, player } = pack();
  tick(left);
  run(23);
  tick({ x: 1, z: 0 });
  run(25);
  tick(right);
  run(5);
  c.z = 2.5;
  tick();
  expect(c.hp).toBe(100);
  expect(player.water).toBe(84);
});

test.each(['tag death', 'endpoint death', 'cover', 'separation', 'expiry'])(
  'F3: %s releases Drawstring without a cutting hit',
  (reason) => {
    const { a, b, c, tick, run, game, player } = pack();
    if (reason === 'tag death') a.hp = 0;
    tick(right);
    run(23);
    if (reason === 'endpoint death') b.hp = 0;
    if (reason === 'separation') b.x = a.x + 6;
    if (reason === 'expiry') run(32);
    if (reason === 'cover') {
      const box = { minX: 0, maxX: 1, minZ: 2, maxZ: 3 };
      game.covers.push({ id: 1, kind: 'car', previous: box, current: box });
    }
    c.z = 1;
    tick();
    expect(c.hp).toBe(100);
    tick(south);
    expect(c.hp).toBe(88);
    expect(player.water).toBe(88);
  },
);

test('Rebate Reel returns close hits to the muzzle instead of behind the player', () => {
  const { game, bot, player } = rig('W12');
  player.nozzle = 'W12';
  bot(0, 1.2);
  game.step(STEP, { ...idle, spray: true });
  game.step(STEP, idle);
  expect(player.water).toBe(94);
});

function reel() {
  const rigged = rig('W12');
  const target = rigged.bot(0, 4, 1);
  rigged.tick(south);
  rigged.run(4);
  expect(rigged.game.effects.some((mark) => mark.shape === 'disk')).toBe(false);
  rigged.run(3);
  const pouch = rigged.game.effects.find((mark) => mark.shape === 'disk')!;
  return { ...rigged, target, pouch };
}

test('Rebate Reel refunds once on a lethal hit; leaving it behind forfeits the water', () => {
  for (const late of [false, true]) {
    const { target, player, pouch, run, game } = reel();
    expect(target.hp).toBeLessThanOrEqual(0);
    const { width, back } = game.rules.mechanic.W12;
    expect(pouch.z).toBeCloseTo(target.z - game.rules.enemy.clerk.radius - width - back);
    run(late ? 60 : 58);
    player.z = pouch.z;
    run(2);
    expect(player.water).toBe(late ? 90 : 94);
  }
});

test('a faster Slipway shot arrives sooner and transfers more momentum, even after retuning', () => {
  function fire(speed: number) {
    const { game, bot, tick, run } = rig('W10');
    const target = bot(0, 5);
    const original = game.rules;
    game.setRules(applyEdits(original, [{ kind: 'number', key: 'mechanic.W10.speed', value: speed }]));
    tick(south);
    game.setRules(original);
    run(6);
    const early = target.hp;
    run(8);
    return { early, hp: target.hp, velocity: target.vz };
  }
  const slow = fire(22);
  const fast = fire(44);
  expect(slow.early).toBe(100);
  expect(fast.early).toBeLessThan(slow.early);
  expect(slow.hp).toBe(fast.hp);
  expect(slow.velocity).toBeGreaterThan(0);
  expect(fast.velocity).toBeCloseTo(2 * slow.velocity);
});

test('Rebate Reel pays at most the recycled price or available space, never both', () => {
  const { game, tick, bot, player, run } = rig('W12');
  game.setRules(applyEdits(game.rules, [{ kind: 'number', key: 'mechanic.W12.cost', value: 2 }]));
  game.levels.recycle = 1;
  bot(0, 4);
  tick(south);
  expect(player.water).toBeCloseTo(98.24);
  player.water = 50;
  run(7);
  player.z = game.effects.find((mark) => mark.shape === 'disk')!.z;
  tick();
  expect(player.water).toBeCloseTo(51.76);
  const capped = reel();
  capped.player.water = 99;
  capped.player.z = capped.pouch.z;
  capped.tick();
  expect(capped.player.water).toBe(100);
});

test('a late hull stops a returning pouch and receives momentum without another damaging hit', () => {
  const { game, bot, tick, run } = rig('W12');
  bot(0, 4);
  tick(south);
  run(4);
  const crossing = bot(0, 2.5);
  run(3);
  expect(crossing.vz).toBeLessThan(0);
  expect(crossing.hp).toBe(100);
  expect(crossing.wet).toBe(0);
  const pouch = game.effects.find((mark) => mark.shape === 'disk')!;
  expect(pouch.z).toBeGreaterThan(crossing.z);
});

test('a screen moving into a paid return path spills the airborne pouch before pickup', () => {
  const { game, player, bot, tick, run } = rig('W12');
  bot(0, 4);
  tick(south);
  run(4);
  const box = { minX: 0, maxX: 1, minZ: 2.7, maxZ: 2.8 };
  game.covers.push({ id: 2, kind: 'screen', previous: box, current: box });
  run(5);
  game.covers.length = 0;
  player.z = 2;
  tick();
  expect(game.effects.some((m) => m.shape === 'disk')).toBe(false);
  expect(player.water).toBe(90);
});

test('Rebate Reel: moving freight spills the pouch; a dry shot creates none', () => {
  const { game, player, pouch, tick } = reel();
  const box = { minX: 0, maxX: 1, minZ: pouch.z - 0.1, maxZ: pouch.z + 0.1 };
  game.covers.push({ id: 2, kind: 'car', previous: box, current: box });
  tick();
  game.covers.length = 0;
  player.z = pouch.z;
  tick();
  expect(player.water).toBe(90);
  const dry = rig('W12');
  dry.player.water = 9;
  const target = dry.bot(0, 4);
  dry.tick(south);
  dry.run(5);
  expect(target.hp).toBe(100);
  expect(dry.player.water).toBe(9);
});

test.each(['W10', 'W11', 'W12'] as const)('F7: %s only damages an exposed coupling', (id) => {
  const { game, player, tick, run } = rig(id);
  game.map = makeMap('spillway');
  const boss = (game.receiver = new Receiver(game, new ValveBank()));
  Object.assign(player, { x: VALVES[1].x, z: VALVES[1].z });
  const east = { x: 1, z: 0 };
  tick(east);
  run(10);
  const face = boss.couplings[1];
  expect(face.hp).toBe(face.maxHp);
  expect(game.effects.some((mark) => mark.shape === 'disk')).toBe(false);
  run(37);
  for (let i = 0; i < 253; i++) {
    boss.beforeMove();
    boss.step();
  }
  expect(boss.active).toBe(face);
  tick(east);
  run(6);
  expect(face.hp).toBeLessThan(face.maxHp);
  if (id !== 'W12') return;
  run(3);
  const pouch = game.effects.find((mark) => mark.shape === 'disk')!;
  player.x = pouch.x;
  tick();
  expect(player.water).toBe(84);
});
