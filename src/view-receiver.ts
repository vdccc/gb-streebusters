import * as T from 'three';
import type { GameView, Point } from './model';
import type { Receiver } from './expansion/receiver';
import type { Spillway } from './expansion/spillway';
import { HEADER, VALVES, type ValveBank, type ValvePad } from './expansion/valves';
import {
  GroundBatch,
  gold,
  groundRing,
  ink,
  paper,
  rust,
  sculpt,
  water,
  type Sculpt,
} from './view-craft';

const danger = 0xff594a;
const prime = 0x62ffce;
const steel = 0x467283;
const ring = groundRing(0.92, 1);
const north = { x: 0, z: -1 };
const returnPaths = VALVES.map((pad) => ({
  x: Math.sign(HEADER.x - pad.x),
  z: Math.sign(HEADER.z - pad.z),
}));
const both = [-1, 1];

function stamp(p: Sculpt, x: number, y: number, z: number, id: number) {
  if (id === 1) {
    p.box(x, y, z, 0.15, 0.02, 0.87, paper);
    p.box(x - 0.09, y, z - 0.36, 0.24, 0.02, 0.13, paper);
    p.box(x, y, z + 0.37, 0.47, 0.02, 0.13, paper);
    return;
  }
  for (let i = -1; i <= 1; i++) p.box(x, y, z + i * 0.37, 0.62, 0.02, 0.13, paper);
  p.box(x + 0.24, y, z - 0.18, 0.14, 0.02, 0.37, paper);
  p.box(x + (id === 2 ? -0.24 : 0.24), y, z + 0.18, 0.14, 0.02, 0.37, paper);
}

function pipework(p: Sculpt) {
  for (const { id, x, z } of VALVES) {
    const lateral = id !== 1;
    for (const side of both) {
      const u = (x + HEADER.x) / 2 + (lateral ? 0 : side * 0.24);
      const v = (z + HEADER.z) / 2 + (lateral ? side * 0.24 : 0);
      p.box(u, 0.026, v, lateral ? 5 : 0.15, 0.04, lateral ? 0.15 : 5, steel);
    }
    p.part('tube', x, 0.056, z, 2, 0.06, 2, ink);
    p.part('tube', x, 0.091, z, 1.36, 0.025, 1.36, 0x23506a);
    stamp(p, x, 0.12, z, id);
  }
  p.box(0.5, 0.032, 6, 6, 0.03, 0.3, ink);
  for (let x = -2.25; x < 3.5; x += 0.5) p.part('box', x, 0.06, 6, 0.22, 0.02, 0.28, water, 0, 0.44);
}

function manifold(p: Sculpt) {
  const { x, z } = HEADER;
  p.box(x, 0.18, z, 3, 0.36, 3, ink);
  p.box(x, 0.39, z, 2.92, 0.11, 2.92, steel);
  for (const side of both) {
    for (const end of both) {
      p.part('bevel', x + side * 1.18, 0.51, z + end * 1.18, 0.36, 0.18, 0.36, gold);
    }
    p.part('tube', x + side * 0.95, 0.73, z, 0.88, 1.09, 0.88, rust, 0, 0, Math.PI / 2);
  }
  p.part('tube', x, 0.73, z - 0.95, 0.88, 1.09, 0.88, rust, Math.PI / 2);
  p.part('bevel', x, 0.86, z, 1.78, 0.98, 1.78, ink);
  p.part('tube', x, 1.27, z, 1.61, 0.19, 1.61, gold);
  p.part('tube', x, 1.42, z, 1.28, 0.2, 1.28, steel);
  p.part('tube', x, 1.56, z, 0.92, 0.11, 0.92, ink);
}

function shutter() {
  const mesh = sculpt((p) => {
    p.part('tube', 0, 0.54, 0, 1.3, 0.78, 1.3, ink);
    p.part('bevel', 0, 0.97, 0, 1.22, 0.17, 1.22, steel);
    for (let i = -1; i <= 1; i++) p.box(0, 1.07, i * 0.23, 0.77, 0.05, 0.12, paper);
  });
  mesh.name = 'coupling-shutter';
  return mesh;
}

