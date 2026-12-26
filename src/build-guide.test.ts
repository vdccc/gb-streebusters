import { describe, expect, test } from 'bun:test';
import { Game } from './game';
import { BuildGuide } from './build-guide';

describe('build placement guide', () => {
  test('selecting gear suggests legal tiles and previews the equipment without spending', () => {
    const game = new Game();
    const guide = new BuildGuide();
    game.select('barrier');
    const before = guide.draw(game, true);
    expect(before.state).toBe('ready');
    expect(before.suggestions.length).toBeGreaterThan(0);
    expect(before.suggestions.every((at) => game.placementAt(at)?.valid)).toBe(true);
    expect(before.preview?.valid).toBe(true);
    expect(before.preview?.linked).toBe(false);
    expect(game.points).toBe(36);
  });

  test('a blocked tile reports invalid before confirmation and cannot spend points', () => {
    const game = new Game();
    const guide = new BuildGuide();
    game.select('sprinkler');
    const at = { x: game.player.x, z: game.player.z };
    expect(guide.tap(game, at)).toBe(false);
    expect(guide.draw(game, true).state).toBe('invalid');
    expect(guide.draw(game, true).preview?.valid).toBe(false);
    expect(guide.draw(game, true).preview?.linked).toBe(false);
    expect(guide.tap(game, at)).toBe(false);
    expect(guide.draw(game, true).state).toBe('invalid');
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
    expect(guide.draw(game, true).state).toBe('confirm');
    expect(guide.draw(game, true).preview?.at).toEqual(at);
    expect(guide.draw(game, true).preview?.linked).toBe(true);
    expect(game.points).toBe(36);
    expect(guide.tap(game, at)).toBe(true);
    expect(game.points).toBe(18);
    expect(game.deployables).toHaveLength(1);
    expect(guide.draw(game, true).state).toBe('ready');
  });

  test('a Switchbox previews without a relay and spends only on a second legal tap', () => {
    const game = new Game();
    const guide = new BuildGuide();
    game.select('cabinet');
    const site = guide.draw(game, true).suggestions[0];
    expect(guide.tap(game, game.map.taps[0])).toBe(false);
    expect(guide.tap(game, game.map.taps[0])).toBe(false);
    expect(guide.draw(game, true).state).toBe('invalid');
    expect(guide.tap(game, site)).toBe(false);
    expect(guide.draw(game, true).preview).toMatchObject({ at: site, valid: true, linked: false });
    expect(game.points).toBe(36);
    expect(guide.tap(game, site)).toBe(true);
    expect(game.points).toBe(22);
    expect(game.deployables).toMatchObject([{ kind: 'cabinet', hp: 24 }]);
  });

  test('the ghost links only if it would win the next visible relay, including cell ties', () => {
    const game = new Game(false, 19);
    const guide = new BuildGuide();
    Object.assign(game.player, { x: 0.5, z: -0.5 });
    game.select('sprinkler');
    expect(game.place({ x: 2.5, z: -0.5 })).toBe(true);
    guide.hover({ x: -1.5, z: -0.5 });
    expect(guide.draw(game, false).preview?.linked).toBe(true);
    game.player.x += 0.1;
    expect(guide.draw(game, false).preview?.linked).toBe(false);
    game.player.x -= 0.2;
    expect(guide.draw(game, false).preview?.linked).toBe(true);
    expect(game.points).toBe(18);
  });

  test('a valid sprinkler at the 5.2-tile relay limit loses its link just beyond it', () => {
    const game = new Game(false, 19);
    Object.assign(game.player, { x: 1.7, z: -0.5 });
    game.select('sprinkler');
    const at = { x: -3.5, z: -0.5 };
    expect(game.placementAt(at)).toMatchObject({ valid: true, linked: true });
    game.player.x += 0.001;
    expect(game.placementAt(at)).toMatchObject({ valid: true, linked: false });
  });

  test('a selected tool reports a shortfall as soon as the remaining budget drops', () => {
    const game = new Game();
    const guide = new BuildGuide();
    game.select('tap');
    const at = guide.draw(game, true).suggestions[0];
    guide.tap(game, at);
    game.points = 21;
    const feedback = guide.draw(game, true);
    expect(feedback.state).toBe('costly');
    expect(feedback.suggestions).toEqual([]);
    expect(guide.tap(game, at)).toBe(false);
    expect(game.points).toBe(21);
  });

  test('explicit placement keeps repeat taps as previews and only spends on confirmation', () => {
    const game = new Game();
    const guide = new BuildGuide(true);
    game.select('sprinkler');
    const at = guide.draw(game, true).suggestions[0];
    expect(guide.confirm(game)).toBe(false); // The suggested ghost isn't a selected tile.
    guide.tap(game, game.player);
    guide.tap(game, game.player);
    expect(guide.draw(game, true).state).toBe('invalid');
    expect(guide.confirm(game)).toBe(false);
    guide.tap(game, at);
    guide.tap(game, at);
    expect(game.points).toBe(36);
    expect(guide.confirm(game)).toBe(true);
    expect(game.points).toBe(18);
    expect(guide.confirm(game)).toBe(false);
    expect(game.deployables).toHaveLength(1);
  });
});
