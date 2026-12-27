import * as T from 'three';
import { BottleFlightView } from './view-airdrop';
import { groundRing, ink, sculpt, smooth, type Sculpt, type SculptMesh } from './view-craft';
import * as model from './view-yokai-model';
import {
  DEMOLITION_TIME,
  YOKAI_SCALE,
  SLASH_REACH,
  SPIN_REACH,
  THRUST_REACH,
  type Yokai,
  type YokaiPart,
} from './yokai';

const halfPi = Math.PI / 2;
const mix = T.MathUtils.lerp;
const oxide = new T.Color(0xc74a2c);
const white = new T.Color(0xffffff);

// Only parts with independent hit feedback need a material of their own.
function enamel(recipe: (p: Sculpt) => void) {
  const mesh = sculpt(recipe);
  mesh.material = mesh.material.clone();
  return mesh;
}

function impact(mesh: SculptMesh, part: YokaiPart) {
  mesh.material.emissive.setRGB(6 * part.flash, 3 * part.flash, 1.7 * part.flash);
}

class Tracks {
  private readonly left = enamel(model.crawler);
  private readonly right = this.left.clone();
  private readonly port = sculpt(model.links);
  private readonly starboard = this.port.clone();

  constructor(frame: T.Group) {
    this.left.name = 'Left crawler';
    this.right.name = 'Right crawler';
    this.right.material = this.left.material.clone();
    this.port.material = this.left.material;
    this.starboard.material = this.right.material;
    this.left.add(this.port);
    this.right.add(this.starboard);
    frame.add(this.left, this.right);
  }

  private track(wheel: SculptMesh, belt: SculptMesh, part: YokaiPart, travel: number) {
    const live = part.hp > 0;
    wheel.position.set(part.side, 0, -0.08);
    wheel.rotation.z = live ? 0 : -Math.sign(part.side) * 0.18;
    wheel.scale.y = live ? 1 : 0.72;
    wheel.material.color.setHex(live ? 0xffffff : 0x844a3d);
    belt.visible = live;
    belt.position.z = travel;
    impact(wheel, part);
  }

  draw(boss: Yokai, reduced: boolean) {
    const travel = reduced ? 0 : (boss.treadDistance % model.LINK) - model.LINK / 2;
    this.track(this.left, this.port, boss.parts.left, travel);
    this.track(this.right, this.starboard, boss.parts.right, travel);
  }
}

class Mask {
  private readonly face = enamel(model.oni);
  private readonly jaw = sculpt(model.jaw);
  private readonly eyes = enamel(model.fireEyes);
  private readonly burner = enamel(model.burner);

  constructor(upper: T.Group) {
    const glass = sculpt(model.cab);
    glass.name = 'Cab glass';
    glass.position.set(0, 1.93, 1.045);
    glass.rotation.x = -0.82;
    this.face.name = 'Oni mask';
    this.jaw.material = this.face.material;
    this.burner.position.set(0, -0.49, 0.244);
    this.eyes.name = 'Burning eyes';
    this.eyes.position.set(0, -0.035, 0.13);
    this.burner.name = 'Burning mouth';
    this.face.add(this.jaw, this.burner, this.eyes);
    glass.add(this.face);
    upper.add(glass);
  }

  draw(boss: Yokai, reduced: boolean) {
    this.face.visible = boss.parts.mask.hp > 0;
    if (!this.face.visible) return;
    const flame = boss.action === 'flame';
    const heat = boss.berserk ? (boss.action === 'draw' ? smooth(0, 0.18, boss.progress) : 1) : 0;
    const opening = flame ? (boss.winding ? smooth(0, 0.78, boss.progress) : 1) : 0;
    const flicker = reduced ? 0 : heat * (Math.sin(boss.age * 22) + Math.sin(boss.age * 37)) * 0.045;
    this.jaw.position.y = -0.565 - 0.14 * heat - opening * 0.15;
    this.jaw.rotation.x = -opening * 0.24;
    this.burner.visible = this.eyes.visible = heat > 0;
    this.eyes.scale.y = heat + flicker;
    this.eyes.material.emissive.setRGB(0.7 + flicker, 0.13 + flicker, 0);
    this.burner.scale.setScalar(heat * 0.84 + 0.4 * opening + flicker);
    this.burner.material.emissive.setRGB(0.64 + opening, 0.13 + opening * 0.3 + flicker, 0);
    impact(this.face, boss.parts.mask);
    if (boss.berserk) this.face.material.emissive.r += 0.09 + 0.24 * opening;
  }
}

