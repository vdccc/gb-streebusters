import { expect, test } from 'bun:test';
import { type Color, Matrix4, type ShaderMaterial, Vector3 } from 'three';
import { Game, STEP } from './game';
import { ArcBatch } from './view-arcs';
import { Waterworks } from './view-water';
import type { FlightPose } from './flight';
import { WaterStreamBank } from './view-water-jets';
import { MAX_SPLASHES, splashHeight } from './splash';
import { SplashBeads } from './view-water-splashes';

function packet(source: string, lane = 0): FlightPose {
  return {
    id: lane,
    lane,
    source,
    mass: 1,
    speed: 42,
    range: 8,
    travel: 3.5,
    ux: 1,
    uz: 0,
    width: 0.3,
    strands: 8,
    phase: (lane * Math.PI) / 4,
    from: { x: 2.8, z: lane },
    fromY: 0.8,
    x: 3.5,
    z: lane,
    height: 0.74,
  };
}

test('a detached packet follows its swept endpoints even at rest in reduced motion', () => {
  const jets = new WaterStreamBank();
  const g = jets.mesh.geometry;
  for (const source of ['narrow', 'hammer', 'conductor', 'shrapnel']) {
    jets.begin(1 / 60, true);
    jets.packet(packet(source));
    jets.draw();
    expect(g.getAttribute('mouth').getX(0)).toBeCloseTo(2.8);
    expect(g.getAttribute('mouth').getY(0)).toBeCloseTo(0.8);
    expect(g.getAttribute('tip').getX(0)).toBeCloseTo(3.5);
    expect(g.getAttribute('tip').getY(0)).toBeCloseTo(0.74);
    expect(g.getAttribute('coil').getW(0)).toBe(0);
  }
  jets.begin(1 / 60, false);
  jets.draw();
  expect(jets.mesh.visible).toBe(false);
});

test('a sharp turn never bridges a detached stream to a new heading', () => {
  const jets = new WaterStreamBank();
  const old = packet('narrow');
  const turned = { ...old, ux: 0, uz: 1, travel: 2.8, x: 2.6, z: 0, from: { x: 2.6, z: -0.7 } };
  jets.begin(1 / 60, false);
  jets.packet(old);
  jets.packet(turned);
  jets.draw();
  const g = jets.mesh.geometry;
  expect(g.getAttribute('mouth').getX(0)).toBeCloseTo(2.8);
  expect(g.getAttribute('mouth').getZ(1)).toBeCloseTo(-0.7);
  expect(g.getAttribute('tip').getX(1)).toBeCloseTo(2.6);
});

test('one splash bead follows the airborne tip without cosmetic copies', () => {
  const bank = new SplashBeads();
  const p = { ...packet('wide'), travel: 1, range: 3, height: splashHeight(1, 3) };
  const matrix = new Matrix4();
  const position = (i: number) => {
    bank.mesh.getMatrixAt(i, matrix);
    return new Vector3().setFromMatrixPosition(matrix);
  };
  bank.draw([p], false);
  expect(bank.mesh.count).toBe(1);
  expect(position(0).x).toBeCloseTo(p.x);
  expect(position(0).y).toBeCloseTo(p.height);

  p.x += 0.2;
  bank.draw([p], true);
  expect(bank.mesh.count).toBe(1);
  expect(position(0).x).toBeCloseTo(p.x);
  bank.draw([], false);
  expect(bank.mesh.visible).toBe(false);
});

test('each physical splash gets exactly one bead in either motion mode', () => {
  const bank = new SplashBeads();
  const shots = Array.from({ length: MAX_SPLASHES }, (_, i) => packet('wide', i));
  bank.draw(shots, false);
  expect(bank.mesh.count).toBe(MAX_SPLASHES);
  expect(bank.mesh.count).toBeLessThanOrEqual(bank.mesh.instanceMatrix.count);
  bank.draw(shots, true);
  expect(bank.mesh.count).toBe(MAX_SPLASHES);
  bank.clear();
  expect(bank.mesh.visible).toBe(false);
});

test('eight independent helices coexist with both engines and parry', () => {
  const bank = new WaterStreamBank();
  const origin = new Vector3(0, 1, 0);
  bank.begin(1 / 60, false);
  for (let lane = 0; lane < 8; lane++) bank.packet(packet('rotary', lane));
  for (const z of [-1, 1]) bank.fixed(origin, { x: -2, z }, true, 1, 1);
  bank.fixed(origin, { x: 0, z: -5 }, false, 1, 1);
  bank.draw();
  const g = bank.mesh.geometry;
  expect(g.instanceCount).toBe(11);
  for (let i = 0; i < 8; i++) {
    expect(g.getAttribute('coil').getZ(i)).toBeCloseTo((i * Math.PI) / 4);
    expect(g.getAttribute('tip').getZ(i)).toBe(i);
  }
  expect(g.getAttribute('stream').getW(8)).toBe(1);
  expect(g.getAttribute('stream').getW(9)).toBe(1);
  expect(g.getAttribute('tip').getZ(10)).toBe(-5);
});

