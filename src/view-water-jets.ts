import * as T from 'three';
import { ROTOR, type BaseNozzleId, type Spiral } from './nozzles';
import type { Point } from './model';

export const PARRY_LANE = 8;
const CAP = PARRY_LANE + 1;
export const BURST_LANE = 5;
export const THRUSTER_LANE = 6;
const tube = new T.PlaneGeometry(1, 1, 64, 7);

// x: core width, y: flattening, z: corkscrew, w: foam (negative for split rails) or thruster boost.
type StreamStyle = BaseNozzleId | 'burst' | 'thruster';
const profiles: Record<StreamStyle, readonly [number, number, number, number]> = {
  narrow: [0.8, 1, 0.24, 0.26],
  triple: [0.88, 0.91, 0.35, 0.43],
  wide: [0.76, 0.42, 0.16, 0.63],
  rotary: [1.32, 1, 0, 0.62],
  hammer: [2.28, 1, -1, 1],
  conductor: [1.12, 0.8, 0, -1],
  burst: [2.35, 1, 0.6, 0.88],
  thruster: [1.06, 1, 0, 0],
};

const material = new T.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  side: T.DoubleSide,
  forceSinglePass: true,
  vertexShader: `
    attribute vec4 mouth, tip, stream, style, coil;
    attribute vec3 waist;
    attribute vec2 sweep;
    varying vec3 vNormal, vWorld;
    varying vec2 vJet;
    varying float vDrive;
    varying vec3 vTint;
    varying float vCoil;
    float orbit(float distance) {
      float d=max(0.,distance-${ROTOR.throat});
      float radius=d*(${ROTOR.slope}+${ROTOR.curve}*d)*coil.w;
      if (waist.z>0.) {
        float outside=max(3.-distance,distance-5.);
        radius*=mix(waist.x,waist.y,smoothstep(0.,waist.z,outside));
      }
      return radius;
    }
    void main(){
      float t=mix(stream.x,stream.y,uv.x), theta=uv.y*6.2831853;
      float flow=stream.z;
      vDrive=stream.w;
      vec3 delta=tip.xyz-mouth.xyz;
      vec3 axis=normalize(vec3(delta.x,mix(2.*delta.y*t+.48*(1.-2.*t),delta.y,vDrive),delta.z));
      vec3 side=normalize(vec3(-axis.z,0.,axis.x));
      vec3 crown=normalize(cross(side,axis));
      float arch=t*(1.-t);
      float spiral=t*26.-flow*19.;
      vec3 center=mix(mouth.xyz,tip.xyz,t);
      center.y=mix(mouth.y+delta.y*t*t+.48*arch,center.y,vDrive);
      center.xz+=sweep*arch;
      center+=max(0.,style.z)*arch*(.23*sin(spiral)*side+.13*cos(spiral)*crown);
      vCoil=0.;
      if (coil.w>0.) {
        // Offsets are relative to the aim line, not the chord to a strand's tip.
        vec2 forward=vec2(cos(coil.x),sin(coil.x));
        vec2 across=vec2(-forward.y,forward.x);
        float distance=t*coil.z;
        float phase=distance*${ROTOR.pitch}-coil.y;
        float radius=orbit(distance);
        float endOffset=orbit(coil.z)*cos(coil.z*${ROTOR.pitch}-coil.y);
        // Blend out the physical gun mount near the mech. Keeping its offset
        // along the full hose would shift the bends away from the targets.
        vec2 mount=mouth.xz-tip.xz+forward*coil.z+across*endOffset;
        center.xz+=across*(radius*cos(phase)-t*endOffset);
        center.xz-=mount*(1.-t)*smoothstep(0.,2.5,distance);
        float lift=min(1.25,radius*.58)*(1.-smoothstep(.88,1.,t));
        center.y+=lift*(1.+sin(phase));
        float slope=(${ROTOR.slope}+2.*${ROTOR.curve}*max(0.,distance-${ROTOR.throat}))*coil.w;
        if (waist.z>0.) slope=(orbit(distance+.01)-orbit(distance-.01))*50.;
        vec2 tangent=forward+across*(slope*cos(phase)-radius*${ROTOR.pitch}*sin(phase));
        axis=normalize(vec3(tangent.x,lift*${ROTOR.pitch}*cos(phase),tangent.y));
        side=normalize(vec3(-axis.z,0.,axis.x));
        crown=cross(side,axis);
        vCoil=1.+sin(phase)*.72;
      }
      vNormal=cos(theta)*side+sin(theta)*crown;
      float width=style.x*mouth.w*(.065+.068*t+.044*t*t);
      width*=1.+(.085+.045*style.z)*sin(spiral+theta*2.)+.07*sin(spiral*1.6-theta*3.);
      if (vDrive>.5) {
        // Straight, tightly tapered propulsion cone; small compression cells instead of hose curl.
        float cell=sin(t*22.-flow*15.);
        width=mouth.w*(.115+.025*sin(t*3.14))*(1.-pow(t,1.3))*(1.+.055*cell);
      }
      if(style.z<0.) {
        // Close both ends of a single slug, swelling as it travels toward the clipped tip.
        float u=2.*uv.x-1.;
        float cap=sqrt(max(0.,1.-u*u*u*u*u*u));
        float radius=mouth.w*mix(.10,.26,stream.y);
        width=radius*cap*(1.+.055*sin(3.*theta+8.*t));
        vNormal=normalize(vNormal*cap+axis*u);
      }
      vWorld=center+width*(cos(theta)*side/style.y+sin(theta)*crown*style.y);
      vJet=vec2(t,uv.y);
      vTint=vec3(flow,tip.w,style.w);
      gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);
    }`,
  fragmentShader: `
    varying vec3 vNormal,vWorld,vTint;
    varying vec2 vJet;
    varying float vDrive;
    varying float vCoil;
    void main(){
      vec3 eye=normalize(cameraPosition-vWorld);
      vec3 n=normalize(vNormal);
      float rim=pow(1.-abs(dot(eye,n)),2.);
      float veins=sin(vJet.x*49.-vTint.x*32.+vJet.y*12.56637);
      float flash=pow(max(0.,dot(n,normalize(vec3(-.25,.84,.48)+eye))),12.);
      float foam=smoothstep(.72,1.,veins)*smoothstep(.15,.95,vJet.x)*max(0.,vTint.z);
      vec3 color=mix(vec3(.015,.39,.62),vec3(.69,.98,1.),clamp(.19+rim*.59+flash*.73+foam*.51,0.,1.));
      if (vCoil>0.) {
        color=mix(color,vec3(.025,.25,.72),.58-.31*vCoil);
        color+=vec3(.06,.21,.17)*vCoil;
      } else if (vTint.z<0.) {
        // Two bright shoulders on one water column. Only real hits draw electrical links.
        float rail=smoothstep(.36,.85,abs(cos(vJet.y*6.2831853)));
        color=mix(color*vec3(.32,.54,1.),vec3(.55,1.,.92),rail);
      }
      gl_FragColor=vec4(color,vTint.y*(.69+.24*rim));
      if (vDrive>.5) {
        float t=vJet.x;
        float center=pow(abs(dot(eye,n)),1.6);
        float cell=.15*sin(t*22.-vTint.x*15.);
        float core=smoothstep(.22,.62,center-.42*t+cell);
        vec3 plume=mix(vec3(.012,.33,1.),vec3(.11,.9,1.),center);
        if (vTint.z>.5) plume=mix(vec3(.006,.62,.34),vec3(.26,1.,.8),center);
        gl_FragColor=vec4(mix(plume,vec3(.91,.995,1.),core),vTint.y*(1.-smoothstep(.72,1.,t)));
      }
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

interface Lane {
  x: number;
  z: number;
  y: number;
  ex: number;
  ez: number;
  ey: number;
  lastX: number;
  lastZ: number;
  lagX: number;
  lagZ: number;
  front: number;
  tail: number;
  travel: number;
  flow: number;
  width: number;
  alpha: number;
  mode: StreamStyle;
  spiral?: Spiral;
  seen: boolean;
  alive: boolean;
}

const attr = (size: number) =>
  new T.InstancedBufferAttribute(new Float32Array(CAP * size), size).setUsage(T.DynamicDrawUsage);

/** Live clipped endpoints remain authoritative. Water already airborne keeps moving on release. */
export class WaterStreamBank {
  private readonly geo = new T.InstancedBufferGeometry();
  private readonly mouths = attr(4);
  private readonly tips = attr(4);
  private readonly streams = attr(4);
  private readonly styles = attr(4);
  private readonly sweeps = attr(2);
  private readonly coils = attr(4);
  private readonly waists = attr(3);
  readonly mesh = new T.Mesh(this.geo, material);
  private readonly lanes: Lane[] = Array.from({ length: CAP }, (_, i) => ({
    x: 0,
    z: 0,
    y: 0,
    ex: 0,
    ez: 0,
    ey: 0,
    lastX: 0,
    lastZ: 0,
    lagX: 0,
    lagZ: 0,
    front: 0,
    tail: 0,
    travel: 0,
    flow: i * 0.67,
    width: 1,
    alpha: 1,
    mode: 'narrow',
    seen: false,
    alive: false,
  }));
  private burstTime = 0;

  constructor() {
    this.geo.setIndex(tube.index);
    for (const key of ['position', 'uv']) this.geo.setAttribute(key, tube.getAttribute(key));
    this.geo.setAttribute('mouth', this.mouths);
    this.geo.setAttribute('tip', this.tips);
    this.geo.setAttribute('stream', this.streams);
    this.geo.setAttribute('style', this.styles);
    this.geo.setAttribute('sweep', this.sweeps);
    this.geo.setAttribute('coil', this.coils);
    this.geo.setAttribute('waist', this.waists);
    this.mesh.name = 'Traveling water';
    this.mesh.renderOrder = 6;
    this.mesh.frustumCulled = false;
    this.clear();
  }

  feed(
    i: number,
    from: T.Vector3,
    to: Point,
    mode: StreamStyle,
    width: number,
    alpha: number,
    dt: number,
    reduced: boolean,
    spiral?: Spiral,
    beatPhase = 0,
    tipHeight = 0.095,
  ) {
    const l = this.lanes[i];
    const dx = to.x - from.x,
      dz = to.z - from.z;
    const length = Math.hypot(dx, dz);
    if (length < 0.1) {
      l.alive = false;
      l.spiral = undefined;
      return;
    }
    if (!l.alive || l.mode !== mode || l.tail > 0) {
      l.front = l.tail = 0;
      l.lastX = dx;
      l.lastZ = dz;
    }
    const ease = reduced || spiral || mode === 'thruster' ? 1 : -Math.expm1(-dt * 12.5);
    l.lastX += (dx - l.lastX) * ease;
    l.lastZ += (dz - l.lastZ) * ease;
    const lx = l.lastX - dx,
      lz = l.lastZ - dz;
    const clamp = Math.min(1, Math.min(length * 0.24, 1.65) / (Math.hypot(lx, lz) || 1));
    l.lagX = lx * clamp;
    l.lagZ = lz * clamp;
    l.x = from.x;
    l.y = from.y;
    l.z = from.z;
    l.ex = to.x;
    l.ey = mode === 'thruster' ? from.y - 0.145 : tipHeight;
    l.ez = to.z;
    l.mode = mode;
    l.spiral = spiral;
    l.width = width;
    l.alpha = alpha;
    if (mode === 'hammer') {
      const half = Math.min(0.25, 1.1 / length);
      const center = half + (1 - 2 * half) * beatPhase;
      l.tail = center - half;
      l.front = center + half;
      l.lagX = l.lagZ = 0;
    }
    l.travel = Math.max(0.052, Math.min(0.18, length / 53));
    l.seen = l.alive = true;
    if (i === BURST_LANE) this.burstTime = 0.18;
  }

  draw(dt: number, reduced: boolean, boosted = false, cutHose = false) {
    let n = 0;
    for (let i = 0; i < CAP; i++) {
      const l = this.lanes[i];
      if (!l.alive) continue;
      const pouring = l.seen || (i === BURST_LANE && this.burstTime > 0);
      l.seen = false;
      if (!pouring && cutHose && i < BURST_LANE) {
        l.alive = false;
        l.spiral = undefined;
        continue;
      }
      // The simulation already advances the hose front; only the separate burst needs a visual lead.
      if (l.mode !== 'hammer')
        l.front = i !== BURST_LANE || reduced ? 1 : Math.min(1, l.front + dt / l.travel);
      // Steam can drift after cut-off, but a glowing jet would falsely indicate water use.
      if (!pouring)
        l.tail =
          reduced || l.mode === 'hammer' || l.spiral || l.mode === 'thruster'
            ? 1
            : Math.min(1, l.tail + dt / l.travel);
      if (l.tail >= l.front) {
        l.alive = false;
        l.spiral = undefined;
        continue;
      }
      if (!reduced) l.flow = (l.flow + dt) % 1024;
      this.mouths.setXYZW(n, l.x, l.y, l.z, l.width);
      this.tips.setXYZW(
        n,
        l.ex,
        l.ey,
        l.ez,
        l.mode === 'hammer' ? l.alpha : l.alpha * (1 - 0.58 * l.tail),
      );
      const thruster = l.mode === 'thruster';
      this.streams.setXYZW(n, l.tail, l.front, l.flow, Number(thruster));
      this.styles.setXYZW(n, ...profiles[l.mode]);
      if (thruster && boosted) this.styles.setW(n, 1);
      const coil = l.spiral;
      if (coil) this.coils.setXYZW(n, coil.heading, coil.phase, coil.length, coil.scale);
      else this.coils.setW(n, 0);
      const waist = coil?.waist;
      if (waist) this.waists.setXYZ(n, waist.inner, waist.outer, waist.blend);
      else this.waists.setZ(n, 0);
      this.sweeps.setXY(n++, l.lagX, l.lagZ);
    }
    this.burstTime = Math.max(0, this.burstTime - dt);
    this.geo.instanceCount = n;
    this.mesh.visible = n > 0;
    if (n)
      this.mouths.needsUpdate =
        this.tips.needsUpdate =
        this.streams.needsUpdate =
        this.styles.needsUpdate =
        this.coils.needsUpdate =
        this.waists.needsUpdate =
        this.sweeps.needsUpdate =
          true;
  }

  clear() {
    for (const l of this.lanes) {
      l.alive = l.seen = false;
      l.spiral = undefined;
    }
    this.burstTime = this.geo.instanceCount = 0;
    this.mesh.visible = false;
  }
}
