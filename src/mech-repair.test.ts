import { describe, expect, test } from 'bun:test';
import { idle } from '../scripts/qa-drive';
import { Game, STEP } from './game';

function finishWave(game: Game) {
  game.skip();
  game.timer = STEP;
  game.step(STEP, idle);
  expect(game.phase).toBe('upgrade');
}

describe('mech repairs', () => {
  test('spends 12 points for up to 25 health, never above full', () => {
    const game = new Game();
    game.player.hp = 60;
    game.points = 24;
    const property = game.map.objectives[0];
    property.hp -= 25;
    const before = property.hp;
    expect(game.mechRepairHealth).toBe(25);
    expect(game.repairMech()).toBe(true);
    expect(game.points).toBe(12);
    expect(game.player.hp).toBe(85);
    expect(game.mechRepairHealth).toBe(15);
    expect(game.repairMech()).toBe(true);
    expect(game.points).toBe(0);
    expect(game.player.hp).toBe(100);
    expect(property.hp).toBe(before);
  });

  test('does not spend at full health, without funds, dead, or while fighting', () => {
    const game = new Game();
    expect(game.repairMech()).toBe(false);
    game.player.hp = 80;
    game.points = 11;
    expect(game.repairMech()).toBe(false);
    expect(game.points).toBe(11);
    game.points = 12;
    game.player.hp = 0;
    expect(game.repairMech()).toBe(false);
    game.player.hp = 80;
    game.skip();
    expect(game.repairMech()).toBe(false);
    game.survivors.xp = game.survivors.goal;
    game.step(STEP, idle);
    expect(game.openFieldDraft()).toBe(true);
    expect(game.repairMech()).toBe(false);
    expect(game.player.hp).toBe(80);
    expect(game.points).toBe(12);
  });

  test('available in the wave report before selecting an upgrade; free recovery is not lost', () => {
    const game = new Game(true);
    for (let wave = 1; wave <= 2; wave++) {
      finishWave(game);
      expect(game.buyUpgrade(game.choices[0])).toBe(true);
    }
    game.player.hp = 75;
    finishWave(game);
    expect(game.player.hp).toBe(85);
    const points = game.points;
    const offered = [...game.choices];
    expect(game.repairMech()).toBe(true);
    expect(game.player.hp).toBe(100);
    expect(game.points).toBe(points - 12);
    expect(game.choices).toEqual(offered);
    expect(game.phase).toBe('upgrade');
    expect(game.buyUpgrade(offered[0])).toBe(true);
    expect(game.phase).toBe('prep');
    expect(game.player.hp).toBe(100);
  });
});
