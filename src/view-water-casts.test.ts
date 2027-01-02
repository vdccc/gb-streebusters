import { expect, test } from 'bun:test';
import * as T from 'three';
import { Game } from './game';
import type { Footprint } from './expansion/contracts';
import type { Mutator } from './nozzles';
import { CastEffects } from './view-water-casts';

type MarkInput = Partial<Footprint> & {
  source: Footprint['source'];
  shape: Footprint['shape'];
  foam?: string;
  cells?: readonly { x: number; z: number }[];
  bubbles?: number;
  count?: number;
  [extra: string]: unknown;
};

function mark(input: MarkInput): Footprint {
  const x = input.x ?? 0;
  const z = input.z ?? 0;
  return {
    id: 1,
    x,
    z,
    end: input.end ?? { x, z },
    radius: 0.2,
    remaining: 1,
    duration: 1,
    ...input,
  } as Footprint;
}

function scene(marks: readonly Footprint[], reduced = false, mutator: Mutator = 'standard') {
  const game = new Game();
  game.phase = 'combat';
  game.effects.length = 0;
  game.player.mutator = mutator;
  for (const item of marks) game.effects.push(item);
  const group = new T.Group();
  const casts = new CastEffects(group);
  casts.draw(game, reduced);
  const mesh = (name: string) => group.getObjectByName(name) as T.InstancedMesh;
  return { game, group, casts, mesh };
}

function poses(mesh: T.InstancedMesh) {
  const matrix = new T.Matrix4();
  const position = new T.Vector3();
  const quaternion = new T.Quaternion();
  const scale = new T.Vector3();
  const result = [];
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, matrix);
    matrix.decompose(position, quaternion, scale);
    result.push({
      position: position.clone(),
      quaternion: quaternion.clone(),
      scale: scale.clone(),
      matrix: matrix.clone(),
    });
  }
  return result;
}

test('every cast pool uses translucent lit water, not opaque flat placeholder parts', () => {
  const group = new T.Group();
  new CastEffects(group);
  const names = group.children.map((child) => child.name);
  for (const name of [
    'Fitting paths',
    'Fitting rings',
    'Water collapse rings',
    'Water droplets',
    'Water spikes',
    'Water glaves',
    'Spiky balls',
    'Crosscut balls',
    'Crosscut spikes',
    'Baller wheels',
    'Water tori',
    'Water arcs',
    'Water columns',
    'Foam patches',
    'Foam bubble shells',
    'Foam bubbles',
    'Soap bubbles',
    'Enemy bubbles',
  ])
    expect(names).toContain(name);
  expect(names).not.toContain('Foam cotton');

  for (const child of group.children) {
    const mesh = child as T.InstancedMesh;
    const material = mesh.material as T.ShaderMaterial;
    expect(material).toBeInstanceOf(T.ShaderMaterial);
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(false);
    expect(material.uniforms.time).toBeDefined();
    expect(material.uniforms.opacity).toBeDefined();
    expect(material.uniforms.froth).toBeDefined();
    expect(material.uniforms.soap).toBeDefined();
    expect(mesh.geometry.type).not.toBe('BoxGeometry');
    expect(mesh.geometry.type).not.toBe('CylinderGeometry');
    expect(mesh.geometry.type).not.toBe('IcosahedronGeometry');
  }
  const soapMaterial = (group.getObjectByName('Soap bubbles') as T.InstancedMesh)
    .material as T.ShaderMaterial;
  expect(soapMaterial.uniforms.soap.value).toBe(1);
});