class Engine {
  private readonly port = enamel(model.bonnet);
  private readonly crust = sculpt(model.oxidation);
  private readonly starboard: SculptMesh;
  private readonly secondCrust = this.crust.clone();
  private readonly tray = enamel(model.cards);
  private readonly fans: SculptMesh[] = [];

  constructor(upper: T.Group) {
    this.starboard = this.port.clone();
    this.port.scale.x = -1;
    this.port.add(this.crust);
    this.starboard.add(this.secondCrust);
    this.tray.name = 'Three video cards';
    const fan = sculpt(model.fan);
    for (let card = -1; card <= 1; card++) {
      for (const side of [-1, 1]) {
        const rotor = this.fans.length ? fan.clone() : fan;
        rotor.position.set(card * model.CARD_PITCH, 0, side * model.FAN_OFFSET);
        this.fans.push(rotor);
        this.tray.add(rotor);
      }
    }
    upper.add(this.port, this.starboard, this.tray);
  }

  private cover(boss: Yokai, t: number) {
    const x = 0.56 + 2.38 * t;
    const y = 1.97 + 1.14 * Math.sin(Math.PI * t) - 2.74 * t * t;
    const z = -0.61 - 0.41 * t;
    this.port.position.set(-x, y, z);
    this.starboard.position.set(x, y, z);
    this.port.rotation.z = 3.8 * t;
    this.starboard.rotation.z = -3.8 * t;
    this.port.material.color.copy(white).lerp(oxide, boss.rust);
    this.crust.position.y = this.secondCrust.position.y = (boss.rust - 1) * 0.139;
    this.crust.visible = this.secondCrust.visible = boss.rust > 0;
    impact(this.port, boss.parts.body);
  }

  draw(boss: Yokai, reduced: boolean) {
    const ejection = boss.action === 'draw' && !reduced ? Math.min(1, boss.progress * 2.2) : 1;
    this.port.visible = this.starboard.visible = !boss.berserk || ejection < 1;
    if (this.port.visible) this.cover(boss, boss.berserk ? ejection : 0);
    this.tray.visible = boss.berserk;
    if (!this.tray.visible) return;
    this.tray.position.set(0, 1.68 + 0.58 * smooth(0.12, 0.86, ejection), -0.61);
    impact(this.tray, boss.parts.core);
    const time = reduced ? 0 : boss.age;
    for (let i = 0; i < this.fans.length; i++) {
      const speed = (i % 2 ? -1 : 1) * (8.5 + 0.72 * i);
      this.fans[i].rotation.y = i + speed * time;
    }
  }
}

