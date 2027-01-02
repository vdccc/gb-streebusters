import * as T from 'three';

/** Shared clock so every cast material flows together. */
export const waterTime = { value: 0 };

const VERTEX = `
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vTint;
varying vec3 vLocal;

void main() {
  vec3 local = position;
  mat4 placement = mat4(1.0);
  #ifdef USE_INSTANCING
    placement = instanceMatrix;
  #endif
  vec4 p = placement * vec4(local, 1.0);
  vWorld = (modelMatrix * p).xyz;
  vNormal = normalize(mat3(modelMatrix) * (mat3(placement) * normal));
  #ifdef USE_INSTANCING_COLOR
    vTint = instanceColor;
  #else
    vTint = vec3(0.30, 0.78, 0.96);
  #endif
  vLocal = local;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

const FRAGMENT = `
uniform float time;
uniform float opacity;
uniform float froth;
uniform float soap;
uniform float rich;
uniform float accent;
uniform vec3 accentColor;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vTint;
varying vec3 vLocal;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

void main() {
  vec3 eye = normalize(cameraPosition - vWorld);
  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n = -n;
  float facing = clamp(dot(eye, n), 0.0, 1.0);
  float fres = pow(1.0 - facing, 2.2);
  vec3 lightDir = normalize(vec3(-0.35, 0.85, 0.42));
  vec3 halfDir = normalize(lightDir + eye);
  float spec = pow(max(dot(n, halfDir), 0.0), 34.0);
  float sheen = pow(max(dot(n, halfDir), 0.0), 5.0);

  float flow = sin(vWorld.x * 4.7 + vWorld.z * 3.9 + vLocal.y * 7.0 + time * 2.3)
    + sin(vWorld.z * 6.3 - vWorld.x * 2.1 - vLocal.x * 5.0 + time * 1.4);
  float ripple = 0.5 + 0.25 * flow;
  float grain = noise(vWorld.xz * 3.6 + vec2(time * 0.28, -time * 0.19));
  float foam = smoothstep(0.58, 0.94, grain * 0.8 + ripple * 0.24 + fres * 0.32);
  foam *= froth;

  vec3 deep = vTint * mix(vec3(0.42, 0.68, 0.86), vec3(0.10, 0.42, 0.88), rich);
  vec3 wash = mix(vTint, mix(vec3(0.78, 0.97, 1.0), vec3(0.42, 0.88, 1.0), rich), mix(0.68, 0.40, rich));
  float bodyMix = clamp(0.22 + fres * 0.52 + sheen * 0.38 + ripple * 0.12, 0.0, 1.0) * mix(1.0, 0.78, rich);
  vec3 color = mix(deep, wash, bodyMix);
  color += mix(vec3(0.35, 0.55, 0.60), vec3(0.32, 0.75, 1.0), rich) * sheen * sheen * mix(0.35, 0.5, rich);
  color += vec3(0.10, 0.30, 0.45) * rich * fres * fres;
  color = mix(color, vec3(0.92, 0.995, 1.0), foam * 0.72);

  if (accent > 0.0) {
    float pulse = 0.82 + 0.18 * sin(time * 5.2 + vWorld.y * 4.0 + vWorld.x * 1.7);
    float rim = pow(1.0 - facing, 1.9);
    float tip = smoothstep(0.04, 0.44, vLocal.y);
    float outer = smoothstep(0.31, 0.48, length(vLocal));
    float spark = pow(max(dot(n, halfDir), 0.0), 12.0);
    float lit = clamp(rim * 0.9 + max(tip, outer) * 0.55 + spark * 0.55, 0.0, 1.0);
    lit *= accent * pulse;
    color = mix(color, accentColor, clamp(lit * 0.55, 0.0, 0.8));
    color += accentColor * lit * 0.55;
  }

  float alpha = opacity * (0.64 + fres * 0.46) + spec * 0.65 + foam * 0.34;
  if (soap > 0.5) {
    vec3 irid = 0.5 + 0.5 * cos(
      6.2831 * (fres * 1.15 + vWorld.x * 0.16 + vWorld.z * 0.13 + time * 0.045 + vec3(0.0, 0.33, 0.67))
    );
    vec3 film = mix(vTint, irid, 0.55);
    color = mix(mix(vTint * 0.72, vec3(0.86, 0.99, 1.0), fres * 0.85), film, 0.38);
    color += vec3(1.0) * spec * 0.9;
    float band = 0.5 + 0.5 * sin(fres * 14.0 - time * 1.2 + vLocal.y * 3.0);
    alpha = opacity * (0.12 + fres * 0.78 + spec * 0.9 + band * fres * 0.18);
  }

  gl_FragColor = vec4(color, clamp(alpha, 0.0, 0.98));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export type WaterStyle = {
  opacity?: number;
  froth?: number;
  soap?: number;
  rich?: number;
  accent?: number;
  accentColor?: number;
  depthWrite?: boolean;
};

/** One transparent, lit water shader for every cast body (instancing safe). */
export function waterMaterial(style: WaterStyle = {}) {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: style.depthWrite ?? false,
    side: T.DoubleSide,
    uniforms: {
      time: waterTime,
      opacity: { value: style.opacity ?? 0.88 },
      froth: { value: style.froth ?? 0.32 },
      soap: { value: style.soap ?? 0 },
      rich: { value: style.rich ?? 0 },
      accent: { value: style.accent ?? 0 },
      accentColor: { value: new T.Color(style.accentColor ?? 0x9fe8ff) },
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
  });
}