test('Foam Loom covers walls and mutator footprints with grouped light-blue bubble clusters', () => {
  const wall = scene([
    mark({
      source: 'W01',
      shape: 'line',
      foam: 'wall',
      x: 0,
      z: 0,
      end: { x: 12, z: 0 },
      radius: 0.375,
      duration: 300,
      remaining: 300,
    }),
  ]);
  const bubbles = wall.mesh('Foam bubbles');
  expect(bubbles.visible).toBe(true);
  expect(bubbles.count).toBeGreaterThan(60);
  expect(wall.mesh('Foam patches').count).toBeGreaterThan(10);
  const wallPoses = poses(bubbles);
  const radii = wallPoses.map((pose) => pose.scale.x / 2);
  expect(Math.min(...radii)).toBeLessThan(Math.max(...radii) * 0.75);
  expect(Math.max(...radii)).toBeLessThan(0.45);
  const xs = wallPoses.map((pose) => pose.position.x);
  expect(Math.min(...xs)).toBeLessThan(1);
  expect(Math.max(...xs)).toBeGreaterThan(11);
  expect(Math.max(...wallPoses.map((pose) => Math.abs(pose.position.z)))).toBeLessThan(0.85);

  const kinds = [
    mark({
      source: 'W01',
      shape: 'disk',
      foam: 'round',
      x: 0,
      z: 0,
      radius: 2.6,
      duration: 300,
      remaining: 300,
    }),
    mark({
      source: 'W01',
      shape: 'line',
      foam: 'cone',
      x: 0,
      z: 0,
      end: { x: 6, z: 0 },
      radius: 1.8,
      duration: 300,
      remaining: 300,
    }),
    mark({
      source: 'W01',
      shape: 'line',
      foam: 'strip',
      x: 0,
      z: 0,
      end: { x: 10, z: 0 },
      radius: 0.75,
      duration: 300,
      remaining: 300,
    }),
    mark({
      source: 'W01',
      shape: 'disk',
      foam: 'diluted',
      x: 0,
      z: 0,
      radius: 1.6,
      duration: 300,
      remaining: 300,
      cells: [
        { x: 0, z: 0 },
        { x: 1, z: 0 },
        { x: 0, z: 1 },
        { x: 1, z: 1 },
      ],
    }),
  ];
  for (const kind of kinds) {
    const view = scene([kind]);
    expect(view.mesh('Foam bubbles').count).toBeGreaterThanOrEqual(12);
    expect(view.mesh('Foam patches').count).toBeGreaterThanOrEqual(1);
  }
});

test('Foam Loom projectile is a translucent shell packed with glossy foam lumps', () => {
  const view = scene([
    mark({
      source: 'W01',
      shape: 'disk',
      x: 2,
      z: 4,
      radius: 0.4,
      duration: 1,
      remaining: 1,
    }),
  ]);
  expect(view.mesh('Foam bubble shells').count).toBe(1);
  expect(view.mesh('Foam bubbles').count).toBeGreaterThanOrEqual(4);
  expect(view.mesh('Foam bubbles').count).toBeLessThanOrEqual(8);
  const lumps = poses(view.mesh('Foam bubbles'));
  const shell = poses(view.mesh('Foam bubble shells'))[0];
  expect(shell.position.x).toBeCloseTo(2);
  expect(shell.position.z).toBeCloseTo(4);
  for (const lump of lumps) {
    expect(lump.position.distanceTo(shell.position)).toBeLessThan(shell.scale.x * 0.5);
  }
});

