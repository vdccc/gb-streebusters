import { expect, test } from 'bun:test';
import { FULL_RUST } from './corrosion';
import { JET_SPEED } from './flight';
import { Game, STEP } from './game';
import {
  corrosionRate,
  effectiveHardness,
  effectivePressure,
  enemyHardness,
  gatedCorrosionRate,
  hardnessDamageScale,
  hardnessShoveScale,
  penetration,
  type AttackProfile,
} from './hardness';
import type { Enemy, EnemyKind, Input, Point } from './model';
import type { Mutator, NozzleId } from './nozzles';

const LEFT = { x: -7, z: 0.5 };
const RIGHT = { x: 11.5, z: 0.5 };

function spray(aim: Point): Input {
  return { x: 0, z: 0, aim, spray: true, pulse: false, burst: false };
}

function arena(nozzle: NozzleId, mutator: Mutator = 'standard', aim: Point = LEFT) {
  const game = new Game();
  for (const tile of game.map.tiles) tile.solid = false;
  game.scenery.impact({ x: 0, z: 0 }, 64, 250);
  Object.assign(game.player, { x: 0.5, z: 0.5, aim: { ...aim }, nozzle, mutator });
  return game;
}

function spawn(game: Game, kind: EnemyKind, at: Point, hp?: number) {
  game['fight']['spawn'](kind, at);
  const unit = game.enemies.at(-1)! as Enemy & { vx: number };
  Object.assign(unit, { stun: 10, cooldown: 100 });
  if (hp !== undefined) unit.hp = unit.capacity = hp;
  return unit;
}

function run(game: Game, ticks: number, aim: Point = LEFT) {
  for (let i = 0; i < ticks; i++) game.stepPractice(STEP, spray(aim));
}

function idle(aim: Point = LEFT): Input {
  return { x: 0, z: 0, aim, spray: false, pulse: false, burst: false };
}

function combatArena(nozzle: NozzleId = 'narrow', mutator: Mutator = 'standard') {
  const game = new Game(true, 23, false);
  game.skip();
  const fight = game['fight'];
  fight.landings.clear();
  fight['local'].clear();
  fight.airdrops.length = 0;
  game.enemies.length = 0;
  for (const tile of game.map.tiles) tile.solid = false;
  game.scenery.impact({ x: 0, z: 0 }, 64, 250);
  Object.assign(game.player, {
    x: 0.5,
    z: 0.5,
    aim: { ...LEFT },
    nozzle,
    mutator,
    water: 1000,
    tank: 1000,
  });
  return game;
}

function pulseHit(kind: EnemyKind, options: { corrosion?: number; force?: number } = {}) {
  const game = combatArena();
  if (options.force !== undefined) game.levels.force = options.force;
  const unit = spawn(game, kind, { x: -1.5, z: 0.5 }, 1000);
  if (kind === 'market') unit.open = true;
  if (options.corrosion !== undefined) unit.corrosion = options.corrosion;
  game.step(STEP, { ...idle(), pulse: true });
  return 1000 - unit.hp;
}

function counterjet(kind: EnemyKind, options: { corrosion?: number; force?: number; at?: Point } = {}) {
  const game = combatArena();
  if (options.force !== undefined) game.levels.force = options.force;
  const fight = game['fight'];
  const at = options.at ?? { x: -1.5, z: 0.5 };
  const unit = spawn(game, kind, at, 1000);
  if (kind === 'market') unit.open = true;
  if (options.corrosion !== undefined) unit.corrosion = options.corrosion;
  fight.step(0, { ...idle(), burst: true });
  const distance = Math.hypot(unit.x - game.player.x, unit.z - game.player.z);
  const arrival = Math.ceil(distance / (JET_SPEED * STEP));
  for (let tick = 0; tick < arrival; tick++) fight.practiceHose(STEP, idle());
  return { damage: 1000 - unit.hp, unit };
}

function fan() {
  return { momentum: 0.1503, width: 0.26, pressure: effectivePressure(1, 0.82) };
}
function needle() {
  return { momentum: 0.1925, width: 0.2, pressure: effectivePressure(1, 1.05) };
}
function hammerSlug() {
  return { momentum: 2.816, width: 0.39, pressure: effectivePressure(1, 6.4) };
}
function railSlug() {
  return { momentum: 56, width: 0.045, pressure: effectivePressure(1, 7.04) };
}

