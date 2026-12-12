import * as T from 'three';

function ridge() {
  const vertices = [
    [-0.5, 0, -0.5],
    [0.5, 0, -0.5],
    [0.5, 0, 0.5],
    [-0.5, 0, 0.5],
    [0, 1, -0.5],
    [0, 1, 0.5],
  ];
  const faces = [0, 4, 1, 3, 2, 5, 0, 3, 5, 0, 5, 4, 4, 5, 2, 4, 2, 1, 0, 1, 2, 0, 2, 3];
  const geometry = new T.BufferGeometry();
  geometry.setAttribute(
    'position',
    new T.Float32BufferAttribute(
      faces.flatMap((i) => vertices[i]),
      3,
    ),
  );
  geometry.computeVertexNormals();
  return geometry;
}

/** A pointed armor shell: broad at the shoulders, with a forged bevel and a swept nose. */
function armor() {
  const outline = [
    [-0.36, -0.5],
    [-0.5, -0.23],
    [-0.35, 0.21],
    [0, 0.5],
    [0.35, 0.21],
    [0.5, -0.23],
    [0.36, -0.5],
  ];
  const rings = [
    { y: -0.5, xScale: 0.88, zScale: 0.9, sweep: 0 },
    { y: -0.18, xScale: 1, zScale: 1, sweep: 0 },
    { y: 0.5, xScale: 0.79, zScale: 0.84, sweep: -0.06 },
  ];
  const vertices = rings.flatMap(({ y, xScale, zScale, sweep }) =>
    outline.map(([x, z]) => [x * xScale, y, z * zScale + sweep]),
  );
  const count = outline.length;
  const faces: number[] = [];
  for (let ring = 0; ring < rings.length - 1; ring++) {
    for (let i = 0; i < count; i++) {
      const lower = ring * count;
      const next = (i + 1) % count;
      faces.push(lower + i, lower + next, lower + count + next);
      faces.push(lower + i, lower + count + next, lower + count + i);
    }
  }
  const top = (rings.length - 1) * count;
  for (let i = 1; i < count - 1; i++) {
    faces.push(0, i + 1, i);
    faces.push(top, top + i, top + i + 1);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute(
    'position',
    new T.Float32BufferAttribute(
      faces.flatMap((i) => vertices[i]),
      3,
    ),
  );
  geometry.computeVertexNormals();
  return geometry;
}

const shapes = {
  box: new T.BoxGeometry(1, 1, 1),
  ball: new T.SphereGeometry(0.5, 10, 6),
  rock: new T.IcosahedronGeometry(0.63, 0),
  bevel: new T.CylinderGeometry(0.42, 0.5, 1, 8, 1, false, Math.PI / 8),
  tube: new T.CylinderGeometry(0.5, 0.5, 1, 12),
  ridge: ridge(),
  armor: armor(),
};

type Shape = keyof typeof shapes;
const PAINT = new T.MeshLambertMaterial({ vertexColors: true, flatShading: true });
const colors = new Map<number, T.Color>();

export const ink = 0x223b40;
export const paper = 0xf6eacf;
export const blue = 0x1762a1;
export const water = 0x4cd5fa;
export const gold = 0xf4bc53;
export const rust = 0xa94538;
export const clay = 0xc36d51;

function tint(hex: number) {
  let color = colors.get(hex);
  if (!color) {
    color = new T.Color(hex);
    colors.set(hex, color);
  }
  return color;
}

export function shade(hex: number, factor: number) {
  const rgb = (shift: number) => Math.min(255, Math.round(((hex >> shift) & 255) * factor));
  return (rgb(16) << 16) | (rgb(8) << 8) | rgb(0);
}

export function noise(x: number, z: number, salt = 0) {
  let seed = Math.imul(Math.round(x * 16), 0x45d9f3b) ^ Math.imul(Math.round(z * 16), 0x297a2d39);
  seed ^= Math.imul(salt, 0x27d4eb2d);
  seed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
  return ((seed ^ (seed >>> 16)) >>> 0) / 4294967296;
}

/** A paint batch is one owned mesh with flat, per-part colors. */
export type SculptMesh = T.Mesh<T.BufferGeometry, T.MeshLambertMaterial>;

export class Sculpt {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly colors: number[] = [];
  private readonly indices: number[] = [];
  private readonly uvs: number[] = [];
  constructor(
    private readonly material = PAINT,
    private readonly whiteUV?: readonly [number, number],
  ) {}
  private readonly transform = new T.Object3D();
  private readonly normalMatrix = new T.Matrix3();
  private readonly vertex = new T.Vector3();

  part(
    shape: Shape,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ) {
    const geometry = shapes[shape];
    const source = geometry.getAttribute('position');
    const normals = geometry.getAttribute('normal');
    const index = geometry.getIndex();
    const shade = tint(color);
    const transform = this.transform;
    transform.position.set(x, y, z);
    transform.scale.set(w, h, d);
    transform.rotation.set(rx, ry, rz);
    transform.updateMatrix();
    this.normalMatrix.getNormalMatrix(transform.matrix);

    const base = this.positions.length / 3;
    for (let i = 0; i < source.count; i++) {
      this.vertex.fromBufferAttribute(source, i).applyMatrix4(transform.matrix);
      this.positions.push(this.vertex.x, this.vertex.y, this.vertex.z);
      this.vertex.fromBufferAttribute(normals, i).applyNormalMatrix(this.normalMatrix);
      this.normals.push(this.vertex.x, this.vertex.y, this.vertex.z);
      // Subtle cool bounce at the foot of vertical faces gives the painted models
      // weight without a light, depth texture or screen-space AO pass.
      const foot = Math.max(0, -source.getY(i)) * (1 - Math.abs(this.vertex.y));
      this.colors.push(
        shade.r * (1 - foot * 0.28),
        shade.g * (1 - foot * 0.22),
        shade.b * (1 - foot * 0.14),
      );
      if (this.whiteUV) this.uvs.push(...this.whiteUV);
    }
    for (let i = 0, count = index?.count ?? source.count; i < count; i++)
      this.indices.push(base + (index ? index.getX(i) : i));
  }

  box(x: number, y: number, z: number, w: number, h: number, d: number, color: number) {
    this.part('box', x, y, z, w, h, d, color);
  }

  /** Horizontal inlaid terrain; one indexed quad instead of dozens of beveled brick boxes. */
  tile(
    x: number,
    y: number,
    z: number,
    color: number,
    uv: readonly [number, number, number, number],
    across = false,
  ) {
    const base = this.positions.length / 3;
    const c = tint(color);
    this.positions.push(
      x - 0.5,
      y,
      z - 0.5,
      x - 0.5,
      y,
      z + 0.5,
      x + 0.5,
      y,
      z + 0.5,
      x + 0.5,
      y,
      z - 0.5,
    );
    for (let i = 0; i < 4; i++) {
      this.normals.push(0, 1, 0);
      this.colors.push(c.r, c.g, c.b);
    }
    const [u, v, U, V] = uv;
    this.uvs.push(...(across ? [u, v, U, v, U, V, u, V] : [u, V, u, v, U, v, U, V]));
    this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  mesh(): SculptMesh {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new T.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3));
    geometry.setIndex(this.indices);
    if (this.whiteUV) geometry.setAttribute('uv', new T.Float32BufferAttribute(this.uvs, 2));
    return new T.Mesh(geometry, this.material);
  }
}

