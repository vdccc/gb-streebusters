import * as T from 'three';
import type { BoroughShift } from './bonglandia';

const TILE = new T.BoxGeometry();
const DISC = new T.CylinderGeometry(1, 1, 1, 24);
const DROP_COUNT = 190;
const WET_BLUE = 0x9de0ef;
const ALERT_YELLOW = 0xffc959;
const colors = {
  street: 0x344a54,
  curb: 0x969990,
  slabs: 0x7d8c8a,
  verge: 0x55655f,
  mortar: 0xc3b7a3,
  soot: 0x283941,
  window: 0x557c8b,
  light: 0xf6cb82,
  iron: 0x283239,
  puddle: 0x476c7a,
  reflection: 0x74939b,
  paint: 0xcfb87f,
  work: 0xf0b64f,
  green: 0x91cfaa,
  rival: 0xcf6a49,
} as const;

// Draw the stationary street with one instance batch per geometry, including the trim.
class StreetBuilder {
  private readonly mold = new T.Object3D();
  private readonly batches = new Map<T.BufferGeometry, { matrix: T.Matrix4; tint: number }[]>();

  piece(
    tint: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    geometry: T.BufferGeometry = TILE,
    pitch = 0,
  ) {
    this.mold.position.set(x, y, z);
    this.mold.scale.set(w, h, d);
    this.mold.rotation.x = pitch;
    this.mold.updateMatrix();
    let batch = this.batches.get(geometry);
    if (!batch) this.batches.set(geometry, (batch = []));
    batch.push({ matrix: this.mold.matrix.clone(), tint });
  }

  build(scene: T.Scene) {
    const pigment = new T.Color();
    const material = new T.MeshStandardMaterial({ roughness: 0.89 });
    for (const [geometry, batch] of this.batches) {
      const mesh = new T.InstancedMesh(geometry, material, batch.length);
      batch.forEach(({ matrix, tint }, i) => {
        mesh.setMatrixAt(i, matrix);
        mesh.setColorAt(i, pigment.set(tint));
      });
      scene.add(mesh);
    }
  }
}

const BRICKS = [
  0x96584b, 0xa66451, 0xca9680, 0x9a594a, 0x86594e, 0xb4846e, 0xa36453, 0x925548, 0xb88068,
];
const DOORS = [0x384f59, 0x746044, 0x555d6d, 0x315b58, 0x6a4140];

function terrace(street: StreetBuilder, x: number, index: number) {
  const z = -6.2;
  const brick = BRICKS[index % BRICKS.length];
  const door = DOORS[index % DOORS.length];
  street.piece(brick, x, 1.48, z, 3.2, 2.96, 3.22);
  street.piece(brick, x, 3.31, z, 3.16, 0.78, 1.37);
  street.piece(0x474549, x, 3.36, z + 0.86, 3.31, 0.15, 1.91, TILE, 0.44);
  street.piece(0x3c4147, x, 3.36, z - 0.86, 3.31, 0.15, 1.91, TILE, -0.44);
  street.piece(colors.soot, x, 3.76, z, 3.33, 0.11, 0.17);
  street.piece(colors.soot, x, 2.97, z + 1.69, 3.27, 0.12, 0.15);
  street.piece(brick, x - 1.24, 3.95, z - 0.21, 0.56, 1.03, 0.55);
  street.piece(colors.iron, x - 1.24, 4.49, z - 0.21, 0.66, 0.12, 0.66);
  for (const chimney of [-1.4, -1.08]) {
    street.piece(0x855045, x + chimney, 4.65, z - 0.21, 0.12, 0.25, 0.12, DISC);
  }

  const front = z + 1.64;
  street.piece(colors.mortar, x, 1.63, front, 3.13, 0.085, 0.065);
  street.piece(colors.mortar, x - 0.91, 0.69, front, 0.83, 1.38, 0.13);
  street.piece(door, x - 0.91, 0.65, front + 0.07, 0.66, 1.29, 0.08);
  street.piece(colors.paint, x - 0.72, 0.65, front + 0.13, 0.095, 0.035, 0.022);
  street.piece(colors.window, x - 0.91, 1.15, front + 0.12, 0.52, 0.16, 0.025);
  street.piece(colors.curb, x - 0.91, 0.07, front + 0.19, 0.89, 0.14, 0.39);
  for (const [dx, y] of [
    [-0.8, 2.25],
    [0.78, 2.25],
    [0.68, 0.93],
  ]) {
    const glass = (index + (dx > 0 ? 1 : 0)) % 3 === 0 ? colors.light : colors.window;
    street.piece(colors.mortar, x + dx, y, front, 0.98, 1.02, 0.1);
    street.piece(glass, x + dx, y, front + 0.06, 0.77, 0.81, 0.027);
    street.piece(colors.mortar, x + dx, y, front + 0.08, 0.055, 0.83, 0.023);
    street.piece(colors.mortar, x + dx, y + 0.04, front + 0.08, 0.8, 0.055, 0.023);
    street.piece(colors.mortar, x + dx, y - 0.49, front + 0.08, 1.07, 0.09, 0.18);
  }
  street.piece(colors.iron, x + 1.48, 1.42, front, 0.068, 2.82, 0.13);
  street.piece(0x59645f, x + 1.1, 0.24, front + 0.51, 0.32, 0.47, 0.37);
  street.piece(colors.iron, x + 1.1, 0.49, front + 0.51, 0.36, 0.08, 0.41);
}

