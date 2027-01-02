import { ramFinisherTarget, rustStrength } from './corrosion';
import { SCRAP_LIMIT } from './enemy-scrap';
import { BUILD_MARK_LIMIT, FOOTPRINT_LIMIT, type BuildFeedback } from './build-guide';
import * as T from 'three';
import { IMPACTS, MAX_ENEMIES as MAX_UNITS, MELEE_REACH_SCALE, meleeWindup, UNITS } from './content';
import type { Enemy, GameView, Point } from './model';
import type { Status } from './expansion/contracts';
import { MachineWarnings } from './view-threats';
import { EVACUATION } from './game';
import { wetTint } from './soak';
import { Ejection, showEjection } from './view-ejection';
import { cabHeading, RescueMech } from './view-mech';
import { oxideNoise } from './view-oxide';
import { XRay } from './view-xray';
import { cellAt, DEPTH, Flow, WIDTH } from './world';
import {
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
  type SculptMesh,
} from './view-craft';
import {
  craneCable,
  craneHook,
  developerBoom,
  equipment,
  fundVault,
  machines,
  marketStamp,
  permitStamp,
  rollerDrum,
  van,
  vanHatch,
  vanWheel,
} from './view-models';

// Enamel washes multiply the original vertex colors, preserving each machine's identity.
const ENAMELS = [0xe8f2ff, 0xa2e4e6, 0xffc7cf, 0xcac9ff, 0xcbdeff, 0xb9d7ff, 0xffffff, 0xe7c2ef];
const contact = groundRing(0, 0.5, 16);
const ringInset = 0.924;
const wire = groundRing(ringInset / 2, 0.5, 32);
const point = groundRing(0, 0.5, 4);
const plane = new T.PlaneGeometry(1, 1);
const METERS: Partial<Record<Enemy['kind'], number>> = {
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

function instancedSculpt(recipe: ((paint: Sculpt) => void) | SculptMesh, capacity: number, name = '') {
  const { geometry, material } = typeof recipe === 'function' ? sculpt(recipe) : recipe;
  const mesh = new T.InstancedMesh(geometry, material, capacity);
  mesh.count = 0;
  mesh.name = name;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.frustumCulled = false;
  return mesh;
}

function fleet<K extends string>(recipes: Record<K, (paint: Sculpt) => void>, capacity: number) {
  const keys = Object.keys(recipes) as K[];
  const indexed = {} as Record<K, T.InstancedMesh>;
  for (const kind of keys) indexed[kind] = instancedSculpt(recipes[kind], capacity, `equipment-${kind}`);
  return indexed;
}

function corrodingFleet(xray: XRay) {
  const bodies: Partial<Record<Enemy['kind'], T.InstancedMesh>> = {};
  const clerk = sculpt(machines.clerk);
  const material = clerk.material.clone();
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      `
      attribute vec3 hullRust;
      varying vec3 vHullRust;
      varying vec3 vRustPoint;
    ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvHullRust = hullRust;\nvRustPoint = position;',
      );
    shader.fragmentShader =
      `
      varying vec3 vHullRust;
      varying vec3 vRustPoint;
      ${oxideNoise}
    ` +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
      #include <color_fragment>
      // Recolor by luminance: multiplying a red or copper hull by blue would turn it black.
      if(vHullRust.z > .0) {
        float tone = dot(diffuseColor.rgb, vec3(.299, .587, .114));
        vec3 blue = vec3(.006, .085, .27) + tone * vec3(.05, .64, 1.15);
        diffuseColor.rgb = mix(diffuseColor.rgb, blue, .87 * clamp(vHullRust.z, 0., 1.));
      }
      if(vHullRust.x > .0) {
        vec2 p = vRustPoint.xz + vRustPoint.y * vec2(.58,.73) + vHullRust.y;
        float field = oxideClusters(p * .9);
        float threshold = mix(.84,.34,clamp(vHullRust.x,0.,1.));
        float oxideMask = smoothstep(threshold-.045,threshold+.045,field);
        float crust = smoothstep(.34,.7,field + oxideNoise(p*18.)*.15);
        float pits = oxideHash(floor(p*70.));
        diffuseColor.rgb = mix(diffuseColor.rgb, oxideColor(crust,pits), oxideMask * .92);
      }
    `,
      );
  };
  const demand: Partial<Record<Enemy['kind'], number>> = {};
  const visible: T.InstancedMesh[] = [];

  function resize(kind: Enemy['kind'], count: number, group: T.Group) {
    const old = bodies[kind];
    if (old && count <= old.instanceMatrix.count) return;
    if (old) {
      xray.forget(old);
      group.remove(old);
      old.dispose();
      old.geometry.dispose();
    }
    const capacity = Math.min(MAX_UNITS, 2 ** Math.ceil(Math.log2(count)));
    const body = instancedSculpt(kind === 'clerk' ? clerk : machines[kind], capacity);
    body.name = `machine-${kind}`;
    body.material = material;
    bodies[kind] = body;
    group.add(body);
    const rust = new T.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    body.geometry.setAttribute('hullRust', rust.setUsage(T.DynamicDrawUsage));
  }
  function prepare(enemies: readonly Enemy[], group: T.Group) {
    for (const mesh of visible) mesh.count = 0;
    visible.length = 0;
    for (const { kind } of enemies) demand[kind] = (demand[kind] ?? 0) + 1;
    for (const { kind } of enemies) {
      const count = demand[kind];
      if (!count) continue;
      resize(kind, count, group);
      visible.push(bodies[kind]!);
      demand[kind] = 0;
    }
  }
  function sync() {
    for (const kind in bodies) {
      const body = bodies[kind as Enemy['kind']];
      if (body) xray.sync(body);
    }
  }
  return { bodies, visible, prepare, sync };
}