// Grip, wrist pitch/yaw/roll, elbow. The elbow leads on the windup, then the wrist
// overtakes it. The two telescoping rams join the actual joint centers, not the hilt.
type Pose = [number, number, number, number, number, number, number, number, number];
const ready: Pose = [1.35, 1.04, 1.72, -0.08, -1.4, -0.16, 2.03, 2.64, 0.79];
const loose: Pose = [1.49, 0.96, 1.69, 0.21, -0.58, 0.65, 1.86, 2.06, 0.85];
const block: Pose = [1.16, 1.36, 1.96, -0.25, -1.37, -0.64, 2.18, 2.23, 1.19];
const cocked: Pose = [1.42, 1.78, 1.45, -0.31, 1.5, -0.66, 2.31, 2.65, -0.22];
const cutEnd: Pose = [-1.3, 1.19, 1.45, 0.09, -1.39, 0.46, 0.88, 1.39, 1.91];
const follow: Pose = [-1.55, 1.05, 1.38, 0.2, -1.68, 0.91, 0.64, 1.2, 1.97];
const thrust: Pose = [0.35, 1.12, THRUST_REACH / YOKAI_SCALE - 2.54, 0.14, -0.09, 0.12, 1.2, 1.57, 1.78];
const chamber: Pose = [1.49, 1.45, 0.48, 0.05, -0.21, -1.12, 2.19, 2.17, -0.81];
const aside: Pose = [1.94, 1.2, 0.94, 0.22, 0.91, 0.58, 1.7, 2.46, 0.48];
const extended: Pose = [2.35, 1.34, 0, -0.04, halfPi + 0.055, 0, 1.97, 2.52, -0.51];
const reaching: Pose = [0.06, 1.43, 2.62, -0.26, 0.72, 0.73, 1.43, 1.62, 2.24];
const bite: Pose = [-1.32, 1.91, 1.75, 0, halfPi, 0.36, 0.16, 1.58, 2.65];
const drawn: Pose = [-1.64, 2.18, 3.04, -0.42, 1.22, 0.46, 0.36, 2.14, 2.83];
const brandish: Pose = [3.04, 2.11, 1.34, -0.87, 0.24, -1.21, 2.31, 2.77, 0.27];
const windup: Partial<Record<Yokai['action'], Pose>> = {
  slash: cocked,
  thrust: chamber,
  spin: extended,
  flame: aside,
};

function link(mesh: SculptMesh, from: T.Vector3, to: T.Vector3, twist: number) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const span = Math.hypot(dx, dz);
  mesh.position.copy(from);
  mesh.rotation.set(-Math.atan2(dy, span), Math.atan2(dx, dz), twist, 'YXZ');
  mesh.scale.z = Math.hypot(span, dy);
}

class SwordArm {
  private readonly base = new T.Vector3(1.14, 1.29, 0.21);
  private readonly joint = new T.Vector3();
  private readonly socket = new T.Vector3();
  private readonly tip = new T.Vector3();
  private readonly shoulder = sculpt(model.ram);
  private readonly elbow = this.shoulder.clone();
  private readonly upperArm = enamel(model.boom);
  private readonly forearm = this.upperArm.clone();
  private readonly wrist = sculpt(model.claw);
  private readonly bucket = sculpt(model.bucket);
  private readonly first = enamel((p) => model.katana(p, false));
  private readonly second = enamel((p) => model.katana(p, true));
  private readonly entry: Pose = [...ready];
  private current: Yokai['action'] = 'hunt';
  private previous: Yokai['action'] = 'hunt';

  constructor(
    private readonly world: T.Group,
    upper: T.Group,
  ) {
    this.shoulder.name = 'Shoulder';
    this.elbow.name = 'Elbow';
    this.wrist.name = 'Emergency claw';
    this.bucket.name = 'Shovel';
    this.first.name = 'Steel katana';
    this.second.name = 'Ember katana';
    this.bucket.material = this.upperArm.material;
    this.shoulder.add(this.upperArm);
    this.elbow.add(this.forearm);
    this.wrist.add(this.bucket, this.first);
    this.pose(ready, ready, 0);

    const empty = sculpt(model.sheath);
    const starboard = empty.clone();
    empty.name = 'Port sheath';
    starboard.name = 'Starboard sheath';
    const rack = sculpt((paint) => {
      for (const x of [-0.8, 0.8]) {
        paint.box(x, 1.45, -1.78, 0.19, 1.46, 0.32, ink);
        paint.box(x, 1.97, -1.97, 0.2, 0.2, 0.98, ink);
        paint.box(x, 2.1, -2.35, 0.14, 0.4, 0.4, 0xd89026);
      }
    });
    upper.add(rack);
    empty.position.set(-1.61, 2.16, -2.35);
    empty.rotation.set(0.02, halfPi, 0, 'YXZ');
    starboard.position.set(1.61, 2.26, -1.87);
    starboard.rotation.set(0.08, -halfPi, 0, 'YXZ');
    upper.add(this.shoulder, this.elbow, this.wrist, empty, starboard, this.second);
  }