export class ReceiverView {
  readonly group = new T.Group();
  private readonly ground = sculpt(pipework);
  private readonly body = sculpt(manifold);
  private readonly hatches = VALVES.map(shutter);
  private readonly marks = new GroundBatch(256);
  private readonly rings = new GroundBatch(12, 1, 2, ring);
  private readonly flood = new GroundBatch(2, 0.48, 3);
  private lines = 0;
  private circles = 0;
  private fills = 0;

  constructor() {
    this.body.name = 'pump-header';
    this.ground.name = 'valve-pads';
    this.flood.mesh.name = 'pressure-strip';
    this.marks.mesh.name = 'pressure-marks';
    this.group.add(
      this.ground,
      this.body,
      ...this.hatches,
      this.marks.mesh,
      this.rings.mesh,
      this.flood.mesh,
    );
  }

  private circle(at: Point, radius: number, color: number, y = 0.17) {
    this.rings.at(this.circles++, at.x, y, at.z, radius, radius, color);
  }

  private cross(at: Point, y: number) {
    for (const sign of both)
      this.marks.at(this.lines++, at.x, y, at.z, 1.36, 0.16, danger, (sign * Math.PI) / 4);
  }

  private dial(at: Point, radius: number, progress: number, color: number) {
    for (let i = 0; i < 12; i++) {
      const angle = (i * Math.PI) / 6;
      const x = at.x + radius * Math.sin(angle);
      const z = at.z - radius * Math.cos(angle);
      const fill = i < 12 * progress ? color : 0x65818f;
      this.marks.at(this.lines++, x, 0.16, z, radius * 0.4, 0.15, fill, -angle);
    }
  }

  private pad(pad: ValvePad, valves: ValveBank, selected: boolean) {
    if (pad.broken) return this.cross(pad, 0.19);
    const progress = pad.primed ? 1 - pad.offTicks / valves.holdTicks : pad.charge / valves.chargeTicks;
    this.dial(pad, 0.83, progress, pad.primed ? prime : gold);
    if (selected || pad.primed) this.circle(pad, 1, pad.primed ? prime : gold);
    if (pad.spent || pad.diverted) this.marks.at(this.lines++, pad.x, 0.18, pad.z, 1.4, 0.18, danger);
  }

  private faces(boss?: Receiver) {
    this.body.scale.y = boss?.done ? 0.35 : 1;
    for (let i = 0; i < this.hatches.length; i++) {
      const mesh = this.hatches[i];
      const face = boss?.couplings[i];
      mesh.visible = !!face;
      if (!face) continue;
      const open = boss?.active === face;
      mesh.position.set(face.x, 0, face.z);
      mesh.scale.y = open ? 0.25 : face.hp <= 0 ? 0.45 : 1;
      if (face.hp <= 0) this.cross(face, 0.52);
      if (!open) continue;
      this.circle(face, face.radius, prime, 0.78);
      this.circle(face, 0.4, paper, 0.8);
      this.marks.at(this.lines++, face.x, 0.82, face.z, (0.78 * face.hp) / face.maxHp, 0.17, gold);
    }
  }

  private strip(
    origin: Point,
    heading: Point,
    length: number,
    width: number,
    tracking: boolean,
    hit: boolean,
    color: number,
  ) {
    const angle = Math.atan2(heading.x, heading.z);
    const x = origin.x + (heading.x * length) / 2;
    const z = origin.z + (heading.z * length) / 2;
    if (hit) this.flood.at(this.fills++, x, 0.22, z, width * 2, length, color, angle);
    for (const side of both) {
      const u = origin.x + heading.z * side * width;
      const v = origin.z - heading.x * side * width;
      if (!tracking) {
        this.marks.at(this.lines++, u + x - origin.x, 0.2, v + z - origin.z, 0.11, length, color, angle);
        continue;
      }
      for (let i = 0; i < length; i += 0.75) {
        const d = Math.min(0.37, length - i);
        const along = i + d / 2;
        this.marks.at(
          this.lines++,
          u + heading.x * along,
          0.2,
          v + heading.z * along,
          0.09,
          d,
          color,
          angle,
        );
      }
    }
    this.marks.at(this.lines++, x * 2 - origin.x, 0.21, z * 2 - origin.z, 2 * width, 0.08, color, angle);
  }

