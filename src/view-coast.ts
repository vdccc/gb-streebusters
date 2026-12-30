import * as T from 'three';
import type { District, DistrictMap } from './model';
import { districtRadius, rimRadius } from './island';
import { palettes } from './view-architecture';
import { ink, noise, paper, rust, sculpt, type Sculpt, shade } from './view-craft';

const N = 112;
const TAU = Math.PI * 2;
type Band = readonly [offset: number, y: number, color: number];

/** One indexed strip mesh per material, independent of playable tile count. */
export function bands(rings: Band[], material: T.Material, district: District) {
  const pos: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  const color = new T.Color();
  for (const [k, [offset, y, hex]] of rings.entries()) {
    for (let j = 0; j < N; j++) {
      const angle = (j * TAU) / N;
      const r = Math.max(0, rimRadius(angle, district) + offset);
      pos.push(r * Math.cos(angle), y, r * Math.sin(angle));
      color.setHex(hex).multiplyScalar(0.94 + 0.06 * noise(j, k, 24));
      colors.push(color.r, color.g, color.b);
      if (k === 0) continue;
      const a = (k - 1) * N + j,
        b = (k - 1) * N + ((j + 1) % N);
      indices.push(a, b, a + N, b, b + N, a + N);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return new T.Mesh(geo, material);
}

const beachMaterial = new T.MeshLambertMaterial({ vertexColors: true });

const waterColors = {
  croatia: [0x81e6e2, 0x0baca4, 0x1686ac],
  europe: [0x849fca, 0x586eac, 0x454985],
  canada: [0x9acdee, 0x4986a2, 0x235975],
  lockworks: [0x9be1cf, 0x237f76, 0x164653],
  exchange: [0xddb097, 0x86616e, 0x352d4f],
  spillway: [0x91e4f6, 0x267d97, 0x11375b],
};

/** Leave each radial arrival lane open all the way to the horizon. */
function offshore(p: Sculpt, district: District) {
  const { rim, shutter, sign, foliage } = palettes[district];
  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) * (TAU / 8);
    const r = rimRadius(a, district) + 10 + 3 * noise(i, 2);
    const x = r * Math.cos(a);
    const z = r * Math.sin(a);
    const yaw = -a - Math.PI / 2;
    if (district === 'europe') {
      p.part('box', x, -0.3, z, 10, 0.74, 3.2, rim, 0, yaw);
      for (const side of [-1, 1]) {
        const u = x + side * 2.8 * Math.cos(yaw);
        const v = z - side * 2.8 * Math.sin(yaw);
        p.part('box', u, 1.65, v, 0.38, 3.3, 1.4, shutter, 0, yaw);
        p.part('box', u, 0.8, v, 0.41, 0.34, 1.43, sign, 0, yaw);
      }
      p.part('box', x, 3.34, z, 8, 0.46, 1.4, shutter, 0, yaw);
      p.part('box', x, 2.18, z, 0.09, 2, 0.09, ink, 0, yaw);
      p.part('box', x, 0.95, z, 3.5, 1.36, 1.7, 0x944c87, 0, yaw);
      continue;
    }

    const ice = district === 'canada';
    p.part('rock', x, -0.46, z, 10, 3.6, 5, rim, 0, yaw);
    p.part('rock', x, 0.36, z, 9.4, 2.5, 4.8, ice ? 0xdef2ff : 0x239675, 0, yaw);
    for (let j = -2; j <= 2; j++) {
      const u = x + j * 1.42 * Math.cos(yaw);
      const v = z - j * 1.42 * Math.sin(yaw);
      const size = 1.1 + noise(i, j) * 1.3;
      const leaf = foliage[(j + 2) % foliage.length];
      if (ice) {
        p.part('bevel', u, 1.32, v, 1.36, size, 1.36, leaf);
        p.part('bevel', u, 1.32 + size * 0.62, v, 0.79, size * 0.7, 0.79, 0x15665e);
        p.part('bevel', u, 1.32 + size, v, 0.42, 0.21, 0.42, 0xdef2ff);
      } else {
        p.part('rock', u, 1.5, v, 1.5, size, 1.45, leaf);
      }
    }
    if (ice) p.part('bevel', x * 0.89, -0.46, z * 0.89, 6, 0.46, 3.5, 0xdef2ff, 0, yaw);
  }
}

/** Non-interactive surf runs on a single uniform; no textures, particles or per-wave draw calls. */
export class IslandCoast {
  readonly group = new T.Group();
  private readonly time = { value: 0 };
  private readonly seaMaterial = new T.MeshBasicMaterial({ vertexColors: true });
  private readonly beach;
  private readonly sea;
  private readonly headlands;

