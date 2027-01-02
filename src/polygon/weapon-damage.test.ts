import { expect, test } from 'bun:test';
import { cellAt } from '../grid';
import { CONDUCTOR_CAPACITOR_MAX } from '../movement';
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
// Glaves knives orbit at 1.5–3.1 tiles (outer contact about 3.7), so the
// four-tile dummy sits outside the rings; this puts a hostile in the outer ring.
const orbit = {
  ...fixed,
  spawns: [{ ...fixed.spawns[0], position: { x: 0.5, z: -2.5 } }],
};
// W08 lands 4.7 tiles out and its Sprinkler fan reaches the same 4.7 tiles,
// so the total is stock Needle range. Put the dummy 1.5 tiles from the landing
// between the six starting jets.
const landing = { x: 0.5, z: 0.5 - 4.7 };
const fanTarget = {
  x: landing.x + 1.5 * Math.cos(Math.PI / 6),
  z: landing.z + 1.5 * Math.sin(Math.PI / 6),
};
function sprinkler(spec: TrialSpec): TrialSpec {
  if (spec === exposed) {
    const { position, aim } = spec.player;
    const dx = aim.x - position.x,
      dz = aim.z - position.z;
    const d = Math.hypot(dx, dz) || 1;
    const ux = dx / d,
      uz = dz / d;
    // Stand off far enough that the pipe lands close to the coupling, without
    // parking the mech on the receiver arena's refill tap.
    return {
      ...spec,
      player: {
        ...spec.player,
        position: { x: aim.x - ux * 6, z: aim.z - uz * 6 },
      },
    };
  }
  return {
    ...spec,
    spawns: spec.spawns.map((s, i) => (i ? s : { ...s, position: fanTarget })),
  };
}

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
const hammerTicks: Partial<Record<Mutator, number>> = { railgun: 60, gau: 1, M13: 1, M14: 1 };
function trigger(head: NozzleId, mod: Mutator) {
  if (head === 'hammer') return hammerTicks[mod] ?? 11;
  // Glaves needs a full ring cycle (18 knives at 8 ticks) while held.
  if (mod === 'M28') return 150;
  // Sprinkler needs the tunnel, rise delay and several fan rotations.
  if (mod === 'M30') return 40;
  if (head === 'W04' || head === 'W06' || head === 'W08') return 18;
  return isWater(head) ? 1 : 24;
}

function shoot(spec: TrialSpec, head: NozzleId, mod: Mutator) {
  const s = range(spec, head, mod, spec.variant === 'live');
  const { player, enemies, receiver } = s.game;
  const target = receiver?.active ?? enemies[0];
  const hp = target.hp;
  const water = player.water;
  advance(s, 1, 0);
  expect(target.hp).toBe(hp);
  expect(player.water).toBe(water);
  if (spec.variant === 'live') expect(s.action({ kind: 'swap', slot: 0 })).toBeTrue();
  expect(player.nozzle).toBe(head);
  expect(player.mutator).toBe(mod);

  const held = trigger(head, mod);
  if (head === 'conductor') {
    // The zap stream fires its first pulse immediately; only then does the cooldown start.
    advance(s, 1, 1);
    if (spec === covered) expect(target.hp).toBe(hp);
    else expect(target.hp).toBeLessThan(hp);
    advance(s, 31, 0);
  } else {
    const warmup = mod === 'railgun' ? held - 1 : 1;
    advance(s, warmup, warmup);
    expect(target.hp).toBe(hp);
    advance(s, held - warmup, held - warmup);
    if (mod === 'railgun' && spec !== covered) expect(target.hp).toBeLessThan(hp);
    advance(s, mod === 'M28' ? 120 : 32, 0);
  }
  if (head === 'conductor') {
    expect(player.water).toBe(water);
    expect(player.capacitor).toBeLessThan(CONDUCTOR_CAPACITOR_MAX);
  } else {
    expect(player.water).toBeLessThan(water);
  }
  return hp - Math.max(0, target.hp);
}

// W08 steers its stream from the landed pipe toward the reticle. Aim at the
// dummy so targets closer than its 4.7-tile landing pull the stream back.
function aimed(spec: TrialSpec, head: NozzleId, mod: Mutator): TrialSpec {
  if (head !== 'W08' || mod === 'M30') return spec;
  const target = spec.spawns[0];
  if (!target) return spec;
  return { ...spec, player: { ...spec.player, aim: { ...target.position } } };
}

