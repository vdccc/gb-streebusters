import { expect, test } from 'bun:test';
import { idle } from '../scripts/qa-drive';
import { Fight } from './fight';
import { Game, STEP } from './game';
import { BEARINGS, bearingFor, berthFor, LandingFleet, type Bearing, type Cargo } from './landing';
import { cellAt, distance } from './world';

const crate: Cargo[] = Array.from({ length: 8 }, (_, i) => ({
  kind: i % 2 ? 'courier' : 'clerk',
  escort: i !== 0,
}));

type Events = Parameters<LandingFleet['step']>[2];

function sail(fleet: LandingFleet, quick: boolean, events: Events) {
  for (let i = 0; i < 20 / STEP; i++) fleet.step(STEP, quick, events);
}

test('one convoy and four two-trip waves each cover the compass before repeating', () => {
  const convoy = Array.from({ length: 9 }, (_, trip) => bearingFor(1, trip));
  expect(convoy).toEqual(['S', 'NW', 'E', 'SW', 'N', 'SE', 'W', 'NE', 'S']);
  const short = [1, 2, 3, 4].flatMap((wave) => [bearingFor(wave, 0), bearingFor(wave, 1)]);
  expect(new Set(short)).toEqual(new Set(BEARINGS));
});

test('a moving craft retains its roster until the ramp is lowered, then unloads in order', () => {
  const fleet = new LandingFleet();
  const berth = berthFor('croatia', 'S');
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
      expect(boat.progress).toBeGreaterThan(0);
      expect(boat.progress).toBeLessThan(1);
      inland = boat.z;
    }
  }
  expect(delivered).toEqual(crate);
  expect(fleet.vessels).toHaveLength(0);
});

test('due ships wait in order for both a free berth and a free slot, including departures', () => {
  const fleet = new LandingFleet();
  const order = ['S', 'S', 'NW', 'NE', 'E'] as const;
  for (const bearing of order) fleet.schedule(berthFor('croatia', bearing), [crate[0]], 0);
  const arrivals: Bearing[] = [];
  const landed: Bearing[] = [];
  sail(fleet, true, {
    inbound: ({ bearing }) => {
      expect(fleet.vessels.length).toBeLessThanOrEqual(2);
      expect(fleet.vessels.filter((v) => v.bearing === bearing)).toHaveLength(1);
      arrivals.push(bearing);
    },
    ramp: () => undefined,
    unload: (_, berth) => {
      landed.push(berth.bearing);
      return true;
    },
    divert: () => false,
  });
  expect(arrivals).toEqual([...order]);
  expect(landed).toEqual([...order]);
  expect(fleet.vessels).toHaveLength(0);
});

test('calling a convoy skips only idle time, and empty departing ships do not count as cargo', () => {
  const fleet = new LandingFleet();
  fleet.schedule(berthFor('croatia', 'S'), [crate[0]], 10);
  fleet.schedule(berthFor('croatia', 'NW'), [crate[1]], 12);
  const arrivals: number[] = [];
  const landed: number[] = [];
  let time = 0;
  const events: Events = {
    inbound: () => arrivals.push(time),
    ramp: () => undefined,
    unload: () => {
      landed.push(time);
      return true;
    },
    divert: () => false,
  };
  expect(fleet.pendingCargo).toBe(true);
  for (; time < 6 && fleet.pendingCargo; time += STEP) {
    fleet.callNext();
    fleet.step(STEP, false, events);
  }
  expect(arrivals).toHaveLength(2);
  expect(arrivals[0]).toBe(0);
  expect(arrivals[1]).toBeCloseTo(2, 1);
  expect(landed).toHaveLength(2);
  for (const [i, at] of landed.entries()) {
    expect(at - arrivals[i]).toBeCloseTo(2.35 + 0.54 + 0.32, 1);
  }
  expect(fleet.pendingCargo).toBe(false);
  expect(fleet.vessels.map((v) => v.phase)).toEqual(['depart', 'depart']);
});

