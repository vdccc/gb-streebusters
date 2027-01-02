import * as T from 'three';
import type { GameView } from './model';
import { SpiderCraneTells } from './view-spider-crane-tells';
import { SpiderCraneView } from './view-spider-crane';

/** Mounts the chapter-two finale model and its ground telegraphs in the spillway district. */
export class ReceiverView {
  readonly group = new T.Group();
  private readonly crane = new SpiderCraneView();
  private readonly tells = new SpiderCraneTells();

  constructor() {
    this.group.name = 'Spider crane stage';
    this.group.add(this.crane.group, this.tells.group);
  }

  draw(game: GameView, reduced: boolean) {
    const boss = game.receiver;
    this.group.visible = !!boss;
    if (!boss) return;
    this.crane.draw(boss, reduced);
    const combat = game.phase === 'combat';
    this.tells.group.visible = combat;
    if (combat) this.tells.draw(boss);
  }

  dispose() {
    const seen = new Set<T.Material>();
    this.group.traverse((part) => {
      if (!(part instanceof T.Mesh)) return;
      part.geometry.dispose();
      const materials = Array.isArray(part.material) ? part.material : [part.material];
      for (const material of materials) if (!seen.has(material)) seen.add(material);
    });
    for (const material of seen) material.dispose();
    this.group.clear();
  }
}
