import * as T from 'three';
import type { GameView } from './model';
import type { ExtraDistrict } from './progression';
import { GroundBatch, gold, groundRing, paper } from './view-craft';
import { ReceiverView } from './view-receiver';

const bayRing = groundRing(0.39, 0.48, 8);

/** Chapter-two staging bays; the Spillway boss view mounts here for the finale. */
export class MachineryView {
  readonly group = new T.Group();
  private readonly bays = new GroundBatch(32, 1, 1, bayRing);
  private readonly pump?: ReceiverView;

  constructor(district: ExtraDistrict) {
    this.group.add(this.bays.mesh);
    if (district === 'spillway') {
      this.pump = new ReceiverView();
      this.group.add(this.pump.group);
    }
  }

  draw(game: GameView, reduced: boolean) {
    const { receiver, dispatch, phase } = game;
    this.group.visible = !game.map.demolished;
    if (this.pump) {
      this.pump.group.visible = !!receiver;
      if (receiver) this.pump.draw(game, reduced);
    }
    let n = 0;
    if (phase === 'prep' && !receiver && dispatch?.wave === game.wave) {
      for (const seat of dispatch.local) {
        for (const point of seat.bays) {
          const color = point === seat.bays[0] ? gold : paper;
          this.bays.at(n++, point.x, 0.1, point.z, 1, 1, color);
        }
      }
    }
    this.bays.show(n);
  }

  dispose() {
    this.bays.dispose();
    this.pump?.dispose();
  }
}
