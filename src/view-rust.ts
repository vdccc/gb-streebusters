import * as T from 'three';
import { ISLAND_RADIUS, shoreDistance } from './island';
import type { GameEvent, GameView, Point } from './model';
import { cellAt } from './world';

const CAP = 80;
const LIFETIME = 42;
const FADE = 6;
const INTERVAL = 1 / 12;
const quad = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const material = new T.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  uniforms: { islandRadius: { value: ISLAND_RADIUS } },
  vertexShader: `
    attribute vec4 patina;
    varying vec4 vPatina;
    varying vec2 vLocal, vPavement, vTile;
    void main() {
      vec4 p = instanceMatrix * vec4(position,1.);
      vLocal = uv * 2. - 1.;
      vPatina = patina;
      vPavement = p.xz;
      vTile = floor(instanceMatrix[3].xz);
      gl_Position = projectionMatrix * modelViewMatrix * p;
    }`,
  fragmentShader: `
    uniform float islandRadius;
    varying vec4 vPatina;
    varying vec2 vLocal, vPavement, vTile;

    float grit(vec2 p) {
      return fract(sin(dot(p,vec2(21.987,17.549))) * 4163.97);
    }

    void main() {
      // The footprint may cross a paving seam but never the silhouette of a wall or the shore.
      vec2 tile = floor(vPavement) - vTile + 1.;
      if(min(tile.x,tile.y) < 0. || max(tile.x,tile.y) > 2.) discard;
      float allowed = mod(floor(vPatina.z / exp2(tile.x + 3. * tile.y)),2.);
      if(allowed < .5) discard;
      float theta = atan(vPavement.y,vPavement.x);
      float shore = islandRadius + .43*sin(3.*theta+.58) + .26*cos(5.*theta-.8);
      if(length(vPavement) > shore-.035) discard;

      vec2 p = vLocal, q = vPavement;
      float seed = vPatina.y;
      float grain = grit(floor(q*58.));
      float ripple = sin(p.x*11.+p.y*7.+seed)*.10 + sin(p.y*18.-p.x*6.)*.065;
      float radius = length(p*vec2(1.03,1.12)) + ripple;
      float core = 1. - smoothstep(.27,.83,radius + vPatina.w*.29);
      float satellite = 1. - smoothstep(.06,.27,length((p-vec2(.65,-.42))*vec2(1.,1.5)));
      float flecks = max(0.,max(.71 * satellite,core) - .16*grain);
      float oxidation = smoothstep(.20,.87,radius) + grain*.4 + ripple;
      vec3 color = mix(vec3(.15,.040,.022),vec3(.62,.205,.048),clamp(oxidation,0.,1.));
      gl_FragColor = vec4(color, flecks*vPatina.x*(.72 + grain*.16));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

type Stain = Point & { angle: number; seed: number; scale: number; age: number; wash: number };
type Terrain = Pick<GameView, 'map' | 'deployables' | 'scenery'>;

export class RustStains {
  private readonly brush = new T.Object3D();
  private readonly geometry = quad.clone();
  private readonly patina = new T.InstancedBufferAttribute(new Float32Array(CAP * 4), 4).setUsage(
    T.DynamicDrawUsage,
  );
  readonly mesh = new T.InstancedMesh(this.geometry, material, CAP);
  private readonly marks: Stain[] = Array.from({ length: CAP }, () => ({
    x: 0,
    z: 0,
    angle: 0,
    seed: 0,
    scale: 1,
    age: LIFETIME,
    wash: 0,
  }));
  private readonly walls = new Set<number>();
  private cursor = 0;
  private refresh = 0;
  private active = false;

  constructor() {
    this.geometry.setAttribute('patina', this.patina);
    this.mesh.name = 'bot-rust-stains';
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.renderOrder = 2.75; // Above pavement, under reflections and warning indicators.
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
  }

  private open(x: number, z: number, ground: Terrain) {
    const index = cellAt(x, z);
    return (
      !!ground.map.tiles[index] &&
      !ground.map.tiles[index].solid &&
      !ground.scenery?.blocked(index) &&
      !this.walls.has(index)
    );
  }

  private leave(at: Point, ground: Terrain) {
    if (!this.open(at.x, at.z, ground) || shoreDistance(at) <= 0.045) return;
    const i = this.cursor++;
    const mark = this.marks[i % CAP];
    mark.x = at.x;
    mark.z = at.z;
    mark.seed = (i * 3.817 + 1.91) % 29;
    mark.angle = i * 2.399;
    mark.scale = 1.01 + (i % 7) * 0.1;
    mark.age = 0;
    mark.wash = 0;
  }

  private clean(mark: Stain, events: readonly GameEvent[], ground: Terrain, width: number) {
    let pressure = 0;
    for (const { kind, at, from, strength, nozzle } of events) {
      if (kind !== 'spray' || !from) continue;
      const dx = at.x - from.x,
        dz = at.z - from.z,
        len = Math.hypot(dx, dz);
      if (len < 0.06) continue;
      const ux = dx / len,
        uz = dz / len;
      const projected = (mark.x - from.x) * ux + (mark.z - from.z) * uz;
      if (projected < -0.16 || projected > len + 0.2) continue;
      const along = Math.max(0, Math.min(len - 0.025, projected));
      const x = from.x + along * ux,
        z = from.z + along * uz;
      const dist = Math.hypot(mark.x - x, mark.z - z);
      const reach =
        (nozzle === 'wide' ? 0.45 : 0.31) + Math.min(0.25, width * 0.045) + mark.scale * 0.15;
      if (dist >= reach) continue;
      // The centerline already stops at walls. Check the lateral reach too, for fan-edge hits.
      const checks = Math.max(1, Math.ceil(dist / 0.12));
      let clear = true;
      for (let j = 0; j <= checks; j++) {
        const f = j / checks;
        if (!this.open(x + (mark.x - x) * f, z + (mark.z - z) * f, ground)) {
          clear = false;
          break;
        }
      }
      if (clear) pressure = Math.max(pressure, (strength ?? 1) * (1 - (dist / reach) ** 2));
    }
    mark.wash += Math.sqrt(pressure) * 0.15;
  }

  draw(game: GameView, dt: number) {
    if (!this.active && !game.events.some((event) => event.kind === 'shutdown')) return;
    this.refresh -= dt;
    this.walls.clear();
    for (const prop of game.deployables) {
      if (prop.kind === 'planter' || prop.kind === 'barrier') this.walls.add(cellAt(prop.x, prop.z));
    }
    const before = this.cursor;
    for (const { kind, at } of game.events) if (kind === 'shutdown') this.leave(at, game);
    const spray = game.events.some((event) => event.kind === 'spray');
    let live = 0;
    let dirty = before !== this.cursor;
    for (const mark of this.marks) {
      if (mark.age >= LIFETIME || mark.wash >= 1) continue;
      const clean = mark.wash;
      // Fresh shutdowns sputter rust even under the stream that killed the bot.
      if (spray && mark.age > 0.6) this.clean(mark, game.events, game, game.levels.width);
      mark.age += dt;
      if (mark.age < LIFETIME && mark.wash < 1) live++;
      dirty ||= mark.wash !== clean || mark.age >= LIFETIME;
    }
    this.active = live > 0;
    if (!this.active) {
      this.mesh.visible = false;
      this.mesh.count = 0;
      return;
    }
    if (!dirty && this.refresh > 0) return;
    this.refresh = INTERVAL;
    let n = 0;
    for (const mark of this.marks) {
      if (mark.age >= LIFETIME || mark.wash >= 1) continue;
      let mask = 0;
      const x0 = Math.floor(mark.x),
        z0 = Math.floor(mark.z);
      for (let iz = -1; iz <= 1; iz++) {
        for (let ix = -1; ix <= 1; ix++) {
          if (this.open(x0 + ix + 0.5, z0 + iz + 0.5, game)) mask |= 1 << (ix + 1 + (iz + 1) * 3);
        }
      }
      this.brush.position.set(mark.x, 0.024, mark.z);
      this.brush.rotation.y = mark.angle;
      this.brush.scale.set(mark.scale * 1.14, 1, mark.scale * 0.92);
      this.brush.updateMatrix();
      this.mesh.setMatrixAt(n, this.brush.matrix);
      const alpha = Math.min(1, (LIFETIME - mark.age) / FADE) * (1 - mark.wash) ** 0.64;
      this.patina.setXYZW(n++, alpha, mark.seed, mask, mark.wash);
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    this.patina.needsUpdate = this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear() {
    for (const mark of this.marks) mark.age = LIFETIME;
    this.cursor = this.refresh = 0;
    this.active = this.mesh.visible = false;
    this.mesh.count = 0;
  }
}
