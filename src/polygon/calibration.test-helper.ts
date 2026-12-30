import { Game } from '../game';
import type { TrialObserver } from './events';

export function calibration(observer?: TrialObserver) {
  const game = new Game(false, 41, false, 1, 'campaign', { trial: true, observer });
  game.phase = 'combat';
  const position = { x: game.player.x, z: game.player.z + 4 };
  const target = game.spawnFixture({
    id: 'target',
    kind: 'clerk',
    variant: 'normal',
    position,
    facing: 0,
    tick: 0,
    count: 1,
    spacing: 0,
    controller: 'fixed',
    hp: 100000,
  });
  const input = { x: 0, z: 0, aim: position, spray: true, burst: false, pulse: false };
  return { game, target, input };
}
