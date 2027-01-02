import { expect, test } from 'bun:test';
import { cellAt } from './grid';
import { STEP } from './game';
import { NOZZLES, type Mutator, type NozzleId } from './nozzles';
import { fixture } from './polygon/fixtures';
import { TrialSession } from './polygon/session';
import type { RuleEdit } from './rules';
import type { SpawnSpec } from './polygon/scenario';

const fire = { aim: { x: 0.5, z: -11 }, x: 0, z: 0, spray: true, burst: false, pulse: false };
const release = { ...fire, spray: false, aim: { x: 11, z: 0.5 } };
function lane(
  head: NozzleId = 'narrow',
  mod: Mutator = 'standard',
  edits: RuleEdit[] = [],
  target: Partial<SpawnSpec> = {},
) {
  const spec = fixture('F1');
  const spawns = [{ ...spec.spawns[0], ...target }];
  return new TrialSession({
    ...spec,
    spawns,
    edits,
    pair: { slots: [head, 'wide'], mutators: [mod, 'standard'], active: 0 },
  });
}

function coast(s: TrialSession, ticks = 12) {
  for (let i = 0; i < ticks; i++) s.advance(release);
}

test('a released paid slug retains its own power, identity and direction through a swap and replay', () => {
  const s = lane('hammer', 'M14');
  const { game } = s;
  const target = game.enemies[0];
  const hp = target.hp;
  s.advance(fire);
  expect(target.hp).toBe(hp);
  const cost = game.liters;
  const first = game.flights[0].travel;
  s.action({ kind: 'swap', slot: 1 });
  coast(s, 1);
  const shot = game.flights[0];
  expect(shot.travel).toBeCloseTo(first + STEP * shot.speed);
  expect(shot.x).toBeCloseTo(0.5);
  expect(shot.source).toBe('hammer');
  coast(s);
  const damage = 33 * 0.18 * game.rules.nozzle.hammer.damage * game.rules.mechanic.M14.strength;
  expect(hp - target.hp).toBeCloseTo(damage);
  expect(game.liters).toBe(cost);
  const original = s.ledger.events;
  s.replay(s.tape.entries);
  coast(s, 14);
  expect(s.game.enemies[0].hp).toBe(target.hp);
  expect(s.ledger.events).toEqual(original);
});

test('new cover ahead blocks airborne water; cover behind cannot recall it', () => {
  for (const behind of [false, true]) {
    const s = lane();
    const { game } = s;
    const target = game.enemies[0];
    const hp = target.hp;
    s.advance(fire);
    coast(s, 2);
    game.map.tiles[cellAt(0.5, behind ? -0.5 : -2.5)].solid = true;
    coast(s);
    if (behind) expect(target.hp).toBeLessThan(hp);
    else expect(target.hp).toBe(hp);
  }
});

test('the first hull to enter the flying packet wins, not a launch-time reservation', () => {
  const s = lane('narrow', 'standard', [], { controller: 'passive' });
  const unit = s.game.enemies[0];
  const hp = unit.hp;
  s.advance(fire);
  unit.x += 3;
  coast(s);
  expect(unit.hp).toBe(hp);
  s.advance(fire);
  unit.x -= 3;
  coast(s);
  expect(unit.hp).toBeLessThan(hp);
});

test('a slow packet does not borrow the next speed or lose its hit after release', () => {
  const s = lane('narrow', 'standard', [{ kind: 'number', key: 'nozzle.narrow.speed', value: 12 }]);
  const target = s.game.enemies[0];
  const hp = target.hp;
  s.advance(fire);
  expect(
    s.action({ kind: 'edit', edits: [{ kind: 'number', key: 'nozzle.narrow.speed', value: 90 }] }),
  ).toBeTrue();
  coast(s, 13);
  expect(target.hp).toBe(hp);
  expect(s.game.flights[0].travel).toBeCloseTo(14 * 12 * STEP);
  coast(s);
  expect(target.hp).toBeLessThan(hp);
});

test('mass and launch speed independently scale shove without changing damage', () => {
  function shoot(speed: number, mass: number, pressure = 1) {
    const s = lane(
      'narrow',
      'standard',
      [
        { kind: 'number', key: 'nozzle.narrow.speed', value: speed },
        { kind: 'number', key: 'nozzle.narrow.mass', value: mass },
        { kind: 'number', key: 'nozzle.narrow.pressure', value: pressure },
      ],
      { controller: 'passive' },
    );
    const unit = s.game.enemies[0];
    const hp = unit.hp;
    s.advance(fire);
    expect(s.game.flights[0].mass).toBeCloseTo(mass, 6);
    for (let tick = 0; tick < 20 && unit.hp === hp; tick++) s.advance(release);
    expect(hp - unit.hp).toBeCloseTo(33 * STEP * NOZZLES.narrow.damage); // 0.451
    return -unit.vz;
  }
  const baseline = shoot(24, 0.01);
  expect(baseline).toBeGreaterThan(0);
  expect(shoot(48, 0.01)).toBeCloseTo(2 * baseline);
  expect(shoot(24, 0.02)).toBeCloseTo(2 * baseline);
  expect(shoot(24, 0.02, 0)).toBeCloseTo(0);
});

test('a paid Washdown packet wets adjacent road after release and swap', () => {
  const s = lane('narrow', 'M20');
  const { game } = s;
  s.advance(release);
  game.mechanics!.mod!.handler.draw!(game.combat, 40);
  const next = game.map.tiles[cellAt(-0.5, -2.5)];
  s.advance(fire);
  expect(next.wet).toBe(0);
  s.action({ kind: 'swap', slot: 1 });
  coast(s);
  expect(next.wet).toBeGreaterThan(0);
});

test('a released bank of rotor strands credits just one hit and rust dose per launch', () => {
  const s = lane('rotary', 'octo', [], { position: { x: 0.5, z: -1.5 } });
  const { game } = s;
  game.survivors.rank.rust = 1;
  const unit = game.enemies[0];
  const hp = unit.hp;
  s.advance(release);
  s.advance(fire);
  expect(game.flights).toHaveLength(8);
  coast(s);
  expect(hp - unit.hp).toBeGreaterThan(0);
  expect(hp - unit.hp).toBeLessThanOrEqual(36.3 * STEP + 1e-8);
  expect(unit.corrosion).toBeCloseTo(STEP);
});

test('slow Octo water stays drawable beyond the first batch and clears on reset', () => {
  const spec = fixture('F1');
  spec.pair.slots[0] = 'rotary';
  spec.pair.mutators[0] = 'octo';
  const s = new TrialSession({
    ...spec,
    spawns: [],
    edits: [
      { kind: 'number', key: 'nozzle.rotary.speed', value: 12 },
      { kind: 'number', key: 'nozzle.rotary.reach', value: 3 },
    ],
  });
  for (let tick = 0; tick < 80; tick++) s.advance(fire);
  expect(s.game.flights).toHaveLength(80 * 8);
  expect(s.game.flights[0].travel).toBeCloseTo(16);
  expect(s.game.flights.at(-1)!.travel).toBeCloseTo(0.2);
  s.game.resetPractice([], 4);
  expect(s.game.flights).toHaveLength(0);
});