test('Baller rolls an upright treaded water wheel and keeps its burst ring', () => {
  const view = scene([
    mark({
      source: 'W03',
      shape: 'ring',
      x: 0,
      z: 0,
      end: { x: 1, z: 0 },
      radius: 0.8,
    }),
  ]);
  const wheels = view.mesh('Baller wheels');
  expect(wheels.count).toBe(1);
  expect(view.mesh('Water droplets').count).toBe(4);
  expect(view.mesh('Water spikes').count).toBe(0);
  const wheel = poses(wheels)[0];
  const side = new T.Vector3(0, 0, 1).applyQuaternion(wheel.quaternion);
  const travel = new T.Vector3(1, 0, 0).applyQuaternion(wheel.quaternion);
  expect(Math.abs(side.y)).toBeLessThan(0.02);
  expect(Math.abs(travel.y)).toBeLessThan(0.02);
  expect(Math.abs(Math.hypot(side.x, side.z) - 1)).toBeLessThan(0.02);
  expect(wheel.position.y).toBeGreaterThan(0.5);

  const larger = scene([
    mark({
      source: 'W03',
      shape: 'ring',
      x: 0,
      z: 0,
      end: { x: 1, z: 0 },
      radius: 1.6,
    }),
  ]);
  expect(poses(larger.mesh('Baller wheels'))[0].scale.x).toBeGreaterThan(wheel.scale.x * 1.7);

  const turned = scene([
    mark({
      source: 'W03',
      shape: 'ring',
      x: 0,
      z: 0,
      end: { x: 0, z: 1 },
      radius: 0.8,
    }),
  ]);
  const other = poses(turned.mesh('Baller wheels'))[0];
  expect(other.quaternion.angleTo(wheel.quaternion)).toBeGreaterThan(0.5);

  const burst = scene([
    mark({
      source: 'W03',
      shape: 'ring',
      x: 0,
      z: 0,
      radius: 1.2,
      duration: 8,
      remaining: 4,
    }),
  ]);
  expect(burst.mesh('Baller wheels').count).toBe(0);
  expect(burst.mesh('Water tori').count).toBe(1);
  expect(burst.mesh('Fitting rings').count).toBe(1);
  expect(burst.mesh('Water droplets').count).toBe(5);
});

test('Crosscut renders spiky water balls, tapered water cones and a lumping blackhole', () => {
  const ballScene = scene([mark({ source: 'W04', shape: 'disk', x: 0, z: 2, radius: 0.2 })]);
  const balls = ballScene.mesh('Crosscut balls');
  expect(balls.count).toBe(1);
  const ballGeometry = balls.geometry.getAttribute('position') as T.BufferAttribute;
  let spikes = 0;
  for (let i = 0; i < ballGeometry.count; i++) {
    if (Math.hypot(ballGeometry.getX(i), ballGeometry.getY(i), ballGeometry.getZ(i)) > 0.45) spikes++;
  }
  expect(spikes).toBeGreaterThan(16);

  const spikeScene = scene([
    mark({
      source: 'W04',
      shape: 'line',
      x: 0,
      z: 0,
      end: { x: 1.8, z: 0 },
      radius: 0.2,
      duration: 5,
      remaining: 5,
    }),
    ...Array.from({ length: 8 }, (_, i) => {
      const angle = (i / 8) * Math.PI * 2;
      return mark({
        source: 'W04',
        shape: 'line',
        id: 10 + i,
        x: 3,
        z: 3,
        end: { x: 3 + Math.cos(angle) * 2.6, z: 3 + Math.sin(angle) * 2.6 },
        radius: 0.2,
        duration: 7,
        remaining: 7,
      });
    }),
  ]);
  const cones = spikeScene.mesh('Crosscut spikes');
  expect(cones.count).toBe(9);
  expect(spikeScene.mesh('Water spikes').count).toBe(0);
  expect(spikeScene.mesh('Water droplets').count).toBe(0);
  const coneGeometry = cones.geometry.getAttribute('position') as T.BufferAttribute;
  let baseRadius = 0;
  let tipRadius = 0;
  for (let i = 0; i < coneGeometry.count; i++) {
    const y = coneGeometry.getY(i);
    const r = Math.hypot(coneGeometry.getX(i), coneGeometry.getZ(i));
    if (y < -0.3) baseRadius = Math.max(baseRadius, r);
    if (y > 0.3) tipRadius = Math.max(tipRadius, r);
  }
  expect(baseRadius).toBeGreaterThan(0.35);
  expect(tipRadius).toBeLessThan(0.2);
  const first = poses(cones)[0];
  const direction = new T.Vector3(0, 1, 0).applyQuaternion(first.quaternion);
  expect(direction.x).toBeGreaterThan(0.95);
  expect(first.position.y).toBeGreaterThan(0.4);

  const hole = scene([
    mark({
      source: 'W04',
      shape: 'line',
      id: 21,
      x: 0,
      z: 0,
      end: { x: 3, z: 0 },
      radius: 0.08,
      duration: 1,
      remaining: 1,
      spike: 'sticky',
      blob: 0.2,
      blobAt: 'end',
    }),
    mark({
      source: 'W04',
      shape: 'ring',
      id: 22,
      x: 0,
      z: 0,
      radius: 4.5,
      duration: 18,
      remaining: 12,
      collapse: true,
      cluster: true,
      lump: true,
      blob: 0.2,
    }),
    mark({
      source: 'W04',
      shape: 'ring',
      id: 23,
      x: 0,
      z: 0,
      radius: 2.4,
      duration: 1,
      remaining: 1,
      collapse: true,
      cluster: true,
      lump: true,
      phase: 'pull',
    }),
  ]);
  expect(hole.mesh('Water spikes').count).toBe(1);
  const drops = hole.mesh('Water droplets');
  expect(drops.count).toBeGreaterThanOrEqual(15);
  const blobPoses = poses(drops);
  expect(
    blobPoses.filter((pose) => pose.position.distanceTo(new T.Vector3(0, 0, 0)) < 4.5).length,
  ).toBeGreaterThanOrEqual(14);
  expect(hole.mesh('Water collapse rings').count).toBe(2);
  expect(hole.mesh('Fitting rings').count).toBe(0);

  const stuck = scene([
    mark({
      source: 'W04',
      shape: 'disk',
      x: 4,
      z: 4,
      radius: 0.16,
      duration: 4,
      remaining: 4,
      target: 3,
      spike: 'sticky',
      stuck: true,
      blob: 0.2,
      blobAt: 'end',
    }),
  ]);
  expect(stuck.mesh('Spiky balls').count).toBe(0);
  expect(stuck.mesh('Water droplets').count).toBeGreaterThanOrEqual(2);

  const growing = scene([
    mark({
      source: 'W04',
      shape: 'line',
      x: -1.6,
      z: 0,
      end: { x: 1, z: 0 },
      radius: 0.2,
      duration: 4,
      remaining: 4,
      spike: 'hedge',
      length: 2.6,
      traveled: 1,
    }),
  ]);
  const grown = poses(growing.mesh('Water spikes'))[0];
  expect(grown.position.x).toBeCloseTo(0.5);
  expect(grown.scale.y).toBeCloseTo(1);
});