  // A guard can be hit or the case can blow off mid-swing. Start the next
  // gesture at the last rendered joints, not an assumed idle pose.
  private transition(action: Yokai['action']) {
    const { position: p, rotation: r } = this.wrist;
    p.toArray(this.entry, 0);
    this.entry[3] = r.x;
    this.entry[4] = r.y;
    this.entry[5] = r.z;
    this.joint.toArray(this.entry, 6);
    this.previous = this.current;
    this.current = action;
  }

  private pose(a: Pose, b: Pose, t: number, lead = 0) {
    const e = smooth(0, 1, t + lead * t * (1 - t));
    const h = smooth(0, 1, t);
    this.joint.set(mix(a[6], b[6], e), mix(a[7], b[7], e), mix(a[8], b[8], e));
    this.wrist.position.set(mix(a[0], b[0], h), mix(a[1], b[1], h), mix(a[2], b[2], h));
    this.wrist.rotation.set(mix(a[3], b[3], h), mix(a[4], b[4], h), mix(a[5], b[5], h), 'YXZ');
  }

  private crawl(boss: Yokai) {
    const raised = Math.sin(Math.PI * boss.swordLift);
    const reach = boss.swordReach / YOKAI_SCALE;
    this.wrist.rotation.set(0.85 - 0.32 * raised, 0, 0, 'YXZ');
    this.tip.set(-0.109, 0, 2.746).applyQuaternion(this.wrist.quaternion);
    this.wrist.position.set(1.38, 0.06 + raised * 0.8, 2.38 + reach).sub(this.tip);
    this.joint.set(1.94, 2.62 + raised * 0.22, 0.34 + reach * 0.6);
  }

  private guard(boss: Yokai, time: number) {
    const hit = boss.parry / 0.18;
    const raised = boss.action === 'guard' ? smooth(0, 0.21, boss.progress) : 0;
    this.pose(boss.action === 'guard' ? this.entry : ready, block, raised, 0.72);
    this.wrist.position.y += 0.048 * Math.sin(time * 4.4) + 0.15 * hit;
    this.wrist.position.z -= 0.26 * hit;
    this.wrist.rotation.z -= 0.52 * hit;
    this.wrist.rotation.y -= 0.13 * hit;
    this.joint.z -= 0.32 * hit;
    this.joint.y += 0.2 * hit;
  }

  private slash(boss: Yokai) {
    const t = boss.progress;
    const a = boss.bladeAngle;
    const yaw = a + 0.32 * Math.sin(a);
    this.pose(cocked, cutEnd, boss.backhand ? 1 - t : t, 0.64);
    // Keep the tip on the simulated arc while the hand cuts across the cab.
    const radius = 2.74 * Math.cos(this.wrist.rotation.x);
    this.wrist.position.x = (SLASH_REACH / YOKAI_SCALE) * Math.sin(a) - radius * Math.sin(yaw);
    this.wrist.position.z = (SLASH_REACH / YOKAI_SCALE) * Math.cos(a) - radius * Math.cos(yaw);
    this.wrist.rotation.y = yaw + 0.055;
    this.joint.z += 0.81 * Math.sin(Math.PI * t);
  }

  private exchange(t: number, rest: Pose) {
    // Reach across the jaw, lift the left-hand hilt clear, then sweep to the right.
    if (t < 0.18) this.pose(this.entry, reaching, t / 0.18, 0.7);
    else if (t < 0.34) this.pose(reaching, bite, (t - 0.18) / 0.16, 0.62);
    else if (t < 0.64) this.pose(bite, drawn, smooth(0.38, 0.64, t), 0.22);
    else if (t < 0.82) this.pose(drawn, brandish, (t - 0.64) / 0.18, 0.41);
    else this.pose(brandish, rest, (t - 0.82) / 0.18, 0.52);
    this.bucket.rotation.z = -0.61 * Math.sin(Math.PI * smooth(0, 0.36, t));
  }