test('a partial row transfers the boss and pending escorts once onto an active ship', () => {
  const fleet = new LandingFleet();
  const source = berthFor('canada', 'E');
  const relief = berthFor('canada', 'SW');
  const boss: Cargo = { kind: 'market', escort: false };
  const manifest = [crate[0], crate[1], boss, ...crate.slice(2)];
  fleet.schedule(source, manifest, 0);
  fleet.schedule(relief, crate, 1.5);
  const arrivals: Bearing[] = [];
  const landed: Cargo[] = [];
  sail(fleet, true, {
    inbound: (craft) => arrivals.push(craft.bearing),
    ramp: () => undefined,
    unload: (cargo, berth, seat) => {
      if (berth === source && seat >= 2) return false;
      landed.push(cargo);
      return true;
    },
    divert: (pending, berth) => {
      expect(berth).toBe(source);
      expect(pending).toEqual(manifest.slice(2));
      fleet.redirect(relief, pending);
      return true;
    },
  });
  expect(arrivals).toEqual(['E', 'SW']);
  expect(landed).toEqual([...manifest.slice(0, 2), ...crate, ...manifest.slice(2)]);
  expect(fleet.vessels).toHaveLength(0);
});

test.each([true, false])('failed diversions keep cargo until the next retry (short=%s)', (quick) => {
  const fleet = new LandingFleet();
  const source = berthFor('europe', 'NE');
  const relief = berthFor('europe', 'SE');
  fleet.schedule(source, crate, 0);
  const waits: number[] = [];
  const landed: Cargo[] = [];
  let time = 0;
  let since = 0;
  const events: Events = {
    inbound: () => undefined,
    ramp: () => {
      since = time;
    },
    unload: (cargo, berth) => {
      if (berth === source) return false;
      landed.push(cargo);
      return true;
    },
    divert: (pending) => {
      waits.push(time - since);
      since = time;
      if (waits.length === 1) return false;
      fleet.redirect(relief, pending);
      return true;
    },
  };
  for (; time < 20; time += STEP) fleet.step(STEP, quick, events);
  expect(waits).toHaveLength(2);
  const retry = quick ? 1 : 2.5;
  for (const wait of waits) {
    expect(wait).toBeGreaterThanOrEqual(retry - 1e-8);
    expect(wait).toBeLessThan(retry + (quick ? 0.18 : 0.32) + STEP);
  }
  expect(landed).toEqual(crate);
  expect(fleet.vessels).toHaveLength(0);
});

function manifestFor(wave: number, call = false, short = false, seed = 19) {
  const game = new Game(short, seed, call);
  game.wave = wave;
  const fight = new Fight(game);
  fight.begin(11);
  const cargo: Cargo[] = [];
  sail(fight.landings, short, {
    inbound: (craft) => cargo.push(...craft.cargo),
    ramp: () => {},
    unload: () => true,
    divert: () => false,
  });
  expect(fight.landings.pendingCargo).toBe(false);
  return cargo;
}

test.each([4, 7, 9])('wave %i converts only the first regular Dozer to a Roller', (wave) => {
  const cargo = manifestFor(wave);
  const leaders = cargo.filter((seat) => seat.kind === 'dozer' && !seat.escort);
  expect(leaders.length).toBeGreaterThan(1);
  expect(cargo.filter((seat) => seat.roller)).toEqual([leaders[0]]);
  expect(leaders[0].roller).toBe(true);
});

test('no Roller is added to a call, an ordinary wave or a manifest without Dozers', () => {
  for (const cargo of [manifestFor(7, true), manifestFor(8)]) {
    expect(cargo.some((seat) => seat.kind === 'dozer')).toBe(true);
    expect(cargo.some((seat) => seat.roller)).toBe(false);
  }
  const light = manifestFor(4, false, true, 5);
  expect(light.some((seat) => seat.kind === 'dozer' || seat.roller)).toBe(false);
});

