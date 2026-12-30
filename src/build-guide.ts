import { conductingCells } from './conduction';
import type { Game } from './game';
import { t } from './i18n';
import type { GameView, Point } from './model';
import { cellAt, NO_CELL } from './world';

export const BUILD_MARK_LIMIT = 18;
export const FOOTPRINT_LIMIT = 25;

interface Footprint {
  possible: Int16Array;
  count: number;
  live: Int16Array;
  connected: number;
}

export interface BuildFeedback {
  hint: string;
  state: 'choose' | 'ready' | 'confirm' | 'invalid' | 'costly';
  preview: GameView['placement'];
  suggestions: readonly Point[];
  footprint?: Footprint;
}

const idle: BuildFeedback = {
  hint: t('Choose a tool', 'Выбери объект'),
  state: 'choose',
  preview: null,
  suggestions: [],
};

const sameTile = (left: Point | null, right: Point) =>
  left && Math.floor(left.x) === Math.floor(right.x) && Math.floor(left.z) === Math.floor(right.z);

/** Keep placement intent separate from weapon aim and the player's last world position. */
export class BuildGuide {
  private focus: Point | null = null;
  private nearby: Point[] = [];
  private pending: Point[] = [];
  private version = { game: null as Game | null, player: NO_CELL, tool: '', points: -1, revision: -1 };
  private readonly footprint: Footprint = {
    possible: new Int16Array(FOOTPRINT_LIMIT),
    count: 0,
    live: new Int16Array(FOOTPRINT_LIMIT),
    connected: 0,
  };
  private readonly parents = new Int8Array(FOOTPRINT_LIMIT);
  private readonly depths = new Uint8Array(FOOTPRINT_LIMIT);

  constructor(private readonly explicit = false) {}

  reset() {
    this.focus = null;
    this.version.game = null;
  }

  hover(point: Point | null) {
    this.focus = point;
  }

  tap(game: Game, point: Point) {
    if (!game.build || game.phase !== 'prep') return false;
    if (!this.explicit && sameTile(this.focus, point)) return this.attempt(game, point);
    this.focus = point;
    return false;
  }

  confirm(game: Game) {
    return this.focus !== null && this.attempt(game, this.focus);
  }

  attempt(game: Game, point: Point) {
    if (!game.build || game.phase !== 'prep') return false;
    this.focus = point;
    if (!game.place(point, false)) return false;
    this.reset();
    return true;
  }

  private circuit(game: Game, at: Point) {
    const { map, blocked } = game;
    const { footprint, parents, depths } = this;
    const cell = cellAt(at.x, at.z);
    // The dry route may be shorter, so trace the live network separately.
    footprint.count = conductingCells(map, cell, blocked, footprint.possible, parents, depths, false);
    footprint.connected = conductingCells(map, cell, blocked, footprint.live, parents, depths);
    return footprint;
  }

  draw(game: Game | null, touch: boolean): BuildFeedback {
    if (!game?.build || game.phase !== 'prep') return idle;
    const anchor = cellAt(game.player.x, game.player.z);
    const v = this.version;
    const revision = game.layoutRevision;
    if (
      v.game !== game ||
      v.player !== anchor ||
      v.tool !== game.build ||
      v.points !== game.points ||
      v.revision !== revision
    ) {
      this.version = { game, player: anchor, tool: game.build, points: game.points, revision };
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
          if (tile && !tile.solid) this.pending.push(tile);
        }
      }
      this.pending.sort((a, b) => distanceSq(a, x, z) - distanceSq(b, x, z));
    }
    const limit = this.explicit ? 8 : BUILD_MARK_LIMIT;
    const affordable = game.points >= game.rules.build[game.build].cost;
    if (affordable) {
      // A wall needs a full path check. Spread those checks across frames on phones.
      for (let i = 0; i < 3 && this.nearby.length < limit && this.pending.length; i++) {
        const point = this.pending.shift()!;
        if (game.placementAt(point)?.valid) this.nearby.push(point);
      }
    }
    const target = this.focus ?? this.nearby[0];
    const preview = target ? game.placementAt(target) : null;
    const suggestions = this.nearby;
    if (!affordable) {
      return { hint: t('Not enough CP', 'Мало ГО'), state: 'costly', preview, suggestions };
    }
    if (this.focus && !preview?.valid) {
      return { hint: t('Tile blocked', 'Здесь нельзя'), state: 'invalid', preview, suggestions };
    }
    const footprint =
      game.build === 'cabinet' && preview?.valid ? this.circuit(game, preview.at) : undefined;
    if (touch && this.focus) {
      const hint = this.explicit
        ? t('Ready to place', 'Можно ставить')
        : t('Tap again to place', 'Нажми ещё раз');
      return { hint, state: 'confirm', preview, suggestions, footprint };
    }
    const hint = touch
      ? t('Tap to preview', 'Коснись клетки')
      : this.focus
        ? t('Click to place', 'Ставь кликом')
        : t('Choose a tile', 'Выбери клетку');
    return { hint, state: 'ready', preview, suggestions, footprint };
  }
}

function distanceSq(at: Point, x: number, z: number) {
  return (at.x - x) ** 2 + (at.z - z) ** 2;
}
