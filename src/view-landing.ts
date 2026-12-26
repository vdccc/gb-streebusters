import * as T from 'three';
import { CRAFT_LIMIT, type LandingCraft } from './landing';
import { Airfreight } from './view-airfreight';
import { clay, gold, ink, paper, sculpt, shade } from './view-craft';
import { rollerDrum } from './view-models';

const hullBlue = 0x254953;
const redOxide = 0xad524b;
const outer = 0x456b6e;
const nonskid = 0x3e5553;
const pad = 0x415558;
const amber = 0xffc267;
const MESHES_PER_CRAFT = 12;
const WAKE_COUNT = 12;
const HINGE = 2.32;
const RUN = 2.5;
const mod = new T.Object3D();

function hull() {
  const shape = new T.Shape();
  shape.moveTo(-1.37, -2.96);
  shape.lineTo(1.37, -2.96);
  shape.lineTo(1.87, -2.28);
  shape.lineTo(1.95, 1.66);
  shape.lineTo(1.54, 3.42);
  shape.lineTo(-1.54, 3.42);
  shape.lineTo(-1.95, 1.66);
  shape.lineTo(-1.87, -2.28);
  shape.closePath();
  const geometry = new T.ExtrudeGeometry(shape, {
    depth: 0.63,
    bevelEnabled: true,
    bevelSize: 0.11,
    bevelThickness: 0.095,
    bevelSegments: 1,
    steps: 1,
    curveSegments: 1,
  });
  // Build a broad practical ramp craft rather than a speedboat.
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, -0.5, 0.04);
  const a = new T.Mesh(geometry, new T.MeshLambertMaterial({ color: hullBlue, flatShading: true }));
  return a;
}

// Bracket the rows in hazard paint, distinct from a targeted drop's red circle.
function approachMark() {
  const mark = sculpt((p) => {
    for (const side of [-1, 1]) {
      const x = side * 1.91;
      p.box(x, 0, 0, 0.33, 0.012, 2.45, ink);
      for (let i = -2; i <= 2; i++)
        p.part('box', x, 0.012, i * 0.46, 0.34, 0.01, 0.23, amber, 0, side * 0.38);
      p.box(side * 1.66, 0.012, 1.22, 0.84, 0.01, 0.14, amber);
      for (const z of [-0.56, 0.34]) {
        p.part('box', side * 0.77, 0, z, 1.94, 0.01, 0.56, ink, 0, side * 0.46);
        p.part('box', side * 0.77, 0.01, z, 1.78, 0.01, 0.29, amber, 0, side * 0.46);
      }
    }
  });
  mark.name = 'landing-apron';
  return mark;
}

