import { expect, test } from 'bun:test';
import { cellAt } from '../grid';
import { compatible, isWater, MUTATORS, NOZZLE_ORDER, type Mutator, type NozzleId } from '../nozzles';
import { scriptedInput } from './controllers';
import { fixture } from './fixtures';
import type { TrialSpec } from './scenario';
import { TrialSession } from './session';

// A fresh session owns its map, field kit and all firing clocks. No helper damage,
// enemy waves, automatic refills or weapon effects carried from another trial.
const fixed = fixture('F1');
const live = fixture('F1', { variant: 'live' });
const exposed = fixture('F7', { variant: 'receiver-1-exposed' });
const near = {
  ...fixed,
  spawns: [{ ...fixed.spawns[0], position: { x: 0.5, z: -1.5 } }],
};
const covered = fixture('F1');
// Wide enough to stop flank jets without sealing off the landing routes.
for (const tile of covered.terrain.tiles)
  if (tile.z === -1.5 && Math.abs(tile.x - 0.5) <= 3) tile.solid = true;

function range(spec: TrialSpec, head: NozzleId, modifier: Mutator, standby = false) {
  return new TrialSession(
    {
      ...spec,
      pair: {
        slots: [head, head === 'narrow' ? 'wide' : 'narrow'],
        mutators: [modifier, 'standard'],
        active: standby ? 1 : 0,
      },
    },
    { record: false },
  );
}

function advance(s: TrialSession, ticks: number, held: number) {
  const input = scriptedInput(s);
  for (let tick = 0; tick < ticks; tick++) {
    input.spray = tick < held;
    if (!s.advance(input))
      throw new Error(`Blocked at ${s.combatTick}: ${s.reason ?? s.conflict?.reason}`);
  }
}

// One paid cast for discrete weapons. Continuous sprays get one Ratchet cycle,
// including the center prong. Give detached rounds and the returning hoop time to land.
const hammerTicks: Partial<Record<Mutator, number>> = { railgun: 60, gau: 1, M13: 1, M14: 1, M15: 1 };
function trigger(head: NozzleId, mod: Mutator) {
  if (head === 'hammer') return hammerTicks[mod] ?? 11;
  if (head === 'W04' || head === 'W06' || head === 'W08') return 18;
  return isWater(head) ? 1 : 24;
}

function shoot(spec: TrialSpec, head: NozzleId, mod: Mutator) {
  const s = range(spec, head, mod, spec === live);
  const { player, enemies, receiver } = s.game;
  const target = receiver?.active ?? enemies[0];
  const hp = target.hp;
  const water = player.water;
  advance(s, 1, 0);
  expect(target.hp).toBe(hp);
  expect(player.water).toBe(water);
  if (spec === live) expect(s.action({ kind: 'swap', slot: 0 })).toBeTrue();
  expect(player.nozzle).toBe(head);
  expect(player.mutator).toBe(mod);

  const held = trigger(head, mod);
  const warmup = mod === 'railgun' ? held - 1 : 1;
  advance(s, warmup, warmup);
  expect(target.hp).toBe(hp);
  advance(s, held - warmup, held - warmup);
  if (mod === 'railgun' && spec !== covered) expect(target.hp).toBeLessThan(hp);
  advance(s, 32, 0);
  expect(player.water).toBeLessThan(water);
  return hp - Math.max(0, target.hp);
}

for (const head of NOZZLE_ORDER) {
  for (const name of Object.keys(MUTATORS)) {
    const mod = compatible(head, name);
    if (mod !== name) continue;
    test(`${head} / ${mod} damages an unobstructed hostile on its first activation`, () => {
      expect(shoot(near, head, mod)).toBeGreaterThan(0);
      expect(shoot(fixed, head, mod)).toBeGreaterThan(0);
      expect(shoot(covered, head, mod)).toBe(0);
      expect(shoot(live, head, mod)).toBeGreaterThan(0);
      expect(shoot(exposed, head, mod)).toBeGreaterThan(0);
    });
  }
}

test('no attack, passive kit, or target drift damages an idle lane', () => {
  for (const spec of [fixed, near, live, exposed]) {
    const s = range(spec, 'narrow', 'standard');
    const { player, enemies, receiver } = s.game;
    const target = receiver?.active ?? enemies[0];
    const hp = target.hp;
    const water = player.water;
    advance(s, 93, 0);
    expect(target.hp).toBe(hp);
    expect(player.water).toBe(water);
  }
});

test.each(['M13', 'M14', 'M15'] as const)('%s fires at four tiles on each paid press', (mod) => {
  const s = range(fixed, 'hammer', mod);
  const { player, rules, enemies } = s.game;
  const unit = enemies[0];
  const tune = rules.mechanic[mod];
  const period = 'delay' in tune ? tune.delay + tune.rest : tune.cycle;
  for (let press = 0; press < 2; press++) {
    const hp = unit.hp;
    const water = player.water;
    advance(s, 1, 1);
    expect(unit.hp).toBe(hp);
    advance(s, 6, 0);
    const damage = hp - unit.hp;
    expect(damage).toBeGreaterThan(0);
    expect(player.water).toBeLessThan(water);
    const remaining = player.water;
    advance(s, period - 7, 0);
    expect(player.water).toBe(remaining);
    expect(hp - unit.hp).toBeCloseTo(damage * (mod === 'M13' ? 2 : 1));
  }
});