function finisherBadge() {
  const positions: number[] = [];
  const colors: number[] = [];
  // Two gold downward chevrons, each outlined so the cue also reads on pale roofs.
  const shape = (y: number, width: number, depth: number, color: number) => {
    const points = [
      [-0.29, y + 0.13],
      [0, y - 0.04],
      [0.29, y + 0.13],
      [0.29, y + 0.13 - width],
      [0, y - 0.04 - width],
      [-0.29, y + 0.13 - width],
    ];
    const tint = new T.Color(color);
    for (const i of [0, 5, 1, 1, 5, 4, 1, 4, 2, 2, 4, 3]) {
      positions.push(...points[i], depth);
      colors.push(tint.r, tint.g, tint.b);
    }
  };
  for (const y of [0.06, 0.29]) {
    shape(y, 0.19, 0, ink);
    shape(y - 0.038, 0.112, 0.012, 0xffdf55);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  const mesh = new T.InstancedMesh(
    geo,
    new T.MeshBasicMaterial({ vertexColors: true, depthWrite: false, side: T.DoubleSide }),
    MAX_UNITS,
  );
  mesh.name = 'ram-finisher-chevrons';
  mesh.renderOrder = 7;
  return mesh;
}

class VitalSigns {
  readonly group = new T.Group();
  private readonly brush = new T.Object3D();
  private readonly tint = new T.Color();
  private readonly back: T.InstancedMesh;
  private readonly bars: T.InstancedMesh;
  private readonly finishers = finisherBadge();
  private count = 0;
  private ready = 0;

  constructor(facing: T.Quaternion) {
    const material = new T.MeshBasicMaterial({ depthWrite: false });
    this.back = new T.InstancedMesh(plane, material, MAX_UNITS + WIDTH * DEPTH);
    this.bars = new T.InstancedMesh(plane, material, this.back.instanceMatrix.count);
    for (const deck of [this.back, this.bars, this.finishers]) {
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
    this.back.setColorAt(n, this.tint.setHex(0x060e19));

    const fill = (length - 0.064) * hp;
    this.brush.position.set(x - (length - 0.064 - fill) / 2, y + 0.011, z + 0.011);
    this.brush.scale.set(fill, 0.061, 1);
    this.brush.updateMatrix();
    this.bars.setMatrixAt(n, this.brush.matrix);
    this.bars.setColorAt(n, this.tint.setHex(color));
  }

  markFinisher(x: number, y: number, z: number, radius: number) {
    this.brush.position.set(x, y + 0.28, z + 0.06);
    this.brush.scale.setScalar(Math.max(0.9, Math.min(1.65, radius * 1.35)));
    this.brush.updateMatrix();
    this.finishers.setMatrixAt(this.ready++, this.brush.matrix);
  }

  show() {
    this.finishers.count = this.ready;
    this.ready = 0;
    if (this.finishers.count) this.finishers.instanceMatrix.needsUpdate = true;
    this.back.count = this.bars.count = this.count;
    this.count = 0;
    if (!this.back.count) return;
    for (const mesh of [this.back, this.bars]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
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
  permit: 0xff9659,
  fund: 0xffd268,
  market: 0xff7187,
  developer: 0xffbb52,
  drone: 0xff85c4,
};

class Telegraphs {
  readonly rings = new GroundBatch(MAX_UNITS * 4, 0.94, 5, wire);
  // Two rails, a bed and up to eight pairs of arrows per eight-tile Roller.
  readonly marks = new GroundBatch(MAX_UNITS * 19, 0.86, 5);
  private ringCount = 0;
  private markCount = 0;

  put(enemy: Enemy, reduced: boolean) {
    if (enemy.roll) {
      if (enemy.hp > 0) this.corridor(enemy, enemy.roll);
      return;
    }
    if (enemy.windup <= 0) return;
    const info = IMPACTS[enemy.kind];
    if (!info || !enemy.impact) {
      const { radius } = UNITS[enemy.kind];
      this.ring(enemy, (radius + 0.76) * MELEE_REACH_SCALE, enemy.kind === 'courier' ? 0xff8559 : gold);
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

  private corridor(enemy: Enemy, { dx, dz, length }: NonNullable<Enemy['roll']>) {
    if (length <= 0) return;
    const yaw = Math.atan2(dx, dz);
    const radius = UNITS.dozer.radius;
    const x = enemy.x + dx * length * 0.5;
    const z = enemy.z + dz * length * 0.5;
    const color = enemy.windup > 0 ? 0xffd344 : 0xff8559;
    this.marks.at(this.markCount++, x, 0.062, z, radius * 2, length, 0x151425, yaw);

    for (let side = -1; side <= 1; side += 2) {
      const edge = (radius - 0.06) * side;
      this.marks.at(this.markCount++, x + dz * edge, 0.063, z - dx * edge, 0.08, length, color, yaw);
      // Work back from the clipped nose, leaving both tips inside the clear lane.
      for (let at = length - 0.24; at >= 0.24; at -= 1) {
        const cx = enemy.x + dx * at + dz * side * 0.21;
        const cz = enemy.z + dz * at - dx * side * 0.21;
        this.marks.at(this.markCount++, cx, 0.064, cz, 0.52, 0.16, color, yaw + side * 0.55);
      }
    }
  }

  private ring(at: Point, radius: number, color: number) {
    const diameter = radius * 2;
    // Keep the outside edge at the hit radius. The inside keyline stays legible on snow.
    const inner = diameter * ringInset;
    this.rings.at(this.ringCount++, at.x, 0.058, at.z, inner, inner, 0x221b36);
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
  private readonly permit = instancedSculpt(permitStamp, MAX_UNITS, 'tool-permit');
  private readonly fund = instancedSculpt(fundVault, MAX_UNITS, 'tool-fund');
  private readonly market = instancedSculpt(marketStamp, MAX_UNITS, 'tool-market');
  private readonly boom = instancedSculpt(developerBoom, MAX_UNITS, 'tool-boom');
  private readonly cable = instancedSculpt(craneCable, MAX_UNITS, 'tool-cable');
  private readonly hook = instancedSculpt(craneHook, MAX_UNITS, 'tool-hook');
  readonly meshes = [this.permit, this.fund, this.market, this.boom, this.cable, this.hook];
  private readonly joint = new T.Object3D();

  put(enemy: Enemy, y: number, heading: number, reduced: boolean, color: T.Color) {
    const { kind, windup, impact } = enemy;
    const setup = IMPACTS[kind];
    if (!setup || kind === 'drone') return;
    const duration = enemy.threat?.duration ?? (impact ? setup.windup : meleeWindup(kind));
    const charge = windup > 0 ? Math.max(0, 1 - windup / duration) : 0;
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
  private readonly body;
  private readonly hatch;
  private readonly wheels = instancedSculpt(vanWheel, 4);
  private readonly axle = new T.Object3D();
  private readonly route: RideRoute;
  private readonly duration: number;

  constructor(game: GameView) {
    const { district } = game.map;
    this.route = rideRoute(game);
    this.duration = game.timer;
    this.body = sculpt((p) => van(p, district));
    this.hatch = sculpt((p) => vanHatch(p, district));
    this.group.add(this.body, this.hatch, this.wheels);
    this.turnWheels(0);
  }

  dispose() {
    this.body.geometry.dispose();
    this.hatch.geometry.dispose();
    this.wheels.geometry.dispose();
    this.wheels.dispose();
  }

  update(game: GameView, reduced: boolean) {
    const early = game.phase === 'defeat';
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
  private readonly xray = new XRay();
  private readonly rig = new RescueMech();
  private readonly worker = this.rig.group;
  private readonly badge: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>;
  private transport?: MovingVan;
  private ejection?: Ejection;
  get cameraLift() {
    return this.ejection?.group.visible ? this.ejection.cameraLift : 0;
  }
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
  private readonly enemies = corrodingFleet(this.xray);
  // Bolt-on salvage fittings share geometry across the entire crowd (at most two extra draws).
  private readonly mast = instancedSculpt(
    (p) => {
      p.box(0, 0.1, 0, 0.046, 0.32, 0.046, ink);
      p.part('bevel', 0, 0.29, 0, 0.18, 0.13, 0.18, gold);
    },
    MAX_UNITS,
    'enemy-mast',
  );
  private readonly fins = instancedSculpt(
    (p) => {
      for (const sign of [-1, 1])
        p.part('box', sign * 0.14, 0.055, 0, 0.075, 0.25, 0.22, 0xa2e0d6, -0.32, 0, sign * -0.22);
    },
    MAX_UNITS,
    'enemy-fins',
  );
  private readonly drum = instancedSculpt(rollerDrum, MAX_UNITS, 'road-roller-drum');
  private readonly warnings = new MachineWarnings();
  private readonly defenses = fleet(equipment, WIDTH * DEPTH);
  private readonly instances = [...Object.values(this.defenses), this.mast, this.fins, this.drum];
  private readonly tools = new MachineTools();
  private readonly brush = new T.Object3D();
  private readonly shade = new T.Color();
  private readonly stunned = new T.Color(0x54f0ca);
  private readonly damp = new T.Color(water);
  private readonly bars: VitalSigns;
  private readonly shadows = new GroundBatch(MAX_UNITS + 2, 0.28, 1, contact);
  private readonly danger = new Telegraphs();
  private readonly cursor = new GroundBatch(15, 0.86, 5);
  private readonly symbols = new GroundBatch(4, 0.94, 6, point);
  private readonly buildMarks = new GroundBatch(BUILD_MARK_LIMIT, 0.78, 5, groundRing(0.36, 0.5, 4));
  private readonly circuit = new GroundBatch(2 * FOOTPRINT_LIMIT, 0.94, 5, groundRing(0.39, 0.5, 12));
  private readonly ghostMaterial = new T.MeshBasicMaterial({
    transparent: true,
    opacity: 0.43,
    depthWrite: false,
  });
  private readonly ghost: T.Mesh;

  constructor(facing: T.Quaternion) {
    this.badge = playerTag(facing);
    this.bars = new VitalSigns(facing);
    this.ghost = new T.Mesh(this.defenses.planter.geometry, this.ghostMaterial);
    this.ghost.renderOrder = 7;
    this.group.add(this.worker, this.badge, this.perfume, this.ghost, this.bars.group);
    this.group.add(this.cursor.mesh, this.symbols.mesh, this.shadows.mesh, this.buildMarks.mesh);
    this.circuit.mesh.name = 'switchbox-footprint';
    this.group.add(this.circuit.mesh);
    this.group.add(this.warnings.group);
    this.danger.marks.mesh.name = 'enemy-telegraph-marks';
    this.group.add(this.danger.rings.mesh, this.danger.marks.mesh);
    this.group.add(...this.instances, ...this.tools.meshes, ...this.scrap);
    this.perfume.name = 'gear-pickup';
    this.xray.mirror(this.perfume);
    this.xray.mirrorTree(this.worker);
    for (const mesh of this.instances) this.xray.mirror(mesh);
    for (const mesh of this.tools.meshes) this.xray.mirror(mesh);
  }

  clearRide() {
    if (!this.transport) return;
    this.group.remove(this.transport.group);
    this.transport.dispose();
    this.transport = undefined;
  }

  private animateWorker(game: GameView, time: number, reduced: boolean) {
    const { player, phase } = game;
    if (showEjection(game)) {
      this.clearRide();
      this.worker.visible = this.badge.visible = false;
      if (!this.ejection) {
        this.ejection = new Ejection();
        this.group.add(this.ejection.group);
      }
      this.ejection.group.visible = true;
      position(this.ejection.group, player);
      this.ejection.draw(EVACUATION - game.timer, reduced);
      return;
    }
    if (this.ejection) this.ejection.group.visible = false;
    const leaving = phase === 'eviction' || phase === 'defeat';
    let stride = player.moving ? Math.sin(time * 16) : 0;
    if (leaving) {
      if (!this.transport) {
        this.transport = new MovingVan(game);
        this.group.add(this.transport.group);
      }
      const ride = this.transport;
      ride.update(game, reduced);
      if (!ride.aboard) stride = Math.sin(ride.travel * 7.5);
      this.worker.position.copy(ride.passenger.position);
      this.worker.rotation.y = ride.passenger.rotation.y;
    } else {
      this.clearRide();
      position(this.worker, player);
      this.worker.rotation.y = cabHeading(player);
    }
    this.worker.rotation.x = !reduced && phase === 'defeat' ? 0.12 : 0;
    this.worker.visible = phase !== 'summary' && !this.transport?.aboard;
    this.badge.visible = !leaving && this.worker.visible;
    position(this.badge, player, 1.88);
    this.badge.material.color.setHex(player.hurt > 0 ? 0xff7187 : 0x8dffe7);
    this.rig.pose(player, stride, reduced, leaving);
  }

  private shapeEnemy(enemy: Enemy, time: number, reduced: boolean, status?: Status) {
    const body = this.enemies.bodies[enemy.kind]!;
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
    let heading = enemy.facing;
    if (enemy.roll) heading = Math.atan2(enemy.roll.dx, enemy.roll.dz);
    else if (enemy.impact) heading = Math.atan2(enemy.impact.x - enemy.x, enemy.impact.z - enemy.z);
    const lean = reduced || mass >= 7 ? 0 : Math.sin(step) * (tracked ? 0.015 : 0.038 / mass);
    const phase = status?.phase;
    const spent = phase === 'recovery' || phase === 'exit' || phase === 'severed' || phase === 'exposed';
    const braced = status?.attacking && !spent;
    if (braced && status.aim) heading = Math.atan2(status.aim.x - enemy.x, status.aim.z - enemy.z);
    const pitch = spent ? 0.17 : braced ? -0.11 : 0;
    const dent = enemy.hp < enemy.capacity * 0.4 && !METERS[enemy.kind] ? 0.1 : 0;
    this.brush.rotation.set(pitch, heading, lean + dent);
    const livery = enemy.livery;
    // Keep boss attachments registered to their chassis.
    const mini = enemy.airdropped ? 0.76 : 1;
    const width = mass > 3 ? 1 : 0.91 + ((livery >> 3) & 7) * 0.025;
    const height = mass > 3 ? 1 : 0.93 + ((livery >> 6) & 7) * 0.022;
    this.brush.scale.set(width * mini, height * mini, mini);
    this.brush.updateMatrix();
    body.setMatrixAt(n, this.brush.matrix);
    if (enemy.roller && enemy.hp > 0) this.drum.setMatrixAt(this.drum.count++, this.brush.matrix);
    const wet = wetTint(enemy.wet, enemy.soak);
    this.shade.setHex(ENAMELS[livery & 7]);
    body.geometry
      .getAttribute('hullRust')
      .setXYZ(n, rustStrength(enemy.corrosion), (enemy.id % 127) * 1.17, wet);
    if (spent) this.shade.multiplyScalar(0.72);
    if (enemy.stun) this.shade.lerp(this.stunned, 0.74);
    body.setColorAt(n, this.shade);
    if (wet > 0) this.shade.lerp(this.damp, 0.8 * wet);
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
      this.shadows.at(shadow++, x, 0.051, z + 0.1, 1.29, 0.925, ink);
    }
    if (this.transport?.group.visible) {
      const {
        position: { x, z },
        rotation: { y },
      } = this.transport.group;
      this.shadows.at(shadow++, x, 0.031, z, 1.55, 2.64, ink, y);
    }
    const combat = game.phase === 'combat';
    this.enemies.prepare(game.enemies, this.group);
    this.warnings.draw(game);
    for (const enemy of game.enemies) {
      this.shapeEnemy(enemy, time, reduced || !combat, game.statuses?.get(enemy.id));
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
      const ready =
        combat &&
        enemy.hp > 0 &&
        ramFinisherTarget(game.survivors?.grinding, mass, enemy.kind, enemy.corrosion);
      const wet = enemy.wet > 0;
      if (!wet && enemy.hp === enemy.capacity && mass < 7 && !ready) continue;
      const y = (METERS[enemy.kind] ?? 1.7) * mini;
      if (ready) this.bars.markFinisher(enemy.x, y, enemy.z, radius);
      const dryColor = ready ? 0xffdf55 : rustStrength(enemy.corrosion) > 0 ? 0xed6521 : 0xff8595;
      this.bars.put(
        enemy.x,
        y,
        enemy.z,
        radius * 2.4,
        enemy.hp / enemy.capacity,
        wet ? water : dryColor,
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
        this.bars.put(prop.x, 1.0, prop.z, 0.83, prop.hp / prop.capacity, 0x8dffe7);
    }
    this.enemies.sync();
    for (const mesh of this.instances) this.xray.sync(mesh);
    for (const mesh of this.tools.meshes) this.xray.sync(mesh);
    this.bars.show();
    this.uploadFleet(this.enemies.visible);
    for (const body of this.enemies.visible)
      if (body.count) body.geometry.getAttribute('hullRust').needsUpdate = true;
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

  private previewLink(player: Point, head: Point, n: number) {
    const dx = head.x - player.x;
    const dz = head.z - player.z;
    const length = Math.hypot(dx, dz) / 9;
    const angle = Math.atan2(dx, dz);
    for (let i = 1; i <= 5; i++) {
      const x = player.x + (dx * i) / 6;
      const z = player.z + (dz * i) / 6;
      this.cursor.at(n++, x, 0.083, z, 0.095, length, 0x8dffe7, angle);
    }
    return n;
  }

  private showCircuit(game: GameView, footprint: BuildFeedback['footprint']) {
    let n = 0;
    if (footprint) {
      const { tiles } = game.map;
      for (let i = 0; i < footprint.count; i++) {
        const { x, z, wet } = tiles[footprint.possible[i]];
        const color = wet >= 0.25 ? 0x57b0f2 : 0x827fc2;
        this.circuit.at(n++, x, 0.073, z, 0.84, 0.84, color);
      }
      // Only a continuous wet path closes the inner contact.
      for (let i = 0; i < footprint.connected; i++) {
        const { x, z } = tiles[footprint.live[i]];
        this.circuit.at(n++, x, 0.074, z, 0.4, 0.4, 0xd5faff);
      }
    }
    if (n || this.circuit.mesh.count) this.circuit.show(n);
  }

  private feedback(game: GameView, time: number, reduced: boolean, guide?: BuildFeedback) {
    const { build, player, phase, pickup } = game;
    const placement = guide?.preview;
    let available = 0;
    for (const point of guide?.suggestions ?? []) {
      if (placement?.at.x === point.x && placement.at.z === point.z) continue;
      const size = 0.56;
      this.buildMarks.at(available++, point.x, 0.06, point.z, size, size, 0x278e68, Math.PI / 4);
    }
    this.buildMarks.show(available);
    this.showCircuit(game, guide?.footprint);
    let n = 0;
    let marks = 0;
    this.ghost.visible = false;
    const active = phase === 'prep' || phase === 'combat';
    if (active && pickup) {
      const hover = 1.55 + (reduced ? 0 : Math.sin(time * 4) * 0.11);
      position(this.perfume, pickup, hover);
      this.perfume.rotation.y = reduced ? 0.43 : time * 1.7;
      this.symbols.at(marks++, pickup.x, 0.06, pickup.z, 0.86, 0.86, gold);
    }
    this.perfume.visible = active && !!pickup;

    if (placement && build) {
      const { x, z } = placement.at;
      const hue = placement.valid ? 0x94e4a9 : 0xed6e64;
      this.ghost.visible = true;
      this.ghost.geometry = this.defenses[build].geometry;
      this.ghostMaterial.color.setHex(hue);
      this.ghostMaterial.depthTest = placement.valid;
      position(this.ghost, placement.at, 0.031);
      for (const side of [-0.47, 0.47]) {
        this.cursor.at(n++, x + side, 0.065, z, 0.045, 0.94, hue);
        this.cursor.at(n++, x, 0.066, z + side, 0.94, 0.045, hue);
      }
      if (placement.linked) n = this.previewLink(player, placement.at, n);
      if (!placement.valid) {
        this.cursor.at(n++, x, 0.069, z, 0.049, 0.84, hue, Math.PI / 4);
        this.cursor.at(n++, x, 0.07, z, 0.049, 0.84, hue, -Math.PI / 4);
      }
    } else if (active && !build) {
      const { x, z } = player.aim;
      const range = Math.hypot(x - player.x, z - player.z);
      if (range > 0.8 && Math.abs(x) < WIDTH / 2 && Math.abs(z) < DEPTH / 2) {
        const hue = player.spraying ? water : 0x8dffe7;
        for (const edge of [-0.26, 0.26]) {
          this.cursor.at(n++, x + edge, 0.081, z, 0.25, 0.094, 0x060e19);
          this.cursor.at(n++, x, 0.081, z + edge, 0.094, 0.25, 0x060e19);
          this.cursor.at(n++, x + edge, 0.082, z, 0.19, 0.035, hue);
          this.cursor.at(n++, x, 0.082, z + edge, 0.035, 0.19, hue);
        }
        this.symbols.at(marks++, x, 0.084, z, 0.104, 0.104, 0xf3f9ff);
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

  draw(game: GameView, time: number, reduced: boolean, guide?: BuildFeedback) {
    this.animateWorker(game, time, reduced);
    if (this.worker.visible) this.xray.mirrorTree(this.worker);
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
    this.feedback(game, time, reduced, guide);
  }
}