function vessel() {
  const root = new T.Group();
  root.name = 'clanker-landing-craft';
  root.visible = false;
  const frame = new T.Group();
  const ship = new T.Group();
  ship.name = 'landing-ship';
  ship.add(frame, hull());
  frame.add(
    sculpt((p) => {
      p.box(0, 0.2, 0.1, 3.45, 0.25, 6.05, nonskid);
      p.box(0, 0.35, -2.25, 3.74, 0.32, 1.22, outer);
      for (const sign of [-1, 1]) {
        p.box(sign * 1.78, 0.48, 0.12, 0.29, 0.58, 5.34, outer);
        p.box(sign * 1.93, 0.31, 0.12, 0.08, 0.13, 5.05, redOxide);
        p.box(sign * 1.77, 0.8, 0.13, 0.23, 0.12, 5.3, shade(outer, 1.18));
        for (const z of [-1.6, -0.25, 1.08, 2.26]) {
          p.box(sign * 1.93, 0.52, z, 0.11, 0.38, 0.18, hullBlue);
          p.box(sign * 1.98, 0.65, z, 0.04, 0.095, 0.13, shade(outer, 1.26));
        }
        for (const z of [-0.62, 0.45, 1.53]) {
          p.box(sign * 1.21, 0.339, z, 0.48, 0.014, 0.85, pad);
          p.box(sign * 1.47, 0.347, z, 0.047, 0.018, 0.73, gold);
        }
        p.box(sign * 1.45, 0.6, 2.84, 0.27, 0.47, 0.38, hullBlue);
        p.part('tube', sign * 1.46, 0.89, 2.88, 0.19, 0.14, 0.19, amber);
        p.part('tube', sign * 1.2, 0.56, -2.52, 0.22, 0.35, 0.22, ink);
      }
      // Compact armored wheelhouse, visor windows and a distinctive exhaust / aerial silhouette.
      p.part('bevel', -0.63, 0.96, -2.06, 1.43, 1.31, 1.36, shade(outer, 1.18), 0, 0.11);
      p.box(-0.56, 1.18, -1.42, 0.99, 0.31, 0.065, ink);
      p.box(-0.56, 1.225, -1.375, 0.87, 0.149, 0.022, 0x8dbbbc);
      p.box(-0.54, 1.3, -1.37, 0.04, 0.36, 0.03, hullBlue);
      p.box(-0.66, 1.59, -2.07, 1.5, 0.12, 1.43, redOxide);
      p.box(-0.71, 1.66, -2.11, 0.86, 0.019, 0.36, paper);
      p.part('tube', 1.08, 0.98, -2.51, 0.38, 1.13, 0.38, hullBlue);
      p.part('tube', 1.08, 1.58, -2.51, 0.46, 0.16, 0.46, ink);
      p.part('tube', -0.45, 1.96, -2.03, 0.06, 0.66, 0.06, ink);
      p.box(-0.45, 2.24, -2.03, 0.62, 0.056, 0.086, amber);
      p.box(1.03, 0.43, -1.86, 0.75, 0.36, 0.66, clay);
      p.box(1.03, 0.61, -1.86, 0.61, 0.029, 0.42, gold);
      p.box(0, 0.334, 2.52, 2.55, 0.018, 0.18, gold);
      for (let i = 0; i < 7; i++)
        p.part('box', (i - 3) * 0.35, 0.351, 2.535, 0.16, 0.012, 0.24, ink, 0, -0.49);
    }),
  );

  const ramp = new T.Group();
  ramp.position.set(0, 0.31, HINGE);
  ramp.name = 'landing-ramp';
  ramp.add(
    sculpt((p) => {
      p.box(0, 0.012, 1.26, 2.87, 0.17, 2.55, hullBlue);
      p.box(0, 0.111, 1.24, 2.5, 0.04, 2.35, nonskid);
      for (const x of [-1.3, 1.3]) p.box(x, 0.14, 1.25, 0.19, 0.08, 2.52, amber);
      for (let i = 0; i < 9; i++) p.box(0, 0.143, 0.29 + i * 0.235, 2.43, 0.028, 0.072, outer);
      p.box(0, 0.14, 2.41, 2.62, 0.068, 0.18, redOxide);
      for (let i = 0; i < 5; i++)
        p.part('box', (i - 2) * 0.49, 0.18, 2.4, 0.21, 0.019, 0.185, amber, 0, -0.48);
    }),
  );
  frame.add(ramp);

  const cargoSculpt = sculpt((p) => {
    p.box(-0.165, 0.13, 0.009, 0.16, 0.22, 0.33, ink);
    p.box(0.165, 0.13, 0.009, 0.16, 0.22, 0.33, ink);
    p.part('bevel', 0, 0.39, 0, 0.52, 0.42, 0.42, 0xa2a799, 0, Math.PI * 0.25);
    p.box(0, 0.46, 0.207, 0.36, 0.132, 0.07, ink);
    for (const x of [-0.09, 0.09]) p.box(x, 0.46, 0.257, 0.075, 0.063, 0.035, 0xff927a);
    p.box(0, 0.62, -0.03, 0.26, 0.08, 0.26, clay);
  });
  const cargo = new T.InstancedMesh(cargoSculpt.geometry, cargoSculpt.material, MESHES_PER_CRAFT);
  cargo.name = 'landing-craft-clankers';
  cargo.instanceMatrix.setUsage(T.DynamicDrawUsage);
  cargo.frustumCulled = false;
  frame.add(cargo);
  const drum = rollerDrum.clone();
  drum.name = 'landing-roller-drum';
  drum.scale.setScalar(0.35);
  cargo.add(drum);

  const warningLamp = new T.Mesh(
    new T.SphereGeometry(0.135, 8, 6),
    new T.MeshBasicMaterial({ color: 0xffc66c }),
  );
  warningLamp.position.set(-0.43, 2.28, -2.035);
  frame.add(warningLamp);
  const lens = new T.Mesh(
    new T.SphereGeometry(0.13, 10, 6),
    new T.MeshBasicMaterial({ color: 0xfff0cc }),
  );
  lens.position.set(-0.74, 1.7, -1.32);
  frame.add(lens);
  // A soft spill across the deck, not a dynamic light or an enemy attack lane.
  const beamGeometry = new T.BufferGeometry();
  beamGeometry.setAttribute(
    'position',
    new T.Float32BufferAttribute([-0.13, 0, 0, 0.13, 0, 0, -2.13, 0, 6.7, 2.13, 0, 6.7], 3),
  );
  beamGeometry.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
  beamGeometry.setIndex([0, 2, 1, 1, 2, 3]);
  const beam = new T.Mesh(
    beamGeometry,
    new T.ShaderMaterial({
      uniforms: { glow: { value: 0.19 } },
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      vertexShader: `
        varying vec2 area;
        void main() {
          area = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform float glow;
        varying vec2 area;
        void main() {
          float edges = smoothstep(0.0, 0.32, area.x) * (1.0 - smoothstep(0.68, 1.0, area.x));
          float falloff = smoothstep(0.0, 0.12, area.y) * (1.0 - smoothstep(0.45, 1.0, area.y));
          gl_FragColor = vec4(0.96, 0.94, 0.76, glow * falloff * edges);
        }`,
    }),
  );
  beam.name = 'landing-approach-light';
  beam.position.set(0, 0.052, 3.06);
  ship.add(beam);
  const wake = new T.InstancedMesh(
    new T.PlaneGeometry(1, 1),
    new T.MeshBasicMaterial({
      color: 0xc3e7d9,
      opacity: 0.26,
      depthWrite: false,
      transparent: true,
      side: T.DoubleSide,
    }),
    WAKE_COUNT,
  );
  wake.name = 'landing-craft-wake';
  wake.instanceMatrix.setUsage(T.DynamicDrawUsage);
  wake.frustumCulled = false;
  const mark = approachMark();
  ship.add(wake);
  const air = new Airfreight();
  root.add(ship, air.root, mark);
  return { root, ship, air, frame, ramp, cargo, drum, wake, warningLamp, beam, mark };
}