function puddle(street: StreetBuilder, x: number, z: number, width: number, depth: number) {
  street.piece(colors.puddle, x, 0.018, z, width, 0.012, depth, DISC);
  street.piece(
    colors.reflection,
    x - width * 0.19,
    0.027,
    z + depth * 0.19,
    width * 0.57,
    0.007,
    depth * 0.075,
    DISC,
  );
}

function drain(street: StreetBuilder, x: number, z: number, index: number) {
  puddle(street, x + 0.14, z - 0.24, 0.71, 0.4);
  street.piece(colors.iron, x, 0.045, z, 0.83, 0.055, 0.61);
  for (let i = -2; i <= 2; i++) {
    street.piece(
      colors.curb,
      x + i * 0.14,
      0.085,
      z + (i === 0 ? 0.16 : 0),
      0.066,
      0.039,
      i === 0 ? 0.3 : 0.5,
    );
  }
  street.piece(colors.soot, x + 0.46, 0.029, z + 0.18, 0.19, 0.039, 0.1);
  const coneX = x + (index % 2 ? -0.91 : 0.91);
  street.piece(colors.iron, coneX, 0.027, z - 0.45, 0.34, 0.055, 0.34);
  street.piece(colors.rival, coneX, 0.15, z - 0.45, 0.13, 0.24, 0.13, DISC);
  street.piece(colors.mortar, coneX, 0.19, z - 0.45, 0.132, 0.055, 0.132, DISC);
  street.piece(colors.rival, coneX, 0.28, z - 0.45, 0.087, 0.18, 0.087, DISC);
}

function busStop(street: StreetBuilder) {
  const x = 0.45;
  const z = 5.35;
  street.piece(0x3e606d, x, 1.07, z + 0.3, 2.6, 2.08, 0.13);
  street.piece(colors.iron, x, 2.18, z + 0.02, 2.77, 0.13, 1.03);
  for (const dx of [-1.22, 1.22]) {
    street.piece(colors.iron, x + dx, 1.08, z - 0.32, 0.1, 2.16, 0.1);
  }
  street.piece(colors.mortar, x - 0.31, 1.37, z + 0.21, 0.89, 0.46, 0.033);
  for (let i = 0; i < 3; i++) {
    street.piece(colors.window, x - 0.33, 1.25 + i * 0.116, z + 0.19, 0.66, 0.027, 0.03);
  }
  street.piece(0x855745, x, 0.48, z + 0.08, 1.92, 0.12, 0.28);
  street.piece(colors.iron, x + 1.82, 1.28, z - 0.23, 0.075, 2.55, 0.075);
  street.piece(colors.mortar, x + 1.82, 2.49, z - 0.21, 0.37, 0.42, 0.13);
  street.piece(0xb24b49, x + 1.82, 2.52, z - 0.125, 0.12, 0.12, 0.022, DISC, Math.PI / 2);
}

