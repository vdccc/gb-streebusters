import * as T from 'three';
import { DEPTH, WIDTH } from './world';

// The film is a single low-resolution footprint atlas, not one transparent decal per hit.
// Overlapping footprints join into a continuous wet road, never stacked dark circles.
const RES = 6;
const W = WIDTH * RES;
const H = DEPTH * RES;
const STEP = 1 / 12;
const quad = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

export class PavementFilm {
  private readonly coverage = new Uint8Array(W * H);
  private readonly active: number[] = [];
  private readonly atlas = new T.DataTexture(this.coverage, W, H, T.RedFormat);
  private readonly material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      film: { value: this.atlas },
      extent: { value: new T.Vector2(WIDTH, DEPTH) },
      time: { value: 0 },
    },
    vertexShader: `
      varying vec3 vWorld;
      void main() {
        vec4 p = modelMatrix * vec4(position, 1.);
        vWorld = p.xyz;
        gl_Position = projectionMatrix * viewMatrix * p;
      }`,
    fragmentShader: `
      uniform sampler2D film;
      uniform vec2 extent;
      uniform float time;
      varying vec3 vWorld;
      void main() {
        vec2 p = vWorld.xz;
        float coverage = texture2D(film, p / extent + .5).r;
        if (coverage < .012) discard;
        // The uneven pavement leaves islands of dry aggregate at the waterline.
        float grain = .5 + .21 * sin(dot(p, vec2(12., 9.))) + .16 * sin(p.x*19.-p.y*11.);
        float flood = smoothstep(.01, .42, coverage - grain*.12);
        // Long, broken sky reflections bend in small crossing wave trains.
        float wave = sin(p.y*18.+p.x*2.-time*2.7) + .5*sin(p.x*15.+p.y*6.+time*1.6);
        float sweep = .5 + .5*sin(p.x*3.1+p.y*.78+wave*.19);
        float glint = smoothstep(.83, .995, sweep) * smoothstep(.04, .63, coverage);
        vec3 eye = normalize(cameraPosition - vWorld);
        float fresnel = pow(1.-clamp(eye.y, 0., 1.), 2.);
        vec3 sky = mix(vec3(.085,.20,.27), vec3(.38,.60,.69), glint + .12*fresnel);
        // Attenuate the pavement instead of lifting its shadows toward a flat blue.
        float opacity = mix(.16 + .22*coverage, .41 + .33*coverage, glint);
        vec3 reflection = mix(vec3(.001,.003,.005), sky*.92, glint);
        gl_FragColor = vec4(reflection, flood*opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  readonly mesh = new T.Mesh(quad, this.material);
  private clock = 0;
  private sinceUpload = 0;
  private dryRemainder = 0;

  constructor() {
    this.atlas.magFilter = this.atlas.minFilter = T.LinearFilter;
    this.atlas.generateMipmaps = false;
    this.atlas.unpackAlignment = 1;
    this.atlas.needsUpdate = true;
    this.mesh.renderOrder = 3.5;
    this.mesh.visible = false;
  }

  wet(x: number, z: number, radius: number, dose: number) {
    const cx = (x + WIDTH / 2) * RES - 0.5;
    const cy = (z + DEPTH / 2) * RES - 0.5;
    const r = Math.max(1.2, radius * RES);
    for (let j = Math.max(0, Math.ceil(cy - r)); j <= Math.min(H - 1, Math.floor(cy + r)); j++) {
      for (let i = Math.max(0, Math.ceil(cx - r)); i <= Math.min(W - 1, Math.floor(cx + r)); i++) {
        const d = ((i - cx) ** 2 + (j - cy) ** 2) / (r * r);
        if (d >= 1) continue;
        const k = j * W + i;
        const inc = Math.round(dose * (1 - d) * (1 - d) * 255);
        if (!inc) continue;
        if (!this.coverage[k]) this.active.push(k);
        this.coverage[k] = Math.min(255, this.coverage[k] + inc);
      }
    }
  }

  draw(dt: number, reduced: boolean) {
    if (!this.active.length) return;
    if (!reduced) this.clock += dt;
    this.material.uniforms.time.value = this.clock;
    this.sinceUpload += dt;
    if (this.mesh.visible && this.sinceUpload < STEP) return;
    const evaporate = this.sinceUpload * 13 + this.dryRemainder;
    const drain = Math.floor(evaporate);
    this.dryRemainder = evaporate - drain;
    this.sinceUpload = 0;
    let x0 = W,
      x1 = -1,
      z0 = H,
      z1 = -1,
      count = 0;
    for (const k of this.active) {
      this.coverage[k] = Math.max(0, this.coverage[k] - drain);
      if (!this.coverage[k]) continue;
      this.active[count++] = k;
      const x = k % W,
        z = Math.floor(k / W);
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    this.active.length = count;
    this.mesh.visible = count > 0;
    if (!count) return;
    // Shade only the damp bounds; transparent asphalt costs nothing on a dry board.
    this.mesh.position.set(
      (x0 + x1 + 1) / (2 * RES) - WIDTH / 2,
      0.034,
      (z0 + z1 + 1) / (2 * RES) - DEPTH / 2,
    );
    this.mesh.scale.set((x1 - x0 + 3) / RES, 1, (z1 - z0 + 3) / RES);
    this.atlas.needsUpdate = true;
  }

  clear() {
    this.coverage.fill(0);
    this.active.length = 0;
    this.sinceUpload = this.dryRemainder = this.clock = 0;
    this.mesh.visible = false;
  }
}
