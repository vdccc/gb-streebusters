import { cellAt, Flow, WIDTH } from '../grid';
import type { DistrictMap, Point } from '../model';

/** Cardinal center-to-center sweeps fit exactly when both endpoint footprints fit.
 * For hulls wider than a tile, exclude the eight neighbors of each solid too. */
export class HaulRoutes {
  private readonly flow = new Flow();
  private readonly blocked = new Uint8Array(WIDTH * WIDTH);
  private readonly results = new Int8Array(WIDTH * WIDTH);
  private revision = -1;
  private map?: DistrictMap;
  private candidate = -1;
  private goals = 0;

  private closed = (i: number) =>
    this.blocked[i] !== 0 ||
    (Math.abs((i % WIDTH) - (this.candidate % WIDTH)) <= 1 && Math.abs(i - this.candidate) <= WIDTH + 1);

  private refresh(map: DistrictMap, blocked: (i: number) => boolean, revision: number) {
    this.map = map;
    this.revision = revision;
    this.results.fill(0);
    this.blocked.fill(0);
    for (let i = 0; i < map.tiles.length; i++) {
      if (!blocked(i)) continue;
      for (let j = i - WIDTH; j <= i + WIDTH; j += WIDTH)
        this.blocked.fill(1, Math.max(0, j - 1), Math.max(0, j + 2));
    }
  }

  allows(map: DistrictMap, blocked: (i: number) => boolean, revision: number, candidate: number) {
    const goals = map.objectives.reduce((mask, lot, i) => (lot.hp > 0 ? mask | (1 << i) : mask), 0);
    if (this.map !== map || this.revision !== revision) this.refresh(map, blocked, revision);
    if (this.goals !== goals) {
      this.goals = goals;
      this.results.fill(0);
    }
    if (!this.results[candidate]) {
      this.candidate = candidate;
      this.results[candidate] = this.connected(map) ? 1 : -1;
    }
    return this.results[candidate] > 0;
  }

  private connected(map: DistrictMap) {
    const { flow } = this;
    const cell = (p: Point) => cellAt(p.x, p.z);
    const start = cell(map.gates[0]);
    if (this.closed(start)) return false;
    flow.clear();
    flow.seed(start);
    flow.fill(this.closed);
    if (map.gates.some((g) => flow.distance[cell(g)] < 0)) return false;
    return map.objectives.every((lot) => {
      if (lot.hp <= 0) return true;
      for (let side = -1; side <= 1; side += 2) {
        for (let d = -1; d <= 1; d++) {
          if (
            flow.distance[cellAt(lot.x + side * 3, lot.z + d)] >= 0 ||
            flow.distance[cellAt(lot.x + d, lot.z + side * 3)] >= 0
          )
            return true;
        }
      }
      return false;
    });
  }
}
