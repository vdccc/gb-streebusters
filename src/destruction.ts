import { districtRadius, outsideTown } from './island';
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
  [-9.5, 2.5],
  [3.5, -5.5],
  [-2.5, -5.5],
  [-4.5, 9.5],
  [-11.5, -2.5, 'crate'],
  [4.5, 10.5],
  // Market cut-through.
  [4.5, 7.5],
];
export const STREET_PROP_LIMIT = sites.length + 8; // One crate and drum per outer quadrant.
const kinds: readonly Kind[] = ['sawhorse', 'crate', 'drum'];
const hp = { sawhorse: 12, crate: 19, drum: 30 };

export class StreetScenery {
  readonly props: StreetProp[] = [];
  private cells = new Map<number, StreetProp>();
  revision = 0;

  constructor(private readonly opened: () => void) {}

  restore(props: readonly StreetProp[]) {
    this.props.length = 0;
    this.cells.clear();
    for (const prop of props) {
      const copy = { ...prop };
      this.props.push(copy);
      if (copy.hp > 0) this.cells.set(copy.cell, copy);
    }
    this.revision++;
    this.opened();
  }

  populate(map: DistrictMap, protect: readonly Point[]) {
    const place = (x: number, z: number, fixed?: Kind) => {
      const cell = cellAt(x, z);
      const tile = map.tiles[cell];
      if (tile.reserved) return;
      if (tile.ground !== (outsideTown(tile) ? 'garden' : 'paving')) return;
      if (protect.some((p) => Math.hypot(p.x - x, p.z - z) < 1.7)) return;
      if (
        map.objectives.some((p) => Math.abs(x - p.x) <= p.w / 2 + 1 && Math.abs(z - p.z) <= p.d / 2 + 1)
      )
        return;
      if (!this.openSite(map, tile)) return;

      const kind = fixed ?? kinds[this.props.length % kinds.length];
      const angle = ((this.props.length % 4) * Math.PI) / 2 + 0.13;
      const prop = { x, z, kind, cell, capacity: hp[kind], hp: hp[kind], stage: 0, angle };
      tile.ground = 'paving'; // Keep decorative trees off storage pads.
      this.props.push(prop);
      this.cells.set(cell, prop);
    };

    for (const [x, z, fixed] of sites) place(x, z, fixed);
    const far = districtRadius(map.district) - 7.5;
    const near = Math.floor(far * 0.4) + 0.5;
    for (const side of [-1, 1]) {
      place(side * far, side * near, 'crate');
      place(side * (far + 1), side * (near - 2), 'drum');
      place(-side * near, side * far, 'crate');
      place(-side * (near - 2), side * (far + 1), 'drum');
    }
    this.revision++;
  }

  private openSite(map: DistrictMap, { x, z }: Point) {
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cell = cellAt(x + dx, z + dz);
        const tile = map.tiles[cell];
        if (!tile || tile.solid || tile.landingFile || this.cells.has(cell)) return false;
      }
    }
    return true;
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
