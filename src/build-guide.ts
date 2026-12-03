import { BUILD } from './content';
import type { Game } from './game';
import type { Point } from './model';
import { cellAt, NO_CELL } from './world';

export const BUILD_MARK_LIMIT = 18;

type Preview = { at: Point; valid: boolean };

export interface BuildFeedback {
  hint: string;
  state: 'choose' | 'ready' | 'confirm' | 'invalid' | 'costly';
  preview: Preview | null;
  suggestions: readonly Point[];
}

const sameTile = (left: Point | null, right: Point) =>
  left && Math.floor(left.x) === Math.floor(right.x) && Math.floor(left.z) === Math.floor(right.z);

/** Keep placement intent separate from weapon aim and the player's last world position. */
export class BuildGuide {
  private focus: Point | null = null;
  private failed: 'invalid' | 'costly' | null = null;
  private nearby: Point[] = [];
  private pending: Point[] = [];
  private version = { game: null as Game | null, player: NO_CELL, tool: '', points: -1 };

  constructor(private readonly explicit = false) {}

  reset() {
    this.focus = null;
    this.failed = null;
    this.version.game = null;
  }

  hover(point: Point | null) {
    if (!point || !sameTile(this.focus, point)) this.failed = null;
    this.focus = point;
  }

  tap(game: Game, point: Point) {
    if (!game.build || game.phase !== 'prep') return false;
    if (!this.explicit && sameTile(this.focus, point)) return this.attempt(game, point);
    this.focus = point;
    this.failed = null;
    return false;
  }

  confirm(game: Game) {
    return this.focus !== null && this.attempt(game, this.focus);
  }

  attempt(game: Game, point: Point) {
    if (!game.build || game.phase !== 'prep') return false;
    this.focus = point;
    if (game.place(point, false)) {
      this.failed = null;
      this.focus = null;
      this.version.game = null;
      return true;
    }
    this.failed = game.points < BUILD[game.build].cost ? 'costly' : 'invalid';
    return false;
  }

  draw(game: Game | null, touch: boolean): BuildFeedback {
    if (!game?.build || game.phase !== 'prep') {
      return {
        hint: this.explicit ? 'Choose gear' : 'Pick something to build.',
        state: 'choose',
        preview: null,
        suggestions: [],
      };
    }
    const anchor = cellAt(game.player.x, game.player.z);
    const v = this.version;
    if (v.game !== game || v.player !== anchor || v.tool !== game.build || v.points !== game.points) {
      this.version = { game, player: anchor, tool: game.build, points: game.points };
      this.nearby = [];
      this.pending = [];

      // Exclude the two closest tile steps from recommendations, so stepping
      // within the current tile does not leave a marker under the character.
      const x = Math.floor(game.player.x) + 0.5;
      const z = Math.floor(game.player.z) + 0.5;
      for (let dz = -4; dz <= 4; dz++) {
        for (let dx = -4; dx <= 4; dx++) {
          const distance = Math.max(Math.abs(dx), Math.abs(dz));
          if (distance < 2 || dx * dx + dz * dz > 21) continue;
          const index = cellAt(x + dx, z + dz);
          const tile = game.map.tiles[index];
          if (tile && !tile.solid && !tile.claimed) this.pending.push(tile);
        }
      }
      this.pending.sort((a, b) => distanceSq(a, x, z) - distanceSq(b, x, z));
    }
    const limit = this.explicit ? 8 : BUILD_MARK_LIMIT;
    if (game.points >= BUILD[game.build].cost) {
      // A wall needs a full path check. Spread those checks across frames on phones.
      for (let i = 0; i < 3 && this.nearby.length < limit && this.pending.length; i++) {
        const point = this.pending.shift()!;
        if (game.placementAt(point)?.valid) this.nearby.push(point);
      }
    }
    const target = this.focus ?? this.nearby[0];
    const preview = target ? game.placementAt(target) : null;
    if (this.failed) {
      return {
        hint: this.failed === 'costly' ? 'Not enough civic points.' : 'This tile is unavailable.',
        state: this.failed,
        preview,
        suggestions: this.nearby,
      };
    }
    const confirm = touch && !!this.focus;
    const hint = this.explicit
      ? !touch
        ? 'Click a tile to place'
        : confirm
          ? BUILD[game.build].name
          : 'Tap a tile to preview'
      : touch
        ? confirm
          ? 'Tap again to place, or pick another tile.'
          : 'Tap a tile to preview.'
        : 'Move to preview, click to place.';
    return { hint, state: confirm ? 'confirm' : 'ready', preview, suggestions: this.nearby };
  }
}

function distanceSq(at: Point, x: number, z: number) {
  return (at.x - x) ** 2 + (at.z - z) ** 2;
}