export const waterMat = waterMaterial({ opacity: 0.88, froth: 0.28 });
export const crosscutMat = waterMaterial({
  opacity: 0.88,
  froth: 0.28,
  accent: 1,
  accentColor: 0x4ad6ff,
});
export const groundWaterMat = waterMaterial({ opacity: 0.34, froth: 0.06 });
export const foamBubbleMat = waterMaterial({ opacity: 0.82, froth: 0.22 });
export const foamShellMat = waterMaterial({ opacity: 0.62, froth: 0.18, soap: 1 });
export const soapMat = waterMaterial({ opacity: 0.9, froth: 0.12, soap: 1 });
export const attachedMat = waterMaterial({ opacity: 0.92, froth: 0.3 });

function lathe(points: readonly (readonly [number, number])[], segments = 14) {
  const geometry = new T.LatheGeometry(
    points.map(([radius, y]) => new T.Vector2(radius, y)),
    segments,
  );
  geometry.computeVertexNormals();
  return geometry;
}

const SPIKE: readonly (readonly [number, number])[] = [
  [0, -0.5],
  [0.34, -0.5],
  [0.48, -0.44],
  [0.5, -0.32],
  [0.42, -0.12],
  [0.29, 0.12],
  [0.14, 0.34],
  [0, 0.5],
];

const DOUBLE_SPIKE: readonly (readonly [number, number])[] = [
  [0, -0.5],
  [0.12, -0.38],
  [0.28, -0.22],
  [0.42, -0.08],
  [0.5, 0],
  [0.42, 0.08],
  [0.28, 0.22],
  [0.12, 0.38],
  [0, 0.5],
];

const STREAM: readonly (readonly [number, number])[] = [
  [0, -0.5],
  [0.22, -0.48],
  [0.4, -0.42],
  [0.5, -0.28],
  [0.46, -0.08],
  [0.5, 0.14],
  [0.42, 0.34],
  [0.26, 0.46],
  [0, 0.5],
];

const COLUMN: readonly (readonly [number, number])[] = [
  [0, -0.5],
  [0.5, -0.48],
  [0.46, -0.3],
  [0.5, 0.05],
  [0.44, 0.32],
  [0.28, 0.46],
  [0, 0.5],
];

function combine(parts: readonly (readonly [T.BufferGeometry, T.Matrix4])[]) {
  let vertices = 0;
  let indices = 0;
  const prepared = parts.map(([source, matrix]) => {
    const geometry = source.clone().applyMatrix4(matrix);
    const position = geometry.getAttribute('position');
    const index = geometry.getIndex();
    vertices += position.count;
    indices += index ? index.count : position.count;
    return { geometry, position, index };
  });
  const positions = new Float32Array(vertices * 3);
  const normals = new Float32Array(vertices * 3);
  const index = new Uint32Array(indices);
  let vertex = 0;
  let corner = 0;
  for (const part of prepared) {
    positions.set(part.position.array, vertex * 3);
    const normal = part.geometry.getAttribute('normal');
    if (normal) normals.set(normal.array, vertex * 3);
    if (part.index) {
      for (let i = 0; i < part.index.count; i++) index[corner++] = part.index.getX(i) + vertex;
    } else {
      for (let i = 0; i < part.position.count; i++) index[corner++] = i + vertex;
    }
    vertex += part.position.count;
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new T.BufferAttribute(normals, 3));
  geometry.setIndex(new T.BufferAttribute(index, 1));
  geometry.computeBoundingSphere();
  return geometry;
}

function fitSphere(geometry: T.BufferGeometry, radius = 0.5) {
  const position = geometry.getAttribute('position') as T.BufferAttribute;
  let max = 0;
  for (let i = 0; i < position.count; i++) {
    const d = Math.hypot(position.getX(i), position.getY(i), position.getZ(i));
    if (d > max) max = d;
  }
  if (max > 0) geometry.scale(radius / max, radius / max, radius / max);
  geometry.computeBoundingSphere();
  return geometry;
}