test('hardness derives monotonically from hull mass and kind', () => {
  for (const light of ['courier', 'clerk', 'sludge', 'drone'] as const) {
    expect(enemyHardness(light)).toBe(0);
  }
  const hulls = ['inspector', 'replicator', 'developer', 'dozer', 'permit', 'fund', 'market'] as const;
  const values = hulls.map((kind) => enemyHardness(kind));
  for (let i = 1; i < values.length; i++) expect(values[i]).toBeGreaterThan(values[i - 1]);
  expect(values[0]).toBeGreaterThan(0);
  expect(enemyHardness('market')).toBeCloseTo(1, 8);
  expect(enemyHardness('dozer', 4)).toBeCloseTo(enemyHardness('dozer'), 8);
});

test('effective pressure multiplies the pressure buff by the weapon coefficient', () => {
  expect(effectivePressure(1, 1.05)).toBeCloseTo(1.05, 8);
  expect(effectivePressure(1.5, 6.4)).toBeCloseTo(9.6, 8);
  const base = needle();
  const boosted: AttackProfile = {
    ...base,
    pressure: effectivePressure(2.5, 1.05),
  };
  expect(penetration(boosted)).toBeGreaterThan(penetration(base));
  expect(hardnessDamageScale(1, 0, boosted)).toBeGreaterThan(hardnessDamageScale(1, 0, base));
});

test('narrow pressure keeps more damage through hardness than a wide fan', () => {
  const freshFan = hardnessDamageScale(1, 0, fan());
  const freshNeedle = hardnessDamageScale(1, 0, needle());
  expect(hardnessDamageScale(0, 0, fan())).toBe(1);
  expect(freshFan).toBeGreaterThan(0);
  expect(freshFan).toBeLessThan(0.2);
  expect(freshNeedle).toBeGreaterThan(freshFan);
  expect(hardnessDamageScale(1, 0, hammerSlug())).toBe(1);
  expect(hardnessDamageScale(1, 0, railSlug())).toBe(1);
  expect(hardnessShoveScale(1, 0, fan())).toBeLessThan(1);
  expect(hardnessShoveScale(1, 0, hammerSlug())).toBe(1);
  const moreMomentum: AttackProfile = { ...fan(), momentum: 1.5 };
  const lessMomentum: AttackProfile = { ...fan(), momentum: 0.15 };
  expect(hardnessDamageScale(1, 0, moreMomentum)).toBeGreaterThan(
    hardnessDamageScale(1, 0, lessMomentum),
  );
  expect(hardnessShoveScale(1, 0, moreMomentum)).toBeGreaterThan(hardnessShoveScale(1, 0, lessMomentum));
});

test('corrosion softens hardness, empowers heavy hits, and ranks fan above railgun', () => {
  expect(effectiveHardness(1, 0.7)).toBe(1);
  expect(effectiveHardness(1, FULL_RUST)).toBeCloseTo(0.15, 8);
  expect(hardnessDamageScale(1, 0, hammerSlug())).toBe(1);
  expect(hardnessDamageScale(1, FULL_RUST, hammerSlug())).toBeGreaterThan(10);
  expect(hardnessDamageScale(1, FULL_RUST, fan())).toBeGreaterThan(hardnessDamageScale(1, 0, fan()));
  expect(hardnessDamageScale(1, FULL_RUST, railSlug())).toBeGreaterThan(1);

  const rates = {
    wide: corrosionRate('wide', 0.26, 0.82),
    triple: corrosionRate('triple', 0.22, 1.03),
    narrow: corrosionRate('narrow', 0.2, 1.05),
    rotary: corrosionRate('rotary', 0.32, 1.12),
    hammer: corrosionRate('hammer', 0.39, 6.4),
    conductor: corrosionRate('conductor', 0.22, 0.35),
    gau: corrosionRate('gau', 0.09, 6.4),
    railgun: corrosionRate('railgun', 0.045, 6.4),
  };
  expect(Math.max(...Object.values(rates))).toBe(rates.wide);
  expect(Math.min(...Object.values(rates))).toBe(rates.railgun);
  expect(rates.wide).toBeGreaterThan(rates.narrow);
  expect(rates.narrow).toBeGreaterThan(rates.railgun);
  expect(gatedCorrosionRate('wide', 0.26, 0.82, 0)).toBe(rates.wide);
  expect(gatedCorrosionRate('wide', 0.26, 0.82, 1)).toBe(1);
  expect(gatedCorrosionRate('railgun', 0.045, 6.4, 1)).toBe(rates.railgun);
});

test('Street Fan barely scratches a hardened market while light hulls take full damage', () => {
  const hard = arena('wide');
  const market = spawn(hard, 'market', { x: -2.5, z: 0.5 }, 1000);
  market.open = true;
  run(hard, 30);
  const marketDamage = 1000 - market.hp;
  const soft = arena('wide');
  const clerk = spawn(soft, 'clerk', { x: -2.5, z: 0.5 }, 1000);
  run(soft, 30);
  const clerkDamage = 1000 - clerk.hp;
  expect(marketDamage).toBeGreaterThan(0);
  expect(marketDamage).toBeLessThan(3);
  expect(clerkDamage).toBeGreaterThan(8);
});

