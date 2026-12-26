import { describe, expect, test } from 'bun:test';
import { idle } from '../scripts/qa-drive';
import { EMERGENCY_TANK, Game, STEP } from './game';

describe('emergency water tanks', () => {
  test('stock at full water without interfering with field works, up to five', () => {
    const game = new Game();
    game.select('sprinkler');
    expect(game.emergencyTanks).toBe(0);
    for (let i = 0; i < 3; i++) expect(game.buyEmergencyTank()).toBe(true);
    expect(game.points).toBe(0);
    expect(game.buyEmergencyTank()).toBe(false);
    game.points = 36;
    expect(game.buyEmergencyTank()).toBe(true);
    expect(game.buyEmergencyTank()).toBe(true);
    expect(game.buyEmergencyTank()).toBe(false);
    expect(game.points).toBe(12);
    expect(game.useEmergencyTank()).toBe(false);
    expect(game.emergencyTanks).toBe(5);
    expect(game.build).toBe('sprinkler');
    expect(game.deployables).toHaveLength(0);
  });

  test('Buy all spends whole prices only and stops at free slots', () => {
    const game = new Game();
    game.select('sprinkler');
    game.points = 35;
    expect(game.affordableTanks).toBe(2);
    expect(game.buyEmergencyTank(true)).toBe(true);
    expect(game.emergencyTanks).toBe(2);
    expect(game.points).toBe(11);
    expect(game.buyEmergencyTank(true)).toBe(false);

    game.points = 60;
    expect(game.affordableTanks).toBe(3);
    expect(game.buyEmergencyTank(true)).toBe(true);
    expect(game.emergencyTanks).toBe(5);
    expect(game.points).toBe(24);
    expect(game.buyEmergencyTank(true)).toBe(false);
    expect(game.build).toBe('sprinkler');
  });

  test('instant use in prep or combat, capped by upgraded capacity, never overdrawing', () => {
    const game = new Game(true);
    game.buyEmergencyTank();
    game.buyEmergencyTank();
    game.player.water = 0;
    expect(game.useEmergencyTank()).toBe(true);
    expect(game.player.water).toBe(40);
    game.skip();
    expect(game.buyEmergencyTank()).toBe(false);
    expect(game.affordableTanks).toBe(0);
    expect(game.buyEmergencyTank(true)).toBe(false);
    game.player.tank = 125;
    game.player.water = 101;
    expect(game.useEmergencyTank()).toBe(true);
    expect(game.player.water).toBe(125);
    expect(game.emergencyTanks).toBe(0);
    game.player.water = 0;
    expect(game.useEmergencyTank()).toBe(false);
    expect(game.player.water).toBe(0);
    expect(game.points).toBe(12);
  });

  test.each([300, 375])(
    'cannot spend a bottle when the cockpit reads %i L, even just below full',
    (tank) => {
      const game = new Game(true);
      game.player.tank = tank;
      game.points = EMERGENCY_TANK.price * 2;
      expect(game.buyEmergencyTank()).toBe(true);
      expect(game.buyEmergencyTank()).toBe(true);
      for (const deficit of [0, 0.00001, 0.5, 0.99]) {
        game.player.water = tank - deficit;
        expect(game.canUseTank).toBe(false);
        expect(game.useEmergencyTank()).toBe(false);
        expect(game.emergencyTanks).toBe(2);
        expect(game.player.water).toBe(tank - deficit);
      }
      game.player.water = tank - 1;
      expect(game.useEmergencyTank()).toBe(true);
      expect(game.player.water).toBe(tank);
      expect(game.useEmergencyTank()).toBe(false);
      expect(game.emergencyTanks).toBe(1);
    },
  );

  test('Reserve Rack adds one purchased slot per report pick, caps at eight and resets next run', () => {
    const game = new Game(true);
    const restock = () => {
      game.points = 144;
      while (game.canBuyTank) expect(game.buyEmergencyTank()).toBe(true);
      expect(game.emergencyTanks).toBe(game.emergencyTankLimit);
      expect(game.buyEmergencyTank()).toBe(false);
    };
    game.random = () => 0.999999; // Reserve Rack is last in the report pool.
    restock();
    for (let rank = 1; rank <= 4; rank++) {
      game.skip();
      game.timer = STEP;
      game.step(STEP, idle);
      expect(game.phase).toBe('upgrade');
      if (rank <= 3) {
        expect(game.choices).toContain('reserve');
        expect(game.buyUpgrade('reserve')).toBe(true);
        expect(game.levels.reserve).toBe(rank);
        expect(game.emergencyTanks).toBe(4 + rank);
        expect(game.emergencyTankLimit).toBe(5 + rank);
        restock();
      } else {
        expect(game.choices).not.toContain('reserve');
        expect(game.buyUpgrade('reserve')).toBe(false);
        expect(game.emergencyTanks).toBe(8);
      }
    }
    expect(new Game(true).emergencyTankLimit).toBe(5);
  });

  test('no transactions while dead or choosing upgrades, stock follows the run', () => {
    const game = new Game();
    game.buyEmergencyTank();
    game.player.water = 15;
    game.player.hp = 0;
    expect(game.buyEmergencyTank()).toBe(false);
    expect(game.useEmergencyTank()).toBe(false);
    game.player.hp = 100;
    for (let wave = 1; wave <= 3; wave++) {
      game.skip();
      game.survivors.xp = game.survivors.goal;
      game.step(STEP, idle);
      expect(game.openFieldDraft()).toBe(true);
      expect(game.useEmergencyTank()).toBe(false);
      expect(game.closeFieldDraft()).toBe(true);
      game.timer = STEP;
      game.step(STEP, idle);
      expect(game.phase).toBe('upgrade');
      expect(game.buyEmergencyTank()).toBe(false);
      expect(game.useEmergencyTank()).toBe(false);
      expect(game.buyUpgrade(game.choices[0])).toBe(true);
    }
    expect(game.map.district).toBe('europe');
    expect(game.emergencyTanks).toBe(1);
    expect(new Game().emergencyTanks).toBe(0);
  });
});
