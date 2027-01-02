import { expect, test } from 'bun:test';
import { type Color, type InstancedMesh, Matrix4, type ShaderMaterial, Vector3 } from 'three';
import { Game, STEP } from './game';
import { MAX_FLIGHTS, type FlightPose } from './flight';
import { WaterStreamBank } from './view-water-jets';
import { HAMMER_SLUG_VISUAL_SCALE, Waterworks } from './view-water';
import { SplashBeads } from './view-water-splashes';
import { waterDropGeometry } from './view-water-drop';
import { CounterjetFan } from './view-counterjet';

function packet(source: string, lane = 0, travel = 3.5): FlightPose {
  return {
    id: lane,
    lane,
    source,
    mass: 1,
    speed: 42,
    range: 8,
    travel,
    ux: 1,
    uz: 0,
    width: 0.3,
    strands: 8,
    phase: (lane * Math.PI) / 4,
    from: { x: 2.8, z: 0 },
    fromY: 0.8,
    x: 2.8 + travel,
    z: 0,
    height: 0.74,
  };
}

function channels(color: Color) {
  const hex = color.getHex();
  return { r: (hex >> 16) & 0xff, g: (hex >> 8) & 0xff, b: hex & 0xff };
}

test('jets use a translucent blue body, white foam highlights and a glossy wet core', () => {
  const jets = new WaterStreamBank();
  const material = jets.mesh.material as ShaderMaterial;
  expect(material.transparent).toBe(true);
  expect(material.depthWrite).toBe(false);
  const deep = channels(material.uniforms.uDeep.value as Color);
  const body = channels(material.uniforms.uBody.value as Color);
  const foam = channels(material.uniforms.uFoam.value as Color);
  expect(body.b).toBeGreaterThan(200);
  expect(body.g).toBeGreaterThan(160);
  expect(body.b - body.r).toBeGreaterThan(70);
  expect(deep.b).toBeGreaterThan(deep.r * 4);
  expect(deep.b).toBeLessThan(body.b);
  expect(foam.r).toBeGreaterThan(220);
  expect(foam.g).toBeGreaterThan(230);
  expect(foam.b).toBeGreaterThan(240);
  expect(material.uniforms.uGloss.value as number).toBeGreaterThan(0.5);
  expect(material.fragmentShader).toContain('smoothstep');
  expect(material.fragmentShader).toContain('uFoam');
  expect(material.fragmentShader).toContain('ripple');
});

test('jet flow animation advances only outside reduced motion', () => {
  const jets = new WaterStreamBank();
  const flow = () => jets.mesh.geometry.getAttribute('stream').getZ(0);
  const draw = (reduced: boolean) => {
    jets.begin(1 / 60, reduced);
    jets.packet(packet('narrow'));
    jets.draw();
    return flow();
  };
  const first = draw(false);
  const second = draw(false);
  expect(second).toBeGreaterThan(first);
  const frozen = draw(true);
  expect(draw(true)).toBeCloseTo(frozen);
});

test('stream pool keeps every packet inside its instance capacity', () => {
  const jets = new WaterStreamBank();
  jets.begin(1 / 60, false);
  for (let i = 0; i < MAX_FLIGHTS; i++) jets.packet(packet('wide', i % 6, 1 + (i % 5) * 0.4));
  for (const z of [-1, 1]) jets.fixed(new Vector3(0, 1, 0), { x: -2, z }, true, 1, 1);
  jets.fixed(new Vector3(0, 1, 0), { x: 0, z: -5 }, false, 1, 1);
  jets.draw();
  const geometry = jets.mesh.geometry;
  expect(geometry.instanceCount).toBe(MAX_FLIGHTS + 3);
  for (const key of ['mouth', 'tip', 'stream', 'style', 'coil', 'waist']) {
    const attr = geometry.getAttribute(key);
    expect(attr.count).toBeGreaterThanOrEqual(geometry.instanceCount);
  }
});