test('a blocked stream can darken pavement without producing a spray or ripple', () => {
  const game = new Game();
  const water = new Waterworks();
  game.signal('splash', { x: 1.5, z: 2 });
  water.draw(game, STEP, false);
  expect(water['film'].mesh.visible).toBe(true);
  expect(water['ripples'].mesh.count).toBe(0);
  expect(water['droplets'].mesh.count).toBe(0);
});

test('a point wake cue without a trail origin renders one ripple instead of crashing', () => {
  const game = new Game();
  const water = new Waterworks();
  game.signal('wake', { x: 1.5, z: 2 });
  water.draw(game, STEP, false);
  expect(water['ripples'].mesh.count).toBe(1);
});

test('a sprinkler pulse keeps its radius ring and droplets', () => {
  const game = new Game();
  const water = new Waterworks();
  game.signal('pulse', { x: 3.5, z: 3.5 }, 2.45);
  water.draw(game, STEP, false);
  expect(water['ripples'].mesh.count).toBe(1);
  expect(water['droplets'].mesh.count).toBeGreaterThan(0);
});

test('a built sprinkler sheds droplets while its spray ring advances', () => {
  const game = new Game(true, 1);
  game.select('sprinkler');
  expect(game.place({ x: 3.5, z: 3.5 })).toBe(true);
  game.skip();
  const water = new Waterworks();
  const idle = { x: 0, z: 0, aim: { x: 0.5, z: 1.5 }, spray: false, burst: false, pulse: false };
  const matrix = new Matrix4();
  const radii = new Set<number>();
  let droplets = 0;
  let sawSpray = false;
  for (let i = 0; i < 60; i++) {
    game.events.length = 0;
    game.step(STEP, idle);
    water.draw(game, STEP, false);
    const ripples = water['ripples'].mesh;
    if (game.defenseFlights.sprays.length) {
      sawSpray = true;
      if (ripples.count) {
        ripples.getMatrixAt(0, matrix);
        radii.add(Number(matrix.elements[0].toFixed(3)));
      }
      droplets = Math.max(droplets, water['droplets'].mesh.count);
    }
  }
  expect(sawSpray).toBe(true);
  expect(radii.size).toBeGreaterThan(1);
  expect(droplets).toBeGreaterThan(0);
});

test('a wet bot is not an emitter or a permanent drop mount', () => {
  const { water, game, frame, input } = practice([0], false);
  input.spray = false;
  game.enemies[0].wet = 1;
  for (let tick = 0; tick < 30; tick++) {
    expect(frame()).toBe(0);
    expect(water['splashes'].mesh.count).toBe(0);
  }
});

function practice(plates: number[], reduced: boolean) {
  const game = new Game();
  game.resetPractice(plates, 4);
  const water = new Waterworks();
  const input = {
    x: 0,
    z: 0,
    aim: { x: game.player.x, z: game.player.z + 12 },
    spray: true,
    pulse: false,
    burst: false,
    refill: false,
  };
  function frame() {
    game.events.length = 0;
    game.stepPractice(STEP, input);
    water.draw(game, STEP, reduced);
    return water['droplets'].mesh.count + water['ripples'].mesh.count;
  }
  return { game, water, input, frame };
}

