import * as T from 'three';
import type { Point } from './model';

/** One island breeze for every puff, in world-space units per second (+x east, +z south). */
export function coastalWind(seconds: number, out: Point = { x: 0, z: 0 }): Point {
  const bearing = -0.56 + 0.63 * Math.sin(seconds * 0.113) + 0.24 * Math.sin(seconds * 0.29);
  const speed = 1.65 + 0.71 * Math.sin(seconds * 0.47) + 0.33 * Math.sin(seconds * 1.13);
  out.x = Math.cos(bearing) * speed;
  out.z = Math.sin(bearing) * speed;
  return out;
}

const CAP = 52;

/** Transparent fill-rate is precious: keep the haze behind a crowd cheaper, not the hose unreadable. */
export function mistBudget(detail: number, enemies: number, reduced: boolean) {
  if (reduced) return 0;
  const crowd = Math.min(1, Math.max(0, (enemies - 24) / 72));
  return Math.round((6 + 46 * Math.max(0, Math.min(1, detail)) ** 1.65) * (1 - 0.55 * crowd));
}

const quad = new T.PlaneGeometry(1, 1);
const material = new T.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  vertexShader: `
    attribute vec4 centerSize;
    attribute vec4 curl;
    varying vec2 vUV;
    varying vec4 vCurl;
    void main() {
      vUV=uv*2.-1.;
      vCurl=curl;
      vec4 mv=modelViewMatrix*vec4(centerSize.xyz,1.);
      float sn=sin(curl.z), cs=cos(curl.z);
      vec2 card=position.xy*vec2(1.38,.88);
      mv.xy+=mat2(cs,sn,-sn,cs)*card*centerSize.w;
      gl_Position=projectionMatrix*mv;
    }`,
  fragmentShader: `
    varying vec2 vUV;
    varying vec4 vCurl;
    void main(){
      vec2 q=vUV;
      float seed=vCurl.y, age=vCurl.w;
      q.y+=.13*sin(q.x*4.+seed+age*1.6)+.07*sin(q.x*9.-seed);
      float body=1.-smoothstep(.15,.94,length(q*vec2(1.05,1.35)));
      float billow=1.-smoothstep(.14,.66,length((q-vec2(.24,.18))*vec2(1.,1.4)));
      float wisps=.78+.22*sin(q.x*8.+q.y*3.+seed);
      float alpha=vCurl.x*(body*.68+billow*.32)*wisps;
      if(alpha<.008)discard;
      vec3 tint=mix(vec3(.32,.68,.78),vec3(.86,.95,.97),clamp(.5+.32*q.y+billow*.31,0.,1.));
      gl_FragColor=vec4(tint,alpha);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

interface Puff {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  rise: number;
  age: number;
  life: number;
  size: number;
  density: number;
  seed: number;
}

export class MistBank {
  private readonly geo = new T.InstancedBufferGeometry();
  private readonly centers = new T.InstancedBufferAttribute(new Float32Array(CAP * 4), 4).setUsage(
    T.DynamicDrawUsage,
  );
  private readonly curls = new T.InstancedBufferAttribute(new Float32Array(CAP * 4), 4).setUsage(
    T.DynamicDrawUsage,
  );
  readonly mesh = new T.Mesh(this.geo, material);
  private readonly puffs: Puff[] = Array.from({ length: CAP }, () => ({
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vz: 0,
    rise: 0,
    age: 0,
    life: 0,
    size: 0,
    density: 0,
    seed: 0,
  }));
  private limit = 0;
  private clock = 0;
  private serial = 0;
  private readonly wind = { x: 0, z: 0 };

  constructor() {
    this.geo.setIndex(quad.index);
    this.geo.setAttribute('position', quad.getAttribute('position'));
    this.geo.setAttribute('uv', quad.getAttribute('uv'));
    this.geo.setAttribute('centerSize', this.centers);
    this.geo.setAttribute('curl', this.curls);
    this.geo.instanceCount = 0;
    this.mesh.name = 'Downwind spray';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.visible = false;
  }

  configure(dt: number, detail: number, enemies: number, reduced: boolean) {
    const limit = mistBudget(detail, enemies, reduced);
    for (let i = limit; i < this.limit; i++) this.puffs[i].life = 0;
    this.limit = limit;
    this.clock += dt;
    coastalWind(this.clock, this.wind);
    return limit;
  }

  add(x: number, y: number, z: number, vx: number, vz: number, plume: boolean) {
    if (!this.limit) return;
    const p = this.puffs[this.serial++ % this.limit];
    const variation = Math.random();
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vz = vz;
    p.rise = plume ? 0.47 + variation * 0.41 : 0.15 + variation * 0.25;
    p.age = 0;
    p.life = plume ? 1.1 + variation * 0.68 : 0.67 + variation * 0.4;
    p.size = plume ? 1.09 + variation * 0.58 : 0.56 + variation * 0.38;
    p.density = plume ? 0.39 : 0.29;
    p.seed = Math.random() * 6.2831853;
  }

  draw(dt: number) {
    let n = 0;
    const drag = -Math.expm1(-3.1 * dt);
    for (let i = 0; i < this.limit; i++) {
      const p = this.puffs[i];
      if (!p.life || (p.age += dt) >= p.life) continue;
      const t = p.age / p.life;
      p.vx += (this.wind.x - p.vx) * drag;
      p.vz += (this.wind.z - p.vz) * drag;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.y += p.rise * (1 - 0.45 * t) * dt;
      // Clouds blossom, then feather away instead of winking out at the pool boundary.
      const size = p.size * (0.42 + 1.5 * t);
      const alpha = p.density * Math.min(1, t * 13) * (1 - t) ** 1.28;
      this.centers.setXYZW(n, p.x, p.y, p.z, size);
      this.curls.setXYZW(n++, alpha, p.seed, 0.28 * Math.sin(p.seed) + t * 0.16, t);
    }
    this.geo.instanceCount = n;
    this.mesh.visible = n > 0;
    if (n) this.centers.needsUpdate = this.curls.needsUpdate = true;
  }

  clear() {
    for (const p of this.puffs) p.life = 0;
    this.geo.instanceCount = this.clock = this.serial = this.limit = 0;
    this.mesh.visible = false;
  }
}
