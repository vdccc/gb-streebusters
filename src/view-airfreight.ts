import * as T from 'three';
import type { LandingCraft } from './landing';
import { sculpt, smooth } from './view-craft';

const steel = 0x536985;
const graphite = 0x192c43;
const enamel = 0xe9f2f8;
const orange = 0xff932d;
const violet = 0x6155a0;
const glass = 0x69d5dc;
const pivot = 0.78;
const reach = 1.95;
// Leave the striped apron and all three file heads in front of the freight deck.
const touchdown = -1.26;
const sides = [-1, 1];

function skycrane() {
  const body = sculpt((p) => {
    p.box(0, 0, 0, 3.9, 0.28, 0.65, graphite);
    p.part('bevel', 0, 0.04, 0, 1.52, 0.84, 2.64, orange);
    p.part('bevel', 0, 0.18, 0.63, 1.31, 0.45, 1.74, graphite);
    p.part('bevel', 0, 0.24, 0.74, 1.23, 0.22, 1.63, glass);
    p.box(0, 0.49, -0.22, 0.88, 0.1, 1.2, enamel);
    for (let i = 0; i < 4; i++) p.box(0, 0.56, -0.66 + i * 0.2, 0.67, 0.06, 0.1, graphite);

    for (const s of sides) {
      p.box(s * 0.54, 0.09, -1.27, 0.15, 0.64, 1.17, steel);
      p.box(s * 0.54, 0.37, -1.69, 0.16, 0.19, 0.33, orange);
      p.box(s * 1.1, -0.14, 0, 0.25, 0.39, 1.67, steel);
      p.part('tube', s * 1.84, 0.09, 0, 0.73, 0.66, 0.73, orange);
      p.part('tube', s * 1.84, 0.43, 0, 0.47, 0.2, 0.47, graphite);
    }
  });
  body.name = 'freight-carrier';
  const rotors = sides.map((s) => {
    const fan = sculpt((p) => {
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI * 2) / 3;
        p.part('box', Math.sin(a) * 0.61, 0, Math.cos(a) * 0.61, 0.21, 0.07, 1.19, graphite, 0, a);
        p.part('box', Math.sin(a) * 1.19, 0, Math.cos(a) * 1.19, 0.22, 0.08, 0.22, enamel, 0, a);
      }
      p.part('bevel', 0, 0, 0, 0.42, 0.23, 0.42, steel);
    });
    fan.position.set(s * 1.84, 0.58, 0);
    body.add(fan);
    return fan;
  });
  const cables = sculpt((p) => {
    for (const s of sides) {
      for (const z of [-0.74, 0.74]) p.box(s * 1.1, -0.5, z, 0.058, 1, 0.058, graphite);
    }
  });
  body.add(cables);
  return { body, rotors, cables };
}

function launcher() {
  const base = sculpt((p) => {
    p.box(0, 0.12, 0, 2.76, 0.26, 1.98, graphite);
    p.part('tube', 0, pivot, 0, 0.44, 2.63, 0.44, steel, 0, 0, Math.PI / 2);
    for (const s of sides) {
      p.part('bevel', s * 1.1, 0.5, 0, 0.59, 0.92, 1.51, violet);
      p.part('tube', s * 1.36, pivot, 0, 0.59, 0.12, 0.59, orange, 0, 0, Math.PI / 2);
      for (let i = 0; i < 5; i++) {
        p.part('tube', s * (0.32 + i * 0.12), pivot, 0, 0.72, 0.07, 0.72, orange, 0, 0, 1.72);
      }
    }
  });
  base.name = 'freight-catapult';
  const arm = sculpt((p) => {
    p.box(0, 0, -0.86, 0.35, 0.3, 2.49, graphite);
    p.box(0, 0, -reach, 2.31, 0.24, 0.36, violet);
    for (const s of sides) {
      p.box(s * 0.18, 0, -1, 0.06, 0.19, 1.36, enamel);
      p.box(s * 1.05, 0, -reach, 0.28, 0.22, 0.69, orange);
    }
  });
  arm.name = 'spring-arm';
  arm.position.y = pivot;
  base.add(arm);
  return { base, arm };
}

