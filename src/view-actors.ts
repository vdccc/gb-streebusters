import { SCRAP_LIMIT } from './enemy-scrap';
import { expandedDistrict } from './district-preview';
import { BUILD_MARK_LIMIT, type BuildFeedback } from './build-guide';
import * as T from 'three';
import { IMPACTS, MAX_ENEMIES as MAX_UNITS, UNITS } from './content';
import type { Enemy, GameView, Player, Point } from './model';
import { cellAt, DEPTH, Flow, WIDTH } from './world';
import {
  blue,
  clay,
  gold,
  GroundBatch,
  groundRing,
  ink,
  paper,
  position,
  sculpt,
  smooth,
  water,
  type Sculpt,
} from './view-craft';
import {
  caretaker,
  craneCable,
  craneHook,
  developerBoom,
  equipment,
  fundVault,
  machines,
  marketStamp,
  neighbor,
  permitStamp,
  van,
  vanHatch,
  vanWheel,
  workerLeg,
} from './view-models';

// Enamel washes multiply the original vertex colors, preserving each machine's identity.
const ENAMELS = [0xffe6d3, 0xafe4df, 0xffc7ba, 0xcac9ff, 0xffeba5, 0xb9d7ff, 0xffffff, 0xe7c2d7];
const NEIGHBOR_CAPACITY = 8;
const contact = groundRing(0, 0.5, 16);
const wire = groundRing(0.453, 0.5, 32);
const point = groundRing(0, 0.5, 4);
const plane = new T.PlaneGeometry(1, 1);
const METERS = {
  clerk: 1.28,
  courier: 1.19,
  sludge: 1.06,
  dozer: 1.25,
  inspector: 1.54,
  drone: 1.93,
  replicator: 1.6,
  permit: 2.45,
  fund: 2.42,
  market: 2.66,
  developer: 3.13,
};

function instancedSculpt(recipe: (paint: Sculpt) => void, capacity: number) {
  const { geometry, material } = sculpt(recipe);
  const mesh = new T.InstancedMesh(geometry, material, capacity);
  mesh.count = 0;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.frustumCulled = false;
  return mesh;
}

function fleet<K extends string>(recipes: Record<K, (paint: Sculpt) => void>, capacity: number) {
  const keys = Object.keys(recipes) as K[];
  const indexed = {} as Record<K, T.InstancedMesh>;
  for (const kind of keys) indexed[kind] = instancedSculpt(recipes[kind], capacity);
  return indexed;
}

class VitalSigns {
  readonly group = new T.Group();
  private readonly brush = new T.Object3D();
  private readonly tint = new T.Color();
  private readonly back: T.InstancedMesh;
  private readonly bars: T.InstancedMesh;
  private count = 0;

  constructor(facing: T.Quaternion) {
    const material = new T.MeshBasicMaterial({ depthWrite: false });
    this.back = new T.InstancedMesh(plane, material, MAX_UNITS + WIDTH * DEPTH);
    this.bars = new T.InstancedMesh(plane, material, this.back.instanceMatrix.count);
    for (const deck of [this.back, this.bars]) {
      deck.count = 0;
      deck.instanceMatrix.setUsage(T.DynamicDrawUsage);
      deck.frustumCulled = false;
      this.group.add(deck);
    }
    this.back.renderOrder = 5;
    this.bars.renderOrder = 6;
    this.brush.quaternion.copy(facing);
  }

  put(x: number, y: number, z: number, length: number, hp: number, color: number) {
    const n = this.count++;
    this.brush.position.set(x, y, z);
    this.brush.scale.set(length, 0.109, 1);
    this.brush.updateMatrix();
    this.back.setMatrixAt(n, this.brush.matrix);
    this.back.setColorAt(n, this.tint.setHex(ink));

    const fill = (length - 0.064) * hp;
    this.brush.position.set(x - (length - 0.064 - fill) / 2, y + 0.011, z + 0.011);
    this.brush.scale.set(fill, 0.061, 1);
    this.brush.updateMatrix();
    this.bars.setMatrixAt(n, this.brush.matrix);
    this.bars.setColorAt(n, this.tint.setHex(color));
  }