  private arrows(origin: Point, heading: Point, length: number) {
    const angle = Math.atan2(heading.x, heading.z);
    for (let i = 0.8; i < length; i += 1.25) {
      for (const side of both) {
        const x = origin.x + heading.x * i + heading.z * side * 0.18;
        const z = origin.z + heading.z * i - heading.x * side * 0.18;
        this.marks.at(this.lines++, x, 0.24, z, 0.12, 0.52, paper, angle - side * 0.8);
      }
    }
  }

  private ordinary(game: GameView, street: Spillway) {
    if (game.phase === 'prep' && game.wave === 17 && game.rules) {
      const { halfWidth, reach } = game.rules.hazard.spillway;
      const pad = VALVES[0];
      this.strip(HEADER, north, HEADER.z - pad.z + 1, halfWidth, true, false, gold);
      this.strip(pad, north, reach, halfWidth, false, false, prime);
      this.circle(pad, 1, prime);
      this.arrows(pad, north, reach);
      return;
    }
    const { ray, returned, halfWidth, phase, continuation } = street;
    if (!ray || game.phase !== 'combat') return;
    this.strip(
      HEADER,
      ray.heading,
      phase === 'discharge' ? street.front : ray.length,
      halfWidth,
      phase === 'track',
      phase === 'discharge',
      gold,
    );
    const length = street.returnFront;
    if (!returned || !continuation || !length) return;
    const pad = VALVES[returned - 1];
    this.strip(pad, continuation.heading, length, halfWidth, false, true, prime);
    this.arrows(pad, continuation.heading, length);
  }

  private duel(game: GameView, boss: Receiver) {
    const { phase, heading, length, routed, relief, remaining } = boss;
    if (phase === 'track' || phase === 'lock' || phase === 'discharge') {
      const firing = phase === 'discharge';
      this.strip(HEADER, heading, firing ? boss.front : length, 1, phase === 'track', firing, danger);
    }
    if (phase === 'return' && routed) {
      const pad = VALVES[routed - 1];
      const inward = returnPaths[routed - 1];
      this.strip(pad, inward, boss.front, 0.5, false, true, prime);
      this.arrows(pad, inward, boss.front);
    }

    if (relief && (phase === 'warn' || phase === 'blast')) {
      const pad = VALVES[relief - 1];
      this.circle(pad, 2, danger);
      if (phase === 'blast') this.circle(pad, 1.65, paper);
      else this.dial(pad, 1.68, remaining / (game.rules?.boss.receiver.warn ?? 72), gold);
    }

    const lot = game.map.objectives[boss.propertyIndex];
    if (!lot || routed) return;
    this.circle(lot, 2.45, phase === 'bypass' ? danger : gold);
    if (phase === 'bypass') this.circle(lot, 2.19, paper);
  }

  draw(game: GameView, reduced: boolean) {
    const { machinery, receiver } = game;
    const street =
      game.hazardActive !== false && machinery && 'valves' in machinery ? machinery : undefined;
    const valves = receiver?.valves ?? street?.valves;
    this.ground.visible = !!valves;
    this.lines = this.circles = this.fills = 0;
    this.faces(receiver);
    if (valves) {
      const selected = receiver ? receiver.candidate : street?.ray?.candidate;
      for (const pad of valves.pads) this.pad(pad, valves, pad.id === selected);
      if (receiver) this.duel(game, receiver);
      else if (street) this.ordinary(game, street);
    }
    if (valves && !receiver?.done) {
      const angle = reduced ? 0 : (receiver?.ageTicks ?? 0) * 0.05;
      this.marks.at(this.lines++, HEADER.x, 1.63, HEADER.z, 0.8, 0.11, receiver ? danger : water, angle);
    }
    this.marks.show(this.lines);
    this.rings.show(this.circles);
    this.flood.show(this.fills);
  }

  dispose() {
    this.ground.geometry.dispose();
    this.body.geometry.dispose();
    for (const hatch of this.hatches) hatch.geometry.dispose();
    this.marks.dispose();
    this.rings.dispose();
    this.flood.dispose();
  }
}
