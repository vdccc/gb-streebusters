import * as T from 'three';
import { JET_CORE, JET_RANGE, JET_SPOKES } from './counterjet';
import type { Point } from './model';

/** One short-lived sheet with a dense inner break and a fainter pressure lip. */
export class CounterjetFan {
  private readonly positions = new T.BufferAttribute(
    new Float32Array((JET_SPOKES.length - 1) * 9),
    3,
  ).setUsage(T.DynamicDrawUsage);
  private readonly fade = { value: 0 };
  private readonly front = { value: JET_RANGE };
  readonly mesh = new T.Mesh(
    new T.BufferGeometry().setAttribute('position', this.positions),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      forceSinglePass: true,
      uniforms: { fade: this.fade, front: this.front },
      vertexShader: `
        varying vec2 offset;
        void main() {
          offset = position.xz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
        }`,
      fragmentShader: `
        varying vec2 offset;
        uniform float fade, front;
        void main() {
          float d = length(offset);
          if (d>front) discard;
          float core = 1. - smoothstep(${JET_CORE.toFixed(1)} - .33, ${JET_CORE.toFixed(1)}, d);
          float crest = 1. - smoothstep(.02, .16, abs(d - ${JET_CORE.toFixed(1)} + .1));
          float edge = smoothstep(front-.25,front,d);
          vec3 blue = mix(vec3(.015,.39,.66), vec3(.55,.96,1.), crest + edge);
          gl_FragColor = vec4(blue, fade * (.16 + .28*core + .46*crest + .54*edge));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );

  constructor() {
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  show(from: Point, fan: readonly Point[], reduced: boolean, travel = JET_RANGE) {
    this.front.value = travel;
    this.mesh.position.set(from.x, 0.1, from.z);
    this.fade.value = reduced ? 0.58 : 1;
    this.mesh.visible = true;
    for (let i = 1; i < fan.length; i++) {
      const a = fan[i - 1],
        b = fan[i];
      const ax = a.x - from.x,
        az = a.z - from.z,
        bx = b.x - from.x,
        bz = b.z - from.z;
      const da = Math.hypot(ax, az),
        db = Math.hypot(bx, bz);
      // Don't stretch a water triangle across a sudden corner of cover.
      const cut =
        Math.abs(da - db) > 0.5 &&
        (da < JET_SPOKES[i - 1].reach - 0.001 || db < JET_SPOKES[i].reach - 0.001);
      const sa = cut && da > db ? db / da : 1;
      const sb = cut && db > da ? da / db : 1;
      const n = (i - 1) * 3;
      this.positions.setXYZ(n + 1, ax * sa, 0, az * sa);
      this.positions.setXYZ(n + 2, bx * sb, 0, bz * sb);
    }
    this.positions.needsUpdate = true;
  }

  draw(dt: number) {
    if (!this.mesh.visible) return;
    this.fade.value = Math.max(0, this.fade.value - dt / 0.3);
    this.mesh.visible = this.fade.value > 0;
  }
}