  show() {
    this.back.count = this.bars.count = this.count;
    this.count = 0;
    if (!this.back.count) return;
    for (const mesh of [this.back, this.bars]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
}

export function nozzle(player: Player, at: T.Vector3) {
  const dx = player.aim.x - player.x;
  const dz = player.aim.z - player.z;
  const len = Math.hypot(dx, dz);
  const ux = len > 0.03 ? dx / len : 0;
  const uz = len > 0.03 ? dz / len : -1;
  at.set(player.x + 0.61 * ux + 0.2 * uz, 0.86, player.z + 0.61 * uz - 0.2 * ux);
}

function playerTag(facing: T.Quaternion) {
  const vertices = new T.Float32BufferAttribute(
    [0, -0.18, 0, 0.21, 0.03, 0, -0.21, 0.03, 0, -0.15, 0.12, 0, 0.15, 0.12, 0, 0, -0.025, 0],
    3,
  );
  const shape = new T.BufferGeometry();
  shape.setAttribute('position', vertices);
  const material = new T.MeshBasicMaterial({
    color: 0xb9edff,
    side: T.DoubleSide,
    depthTest: false,
    depthWrite: false,
  });
  const tag = new T.Mesh(shape, material);
  tag.quaternion.copy(facing);
  tag.renderOrder = 10;
  return tag;
}

const telegraphColors: Partial<Record<Enemy['kind'], number>> = {
  permit: 0xffac69,
  fund: 0xffdf84,
  market: 0xff8471,
  developer: 0xf6c759,
  drone: 0xdc91bc,
};

class Telegraphs {
  readonly rings = new GroundBatch(MAX_UNITS * 2, 0.88, 5, wire);
  readonly marks = new GroundBatch(MAX_UNITS * 8, 0.86, 5);
  private ringCount = 0;
  private markCount = 0;

  put(enemy: Enemy, reduced: boolean) {
    if (enemy.windup <= 0) return;
    const info = IMPACTS[enemy.kind];
    if (!info || !enemy.impact) {
      const { radius } = UNITS[enemy.kind];
      this.ring(enemy.impact ?? enemy, radius + 0.76, enemy.kind === 'courier' ? 0xff8559 : gold);
      return;
    }

    const at = enemy.impact;
    const { radius } = info;
    const color = telegraphColors[enemy.kind] ?? gold;
    const lead = reduced ? 0.36 : enemy.windup / info.windup;
    this.ring(at, radius, color);
    switch (enemy.kind) {
      case 'permit':
        this.frame(at, radius * (0.53 + 0.1 * lead), color);
        break;
      case 'fund':
        this.ring(at, radius * (0.53 + 0.28 * lead), color);
        this.ticks(at, radius * 0.88, 0.43, color);
        break;
      case 'market':
        this.ring(at, radius * (0.58 + 0.31 * lead), color);
        this.ticks(at, radius * 0.78, radius * 0.44, color);
        break;
      case 'developer':
        this.brackets(at, radius * 0.83, color);
        break;
      case 'drone':
        this.ring(at, radius * (0.29 + 0.36 * lead), color);
        this.ticks(at, radius * 0.85, 0.37, color);
        break;
    }
  }

  private ring(at: Point, radius: number, color: number) {
    const diameter = radius * 2;
    this.rings.at(this.ringCount++, at.x, 0.059, at.z, diameter, diameter, color);
  }

  private mark(x: number, z: number, width: number, depth: number, color: number) {
    this.marks.at(this.markCount++, x, 0.067, z, width, depth, color);
  }

  private frame(at: Point, radius: number, color: number) {
    for (const offset of [-radius, radius]) {
      this.mark(at.x + offset, at.z, 0.12, radius * 2, color);
      this.mark(at.x, at.z + offset, radius * 2, 0.12, color);
    }
  }

  private ticks(at: Point, radius: number, reach: number, color: number) {
    for (const offset of [-radius, radius]) {
      this.mark(at.x + offset, at.z, reach, 0.108, color);
      this.mark(at.x, at.z + offset, 0.108, reach, color);
    }
  }

  private brackets(at: Point, radius: number, color: number) {
    for (const x of [-1, 1]) {
      for (const z of [-1, 1]) {
        this.mark(at.x + x * radius, at.z + z * (radius - 0.23), 0.13, 0.57, color);
        this.mark(at.x + x * (radius - 0.23), at.z + z * radius, 0.57, 0.13, color);
      }
    }
  }

  show() {
    this.rings.show(this.ringCount);
    this.marks.show(this.markCount);
    this.ringCount = this.markCount = 0;
  }
}

class MachineTools {
  private readonly permit = instancedSculpt(permitStamp, MAX_UNITS);
  private readonly fund = instancedSculpt(fundVault, MAX_UNITS);
  private readonly market = instancedSculpt(marketStamp, MAX_UNITS);
  private readonly boom = instancedSculpt(developerBoom, MAX_UNITS);
  private readonly cable = instancedSculpt(craneCable, MAX_UNITS);
  private readonly hook = instancedSculpt(craneHook, MAX_UNITS);
  readonly meshes = [this.permit, this.fund, this.market, this.boom, this.cable, this.hook];
  private readonly joint = new T.Object3D();

  put(enemy: Enemy, y: number, heading: number, reduced: boolean, color: T.Color) {
    const { kind, windup, impact } = enemy;
    const duration = IMPACTS[kind]?.windup;
    if (!duration || kind === 'drone') return;
    const charge = windup > 0 ? 1 - windup / duration : 0;
    const lift = smooth(0, 0.7, charge);
    const strike = smooth(0.82, 1, charge);
    this.joint.rotation.set(0, heading, 0, 'YXZ');
    this.joint.scale.set(1, 1, 1);
    this.joint.position.set(enemy.x, y, enemy.z);

    switch (kind) {
      case 'permit':
        this.joint.position.y += lift * 0.22 - strike * 0.78;
        this.write(this.permit, color);
        break;
      case 'market':
        this.joint.position.y += enemy.open ? 0.43 : lift * 0.26 - strike * 0.72;
        this.write(this.market, color);
        break;
      case 'fund': {
        const protrusion = 0.85 + lift * 0.16;
        this.joint.position.x += Math.sin(heading) * protrusion;
        this.joint.position.y += 1.05;
        this.joint.position.z += Math.cos(heading) * protrusion;
        this.joint.rotation.z = reduced ? 0 : charge * charge * 4.5;
        this.write(this.fund, color);
        break;
      }
      case 'developer':
        this.crane(enemy, y, heading, impact, lift, color);
        break;
    }
  }

  private crane(
    enemy: Enemy,
    y: number,
    heading: number,
    impact: Point | undefined,
    lift: number,
    color: T.Color,
  ) {
    const reach = impact ? Math.max(0.95, Math.hypot(impact.x - enemy.x, impact.z - enemy.z)) : 1.55;
    const pitch = impact ? 0.52 - lift * 0.15 : 0.63;
    const drop = 0.31 + lift * 0.79;
    const tower = y + 1.4;
    this.joint.position.y = tower;
    this.joint.rotation.x = -pitch;
    this.joint.scale.z = reach / Math.cos(pitch);
    this.write(this.boom, color);

    this.joint.position.set(
      enemy.x + Math.sin(heading) * reach,
      tower + Math.tan(pitch) * reach,
      enemy.z + Math.cos(heading) * reach,
    );
    this.joint.rotation.x = 0;
    this.joint.scale.set(1, drop, 1);
    this.write(this.cable, color);
    this.joint.position.y -= drop;
    this.joint.scale.y = 1;
    this.write(this.hook, color);
  }

  private write(mesh: T.InstancedMesh, color: T.Color) {
    const index = mesh.count++;
    this.joint.updateMatrix();
    mesh.setMatrixAt(index, this.joint.matrix);
    mesh.setColorAt(index, color);
  }
}

type Resident = GameView['residents'][number];
const LABEL_WIDTH = 192;
const LABEL_HEIGHT = 72;

class ResidentLabels {
  readonly mesh: T.Mesh;
  private readonly canvas = document.createElement('canvas');
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: T.CanvasTexture;
  private readonly positions = new T.BufferAttribute(new Float32Array(NEIGHBOR_CAPACITY * 12), 3);
  private readonly cards: (Resident | undefined)[] = new Array(NEIGHBOR_CAPACITY);
  private readonly styles: (boolean | undefined)[] = new Array(NEIGHBOR_CAPACITY);
  private readonly corners: T.Vector3[];

  constructor(facing: T.Quaternion) {
    this.canvas.width = LABEL_WIDTH;
    this.canvas.height = LABEL_HEIGHT * NEIGHBOR_CAPACITY;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new T.CanvasTexture(this.canvas);
    this.texture.colorSpace = T.SRGBColorSpace;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = T.LinearFilter;
    this.corners = [
      new T.Vector3(-1.26, -0.41, 0),
      new T.Vector3(1.26, -0.41, 0),
      new T.Vector3(1.26, 0.41, 0),
      new T.Vector3(-1.26, 0.41, 0),
    ];
    for (const corner of this.corners) corner.applyQuaternion(facing);

    const uv = [];
    const indices = [];
    for (let i = 0; i < NEIGHBOR_CAPACITY; i++) {
      const base = i * 4;
      const top = 1 - i / NEIGHBOR_CAPACITY;
      const bottom = 1 - (i + 1) / NEIGHBOR_CAPACITY;
      uv.push(0, bottom, 1, bottom, 1, top, 0, top);
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', this.positions.setUsage(T.DynamicDrawUsage));
    geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    geometry.setIndex(indices);
    const material = new T.MeshBasicMaterial({
      map: this.texture,
      transparent: true,
      depthWrite: false,
    });
    this.mesh = new T.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
  }

  show(residents: readonly Resident[], visible: boolean) {
    this.mesh.visible = visible && residents.length > 0;
    if (!this.mesh.visible) return;
    let updated = false;
    let moved = false;
    const count = Math.min(NEIGHBOR_CAPACITY, residents.length);
    for (let i = 0; i < count; i++) {
      const resident = residents[i];
      const old = this.cards[i];
      if (old?.name !== resident.name || this.styles[i] !== resident.helped) {
        this.paint(resident, i * LABEL_HEIGHT);
        updated = true;
      }
      if (old !== resident) {
        this.place(i, resident);
        moved = true;
      }
      this.cards[i] = resident;
      this.styles[i] = resident.helped;
    }
    if (updated) this.texture.needsUpdate = true;
    if (moved) this.positions.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, count * 6);
  }

  private place(index: number, at: Point) {
    for (let j = 0; j < this.corners.length; j++) {
      const corner = this.corners[j];
      this.positions.setXYZ(index * 4 + j, at.x + corner.x, 1.84 + corner.y, at.z + corner.z);
    }
  }

  private paint({ name, helped }: Resident, top: number) {
    const ctx = this.ctx;
    ctx.clearRect(0, top, LABEL_WIDTH, LABEL_HEIGHT);
    ctx.fillStyle = '#294148';
    ctx.fillRect(6, top + 2, LABEL_WIDTH - 12, 59);
    ctx.beginPath();
    ctx.moveTo(84, top + 59);
    ctx.lineTo(108, top + 59);
    ctx.lineTo(96, top + 71);
    ctx.fill();

    ctx.fillStyle = helped ? '#a9dbb6' : '#f6e1af';
    ctx.fillRect(8, top + 4, LABEL_WIDTH - 16, 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 31px sans-serif';
    ctx.fillText(name, 96, top + 24, 166);
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText(helped ? 'HELPED' : 'NEEDS HELP', 96, top + 48);
  }
}

class Neighbors {
  readonly labels: ResidentLabels;
  readonly models = [0, 1, 2].map((index) =>
    instancedSculpt((paint) => neighbor(paint, index), NEIGHBOR_CAPACITY),
  );
  private readonly brush = new T.Object3D();

  constructor(facing: T.Quaternion) {
    this.labels = new ResidentLabels(facing);
  }

  show(game: GameView, time: number, reduced: boolean) {
    for (const mesh of this.models) mesh.count = 0;
    const { phase, player, residents } = game;
    const active = phase !== 'eviction' && phase !== 'defeat' && phase !== 'summary';
    this.labels.show(residents, active);
    const count = active ? Math.min(NEIGHBOR_CAPACITY, residents.length) : 0;
    for (let i = 0; i < count; i++) {
      const at = residents[i];
      const lookX = player.x - at.x;
      const lookZ = player.z - at.z;
      const near = lookX * lookX + lookZ * lookZ < 12;
      const turn = near ? Math.atan2(lookX, lookZ) : Math.atan2(-at.x, 1 - at.z);
      const idle = reduced ? 0 : Math.sin(time * 2.2 + i * 2.1) * 0.018;
      this.brush.position.set(at.x, 0, at.z);
      this.brush.rotation.set(0, turn, idle);
      this.brush.updateMatrix();
      const mesh = this.models[i % this.models.length];
      mesh.setMatrixAt(mesh.count++, this.brush.matrix);
    }
    for (const mesh of this.models) if (mesh.count) mesh.instanceMatrix.needsUpdate = true;
    return count;
  }
}

type RideRoute = {
  points: readonly Point[];
  length: number;
  stop: Point;
  facing: number;
  direction: number;
};

function rideLane(
  map: GameView['map'],
  props: ReadonlyMap<number, GameView['deployables'][number]['kind']>,
) {
  const throughStreet = map.gates.reduce((west, gate) => (gate.x < west.x ? gate : west)).z;
  for (const offset of [0, -1, 1, -2, 2]) {
    const lane = throughStreet + offset;
    const first = cellAt(0.5 - WIDTH / 2, lane);
    let i = first;
    while (i < first + WIDTH) {
      const { ground, solid } = map.tiles[i];
      if (solid || props.has(i) || (ground !== 'road' && ground !== 'rail')) break;
      i++;
    }
    if (i === first + WIDTH) return lane;
  }
  return throughStreet;
}

function rideRoute({ player, map, deployables }: GameView): RideRoute {
  const props = new Map<number, GameView['deployables'][number]['kind']>();
  for (const prop of deployables) props.set(cellAt(prop.x, prop.z), prop.kind);
  const street = rideLane(map, props);
  const blocked = (i: number) => {
    const kind = props.get(i);
    return map.tiles[i].solid || kind === 'barrier' || kind === 'planter';
  };
  const walk = new Flow();
  for (let i = 0; i < map.tiles.length; i++) {
    const tile = map.tiles[i];
    if (tile.z === street && !blocked(i)) walk.seed(i, 0);
  }
  walk.fill(blocked);
  const points: Point[] = [player];
  let cell = cellAt(player.x, player.z);
  while (walk.distance[cell] > 1) {
    cell = walk.next(cell);
    points.push(map.tiles[cell]);
  }
  const curb = walk.distance[cell] >= 0 ? map.tiles[walk.next(cell)] : { x: player.x, z: street };
  const direction = points[points.length - 1].z <= street ? 1 : -1;
  points.push({ x: curb.x, z: street - 0.95 * direction });
  points.push({ x: curb.x, z: street - 0.28 * direction });

  let length = 0;
  for (let i = 1; i < points.length; i++)
    length += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
  const stop = { x: curb.x + direction * 0.34, z: street };
  return { points, length, stop, facing: (direction * Math.PI) / 2, direction };
}

const EXIT_EDGE = WIDTH / 2 + 9.5;

class MovingVan {
  readonly group = new T.Group();
  readonly passenger = new T.Object3D();
  aboard = false;
  travel = 0;
  private readonly hatch = sculpt(vanHatch);
  private readonly wheels = instancedSculpt(vanWheel, 4);
  private readonly axle = new T.Object3D();
  private route: RideRoute | undefined;
  private duration = 0;

  constructor() {
    this.group.add(sculpt(van), this.hatch, this.wheels);
    this.turnWheels(0);
  }

  update(game: GameView, reduced: boolean) {
    const early = game.phase === 'defeat';
    if (!early && game.phase !== 'eviction') {
      this.group.visible = false;
      this.route = undefined;
      this.aboard = false;
      this.travel = 0;
      return;
    }

    if (!this.route) {
      this.route = rideRoute(game);
      this.duration = game.timer;
    }
    const route = this.route;
    const progress = early ? 1 - game.timer / this.duration : game.stamp;
    const arrive = smooth(early ? 0.03 : 0.33, early ? 0.48 : 0.64, progress);
    const leave = smooth(early ? 0.68 : 0.79, 0.99, progress);
    const open = smooth(early ? 0.42 : 0.58, early ? 0.51 : 0.66, progress);
    const close = smooth(early ? 0.61 : 0.73, early ? 0.68 : 0.79, progress);
    const door = open * (1 - close);
    const direction = route.direction;
    const entrance = -direction * EXIT_EDGE;
    const exit = direction * EXIT_EDGE;
    const x = T.MathUtils.lerp(entrance, route.stop.x, arrive) + (exit - route.stop.x) * leave;
    this.group.position.set(x, 0, route.stop.z);
    this.group.rotation.y = route.facing;
    this.group.visible = arrive > 0 && leave < 1;
    this.hatch.position.set(door * 0.11, 0, door * -0.66);
    this.turnWheels(reduced ? 0 : Math.abs(x - entrance) / 0.265);

    const boarding = smooth(early ? 0.07 : 0.35, early ? 0.62 : 0.74, progress);
    this.travel = boarding * route.length;
    this.aboard = boarding >= 1;
    this.followPath(route, this.travel);
    this.passenger.position.y = smooth(0.91, 1, boarding) * 0.24;
  }

  private turnWheels(angle: number) {
    if (this.wheels.count && this.axle.rotation.x === angle) return;
    this.axle.rotation.x = angle;
    let index = 0;
    for (const x of [-0.56, 0.56]) {
      for (const z of [-0.85, 0.85]) {
        this.axle.position.set(x, 0.272, z);
        this.axle.updateMatrix();
        this.wheels.setMatrixAt(index++, this.axle.matrix);
      }
    }
    this.wheels.count = index;
    this.wheels.instanceMatrix.needsUpdate = true;
  }

  private followPath(route: RideRoute, distance: number) {
    const { points } = route;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const leg = Math.hypot(dx, dz);
      if (distance > leg && i < points.length - 1) {
        distance -= leg;
        continue;
      }
      const portion = leg > 0 ? Math.min(1, distance / leg) : 1;
      this.passenger.position.set(a.x + dx * portion, 0, a.z + dz * portion);
      this.passenger.rotation.y = Math.atan2(dx, dz);
      break;
    }
  }
}

export class Actors {
  readonly group = new T.Group();
  private readonly worker = new T.Group();
  private readonly body = sculpt(caretaker);
  private readonly legs = [sculpt(workerLeg), sculpt(workerLeg)];
  private readonly badge: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>;
  private readonly transport = new MovingVan();
  private readonly perfume = sculpt((paint) => {
    paint.part('bevel', 0, 0.27, 0, 0.39, 0.5, 0.28, clay);
    paint.box(0, 0.29, 0.14, 0.25, 0.235, 0.027, paper);
    paint.box(0, 0.325, 0.16, 0.15, 0.038, 0.015, clay);
    paint.box(0, 0.254, 0.16, 0.09, 0.021, 0.015, ink);
    paint.part('tube', 0, 0.55, 0, 0.155, 0.13, 0.155, gold);
    paint.box(0, 0.64, 0, 0.16, 0.13, 0.155, ink);
  });
  // Hub + rusted faceplate, folded sheet metal and finned motor blocks: three draws for every wreck.
  private readonly scrap = [
    instancedSculpt((p) => {
      p.part('tube', 0, 0, 0, 0.85, 0.53, 0.85, 0x72787e);
      p.part('tube', 0, 0.28, 0, 0.43, 0.13, 0.43, 0xf0f0eb);
    }, SCRAP_LIMIT),
    instancedSculpt((p) => {
      p.part('bevel', 0, 0, 0, 1.19, 0.13, 0.88, 0xffffff);
      p.part('box', 0.02, 0.135, 0.32, 0.91, 0.19, 0.15, 0xa2adb3, -0.26, 0, -0.14);
      p.box(-0.31, 0.098, -0.14, 0.14, 0.09, 0.14, 0xe7d9bb);
      p.box(0.29, 0.098, -0.14, 0.14, 0.09, 0.14, 0xe7d9bb);
    }, SCRAP_LIMIT),
    instancedSculpt((p) => {
      p.part('bevel', 0, 0, 0, 0.78, 0.43, 0.82, 0x6a7280);
      for (const x of [-0.25, 0, 0.25])
        p.part('box', x, 0.21, 0.24, 0.16, 0.31, 0.46, 0xe7d9bb, 0.47, 0, x * 0.9);
      p.box(0, 0.045, -0.41, 0.64, 0.12, 0.12, 0x434955);
    }, SCRAP_LIMIT),
  ];
  private readonly enemies = fleet(machines, MAX_UNITS);
  // Bolt-on salvage fittings share geometry across the entire crowd (at most two extra draws).
  private readonly mast = instancedSculpt((p) => {
    p.box(0, 0.1, 0, 0.046, 0.32, 0.046, ink);
    p.part('bevel', 0, 0.29, 0, 0.18, 0.13, 0.18, gold);
  }, MAX_UNITS);
  private readonly fins = instancedSculpt((p) => {
    for (const sign of [-1, 1])
      p.part('box', sign * 0.14, 0.055, 0, 0.075, 0.25, 0.22, 0xa2e0d6, -0.32, 0, sign * -0.22);
  }, MAX_UNITS);
  private readonly defenses = fleet(equipment, WIDTH * DEPTH);
  private readonly instances = [
    ...Object.values(this.enemies),
    ...Object.values(this.defenses),
    this.mast,
    this.fins,
  ];
  private readonly tools = new MachineTools();
  private readonly neighbors: Neighbors;
  private readonly brush = new T.Object3D();
  private readonly shade = new T.Color();
  private readonly damp = new T.Color(water);
  private readonly bars: VitalSigns;
  private readonly shadows = new GroundBatch(MAX_UNITS + NEIGHBOR_CAPACITY + 2, 0.28, 1, contact);
  private readonly danger = new Telegraphs();
  private readonly cursor = new GroundBatch(15, 0.86, 5);
  private readonly symbols = new GroundBatch(4, 0.94, 6, point);
  private readonly buildMarks = new GroundBatch(BUILD_MARK_LIMIT, 0.78, 5, groundRing(0.36, 0.5, 4));
  private readonly ghostMaterial = new T.MeshBasicMaterial({
    transparent: true,
    opacity: 0.43,
    depthWrite: false,
  });
  private readonly ghost: T.Mesh;

  constructor(facing: T.Quaternion) {
    this.badge = playerTag(facing);
    this.neighbors = new Neighbors(facing);
    this.bars = new VitalSigns(facing);
    this.ghost = new T.Mesh(this.defenses.planter.geometry, this.ghostMaterial);
    this.ghost.renderOrder = 7;
    this.worker.add(this.body, ...this.legs);
    this.legs[0].position.set(-0.164, 0.445, 0);
    this.legs[1].position.set(0.164, 0.445, 0);
    this.group.add(
      this.worker,
      this.badge,
      this.transport.group,
      this.perfume,
      this.ghost,
      this.bars.group,
    );
    this.group.add(this.cursor.mesh, this.symbols.mesh, this.shadows.mesh, this.buildMarks.mesh);
    this.group.add(this.danger.rings.mesh, this.danger.marks.mesh);
    this.group.add(this.neighbors.labels.mesh, ...this.neighbors.models);
    this.group.add(...this.instances, ...this.tools.meshes, ...this.scrap);
  }

  private animateWorker(game: GameView, time: number, reduced: boolean) {
    const { player, phase } = game;
    const leaving = phase === 'eviction' || phase === 'defeat';
    const ride = this.transport;
    ride.update(game, reduced);

    const dx = player.aim.x - player.x;
    const dz = player.aim.z - player.z;
    const moving = player.moving;
    let stride = moving ? Math.sin(time * 21) : 0;
    if (leaving && !reduced && !ride.aboard) stride = Math.sin(ride.travel * 8.5);
    const lift = reduced ? 0 : Math.abs(stride) * 0.065;
    if (leaving) {
      this.worker.position.copy(ride.passenger.position);
      this.worker.position.y += lift;
      this.worker.rotation.y = ride.passenger.rotation.y;
    } else {
      position(this.worker, player, lift);
      this.worker.rotation.y = Math.hypot(dx, dz) > 0.03 ? Math.atan2(dx, dz) : Math.PI;
    }
    this.worker.rotation.x = !reduced && phase === 'defeat' ? 0.12 : 0;
    this.worker.visible = phase !== 'summary' && !ride.aboard;
    this.badge.visible = !leaving && this.worker.visible;
    position(this.badge, player, 1.64 + lift);
    this.badge.material.color.setHex(player.hurt > 0 ? 0xf6a989 : 0xafecff);
    this.legs[0].rotation.x = stride * 0.55;
    this.legs[1].rotation.x = -stride * 0.55;
  }

  private shapeEnemy(enemy: Enemy, time: number, reduced: boolean) {
    const body = this.enemies[enemy.kind];
    const n = body.count++;
    const elapsed = reduced ? 0 : time;
    const step = elapsed * 8 + enemy.id * 2.39;
    const { mass } = UNITS[enemy.kind];
    let y = mass > 3 ? 0.017 : 0.036;
    const tracked = enemy.kind === 'sludge';
    if (enemy.kind === 'drone') y = enemy.windup > 0 ? 1 : 0.96 + Math.sin(step * 0.71) * 0.13;
    else if (tracked) y = reduced ? 0.018 : 0.018 + Math.sin(step * 1.47) * 0.008;
    else y *= 1 + Math.sin(step);
    this.brush.position.set(enemy.x, y, enemy.z);
    const heading = enemy.impact
      ? Math.atan2(enemy.impact.x - enemy.x, enemy.impact.z - enemy.z)
      : enemy.facing;
    const lean = reduced || mass >= 7 ? 0 : Math.sin(step) * (tracked ? 0.015 : 0.038 / mass);
    this.brush.rotation.set(0, heading, lean);
    const livery = enemy.livery;
    // Keep boss attachments registered to their chassis.
    const mini = enemy.airdropped ? 0.76 : 1;
    const width = mass > 3 ? 1 : 0.91 + ((livery >> 3) & 7) * 0.025;
    const height = mass > 3 ? 1 : 0.93 + ((livery >> 6) & 7) * 0.022;
    this.brush.scale.set(width * mini, height * mini, mini);
    this.brush.updateMatrix();
    body.setMatrixAt(n, this.brush.matrix);
    this.shade.setHex(ENAMELS[livery & 7]).lerp(this.damp, enemy.wet * 0.46);
    body.setColorAt(n, this.shade);
    this.tools.put(enemy, y, heading, reduced, this.shade);
    if (enemy.kind === 'clerk' || enemy.kind === 'courier' || enemy.kind === 'inspector') {
      const mount = (livery >> 9) & 3;
      if (mount > 1) return;
      const fitting = mount === 0 ? this.mast : this.fins;
      const roof = enemy.kind === 'clerk' ? 0.98 : enemy.kind === 'courier' ? 0.62 : 1.32;
      // Child-space transform follows the same bob and lean as the baked body.
      this.brush.translateY(roof * height * mini);
      this.brush.translateZ(-0.1 * mini);
      this.brush.updateMatrix();
      fitting.setMatrixAt(fitting.count++, this.brush.matrix);
    }
  }

  private drawFleet(game: GameView, time: number, reduced: boolean) {
    for (const mesh of this.instances) mesh.count = 0;
    for (const mesh of this.tools.meshes) mesh.count = 0;
    let shadow = 0;
    if (this.worker.visible) {
      const { x, z } = this.worker.position;
      this.shadows.at(shadow++, x, 0.051, z + 0.1, 0.91, 0.64, ink);
    }
    if (this.transport.group.visible) {
      const {
        position: { x, z },
        rotation: { y },
      } = this.transport.group;
      this.shadows.at(shadow++, x, 0.031, z, 1.55, 2.64, ink, y);
    }
    const residentCount = this.neighbors.show(game, time, reduced);
    for (let i = 0; i < residentCount; i++) {
      const at = game.residents[i];
      this.shadows.at(shadow++, at.x, 0.044, at.z + 0.07, 0.67, 0.46, ink);
    }
    const combat = game.phase === 'combat';
    for (const enemy of game.enemies) {
      this.shapeEnemy(enemy, time, reduced || !combat);
      const { radius, mass } = UNITS[enemy.kind];
      const mini = enemy.airdropped ? 0.76 : 1;
      this.shadows.at(
        shadow++,
        enemy.x + 0.08,
        0.045,
        enemy.z + 0.12,
        radius * 2.37 * mini,
        radius * 1.8 * mini,
        ink,
      );
      if (combat) this.danger.put(enemy, reduced);
      if (enemy.hp === enemy.capacity && mass < 7) continue;
      const y = METERS[enemy.kind] * mini;
      this.bars.put(
        enemy.x,
        y,
        enemy.z,
        radius * 2.4,
        enemy.hp / enemy.capacity,
        enemy.wet > 0.45 ? water : 0xf09969,
      );
    }
    this.danger.show();
    this.shadows.show(shadow);

    for (const prop of game.deployables) {
      const mesh = this.defenses[prop.kind];
      this.brush.position.set(prop.x, 0, prop.z);
      this.brush.rotation.set(0, 0, 0);
      this.brush.scale.set(1, 1, 1);
      this.brush.updateMatrix();
      mesh.setMatrixAt(mesh.count++, this.brush.matrix);
      if (prop.hp < prop.capacity)
        this.bars.put(prop.x, 1.0, prop.z, 0.83, prop.hp / prop.capacity, gold);
    }
    this.bars.show();
    this.uploadFleet(this.instances);
    this.uploadFleet(this.tools.meshes);
  }

  private uploadFleet(meshes: readonly T.InstancedMesh[]) {
    for (const mesh of meshes) {
      if (!mesh.count) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  private feedback(game: GameView, time: number, reduced: boolean, guide?: BuildFeedback) {
    const { build, player, phase, pickup } = game;
    const placement = guide?.preview;
    let available = 0;
    for (const point of guide?.suggestions ?? []) {
      if (placement?.at.x === point.x && placement.at.z === point.z) continue;
      const size = expandedDistrict ? 0.32 : 0.56;
      this.buildMarks.at(
        available++,
        point.x,
        0.06,
        point.z,
        size,
        size,
        expandedDistrict ? 0x366e62 : 0x278e68,
        Math.PI / 4,
      );
    }
    this.buildMarks.show(available);
    let n = 0;
    let marks = 0;
    this.ghost.visible = false;
    const active = phase === 'prep' || phase === 'combat';
    if (active && pickup) {
      const hover = reduced ? 0.21 : 0.21 + Math.sin(time * 4) * 0.11;
      position(this.perfume, pickup, hover);
      this.perfume.rotation.y = reduced ? 0.43 : time * 1.7;
      this.symbols.at(marks++, pickup.x, 0.06, pickup.z, 0.86, 0.86, gold);
    }
    this.perfume.visible = active && !!pickup;

    if (placement && build) {
      const { x, z } = placement.at;
      const hue = placement.valid ? 0x94e4a9 : 0xed6e64;
      this.ghost.visible = placement.valid || !expandedDistrict;
      this.ghost.geometry = this.defenses[build].geometry;
      this.ghostMaterial.color.setHex(hue);
      this.ghostMaterial.depthTest = placement.valid;
      position(this.ghost, placement.at, 0.031);
      for (const side of [-0.47, 0.47]) {
        this.cursor.at(n++, x + side, 0.065, z, 0.045, 0.94, hue);
        this.cursor.at(n++, x, 0.066, z + side, 0.94, 0.045, hue);
      }
      if (!placement.valid) {
        this.cursor.at(n++, x, 0.069, z, 0.049, 0.84, hue, Math.PI / 4);
        this.cursor.at(n++, x, 0.07, z, 0.049, 0.84, hue, -Math.PI / 4);
      }
    } else if (active && !build) {
      const { x, z } = player.aim;
      const range = Math.hypot(x - player.x, z - player.z);
      if (range > 0.8 && Math.abs(x) < WIDTH / 2 && Math.abs(z) < DEPTH / 2) {
        const hue = player.spraying ? water : blue;
        for (const edge of [-0.26, 0.26]) {
          this.cursor.at(n++, x + edge, 0.082, z, 0.19, 0.035, hue);
          this.cursor.at(n++, x, 0.082, z + edge, 0.035, 0.19, hue);
        }
        this.symbols.at(marks++, x, 0.084, z, 0.104, 0.104, paper);
      }
      if (range > 0.14) {
        const ux = (x - player.x) / range;
        const uz = (z - player.z) / range;
        const at = Math.min(range, 0.98);
        this.symbols.at(
          marks++,
          player.x + at * ux,
          0.067,
          player.z + at * uz,
          0.27,
          0.34,
          water,
          Math.atan2(ux, uz),
        );
      }
    }
    this.cursor.show(n);
    this.symbols.show(marks);
  }

  draw(game: GameView, time: number, reduced: boolean, guide?: BuildFeedback, title = false) {
    this.animateWorker(game, time, reduced);
    this.drawFleet(game, time, reduced);
    for (const mesh of this.scrap) mesh.count = 0;
    for (const p of game.scrap?.parts ?? []) {
      if (reduced && p.shape !== 1) continue;
      const mesh = this.scrap[p.shape];
      const n = mesh.count++;
      const shrink = Math.min(1, (p.life - p.age) * 2.8);
      this.brush.scale.setScalar(p.size * shrink);
      if (reduced) {
        this.brush.position.set(p.originX, 0.08, p.originZ);
        this.brush.rotation.set(0, p.originX * 3, 0);
      } else {
        this.brush.position.set(p.x, p.y, p.z);
        this.brush.rotation.set(p.angle, p.angle * 0.6, p.angle * 0.33);
      }
      this.brush.updateMatrix();
      mesh.setMatrixAt(n, this.brush.matrix);
      mesh.setColorAt(n, this.shade.setHex(p.color));
    }
    this.uploadFleet(this.scrap);
    this.neighbors.labels.mesh.visible = !title;
    this.feedback(game, time, reduced, guide);
  }
}
