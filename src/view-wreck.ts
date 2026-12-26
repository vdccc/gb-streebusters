import * as T from 'three';
import type { ScrapPart } from './enemy-scrap';
import type { GameEvent } from './model';

const SPARKS = 144;
const CORES = 12;
const PUFFS = 29;
const ARCS = 32;
const EMBERS = 36;
const RINGS = 8;
const SKIDS = 16;
const CAP = SPARKS + CORES + PUFFS + ARCS + RINGS + EMBERS + SKIDS;
const TAU = Math.PI * 2;
const X = new T.Vector3(1, 0, 0);
const quad = new T.PlaneGeometry(1, 1);
const material = new T.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  vertexShader: `
    attribute vec4 wreckFx;
    varying vec2 vLocal;
    varying vec4 vFx;
    void main() {
      vec4 center = modelViewMatrix * instanceMatrix[3];
      vec3 velocity = (modelViewMatrix * vec4(instanceMatrix[0].xyz, 0.)).xyz;
      bool segment = (wreckFx.x > 2.5 && wreckFx.x < 3.5) || wreckFx.x > 5.5;
      vec2 right = wreckFx.x < .5 || segment ? normalize(velocity.xy + vec2(.0001,0.)) : vec2(1.,0.);
      vec2 up = vec2(-right.y, right.x);
      float span = segment ? length(velocity.xy) : length(instanceMatrix[0].xyz);
      center.xy += position.x * right * span
                + position.y * up * length(instanceMatrix[1].xyz);
      vLocal = uv * 2. - 1.;
      vFx = wreckFx;
      gl_Position = projectionMatrix * center;
    }`,
  fragmentShader: `
    varying vec2 vLocal;
    varying vec4 vFx;
    void main() {
      vec2 p = vLocal;
      float r = length(p);
      vec3 tint;
      float alpha;
      if(vFx.x < .5) {
        float head = smoothstep(-.75,.6,p.x);
        float taper = .20 + .75 * head;
        float body = 1. - smoothstep(.16,1.,abs(p.y) / taper);
        alpha = body * smoothstep(-1.,-.51,p.x) * (1.-smoothstep(.72,1.,p.x));
        tint = mix(vec3(1.,.165,.017),vec3(1.,.84,.32),head * head);
      } else if(vFx.x < 1.5) {
        float flare = min(abs(p.x),abs(p.y))*2.2 + max(abs(p.x),abs(p.y))*.92;
        float star = 1.-smoothstep(.11,.9,flare);
        float glow = (1.-smoothstep(.09,.92,r))*.62;
        alpha = max(star,glow);
        tint = mix(vec3(1.,.26,.035),vec3(1.,.91,.56),1.-smoothstep(.08,.72,r));
      } else if(vFx.x < 2.5) {
        float lobes = .055 * sin(p.x*11.+p.y*9.+vFx.w*6.28) + .043 * sin(p.y*18.-p.x*7.);
        float edge = r + lobes;
        alpha = 1. - smoothstep(.09,.98,edge);
        tint = mix(vec3(.20,.17,.16), vec3(.50,.40,.31),smoothstep(.06,.9,edge));
      } else if(vFx.x < 3.5) {
        // Piecewise angular folds make a compact, forked electric arc. The
        // endpoints are fixed to two world-space contacts, not random UV jitter.
        float phase = vFx.w * 19. + floor(vFx.z * 3.);
        float u = p.x * 4.6 + phase;
        float tooth = abs(fract(u) * 2. - 1.) - .5;
        float bend = (tooth * 1.05 + .23 * sin(u * 3.9) + .09 * sin(u * 13.7)) * (1.-p.x*p.x);
        float d = abs(p.y - bend);
        float branch = abs(p.y - bend + .63*(p.x+.45));
        float back = (1.-smoothstep(.032,.16,abs(p.y-bend-.65*(p.x-.2)))) * (1.-smoothstep(.05,.42,abs(p.x+.14)));
        float wire = 1.-smoothstep(.045,.17,d);
        float fringe = 1.-smoothstep(.09,.62,d);
        float fork = (1.-smoothstep(.03,.13,branch)) * smoothstep(-.46,-.2,p.x)
                   * (1.-smoothstep(.36,.86,p.x));
        alpha = (1.-smoothstep(.89,1.,abs(p.x))) * max(max(wire,fringe*.6),max(fork*.84,back*.67));
        tint = mix(vec3(.04,.44,1.),vec3(.69,1.,1.),wire);
      } else if(vFx.x < 4.5) {
        float edge = r + .042*sin(atan(p.y,p.x)*10. + vFx.w*6.28);
        float shell = 1.-smoothstep(.045,.18,abs(edge-.71));
        float boil = (1.-smoothstep(.1,.69,edge)) * (1.-vFx.z);
        alpha = max(shell,boil*.8);
        tint = mix(vec3(.93,.07,.012),vec3(1.,.55,.18),shell);
      } else if(vFx.x < 5.5) {
        // Orange-hot metal carries pale, short-lived points of sizzling spray.
        // Fade the small points, not the whole sprite, to avoid a strobe.
        float angle = vFx.w * 6.28 + vFx.z * 3.5;
        vec2 q = mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*p;
        float core = 1.-smoothstep(.042,.23,length(p*vec2(1.,1.4)));
        float haze = (1.-smoothstep(.075,.52,r)) * .39;
        float sparks = 0.;
        for(int i=0;i<3;i++) {
          float j = float(i);
          float t = fract(vFx.z*(4.1+j*.83)+j*.34+vFx.w);
          vec2 pos = vec2((j-1.)*(.25+.49*t),.15+.62*t);
          sparks = max(sparks,(1.-smoothstep(.035,.15,length(q-pos))) * (1.-t));
        }
        alpha = max(max(core,haze),sparks);
        tint = mix(vec3(1.,.20,.018),vec3(1.,.94,.60),max(core,sparks));
      } else {
        // Twin scored grooves end in a single folded metal edge at the collision.
        float grooves = max(abs(abs(p.y)-.35)-.11, p.x-.34);
        float edge = max(abs(p.x+.49*abs(p.y)-.78)-.10, abs(p.y)-.82);
        float d = min(grooves,edge);
        alpha = (1.-smoothstep(.06,.16,d))*smoothstep(-1.,-.51,p.x);
        vec3 steel = mix(vec3(.54,.72,.86),vec3(1.,.51,.08),step(edge,grooves));
        tint = mix(steel,vec3(.014,.025,.042),smoothstep(-.04,.05,d));
      }
      gl_FragColor = vec4(tint, alpha * vFx.y);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

function particle(type: number) {
  return { type, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 1, life: 0, size: 0, seed: 0 };
}
type Piece = ReturnType<typeof particle>;

/** Short-lived robot-only feedback; keeps sparks, hot cores and smoke in one reusable draw. */
export class WreckEffects {
  private readonly brush = new T.Object3D();
  private readonly axis = new T.Vector3();
  private readonly geometry = quad.clone();
  private readonly params = new T.InstancedBufferAttribute(new Float32Array(CAP * 4), 4).setUsage(
    T.DynamicDrawUsage,
  );
  readonly mesh = new T.InstancedMesh(this.geometry, material, CAP);
  private readonly sparks = Array.from({ length: SPARKS }, () => particle(0));
  private readonly cores = Array.from({ length: CORES }, () => particle(1));
  private readonly smoke = Array.from({ length: PUFFS }, () => particle(2));
  private readonly arcs = Array.from({ length: ARCS }, () => particle(3));
  private readonly rings = Array.from({ length: RINGS }, () => particle(4));
  private readonly skids = Array.from({ length: SKIDS }, () => particle(6));
  private skid = 0;
  private arc = 0;
  private ring = 0;
  private spark = 0;
  private core = 0;
  private puff = 0;
  private rng = 45021;
  private active = false;
  private wasReduced = false;

  constructor() {
    this.geometry.setAttribute('wreckFx', this.params);
    this.mesh.name = 'robot-impact-effects';
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.mesh.renderOrder = 5; // Smoke and metal stay visibly separate from water and puddles.
  }

  private roll() {
    this.rng = (Math.imul(this.rng, 1664525) + 1013904223) >>> 0;
    return this.rng / 4294967296;
  }

  private fill(
    m: Piece,
    x: number,
    y: number,
    z: number,
    life: number,
    size: number,
    vx = 0,
    vy = 0,
    vz = 0,
  ) {
    m.x = x;
    m.y = y;
    m.z = z;
    m.age = 0;
    m.life = life;
    m.size = size;
    m.vx = vx;
    m.vy = vy;
    m.vz = vz;
    m.seed = this.roll();
  }

  private discharge(event: GameEvent, y: number, course: number, detail: number, overload: boolean) {
    const { at } = event;
    // Prefer a nearby recent wreck, but stop short of drawing long lines across
    // the playfield. An isolated kill still discharges into its own flying scrap.
    let other: Piece | undefined;
    let nearestSq = 2.9 ** 2;
    for (const core of this.cores) {
      if (core.age >= core.life) continue;
      const d = (at.x - core.x) ** 2 + (at.z - core.z) ** 2;
      if (d < nearestSq && d > 0.4 ** 2) {
        nearestSq = d;
        other = core;
      }
    }
    const branches = 2 + Number(detail >= 0.55) + Number(overload) + Number(overload && detail >= 0.8);
    const bearing = event.from ? course : this.roll() * TAU;
    for (let i = 0; i < branches; i++) {
      const bridge = i === 0 && other;
      const angle = bearing + (event.from ? (this.roll() - 0.5) * 2.2 : (i * TAU) / branches);
      const reach = 1.03 + this.roll() * (overload ? 1.28 : 0.85);
      const dx = bridge ? bridge.x - at.x : Math.cos(angle) * reach;
      const dy = bridge ? bridge.y - y : this.roll() * 0.89 - 0.26;
      const dz = bridge ? bridge.z - at.z : Math.sin(angle) * reach;
      this.fill(
        this.arcs[this.arc++ % Math.round(4 + (ARCS - 4) * detail)],
        at.x + dx / 2,
        y + dy / 2,
        at.z + dz / 2,
        (overload ? 0.33 : 0.26) + this.roll() * 0.09,
        0.72 + reach * 0.17,
        dx,
        dy,
        dz,
      );
    }
    if (overload)
      this.fill(
        this.rings[this.ring++ % Math.round(2 + (RINGS - 2) * detail)],
        at.x,
        y,
        at.z,
        0.29,
        1.85 + detail * 0.52,
      );
  }

  private burst(event: GameEvent, detail: number, reduced: boolean) {
    const { at, kind, from, strength } = event;
    const slam = kind === 'stamp';
    const ram = kind === 'ram' || (kind === 'shutdown' && !!from);
    const streak = event.streak ?? 0;
    const tier = streak >= 20 ? 3 : streak >= 10 ? 2 : streak >= 3 ? 1 : 0;
    const force = kind === 'defeat' ? 3.2 : slam ? 1.32 : ram ? 0.88 + (strength ?? 1) * 0.32 : 1;
    const y = slam ? 0.19 : ram ? 0.46 : 0.55;
    const course = from ? Math.atan2(at.z - from.z, at.x - from.x) : 0;
    if (!reduced) {
      if (tier >= 2) this.discharge(event, y, course, detail, tier === 3);
      this.fill(
        this.cores[this.core++ % Math.round(6 + 6 * detail)],
        at.x,
        y,
        at.z,
        0.14,
        (0.95 + tier * 0.22) * force,
      );
      const n = Math.round(
        (ram || slam ? 8 : 5) + (ram || slam ? 10 : 9) * detail + tier * (1 + 4 * detail),
      );
      const offset = this.roll() * TAU;
      for (let i = 0; i < n; i++) {
        const a =
          ram && from
            ? course + (this.roll() - 0.5) * 1.95
            : offset + (TAU * (i + this.roll() * 0.63)) / n;
        const speed = force * (2.5 + tier * 0.52 + this.roll() * 5.6);
        const vx = Math.cos(a) * speed,
          vz = Math.sin(a) * speed;
        this.fill(
          this.sparks[this.spark++ % Math.round(52 + (SPARKS - 52) * detail)],
          at.x + 0.028 * vx,
          y + this.roll() * 0.17,
          at.z + 0.028 * vz,
          0.17 + this.roll() * 0.31,
          0.076 + this.roll() * 0.078,
          vx,
          1.3 + this.roll() * 4.1,
          vz,
        );
      }
    }
    const puffs = reduced ? 1 : Math.round(1.5 + detail * (slam ? 3.2 : 1.6));
    for (let i = 0; i < puffs; i++) {
      const a = (i * TAU) / puffs + this.roll() * 0.92;
      const vx = Math.cos(a) * force,
        vz = Math.sin(a) * force;
      this.fill(
        this.smoke[this.puff++ % Math.round(12 + (PUFFS - 12) * detail)],
        at.x + vx * 0.24,
        y * 0.76,
        at.z + vz * 0.24,
        reduced ? 0.31 : 0.41 + this.roll() * 0.23,
        0.66 * force,
        reduced ? 0 : vx * 0.92,
        reduced ? 0 : 0.65 + this.roll() * 0.34,
        reduced ? 0 : vz * 0.92,
      );
    }
    this.active = true;
  }

  private scoreSkid({ at, from }: GameEvent) {
    if (!from) return;
    const dx = at.x - from.x;
    const dz = at.z - from.z;
    const distance = Math.hypot(dx, dz);
    if (!distance) return;
    const span = 1.24 / distance;
    this.fill(
      this.skids[this.skid++ % SKIDS],
      at.x - dx * span * 0.4,
      0.88,
      at.z - dz * span * 0.4,
      0.24,
      0.52,
      dx * span,
      0,
      dz * span,
    );
    this.active = true;
  }

  private clack({ x, z }: GameEvent['at']) {
    this.active = true;
    for (let i = 0; i < 4; i++) {
      const angle = (i * TAU) / 4 + 0.33;
      this.fill(
        this.sparks[this.spark++ % SPARKS],
        x,
        0.65,
        z,
        0.16,
        0.11,
        Math.cos(angle) * 4,
        1.9,
        Math.sin(angle) * 4,
      );
    }
  }

  draw(
    events: readonly GameEvent[],
    dt: number,
    reduced: boolean,
    detail: number,
    scrap: readonly ScrapPart[] = [],
  ) {
    if (reduced && !this.wasReduced) this.clear();
    this.wasReduced = reduced;
    if (events.length) {
      let heavy = 0,
        kills = 0;
      // Preserve direct contact feedback before eating the frame budget on a mass shutdown.
      for (const event of events) {
        if (event.kind === 'defeat' && event.strength === 1) {
          this.burst(event, 1, reduced);
          continue;
        }
        if (event.kind === 'skid') {
          this.scoreSkid(event);
          continue;
        }
        // The shutdown event owns the lethal hit, including this kill's chain
        // count and ram direction. Never render a second burst for that contact.
        if (heavy >= 3 || event.lethalRam) continue;
        if (event.kind === 'clack') {
          if (reduced) continue;
          this.clack(event.at);
        } else if (event.kind === 'ram' || (event.kind === 'stamp' && event.strength !== undefined)) {
          this.burst(event, detail, reduced);
        } else continue;
        heavy++;
      }
      const limit = Math.round(3 + detail * 4);
      // A dense sweep can cross a new milestone in one update. Keep its newest
      // kills rather than spending the budget on the first uncharged contacts.
      for (let i = events.length - 1; i >= 0 && kills < limit; i--) {
        const event = events[i];
        if (event.kind !== 'shutdown') continue;
        this.burst(event, detail, reduced);
        kills++;
      }
    }
    if (!this.active && (reduced || !scrap.length)) return;
    this.mesh.count = 0;
    const step = Math.min(dt, 0.07);
    this.advance(this.smoke, dt, step, reduced);
    this.advance(this.skids, dt, step, reduced);
    if (!reduced) {
      this.advance(this.rings, dt, step, false);
      this.advance(this.cores, dt, step, false);
      this.advance(this.arcs, dt, step, false);
      this.advance(this.sparks, dt, step, false);
      this.drawHotScrap(scrap, detail);
    }
    this.active = this.mesh.visible = this.mesh.count > 0;
    if (this.active) this.mesh.instanceMatrix.needsUpdate = this.params.needsUpdate = true;
  }

  private drawHotScrap(scrap: readonly ScrapPart[], detail: number) {
    const limit = Math.round(9 + (EMBERS - 9) * detail);
    let embers = 0;
    for (let i = scrap.length - 1; i >= 0 && embers < limit; i--) {
      const p = scrap[i];
      if (!p.heat) continue;
      const duration = p.heat === 2 ? 1.25 : 0.8;
      if (p.age >= duration) continue;
      const elapsed = p.age / duration;
      const size = (0.44 + p.size * 1.2) * (1 - 0.35 * elapsed);
      this.brush.rotation.set(0, 0, 0);
      this.brush.position.set(p.x, p.y + p.size * 0.22, p.z);
      this.brush.scale.set(size, size, 1);
      this.brush.updateMatrix();
      const n = this.mesh.count++;
      this.mesh.setMatrixAt(n, this.brush.matrix);
      const seed = p.originX * 0.31 + p.originZ * 0.73 + p.size;
      this.params.setXYZW(n, 5, (p.heat === 2 ? 0.92 : 0.76) * (1 - elapsed) ** 0.65, elapsed, seed);
      embers++;
    }
  }

  private advance(pool: Piece[], dt: number, step: number, reduced: boolean) {
    for (const p of pool) {
      if (p.age >= p.life) continue;
      if ((p.age += dt) >= p.life) continue;
      const t = p.age / p.life;
      if (p.type === 0) p.vy -= step * 12.2;
      const segment = p.type === 3 || p.type === 6;
      if (!segment) {
        p.x += p.vx * step;
        p.y += p.vy * step;
        p.z += p.vz * step;
      }
      if (p.type === 0 && p.y < 0.055) {
        p.y = 0.055;
        p.vy = Math.abs(p.vy) * 0.38;
        p.vx *= 0.8;
        p.vz *= 0.8;
      }
      let w = p.size,
        h = p.size,
        opacity = 1;
      this.brush.rotation.set(0, 0, 0);
      if (p.type === 0) {
        this.axis.set(p.vx, p.vy, p.vz);
        const speed = this.axis.length();
        this.brush.quaternion.setFromUnitVectors(X, this.axis.normalize());
        w *= 1.8 + speed * 0.32;
        h *= 1 - 0.63 * t;
        opacity = 0.95 * (1 - t * t);
      } else if (p.type === 1) {
        w *= 0.89 + 0.42 * t;
        h = w;
        opacity = 0.76 * (1 - t) ** 1.28;
      } else if (segment) {
        this.axis.set(p.vx, p.vy, p.vz);
        w = this.axis.length();
        this.brush.quaternion.setFromUnitVectors(X, this.axis.normalize());
        opacity = 0.95 * (1 - t * t);
      } else if (p.type === 4) {
        w *= 0.3 + 0.95 * Math.sqrt(t);
        h = w * 0.84;
        opacity = 0.85 * (1 - t) ** 1.3;
      } else {
        w *= reduced ? 1.1 : 0.86 + 1.35 * t;
        h = w * 0.8;
        opacity = (reduced ? 0.22 : 0.54) * (1 - t) ** 1.25;
      }
      this.brush.position.set(p.x, p.y, p.z);
      this.brush.scale.set(w, h, 1);
      this.brush.updateMatrix();
      const n = this.mesh.count++;
      this.mesh.setMatrixAt(n, this.brush.matrix);
      this.params.setXYZW(n, p.type, opacity, t, p.seed);
    }
  }

  clear() {
    for (const p of this.sparks) p.life = 0;
    for (const p of this.cores) p.life = 0;
    for (const p of this.smoke) p.life = 0;
    for (const p of this.arcs) p.life = 0;
    for (const p of this.rings) p.life = 0;
    for (const p of this.skids) p.life = 0;
    this.skid = 0;
    this.spark = this.core = this.puff = this.arc = this.ring = 0;
    this.active = this.mesh.visible = false;
    this.mesh.count = 0;
  }
}
