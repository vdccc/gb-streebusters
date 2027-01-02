import * as T from 'three';
import { ROTOR, type BaseNozzleId } from './nozzles';
import { MAX_FLIGHTS, type FlightPose } from './flight';
import { outletOffset } from './view-mech';
import type { Point } from './model';

// One short tube per swept packet, plus the two hip drives and a boss deflection.
const CAP = MAX_FLIGHTS + 3;
const tube = new T.PlaneGeometry(1, 1, 7, 7);

// Core width, flattening, rounded slug flag and rail/boost tint.
type StreamStyle = BaseNozzleId | 'shrapnel' | 'thruster';
const profiles: Record<StreamStyle, readonly [number, number, number, number]> = {
  narrow: [0.8, 1, 0, 0],
  triple: [0.88, 0.91, 0, 0],
  wide: [0.76, 0.42, 0, 0],
  rotary: [1.32, 1, 0, 0],
  hammer: [2.28, 1, -1, 0],
  conductor: [1.12, 0.8, 0, -1],
  shrapnel: [1, 1, -1, 0],
  thruster: [1.06, 1, 0, 0],
};

const material = new T.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  side: T.DoubleSide,
  forceSinglePass: true,
  uniforms: {
    uDeep: { value: new T.Color(0x0a5a8c) },
    uBody: { value: new T.Color(0x3cc8ee) },
    uFoam: { value: new T.Color(0xf0fdff) },
    uGloss: { value: 0.92 },
  },
  vertexShader: `
    attribute vec4 mouth, tip, stream, style, coil;
    attribute vec4 waist;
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
    vec2 bend(float d) {
      float r=orbit(d);
      float angle=d*${ROTOR.pitch}-coil.z;
      return vec2(r*cos(angle),min(.35,r)*sin(angle));
    }
    void main(){
      float t=uv.x, theta=uv.y*6.2831853;
      float flow=stream.z;
      vDrive=stream.w;
      vec3 delta=tip.xyz-mouth.xyz;
      vec3 center=mix(mouth.xyz,tip.xyz,t);
      float distance=mix(stream.x,stream.y,t);
      float along=distance*waist.w;
      float spiral=along*26.-flow*19.;
      vCoil=0.;
      if (coil.w>0.) {
        // The chord endpoints are authoritative, including partial ticks against walls.
        // Add only the curvature between them, never a new beam from the current aim.
        vec2 a=bend(stream.x), b=bend(stream.y);
        vec2 offset=bend(distance)-mix(a,b,t);
        vec2 across=vec2(-coil.y,coil.x);
        center.xz+=across*offset.x;
        center.y+=offset.y;
        vec2 slope=(bend(distance+.01)-bend(distance-.01))*50.*(stream.y-stream.x)-(b-a);
        delta.xz+=across*slope.x;
        delta.y+=slope.y;
        vCoil=1.+sin(distance*${ROTOR.pitch}-coil.z)*.72;
      }
      vec3 axis=normalize(delta);
      vec3 side=normalize(vec3(-axis.z,0.,axis.x));
      vec3 crown=cross(side,axis);
      vNormal=cos(theta)*side+sin(theta)*crown;
      float width=style.x*mouth.w*(.065+.068*along+.044*along*along);
      width*=1.+.085*sin(spiral+theta*2.)+.07*sin(spiral*1.6-theta*3.);
      if (vDrive>.5) {
        // Straight, tightly tapered propulsion cone; small compression cells instead of hose curl.
        float cell=sin(t*22.-flow*15.);
        width=mouth.w*(.115+.025*sin(t*3.14))*(1.-pow(t,1.3))*(1.+.055*cell);
      }
      if(style.z<0.) {
        // Close both ends of a single slug, swelling as it travels toward the clipped tip.
        float u=2.*uv.x-1.;
        float cap=sqrt(max(0.,1.-u*u*u*u*u*u));
        width=mouth.w*style.x*mix(.08,.14,along)*cap;
        vNormal=normalize(vNormal*cap+axis*u);
      }
      vWorld=center+width*(cos(theta)*side/style.y+sin(theta)*crown*style.y);
      vJet=vec2(along,uv.y);
      vTint=vec3(flow,tip.w,style.w);
      gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);
    }`,
  fragmentShader: `
    uniform vec3 uDeep, uBody, uFoam;
    uniform float uGloss;
    varying vec3 vNormal,vWorld,vTint;
    varying vec2 vJet;
    varying float vDrive;
    varying float vCoil;
    void main(){
      vec3 eye=normalize(cameraPosition-vWorld);
      vec3 n=normalize(vNormal);
      float ndv=abs(dot(eye,n));
      float rim=pow(1.-ndv,2.2);
      float flow=vTint.x;
      float along=vJet.x;
      float ang=vJet.y*6.2831853;
      // Travelling ripples and broken foam bands along the jet.
      float ripple=sin(along*23.-flow*17.+sin(ang*2.+flow*2.3)*1.3);
      float chop=sin(along*41.-flow*29.+ang*3.+sin(along*7.-flow*5.));
      float foam=smoothstep(.42,.92,ripple*.55+chop*.35+.16*rim);
      float streak=smoothstep(.55,.95,sin(ang*5.+along*11.-flow*9.)*.5+.5)*(.3+.7*foam);
      float flash=pow(max(0.,dot(n,normalize(vec3(-.25,.84,.48)+eye))),12.)*uGloss;
      vec3 water=mix(uDeep,uBody,clamp(.22+ndv*.68+.12*ripple,0.,1.));
      vec3 color=mix(water,uFoam,clamp(foam*.66+flash*.88+streak*.52+rim*.16,0.,1.));
      float edge=smoothstep(.02,.3,ndv);
      float alpha=vTint.y*(.42+ndv*.34+foam*.24+rim*.14)*mix(.58,1.,edge);
      if (vCoil>0.) {
        vec3 spiral=mix(uDeep,uBody,clamp(.34+vCoil*.28+ndv*.26,0.,1.));
        color=mix(color,spiral,.58-.3*vCoil);
        color+=uFoam*(.12*vCoil+flash*.34);
        color*=mix(vec3(.36,.58,.88),vec3(1.),smoothstep(.3,1.35,vCoil));
        alpha*=.92+.12*vCoil;
      } else if (vTint.z<0.) {
        // Two bright shoulders on one water column. Only real hits draw electrical links.
        float rail=smoothstep(.36,.85,abs(cos(ang)));
        color=mix(color*vec3(.42,.62,1.),mix(uBody,uFoam,.55),rail);
      }
      gl_FragColor=vec4(color,clamp(alpha,0.,.97));
      if (vDrive>.5) {
        float t=vJet.x;
        float center=pow(abs(dot(eye,n)),1.6);
        float cell=.15*sin(t*22.-vTint.x*15.);
        float core=smoothstep(.22,.62,center-.42*t+cell);
        vec3 plume=mix(vec3(.012,.33,1.),vec3(.11,.9,1.),center);
        if (vTint.z>.5) plume=mix(vec3(.006,.62,.34),vec3(.26,1.,.8),center);
        vec3 gloss=mix(plume,mix(uBody,uFoam,.72),core*.55);
        gl_FragColor=vec4(gloss,vTint.y*(1.-smoothstep(.72,1.,t)));
      }
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

const attr = (size: number) =>
  new T.InstancedBufferAttribute(new Float32Array(CAP * size), size).setUsage(T.DynamicDrawUsage);

/** Rebuilt from the simulation each frame; no independent front, tail or release clock. */
export class WaterStreamBank {
  private readonly geo = new T.InstancedBufferGeometry();
  private readonly mouths = attr(4);
  private readonly tips = attr(4);
  private readonly streams = attr(4);
  private readonly styles = attr(4);
  private readonly coils = attr(4);
  private readonly waists = attr(4);
  private readonly mount = new T.Vector3();
  private readonly previous = new Int16Array(8);
  private count = 0;
  private flow = 0;
  readonly mesh = new T.Mesh(this.geo, material);

  constructor() {
    this.geo.setIndex(tube.index);
    for (const key of ['position', 'uv']) this.geo.setAttribute(key, tube.getAttribute(key));
    this.geo.setAttribute('mouth', this.mouths);
    this.geo.setAttribute('tip', this.tips);
    this.geo.setAttribute('stream', this.streams);
    this.geo.setAttribute('style', this.styles);
    this.geo.setAttribute('coil', this.coils);
    this.geo.setAttribute('waist', this.waists);
    this.mesh.name = 'Traveling water';
    this.mesh.renderOrder = 6;
    this.mesh.frustumCulled = false;
    this.clear();
  }

  begin(dt: number, reduced: boolean) {
    this.count = 0;
    this.previous.fill(-1);
    if (!reduced) this.flow = (this.flow + dt) % 1024;
  }

  fixed(from: T.Vector3, to: Point, drive: boolean, width: number, alpha: number, boosted = false) {
    if (from.x === to.x && from.z === to.z) return;
    const n = this.count++;
    this.mouths.setXYZW(n, from.x, from.y, from.z, width);
    this.tips.setXYZW(n, to.x, drive ? from.y - 0.145 : 0.095, to.z, alpha);
    this.streams.setXYZW(n, 0, 1, this.flow, Number(drive));
    this.styles.setXYZW(n, ...(drive ? profiles.thruster : profiles.narrow));
    if (boosted) this.styles.setW(n, 1);
    this.coils.setW(n, 0);
    this.waists.setW(n, 1);
  }

  packet(p: FlightPose) {
    const { from, ux, uz, lane, travel, strands } = p;
    const source = p.source as BaseNozzleId | 'shrapnel';
    const depth = (p.x - from.x) * ux + (p.z - from.z) * uz;
    if (depth < 0.0001) return;
    const start = Math.max(0, travel - depth);
    const n = this.count++;
    const width = source === 'rotary' && strands > 2 ? (2 / strands) ** 0.8 : 1;
    this.mouths.setXYZW(n, from.x, p.fromY, from.z, width);
    this.tips.setXYZW(n, p.x, p.height, p.z, 0.96);
    this.styles.setXYZW(n, ...profiles[source]);
    this.streams.setXYZW(n, start, travel, this.flow + lane * 0.67, 0);
    const waist = p.waist;
    this.waists.setXYZW(n, waist?.inner ?? 1, waist?.outer ?? 1, waist?.blend ?? 0, 1 / p.range);
    this.coils.setXYZW(n, ux, uz, p.phase ?? 0, source === 'rotary' ? (p.scale ?? 1) : 0);

    if (p.reflected || source === 'shrapnel') return;
    if (start < 0.001) {
      const variant = strands === 8 ? 'octo' : strands === 4 ? 'quad' : 'standard';
      const mount = outletOffset(this.mount, source, variant, lane, ux, uz);
      const fit = Math.min(1, depth * 0.74);
      this.mouths.setXYZW(n, from.x + fit * mount.x, mount.y, from.z + fit * mount.z, width);
    }
    if (source !== 'hammer') this.join(n, p);
  }

  private join(n: number, p: FlightPose) {
    // Close only seams between consecutive packets of the same emission. A turn,
    // missed tick or switch must not stretch old water across the new trajectory.
    const i = this.previous[p.lane];
    this.previous[p.lane] = n;
    if (i < 0 || this.styles.getX(i) !== this.styles.getX(n)) return;
    if (Math.abs(this.streams.getX(i) - p.travel) > 0.001) return;
    if (this.coils.getX(i) * p.ux + this.coils.getY(i) * p.uz < 0.998) return;
    const dx = this.mouths.getX(i) - p.x;
    const dz = this.mouths.getZ(i) - p.z;
    const gap = p.source === 'rotary' ? 0.95 : 0.38;
    if (dx * dx + dz * dz > gap * gap) return;
    this.mouths.setXYZ(i, p.x, p.height, p.z);
  }

  draw() {
    this.geo.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    if (!this.count) return;
    this.mouths.needsUpdate = this.tips.needsUpdate = this.streams.needsUpdate = true;
    this.styles.needsUpdate = this.coils.needsUpdate = this.waists.needsUpdate = true;
  }

  clear() {
    this.flow = this.count = 0;
    this.draw();
  }
}