for (const reduced of [false, true]) {
  test(`held and released free jets never shed particles or rings (reduced=${reduced})`, () => {
    for (const nozzle of ['narrow', 'wide', 'rotary'] as const) {
      const { game, water, input, frame } = practice([], reduced);
      game.player.nozzle = nozzle;
      let cosmetics = 0;
      let airborne = false;
      for (let i = 0; i < 100; i++) {
        input.spray = i < 72;
        cosmetics += frame() + water['splashes'].mesh.count;
        airborne ||= water['jets'].mesh.visible;
      }
      expect(airborne).toBe(true);
      expect(water['jets'].mesh.visible).toBe(false);
      expect(cosmetics).toBe(0);
    }
  });

  test(`Water Hammer slugs fly as droplets, not jets, and expire after release (reduced=${reduced})`, () => {
    const { game, water, input, frame } = practice([], reduced);
    game.player.nozzle = 'hammer';
    let cosmetics = 0;
    let airborne = false;
    let liveSlug = false;
    for (let i = 0; i < 140; i++) {
      input.spray = i < 72;
      cosmetics += frame() + water['splashes'].mesh.count;
      airborne ||= water['bullets'].count > 0;
      liveSlug ||= (game.player.rounds?.length ?? 0) > 0;
    }
    expect(liveSlug).toBe(true);
    expect(airborne).toBe(true);
    expect(water['bullets'].count).toBe(0);
    expect(water['jets'].mesh.visible).toBe(false);
    expect(cosmetics).toBe(0);
  });

  test(`Conductor draws lightning links, not water jets or droplets (reduced=${reduced})`, () => {
    const { game, water, input, frame } = practice([0], reduced);
    game.player.nozzle = 'conductor';
    let cosmetics = 0;
    let links = 0;
    for (let i = 0; i < 60; i++) {
      input.spray = i < 40;
      cosmetics += frame() + water['splashes'].mesh.count;
      links = Math.max(links, water['links'].mesh.count);
    }
    expect(links).toBeGreaterThan(0);
    expect(water['jets'].mesh.visible).toBe(false);
    expect(cosmetics).toBe(0);
  });

  test(`lightning uses a pale core inside a soft sky-blue halo (reduced=${reduced})`, () => {
    const link = new ArcBatch('link');
    const fork = new ArcBatch('fork');
    link.add({ x: 2, z: 0 }, { x: 0, z: 0 });
    fork.add({ x: 3, z: 1 });
    link.show(STEP, reduced);
    fork.show(STEP, reduced);
    expect(link.mesh.count).toBe(1);
    expect(fork.mesh.count).toBe(1);

    const channels = (color: Color) => {
      const hex = color.getHex();
      return { r: (hex >> 16) & 0xff, g: (hex >> 8) & 0xff, b: hex & 0xff };
    };
    const gains: number[] = [];
    for (const batch of [link, fork]) {
      const material = batch.mesh.material as ShaderMaterial;
      expect(material.transparent).toBe(true);
      expect(material.depthTest).toBe(false);
      expect(material.depthWrite).toBe(false);
      const uv = batch.mesh.geometry.getAttribute('uv');
      expect(uv.count).toBe(batch.mesh.geometry.getAttribute('position').count);
      expect(uv.getX(0)).toBe(0);
      expect(uv.getX(1)).toBe(1);
      const core = channels(material.uniforms.coreColor.value as Color);
      expect(core.r).toBeGreaterThan(200);
      expect(core.g).toBeGreaterThan(225);
      expect(core.b).toBeGreaterThan(240);
      expect(core.b - core.r).toBeLessThanOrEqual(40);
      const glow = channels(material.uniforms.glowColor.value as Color);
      expect(glow.r).toBeGreaterThan(130);
      expect(glow.g).toBeGreaterThan(180);
      expect(glow.b).toBeGreaterThanOrEqual(glow.g);
      expect(glow.g).toBeGreaterThan(glow.r);
      expect(glow.b - glow.r).toBeLessThan(130);
      gains.push(material.uniforms.gain.value as number);
    }
    expect(gains[1]).toBeLessThan(gains[0]);
  });
}

test('a missed GAU round expires at range without bursting into spray', () => {
  const { game, water, input, frame } = practice([], false);
  game.player.nozzle = 'hammer';
  game.player.mutator = 'gau';
  let live = false;
  let cosmetics = 0;
  for (let tick = 0; tick < 100; tick++) {
    input.spray = tick < 70;
    cosmetics += frame();
    live ||= water['bullets'].count > 0;
  }
  expect(live).toBe(true);
  expect(water['bullets'].count).toBe(0);
  expect(cosmetics).toBe(0);
});

test('holding Needle on one bot only flicks water at the contact, with quiet gaps', () => {
  const { game, water, frame } = practice([0], false);
  let last = -Infinity;
  let active = 0;
  let bursts = 0;
  for (let tick = 0; tick < 96; tick++) {
    const count = frame();
    expect(count).toBeLessThanOrEqual(2);
    expect(water['ripples'].mesh.count).toBe(0);
    if (!count) continue;
    expect(game.enemies[0].soak ?? 0).toBeGreaterThan(0);
    if (tick - last > 1) bursts++;
    active++;
    last = tick;
  }
  expect(bursts).toBeGreaterThan(0);
  expect(bursts).toBeLessThanOrEqual(3);
  expect(active).toBeLessThan(24);
});