for (const head of NOZZLE_ORDER) {
  for (const name of Object.keys(MUTATORS)) {
    const mod = compatible(head, name);
    if (mod !== name) continue;
    test(`${head} / ${mod} damages an unobstructed hostile on its first activation`, () => {
      const nearSpec = mod === 'M30' ? sprinkler(near) : near;
      const farSpec = mod === 'M30' ? sprinkler(fixed) : mod === 'M28' ? orbit : fixed;
      const coveredSpec = mod === 'M30' ? sprinkler(covered) : covered;
      const liveSpec = mod === 'M30' ? sprinkler(live) : live;
      const exposedSpec = mod === 'M30' ? sprinkler(exposed) : exposed;
      expect(shoot(aimed(nearSpec, head, mod), head, mod)).toBeGreaterThan(0);
      expect(shoot(aimed(farSpec, head, mod), head, mod)).toBeGreaterThan(0);
      // Hydrogenic floats over cover, Swivel Standpipe tunnels under it, and
      // Blackhole strikes every enemy in radius through it.
      if (head === 'W06' || head === 'W08' || mod === 'M27')
        expect(shoot(aimed(coveredSpec, head, mod), head, mod)).toBeGreaterThan(0);
      else expect(shoot(coveredSpec, head, mod)).toBe(0);
      expect(shoot(aimed(liveSpec, head, mod), head, mod)).toBeGreaterThan(0);
      expect(shoot(aimed(exposedSpec, head, mod), head, mod)).toBeGreaterThan(0);
    });
  }
}

test('Blackhole fires sticky spikes through walls, then lumps and collapses its victims', () => {
  const terrain = fixture('F1').terrain;
  terrain.tiles[cellAt(1.5, -1.5)].solid = true;
  const spawn = (id: string, x: number, z: number) => ({
    ...fixed.spawns[0],
    id,
    position: { x, z },
    controller: 'passive' as const,
  });
  const spec: TrialSpec = {
    ...fixed,
    terrain,
    spawns: [spawn('open', 0.5, -3.0), spawn('walled', 2.5, -1.5), spawn('outside', 0.5, 3.5)],
  };
  const s = range(spec, 'W04', 'M27');
  const input = scriptedInput(s);
  const [open, walled, outside] = s.game.enemies;
  const hps = [open.hp, walled.hp, outside.hp];
  input.spray = false;
  expect(s.advance(input)).toBeTrue();
  for (let tick = 0; tick < 8; tick++) {
    input.spray = true;
    expect(s.advance(input)).toBeTrue();
  }
  expect([open.hp, walled.hp, outside.hp]).toEqual(hps);
  expect(s.game.effects.some((m) => m.source === 'W04' && m.shape === 'line')).toBeFalse();
  input.spray = false;
  expect(s.advance(input)).toBeTrue();
  expect([open.hp, walled.hp, outside.hp]).toEqual(hps);
  const flying = s.game.effects.filter(
    (m) => m.source === 'W04' && m.shape === 'line' && m.target !== undefined,
  );
  expect(flying).toHaveLength(2);
  expect(flying.some((m) => m.target === open.id)).toBeTrue();
  expect(flying.some((m) => m.target === walled.id)).toBeTrue();
  expect(flying.some((m) => m.target === outside.id)).toBeFalse();
  expect(
    s.game.effects.some(
      (m) => m.source === 'W04' && m.shape === 'ring' && m.radius === 4.5 && m.duration === 18,
    ),
  ).toBeTrue();
  expect(open.z).toBeCloseTo(-3, 5);
  expect(walled.x).toBeCloseTo(2.5, 5);

  let openSpike = -1;
  let walledSpike = -1;
  let openCollapse = -1;
  let walledCollapse = -1;
  for (let tick = 1; tick <= 60; tick++) {
    input.spray = false;
    expect(s.advance(input)).toBeTrue();
    if (openSpike < 0 && open.hp <= hps[0] - 9) openSpike = tick;
    if (walledSpike < 0 && walled.hp <= hps[1] - 9) walledSpike = tick;
    if (openCollapse < 0 && open.hp <= hps[0] - 30) openCollapse = tick;
    if (walledCollapse < 0 && walled.hp <= hps[1] - 30) walledCollapse = tick;
    if (walledCollapse >= 0) break;
  }
  expect(openSpike).toBeGreaterThan(0);
  expect(walledSpike).toBeGreaterThan(openSpike);
  expect(openCollapse).toBeGreaterThan(openSpike);
  expect(walledCollapse).toBeGreaterThan(17);
  expect(openCollapse).toBeLessThan(walledCollapse);
  expect(open.hp).toBeCloseTo(hps[0] - 30, 5);
  expect(walled.hp).toBeCloseTo(hps[1] - 30, 5);
  expect(outside.hp).toBe(hps[2]);
  expect(open.z).toBeGreaterThan(-2.8);
  const openDistance = Math.hypot(open.x - 0.5, open.z + 1.5);
  expect(openDistance).toBeGreaterThan(0.05);
  expect(openDistance).toBeLessThan(1.2);
  expect(walled.x).toBeGreaterThan(2.2);
  const walledClumped = walled.x;
  for (let tick = 0; tick < 120; tick++) {
    input.spray = false;
    expect(s.advance(input)).toBeTrue();
  }
  expect(open.hp).toBeCloseTo(hps[0] - 30, 5);
  expect(walled.hp).toBeCloseTo(hps[1] - 30, 5);
  expect(outside.hp).toBe(hps[2]);
  expect(Math.hypot(open.x - 0.5, open.z + 1.5)).toBeGreaterThan(openDistance + 0.3);
  expect(walled.x).toBeGreaterThan(walledClumped + 0.3);
  expect(s.game.map.tiles[cellAt(walled.x, walled.z)]?.solid).toBe(false);
});