test('Counterjet suppresses a simultaneous Hammer press, not the next one', () => {
  const s = range(fixed, 'hammer', 'M14');
  const { enemies, player, rules } = s.game;
  const hp = enemies[0].hp;
  const water = player.water;
  s.advance({ ...scriptedInput(s), burst: true });
  expect(enemies[0].hp).toBe(hp);
  expect(water - player.water).toBeCloseTo(rules.ability.counterjet.cost);
  advance(s, 1, 1);
  expect(enemies[0].hp).toBe(hp);
  advance(s, 6, 0);
  expect(enemies[0].hp).toBeLessThan(hp);
});

test('Railgun release before full charge cancels payment and requires a fresh charge', () => {
  const s = range(fixed, 'hammer', 'railgun');
  const { enemies, player } = s.game;
  const hp = enemies[0].hp;
  const water = player.water;
  advance(s, 60, 59);
  advance(s, 59, 59);
  expect(enemies[0].hp).toBe(hp);
  expect(player.water).toBe(water);
  advance(s, 1, 1);
  expect(enemies[0].hp).toBeLessThan(hp);
  expect(player.water).toBeLessThan(water);
});

test('an empty Pilot Hole falls back to the same weak stream as dry Needle', () => {
  function damage(mod: Mutator) {
    const s = range(fixed, 'narrow', mod);
    const unit = s.game.enemies[0];
    const hp = unit.hp;
    s.game.player.water = 0;
    advance(s, 12, 12);
    return hp - unit.hp;
  }
  const stock = damage('standard');
  expect(stock).toBeGreaterThan(0);
  expect(damage('M03')).toBeCloseTo(stock);
});

test('Squeegee clears a dirty lane before damaging the bot behind it', () => {
  const s = range(fixed, 'wide', 'M09');
  const bot = s.game.enemies[0];
  const hp = bot.hp;
  const road = s.game.map.tiles[cellAt(0.5, -1.5)];
  road.dirt = 0.6;
  advance(s, 8, 8);
  expect(road.dirt).toBeLessThan(0.6);
  expect(road.dirt).toBeGreaterThan(0);
  expect(bot.hp).toBe(hp);
  advance(s, 20, 20);
  expect(road.dirt).toBe(0);
  expect(bot.hp).toBeLessThan(hp);
});

test.each(['rotor', 'ring', 'G15'] as const)('%s attacks autonomously without a hose', (card) => {
  const s = new TrialSession({ ...near, kit: [card] });
  const bot = s.game.enemies[0];
  const hp = bot.hp;
  advance(s, 1, 0);
  if (card !== 'ring') expect(bot.hp).toBe(hp);
  advance(s, 29, 0);
  expect(bot.hp).toBeLessThan(hp);
  expect(s.game.player.water).toBe(near.player.water);
});

test.each(['wing', 'surge'] as const)('%s reaches a second enemy without primary fire', (card) => {
  const kit: TrialSpec['kit'] = card === 'wing' ? ['rotor', 'wing'] : ['ring', 'surge'];
  const other = { ...fixed.spawns[0], id: 'other', position: { x: 0.5, z: -2.5 } };
  const s = new TrialSession({ ...near, spawns: [...near.spawns, other], kit });
  const [front, back] = s.game.enemies;
  const hp = back.hp;
  advance(s, 1, 0);
  if (card === 'wing') expect(front.hp).toBe(front.capacity);
  else expect(front.hp).toBeLessThan(front.capacity);
  expect(back.hp).toBe(hp);
  advance(s, 24, 0);
  expect(front.hp).toBeLessThan(front.capacity);
  expect(back.hp).toBeLessThan(hp);
});

test.each(['pulse', 'burst', 'glide'] as const)('%s hurts a live clerk without spraying', (action) => {
  const s = range(
    { ...live, spawns: [{ ...live.spawns[0], position: near.spawns[0].position }] },
    'narrow',
    'standard',
  );
  const { player, enemies } = s.game;
  const bot = enemies[0];
  const hp = bot.hp;
  const water = player.water;
  const input = scriptedInput(s);
  input.spray = false;
  if (action === 'glide') input.z = -1;
  for (let tick = 0; tick < 30; tick++) {
    input[action] = action === 'glide' || tick === 0;
    s.advance(input);
  }
  expect(bot.hp).toBeLessThan(hp);
  expect(player.water).toBeLessThan(water);
});

test('a lone sprinkler damages a clerk without primary fire', () => {
  const s = new TrialSession({
    ...near,
    deployables: [{ kind: 'sprinkler', x: 1.5, z: -1.5, hp: 20, capacity: 20 }],
  });
  const bot = s.game.enemies[0];
  const hp = bot.hp;
  advance(s, 30, 0);
  expect(bot.hp).toBeLessThan(hp);
  expect(s.game.player.water).toBe(near.player.water);
});