test('a redirected Roller lands once beside a standard Dozer with the same hull', () => {
  const game = new Game(true, 19);
  const fight = new Fight(game);
  const [berth] = game.map.berths;
  fight.landings.schedule(berth, [{ kind: 'dozer', escort: false }], 0);
  fight.step(STEP, idle);
  fight.landings.redirect(berth, [{ kind: 'dozer', escort: false, roller: true }]);
  for (let i = 0; i < 3 / STEP && fight.landings.pendingCargo; i++) fight.step(STEP, idle);
  expect(fight.enemies).toHaveLength(2);
  const [ordinary, roller] = fight.enemies;
  expect(ordinary.roller).toBeFalsy();
  expect(roller).toMatchObject({ kind: 'dozer', roller: true, landed: true, hp: ordinary.hp });
});

test('wave one lands first in the south, then northwest, on dry navigable ramp cells', () => {
  const game = new Game(true, 19, false);
  const fight = new Fight(game);
  const docks = new Map<number, Bearing>();
  for (const berth of game.map.berths) {
    for (const at of berth.files.flat()) docks.set(cellAt(at.x, at.z), berth.bearing);
  }
  const arrivals = new Map<Bearing, number>();
  fight.begin(11);
  const saw = new Set<number>();
  const signals = new Set<string>();
  for (let i = 0; i < 8 / STEP; i++) {
    fight.step(STEP, idle);
    for (const event of game.events) signals.add(event.kind);
    game.events.length = 0;
    for (const unit of fight.enemies) {
      expect(unit.landed).toBe(true);
      if (saw.has(unit.id)) continue;
      saw.add(unit.id);
      const cell = cellAt(unit.x, unit.z);
      expect(game.blocked(cell)).toBe(false);
      expect(game.navigation.distance[cell]).toBeGreaterThanOrEqual(0);
      const bearing = docks.get(cell)!;
      arrivals.set(bearing, (arrivals.get(bearing) ?? 0) + 1);
      const carrier = fight.landings.vessels.find((v) => v.bearing === bearing);
      expect(carrier?.ramp).toBe(1);
      expect(carrier!.unloaded).toBeGreaterThan(0);
    }
  }
  expect(saw.size).toBe(40);
  expect([...arrivals]).toEqual([
    ['S', 20],
    ['NW', 20],
  ]);
  expect(signals.has('foghorn')).toBe(true);
  expect(signals.has('landing-ramp')).toBe(true);
});

function shiftAt(short: boolean, wave: number) {
  const game = new Game(short, 19);
  if (wave === 1) return game;
  game.wave = wave - 1;
  game.skip();
  game.timer = STEP;
  game.step(STEP, idle);
  expect(game.buyUpgrade(game.choices[0])).toBe(true);
  return game;
}

for (const short of [false, true]) {
  test.each([1, 4, 7])(`wave %i sends a west crew inland (short=${short})`, (wave) => {
    const game = shiftAt(short, wave);
    const west = game.map.berths[BEARINGS.indexOf('W')];
    expect(west.apron.x).toBeLessThan(0);
    expect(game.map.gates).toContainEqual(west.apron);
    const fight = new Fight(game);
    fight.landings.schedule(west, crate, 0);
    const crew = new Set<number>();
    let inland = false;
    for (let i = 0; i < (short ? 7 : 20) / STEP && !inland; i++) {
      fight.step(STEP, idle);
      const ship = fight.landings.vessels.find((craft) => craft.bearing === 'W');
      for (const bot of fight.enemies) {
        if (crew.has(bot.id)) {
          if (bot.x > west.apron.x + 4) inland = true;
        } else if (bot.landed && distance(bot, west.apron) < 3.3) {
          expect(ship?.ramp).toBe(1);
          expect(ship!.x).toBeLessThan(west.lip.x);
          expect(Math.sin(ship!.berth.yaw)).toBeCloseTo(1);
          const cell = cellAt(bot.x, bot.z);
          expect(game.blocked(cell)).toBe(false);
          expect(game.navigation.distance[cell]).toBeGreaterThanOrEqual(0);
          crew.add(bot.id);
        }
      }
    }
    expect(crew.size).toBeGreaterThanOrEqual(3);
    expect(inland).toBe(true);
  });
}