function wetStreet(scene: T.Scene, shift: BoroughShift) {
  const street = new StreetBuilder();
  street.piece(colors.verge, 0, -0.19, -1.1, 32, 0.34, 18);
  street.piece(colors.street, 0, -0.08, 0, 30, 0.16, 3.8);
  for (const edge of [-1, 1]) {
    street.piece(colors.slabs, 0, -0.065, edge * 3.32, 30, 0.13, 2.86);
    street.piece(colors.curb, 0, 0.022, edge * 1.94, 30, 0.057, 0.13);
    street.piece(colors.paint, 0, 0.008, edge * 1.76, 29.5, 0.011, 0.035);
    for (let x = -14; x <= 14; x++) {
      street.piece(colors.verge, x, 0.009, edge * 3.34, 0.022, 0.013, 2.63);
      street.piece(colors.verge, x + 0.5, 0.011, edge * 3.32, 0.97, 0.012, 0.023);
    }
  }
  for (let i = -6; i <= 6; i++) {
    const x = i * 2.24;
    street.piece(colors.curb, x, 0.011, 0, 0.83, 0.017, 0.055);
    puddle(
      street,
      x + 0.36,
      Math.sin(i * 3.23) * 1.23,
      0.54 + Math.abs(Math.sin(i)) * 0.45,
      0.17 + Math.abs(Math.cos(i)) * 0.24,
    );
  }
  for (let i = 0; i < BRICKS.length; i++) terrace(street, (i - 4) * 3.2, i);
  for (const x of [-11.9, -6.7, 3.5, 10.3]) {
    street.piece(colors.iron, x, 1.83, -4.08, 0.08, 3.66, 0.08, DISC);
    street.piece(colors.iron, x, 3.56, -3.76, 0.085, 0.085, 0.71);
    street.piece(colors.soot, x, 3.5, -3.42, 0.42, 0.17, 0.31);
    street.piece(colors.light, x, 3.4, -3.42, 0.33, 0.071, 0.23);
  }
  for (const x of [-11, -6.5, 7.3, 11]) {
    street.piece(0x936457, x, 0.31, 5.3, 3.5, 0.62, 0.35);
    street.piece(colors.curb, x, 0.65, 5.3, 3.52, 0.075, 0.43);
  }
  busStop(street);
  shift.tickets.forEach(({ x, z }, i) => drain(street, x, z, i));
  for (const { x, z } of shift.sprinklers) {
    street.piece(colors.iron, x, 0.085, z, 0.32, 0.17, 0.32, DISC);
    street.piece(colors.window, x, 0.24, z, 0.14, 0.29, 0.14, DISC);
    street.piece(colors.iron, x, 0.42, z, 0.22, 0.09, 0.22, DISC);
  }
  street.build(scene);
}

function part(
  group: T.Group,
  color: number,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  geometry: T.BufferGeometry = TILE,
) {
  const mesh = new T.Mesh(geometry, new T.MeshStandardMaterial({ color, roughness: 0.58 }));
  mesh.position.set(x, y, z);
  mesh.scale.set(w, h, d);
  group.add(mesh);
  return mesh;
}

function machine(rival: boolean) {
  const root = new T.Group();
  const body = new T.Group();
  const tint = rival ? colors.rival : colors.work;
  const lamp = rival ? 0xffa690 : 0xa7f7e6;
  const shadow = new T.Mesh(
    DISC,
    new T.MeshBasicMaterial({ color: 0x1e2d33, opacity: 0.5, transparent: true }),
  );
  shadow.scale.set(0.61, 0.014, 0.46);
  shadow.position.y = 0.015;
  root.add(body, shadow);
  for (const x of [-0.32, 0.32]) {
    part(body, colors.iron, x, 0.2, 0, 0.32, 0.36, 0.65);
    for (const z of [-0.21, 0, 0.21]) {
      part(body, colors.slabs, x, 0.095, z, 0.34, 0.055, 0.039);
    }
  }
  part(body, tint, 0, 0.48, 0, 0.72, 0.45, 0.62);
  part(body, colors.iron, 0, 0.72, 0, 0.41, 0.19, 0.37);
  part(body, tint, 0, 0.93, 0.06, 0.69, 0.33, 0.57);
  part(body, colors.iron, 0, 0.94, 0.359, 0.57, 0.19, 0.031);
  part(body, lamp, -0.14, 0.96, 0.38, 0.13, 0.053, 0.024);
  part(body, lamp, 0.13, 0.94, 0.38, 0.14, rival ? 0.053 : 0.025, 0.024);
  if (rival) {
    part(body, colors.iron, 0, 0.34, 0.48, 1.12, 0.21, 0.22);
    part(body, colors.rival, 0, 0.38, 0.6, 0.66, 0.09, 0.08);
  } else {
    const antenna = part(body, colors.iron, -0.22, 1.18, -0.11, 0.047, 0.25, 0.047);
    antenna.rotation.z = 0.28;
    part(body, 0x9ad7b6, -0.26, 1.31, -0.11, 0.055, 0.065, 0.055, DISC);
    part(body, colors.iron, 0.37, 0.57, 0.16, 0.21, 0.19, 0.52);
    part(body, colors.slabs, 0.37, 0.57, 0.44, 0.29, 0.17, 0.16);
  }
  return { root, body };
}