test('water hammer rounds render as aligned teardrops with trailing droplets', () => {
  const game = new Game();
  const water = new Waterworks();
  const rounds = [
    {
      x: 1,
      z: 2,
      ux: 1,
      uz: 0,
      travel: 1.5,
      range: 8,
      width: 0.39,
      damage: 1,
      mass: 1,
      speed: 42,
      pressure: 1,
      slot: 0 as const,
    },
    {
      x: -1,
      z: 3,
      ux: 0,
      uz: 1,
      travel: 2,
      range: 8,
      width: 0.39,
      damage: 1,
      mass: 1,
      speed: 42,
      pressure: 1,
      slot: 0 as const,
    },
  ];
  game.player.rounds = rounds;
  water.draw(game, STEP, false);
  const bullets = water['bullets'] as InstancedMesh;
  const material = bullets.material as ShaderMaterial;
  expect(material.transparent).toBe(true);
  expect(material.depthWrite).toBe(false);
  expect(material.uniforms.uFoam.value).toBeDefined();
  expect(material.uniforms.uGloss.value as number).toBeGreaterThan(0.5);
  expect(bullets.count).toBe(rounds.length * 3);
  expect(bullets.count).toBeLessThanOrEqual(bullets.instanceMatrix.count);

  const matrix = new Matrix4();
  const pos = (i: number) => {
    bullets.getMatrixAt(i, matrix);
    return new Vector3().setFromMatrixPosition(matrix);
  };
  const head = pos(0);
  const trail = pos(1);
  expect(trail.x).toBeLessThan(head.x);
  expect(pos(4).z).toBeLessThan(pos(3).z);
  bullets.getMatrixAt(0, matrix);
  const scale = new Vector3().setFromMatrixScale(matrix);
  const scaleAt = (i: number) => {
    bullets.getMatrixAt(i, matrix);
    return new Vector3().setFromMatrixScale(matrix);
  };
  const oldRadius = 0.39 * 0.34;
  const radius = oldRadius * HAMMER_SLUG_VISUAL_SCALE;
  expect(HAMMER_SLUG_VISUAL_SCALE).toBe(3);
  expect(scale.x).toBeCloseTo(radius * 2);
  expect(scale.z).toBeCloseTo(radius * 2);
  expect(scale.y).toBeCloseTo(radius * 2 * 1.35);
  expect(scale.y).toBeGreaterThan(scale.x);
  const firstTrail = scaleAt(1);
  const secondTrail = scaleAt(2);
  expect(firstTrail.x).toBeCloseTo(scale.x * 0.5);
  expect(secondTrail.x).toBeCloseTo(scale.x * 0.32);
  const tail = radius * 1.35 * 2.2;
  expect(head.distanceTo(trail)).toBeCloseTo(tail, 1);
  expect(head.distanceTo(pos(2))).toBeCloseTo(tail * 1.75, 1);
  const dropPositions = waterDropGeometry.getAttribute('position');
  let geometryTail = Infinity;
  for (let i = 0; i < dropPositions.count; i++)
    geometryTail = Math.min(geometryTail, dropPositions.getY(i));
  expect(geometryTail).toBeLessThan(-0.7);
});

test('GAU rounds stay small while hammer slugs use the threefold visual scale', () => {
  const game = new Game();
  const water = new Waterworks();
  const base = {
    x: 0,
    z: 0,
    ux: 1,
    uz: 0,
    travel: 1,
    range: 8,
    damage: 1,
    mass: 1,
    speed: 42,
    pressure: 1,
    slot: 0 as const,
  };
  const gau = { ...base, width: 0.09 };
  const hammer = { ...base, z: 1, width: 0.39, slug: true };
  game.player.rounds = [gau, hammer];
  water.draw(game, STEP, false);
  const bullets = water['bullets'] as InstancedMesh;
  const matrix = new Matrix4();
  const scaleAt = (i: number) => {
    bullets.getMatrixAt(i, matrix);
    return new Vector3().setFromMatrixScale(matrix);
  };
  const gauScale = scaleAt(0);
  const hammerScale = scaleAt(3);
  expect(bullets.count).toBe(6);
  expect(gauScale.x).toBeCloseTo(0.075 * 2);
  expect(hammerScale.x).toBeCloseTo(0.39 * 0.34 * HAMMER_SLUG_VISUAL_SCALE * 2);
  expect(hammerScale.x / gauScale.x).toBeGreaterThan(4);
});

