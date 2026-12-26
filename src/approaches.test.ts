import { expect, test } from 'bun:test';
import { idle } from '../scripts/qa-drive';
import { MAX_ENEMIES } from './content';
import { Fight } from './fight';
import { Game, STEP } from './game';
import { districtRadius, rimRadius } from './island';
import { BEARINGS, type Bearing, type Berth } from './landing';
import { cellAt, distance, Flow, frontage } from './world';

function advanceTo(wave: number, route = 2) {
  const game = new Game(true, 19, false, route);
  while (game.wave < wave) {
    game.skip();
    game.timer = 0;
    game.step(STEP, idle);
    expect(game.buyUpgrade(game.choices[0])).toBe(true);
  }
  return game;
}

function checkRamp(game: Game, berth: Berth, index: number) {
  const { district, gates } = game.map;
  const { apron, lip, outward, files, yaw } = berth;
  const angle = ((index - 2) * Math.PI) / 4;
  expect(outward.x).toBeCloseTo(Math.cos(angle));
  expect(outward.z).toBeCloseTo(Math.sin(angle));
  expect(Math.sin(yaw)).toBeCloseTo(-outward.x);
  expect(Math.cos(yaw)).toBeCloseTo(-outward.z);
  expect(lip.x * outward.x + lip.z * outward.z).toBeCloseTo(rimRadius(angle, district));
  expect(distance(apron, lip)).toBeCloseTo(
    (lip.x - apron.x) * outward.x + (lip.z - apron.z) * outward.z,
  );

  const radius = districtRadius(district) - 2.5;
  if (!outward.x) expect(apron).toEqual({ x: 0.5, z: outward.z * radius });
  if (!outward.z) expect(apron).toEqual({ x: outward.x * radius, z: -0.5 });
  if (index % 2) {
    expect(Math.abs(apron.x)).toBe(Math.abs(apron.z));
    expect(Math.abs(Math.hypot(apron.x, apron.z) - radius)).toBeLessThan(Math.SQRT1_2);
  }
  expect(files[0][0]).toEqual(apron);
  expect(gates).toContain(apron);
}

function checkFiles(game: Game, berth: Berth, occupied: Set<number>) {
  const { files, outward, lip } = berth;
  for (const [side, file] of files.entries()) {
    expect(file).toHaveLength(4);
    const offset = [0, -1, 1][side];
    for (const [depth, at] of file.entries()) {
      const index = cellAt(at.x, at.z);
      expect(game.map.tiles[index]).toMatchObject({ ...at, solid: false });
      expect(game.placementAt(at)?.valid).toBe(false);
      expect(game.blocked(index)).toBe(false);
      occupied.add(index);

      const center = files[0][depth];
      expect(at.x).toBe(center.x + offset * Math.sign(outward.z));
      expect(at.z).toBe(center.z - offset * Math.sign(outward.x));
      if (!depth) continue;
      expect(distance(file[depth - 1], at)).toBe(1);
      expect(distance(at, lip)).toBeGreaterThan(distance(file[depth - 1], lip));
    }
  }
}

function checkBossDelivery(game: Game, fight: Fight, berth: Berth) {
  const expected =
    game.map.surrounding === 'island' ? 'ship' : berth.bearing.length === 1 ? 'carrier' : 'catapult';
  expect(berth.transport).toBe(expected);
  game.events.length = 0;
  fight.landings.schedule(berth, [{ kind: 'market', escort: false }], 0);
  for (let n = 0; n < 2 / STEP; n++) fight.step(STEP, idle);
  const sounds = game.events.map((e) => e.kind);
  expect(sounds).toContain(
    ({ ship: 'foghorn', carrier: 'rotors', catapult: 'spring' } as const)[expected],
  );
  expect(sounds).toContain(
    ({ ship: 'landing-ramp', carrier: 'hoist', catapult: 'latch' } as const)[expected],
  );
  expect(fight.enemies).toHaveLength(1);
  const boss = fight.enemies[0];
  expect(distance(boss, berth.apron)).toBeLessThan(4);
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      expect(game.blocked(cellAt(boss.x + dx, boss.z + dz))).toBe(false);
    }
  }

  expect(fight.landings.pendingCargo).toBe(false);
  const craft = fight.landings.vessels[0];
  expect(craft.phase).toBe('depart');
  const docked = distance(craft, berth.lip);
  for (let n = 0; n < 1 / STEP; n++) fight.step(STEP, idle);
  expect(distance(craft, berth.lip)).toBeGreaterThan(docked);
  for (let n = 0; n < 1.5 / STEP; n++) fight.step(STEP, idle);
  expect(fight.landings.vessels).toHaveLength(0);
  fight.clear();
}