test('Blackhole damage scales up with Water Under Pressure', () => {
  const hit = (force: number) => {
    const spec: TrialSpec = {
      ...fixed,
      upgrades: { force },
      spawns: [
        {
          ...fixed.spawns[0],
          id: 'scaled',
          position: { x: 0.5, z: -3.0 },
          controller: 'passive' as const,
        },
      ],
    };
    const s = range(spec, 'W04', 'M27');
    const input = scriptedInput(s);
    const enemy = s.game.enemies[0];
    input.spray = false;
    expect(s.advance(input)).toBeTrue();
    for (let tick = 0; tick < 8; tick++) {
      input.spray = true;
      expect(s.advance(input)).toBeTrue();
    }
    input.spray = false;
    expect(s.advance(input)).toBeTrue();
    let spike = -1;
    let collapse = -1;
    let previous = enemy.hp;
    for (let tick = 0; tick < 120 && collapse < 0; tick++) {
      expect(s.advance(input)).toBeTrue();
      if (spike < 0 && enemy.hp < previous) spike = previous - enemy.hp;
      else if (spike >= 0 && enemy.hp < previous) collapse = previous - enemy.hp;
      previous = enemy.hp;
    }
    return { spike, collapse };
  };
  const base = hit(0);
  const boosted = hit(3);
  expect(base.spike).toBeCloseTo(9, 5);
  expect(base.collapse).toBeCloseTo(21, 5);
  const pressure = 1 + 0.19 * 3;
  expect(boosted.spike).toBeCloseTo(9 * pressure, 5);
  expect(boosted.collapse).toBeCloseTo(21 * pressure, 5);
  expect(boosted.spike / base.spike).toBeCloseTo(pressure, 5);
  expect(boosted.collapse / base.collapse).toBeCloseTo(pressure, 5);
});

test('Blackhole bursts at maximum range while fire is still held', () => {
  const spec: TrialSpec = {
    ...fixed,
    spawns: [{ ...fixed.spawns[0], position: { x: 0.5, z: 0.5 - 9.4 } }],
  };
  const s = range(spec, 'W04', 'M27');
  const input = scriptedInput(s);
  const target = s.game.enemies[0];
  const hp = target.hp;
  input.spray = false;
  expect(s.advance(input)).toBeTrue();
  for (let tick = 0; tick < 40; tick++) {
    input.spray = true;
    expect(s.advance(input)).toBeTrue();
  }
  expect(target.hp).toBeLessThan(hp);
});

