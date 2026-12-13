import { describe, expect, test } from 'bun:test';
import { idle } from '../scripts/qa-drive';
import { Game, STEP } from './game';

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

  test('instant use in prep or combat, capped by upgraded capacity, never overdrawing', () => {
    const game = new Game(true);
    game.buyEmergencyTank();
    game.buyEmergencyTank();
    game.player.water = 0;
    expect(game.useEmergencyTank()).toBe(true);
    expect(game.player.water).toBe(40);
    game.skip();
    expect(game.buyEmergencyTank()).toBe(false);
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
