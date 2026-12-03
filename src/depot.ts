import { Game } from './game';
import type { Input } from './model';

export const DEPOT_GATE = { x: 0.5, z: 6.46 };
export const PRACTICE_TAP = { x: 2.5, z: 10.5, active: true };
const PLAYER = { x: 0.5, z: 10.5 };
export const DEPOT_FRAME = { x: -0.15, z: 9.0 };

export class PracticeDepot {
  game = this.makeYard();

  reset() {
    this.game = this.makeYard();
  }

  private makeYard() {
    const game = new Game();
    // This map is never reused by a scoring run.
    game.map.taps = [
      { ...PRACTICE_TAP },
      ...game.map.taps.filter(({ x, z }) => x <= -5 || x >= 4 || z <= 6 || z >= 13),
    ];
    game.residents = [];
    game.notice = null;
    Object.assign(game.player, PLAYER);
    Object.assign(game.player.aim, { x: PLAYER.x, z: PLAYER.z - 1 });
    Object.assign(game.player.streamEnd, PLAYER);
    for (const tile of game.map.tiles) {
      const { x, z } = tile;
      const yard = x > -5 && x < 4 && z > 6 && z < 13;
      const garage = x < -1 && x > -5 && z > 7 && z < 10;
      tile.solid ||= !yard || garage || z === 6.5;
      if (yard) tile.ground = 'paving';
      if (z === 8.5 && (x === 0.5 || x === 1.5)) tile.dirt = 0.8;
    }
    return game;
  }

  step(dt: number, input: Input) {
    this.game.stepPractice(dt, input);
  }
}