test('hammer rounds stay bounded and clear cleanly with many live slugs', () => {
  const game = new Game();
  const water = new Waterworks();
  game.player.rounds = Array.from({ length: 80 }, (_, i) => ({
    x: i * 0.1,
    z: 0,
    ux: 1,
    uz: 0,
    travel: 1,
    range: 8,
    width: 0.5,
    damage: 1,
    mass: 1,
    speed: 42,
    pressure: 1,
    slot: 0 as const,
  }));
  water.draw(game, STEP, true);
  const bullets = water['bullets'] as InstancedMesh;
  expect(bullets.count).toBeLessThanOrEqual(bullets.instanceMatrix.count);
  expect(bullets.count).toBeGreaterThan(0);
  game.player.rounds = [];
  water.draw(game, STEP, false);
  expect(bullets.count).toBe(0);
});

test('railgun shots reuse the water droplet material with fading gloss', () => {
  const game = new Game();
  const water = new Waterworks();
  game.player.railShot = { from: { x: 0, z: 0 }, at: { x: 4, z: 0 }, age: 0.08 };
  water.draw(game, STEP, false);
  const round = water['round'];
  expect(round.visible).toBe(true);
  expect((round.material as ShaderMaterial).uniforms.uOpacity.value).toBeCloseTo(0.5);
  expect(round.scale.y).toBeGreaterThan(round.scale.x);
  game.player.railShot = { from: { x: 0, z: 0 }, at: { x: 4, z: 0 }, age: 0.16 };
  water.draw(game, STEP, false);
  expect(round.visible).toBe(false);
});

test('counterjet fan uses the same translucent blue water and foam palette as jets', () => {
  const fan = new CounterjetFan();
  const material = fan.mesh.material as ShaderMaterial;
  expect(material.transparent).toBe(true);
  expect(material.depthWrite).toBe(false);
  const body = channels(material.uniforms.uBody.value as Color);
  const foam = channels(material.uniforms.uFoam.value as Color);
  expect(body.b).toBeGreaterThan(200);
  expect(body.b - body.r).toBeGreaterThan(70);
  expect(foam.r).toBeGreaterThan(220);
  expect(material.fragmentShader).toContain('foam');
  expect(material.fragmentShader).toContain('ripple');
});

test('splash beads and loose droplets share the glossy translucent water look', () => {
  const splash = new SplashBeads();
  const splashMaterial = splash.mesh.material as ShaderMaterial;
  expect(splashMaterial.transparent).toBe(true);
  expect(splashMaterial.depthWrite).toBe(false);
  expect(splashMaterial.uniforms.uFoam.value).toBeDefined();
  expect(splashMaterial.uniforms.uGloss.value as number).toBeGreaterThan(0.5);
  const positions = splash.mesh.geometry.getAttribute('position');
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < positions.count; i++) {
    minY = Math.min(minY, positions.getY(i));
    maxY = Math.max(maxY, positions.getY(i));
  }
  expect(minY).toBeLessThan(-0.7);
  expect(maxY).toBeCloseTo(0.5, 1);

  const game = new Game();
  const water = new Waterworks();
  game.signal('waterHit', { x: 1, z: 2 });
  water.draw(game, STEP, false);
  const droplets = water['droplets'].mesh as InstancedMesh;
  expect(droplets.count).toBe(2);
  const material = droplets.material as ShaderMaterial;
  expect(material.transparent).toBe(true);
  expect(material.depthWrite).toBe(false);
  expect(material.uniforms.uBody.value).toBeDefined();
  expect(droplets.instanceColor).toBeDefined();
});

test('droplet pool clips repeated bursts instead of growing past capacity', () => {
  const game = new Game();
  const water = new Waterworks();
  const pool = water['droplets'];
  const cap = pool.mesh.instanceMatrix.count;
  for (let i = 0; i < cap + 90; i++) pool.add(i * 0.01, 0.5, 0, 0.2, 1, 0, 0.1, 0.4, 0x4cd5fa);
  water.draw(game, STEP, false);
  expect(pool.mesh.count).toBe(cap);
  water.clear();
  expect(pool.mesh.count).toBe(0);
});