test('clearing combat also clears vessels, cues, and scheduled second arrivals', () => {
  const fleet = new LandingFleet();
  const berth = berthFor('croatia', 'S');
  const events = {
    inbound: () => undefined,
    ramp: () => undefined,
    unload: () => false,
    divert: () => false,
  };
  fleet.schedule(berth, crate, 0);
  fleet.schedule(berthFor('croatia', 'NW'), crate, 20);
  fleet.step(STEP, false, events);
  expect(fleet.vessels).toHaveLength(1);
  fleet.clear();
  fleet.step(30, false, events);
  expect(fleet.pendingCargo).toBe(false);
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
    for (let i = 0; i < 16; i++) game.step(STEP, idle);
    expect(game.phase).toBe('upgrade');
    return [game.score.clean, game.points, game.pressure];
  };
  expect(shift(true)).toEqual(shift(false));
});

test.each([
  { short: false, wave: 9, cargo: 148 },
  { short: false, wave: 10, cargo: 157 },
  { short: true, wave: 9, cargo: 48 },
  { short: true, wave: 10, cargo: 53 },
])(
  'Northbank wave $wave limits total cargo and still clears early (short=$short)',
  ({ short, wave, cargo }) => {
    const game = shiftAt(short, wave);
    expect(game.map.district).toBe('canada');
    game.skip();
    const limit = game.timer;
    const piers = new Set<Bearing>();
    let market = 0;
    let landed = 0;
    let elapsed = 0;
    for (; elapsed < limit && game.phase === 'combat'; elapsed += STEP) {
      game.step(STEP, idle);
      for (const ship of game.landings) if (ship.unloaded) piers.add(ship.bearing);
      for (const bot of game.enemies) {
        if (bot.landed) landed++;
        if (bot.kind === 'market') market++;
        bot.hp = 0;
      }
    }
    expect(landed).toBe(cargo);
    expect(market).toBe(wave === 10 ? 1 : 0);
    const trips = short ? 2 : Math.floor(limit / 8);
    expect(piers).toEqual(new Set(Array.from({ length: trips }, (_, i) => bearingFor(wave, i))));
    expect(elapsed).toBeLessThan(limit - 1);
    expect(game.phase).toBe(wave === 10 ? 'prep' : 'upgrade');
    if (wave === 10) expect(game.yokai?.parts.body.hp).toBeGreaterThan(0);
  },
);

function stressConvoy(game: Game, pressure: string) {
  if (pressure === 'hits') game.player.hp -= 10;
  if (pressure === 'property') for (const o of game.map.objectives.slice(0, 2)) o.hp--;
  if (pressure === 'nearby' || pressure === 'thirsty') {
    if (pressure === 'thirsty') game.player.water = 40;
    const support = new Fight(game);
    for (let i = 0; i < (pressure === 'nearby' ? 10 : 5); i++) support['spawn']('clerk', game.player);
    game.enemies.push(...support.enemies);
  }
}