test('Railgun penetrates hardened hulls without one-shotting them and kills a line of small hulls', () => {
  const big = arena('hammer', 'railgun');
  const fund = spawn(big, 'fund', { x: -2.5, z: 0.5 }, 230);
  run(big, 75);
  expect(230 - fund.hp).toBeCloseTo(80, 6);
  expect(fund.hp).toBeGreaterThan(0);

  const line = arena('hammer', 'railgun');
  const small = [-3.5, -5.5, -7.5].map((x) => spawn(line, 'clerk', { x, z: 0.5 }, 20));
  run(line, 75);
  for (const unit of small) expect(unit.hp).toBeLessThanOrEqual(0);
});

test('Hammer carries the hardest shove of the base nozzles', () => {
  const kick = (nozzle: NozzleId) => {
    const game = arena(nozzle, 'standard', RIGHT);
    const unit = spawn(game, 'clerk', { x: 1, z: 0.5 }, 1000);
    game.stepPractice(STEP, spray(RIGHT));
    return unit.vx;
  };
  const hammerKick = kick('hammer');
  for (const nozzle of ['rotary', 'narrow', 'triple', 'wide', 'conductor'] as const) {
    expect(hammerKick).toBeGreaterThan(kick(nozzle) * 5);
  }
});

function combo(kind: EnemyKind, hp: number) {
  const game = arena('wide');
  const unit = spawn(game, kind, { x: -2.5, z: 0.5 }, hp);
  let ticks = 0;
  while (ticks < 160 && (unit.corrosion ?? 0) < FULL_RUST) {
    game.stepPractice(STEP, spray(LEFT));
    ticks++;
  }
  expect(unit.corrosion).toBeCloseTo(FULL_RUST, 8);
  const afterFan = unit.hp;
  game.stopHose();
  game.player.nozzle = 'hammer';
  game.player.mutator = 'standard';
  for (let i = 0; i < 45 && unit.hp > 0; i++) game.stepPractice(STEP, spray(LEFT));
  return { hp: unit.hp, fanDamage: hp - afterFan, ticks };
}

test('fan corrosion turns Hammer into a finisher on hardened hulls', () => {
  const control = arena('hammer');
  const fresh = spawn(control, 'permit', { x: -2.5, z: 0.5 }, 180);
  run(control, 45);
  expect(fresh.hp).toBeGreaterThan(150);

  for (const [kind, hp] of [
    ['permit', 180],
    ['fund', 230],
    ['dozer', 92],
  ] as const) {
    const result = combo(kind, hp);
    expect(result.hp).toBeLessThanOrEqual(0);
  }
  const market = combo('market', 345);
  expect(market.hp).toBeLessThanOrEqual(0);
  expect(market.fanDamage).toBeLessThan(20);
});

test('effective pressure buff scales narrow damage through hardened armor', () => {
  const damage = (force: number) => {
    const game = arena('narrow');
    game.levels.force = force;
    const unit = spawn(game, 'market', { x: -2.5, z: 0.5 }, 1000);
    unit.open = true;
    run(game, 30);
    return 1000 - unit.hp;
  };
  const low = damage(0);
  const high = damage(2);
  expect(low).toBeGreaterThan(0);
  expect(high).toBeGreaterThan(low * 2);
  expect(high).toBeLessThan(low * 3);
});

test('expansion hits through CombatContext.hit inherit hardness and corrosion', () => {
  const soft = arena('narrow');
  const clerk = spawn(soft, 'clerk', { x: -2.5, z: 0.5 }, 1000);
  soft.combat.hit(clerk, 20, 'W01', 0.2, soft.player, true);
  expect(1000 - clerk.hp).toBeCloseTo(20, 8);

  const hard = arena('narrow');
  const permit = spawn(hard, 'permit', { x: -2.5, z: 0.5 }, 1000);
  hard.combat.hit(permit, 20, 'W01', 0.2, hard.player, true);
  expect(1000 - permit.hp).toBeGreaterThan(0);
  expect(1000 - permit.hp).toBeLessThan(12);
  expect(permit.corrosion).toBeGreaterThan(0);
});