type GroundMarker = T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>;

function flatMark(geometry: T.BufferGeometry, color: number, opacity = 1): GroundMarker {
  const mesh = new T.Mesh(
    geometry,
    new T.MeshBasicMaterial({
      color,
      opacity,
      transparent: opacity !== 1,
      depthWrite: opacity === 1,
    }),
  );
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

function ticketLabel(number: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const ink = canvas.getContext('2d')!;
  ink.fillStyle = '#172d35';
  ink.beginPath();
  ink.arc(48, 45, 42, 0, Math.PI * 2);
  ink.fill();
  ink.fillStyle = '#fff6db';
  ink.beginPath();
  ink.arc(48, 45, 36, 0, Math.PI * 2);
  ink.fill();
  ink.font = 'bold 47px system-ui';
  ink.textAlign = 'center';
  ink.textBaseline = 'middle';
  ink.fillStyle = '#172d35';
  ink.fillText(String(number), 48, 47);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  return new T.Sprite(new T.SpriteMaterial({ map, color: colors.work, depthWrite: false }));
}

class Rain {
  private readonly coords = new Float32Array(DROP_COUNT * 6);
  private readonly attribute = new T.BufferAttribute(this.coords, 3);
  readonly lines = new T.LineSegments(
    new T.BufferGeometry(),
    new T.LineBasicMaterial({
      color: 0xb4e3ed,
      opacity: 0.47,
      transparent: true,
      depthWrite: false,
    }),
  );

  constructor() {
    this.attribute.setUsage(T.DynamicDrawUsage);
    this.lines.geometry.setAttribute('position', this.attribute);
    this.lines.frustumCulled = false;
  }

  draw(time: number, reduced: boolean) {
    this.lines.visible = !reduced;
    if (reduced) return;
    for (let i = 0; i < DROP_COUNT; i++) {
      const fall = (i * 43.13 + time * 10) % 8.5;
      const x = ((i * 17.39) % 30) - 15 + fall * 0.22;
      const z = ((i * 1.618) % 13) - 7;
      const y = 8.5 - fall;
      const j = i * 6;
      this.coords[j] = x;
      this.coords[j + 1] = y;
      this.coords[j + 2] = z;
      this.coords[j + 3] = x + 0.145;
      this.coords[j + 4] = y - 0.56;
      this.coords[j + 5] = z + 0.04;
    }
    this.attribute.needsUpdate = true;
  }
}

class RainyStreet {
  private readonly renderer: T.WebGLRenderer;
  private readonly scene = new T.Scene();
  private readonly camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 85);
  private readonly player = machine(false);
  private readonly rival = machine(true);
  private readonly rain = new Rain();
  private readonly ticketPins: T.Sprite[];
  private readonly sprinklerMarks: {
    edge: GroundMarker;
    pool: GroundMarker;
    jet: T.Mesh;
  }[];
  private readonly plot = flatMark(new T.RingGeometry(1.0, 1.075, 40), 0xffe6a1);
  private readonly target = flatMark(new T.RingGeometry(0.77, 0.91, 32), 0xffae82);
  private readonly lane = new T.Mesh(
    TILE,
    new T.MeshBasicMaterial({
      color: 0xff905d,
      opacity: 0.3,
      transparent: true,
      depthWrite: false,
    }),
  );
  private width = 0;
  private height = 0;
  private density = 0;
  private lastFrame = -1;
  private lastPhase?: BoroughShift['phase'];
  private reduced?: boolean;
  private follows = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    shift: BoroughShift,
  ) {
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false });
    this.renderer.outputColorSpace = T.SRGBColorSpace;
    this.scene.background = new T.Color(0x374b56);
    this.scene.add(new T.HemisphereLight(0xcfe8f3, 0xa99b86, 2.25));
    const fill = new T.DirectionalLight(0xffe6c6, 1.35);
    fill.position.set(-11, 19, 9);
    this.camera.position.set(0, 23, 17);
    this.camera.lookAt(0, 0, -1.15);
    this.scene.add(
      fill,
      this.player.root,
      this.rival.root,
      this.rain.lines,
      this.plot,
      this.target,
      this.lane,
    );
    wetStreet(this.scene, shift);

    this.ticketPins = shift.tickets.map(({ x, z }, i) => {
      const pin = ticketLabel(i + 1);
      pin.position.set(x, 0.69, z);
      pin.scale.set(0.82, 0.82, 1);
      this.scene.add(pin);
      return pin;
    });
    const radius = shift.sprinklerRadius;
    const ring = new T.RingGeometry(radius - 0.1, radius, 52);
    const disc = new T.CircleGeometry(radius, 52);
    const cone = new T.ConeGeometry(0.39, 1.16, 14, 1, true);
    const spray = new T.MeshBasicMaterial({
      color: WET_BLUE,
      opacity: 0.65,
      transparent: true,
      side: T.DoubleSide,
      depthWrite: false,
      wireframe: true,
    });
    this.sprinklerMarks = shift.sprinklers.map(({ x, z }) => {
      const edge = flatMark(ring, ALERT_YELLOW);
      const pool = flatMark(disc, ALERT_YELLOW, 0.16);
      const jet = new T.Mesh(cone, spray);
      edge.position.set(x, 0.106, z);
      pool.position.set(x, 0.1, z);
      jet.position.set(x, 0.94, z);
      this.scene.add(pool, edge, jet);
      return { edge, pool, jet };
    });
  }

  draw(shift: BoroughShift, reduced: boolean, follows: boolean) {
    const changed = this.follows !== follows;
    this.follows = follows;
    const resized = this.resize(changed);
    if (changed) this.canvas.dataset.camera = follows ? 'follow' : 'district';
    const { player, rival, nearby, seconds } = shift;
    const visuals = shift.phase === 'ready' && !reduced ? performance.now() / 1000 : seconds;
    if (
      !resized &&
      visuals === this.lastFrame &&
      shift.phase === this.lastPhase &&
      reduced === this.reduced
    ) {
      return;
    }
    this.lastFrame = visuals;
    this.lastPhase = shift.phase;
    this.reduced = reduced;

    this.rain.draw(visuals, reduced);
    this.player.root.position.set(player.x, 0, player.z);
    this.player.root.rotation.y = player.facing;
    this.player.body.rotation.z = reduced ? 0 : player.moving ? Math.sin(seconds * 19) * 0.058 : -0.025;
    this.player.body.position.y =
      reduced || !player.moving ? 0 : Math.abs(Math.sin(seconds * 15)) * 0.06;
    this.rival.root.position.set(rival.x, 0, rival.z);
    this.rival.root.rotation.y = rival.facing;
    this.rival.body.rotation.x = rival.stage === 'charge' ? 0.16 : 0;
    this.plot.visible = !!nearby;
    if (nearby) this.plot.position.set(nearby.x, 0.112, nearby.z);
    this.ticketPins.forEach((pin, i) => {
      const ticket = shift.tickets[i];
      pin.material.color.setHex(ticket.done ? colors.green : colors.work);
      pin.material.opacity = ticket.done ? 0.62 : 1;
    });
    this.drawHazards(shift, reduced);
    this.camera.position.set(follows ? player.x : 0, 23, follows ? 18.15 + player.z : 17);
    this.renderer.render(this.scene, this.camera);
  }

  private drawHazards(shift: BoroughShift, reduced: boolean) {
    this.sprinklerMarks.forEach(({ edge, pool, jet }, i) => {
      const { stage } = shift.sprinklers[i];
      edge.visible = pool.visible = stage !== 'idle';
      jet.visible = stage === 'spray';
      if (stage === 'idle') return;
      const tint = stage === 'spray' ? WET_BLUE : ALERT_YELLOW;
      edge.material.color.setHex(tint);
      pool.material.color.setHex(tint);
      pool.material.opacity = stage === 'spray' ? 0.27 : 0.17;
      jet.rotation.y = reduced ? 0 : shift.seconds * 5;
    });

    const { rival } = shift;
    this.target.visible = this.lane.visible = rival.stage === 'warning' || rival.stage === 'charge';
    if (!this.target.visible) return;
    const { target } = rival;
    this.target.position.set(target.x, 0.119, target.z);
    this.lane.position.set((rival.x + target.x) / 2, 0.1, (rival.z + target.z) / 2);
    this.lane.rotation.y = Math.atan2(target.x - rival.x, target.z - rival.z);
    this.lane.scale.set(1.8, 0.02, Math.hypot(target.x - rival.x, target.z - rival.z));
  }

  private resize(force: boolean) {
    const width = Math.max(1, this.canvas.clientWidth);
    const height = Math.max(1, this.canvas.clientHeight);
    const density = Math.min(devicePixelRatio, 2, Math.sqrt(3_000_000 / (width * height)));
    if (!force && width === this.width && height === this.height && density === this.density)
      return false;
    this.width = width;
    this.height = height;
    this.density = density;
    this.renderer.setPixelRatio(density);
    this.renderer.setSize(width, height, false);
    const aspect = width / height;
    const halfHeight = this.follows ? Math.max(4.3, 7.6 / aspect) : Math.max(7.85, 13.15 / aspect);
    this.camera.left = -halfHeight * aspect;
    this.camera.right = halfHeight * aspect;
    this.camera.top = halfHeight;
    this.camera.bottom = -halfHeight;
    this.camera.updateProjectionMatrix();
    return true;
  }
}