function launchTrace(
  pressure: 'neutral' | 'hits' | 'clear' | 'property' | 'nearby' | 'thirsty',
  short = false,
  call = false,
  wave = 2,
  boss = false,
) {
  const game = new Game(short, 19, call);
  game.wave = wave;
  const fleet = new LandingFleet();
  fleet.begin(game, 90);
  const log: { at: number; cargo: readonly Cargo[]; bearing: Bearing }[] = [];
  const manifest: Cargo[] = [{ kind: 'clerk', escort: false }];
  for (const [i, delay] of [0, 5, 14, 21].entries()) {
    const seats: Cargo[] = boss && i === 2 ? [{ kind: 'permit', escort: false }] : manifest;
    fleet.schedule(game.map.berths[i], seats, delay);
  }
  let tick = 0;
  const events: Events = {
    inbound: (craft) => log.push({ at: tick * STEP, bearing: craft.bearing, cargo: craft.cargo }),
    ramp: () => {},
    unload: () => true,
    divert: () => false,
  };
  for (tick = 1; tick <= 24 / STEP; tick++) {
    if (tick === 6 / STEP) stressConvoy(game, pressure);
    if (pressure === 'clear' && tick >= 6 / STEP && tick <= 8 / STEP && tick % 60 === 0)
      game.disabled += 4;
    fleet.step(STEP, short, events);
  }
  return log;
}

test('the convoy director shifts a single clock without changing seats, direction or order', () => {
  const baseline = launchTrace('neutral');
  const seats = (log: typeof baseline) => log.map(({ cargo, bearing }) => ({ cargo, bearing }));
  for (const pressure of ['hits', 'property', 'nearby', 'thirsty', 'clear'] as const) {
    const paced = launchTrace(pressure);
    expect(seats(paced)).toEqual(seats(baseline));
    // Sustained crowd/water stress starts a second peak after recovery.
    const sustained = pressure === 'nearby' || pressure === 'thirsty';
    expect(paced.map((row) => row.at)).toEqual([
      STEP,
      5,
      pressure === 'clear' ? 13 : 15.5,
      sustained ? 22.5 : 21,
    ]);
  }
  for (const [short, call, wave] of [
    [true, false, 2],
    [false, true, 2],
    [false, false, 1],
  ] as const) {
    expect(launchTrace('hits', short, call, wave)).toEqual(baseline);
  }
  const bosses = launchTrace('hits', false, false, 3, true);
  expect(bosses.map((row) => row.at)).toEqual([STEP, 5, 14, 22.5]);
});

test('new district convoys adapt only in normal play', () => {
  for (const wave of [11, 14, 19]) {
    expect(launchTrace('clear', false, false, wave)[2].at).toBe(13);
    expect(launchTrace('clear', true, false, wave)[2].at).toBe(14);
  }
});

test('calling early cannot steal teaching time; fixed clocks do not compress', () => {
  for (const fixed of [true, false]) {
    const game = new Game(false, 19);
    game.wave = 11;
    const fleet = new LandingFleet();
    fleet.begin(game, 90, fixed);
    fleet.schedule(game.map.berths[0], crate, 5, false, 192);
    let launch = -1;
    for (let tick = 0; tick < 330; tick++) {
      fleet.callNext();
      fleet.step(STEP, false, {
        inbound: () => {
          launch = tick;
        },
        ramp: () => {},
        unload: () => true,
        divert: () => false,
      });
    }
    expect(launch).toBe(fixed ? 299 : 192);
  }
});

test('a held leader and escorts leave the ramp free and return together once admitted', () => {
  const fleet = new LandingFleet();
  const escort: Cargo = { kind: 'clerk', escort: true };
  const held: Cargo = { kind: 'inspector', escort: false };
  const later: Cargo = { kind: 'dozer', escort: false };
  fleet.schedule(berthFor('croatia', 'E'), [held, escort, escort, escort, later], 0);
  const delivered: Cargo[] = [];
  let admit = false;
  const events: Events = {
    inbound: () => {},
    ramp: () => {},
    admit: (seat) => seat !== held || admit,
    unload: (seat) => {
      delivered.push(seat);
      return true;
    },
    divert: () => false,
  };
  sail(fleet, true, events);
  expect(delivered).toEqual([later]);
  expect(fleet.pendingCargo).toBe(true);
  admit = true;
  sail(fleet, true, events);
  expect(delivered).toEqual([later, held, escort, escort, escort]);
  expect(fleet.pendingCargo).toBe(false);
});