for (const route of [1, 6])
  test.each([1, 4, 7])(
    'route ' + route + ', wave %i: every approach survives scenery and a placed wall',
    (wave) => {
      const game = advanceTo(wave, route);
      const { berths, objectives, tiles } = game.map;
      expect(berths.map((b) => b.bearing)).toEqual([...BEARINGS]);
      const occupied = new Set<number>();
      game.select('barrier');
      for (const [index, berth] of berths.entries()) {
        checkRamp(game, berth, index);
        checkFiles(game, berth, occupied);
      }
      expect(occupied.size).toBe(8 * 3 * 4);
      expect(game.place({ x: 2.5, z: 0.5 })).toBe(true);

      const flow = new Flow();
      for (const lot of objectives) {
        flow.clear();
        for (const [index, tile] of tiles.entries()) {
          if (frontage(lot, tile) && !game.blocked(index)) flow.seed(index);
        }
        flow.fill(game.blocked);
        for (const cell of occupied) expect(flow.distance[cell]).toBeGreaterThan(0);
      }
      const fight = new Fight(game);
      for (const berth of berths) checkBossDelivery(game, fight, berth);
    },
  );

test('all six mixed routes keep the same seeded roster, upgrade order and terrain', () => {
  const reference = advanceTo(7);
  for (let route = 1; route <= 6; route++) {
    const itinerary = [1, 4, 7].map((wave) => advanceTo(wave, route).map.surrounding);
    expect(new Set(itinerary).size).toBe(2);
    expect(itinerary.map((s) => s === 'canyon')).toEqual([1, 2, 4].map((bit) => Boolean(route & bit)));
    const game = advanceTo(7, route);
    expect(game.map.tiles).toEqual(reference.map.tiles);
    expect(game.levels).toEqual(reference.levels);
    game.skip();
    game.step(STEP, idle);
    const same = advanceTo(7);
    same.skip();
    same.step(STEP, idle);
    expect(game.landings[0].cargo).toEqual(same.landings[0].cargo);
    for (const shift of [game, same]) {
      shift.survivors.xp = shift.survivors.goal;
      shift.step(STEP, idle);
      expect(shift.openFieldDraft()).toBe(true);
    }
    expect(game.survivors.choices).toEqual(same.survivors.choices);
  }
});

test('the first four short shifts actually send craft from all eight bearings', () => {
  const game = advanceTo(1);
  const bearings: Bearing[] = [];
  for (let wave = 1; wave <= 4; wave++) {
    game.skip();
    for (let n = 0; n < 1 / STEP; n++) game.step(STEP, idle);
    expect(game.landings).toHaveLength(2);
    bearings.push(...game.landings.map((craft) => craft.bearing));
    game.timer = 0;
    game.step(STEP, idle);
    expect(game.landings).toHaveLength(0);
    expect(game.buyUpgrade(game.choices[0])).toBe(true);
  }
  expect(bearings).toEqual(['S', 'NW', 'W', 'NE', 'N', 'SE', 'E', 'SW']);
});

function seal(game: Game, berth: Berth, solid: boolean) {
  for (const [at] of berth.files) game.map.tiles[cellAt(at.x, at.z)].solid = solid;
}