function fitWheel(geometry: T.BufferGeometry) {
  const position = geometry.getAttribute('position') as T.BufferAttribute;
  let max = 0;
  for (let i = 0; i < position.count; i++) {
    const d = Math.hypot(position.getX(i), position.getY(i));
    if (d > max) max = d;
  }
  if (max > 0) {
    const k = 0.5 / max;
    geometry.scale(k, k, k);
  }
  geometry.computeBoundingSphere();
  return geometry;
}

function arc() {
  const rows = 12;
  const sides = 7;
  const positions: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const taper = Math.max(0.08, Math.pow(Math.sin(Math.PI * t), 0.55));
    const center = 4 * t * (1 - t);
    for (let j = 0; j < sides; j++) {
      const angle = (j / sides) * Math.PI * 2;
      positions.push(Math.cos(angle) * 0.5 * taper, center + Math.sin(angle) * 0.055 * taper, t);
    }
  }
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < sides; j++) {
      const a = i * sides + j;
      const b = i * sides + ((j + 1) % sides);
      const c = (i + 1) * sides + j;
      const d = (i + 1) * sides + ((j + 1) % sides);
      index.push(a, c, b, b, c, d);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

function wheel() {
  const tire = new T.TorusGeometry(0.32, 0.18, 12, 40);
  const position = tire.getAttribute('position') as T.BufferAttribute;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const angle = Math.atan2(y, x);
    const tread = 1 + 0.038 * Math.cos(angle * 12) + 0.012 * Math.cos(angle * 24);
    position.setXYZ(i, x * tread, y * tread, z);
  }
  tire.computeVertexNormals();
  const parts: [T.BufferGeometry, T.Matrix4][] = [[tire, new T.Matrix4()]];
  const up = new T.Vector3(0, 1, 0);
  const toward = new T.Quaternion().setFromUnitVectors(up, new T.Vector3(1, 0, 0));
  const spin = new T.Quaternion();
  const radial = new T.Quaternion();
  const placement = new T.Quaternion();
  const scale = new T.Vector3(1, 1, 1);
  for (let spoke = 0; spoke < 5; spoke++) {
    radial.setFromAxisAngle(new T.Vector3(0, 0, 1), (spoke * Math.PI * 2) / 5);
    placement.copy(radial).multiply(toward);
    spin.setFromAxisAngle(new T.Vector3(0, 0, 1), (spoke * Math.PI * 2) / 5);
    const center = new T.Vector3(0.21, 0, 0).applyQuaternion(spin);
    const matrix = new T.Matrix4().compose(center, placement, scale);
    parts.push([new T.CylinderGeometry(0.04, 0.055, 0.3, 7), matrix]);
  }
  parts.push([new T.SphereGeometry(0.1, 12, 9), new T.Matrix4()]);
  return fitWheel(combine(parts));
}

function spikyBall() {
  const parts: [T.BufferGeometry, T.Matrix4][] = [[new T.SphereGeometry(0.3, 16, 12), new T.Matrix4()]];
  const up = new T.Vector3(0, 1, 0);
  const count = 16;
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count;
    const ring = Math.sqrt(Math.max(0, 1 - y * y));
    const angle = i * 2.399963;
    const direction = new T.Vector3(Math.cos(angle) * ring, y, Math.sin(angle) * ring);
    const cone = new T.ConeGeometry(0.085 + 0.018 * (i % 2), 0.32, 7);
    const rotation = new T.Quaternion().setFromUnitVectors(up, direction);
    const at = direction.clone().multiplyScalar(0.35);
    const matrix = new T.Matrix4().compose(at, rotation, new T.Vector3(1, 1, 1));
    parts.push([cone, matrix]);
  }
  return fitSphere(combine(parts));
}

export const ballGeometry = new T.SphereGeometry(0.5, 16, 12);
export const shellGeometry = new T.SphereGeometry(0.5, 24, 16);
export const spikeGeometry = lathe(SPIKE, 12);
export const doubleSpikeGeometry = lathe(DOUBLE_SPIKE, 12);
export const streamGeometry = lathe(STREAM, 14).rotateX(Math.PI / 2);
export const columnGeometry = lathe(COLUMN, 14);
export const ringGeometry = new T.TorusGeometry(0.44, 0.06, 8, 36).rotateX(Math.PI / 2);
export const thinRingGeometry = new T.TorusGeometry(0.47, 0.03, 6, 40).rotateX(Math.PI / 2);
export const torusGeometry = new T.TorusGeometry(0.36, 0.14, 12, 40).rotateX(Math.PI / 2);
export const discGeometry = new T.CircleGeometry(0.5, 24).rotateX(-Math.PI / 2);
export const arcGeometry = arc();
export const wheelGeometry = wheel();
export const spikyBallGeometry = spikyBall();

export const FOAM_TONES = [0xb8f2ff, 0x8fe6ff, 0xd9fbff, 0x6fd8fa, 0xe8fdff, 0x9fe8ff] as const;