test('Glaves knives fill all three rings, hit each ring and stop at walls, then expire', () => {
  const specBase = fixture('F1');
  for (const tile of specBase.terrain.tiles)
    if (tile.z === -1.5 && Math.abs(tile.x - 0.5) <= 1) tile.solid = true;
  const spawn = (id: string, x: number, z: number) => ({
    ...fixed.spawns[0],
    id,
    position: { x, z },
  });
  const spec: TrialSpec = {
    ...specBase,
    spawns: [
      spawn('inner', 2.0, 0.5),
      spawn('middle', 0.5, 2.8),
      spawn('outer', -2.6, 0.5),
      spawn('walled', 0.5, -2.5),
    ],
  };
  const s = range(spec, 'W05', 'M28');
  const input = scriptedInput(s);
  const [inner, middle, outer, walled] = s.game.enemies;
  const hps = [inner.hp, middle.hp, outer.hp, walled.hp];
  input.spray = false;
  expect(s.advance(input)).toBeTrue();
  for (let tick = 0; tick < 140; tick++) {
    input.spray = true;
    expect(s.advance(input)).toBeTrue();
  }
  expect(inner.hp).toBeLessThan(hps[0]);
  expect(middle.hp).toBeLessThan(hps[1]);
  expect(outer.hp).toBeLessThan(hps[2]);
  expect(walled.hp).toBe(hps[3]);
  input.spray = false;
  for (let tick = 0; tick < 500; tick++) {
    expect(s.advance(input)).toBeTrue();
  }
  expect(s.game.effects.some((m) => m.source === 'W05' && m.shape === 'disk')).toBeFalse();
  expect(walled.hp).toBe(hps[3]);
});

test('Sprinkler rises at range and its rotating fan hits a target between jets', () => {
  const s = range(sprinkler(fixed), 'W08', 'M30');
  const input = scriptedInput(s);
  const target = s.game.enemies[0];
  const hp = target.hp;
  const water = s.game.player.water;
  input.spray = false;
  expect(s.advance(input)).toBeTrue();
  let pipe: { x: number; z: number } | undefined;
  let firstFan = -1;
  let hitTick = -1;
  for (let tick = 1; tick <= 40; tick++) {
    input.spray = true;
    s.game.effects.length = 0;
    expect(s.advance(input)).toBeTrue();
    const fan = s.game.effects.filter((m) => m.source === 'W08' && m.id === 2);
    const pipeMark = s.game.effects.find((m) => m.source === 'W08' && m.id === 1);
    if (!fan.length) {
      expect(pipeMark).toBeUndefined();
      continue;
    }
    expect(fan).toHaveLength(6);
    expect(pipeMark).toBeDefined();
    pipe ??= { x: pipeMark!.end.x, z: pipeMark!.end.z };
    if (firstFan < 0) {
      firstFan = tick;
      expect(target.hp).toBe(hp);
    }
    if (hitTick < 0 && target.hp < hp) hitTick = tick;
  }
  expect(pipe?.x).toBeCloseTo(0.5, 5);
  expect(pipe?.z).toBeCloseTo(0.5 - 4.7, 5);
  expect(firstFan).toBeGreaterThan(1);
  expect(hitTick).toBeGreaterThan(firstFan);
  expect(target.hp).toBeLessThan(hp);
  expect(s.game.player.water).toBeLessThan(water);
  const lastHp = target.hp;
  input.spray = false;
  for (let tick = 0; tick < 10; tick++) {
    s.game.effects.length = 0;
    expect(s.advance(input)).toBeTrue();
    expect(s.game.effects.some((m) => m.source === 'W08')).toBeFalse();
  }
  expect(target.hp).toBe(lastHp);
});

test('Baller rolls without contact damage, carries a light bot, then damages it at burst', () => {
  const spec = { ...near, spawns: [{ ...near.spawns[0], controller: 'passive' as const }] };
  const s = range(spec, 'W03', 'standard');
  const bot = s.game.enemies[0];
  const hp = bot.hp;
  const start = bot.z;
  advance(s, 1, 1);
  expect(bot.hp).toBe(hp);
  advance(s, 8, 0);
  expect(bot.hp).toBe(hp);
  expect(bot.z).toBeLessThan(start - 0.5);
  advance(s, 15, 0);
  expect(bot.hp).toBeLessThan(hp);
  expect(
    s.game.effects.some((mark) => mark.source === 'W03' && mark.shape === 'ring' && mark.duration === 8),
  ).toBeTrue();
});

test('Hydrogenic and Swivel Standpipe damage a target behind a solid wall', () => {
  for (const head of ['W06', 'W08'] as const) {
    expect(shoot(aimed(covered, head, 'standard'), head, 'standard')).toBeGreaterThan(0);
    // The barrier remains solid: the damage came over it or tunneled beneath it.
    expect(covered.terrain.tiles[cellAt(0.5, -1.5)].solid).toBeTrue();
  }
});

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

test.each(['M13', 'M14'] as const)('%s fires at four tiles on each paid press', (mod) => {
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
