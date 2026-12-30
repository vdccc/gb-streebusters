import { expect, test } from 'bun:test';
import { Game, STEP } from '../game';
import { idle } from '../../scripts/qa-drive';

test('observer and variation seed leave the original dispatch and draft streams alone', () => {
  const stock = new Game(true, 41);
  const measured = new Game(true, 41, false, stock.route, 'campaign', {
    observer: { record() {} },
    variationSeed: 91,
  });
  for (const game of [stock, measured]) {
    game.skip();
    for (let tick = 0; tick < 360; tick++) game.step(STEP, idle);
  }
  expect(stock.enemies.length).toBeGreaterThan(0);
  expect(measured.enemies).toEqual(stock.enemies);
  expect(measured.player).toEqual(stock.player);
  expect(measured.map.objectives).toEqual(stock.map.objectives);
  expect(measured.random()).toBe(stock.random());
  expect(measured.survivors).toEqual(stock.survivors);
});