test('basic Crosscut casts use standard water with lit blue accents and larger spiky bodies', () => {
  const view = scene([
    mark({
      source: 'W04',
      shape: 'disk',
      id: 1,
      x: 0,
      z: 0,
      radius: 0.2,
      ball: 'spiky',
      mode: 'base',
      spin: 0.4,
    }),
    mark({
      source: 'W04',
      shape: 'line',
      id: 2,
      x: 0,
      z: 0,
      end: { x: 0, z: 1 },
      radius: 0.2,
      duration: 4,
      remaining: 4,
      spike: 'side',
      length: 1.1,
      traveled: 0.4,
    }),
  ]);
  const balls = view.mesh('Crosscut balls');
  const spikes = view.mesh('Crosscut spikes');
  expect(balls.count).toBe(1);
  expect(spikes.count).toBe(1);
  const material = balls.material as T.ShaderMaterial;
  const generic = view.mesh('Spiky balls').material as T.ShaderMaterial;
  expect(material).toBe(spikes.material as T.ShaderMaterial);
  expect(material).not.toBe(generic);
  expect(material.uniforms.rich.value).toBe(0);
  expect(material.uniforms.opacity.value).toBe(generic.uniforms.opacity.value);
  expect(material.uniforms.froth.value).toBe(generic.uniforms.froth.value);
  expect(material.uniforms.soap.value).toBe(0);
  expect(material.uniforms.accent.value).toBe(1);
  const accent = material.uniforms.accentColor.value as T.Color;
  expect(accent.getHex()).toBe(0x4ad6ff);
  expect(accent.b).toBeGreaterThan(0.85);
  expect(generic.uniforms.rich.value).toBe(0);
  expect(generic.uniforms.accent.value).toBe(0);

  const tint = (mesh: T.InstancedMesh) => {
    const color = new T.Color();
    mesh.getColorAt(0, color);
    return color.getHex();
  };
  for (const hex of [tint(balls), tint(spikes)]) {
    expect(hex).toBe(0x4cd5fa);
  }

  const ball = poses(balls)[0];
  expect(ball.scale.x).toBeGreaterThan(0.7);
  const spike = poses(spikes)[0];
  expect(spike.scale.x).toBeGreaterThan(0.3);
  expect(spike.scale.y).toBeCloseTo(0.4);

  const hedge = scene([
    mark({
      source: 'W04',
      shape: 'disk',
      x: 0,
      z: 0,
      radius: 0.32,
      burst: 'hedge',
      spike: 'hedge',
    }),
    mark({
      source: 'W04',
      shape: 'line',
      id: 3,
      x: 0,
      z: 0,
      end: { x: 0, z: 1 },
      radius: 0.2,
      duration: 4,
      remaining: 4,
      spike: 'hedge',
      length: 1.1,
      traveled: 0.6,
    }),
  ]);
  expect(hedge.mesh('Spiky balls').count).toBe(1);
  expect(hedge.mesh('Water spikes').count).toBe(1);
  expect(hedge.mesh('Spiky balls').material).toBe(generic);
  expect(hedge.mesh('Water spikes').material).toBe(generic);
  expect(hedge.mesh('Crosscut balls').count).toBe(0);
  expect(hedge.mesh('Crosscut spikes').count).toBe(0);

  const hole = scene([
    mark({
      source: 'W04',
      shape: 'disk',
      x: 0,
      z: 0,
      radius: 0.32,
      ball: 'spiky',
      mode: 'blackhole',
    }),
  ]);
  expect(hole.mesh('Spiky balls').count).toBe(1);
  expect(hole.mesh('Spiky balls').material).toBe(generic);
  expect(hole.mesh('Crosscut balls').count).toBe(0);
});

