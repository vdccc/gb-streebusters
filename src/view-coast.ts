import * as T from 'three';
import type { District } from './model';
import { districtRadius, shoreRadius } from './island';
import { ink, noise, paper, rust, Sculpt, shade } from './view-craft';

const N = 112;
const TAU = Math.PI * 2;
type Band = readonly [offset: number, y: number, color: number];

/** One indexed strip mesh per material, independent of playable tile count. */
function bands(rings: Band[], material: T.Material, district: District) {
  const pos: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  const color = new T.Color();
  for (const [k, [offset, y, hex]] of rings.entries()) {
    for (let j = 0; j < N; j++) {
      const angle = (j * TAU) / N;
      const r = Math.max(0, shoreRadius(angle, district) + offset);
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

/** Non-interactive surf runs on a single uniform; no textures, particles or per-wave draw calls. */
export class IslandCoast {
  readonly group = new T.Group();
  private readonly time = { value: 0 };
  private readonly seaMaterial = new T.MeshBasicMaterial({ vertexColors: true });
  private readonly beach;
  private readonly sea;

  constructor(district: District) {
    const radius = districtRadius(district);
    const winter = district === 'canada';
    this.beach = bands(
      [
        [-radius - 1, -0.07, 0x9c9b82],
        [-4.42, -0.055, winter ? 0xb5c4ba : 0xa5ad87],
        [-4.3, 0.006, winter ? 0x8eaaa8 : 0xb5a180],
        [-4.16, 0.007, winter ? 0x88a2aa : 0x647074],
        [-1.4, 0.007, winter ? 0x788f98 : 0x4c5f65],
        [-1.28, 0.008, winter ? 0xbdc9c4 : 0xe2cfa5],
        [-0.48, 0.008, winter ? 0xc3cbc3 : 0xe7d2a3],
        [0.74, -0.075, winter ? 0xbecac8 : 0xdcc89f],
        [1.32, -0.36, winter ? 0x9eb1ac : 0xc4b58a],
        [1.85, -0.65, winter ? 0x819d9c : 0x929e83],
      ],
      beachMaterial,
      district,
    );
    this.seaMaterial.customProgramCacheKey = () => `sea-${radius}`;
    this.seaMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.uSurfClock = this.time;
      shader.vertexShader =
        'varying vec2 vSea;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\n vSea = position.xz;',
        );
      shader.fragmentShader =
        'varying vec2 vSea; uniform float uSurfClock;\n' +
        shader.fragmentShader.replace(
          '#include <color_fragment>',
          `#include <color_fragment>
         float a = atan(vSea.y,vSea.x);
         float edge = length(vSea) - (${radius.toFixed(1)} + .43*sin(3.*a+.58) + .26*cos(5.*a-.8));
         float crest = sin(edge*5.2 + uSurfClock*1.35 + .35*sin(a*22.+uSurfClock*.5));
         float shoal = smoothstep(.3,1.3,edge)*(1.-smoothstep(2.,5.,edge));
         float breaks = smoothstep(-.45,.35,sin(a*16.+edge)+.68*sin(a*41.-uSurfClock*.35));
         float foam = smoothstep(.72,.97,crest)*shoal*(.2+.63*breaks);
         float rip = sin(vSea.x*2.7 + vSea.y*5.8 + uSurfClock*1.07 + sin(vSea.y*1.7 - vSea.x*.5));
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.72,.93,.9), foam);
         diffuseColor.rgb += .023*smoothstep(.78,.97,rip)*smoothstep(1.7,4.,edge) * (.5+.5*sin(vSea.x*.78-vSea.y*.81+uSurfClock*.29)); `,
        );
    };
    this.sea = bands(
      [
        [0.36, -0.49, winter ? 0x789b9b : 0x80b9ae],
        [2.4, -0.49, winter ? 0x68939b : 0x62a59f],
        [5.0, -0.49, winter ? 0x547e8d : 0x427e89],
        [12, -0.49, winter ? 0x456b7d : 0x365f74],
        [155, -0.49, winter ? 0x456b7d : 0x365f74],
      ],
      this.seaMaterial,
      district,
    );
    this.group.add(this.sea, this.beach);
  }
  update(time: number, reduced: boolean) {
    this.time.value = reduced ? 0 : time;
  }
  dispose() {
    this.sea.geometry.dispose();
    this.beach.geometry.dispose();
    this.seaMaterial.dispose();
  }
}

export function paintSeamarks(p: Sculpt, district: District) {
  const marks = districtRadius(district) * 2;
  for (let i = 0; i < marks; i++) {
    const a = (TAU * (i + 0.5)) / marks;
    const r = shoreRadius(a, district) - 2.8;
    const x = r * Math.cos(a),
      z = r * Math.sin(a);
    if (
      Math.min(Math.abs(x), Math.abs(z)) < 2.8 ||
      (district === 'europe' && z < -12 && Math.abs(x) < 15)
    )
      continue;
    p.part('box', x, 0.014, z, 0.88, 0.008, 0.075, 0xffdb94, 0, -a - Math.PI / 2);
  }
  // Low wooden benches along the promenade, all tangent to the sea.
  for (const a of [0.48, 1.17, 2.15, 2.82, 3.64, 4.13, 5.09, 5.76]) {
    const radius = shoreRadius(a, district) - 0.86,
      x = radius * Math.cos(a),
      z = radius * Math.sin(a);
    const yaw = -a - Math.PI / 2;
    const dx = Math.sin(a),
      dz = -Math.cos(a);
    p.part('box', x, 0.27, z, 1.14, 0.085, 0.29, 0x966d50, 0, yaw);
    p.part(
      'box',
      x - Math.cos(a) * 0.12,
      0.43,
      z - Math.sin(a) * 0.12,
      1.14,
      0.16,
      0.063,
      0xaf8059,
      0,
      yaw,
    );
    for (const k of [-0.38, 0.38])
      p.part('box', x + k * dx, 0.125, z + k * dz, 0.065, 0.25, 0.24, ink, 0, yaw);
  }
  // A red lantern tower stands on a detached skerry, clear of the playable beach.
  const a = -0.81,
    r = shoreRadius(a, district) + 2.85,
    x = Math.cos(a) * r,
    z = Math.sin(a) * r;
  p.part('rock', x, -0.43, z, 2.9, 1.33, 2.4, 0x7d8174, 0, 0.3);
  p.part('bevel', x, 0.28, z, 1.05, 0.64, 1.05, 0x958877);
  p.part('bevel', x, 0.95, z, 0.83, 0.97, 0.83, paper);
  p.part('bevel', x, 1.59, z, 0.72, 0.38, 0.72, rust);
  p.part('bevel', x, 1.96, z, 0.66, 0.52, 0.66, paper);
  p.part('tube', x, 2.26, z, 0.86, 0.09, 0.86, ink);
  p.part('tube', x, 2.49, z, 0.5, 0.42, 0.5, 0xffc867);
  p.part('bevel', x, 2.76, z, 0.78, 0.17, 0.78, rust);
  p.part('tube', x, 2.95, z, 0.05, 0.32, 0.05, ink);
  for (let i = 0; i < 34; i++) {
    const angle = (TAU * (i + noise(i, 5, 12) * 0.46)) / 34;
    const dist = shoreRadius(angle, district) + 0.48 + noise(i, 3, 7) * 1.95;
    if (
      (Math.cos(angle) > 0 && Math.abs(Math.sin(angle) * dist + 0.5) < 3.3) ||
      (Math.sin(angle) > 0 && Math.abs(Math.cos(angle) * dist - 0.5) < 3.3)
    )
      continue;
    const s = 0.26 + noise(i, 5, 22) * 0.71;
    p.part(
      'rock',
      Math.cos(angle) * dist,
      -0.36,
      Math.sin(angle) * dist,
      s * 1.29,
      s * 0.66,
      s,
      shade(0x91998a, 0.8 + noise(i, 3, 12) * 0.36),
      0,
      angle,
    );
  }
}