function loadRow(
  cargo: T.InstancedMesh,
  drum: T.Mesh,
  deck: T.Object3D,
  data: LandingCraft,
  reduced: boolean,
) {
  const ship = data.transport === 'ship';
  if (cargo.parent !== deck) deck.add(cargo);
  const capacity = ship ? MESHES_PER_CRAFT : 9;
  const pending = data.cargo.length - data.unloaded;
  const count = data.phase === 'depart' ? 0 : Math.min(capacity, pending);
  cargo.count = count;
  drum.visible = false;
  if (!count) return;
  const { outward, files } = data.berth;
  const origin = ship ? data : data.berth.apron;
  const crossing = data.phase === 'unload' ? data.crossing : 0;
  for (let n = 0; n < count; n++) {
    const index = data.unloaded + n;
    const side = 1 - (index % 3);
    const row = Math.floor(n / 3);
    const size = data.cargo[index].escort ? 0.86 : 1;
    // Phase-locked footfalls stop with the row when a landing file is blocked.
    const step = reduced || !crossing ? 0 : Math.sin(crossing * Math.PI * 4 + n * Math.PI) * 0.053;
    let x = side * (ship ? 0.86 : 0.76);
    let y = ship ? 0.33 : 0.21;
    let z = ship ? 1.88 - row * 0.86 : 0.64 - row * 0.67;

    if (row === 0 && crossing) {
      // The first three seats fan out to the same file heads used by the simulation.
      const target = files[side === 0 ? 0 : side > 0 ? 1 : 2][0];
      const dx = origin.x - target.x;
      const dz = origin.z - target.z;
      const end = dx * outward.x + dz * outward.z - deck.position.z;
      const across = dx * outward.z - dz * outward.x;
      z += crossing * (end - z);
      if (ship) {
        const spread = Math.max(0, (z - HINGE - RUN) / (end - HINGE - RUN));
        x += (across - x) * spread;
        y += 0.12 * Math.min(1, (z - 1.88) / (HINGE - 1.88));
        y -= 0.42 * T.MathUtils.clamp((z - HINGE) / RUN, 0, 1);
      } else {
        x += crossing * (across - x);
        y -= 0.14 * crossing;
      }
    } else z += crossing * (ship ? 0.69 : 0.61);

    mod.position.set(x, y + Math.abs(step), z);
    mod.rotation.set(step * 0.61, step - side * 0.14 * (1 - crossing), 0);
    mod.scale.setScalar(size);
    mod.updateMatrix();
    cargo.setMatrixAt(n, mod.matrix);
    if (data.cargo[index].roller) {
      drum.visible = true;
      drum.position.copy(mod.position);
      drum.quaternion.copy(mod.quaternion);
      drum.translateZ(-0.09); // Tuck the miniature behind the closed pallet latch.
    }
  }
  cargo.instanceMatrix.needsUpdate = true;
}