test('Return Main is a four-crested water torus and Glaves spin double-pointed water spikes', () => {
  const ring = scene([
    mark({
      source: 'W05',
      shape: 'ring',
      x: 0,
      z: 0,
      end: { x: 0.5, z: 0 },
      radius: 0.45,
    }),
  ]);
  expect(ring.mesh('Water tori').count).toBe(1);
  expect(ring.mesh('Water spikes').count).toBe(4);
  const crests = poses(ring.mesh('Water spikes'));
  for (const crest of crests) expect(crest.position.y).toBeGreaterThan(0.25);
  const angles = crests.map((crest) => Math.atan2(crest.position.z, crest.position.x));
  expect(new Set(angles.map((angle) => angle.toFixed(2))).size).toBe(4);

  const travel = scene([
    mark({
      source: 'W05',
      shape: 'line',
      x: 0,
      z: 0,
      end: { x: 0.48, z: 0 },
      radius: 0.12,
    }),
  ]);
  expect(travel.mesh('Water glaves').count).toBe(1);
  const glaveGeometry = travel
    .mesh('Water glaves')
    .geometry.getAttribute('position') as T.BufferAttribute;
  let waist = 0;
  let ends = 0;
  for (let i = 0; i < glaveGeometry.count; i++) {
    const y = glaveGeometry.getY(i);
    const r = Math.hypot(glaveGeometry.getX(i), glaveGeometry.getZ(i));
    if (Math.abs(y) < 0.05) waist = Math.max(waist, r);
    if (Math.abs(y) > 0.45) ends = Math.max(ends, r);
  }
  expect(waist).toBeGreaterThan(0.35);
  expect(ends).toBeLessThan(0.12);

  const game = new Game();
  game.phase = 'combat';
  game.effects.length = 0;
  game.effects.push(
    mark({
      source: 'W05',
      shape: 'line',
      x: 0,
      z: 0,
      end: { x: 0.48, z: 0 },
      radius: 0.12,
    }),
  );
  const group = new T.Group();
  const casts = new CastEffects(group);
  casts.draw(game);
  const glaves = group.getObjectByName('Water glaves') as T.InstancedMesh;
  const first = poses(glaves)[0].quaternion.clone();
  casts.draw(game);
  const second = poses(glaves)[0].quaternion.clone();
  expect(second.angleTo(first)).toBeGreaterThan(0.1);

  const hub = scene([mark({ source: 'W05', shape: 'disk', x: 1, z: 1, radius: 0.2 })]);
  expect(hub.mesh('Water droplets').count).toBe(1);
  const paired = scene([
    mark({
      source: 'W05',
      shape: 'ring',
      x: 1,
      z: 1,
      end: { x: 1.4, z: 1 },
      radius: 0.45,
    }),
    mark({ source: 'W05', shape: 'disk', x: 1, z: 1, radius: 0.27 }),
  ]);
  expect(paired.mesh('Water droplets').count).toBe(0);

  const toroid = scene(
    Array.from({ length: 8 }, (_, segment) => {
      const angle = (segment / 8) * Math.PI * 2;
      return mark({
        source: 'W05',
        shape: 'ring',
        id: 100 + segment,
        x: Math.cos(angle) * 0.55,
        z: Math.sin(angle) * 0.55,
        end: { x: Math.cos(angle) * 0.77, z: Math.sin(angle) * 0.77 },
        radius: 0.22,
        toroid: true,
        waves: 4,
        wave: segment % 4,
        segment,
        segments: 8,
        ring: 0.55,
        angle,
        phase: 'out',
        spin: 0.4,
        centerX: 0,
        centerZ: 0,
      });
    }),
  );
  expect(toroid.mesh('Water tori').count).toBe(1);
  expect(toroid.mesh('Water spikes').count).toBe(4);
  expect(toroid.mesh('Water tori').visible).toBe(true);
});