function podShell() {
  const shell = new T.Group();
  shell.name = 'freight-pod';
  const doors = sides.map((s) => {
    const door = sculpt((p) => {
      p.box(0, 0.46, 0, 0.11, 0.95, 2.16, violet);
      p.box(-s * 0.64, 0.91, 0, 1.29, 0.12, 2.16, violet);
      p.box(-s * 0.65, 0.99, 0, 1.24, 0.06, 0.34, orange);
      for (const z of [-0.87, 0.87]) {
        p.box(-s * 0.64, 0.98, z, 1.24, 0.08, 0.16, steel);
        for (const x of [0.2, 0.64, 1.08]) p.part('tube', -s * x, 1.04, z, 0.12, 0.07, 0.12, enamel);
      }
    });
    door.position.set(s * 1.3, 0.21, 0);
    shell.add(door);
    return door;
  });
  return { shell, doors };
}

function pallet() {
  const deck = sculpt((p) => {
    p.box(0, 0.13, 0, 2.69, 0.16, 2.22, steel);
    p.box(0, 0.44, -1.07, 2.5, 0.54, 0.11, graphite);
    for (const s of sides) {
      p.box(s * 1.22, 0.23, 0, 0.12, 0.09, 2.22, orange);
      for (const z of [-0.74, 0.74]) p.box(s * 1.1, 0.29, z, 0.19, 0.24, 0.21, graphite);
    }
  });
  deck.name = 'freight-deck';
  const latch = sculpt((p) => {
    p.box(0, 0.33, 0, 2.53, 0.66, 0.11, graphite);
    for (let i = -3; i <= 3; i++) p.part('box', i * 0.34, 0.33, 0, 0.17, 0.58, 0.14, orange, 0, 0, -0.4);
  });
  latch.name = 'pallet-latch';
  latch.position.set(0, 0.2, 1.05);
  deck.add(latch);
  return { deck, latch };
}

export class Airfreight {
  readonly root = new T.Group();
  private readonly carrier = skycrane();
  private readonly launcher = launcher();
  private readonly pod = podShell();
  private readonly pallet = pallet();
  readonly deck = this.pallet.deck;

  constructor() {
    this.root.add(this.launcher.base, this.carrier.body, this.deck);
    this.deck.add(this.pod.shell);
  }

  draw(data: LandingCraft, time: number, reduced: boolean, detail: number) {
    const { apron, lip, outward } = data.berth;
    const far = (apron.x - lip.x) * outward.x + (apron.z - lip.z) * outward.z - 9;
    const leaving = data.phase === 'depart';
    const t = reduced ? Number(data.phase !== 'approach') : data.progress;
    const open = reduced ? Number(data.phase === 'unload') : data.ramp;
    const carrier = data.transport === 'carrier';
    this.carrier.body.visible = carrier;
    this.launcher.base.visible = this.pod.shell.visible = !carrier;
    this.deck.visible = !leaving || !reduced;
    this.pallet.latch.rotation.x = (carrier ? smooth(0.65, 1, open) : open) * 1.78;
    if (carrier) this.hoist(far, t, open, leaving, reduced || detail < 0.5 ? 0 : time);
    else this.launch(far, t, open, leaving);
  }

  private hoist(far: number, t: number, open: number, leaving: boolean, spin: number) {
    const { body, cables, rotors } = this.carrier;
    const flight = leaving ? smooth(0.26, 1, t) : (1 - t) ** 2;
    const z = touchdown + (far - touchdown) * flight;
    const height = 3.28 + flight * 1.34;
    body.position.set(0, height, z);
    for (let i = 0; i < 2; i++) rotors[i].rotation.y = sides[i] * (0.65 + spin * 15);

    const drop = 1 - smooth(0, 0.65, open);
    const lift = (height - 1.39) * drop;
    cables.scale.y = height - lift - 0.35;
    this.deck.position.set(0, lift, z);
  }

  private launch(far: number, t: number, open: number, leaving: boolean) {
    const { base, arm } = this.launcher;
    base.position.z = far;
    const angle = Math.PI / 2;
    arm.rotation.x = angle * (leaving ? 1 - smooth(0.1, 0.76, t) : smooth(0, 0.18, t));
    for (let i = 0; i < 2; i++) this.pod.doors[i].rotation.z = -sides[i] * open * 1.58;

    if (leaving) {
      // The folded empty crate slides back over the broken edge and falls into the cut.
      const retreat = smooth(0.21, 0.61, t);
      this.deck.position.set(0, -10 * smooth(0.55, 1, t), touchdown + retreat * (far + 5 - touchdown));
    } else {
      const arc = Math.max(0, (t - 0.18) / 0.82);
      const seat = far - reach * Math.cos(arm.rotation.x);
      const height = pivot + reach * Math.sin(arm.rotation.x) + 0.14;
      this.deck.position.set(0, (1 - arc) * (height + 4 * arc * 4.5), seat + (touchdown - seat) * arc);
    }
  }
}
