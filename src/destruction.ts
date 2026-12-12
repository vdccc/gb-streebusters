import type { DistrictMap, Point } from './model';
import { cellAt } from './world';

type Kind = 'sawhorse' | 'crate' | 'drum';
export type StreetProp = Point & {
  kind: Kind;
  cell: number;
  hp: number;
  capacity: number;
  stage: number;
  angle: number;
};

// Keep street centers, depot practice, and property entrances clear. All sites
// have an open 8-cell ring, so placing an obstacle cannot sever a passage.
const sites: [number, number, Kind?][] = [
  [2.5, 8.5],
  [-5.5, -0.5],
  [-9.5, 2.5],
  [8.5, 1.5],
  [3.5, -5.5],
  [-2.5, -5.5],
  [-4.5, 9.5],
  [11.5, -1.5],
  [-11.5, -2.5, 'crate'],
  [4.5, 10.5],
  // Additional corners of the expanded map.
  [-15.5, -4.5],
  [15.5, 4.5],
  [18.5, -11.5],
  [-15.5, 13.5],
  [5.5, 14.5],
  [-22.5, 2.5],
  [22.5, -2.5],
  [3.5, -13.5],
  // Breakable market cut-through and the approach to the freight yard.
  [4.5, 7.5],
  [-9.5, -6.5],
  [9.5, -6.5],
  [7.5, -12.5],
  [-7.5, -12.5],
  // Cross the sawmill diagonally instead of following the perimeter road.
  [6.5, 13.5],
  [9.5, 15.5],
  [12.5, 17.5],
  [14.5, 14.5],
];
const kinds: readonly Kind[] = ['sawhorse', 'crate', 'drum'];
const hp = { sawhorse: 12, crate: 19, drum: 30 };

export class StreetScenery {
  readonly props: StreetProp[] = [];
  private cells = new Map<number, StreetProp>();
  revision = 0;

  constructor(private readonly opened: () => void) {}

  populate(map: DistrictMap, protect: readonly Point[]) {
    for (const [j, [x, z, fixed]] of sites.entries()) {
      if (protect.some((p) => Math.hypot(p.x - x, p.z - z) < 1.7)) continue;
      if (
        map.objectives.some((p) => Math.abs(x - p.x) <= p.w / 2 + 1 && Math.abs(z - p.z) <= p.d / 2 + 1)
      )
        continue;
      const cell = cellAt(x, z);
      const tile = map.tiles[cell];
      if (!tile || tile.ground !== 'paving') continue;
      let clear = true;
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++) {
          const next = cellAt(x + dx, z + dz);
          if (!map.tiles[next] || map.tiles[next].solid || this.cells.has(next)) clear = false;
        }
      if (!clear) continue;
      const kind = fixed ?? kinds[this.props.length % kinds.length];
      const prop = {
        x,
        z,
        kind,
        cell,
        capacity: hp[kind],
        hp: hp[kind],
        stage: 0,
        angle: ((j % 4) * Math.PI) / 2 + 0.13,
      };
      this.props.push(prop);
      this.cells.set(cell, prop);
    }
    this.revision++;
  }

  blocked(cell: number) {
    return this.cells.has(cell);
  }

  propAt(cell: number) {
    return this.cells.get(cell);
  }

  strike(cell: number, damage: number) {
    const prop = this.cells.get(cell);
    if (prop) this.damage(prop, damage);
  }

  impact(at: Point, radius: number, strength: number) {
    for (const prop of this.props) {
      if (prop.hp === 0) continue;
      const d = Math.hypot(prop.x - at.x, prop.z - at.z);
      if (d < radius) this.damage(prop, strength * (1 - (0.45 * d) / radius));
    }
  }

  private damage(prop: StreetProp, damage: number) {
    if (!(damage > 0) || prop.hp === 0) return;
    prop.hp = Math.max(0, prop.hp - damage);
    const stage = prop.hp === 0 ? 2 : prop.hp < prop.capacity * 0.65 ? 1 : 0;
    if (prop.stage === stage) return;
    prop.stage = stage;
    this.revision++;
    if (stage === 2) {
      this.cells.delete(prop.cell);
      this.opened();
    }
  }
}