export function sculpt(finish: (paint: Sculpt) => void) {
  const batch = new Sculpt();
  finish(batch);
  return batch.mesh();
}

const groundQuad = new T.PlaneGeometry(1, 1);
groundQuad.rotateX(-Math.PI / 2);

export function groundRing(inner: number, outer: number, segments = 32) {
  const ring = new T.RingGeometry(inner, outer, segments);
  ring.rotateX(-Math.PI / 2);
  return ring;
}

export class GroundBatch {
  readonly mesh: T.InstancedMesh<T.BufferGeometry, T.MeshBasicMaterial>;
  private readonly brush = new T.Object3D();
  private readonly color = new T.Color();

  constructor(capacity: number, opacity = 1, order = 0, geometry: T.BufferGeometry = groundQuad) {
    const material = new T.MeshBasicMaterial({
      transparent: opacity < 1,
      opacity,
      depthWrite: opacity === 1,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.mesh = new T.InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.mesh.count = 0;
  }

  at(
    index: number,
    x: number,
    y: number,
    z: number,
    w: number,
    d: number,
    hex: number,
    angle = 0,
    h = 1,
  ) {
    this.brush.position.set(x, y, z);
    this.brush.rotation.y = angle;
    this.brush.scale.set(w, h, d);
    this.brush.updateMatrix();
    this.mesh.setMatrixAt(index, this.brush.matrix);
    this.mesh.setColorAt(index, this.color.setHex(hex));
  }

  show(count: number) {
    this.mesh.count = count;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  dispose() {
    this.mesh.dispose();
    this.mesh.material.dispose();
  }
}

export function position(object: T.Object3D, at: { x: number; z: number }, y = 0) {
  object.position.set(at.x, y, at.z);
}

export function smooth(start: number, end: number, value: number) {
  const t = T.MathUtils.clamp((value - start) / (end - start), 0, 1);
  return t * t * (3 - 2 * t);
}
