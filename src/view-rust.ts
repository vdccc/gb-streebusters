import * as T from 'three';
import { ISLAND_RADIUS, shoreDistance } from './island';
import type { GameEvent, GameView, Point } from './model';
import { cellAt, DEPTH, WIDTH } from './world';

const RES = 8;
const W = WIDTH * RES;
const H = DEPTH * RES;
const EMPTY = 0;
const LIFETIME = 42;
const FADE = 6;
const SETTLE = 0.6;
const INTERVAL = 1 / 12;
const quad = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
type Terrain = Pick<GameView, 'map' | 'deployables' | 'scenery'>;

const rasterX = (x: number) => (x + WIDTH / 2) * RES - 0.5;
const rasterZ = (z: number) => (z + DEPTH / 2) * RES - 0.5;
const worldX = (i: number) => (i + 0.5) / RES - WIDTH / 2;
const worldZ = (j: number) => (j + 0.5) / RES - DEPTH / 2;

function red(
  data: Uint8Array<ArrayBuffer>,
  width: number,
  height: number,
  filter: T.MagnificationTextureFilter,
) {
  const texture = new T.DataTexture(data, width, height, T.RedFormat);
  texture.minFilter = texture.magFilter = filter;
  texture.generateMipmaps = false;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

/** One ground-space concentration field. Spills join before lighting/color or alpha
 * is calculated; they never render as separate transparent surfaces. */
export class RustStains {
  private readonly ink = new Uint8Array(W * H);
  private readonly expiry = new Float32Array(W * H);
  private readonly active = new Uint32Array(W * H);
  private readonly coverage = new Uint8Array(W * H);
  private readonly atlas = red(this.coverage, W, H, T.LinearFilter);
  private readonly openTiles = new Uint8Array(WIDTH * DEPTH);
  private readonly landMask = red(this.openTiles, WIDTH, DEPTH, T.NearestFilter);
  private readonly rinsePressure = new Uint8Array(W * H);
  private readonly rinsed: number[] = [];
  private readonly barriers = new Set<number>();
  private previous: Terrain['map'] | undefined;
  private previousScenery: Terrain['scenery'];
  private previousRevision = -1;
  private readonly material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      film: { value: this.atlas },
      openTiles: { value: this.landMask },
      extent: { value: new T.Vector2(WIDTH, DEPTH) },
      islandRadius: { value: ISLAND_RADIUS },
    },
    vertexShader: `
      varying vec2 vPavement;
      void main() {
        vec4 p = modelMatrix * vec4(position,1.);
        vPavement = p.xz;
        gl_Position = projectionMatrix * viewMatrix * p;
      }`,
    fragmentShader: `
      uniform sampler2D film;
      uniform sampler2D openTiles;
      uniform vec2 extent;
      uniform float islandRadius;
      varying vec2 vPavement;

      float grit(vec2 p) {
        return fract(sin(dot(p,vec2(21.987,17.549))) * 4163.97);
      }

      void main() {
        vec2 p = vPavement;
        vec2 uv = p / extent + .5;
        float density = texture2D(film, uv).r;
        if(density < .014 || texture2D(openTiles, uv).r < .5) discard;
        // Exact masks keep the bilinear filter from revealing rust across walls or waves.
        float theta = atan(p.y,p.x);
        float shore = islandRadius + .43*sin(3.*theta+.58) + .26*cos(5.*theta-.8);
        if(length(p) > shore-.035) discard;

        // Color and grit belong to the road, not to whichever bot supplied the rust.
        float grain = grit(floor(p * 56.));
        float aggregate = sin(p.x*23.+p.y*9.)*.014 + cos(p.y*18.-p.x*11.)*.01;
        float flood = smoothstep(.024, .56, density + aggregate - grain*.022);
        float oxide = clamp(.72 - density*.66 + grain*.26 + .1*sin(p.x*3.1-p.y*4.8),0.,1.);
        vec3 color = mix(vec3(.12,.026,.014),vec3(.62,.205,.048),oxide);
        gl_FragColor = vec4(color, flood * (.48 + density * .25));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  readonly mesh = new T.Mesh(quad, this.material);
  private count = 0;
  private clock = 0;
  private serial = 0;
  private untilUpload = 0;

  constructor() {
    this.mesh.name = 'bot-rust-stains';
    this.mesh.visible = false;
    this.mesh.renderOrder = 2.75; // Above pavement, under reflections and warning indicators.
    this.mesh.frustumCulled = false;
  }

  private updateGround(game: Terrain) {
    let count = 0;
    let changed = false;
    for (const prop of game.deployables) {
      if (prop.kind !== 'planter' && prop.kind !== 'barrier') continue;
      const i = cellAt(prop.x, prop.z);
      count++;
      if (!this.barriers.has(i)) changed = true;
    }
    const rev = game.scenery?.revision ?? -1;
    if (
      !changed &&
      count === this.barriers.size &&
      game.map === this.previous &&
      game.scenery === this.previousScenery &&
      rev === this.previousRevision
    )
      return;
    this.barriers.clear();
    for (const prop of game.deployables)
      if (prop.kind === 'planter' || prop.kind === 'barrier') this.barriers.add(cellAt(prop.x, prop.z));
    this.previous = game.map;
    this.previousScenery = game.scenery;
    this.previousRevision = rev;
    for (let i = 0; i < this.openTiles.length; i++) {
      const open = !game.map.tiles[i].solid && !game.scenery?.blocked(i) && !this.barriers.has(i);
      this.openTiles[i] = open ? 255 : 0;
    }
    this.landMask.needsUpdate = true;
  }

  private open(x: number, z: number) {
    return this.openTiles[cellAt(x, z)] === 255;
  }

  // Every stamp/lateral rinse reaches less than one tile. For a diagonal
  // crossing, also check the intervening tile so a corner doesn't leak.
  private openSegment(ax: number, az: number, bx: number, bz: number) {
    const x = Math.floor(ax),
      z = Math.floor(az);
    const tx = Math.floor(bx),
      tz = Math.floor(bz);
    if (!this.open(ax, az) || !this.open(bx, bz)) return false;
    if (x === tx || z === tz) return true;
    const crossX = ((tx > x ? tx : x) - ax) / (bx - ax);
    const crossZ = ((tz > z ? tz : z) - az) / (bz - az);
    if (Math.abs(crossX - crossZ) < 1e-8) return this.open(bx, az) || this.open(ax, bz);
    return crossX < crossZ ? this.open(bx, az) : this.open(ax, bz);
  }

  private leave(at: Point) {
    if (!this.open(at.x, at.z) || shoreDistance(at) <= 0.045) return;
    const i = this.serial++;
    const angle = i * 2.399;
    const c = Math.cos(angle),
      s = Math.sin(angle);
    const radius = 0.64 + (i % 7) * 0.046;
    const bound = (radius + 0.125) * RES;
    const cx = rasterX(at.x),
      cz = rasterZ(at.z);
    const expires = this.clock + LIFETIME;
    const verifyShore = shoreDistance(at) < radius + 0.2;
    for (let z = Math.max(0, Math.ceil(cz - bound)); z <= Math.min(H - 1, cz + bound); z++) {
      for (let x = Math.max(0, Math.ceil(cx - bound)); x <= Math.min(W - 1, cx + bound); x++) {
        const dx = (x - cx) / RES,
          dz = (z - cz) / RES;
        const u = (dx * c - dz * s) / radius,
          v = (dx * s + dz * c) / (radius * 0.83);
        const d =
          Math.hypot(u, v) + 0.078 * Math.sin(u * 8 + v * 5 + i) + 0.074 * Math.sin(v * 12 - u * 5);
        // Wide, soft shoulders connect neighboring spills; the saturation cap flattens overlap.
        const edge = Math.min(1, Math.max(0, (1 - d) / 0.88));
        const add = Math.round(edge * edge * (3 - 2 * edge) * 255);
        if (add < 3) continue;
        const px = worldX(x),
          pz = worldZ(z);
        if (
          !this.openSegment(at.x, at.z, px, pz) ||
          (verifyShore && shoreDistance({ x: px, z: pz }) <= 0.035)
        )
          continue;
        const k = z * W + x;
        if (!this.expiry[k]) this.active[this.count++] = k;
        const existing = this.ink[k] * Math.min(1, Math.max(0, (this.expiry[k] - this.clock) / FADE));
        this.ink[k] = Math.min(255, Math.round(existing) + add);
        this.expiry[k] = expires;
      }
    }
  }

  private rinse(event: GameEvent, width: number) {
    const { at, from, nozzle, strength } = event;
    if (!from) return;
    const dx = at.x - from.x,
      dz = at.z - from.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 0.06) return;
    const len = distance - 0.025; // Just inside the simulation's collision-clipped tip.
    const ux = dx / distance,
      uz = dz / distance;
    const reach = (nozzle === 'wide' ? 0.52 : 0.38) + Math.min(0.25, width * 0.045);
    const reachSq = reach * reach;
    const priority = Math.min(1, strength ?? 1);
    const left = Math.max(0, Math.ceil(rasterX(Math.min(from.x, at.x) - reach)));
    const right = Math.min(W - 1, Math.floor(rasterX(Math.max(from.x, at.x) + reach)));
    const near = Math.max(0, Math.ceil(rasterZ(Math.min(from.z, at.z) - reach)));
    const far = Math.min(H - 1, Math.floor(rasterZ(Math.max(from.z, at.z) + reach)));
    for (let z = near; z <= far; z++) {
      const pxz = worldZ(z);
      const oz = pxz - from.z;
      for (let x = left; x <= right; x++) {
        const k = z * W + x;
        if (!this.ink[k] || this.expiry[k] - this.clock > LIFETIME - SETTLE) continue;
        const pxx = worldX(x);
        const ox = pxx - from.x;
        const t = ox * ux + oz * uz;
        if (t <= -0.13 || t >= distance + 0.15) continue;
        const along = Math.max(0, Math.min(len, t));
        const qx = from.x + along * ux,
          qz = from.z + along * uz;
        const gapSq = (pxx - qx) ** 2 + (pxz - qz) ** 2;
        if (gapSq >= reachSq) continue;
        // Lateral reach must stay on the same side of walls as the clipped hose lane.
        if (!this.openSegment(qx, qz, pxx, pxz)) continue;
        const pressure = Math.round((1 - gapSq / reachSq) * priority * 255);
        if (!pressure) continue;
        if (!this.rinsePressure[k]) this.rinsed.push(k);
        this.rinsePressure[k] = Math.max(pressure, this.rinsePressure[k]);
      }
    }
  }

  private publish() {
    let n = 0;
    let x0 = W,
      x1 = -1,
      z0 = H,
      z1 = -1;
    let changed = false;
    for (let i = 0; i < this.count; i++) {
      const k = this.active[i];
      const fade = Math.min(1, Math.max(0, (this.expiry[k] - this.clock) / FADE));
      const density = Math.round(this.ink[k] * fade);
      changed ||= this.coverage[k] !== density;
      this.coverage[k] = density;
      if (!density) {
        this.ink[k] = this.expiry[k] = EMPTY;
        continue;
      }
      this.active[n++] = k;
      const x = k % W,
        z = (k / W) | 0;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    this.count = n;
    this.mesh.visible = n > 0;
    if (!n || !changed) return;
    // Keep shading bounded by the actual spill field rather than the whole island.
    this.mesh.position.set(
      (x0 + x1 + 1) / (2 * RES) - WIDTH / 2,
      0.024,
      (z0 + z1 + 1) / (2 * RES) - DEPTH / 2,
    );
    this.mesh.scale.set((x1 - x0 + 3) / RES, 1, (z1 - z0 + 3) / RES);
    this.atlas.needsUpdate = true;
  }

  draw(game: GameView, dt: number) {
    if (!this.count && !game.events.some((event) => event.kind === 'shutdown')) return;
    this.clock += dt;
    this.untilUpload -= dt;
    this.updateGround(game);
    for (const event of game.events) {
      if (event.kind === 'shutdown') this.leave(event.at);
      if (event.kind === 'spray') this.rinse(event, game.levels.width);
    }
    for (const k of this.rinsed) {
      // A shutdown later in this simulation batch still lays fresh rust.
      if (this.expiry[k] - this.clock <= LIFETIME - SETTLE)
        this.ink[k] = Math.max(0, this.ink[k] - Math.ceil(44 * Math.sqrt(this.rinsePressure[k] / 255)));
      this.rinsePressure[k] = EMPTY;
    }
    this.rinsed.length = 0;
    if (this.mesh.visible && this.untilUpload > 0) return;
    this.untilUpload = INTERVAL;
    this.publish();
  }

  clear() {
    this.ink.fill(EMPTY);
    this.expiry.fill(EMPTY);
    this.coverage.fill(EMPTY);
    this.atlas.needsUpdate = true;
    this.previous = undefined;
    this.previousScenery = undefined;
    this.count = this.serial = this.clock = this.untilUpload = 0;
    this.mesh.visible = false;
  }
}
