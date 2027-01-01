import * as T from 'three';
import type { GameView } from './model';
import type { ExtraDistrict } from './progression';
import { LOCKWORKS, type Lockworks } from './expansion/lockworks';
import type { Exchange } from './expansion/exchange';
import {
  GroundBatch,
  gold,
  groundRing,
  ink,
  paper,
  rust,
  sculpt,
  water,
  type SculptMesh,
} from './view-craft';
import { ReceiverView } from './view-receiver';

function towpaths() {
  return sculpt((p) => {
    for (const {
      bounds: [left, top, right, bottom],
      direction,
    } of LOCKWORKS.channels) {
      const z = (top + bottom) / 2;
      const gate = direction > 0 ? left : right;
      p.box(0, 0.011, z, right - left + 1, 0.018, 2, 0x226178);
      for (const side of [-1, 1]) {
        p.box(0, 0.024, z + side * 0.94, 22, 0.02, 0.12, ink);
        p.box(gate, 0.16, z + side * 0.84, 0.64, 0.3, 0.31, rust);
        p.part('tube', gate, 0.35, z + side * 0.84, 0.26, 0.16, 0.26, gold);
      }
      for (let i = -3; i <= 3; i++) p.box(gate, 0.06, z + i * 0.21, 0.3, 0.07, 0.1, paper);
      for (let x = left; x <= right; x++) {
        p.box(x, 0.04, z + 0.94, 0.45, 0.02, 0.08, paper);
        p.box(x, 0.04, z - 0.94, 0.45, 0.02, 0.08, paper);
      }
    }
  });
}

function siding() {
  return sculpt((p) => {
    for (const side of [-1, 1]) {
      p.box(0, 0.036, side * 0.53, 20, 0.06, 0.08, 0xabc4cb);
      p.box(0, 0.17, side * 0.98, 20, 0.05, 0.04, paper);
      for (let x = -9.9; x <= 10; x += 0.99) {
        p.box(x, 0.15, side * 0.96, 0.09, 0.3, 0.08, ink);
        p.box(x, 0.31, side * 0.96, 0.1, 0.08, 0.09, gold);
      }
      p.box(side * 9.75, 0.25, 0, 0.42, 0.5, 1.85, ink);
      for (let i = -2; i <= 2; i++) {
        p.part('box', side * 9.75, 0.52, i * 0.34, 0.39, 0.05, 0.18, gold, 0, 0.36);
      }
    }
  });
}

function freight() {
  const mesh = sculpt((p) => {
    p.box(0, 0.35, 0, 5, 0.24, 2, ink);
    p.box(0, 0.8, 0, 4.86, 0.78, 1.75, rust);
    p.box(0, 1.21, 0, 4.9, 0.11, 1.83, 0xdc7950);
    for (const side of [-1, 1]) {
      p.box(side * 2.4, 1.27, 0, 0.2, 0.12, 2, gold);
      p.box(side * 2.4, 0.76, 0, 0.2, 0.97, 2, ink);
      p.box(side * 2.4, 0.84, 0.99, 0.18, 0.44, 0.02, gold);
      for (let i = -2; i <= 2; i++) {
        p.part('box', side * 1.46, 1.29, i * 0.34, 0.74, 0.055, 0.15, ink, 0, side * 0.4);
        p.box(i, 0.8, side * 0.91, 0.1, 0.78, 0.09, 0x772d30);
      }
    }
    p.part('bevel', 0, 1.34, 0, 1.32, 0.19, 1.32, ink);
    p.part('tube', 0, 1.46, 0, 0.93, 0.12, 0.93, paper);
  });
  mesh.name = 'freight-car';
  return mesh;
}

const bayRing = groundRing(0.39, 0.48, 8);

export class MachineryView {
  readonly group = new T.Group();
  private readonly bays = new GroundBatch(32, 1, 1, bayRing);
  private readonly lines = new GroundBatch(64);
  private readonly fence?: SculptMesh;
  private fixture?: SculptMesh;
  private readonly pump?: ReceiverView;
  private count = 0;

  constructor(district: ExtraDistrict) {
    this.group.add(this.lines.mesh, this.bays.mesh);
    if (district === 'spillway') {
      this.pump = new ReceiverView();
      this.group.add(this.pump.group);
    } else if (district === 'exchange') {
      this.fence = siding();
      this.fence.name = 'fenced-siding';
      this.group.add(this.fence);
    }
  }

  private arrow(x: number, z: number, direction: number, color: number, height: number) {
    for (const side of [-1, 1]) {
      this.lines.at(this.count++, x, height, z + side * 0.21, 0.6, 0.12, color, side * direction * 0.83);
    }
  }

  private current(lock: Lockworks, reduced: boolean) {
    for (const channel of LOCKWORKS.channels) {
      const z = (channel.bounds[1] + channel.bounds[3]) / 2;
      const active = lock.channel === channel && lock.phase !== 'idle';
      const flowing = active && lock.phase === 'flow';
      const offset = flowing && !reduced ? 1 - (lock.remaining % 30) / 15 : 0;
      const color = flowing ? paper : active ? gold : 0x6199a8;
      for (let i = -9; i <= 9; i += 2) {
        this.arrow(i + channel.direction * offset, z, channel.direction, color, 0.06);
      }
      if (!active) continue;
      for (const side of [-1, 1]) {
        this.lines.at(this.count++, 0, 0.06, z + side * 0.8, 22, 0.08, flowing ? water : gold);
      }
    }
  }

  private rail(yard: Exchange, car: SculptMesh) {
    const { minX, maxX } = yard.car.current;
    car.position.x = (minX + maxX) / 2;
    if (yard.phase === 'dwell') return;
    const color = yard.phase === 'warn' ? gold : paper;
    this.arrow(yard.x, 0, yard.direction, ink, 1.54);
    for (let x = -9; x <= 9; x += 2) {
      if (x > minX - 0.4 && x < maxX + 0.4) continue;
      this.arrow(x, 0, yard.direction, color, 0.09);
    }
  }

  draw(game: GameView, reduced: boolean) {
    const { receiver, dispatch, phase } = game;
    const machinery = game.hazardActive === false ? undefined : game.machinery;
    this.group.visible = !game.map.demolished;
    this.count = 0;
    if (machinery && !this.pump) {
      if (!this.fixture) {
        this.fixture = 'car' in machinery ? freight() : towpaths();
        this.group.add(this.fixture);
      }
      this.fixture.visible = true;
      if ('car' in machinery) this.rail(machinery, this.fixture);
      if ('channel' in machinery) this.current(machinery, reduced);
    } else if (this.fixture) this.fixture.visible = false;
    this.pump?.draw(game, reduced);
    this.lines.show(this.count);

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
    this.fence?.geometry.dispose();
    this.fixture?.geometry.dispose();
    this.lines.dispose();
    this.bays.dispose();
    this.pump?.dispose();
  }
}