test('Hydrogenic draws iridescent soap bubbles in flight and little blue balls on attached targets', () => {
  const cloud = scene([mark({ source: 'W06', shape: 'disk', x: 2, z: 3, radius: 0.6 })]);
  const soap = cloud.mesh('Soap bubbles');
  expect(soap.count).toBeGreaterThanOrEqual(4);
  const cloudPoses = poses(soap);
  for (const pose of cloudPoses) expect(pose.position.y).toBeGreaterThan(0.35);

  const flight = scene(
    Array.from({ length: 3 }, (_, i) =>
      mark({
        source: 'W06',
        shape: 'disk',
        id: 40 + i,
        x: 2 + i * 0.3,
        z: 3 + i * 0.4,
        radius: 0.14,
        bubble: true,
        bubbleId: 1 + i,
        fan: i,
      }),
    ),
  );
  expect(flight.mesh('Soap bubbles').count).toBe(3);
  expect(flight.mesh('Fitting rings').count).toBe(0);
  for (const pose of poses(flight.mesh('Soap bubbles'))) {
    expect(pose.position.y).toBeGreaterThan(0.5);
    expect(pose.scale.x).toBeGreaterThan(0.25);
  }

  const single = scene([
    mark({
      source: 'W06',
      shape: 'disk',
      id: 5,
      x: 5,
      z: 5,
      radius: 0.45,
      duration: 4,
      remaining: 4,
      target: 7,
      bubbles: 1,
    }),
  ]);
  expect(single.mesh('Enemy bubbles').count).toBe(1);

  const swarm = scene([
    mark({
      source: 'W06',
      shape: 'disk',
      id: 6,
      x: 5,
      z: 5,
      radius: 0.45,
      duration: 4,
      remaining: 4,
      target: 8,
      bubbles: 30,
    }),
  ]);
  const attached = swarm.mesh('Enemy bubbles');
  expect(attached.count).toBe(5);
  const cluster = scene([
    mark({
      source: 'W06',
      shape: 'disk',
      id: 7,
      x: 2,
      z: 2,
      radius: 0.16,
      target: 5,
      bubbles: 5,
      attached: 5,
    }),
  ]);
  expect(cluster.mesh('Enemy bubbles').count).toBe(2);
  for (const ball of poses(attached)) {
    const gap = Math.hypot(ball.position.x - 5, ball.position.z - 5);
    expect(gap).toBeGreaterThan(0.25);
    expect(gap).toBeLessThan(1.2);
    expect(ball.position.y).toBeGreaterThan(0.4);
  }

  const oldRing = scene([
    mark({
      source: 'W06',
      shape: 'ring',
      x: 4,
      z: 4,
      radius: 0.45,
      duration: 4,
      remaining: 4,
      target: 9,
    }),
  ]);
  expect(oldRing.mesh('Enemy bubbles').count).toBeGreaterThanOrEqual(1);

  const chain = scene([
    mark({
      source: 'W06',
      shape: 'disk',
      x: 1,
      z: 1,
      radius: 2.4,
      duration: 10,
      remaining: 10,
    }),
  ]);
  expect(chain.mesh('Soap bubbles').count).toBeGreaterThanOrEqual(6);
  expect(chain.mesh('Fitting rings').count).toBe(2);
  expect(chain.mesh('Foam patches').count).toBe(1);
});