interface PanelActions {
  restart(): void;
  pause(): void;
  save(): void;
  isTouch(): boolean;
  toggleMap(): void;
  settings: { volume: number; reduced: boolean };
}

const DESK = `
  <header class="borough-masthead">
    <div><h1>Bonglandia</h1><p>Borough Council · Drainage Division</p></div>
    <div class="borough-clock">
      <span>Shift left</span><strong id="bonglandia-timer" role="timer">0:42</strong>
    </div>
    <button id="bonglandia-map" type="button" aria-pressed="false">Map</button>
    <button id="bonglandia-pause" type="button" aria-keyshortcuts="Escape">Pause</button>
  </header>
  <aside class="borough-rail" aria-labelledby="bonglandia-work-orders">
    <div class="borough-quota">
      <h2 id="bonglandia-work-orders">Work orders</h2>
      <strong id="bonglandia-quota" aria-live="polite"></strong>
    </div>
    <ol id="bonglandia-tickets"></ol>
    <p class="borough-serial">Unit B-07 · Reconditioned*</p>
    <p class="borough-aside">*Did not pass the rain test.</p>
  </aside>
  <footer class="borough-controls" aria-label="Controls and street warnings">
    <div class="borough-readout">
      <p id="bonglandia-prompt" aria-live="polite"></p>
      <label id="bonglandia-progress" hidden><span>Service</span><progress max="1" value="0"></progress></label>
      <p id="bonglandia-warning" role="status"></p>
    </div>
    <p class="borough-keys"><kbd>WASD</kbd> / arrows move <span>·</span> Hold <kbd>E</kbd> to service</p>
  </footer>
  <dialog class="borough-sheet" aria-labelledby="bonglandia-dialog-title" aria-describedby="bonglandia-dialog-copy">
    <div class="borough-docket"><span>Night duty</span><span>Form BD–07</span></div>
    <h2 id="bonglandia-dialog-title"></h2>
    <p id="bonglandia-dialog-copy"></p>
    <fieldset id="bonglandia-orientation">
      <legend>Field instructions</legend>
      <p class="keyboard-guide"><kbd>WASD</kbd> or <kbd>arrows</kbd> to move. Stop at a numbered drain and hold <kbd>E</kbd> until it clears.</p>
      <p class="touch-guide">Drag the left pad to move. Stop at a numbered drain and hold the service button until it clears.</p>
      <p>Amber circles warn before a sprinkler fires. When the orange rival locks on, step off its marked path.</p>
    </fieldset>
    <div class="borough-actions">
      <button id="bonglandia-start" type="button">Clock in</button>
      <button id="bonglandia-resume" type="button" hidden>Resume</button>
      <button id="bonglandia-retry" type="button" hidden>Retry shift</button>
      <a id="bonglandia-return">Return to Streetbusters</a>
    </div>
    <div class="borough-options" aria-label="Settings">
      <label>Volume <input type="range" id="bonglandia-volume" min="0" max="100" step="5"></label>
      <label><input type="checkbox" id="bonglandia-reduced"> Reduced effects</label>
    </div>
  </dialog>`;