  constructor(district: District) {
    const radius = districtRadius(district);
    const { stone, road, rim, backdrop } = palettes[district];
    const [shallows, shoal, channel] = waterColors[district];
    this.beach = bands(
      [
        [-radius - 1, -0.07, rim],
        [-4.42, -0.055, stone],
        [-4.3, 0.006, stone],
        [-4.16, 0.007, road],
        [-1.4, 0.007, road],
        [-1.28, 0.008, stone],
        [-0.48, 0.008, stone],
        [0.74, -0.075, stone],
        [1.32, -0.36, rim],
        [1.85, -0.65, rim],
      ],
      beachMaterial,
      district,
    );
    this.seaMaterial.customProgramCacheKey = () => 'island-surf';
    this.seaMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.uSurfClock = this.time;
      shader.uniforms.uRimRadius = { value: radius };
      shader.vertexShader =
        'varying vec2 vSea;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\n vSea = position.xz;',
        );
      shader.fragmentShader =
        'varying vec2 vSea; uniform float uSurfClock; uniform float uRimRadius;\n' +
        shader.fragmentShader.replace(
          '#include <color_fragment>',
          `#include <color_fragment>
         float a = atan(vSea.y,vSea.x);
         float edge = length(vSea) - (uRimRadius + .43*sin(3.*a+.58) + .26*cos(5.*a-.8));
         float crest = sin(edge*5.2 + uSurfClock*1.35 + .35*sin(a*22.+uSurfClock*.5));
         float shoal = smoothstep(.3,1.3,edge)*(1.-smoothstep(2.,5.,edge));
         float breaks = smoothstep(-.45,.35,sin(a*16.+edge)+.68*sin(a*41.-uSurfClock*.35));
         float foam = smoothstep(.72,.97,crest)*shoal*(.2+.63*breaks);
         float rip = sin(vSea.x*2.7 + vSea.y*5.8 + uSurfClock*1.07 + sin(vSea.y*1.7 - vSea.x*.5));
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.87,.98,1.), foam);
         diffuseColor.rgb += .023*smoothstep(.78,.97,rip)*smoothstep(1.7,4.,edge) * (.5+.5*sin(vSea.x*.78-vSea.y*.81+uSurfClock*.29)); `,
        );
    };
    this.sea = bands(
      [
        [0.36, -0.49, shallows],
        [2.4, -0.49, shoal],
        [5, -0.49, channel],
        [12, -0.49, backdrop],
        [260, -0.49, backdrop],
      ],
      this.seaMaterial,
      district,
    );
    this.headlands = sculpt((paint) => offshore(paint, district));
    this.group.add(this.sea, this.beach, this.headlands);
  }
  update(time: number, reduced: boolean, effects = 1) {
    this.time.value = reduced || effects < 0.5 ? 0 : time;
  }
  dispose() {
    this.sea.geometry.dispose();
    this.beach.geometry.dispose();
    this.headlands.geometry.dispose();
    this.seaMaterial.dispose();
  }
}

export function paintSeamarks(p: Sculpt, { district, berths }: DistrictMap) {
  const { trim, shutter, rim } = palettes[district];
  function inChannel(x: number, z: number) {
    for (const { lip, outward } of berths) {
      if (x * outward.x + z * outward.z < 0) continue;
      const across = (x - lip.x) * outward.z - (z - lip.z) * outward.x;
      if (Math.abs(across) < 3.3) return true;
    }
    return false;
  }

  const marks = districtRadius(district) * 2;
  for (let i = 0; i < marks; i++) {
    const a = (TAU * (i + 0.5)) / marks;
    const r = rimRadius(a, district) - 2.8;
    const x = r * Math.cos(a),
      z = r * Math.sin(a);
    if (inChannel(x, z)) continue;
    p.part('box', x, 0.014, z, 0.88, 0.008, 0.075, trim, 0, -a - Math.PI / 2);
  }
  // Low wooden benches along the promenade, all tangent to the sea.
  for (const a of [0.48, 1.17, 2.15, 2.82, 3.64, 4.13, 5.09, 5.76]) {
    const radius = rimRadius(a, district) - 0.86,
      x = radius * Math.cos(a),
      z = radius * Math.sin(a);
    if (inChannel(x, z)) continue;
    const yaw = -a - Math.PI / 2;
    const dx = Math.sin(a),
      dz = -Math.cos(a);
    p.part('box', x, 0.27, z, 1.14, 0.085, 0.29, shutter, 0, yaw);
    p.part(
      'box',
      x - Math.cos(a) * 0.12,
      0.43,
      z - Math.sin(a) * 0.12,
      1.14,
      0.16,
      0.063,
      shutter,
      0,
      yaw,
    );
    for (const k of [-0.38, 0.38])
      p.part('box', x + k * dx, 0.125, z + k * dz, 0.065, 0.25, 0.24, ink, 0, yaw);
  }
  // A red lantern tower stands on a detached skerry, clear of the playable beach.
  const a = (-3 * Math.PI) / 8,
    r = rimRadius(a, district) + 2.85,
    x = Math.cos(a) * r,
    z = Math.sin(a) * r;
  p.part('rock', x, -0.43, z, 2.9, 1.33, 2.4, rim, 0, 0.3);
  p.part('bevel', x, 0.28, z, 1.05, 0.64, 1.05, shutter);
  p.part('bevel', x, 0.95, z, 0.83, 0.97, 0.83, paper);
  p.part('bevel', x, 1.59, z, 0.72, 0.38, 0.72, rust);
  p.part('bevel', x, 1.96, z, 0.66, 0.52, 0.66, paper);
  p.part('tube', x, 2.26, z, 0.86, 0.09, 0.86, ink);
  p.part('tube', x, 2.49, z, 0.5, 0.42, 0.5, 0xffc867);
  p.part('bevel', x, 2.76, z, 0.78, 0.17, 0.78, rust);
  p.part('tube', x, 2.95, z, 0.05, 0.32, 0.05, ink);
  for (let i = 0; i < 34; i++) {
    const angle = (TAU * (i + noise(i, 5, 12) * 0.46)) / 34;
    const dist = rimRadius(angle, district) + 0.48 + noise(i, 3, 7) * 1.95;
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;
    if (inChannel(x, z)) continue;
    const s = 0.26 + noise(i, 5, 22) * 0.71;
    p.part(
      'rock',
      x,
      -0.36,
      z,
      s * 1.29,
      s * 0.66,
      s,
      shade(rim, 0.8 + noise(i, 3, 12) * 0.36),
      0,
      angle,
    );
  }
}