test('Standpipe washes rise and needle streams in water and curls fan spokes into arcs', () => {
  const fan = scene(
    [
      mark({
        source: 'W08',
        shape: 'line',
        id: 2,
        x: 0,
        z: 0,
        end: { x: 3.5, z: 1 },
        radius: 0.2,
      }),
    ],
    false,
    'M30',
  );
  expect(fan.mesh('Water arcs').count).toBe(1);
  expect(fan.mesh('Water droplets').count).toBe(3);
  expect(fan.mesh('Fitting rings').count).toBe(1);
  expect(fan.mesh('Fitting paths').count).toBe(0);
  const arcPosition = poses(fan.mesh('Water arcs'))[0].position;
  expect(arcPosition.y).toBeGreaterThan(0.7);

  const needle = scene([
    mark({
      source: 'W08',
      shape: 'line',
      id: 2,
      x: 0,
      z: 0,
      end: { x: 0.8, z: 0 },
      radius: 0.2,
    }),
  ]);
  expect(needle.mesh('Fitting paths').count).toBe(1);
  expect(needle.mesh('Water arcs').count).toBe(0);
  expect(needle.mesh('Water droplets').count).toBe(1);

  const riser = scene([
    mark({
      source: 'W08',
      shape: 'line',
      id: 1,
      x: 0,
      z: 0,
      end: { x: 0, z: 4 },
      radius: 0.04,
    }),
  ]);
  expect(riser.mesh('Fitting paths').count).toBe(1);
  expect(riser.mesh('Water columns').count).toBe(1);
  expect(riser.mesh('Fitting rings').count).toBe(2);
  expect(riser.mesh('Water droplets').count).toBe(3);

  const dry = scene([
    mark({
      source: 'W08',
      shape: 'line',
      id: -1,
      x: 0,
      z: 0,
      end: { x: 0, z: 4 },
      radius: 0.04,
    }),
  ]);
  expect(dry.mesh('Fitting paths').count).toBe(1);
  expect(dry.mesh('Water columns').count).toBe(0);
  const color = new T.Color();
  dry.mesh('Fitting rings').getColorAt(0, color);
  expect(color.r).toBeGreaterThan(color.b);
});