test('without an active alternate a stalled ship diverts clockwise past sealed ramps', () => {
  const game = advanceTo(1);
  const source = game.map.berths[BEARINGS.indexOf('W')];
  seal(game, source, true);
  seal(game, game.map.berths[BEARINGS.indexOf('NW')], true);
  const fight = new Fight(game);
  fight.landings.schedule(source, [{ kind: 'market', escort: false }], 0);
  for (let n = 0; n < 5 / STEP && !fight.enemies.length; n++) fight.step(STEP, idle);
  expect(fight.enemies).toHaveLength(1);
  const north = game.map.berths[BEARINGS.indexOf('N')];
  expect(distance(fight.enemies[0], north.apron)).toBeLessThan(4);
});

test.each([
  { blocked: 1, destination: 'NW' },
  { blocked: 7, destination: 'SE' },
  { blocked: 8, destination: 'S' },
])('$blocked blocked: all seats and one boss via $destination', ({ blocked, destination }) => {
  const game = advanceTo(1);
  const target = game.map.berths.find((berth) => berth.bearing === destination)!;
  for (const berth of game.map.berths) {
    if (blocked === 1 && berth.bearing !== 'S') continue;
    if (blocked === 7 && berth === target) continue;
    seal(game, berth, true);
  }
  const fight = new Fight(game);
  fight.begin(11, 'fund');
  let bosses = 0;
  let delivered = 0;
  for (let n = 0; n < 11 / STEP; n++) {
    if (blocked === 8 && n === 4 / STEP) {
      expect(delivered).toBe(0);
      expect(fight.landings.vessels.map((v) => v.crossing)).toEqual([0.88, 0.88]);
      seal(game, target, false);
    }
    fight.step(STEP, idle);
    for (const unit of fight.enemies) {
      expect(unit.landed).toBe(true);
      expect(distance(unit, target.apron)).toBeLessThan(4);
      if (unit.kind === 'fund') bosses++;
      delivered++;
      unit.hp = 0;
    }
  }
  expect(bosses).toBe(1);
  expect(delivered).toBe(41);
  expect(fight.landings.pendingCargo).toBe(false);
});

test('a saturated formation holds its bill until there is room for the first boss', () => {
  const game = new Game(true, 19);
  const fight = new Fight(game);
  fight.begin(11, 'market');
  for (let n = 0; n < 2 / STEP && !fight.enemies.length; n++) fight.step(STEP, idle);
  const bot = fight.enemies[1];
  fight.begin(11, 'market');
  for (let id = 0; id < MAX_ENEMIES; id++) {
    fight.enemies.push({ ...bot, id, x: (id % 16) - 8, z: Math.floor(id / 16) - 6 });
  }
  for (let n = 0; n < 4 / STEP; n++) fight.step(STEP, idle);
  expect(fight.landings.vessels.map((v) => v.unloaded)).toEqual([0, 0]);
  expect(fight.landings.pendingCargo).toBe(true);
  fight.enemies.length = 0;
  for (let n = 0; n < 1 / STEP; n++) fight.step(STEP, idle);
  expect(fight.enemies.filter((e) => e.kind === 'market')).toHaveLength(1);
});

test('a late diagonal delivery can reach a target in an eleven-second shift', () => {
  const game = advanceTo(7);
  const fight = new Fight(game);
  for (const index of [1, 3, 5, 7]) {
    fight.landings.schedule(game.map.berths[index], [{ kind: 'courier', escort: true }], 0.65);
    let engaged = false;
    for (let n = 0; n < 11 / STEP; n++) {
      fight.step(STEP, idle);
      const bot = fight.enemies[0];
      if (bot && (bot.pursuingPlayer || bot.windup > 0)) {
        engaged = true;
        break;
      }
    }
    expect(engaged).toBe(true);
    fight.clear();
  }
});
