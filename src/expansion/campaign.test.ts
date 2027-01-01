import { expect, test } from 'bun:test';
import { Game, STEP } from '../game';
import { fixture } from '../polygon/fixtures';
import { idle } from '../../scripts/qa-drive';
import { districtFor, makeMap, surroundingFor } from '../world';
import { UNITS } from '../content';

function defense(wave: 10 | 11 | 14 | 17 | 19, short: boolean) {
  const game = new Game(short, 41, false, 2);
  const district = districtFor(wave);
  const terrain = makeMap(district, surroundingFor(district, 2));
  const spec = fixture('campaign', { short, route: 2 });
  game.configureTrial({
    ...spec,
    wave,
    terrain,
    hazard: { enabled: true, warningTick: 0 },
    player: { ...spec.player, position: terrain.start },
  });
  game.skip();
  game.timer = STEP;
  return game;
}

for (const short of [false, true]) {
  for (const [wave, x, z] of [
    [11, 4, -3],
    [14, 0.5, 4.5],
    [17, -8.5, 0.5],
  ] as const) {
    test(`wave ${wave} keeps the street still through former machinery windows, short=${short}`, () => {
      const game = defense(wave, short);
      game.timer = 10;
      Object.assign(game.player, { x, z });
      for (let tick = 0; tick < 180; tick++) game.step(STEP, idle);
      expect(game.phase).toBe('combat');
      expect(game.combatTick).toBe(180);
      expect(game.player.x).toBe(x);
      expect(game.player.z).toBe(z);
      expect(game.covers.some((cover) => cover.kind === 'car')).toBe(false);
      expect(game.scheduledMotion()).toEqual([]);
      expect(game.valves).toBeUndefined();
      expect(game.hazardActive).toBe(false);
    });
  }

  test(`Yokai hands off the depleted mech and earned kit exactly once, short=${short}`, () => {
    const game = defense(10, short);
    game.step(STEP, idle);
    expect(game.yokai).toBeDefined();
    game.skip();
    game.survivors.impeller = 'clutch';
    game.emergencyTanks = 2;
    game.player.hp = 57;
    game.player.water = 40;
    game.yokai!.parts.core.hp = 0;
    const score = game.score.defense;
    const cp = game.points;
    for (const lot of game.map.objectives) lot.hp = 0;
    game.map.demolished = true;
    game.step(STEP, idle);
    expect(game.phase).toBe('prep');
    expect(game.wave).toBe(11);
    expect(game.map.district).toBe('lockworks');
    expect(game.score.defense - score).toBe(500);
    expect(game.points - cp).toBe(30);
    expect(game.player.hp).toBe(57);
    expect(game.player.water).toBe(40);
    expect(game.emergencyTanks).toBe(2);
    expect(game.survivors.impeller).toBe('clutch');
    expect(game.survivors.drops).toEqual([]);
    expect(game.map.taps.every((t) => t.active)).toBe(true);
    expect(game.yokai).toBeUndefined();
    expect(game.dispatch?.wave).toBe(11);
    expect(game.machinery).toBeUndefined();
    game.step(STEP, idle);
    expect(game.points - cp).toBe(30);
  });

  test(`Receiver prep keeps the actual street; shutdown loses to simultaneous property loss, short=${short}`, () => {
    const game = defense(19, short);
    const map = game.map;
    map.objectives[0].hp = 21;
    game.player.hp = 48;
    game.player.water = 51;
    game.step(STEP, idle);
    expect(game.phase).toBe('prep');
    expect(game.map).toBe(map);
    expect(game.receiver).toBeDefined();
    expect(game.machinery).toBeUndefined();
    expect(game.valves).toBe(game.receiver!.valves);
    expect(game.player.hp).toBe(48);
    expect(game.player.water).toBe(51);
    expect(map.objectives[0].hp).toBe(21);
    game.skip();
    game.timer = 0;
    game.step(STEP, idle);
    expect(game.phase).toBe('combat');
    const score = game.score.defense;
    game.receiver!.phase = 'shutdown';
    for (const lot of map.objectives) lot.hp = 0;
    game.step(STEP, idle);
    expect(game.phase).toBe('defeat');
    expect(game.score.defense).toBe(score);
  });
}

test('terminal Yokai hits never award a shutdown on defeat', () => {
  const game = defense(10, true);
  game.step(STEP, idle);
  game.skip();
  const cp = game.points;
  game.yokai!.parts.core.hp = 0;
  game.player.hp = 0;
  game.step(STEP, idle);
  expect(game.phase).toBe('defeat');
  expect(game.points).toBe(cp);
});

test('the last available upgrade is not padded and an empty hand advances', () => {
  const game = defense(11, true);
  for (const key of Object.keys(game.levels) as (keyof Game['levels'])[]) game.levels[key] = 3;
  game.levels.tank = 2;
  game.step(STEP, idle);
  expect(game.choices).toEqual(['tank']);
  game.buyUpgrade('tank');
  game.skip();
  game.timer = STEP;
  game.step(STEP, idle);
  expect(game.wave).toBe(13);
  expect(game.phase).toBe('prep');
  expect(game.enemies).toEqual([]);
  expect(game.dispatch?.local.every((seat) => UNITS[seat.kind])).toBe(true);
});