test('remaining water casts, mutators and wet films render through the glossy water pools', () => {
  const ridge = scene([
    mark({
      source: 'W02',
      shape: 'box',
      x: 0,
      z: 0,
      end: { x: 0.5, z: 0 },
      radius: 0.35,
    }),
    mark({
      source: 'W02',
      shape: 'line',
      id: 2,
      x: 0,
      z: 0,
      end: { x: 2, z: 0 },
      duration: 90,
      remaining: 60,
    }),
  ]);
  expect(ridge.mesh('Water droplets').count).toBeGreaterThan(4);
  expect(ridge.mesh('Foam bubbles').count).toBeGreaterThan(2);

  const runner = scene([
    mark({
      source: 'W07',
      shape: 'line',
      x: 0,
      z: 0,
      end: { x: 0.7, z: 0 },
      radius: 0.2,
    }),
  ]);
  expect(runner.mesh('Fitting paths').count).toBeGreaterThanOrEqual(1);
  expect(runner.mesh('Water droplets').count).toBeGreaterThanOrEqual(1);

  const curtain = scene([
    mark({
      source: 'W09',
      shape: 'line',
      id: 1,
      x: 1,
      z: 2,
      end: { x: 4, z: 2 },
      radius: 0.05,
    }),
  ]);
  expect(curtain.mesh('Fitting paths').count).toBe(1);
  const matrix = new T.Matrix4();
  const bounds = new T.Box3();
  curtain.mesh('Fitting paths').getMatrixAt(0, matrix);
  bounds
    .setFromBufferAttribute(
      curtain.mesh('Fitting paths').geometry.getAttribute('position') as T.BufferAttribute,
    )
    .applyMatrix4(matrix);
  expect(bounds.min.x).toBeCloseTo(1);
  expect(bounds.max.x).toBeCloseTo(4);
  expect(bounds.max.y).toBeGreaterThan(0.6);

  const slipway = scene([
    mark({
      source: 'W10',
      shape: 'line',
      x: 0,
      z: 0,
      end: { x: 0.7, z: 0 },
      radius: 0.5,
      duration: 120,
      remaining: 90,
    }),
  ]);
  expect(slipway.mesh('Fitting paths').count).toBeGreaterThanOrEqual(2);
  expect(slipway.mesh('Foam bubbles').count).toBe(2);

  const hose = scene([
    mark({
      source: 'W11',
      shape: 'line',
      x: 1,
      z: 1,
      end: { x: 4, z: 1 },
      radius: 0.2,
      target: 4,
    }),
  ]);
  expect(hose.mesh('Water arcs').count).toBe(1);
  expect(hose.mesh('Fitting rings').count).toBe(2);
  expect(hose.mesh('Water droplets').count).toBe(2);

  const pouch = scene([
    mark({
      source: 'W12',
      shape: 'line',
      x: 2,
      z: 2,
      end: { x: 2.5, z: 2 },
      radius: 0.1,
      duration: 8,
      remaining: 8,
    }),
    mark({
      source: 'W12',
      shape: 'disk',
      id: 3,
      x: 3,
      z: 3,
      radius: 0.5,
    }),
  ]);
  expect(pouch.mesh('Fitting paths').count).toBeGreaterThanOrEqual(1);
  expect(pouch.mesh('Water droplets').count).toBeGreaterThanOrEqual(4);
  expect(pouch.mesh('Foam bubbles').count).toBeGreaterThanOrEqual(3);

  const traces = scene([
    mark({
      source: 'M13',
      shape: 'line',
      x: 0,
      z: 0,
      end: { x: 3, z: 0 },
      radius: 0.1,
      duration: 9,
      remaining: 9,
    }),
    mark({
      source: 'M01',
      shape: 'line',
      id: 0,
      x: 0,
      z: 0,
      end: { x: 4, z: 0 },
      radius: 0.2,
    }),
    mark({
      source: 'M19',
      shape: 'ring',
      x: 0,
      z: 0,
      radius: 0.85,
      duration: 12,
      remaining: 8,
      end: { x: 0, z: 0 },
    }),
  ]);
  expect(traces.mesh('Water arcs').count).toBe(1);
  expect(traces.mesh('Water droplets').count).toBeGreaterThanOrEqual(1);
  expect(traces.mesh('Fitting paths').count).toBeGreaterThanOrEqual(4);
  expect(traces.mesh('Fitting rings').count).toBe(2);
});