const TITLES = {
  ready: 'Drainage call-out',
  paused: 'Shift paused',
  won: 'Quota met',
  lost: 'Shift expired',
} as const;

function setText(node: HTMLElement, text: string) {
  if (node.textContent !== text) node.textContent = text;
}

class BoroughDesk {
  private readonly root = document.createElement('main');
  private readonly timer: HTMLElement;
  private readonly quota: HTMLElement;
  private readonly tickets: { row: HTMLLIElement; status: HTMLElement }[];
  private readonly prompt: HTMLElement;
  private readonly warning: HTMLElement;
  private readonly progressGroup: HTMLLabelElement;
  private readonly progress: HTMLProgressElement;
  private readonly dialog: HTMLDialogElement;
  private readonly dialogTitle: HTMLElement;
  private readonly dialogCopy: HTMLElement;
  private readonly orientation: HTMLElement;
  private readonly start: HTMLButtonElement;
  private readonly pause: HTMLButtonElement;
  private readonly resume: HTMLButtonElement;
  private readonly retry: HTMLButtonElement;
  private phase?: BoroughShift['phase'];
  private seconds = -1;
  private completed = -1;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    shift: BoroughShift,
    private readonly actions: PanelActions,
  ) {
    this.root.className = 'bonglandia';
    this.root.innerHTML = DESK;
    const query = <ElementType extends HTMLElement = HTMLElement>(id: string) =>
      this.root.querySelector<ElementType>(id)!;
    this.timer = query('#bonglandia-timer');
    this.quota = query('#bonglandia-quota');
    this.prompt = query('#bonglandia-prompt');
    this.warning = query('#bonglandia-warning');
    this.progressGroup = query('#bonglandia-progress');
    this.progress = query('progress');
    this.dialog = query('dialog');
    this.dialogTitle = query('#bonglandia-dialog-title');
    this.dialogCopy = query('#bonglandia-dialog-copy');
    this.orientation = query('#bonglandia-orientation');
    this.start = query('#bonglandia-start');
    this.pause = query('#bonglandia-pause');
    this.resume = query('#bonglandia-resume');
    this.retry = query('#bonglandia-retry');
    query<HTMLAnchorElement>('#bonglandia-return').href = location.pathname;
    this.tickets = shift.tickets.map(({ name }, i) => {
      const row = document.createElement('li');
      row.innerHTML =
        '<span class="borough-ticket-number" aria-hidden="true"></span><span></span><small></small>';
      const number = row.children[0];
      const label = row.children[1];
      const status = row.querySelector('small')!;
      number.textContent = String(i + 1);
      label.textContent = name;
      query('#bonglandia-tickets').append(row);
      return { row, status };
    });

    query('#bonglandia-map').addEventListener('click', actions.toggleMap);
    this.start.addEventListener('click', actions.restart);
    this.retry.addEventListener('click', actions.restart);
    this.pause.addEventListener('click', actions.pause);
    this.resume.addEventListener('click', actions.pause);
    this.dialog.addEventListener('cancel', (event) => event.preventDefault());
    const volume = query<HTMLInputElement>('#bonglandia-volume');
    volume.value = String(Math.round(actions.settings.volume * 100));
    volume.addEventListener('input', () => {
      actions.settings.volume = volume.valueAsNumber / 100;
      actions.save();
    });
    const reduced = query<HTMLInputElement>('#bonglandia-reduced');
    reduced.checked = actions.settings.reduced;
    reduced.addEventListener('change', () => {
      actions.settings.reduced = reduced.checked;
      actions.save();
    });
    document.documentElement.classList.add('bonglandia-page');
    document.title = 'Bonglandia Drainage Division — Streetbusters';
    canvas.classList.add('bonglandia-street');
    canvas.setAttribute(
      'aria-label',
      'Bonglandia street. Use WASD or arrows to move and hold E to service work orders.',
    );
    document.body.append(this.root);
  }

  draw(shift: BoroughShift) {
    const seconds = Math.ceil(shift.timeLeft);
    if (this.seconds !== seconds) {
      this.seconds = seconds;
      this.timer.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
      this.timer.dataset.urgent = String(seconds <= 10);
    }
    if (this.completed !== shift.completed) {
      this.completed = shift.completed;
      this.quota.textContent = `${shift.completed} / ${shift.quota}`;
      this.tickets.forEach(({ row, status }, i) => {
        const done = shift.tickets[i].done;
        row.dataset.state = done ? 'complete' : 'open';
        status.textContent = done ? 'Cleared' : 'Open';
      });
    }
    const nearby = shift.nearby;
    setText(
      this.prompt,
      nearby
        ? `${this.actions.isTouch() ? 'Hold to service' : 'Hold E to service'}: ${nearby.name}`
        : 'Move to a numbered work order.',
    );
    const progressHidden = !nearby || shift.phase !== 'work';
    if (this.progressGroup.hidden !== progressHidden) this.progressGroup.hidden = progressHidden;
    if (this.progress.value !== shift.repairProgress) this.progress.value = shift.repairProgress;
    setText(this.warning, this.streetWarning(shift));
    if (shift.phase !== this.phase) this.changePhase(shift);
  }

  private streetWarning(shift: BoroughShift) {
    if (shift.phase !== 'work') return '';
    if (shift.interference === 'rival')
      return 'Rival hit: service interrupted. Wait for tools to reboot.';
    if (shift.interference === 'sprinkler') return 'Tools soaked: leave the spray to reboot.';
    if (shift.rival.stage === 'warning') return 'Rival lining up a charge. Step off the orange path.';
    if (shift.rival.stage === 'charge') return 'Rival charging. Keep clear of the orange path.';
    const sprinkler = shift.nearbySprinkler;
    if (sprinkler?.stage === 'warning') return 'Sprinkler starting. Leave the amber circle.';
    if (sprinkler?.stage === 'spray') return 'Sprinkler running. Wait outside the blue circle.';
    return '';
  }

  private changePhase(shift: BoroughShift) {
    const { phase } = shift;
    this.phase = phase;
    this.pause.disabled = phase !== 'work';
    if (phase === 'work') {
      this.dialog.close();
      this.canvas.focus();
      return;
    }
    this.start.hidden = phase !== 'ready';
    this.resume.hidden = phase !== 'paused';
    this.retry.hidden = phase === 'ready';
    this.orientation.hidden = phase !== 'ready';
    this.dialogTitle.textContent = TITLES[phase];
    const counter = `${shift.completed} of ${shift.quota} work orders cleared.`;
    const copy = {
      ready: `Clear any ${shift.quota} of the five work orders before the ${Math.ceil(shift.timeLeft)}-second shift ends. You’re Unit B-07. The council paid extra for the model that isn’t waterproof.`,
      paused: 'The clock and the rival are on hold.',
      won: `${counter} Your reward is a certificate that cannot get wet.`,
      lost: `${counter} Outstanding drainage has been deferred to the next rainfall.`,
    };
    this.dialogCopy.textContent = copy[phase];
    if (!this.dialog.open) this.dialog.showModal();
    const action = phase === 'ready' ? this.start : phase === 'paused' ? this.resume : this.retry;
    action.focus();
  }
}

export class BonglandiaView {
  private readonly street: RainyStreet;
  private readonly desk: BoroughDesk;

  constructor(canvas: HTMLCanvasElement, shift: BoroughShift, actions: PanelActions) {
    this.street = new RainyStreet(canvas, shift);
    this.desk = new BoroughDesk(canvas, shift, actions);
  }

  draw(shift: BoroughShift, reduced: boolean, follows: boolean) {
    this.desk.draw(shift);
    this.street.draw(shift, reduced, follows);
  }
}