export class LandingView {
  readonly group = new T.Group();
  private readonly models = Array.from({ length: CRAFT_LIMIT }, vessel);

  constructor() {
    this.group.name = 'landing-fleet';
    this.group.visible = false;
    this.group.add(...this.models.map((m) => m.root));
  }

  draw(craft: readonly LandingCraft[], time: number, reduced: boolean, detail: number) {
    this.group.visible = craft.length > 0;
    for (let i = 0; i < this.models.length; i++) {
      const model = this.models[i];
      const data = craft[i];
      model.root.visible = Boolean(data);
      if (!data) continue;
      const ship = data.transport === 'ship';
      model.ship.visible = ship;
      model.air.root.visible = !ship;
      const { apron } = data.berth;
      model.root.position.set(apron.x, 0, apron.z);
      model.root.rotation.y = data.berth.yaw;
      model.mark.visible = data.phase !== 'depart';
      model.mark.position.y = 0.055;
      model.mark.scale.z = data.phase === 'unload' ? 0.74 : 1;
      if (!ship) model.air.draw(data, time, reduced, detail);
      const deck = ship ? model.frame : model.air.deck;
      loadRow(model.cargo, model.drum, deck, data, reduced);
      if (!ship) continue;

      const { outward } = data.berth;
      const dx = data.x - apron.x;
      const dz = data.z - apron.z;
      model.ship.position.set(dz * outward.x - dx * outward.z, 0, -dx * outward.x - dz * outward.z);
      const sailing = data.phase === 'approach' || data.phase === 'depart';
      model.frame.position.y = sailing && !reduced ? Math.sin(time * 2.9 + i * 0.71) * 0.04 : 0;
      model.frame.rotation.z = sailing && !reduced ? Math.cos(time * 1.9 + i) * 0.017 : 0;
      const opening = reduced ? Number(data.phase === 'unload') : data.ramp;
      model.ramp.rotation.x = -1.37 + opening * 1.54;
      model.warningLamp.scale.setScalar(reduced ? 1 : 0.92 + 0.16 * Math.sin(time * 4.1 + i));
      model.beam.visible = data.phase === 'approach' || data.phase === 'ramp';
      if (model.beam.visible) {
        model.beam.rotation.y = reduced ? 0 : Math.sin(time * 1.28 + i * 0.7) * 0.22;
        model.beam.material.uniforms.glow.value = detail >= 0.5 ? 0.24 : 0.17;
      }

      const useWake = !reduced && data.wake > 0.018;
      const limit = useWake ? (detail >= 0.8 ? WAKE_COUNT : detail >= 0.5 ? 8 : 4) : 0;
      model.wake.count = limit;
      for (let n = 0; n < limit; n++) {
        const side = n % 2 ? 1 : -1;
        const tail = Math.floor(n / 2);
        const drift = ((time * 1.35 + i * 0.5) % 1) + tail;
        const sign = data.phase === 'depart' ? 1 : -1;
        mod.position.set(side * (0.86 + drift * 0.55), -0.15, sign * (3.3 + drift * 0.83));
        mod.rotation.set(-Math.PI / 2, 0, side * (0.37 + drift * 0.038) * sign);
        mod.scale.set(0.08 + 0.07 * data.wake, (1.75 - tail * 0.15) * (0.5 + data.wake), 1);
        mod.updateMatrix();
        model.wake.setMatrixAt(n, mod.matrix);
      }
      if (limit) model.wake.instanceMatrix.needsUpdate = true;
    }
  }
}
