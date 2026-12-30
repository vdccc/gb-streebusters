import { expect, test } from 'bun:test';
import { Game, STEP } from '../game';
import { cellAt } from '../grid';
import { applyEdits, DEFAULT_RULES } from '../rules';
import { ThreatRack, threatPattern } from '../threats';
import { EXCHANGE, Exchange } from './exchange';
import { buildDistrict } from './layout';

function yard() {
  const game = new Game(false, 41, false, 1, 'campaign', { trial: true });
  game.map = buildDistrict(EXCHANGE);
  game.scenery.restore([]);
  game.scenery.populate(game.map, [...game.map.taps, game.map.start, game.map.helper]);
  return game;
}

test('fenced siding blocks bodies only; both three-wide end runs stay clear', () => {
  const game = yard();
  for (let x = -9.5; x <= 9.5; x++) {
    for (const z of [-0.5, 0.5]) {
      const cell = cellAt(x, z);
      expect(game.blocked(cell)).toBe(true);
      expect(game.shotBlocked(cell)).toBe(false);
      expect(game.sprinklerBlocked(cell)).toBe(false);
    }
  }
  for (const x of [-12.5, -11.5, -10.5, 10.5, 11.5, 12.5]) {
    for (let z = -13.5; z <= 13.5; z++) {
      const cell = cellAt(x, z);
      expect(game.map.tiles[cell].reserved).toBe(true);
      expect(game.blocked(cell)).toBe(false);
    }
  }

  const prop = game.scenery.props[0];
  expect(game.shotBlocked(prop.cell)).toBe(true);
  game.scenery.strike(prop.cell, prop.hp);
  expect(game.shotBlocked(prop.cell)).toBe(false);
});

// The midpoint is covered from the leading edge's arrival to the trailing edge's exit.
function crossesCar(start: number, end: number) {
  for (const departure of [60, 480]) {
    if (end >= departure + (4.5 * 240) / 14 && start <= departure + (9.5 * 240) / 14) return true;
  }
  return false;
}

test.each([-1, 1])('midpoint fire from side %i every tick of a full return trip', (side) => {
  const game = yard();
  const exchange = new Exchange();
  const rack = new ThreatRack();
  rack.covers = game.covers;
  const pattern = { ...threatPattern('developer', 6)!, recharge: 0 };
  const from = { x: 0, z: side * 3 };
  const to = { x: 0, z: -from.z };
  const speed = pattern.speed * STEP;
  const flight = Math.ceil((6 - 0.45) / speed);

  // Keep the car moving until the last bolt has actually reached the opposite side.
  for (let tick = 0; tick < 840 + flight - 1; tick++) {
    exchange.step(game);
    if (tick < 840) {
      const blocked = crossesCar(tick + 1, tick + 1);
      expect(game.combat.clip(from, to)).toBeCloseTo(blocked ? 2 : 6);
      const fan = rack.arm(1, from, to, pattern, game.shotBlocked)!;
      expect(fan.rays[0].length).toBeCloseTo(blocked ? 2 : pattern.travel);
      rack.fire(1, fan, pattern);
    }

    let damage = 0;
    rack.step(STEP, to, game.shotBlocked, (hp) => (damage += hp));
    const launch = tick + 1 - flight;
    const absorbed = crossesCar(launch + 2 / speed, launch + 4 / speed);
    expect(damage).toBe(launch < 0 || absorbed ? 0 : pattern.damage);
  }
  expect(rack.bolts).toHaveLength(0);
});

test('edited travel timing preserves both stops and reset removes stale motion', () => {
  const game = yard();
  game.rules = applyEdits(DEFAULT_RULES, [
    { kind: 'number', key: 'hazard.exchange.warn', value: 1 },
    { kind: 'number', key: 'hazard.exchange.travel', value: 2 },
    { kind: 'number', key: 'hazard.exchange.dwell', value: 1 },
  ]);
  const exchange = new Exchange();
  for (const x of [-7, 0, 7, 7, 7, 0]) {
    exchange.step(game);
    expect(exchange.x).toBe(x);
  }
  expect(exchange.direction).toBe(-1);
  expect(exchange.car.previous.maxX).toBe(9.5);
  exchange.reset();
  exchange.step(game);
  expect(exchange.phase).toBe('warn');
  expect(exchange.direction).toBe(1);
  expect(exchange.car.previous).toEqual(exchange.car.current);
  expect(exchange.car.current.minX).toBe(-9.5);
  expect(game.covers).toHaveLength(1);
});