  private recover(t: number, rest: Pose) {
    if (this.previous === 'slash' && this.entry[4] < 0) {
      if (t < 0.18) this.pose(this.entry, follow, t / 0.18);
      else this.pose(follow, rest, (t - 0.18) / 0.82, 0.45);
      return;
    }
    this.pose(this.entry, rest, t, 0.52);
    this.wrist.position.y -= 0.32 * Math.sin(Math.PI * t);
  }

  private animate(boss: Yokai, time: number) {
    const t = boss.progress;
    const rest = boss.parts.arm.hp ? ready : loose;
    this.bucket.rotation.z = 0;
    if (boss.action !== this.current) this.transition(boss.action);
    if (boss.action === 'recover') return this.recover(t, rest);
    if (boss.action === 'draw') return this.exchange(t, rest);
    if (boss.crawlPhase > 0) return this.crawl(boss);
    if (boss.guarding || (boss.action === 'flame' && boss.parry > 0)) return this.guard(boss, time);
    const wind = windup[boss.action];
    if (boss.winding && wind) {
      if (boss.backhand) this.pose(cutEnd, cutEnd, 0);
      else this.pose(this.entry, wind, t, 0.91);
      this.wrist.rotation.x -= 0.48 * Math.sin(Math.PI * t);
      this.joint.y += 0.38 * Math.sin(Math.PI * t);
      return;
    }
    switch (boss.action) {
      case 'slash':
        return this.slash(boss);
      case 'thrust':
        this.pose(chamber, thrust, boss.extension, 0.36);
        this.joint.z += 0.28 * Math.sin(t * Math.PI);
        this.wrist.rotation.z += 0.21 * Math.sin(t * Math.PI);
        // Constrain the actual point of the curved katana to the collision stroke.
        this.tip.set(-0.109, 0, 2.746).applyQuaternion(this.wrist.quaternion);
        this.wrist.position.z = boss.thrustTip / YOKAI_SCALE - this.tip.z;
        this.wrist.position.x = 0.84 * (1 - boss.extension) - this.tip.x;
        return;
      case 'spin':
        this.pose(extended, extended, 0);
        this.wrist.rotation.z = 0.49 * Math.sin(Math.PI * 2 * t);
        this.joint.y -= 0.46 * Math.sin(Math.PI * t);
        return;
      case 'flame':
        return this.pose(aside, aside, 0);
      default:
        return this.pose(rest, rest, 0);
    }
  }

  private release(drop: NonNullable<Yokai['drop']>, reduced: boolean) {
    const t = reduced ? 1 : Math.min(1, drop.age / 0.39);
    const angle = drop.yaw - ready[4];
    const x = (this.entry[0] - ready[0]) * (1 - t);
    const z = (this.entry[2] - ready[2]) * (1 - t);
    const c = Math.cos(angle),
      s = Math.sin(angle);
    this.first.position.set(
      drop.x + c * x + s * z,
      mix(this.entry[1], 0.19, t * t),
      drop.z + c * z - s * x,
    );
    this.first.rotation.set(
      mix(this.entry[3], 0.047, t),
      mix(angle + this.entry[4], drop.yaw, t),
      this.entry[5] * (1 - t),
      'YXZ',
    );
  }

