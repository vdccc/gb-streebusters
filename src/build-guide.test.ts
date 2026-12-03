import { describe, expect, test } from 'bun:test';
import { Game } from './game';
import { BuildGuide } from './build-guide';

describe('build placement guide', () => {
  test('selecting gear suggests legal tiles and previews the equipment without spending', () => {
    const game = new Game();
    const guide = new BuildGuide();
    game.select('barrier');
    const before = guide.draw(game, true);
    expect(before.hint).toBe('Tap a tile to preview.');
    expect(before.state).toBe('ready');
    expect(before.suggestions.length).toBeGreaterThan(0);
    expect(before.suggestions.every((at) => game.placementAt(at)?.valid)).toBe(true);
    expect(before.preview?.valid).toBe(true);
    expect(game.points).toBe(36);
  });

  test('a blocked tile previews without nagging, then reports only a failed attempt', () => {
    const game = new Game();
    const guide = new BuildGuide();
    game.select('sprinkler');
    const at = { x: game.player.x, z: game.player.z };
    expect(guide.tap(game, at)).toBe(false);
    expect(guide.draw(game, true).state).toBe('confirm');
    expect(guide.draw(game, true).preview?.valid).toBe(false);
    expect(guide.tap(game, at)).toBe(false);
    expect(guide.draw(game, true).hint).toBe('This tile is unavailable.');
    expect(game.points).toBe(36);
    guide.reset();
    expect(guide.draw(game, true).state).toBe('ready');
  });

  test('first tap previews without spending and the second tap builds once', () => {
    const game = new Game();
    const guide = new BuildGuide();
    game.select('sprinkler');
    const at = guide.draw(game, true).suggestions[0];
    expect(guide.tap(game, at)).toBe(false);
    expect(guide.draw(game, true).preview?.at).toEqual(at);
    expect(game.points).toBe(36);
    expect(guide.tap(game, at)).toBe(true);
    expect(game.points).toBe(18);
    expect(game.deployables).toHaveLength(1);
    expect(guide.draw(game, true).state).toBe('ready');
  });
  test('explicit placement keeps repeat taps as previews and only spends on confirmation', () => {
    const game = new Game();
    const guide = new BuildGuide(true);
    game.select('sprinkler');
    const at = guide.draw(game, true).suggestions[0];
    expect(guide.confirm(game)).toBe(false); // The suggested ghost isn't a selected tile.
    guide.tap(game, game.player);
    expect(guide.draw(game, true).hint).toBe('Sprinkler');
    guide.tap(game, game.player);
    expect(guide.draw(game, true).state).toBe('confirm');
    expect(guide.confirm(game)).toBe(false);
    expect(guide.draw(game, true).hint).toBe('This tile is unavailable.');
    guide.tap(game, at);
    guide.tap(game, at);
    expect(game.points).toBe(36);
    expect(guide.confirm(game)).toBe(true);
    expect(game.points).toBe(18);
    expect(guide.confirm(game)).toBe(false);
    expect(game.deployables).toHaveLength(1);
  });
});
