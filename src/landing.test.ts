import { expect, test } from 'bun:test';
import { Fight } from './fight';
import { Game, STEP } from './game';
import { districtRadius } from './island';
import { berthFor, LandingFleet, type Cargo } from './landing';
import { cellAt, distance } from './world';

const crate: Cargo[] = Array.from({ length: 8 }, (_, i) => ({
  kind: i % 2 ? 'courier' : 'clerk',
  escort: i !== 0,
}));

test('a moving craft retains its roster until the ramp is lowered, then unloads in order', () => {
  const fleet = new LandingFleet();
  const berth = berthFor(21, 'south');
  const log: string[] = [];
  const delivered: Cargo[] = [];
  fleet.schedule(berth, crate, 0);
  let inland = Infinity;
  for (let i = 0; i < 620; i++) {
    fleet.step(STEP, true, {
      inbound: () => log.push('horn'),
      ramp: (craft) => {
        expect(craft.ramp).toBe(1);
        log.push('ramp');
      },
      unload: (cargo, at, seat) => {
        expect(log).toEqual(['horn', 'ramp']);
        expect(at).toBe(berth);
        expect(seat).toBe(delivered.length);
        delivered.push(cargo);
        return true;
      },
      divert: () => {
        throw new Error('an open ramp never diverts');
      },
    });
    const boat = fleet.vessels[0];
    if (boat?.phase === 'approach') {
      expect(boat.z).toBeLessThanOrEqual(inland);
      expect(boat.z).toBeGreaterThan(berth.lip.z);
      expect(boat.unloaded).toBe(0);
      inland = boat.z;
    }
  }
  expect(delivered).toEqual(crate);
  expect(fleet.vessels).toHaveLength(0);
});

test('blocked ramps divert only pending seats and clean up their craft', () => {
  const fleet = new LandingFleet();
  const berth = berthFor(28, 'east');
  const diverted: Cargo[] = [];
  fleet.schedule(berth, crate, 0);
  const successful: Cargo[] = [];
  for (let i = 0; i < 640; i++) {
    fleet.step(STEP, true, {
      inbound: () => undefined,
      ramp: () => undefined,
      unload: (cargo, _, seat) => {
        if (seat >= 2) return false;
        successful.push(cargo);
        return true;
      },
      divert: (cargo) => {
        diverted.push(...cargo);
        return true;
      },
    });
  }
  expect(successful).toEqual(crate.slice(0, 2));
  expect(diverted).toEqual(crate.slice(2));
  expect(fleet.vessels).toHaveLength(0);
});

test('an actual opening wave lands cargo on dry, navigable quay cells', () => {
  const game = new Game(true, 19, false);
  const fight = new Fight(game);
  const south = berthFor(districtRadius('croatia'), 'south');
  const east = berthFor(districtRadius('croatia'), 'east');
  const docks = new Set<string>();
  fight.begin(11);
  const saw = new Set<number>();
  const signals = new Set<string>();
  for (let i = 0; i < 8 / STEP; i++) {
    fight.step(STEP, {
      x: 0,
      z: 0,
      aim: game.player.aim,
      spray: false,
      refill: false,
      burst: false,
      pulse: false,
    });
    for (const event of game.events) signals.add(event.kind);
    game.events.length = 0;
    for (const unit of fight.enemies) {
      expect(unit.landed).toBe(true);
      if (saw.has(unit.id)) continue;
      saw.add(unit.id);
      const cell = cellAt(unit.x, unit.z);
      expect(game.blocked(cell)).toBe(false);
      expect(game.navigation.distance[cell]).toBeGreaterThanOrEqual(0);
      const pier = distance(unit, south.apron) < 3.3 ? south : east;
      expect(distance(unit, pier.apron)).toBeLessThan(3.3);
      docks.add(pier.quay);
      const carrier = fight.landings.vessels.find((v) => v.quay === pier.quay);
      expect(carrier?.ramp).toBe(1);
      expect(carrier!.unloaded).toBeGreaterThan(0);
    }
  }
  expect(saw.size).toBe(40);
  expect(docks.size).toBe(2);
  expect(signals.has('foghorn')).toBe(true);
  expect(signals.has('landing-ramp')).toBe(true);
});

test('clearing combat also clears vessels, cues, and scheduled second arrivals', () => {
  const fleet = new LandingFleet();
  const berth = berthFor(21, 'south');
  const events = {
    inbound: () => undefined,
    ramp: () => undefined,
    unload: () => false,
    divert: () => false,
  };
  fleet.schedule(berth, crate, 0);
  fleet.schedule(berthFor(21, 'east'), crate, 20);
  fleet.step(STEP, false, events);
  expect(fleet.vessels).toHaveLength(1);
  fleet.clear();
  fleet.step(30, false, events);
  expect(fleet.vessels).toHaveLength(0);
});

test('padded cells outside the original borough do not affect passive cleanup or wave income', () => {
  const shift = (dirty: boolean) => {
    const game = new Game(true, 19, false);
    const outer = game.map.tiles.filter(({ x, z }) => Math.max(Math.abs(x), Math.abs(z)) > 22);
    expect(outer.length).toBeGreaterThan(0);
    for (const tile of outer) {
      tile.solid = false;
      tile.dirt = dirty ? 1 : 0;
    }
    game.skip();
    game.timer = 0.26;
    for (let i = 0; i < 16; i++)
      game.step(STEP, { x: 0, z: 0, aim: game.player.aim, spray: false, burst: false, pulse: false });
    expect(game.phase).toBe('upgrade');
    return [game.score.clean, game.points, game.pressure];
  };
  expect(shift(true)).toEqual(shift(false));
});