  private swords(boss: Yokai, reduced: boolean) {
    const drop = boss.drop;
    const parent = drop ? this.world : this.wrist;
    if (this.first.parent !== parent) {
      parent.add(this.first);
      this.first.scale.setScalar(drop ? YOKAI_SCALE : 1);
    }
    if (drop) {
      this.release(drop, reduced);
    } else {
      this.first.position.set(0, 0, 0);
      this.first.rotation.set(0, 0, 0);
    }
    const held = boss.berserk && (boss.action !== 'draw' || boss.progress >= 0.34);
    const extend = boss.action !== 'spin' ? 0 : boss.winding ? smooth(0, 1, boss.progress) : 1;
    const bladeScale = mix(1, (SPIN_REACH / YOKAI_SCALE - extended[0]) / 2.74, extend);
    if (!drop) this.first.scale.z = bladeScale;
    this.second.scale.z = held ? bladeScale : 1;
    if (held) {
      this.second.position.copy(this.wrist.position);
      this.second.quaternion.copy(this.wrist.quaternion);
    } else {
      this.second.position.set(bite[0], bite[1], bite[2]);
      this.second.rotation.set(bite[3], bite[4], bite[5], 'YXZ');
    }
    const parry = boss.parry / 0.18;
    const heat = boss.winding ? 0.42 * boss.progress : boss.counterCharge * 1.6;
    this.first.material.emissive.setRGB(drop ? 0 : heat, parry * 0.68, parry);
    const flare = held ? parry : 0;
    this.second.material.emissive.setRGB(held ? 0.13 + heat : 0, flare * 0.68, flare);
  }

  draw(boss: Yokai, reduced: boolean) {
    const live = boss.parts.arm.hp > 0;
    this.upperArm.visible = this.forearm.visible = this.bucket.visible = live;
    impact(this.upperArm, boss.parts.arm);
    this.animate(boss, reduced ? 0 : boss.age);
    this.socket.set(0, 0.19, 0).applyQuaternion(this.wrist.quaternion).add(this.wrist.position);
    link(this.shoulder, this.base, this.joint, this.wrist.rotation.z * 0.23);
    link(this.elbow, this.joint, this.socket, this.wrist.rotation.z * 0.58);
    this.swords(boss, reduced);
  }
}

export class YokaiView {
  readonly group = new T.Group();
  private readonly frame = new T.Group();
  private readonly upper = new T.Group();
  private readonly tracks = new Tracks(this.frame);
  private readonly engine = new Engine(this.upper);
  private readonly mask = new Mask(this.upper);
  private readonly arm = new SwordArm(this.group, this.upper);
  private readonly supply = new BottleFlightView(this.group);

  constructor() {
    this.group.name = 'Yokai';
    this.upper.name = 'Slewing platform';
    const contact = new T.Mesh(
      groundRing(0, 1, 16),
      new T.MeshBasicMaterial({ color: ink, transparent: true, opacity: 0.32, depthWrite: false }),
    );
    contact.position.set(0, 0.045, 0.12);
    contact.scale.set(1.91, 1, 1.84);
    contact.renderOrder = 1;
    this.upper.add(sculpt(model.deck));
    this.frame.scale.setScalar(YOKAI_SCALE);
    this.frame.add(contact, this.upper);
    this.group.add(this.frame);
  }

  draw(boss: Yokai, reduced: boolean): void {
    this.frame.position.set(boss.x, 0, boss.z);
    this.frame.rotation.y = boss.yaw;
    const spinning = boss.action === 'spin' && !boss.winding;
    const yaw = spinning ? boss.bladeAngle - halfPi : 0;
    const driving = boss.action === 'slash';
    const lean = boss.winding ? -0.055 * boss.progress : 0.1 * Math.sin(Math.PI * boss.progress);
    const tilt = driving && !reduced ? lean : 0;
    const slam = boss.age / DEMOLITION_TIME;
    const kick = !reduced && slam < 1 ? Math.sin(Math.PI * Math.min(1, slam * 2)) : 0;
    this.upper.position.y = 0.24 * kick;
    this.upper.rotation.set(tilt - 0.17 * kick, yaw, 0, 'YXZ');
    this.supply.draw(boss.supplies.drops, reduced);
    this.tracks.draw(boss, reduced);
    this.engine.draw(boss, reduced);
    this.mask.draw(boss, reduced);
    this.arm.draw(boss, reduced);
  }
}