test('Pulse blast overmatches light and dozer hulls but weakens on hardened markets', () => {
  const clerk = pulseHit('clerk');
  const dozer = pulseHit('dozer');
  const permit = pulseHit('permit');
  const fund = pulseHit('fund');
  const market = pulseHit('market');
  expect(clerk).toBeGreaterThan(0);
  expect(dozer).toBeCloseTo(clerk, 8);
  expect(permit).toBeLessThan(clerk);
  expect(permit).toBeGreaterThan(clerk * 0.8);
  expect(fund).toBeLessThan(permit);
  expect(market).toBeLessThan(clerk * 0.55);
  expect(market).toBeGreaterThan(0);
});

test('Counterjet is momentum-led: full on light/dozer/permit hulls, weaker on hard markets', () => {
  const light = counterjet('clerk').damage;
  const dozer = counterjet('dozer').damage;
  const permit = counterjet('permit').damage;
  const fund = counterjet('fund').damage;
  const market = counterjet('market').damage;
  expect(light).toBeGreaterThan(0);
  expect(dozer).toBeCloseTo(light, 8);
  expect(permit).toBeCloseTo(light, 8);
  expect(fund).toBeLessThan(permit);
  expect(market).toBeLessThan(fund);
  expect(market).toBeLessThan(light * 0.65);

  const outerFresh = counterjet('market', { at: { x: -4, z: 0.5 } });
  const outerRust = counterjet('market', { at: { x: -4, z: 0.5 }, corrosion: FULL_RUST });
  expect(outerFresh.damage).toBe(0);
  expect(outerFresh.unit.hp).toBe(1000);
  expect(outerFresh.unit.vx).toBeLessThan(0);
  expect(outerRust.unit.vx).toBeLessThan(outerFresh.unit.vx);
});

test('rust softens hardened hulls for Pulse and Counterjet; upgraded momentum breaks market', () => {
  const pulseFresh = pulseHit('market');
  const pulseRust = pulseHit('market', { corrosion: FULL_RUST });
  const pulseUp = pulseHit('market', { force: 2 });
  expect(pulseRust).toBeGreaterThan(pulseFresh * 1.8);
  expect(pulseUp).toBeGreaterThan(pulseFresh * 1.8);

  const jetFresh = counterjet('market').damage;
  const jetRust = counterjet('market', { corrosion: FULL_RUST }).damage;
  const jetUp = counterjet('market', { force: 2 }).damage;
  expect(jetRust).toBeGreaterThan(jetFresh * 1.5);
  expect(jetUp).toBeGreaterThan(jetFresh * 1.8);
});

test('splash droplets only soak hardened hulls and never deal damage', () => {
  const game = combatArena('narrow');
  const primary = spawn(game, 'market', { x: -2.5, z: 0.5 }, 1000);
  primary.open = true;
  const neighbor = spawn(game, 'market', { x: -2.5, z: 2.9 }, 1000);
  neighbor.open = true;
  for (let i = 0; i < 80 && !neighbor.wet && !(neighbor.soak ?? 0); i++) game.step(STEP, spray(LEFT));
  expect(primary.hp).toBeLessThan(1000);
  expect(neighbor.hp).toBe(1000);
  expect((neighbor as Enemy & { directHit?: number }).directHit).toBeUndefined();
  expect((neighbor.soak ?? 0) > 0 || neighbor.wet > 0).toBe(true);
});

test('Gatling rounds use the full enemy body circle: inside grazes hit, outside misses', () => {
  const insideDozer = arena('hammer', 'gau');
  const dozer = spawn(insideDozer, 'dozer', { x: -2.5, z: 1.1 }, 1000);
  run(insideDozer, 50);
  expect(dozer.hp).toBeLessThan(1000);

  const outsideDozer = arena('hammer', 'gau');
  const missedDozer = spawn(outsideDozer, 'dozer', { x: -2.5, z: 1.28 }, 1000);
  run(outsideDozer, 50);
  expect(missedDozer.hp).toBe(1000);
  expect(outsideDozer.liters).toBeGreaterThan(0);

  const insideClerk = arena('hammer', 'gau');
  const clerk = spawn(insideClerk, 'clerk', { x: -2.5, z: 0.92 }, 1000);
  run(insideClerk, 50);
  expect(clerk.hp).toBeLessThan(1000);

  const outsideClerk = arena('hammer', 'gau');
  const missedClerk = spawn(outsideClerk, 'clerk', { x: -2.5, z: 1.02 }, 1000);
  run(outsideClerk, 50);
  expect(missedClerk.hp).toBe(1000);
});

test('Gatling rounds still register body grazes beyond the center line', () => {
  const game = arena('hammer', 'gau');
  const unit = spawn(game, 'clerk', { x: -2.5, z: 0.9 }, 1000);
  run(game, 50);
  expect(unit.hp).toBeLessThan(1000);
});
