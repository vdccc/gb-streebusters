import * as T from 'three';
import { IMPACTS } from './content';
import { MAX_ENEMIES } from './content';
import { PULSE_RADIUS } from './fight';
import { ArcBatch } from './view-arcs';
import { CounterjetFan } from './view-counterjet';
import type { Enemy, GameEvent, GameView, Point } from './model';
import { BURST_LANE, PARRY_LANE, THRUSTER_LANE, WaterStreamBank } from './view-water-jets';
import {
  BASE_NOZZLES,
  isBaseMutator,
  isWater,
  orbitRadius,
  ROTOR,
  rotorOffset,
  type Spiral,
} from './nozzles';
import { CastEffects } from './view-water-casts';
import { MistBank } from './view-water-mist';
import { PavementFilm } from './view-water-film';
import { WreckEffects } from './view-wreck';
import { DRIVE, driveHeading, nozzle } from './view-mech';
import { GLIDE_MAX_SPEED } from './movement';
import { gold, groundRing, paper, rust, water } from './view-craft';

const tau = Math.PI * 2;
const PALE = 0xc8f6ff;
const SPRAY = [water, 0x77ddf3, PALE];
const SPARK = [gold, 0xf3dd94, PALE];
const CHIPS = [rust, 0xd88764, paper];
const SLUDGE = [0x9d5a84, 0xcb8caf, 0x613451];
const SLUDGE_IMPACT = IMPACTS.drone!;
const PACKET_FLIGHT = SLUDGE_IMPACT.windup * 0.66;
const dropGeo = new T.OctahedronGeometry(0.5, 0);
const up = new T.Vector3(0, 1, 0);
const rippleGeo = groundRing(0.88, 1, 40);
const dropletCap = 360;
const rippleCap = 19;
const ringCapacity = rippleCap + MAX_ENEMIES;

interface Drop {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  life: number;
  full: number;
  color: number;
}

class Droplets {
  readonly mesh = new T.InstancedMesh(dropGeo, new T.MeshBasicMaterial(), dropletCap);
  private readonly brush = new T.Object3D();
  private readonly velocity = new T.Vector3();
  private readonly color = new T.Color();
  private readonly pool: Drop[] = Array.from({ length: dropletCap }, () => ({
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    size: 1,
    life: 0,
    full: 1,
    color: PALE,
  }));
  private cursor = 0;

  constructor() {
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  }

  add(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    size: number,
    life: number,
    color: number,
  ) {
    const p = this.pool[this.cursor++ % dropletCap];
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.size = size;
    p.life = p.full = life;
    p.color = color;
  }

  show(dt: number) {
    let n = 0;
    for (const p of this.pool) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vy -= 9.5 * dt;
      if (p.life <= 0 || p.y < 0.015) {
        p.life = 0;
        continue;
      }
      const speed = this.velocity.set(p.vx, p.vy, p.vz).length();
      const size = p.size * (0.45 + (0.55 * p.life) / p.full);
      if (speed > 0.01)
        this.brush.quaternion.setFromUnitVectors(up, this.velocity.multiplyScalar(1 / speed));
      this.brush.position.set(p.x, p.y, p.z);
      this.brush.scale.set(size, size * (1.13 + Math.min(speed, 13) * 0.17), size);
      this.brush.updateMatrix();
      this.mesh.setMatrixAt(n, this.brush.matrix);
      this.mesh.setColorAt(n++, this.color.setHex(p.color));
    }
    this.mesh.count = n;
    if (!n) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  clear() {
    for (const drop of this.pool) drop.life = 0;
    this.mesh.count = 0;
    this.cursor = 0;
  }
}

interface PacketOrigin extends Point {
  frame: number;
}

class SludgePackets {
  readonly mesh = new T.InstancedMesh(dropGeo, new T.MeshBasicMaterial(), 48 * 3);
  private readonly brush = new T.Object3D();
  private readonly tint = new T.Color();
  private readonly origins = new Map<Enemy, PacketOrigin>();
  private frame = 0;

  constructor() {
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  }

  show(game: GameView, reduced: boolean) {
    this.mesh.count = 0;
    if (game.phase !== 'combat') {
      this.origins.clear();
      return;
    }

    const frame = ++this.frame;
    for (const enemy of game.enemies) {
      if (enemy.kind !== 'drone' || !enemy.impact || enemy.windup <= 0 || enemy.windup > PACKET_FLIGHT)
        continue;
      let origin = this.origins.get(enemy);
      if (!origin) {
        origin = { x: enemy.x, z: enemy.z, frame };
        this.origins.set(enemy, origin);
      }
      origin.frame = frame;
      const progress = 1 - enemy.windup / PACKET_FLIGHT;
      this.put(origin, enemy.impact, progress, 0.32, SLUDGE[0]);
      if (reduced) continue;
      if (progress > 0.09) this.put(origin, enemy.impact, progress - 0.09, 0.17, SLUDGE[1]);
      if (progress > 0.18) this.put(origin, enemy.impact, progress - 0.18, 0.105, SLUDGE[2]);
    }

    for (const [enemy, origin] of this.origins) if (origin.frame !== frame) this.origins.delete(enemy);
    if (!this.mesh.count) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  private put(from: Point, to: Point, progress: number, size: number, color: number) {
    this.brush.position.set(
      T.MathUtils.lerp(from.x, to.x, progress),
      1.1 + 1.38 * progress - 2.37 * progress ** 2,
      T.MathUtils.lerp(from.z, to.z, progress),
    );
    this.brush.rotation.set(progress * 2.1, progress * 3.4, 0.3);
    this.brush.scale.set(size, size * 0.89, size * 1.15);
    this.brush.updateMatrix();
    if (this.mesh.count >= this.mesh.instanceMatrix.count) return;
    const n = this.mesh.count++;
    this.mesh.setMatrixAt(n, this.brush.matrix);
    this.mesh.setColorAt(n, this.tint.setHex(color));
  }

  clear() {
    this.mesh.count = 0;
    this.origins.clear();
  }
}

interface Ripple {
  x: number;
  z: number;
  lift: number;
  age: number;
  duration: number;
  end: number;
  strength: number;
  color: number;
}

// One instanced draw even when several sprinklers, a burst and a pulse overlap.
class Ripples {
  private readonly alpha = new T.InstancedBufferAttribute(new Float32Array(ringCapacity), 1).setUsage(
    T.DynamicDrawUsage,
  );
  private readonly brush = new T.Object3D();
  private readonly tint = new T.Color();
  readonly mesh = new T.InstancedMesh(
    rippleGeo.clone(),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `
      attribute float strength;
      varying vec4 vColor;
      void main() {
        vColor = vec4(instanceColor, strength);
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.);
      }`,
      fragmentShader: `
      varying vec4 vColor;
      void main() {
        gl_FragColor = vColor;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    }),
    ringCapacity,
  );
  private readonly pool: Ripple[] = Array.from({ length: rippleCap }, () => ({
    x: 0,
    z: 0,
    lift: 0,
    age: 0,
    duration: 0,
    end: 0,
    strength: 0,
    color: 0,
  }));
  private cursor = 0;

  constructor() {
    this.mesh.geometry.setAttribute('strength', this.alpha);
    this.mesh.setColorAt(0, this.tint);
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.count = 0;
  }

  add(at: Point, radius: number, duration: number, color: number, strength = 0.8, lift = 0.055) {
    const ring = this.pool[this.cursor++ % rippleCap];
    ring.x = at.x;
    ring.z = at.z;
    ring.lift = lift;
    ring.age = 0;
    ring.duration = duration;
    ring.end = radius;
    ring.strength = strength;
    ring.color = color;
  }

  show(dt: number, fronts: GameView['echoFronts'], reduced: boolean) {
    let count = 0;
    // Draw the actual fixed-step front, not a second clock or a delayed cosmetic ripple.
    if (fronts)
      for (const front of fronts) {
        if (count === MAX_ENEMIES) break;
        if (!front.radius) continue;
        this.brush.scale.set(front.radius, 1, front.radius);
        this.brush.position.set(front.x, 0.12, front.z);
        this.brush.updateMatrix();
        this.mesh.setMatrixAt(count, this.brush.matrix);
        this.mesh.setColorAt(count, this.tint.setHex(0x54f0ca));
        this.alpha.setX(count++, (reduced ? 0.53 : 0.96) * (1 - (0.42 * front.radius) / front.reach));
      }
    for (const ring of this.pool) {
      if (ring.age >= ring.duration) continue;
      ring.age += dt;
      const t = ring.age / ring.duration;
      if (t >= 1) continue;
      const radius = ring.end * (0.11 + t * 0.89);
      this.brush.scale.set(radius, 1, radius);
      this.brush.position.set(ring.x, ring.lift, ring.z);
      this.brush.updateMatrix();
      this.mesh.setMatrixAt(count, this.brush.matrix);
      this.mesh.setColorAt(count, this.tint.setHex(ring.color));
      this.alpha.setX(count++, ring.strength * (1 - t) ** 2);
    }
    this.mesh.count = count;
    if (!count) return;
    this.mesh.instanceMatrix.needsUpdate = this.alpha.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }

  clear() {
    for (const ring of this.pool) ring.age = ring.duration = 0;
    this.mesh.count = this.cursor = 0;
  }
}

function orbitScale(spiral: Spiral, distance: number) {
  const { waist, scale } = spiral;
  if (!waist) return scale;
  const outside = Math.max(3 - distance, distance - 5);
  return (
    scale * T.MathUtils.lerp(waist.inner, waist.outer, T.MathUtils.smoothstep(outside, 0, waist.blend))
  );
}

export class Waterworks {
  readonly group = new T.Group();
  private readonly droplets = new Droplets();
  private readonly ripples = new Ripples();
  private readonly packets = new SludgePackets();
  private readonly links = new ArcBatch('link');
  private readonly forks = new ArcBatch('fork');
  private readonly film = new PavementFilm();
  private readonly wreck = new WreckEffects();
  private detail = 1;
  private readonly jets = new WaterStreamBank();
  private casts?: CastEffects;
  private readonly counterjet = new CounterjetFan();
  private readonly dodge = new T.Mesh(
    new T.ShapeGeometry(
      [0, 0.22].map((y) => {
        const arrow = new T.Shape();
        arrow.moveTo(-0.33, y);
        arrow.lineTo(0, y + 0.16);
        arrow.lineTo(0.33, y);
        arrow.lineTo(0.33, y - 0.1);
        arrow.lineTo(0, y + 0.06);
        arrow.lineTo(-0.33, y - 0.1);
        return arrow;
      }),
    ),
    new T.MeshBasicMaterial({ color: 0x8dffe7, side: T.DoubleSide, depthTest: false }),
  );
  private readonly mist = new MistBank();
  private readonly muzzle = new T.Vector3();
  private mistDebt = 0;
  private laneCursor = 0;
  private readonly origin = new T.Vector3();
  private readonly bullets = new T.InstancedMesh(
    new T.SphereGeometry(1, 10, 6),
    new T.MeshBasicMaterial({ color: 0xbfffff }),
    64,
  );
  private readonly bullet = new T.Object3D();
  private readonly round = new T.Mesh(
    new T.SphereGeometry(1, 12, 8),
    new T.MeshBasicMaterial({ color: 0xbfffff, transparent: true }),
  );
  private sprayDebt = 0;
  private readonly exhaustMouth = new T.Vector3();
  private readonly exhaustTip = { x: 0, z: 0 };
  private exhaustMistDebt = 0;
  private exhaustWakeDebt = 0;
  private exhaustSide = 0;
  private ignition = 0;

  constructor() {
    this.group.add(
      this.jets.mesh,
      this.counterjet.mesh,
      this.mist.mesh,
      this.droplets.mesh,
      this.links.mesh,
      this.forks.mesh,
      this.ripples.mesh,
      this.film.mesh,
      this.wreck.mesh,
    );
    this.dodge.visible = false;
    this.dodge.renderOrder = 8;
    this.dodge.rotation.x = -Math.PI / 4;
    this.bullets.frustumCulled = false;
    this.group.add(this.packets.mesh, this.dodge, this.round, this.bullets);
  }

  private scatter(at: Point, count: number, force: number, palette: number[], lift = 0.12) {
    count = Math.max(1, Math.round(count * (0.32 + 0.68 * this.detail)));
    for (let i = 0; i < count; i++) {
      const angle = (i / count + (Math.random() - 0.5) * 0.13) * tau;
      const thrust = force * (0.4 + Math.random() * 0.6);
      const vx = Math.cos(angle) * thrust;
      const vz = Math.sin(angle) * thrust;
      const vy = 0.65 + Math.random() * force * 0.62;
      this.droplets.add(
        at.x,
        lift,
        at.z,
        vx,
        vy,
        vz,
        0.07 + Math.random() * 0.074,
        0.3 + Math.random() * 0.35,
        palette[i % palette.length],
      );
    }
  }

  private hammerRound(p: GameView['player']) {
    const batch = this.bullets;
    batch.count = 0;
    if (p.rounds)
      for (const { x, z, ux, uz, travel, range } of p.rounds) {
        // Blend the offset barrel into the centerline without steering rounds after launch.
        const offset = Math.max(0, 1 - travel / 3);
        const bullet = this.bullet;
        bullet.position.set(
          x + offset * (0.89 * ux - 0.398 * uz),
          0.87 - 0.77 * (travel / range) ** 2,
          z + offset * (0.89 * uz + 0.398 * ux),
        );
        bullet.rotation.y = Math.atan2(ux, uz);
        bullet.scale.set(0.09, 0.09, 0.24);
        bullet.updateMatrix();
        batch.setMatrixAt(batch.count++, bullet.matrix);
      }
    if (batch.count) batch.instanceMatrix.needsUpdate = true;
    const mesh = this.round;
    mesh.visible = false;
    if (p.nozzle !== 'hammer' || (p.mutator !== 'gau' && p.mutator !== 'railgun')) return false;
    if (p.mutator === 'gau') return true;
    const shot = p.railShot;
    if (!shot || shot.age >= 0.16) return true;
    const { from, at, age } = shot;
    mesh.visible = true;
    mesh.position.set((from.x + at.x) / 2, 0.55, (from.z + at.z) / 2);
    mesh.lookAt(at.x, 0.1, at.z);
    mesh.scale.set(0.045, 0.045, Math.hypot(at.x - from.x, at.z - from.z, 0.9) / 2);
    mesh.material.opacity = 1 - age / 0.16;
    return true;
  }

  private stream(game: GameView, dt: number, reduced: boolean, mistLimit: number) {
    const { player } = game;
    const lanes = player.streamLanes;
    if (
      this.hammerRound(player) ||
      !player.spraying ||
      !lanes.length ||
      (game.phase !== 'combat' && game.phase !== 'prep')
    ) {
      this.sprayDebt = this.mistDebt = 0;
      return;
    }
    const head = player.nozzle;
    const trickle = isWater(head);
    const strength = player.water > 0 && !trickle ? 1 : 0.44;
    const count =
      player.mutator === 'M04' ? Math.min(3, lanes.length) : Math.min(BURST_LANE, lanes.length);
    let activeProng = 0;
    if (player.mutator === 'M05' && game.effects) {
      activeProng = 3;
      for (const gap of game.effects) if (gap.source === 'M05') activeProng -= gap.id;
      if (activeProng === 3) activeProng = 0;
    }
    for (let i = 0; i < count; i++) {
      const { from, at, reflected } = lanes[i];
      if (reflected || (player.mutator === 'M06' && i === 2)) this.origin.set(player.x, 0.095, player.z);
      else nozzle(player, this.origin, activeProng || i);
      const length = Math.hypot(at.x - from.x, at.z - from.z);
      const { width, flare } = BASE_NOZZLES.narrow;
      const focus =
        player.mutator === 'M02'
          ? lanes[i].width /
            (width * (1 + 0.2 * game.levels.width) + length * flare * (1 + 0.25 * game.levels.width))
          : 1;
      // Pull the painted muzzle inside the clipped segment for point-blank impacts.
      const barrel = Math.min(1, length * 0.73);
      this.muzzle.set(
        from.x + (this.origin.x - player.x) * barrel,
        this.origin.y,
        from.z + (this.origin.z - player.z) * barrel,
      );
      this.jets.feed(
        i,
        this.muzzle,
        at,
        trickle ? 'narrow' : head,
        strength * (1 + game.levels.width * 0.13) * focus,
        strength * 0.96,
        dt,
        reduced || player.mutator === 'M04' || player.mutator === 'M05',
        lanes[i].spiral,
        lanes[i].beatPhase,
        game.yokai && Math.hypot(at.x - game.yokai.x, at.z - game.yokai.z) < 2.45 ? 1.15 : undefined,
      );
    }
    if (reduced || player.nozzle === 'hammer') return;
    // Share fallout across the lanes rather than multiplying the work by five for the fan.
    this.sprayDebt += dt * (48 + strength * 86) * (0.2 + 0.8 * this.detail);
    this.mistDebt += dt * mistLimit * (0.53 + strength * 0.34);
    while (this.sprayDebt >= 1 || this.mistDebt >= 1) {
      const plume = this.mistDebt >= 1;
      if (plume) this.mistDebt--;
      else this.sprayDebt--;
      const lane = this.laneCursor++ % count;
      const { at, width, from, spiral } = lanes[lane];
      if (lanes[lane].reflected || (player.mutator === 'M06' && lane === 2))
        this.origin.set(player.x, 0.095, player.z);
      else nozzle(player, this.origin, activeProng || lane);
      const dx = at.x - from.x,
        dz = at.z - from.z,
        len = Math.hypot(dx, dz);
      if (len < 0.15) continue;
      const impact = plume && Math.random() < 0.67;
      const t = impact ? 0.98 : plume ? 0.35 + Math.random() * 0.61 : 0.09 + Math.random() * 0.87;
      const mount = spiral ? 1 - T.MathUtils.smoothstep(t * spiral.length, 0, 2.5) : 1;
      const barrel = (1 - t) * Math.min(1, len * 0.73) * mount;
      const shift = (Math.random() - 0.5) * t * Math.min(width * 0.37, 0.34);
      let x = from.x + dx * t + (this.origin.x - player.x) * barrel + (dz / len) * shift;
      let z = from.z + dz * t + (this.origin.z - player.z) * barrel - (dx / len) * shift;
      let y = this.origin.y + (0.095 - this.origin.y) * t * t + 0.48 * t * (1 - t);
      if (spiral) {
        const d = spiral.length * t;
        const scale = orbitScale(spiral, d);
        const offset =
          rotorOffset(d, spiral.phase) * scale -
          t * rotorOffset(spiral.length, spiral.phase) * orbitScale(spiral, spiral.length);
        x -= Math.sin(spiral.heading) * offset;
        z += Math.cos(spiral.heading) * offset;
        y +=
          Math.min(1.25, orbitRadius(d) * scale * 0.58) *
          (1 + Math.sin(d * ROTOR.pitch - spiral.phase)) *
          (1 - T.MathUtils.smoothstep(t, 0.88, 1));
      }
      if (plume) {
        // Rebound curls back from the struck surface; the breeze subsequently takes over.
        const kick = impact ? -0.48 : 1.8;
        this.mist.add(x, y + 0.08, z, (kick * dx) / len, (kick * dz) / len, impact);
      } else {
        const travel = 1.65 + Math.random() * 1.45;
        this.droplets.add(
          x,
          y,
          z,
          dx * travel,
          -0.27 - t * 1.91,
          dz * travel,
          (0.049 + Math.random() * 0.064) * strength,
          Math.min(0.25, 0.02 + (1 - t) / travel),
          SPRAY[Math.floor(Math.random() * 3)],
        );
      }
    }
  }

  private showPulse(at: Point, radius: number | undefined, reduced: boolean) {
    if (radius !== undefined) {
      this.ripples.add(at, radius, 0.43, water, 0.78, 0.089);
      if (!reduced) this.scatter(at, 8, 3.8, SPRAY, 0.44);
      return;
    }
    this.scatter(at, reduced ? 11 : 38, 7.9, SPRAY, 0.28);
    this.ripples.add(at, PULSE_RADIUS, 0.38, PALE, 0.97, 0.089);
    this.ripples.add(at, PULSE_RADIUS - 0.12, 0.47, water, 1, 0.105);
    if (!reduced) {
      this.ripples.add(at, PULSE_RADIUS * 0.75, 0.42, water, 0.77, 0.119);
    }
  }

  private shrapnel({ at, fan }: GameEvent, reduced: boolean) {
    for (const tip of fan!) {
      const vx = (tip.x - at.x) * 4;
      const vz = (tip.z - at.z) * 4;
      this.droplets.add(at.x, 0.6, at.z, vx, 0.3, vz, 0.11, 0.25, PALE);
      if (reduced) continue;
      for (let i = 1; i <= 5; i++) {
        const speed = 1 - i * 0.13;
        this.droplets.add(at.x, 0.6, at.z, vx * speed, 0.3, vz * speed, 0.08, 0.22, water);
      }
    }
  }

  private showSignal(event: GameEvent, reduced: boolean) {
    const { at, kind, strength } = event;
    const fewer = reduced ? 0.28 : 1;
    switch (kind) {
      case 'shrapnel':
        this.shrapnel(event, reduced);
        break;
      case 'arc':
        this.links.add(at, event.from!);
        break;
      case 'crackle':
        this.forks.add(at);
        break;
      case 'compress':
        this.ripples.add(at, 0.68, 0.16, gold, 1, 0.11);
        if (!reduced) this.scatter(at, 7, 3.8, SPARK, 0.32);
        break;
      case 'relay':
        this.ripples.add(at, 0.85, 0.34, 0x8dffe7, 1, 0.085);
        this.ripples.add(at, 0.63, 0.32, PALE, 0.95, 0.09);
        break;
      case 'wake': {
        const from = event.from!;
        const dx = at.x - from.x,
          dz = at.z - from.z;
        const count = Math.ceil(Math.hypot(dx, dz) * 3);
        for (let i = 1; i <= count; i++) {
          const x = from.x + (dx * i) / count,
            z = from.z + (dz * i) / count;
          this.ripples.add({ x, z }, 0.38, 0.24, PALE, 0.9);
          if (!reduced) this.droplets.add(x, 0.26, z, dx, 1.3, dz, 0.12, 0.24, water);
        }
        break;
      }
      case 'glide': {
        this.ignition = 0;
        this.exhaustWakeDebt = 1;
        this.film.wet(at.x, at.z, 1.03, 0.93);
        this.ripples.add(at, 1.16, 0.28, PALE, 0.92);
        break;
      }
      case 'ram': {
        if (!reduced) this.scatter(at, 10, 4.8, SPRAY, 0.19);
        this.ripples.add(at, 1.46, 0.31, PALE, 0.9);
        this.film.wet(at.x, at.z, 0.74, 0.6);
        break;
      }
      case 'spray': {
        const pressure = strength ?? 1;
        const from = event.from ?? this.origin;
        this.film.wet(at.x, at.z, 0.96, 0.65 * pressure);
        // A straight streak from the muzzle to a rotor tip would cross dry pavement.
        if (event.nozzle !== 'rotary') {
          for (let i = 1; i <= 5; i++) {
            const t = 0.42 + i * 0.092;
            this.film.wet(
              T.MathUtils.lerp(from.x, at.x, t),
              T.MathUtils.lerp(from.z, at.z, t),
              0.34 + t * 0.18,
              t * t * 0.19 * pressure,
            );
          }
        }
        if (!reduced) this.scatter(at, (strength ?? 1) > 0.5 ? 7 : 2, 1.55, SPRAY);
        this.ripples.add(at, 0.32 + (strength ?? 1) * 0.27, 0.32, PALE, 0.55);
        break;
      }
      case 'burst':
        this.film.wet(at.x, at.z, 1.65, 0.94);
        this.jets.feed(BURST_LANE, this.origin, at, 'burst', 1, 0.94, 0, reduced);
        if (!reduced) this.mist.add(at.x, 0.32, at.z, 0, 0, true);
        this.scatter(at, Math.ceil(33 * fewer), 4.25, SPRAY, 0.25);
        this.ripples.add(at, 1.93, 0.41, water);
        this.ripples.add(at, 1.49, 0.3, PALE, 1, 0.081);
        break;
      case 'counterjet': {
        const { from, fan } = event;
        if (!from || !fan) break;
        this.counterjet.show(from, fan, reduced);
        for (let i = 0; i < fan.length; i += reduced ? 8 : 4) {
          this.film.wet(fan[i].x, fan[i].z, 0.31, 0.45);
          this.scatter(fan[i], reduced ? 1 : 3, 0.85, SPRAY, 0.22);
        }
        break;
      }
      case 'pulse':
        this.film.wet(at.x, at.z, strength ?? PULSE_RADIUS, 0.82);
        this.showPulse(at, strength, reduced);
        break;
      case 'splash':
        this.film.wet(at.x, at.z, Math.min(2.4, (strength ?? 3) * 0.65), 0.74);
        if (!reduced) this.scatter(at, 7, Math.min(7.5, (strength ?? 3) * 2), SPRAY, 0.56);
        this.ripples.add(at, (strength ?? 3) * 0.63, 0.34, water, 0.53);
        break;
      case 'sludge':
        this.scatter(at, reduced ? 5 : 17, 3.3, SLUDGE, 0.17);
        this.ripples.add(at, strength ?? SLUDGE_IMPACT.radius, 0.49, SLUDGE[1], 0.92, 0.083);
        break;
      case 'hit':
        this.scatter(at, Math.ceil(9 * fewer), 2.7, CHIPS, 0.56);
        this.ripples.add(at, 1.43, 0.39, rust, 0.89, 0.087);
        break;
      case 'claim':
        this.scatter(at, Math.ceil(17 * fewer), 3.64, CHIPS, 0.46);
        this.ripples.add(at, strength ?? 2.24, 0.62, strength === undefined ? rust : gold);
        break;
      case 'refill':
        this.film.wet(at.x, at.z, 0.76, 0.35);
        this.scatter(at, Math.ceil(9 * fewer), 1.2, SPRAY, 0.74);
        this.ripples.add(at, 1.1, 0.38, water, 0.8);
        break;
      case 'build':
        this.scatter(at, Math.ceil(12 * fewer), 2.56, SPARK, 0.12);
        this.ripples.add(at, 1.27, 0.47, paper, 0.83);
        break;
      case 'wave':
        this.ripples.add(at, 2.23, 0.42, gold, 0.68);
        break;
      case 'upgrade':
        this.ripples.add(at, 1.68, 0.48, gold, 0.72);
        break;
      case 'stamp':
        if (strength !== undefined) {
          this.ripples.add(at, strength, 0.45, 0xff957e, 0.95, 0.091);
          if (!reduced) this.scatter(at, 21, 5.2, CHIPS, 0.33);
        }
        break;
      case 'defeat':
        this.scatter(at, Math.ceil(23 * fewer), 3.9, CHIPS, 0.44);
        this.ripples.add(at, 2.1, 0.54, rust, 0.91);
        break;
    }
  }

  /** Burn cones and the rotating hip pods share a travel frame, independent of hose aim. */
  private thrusterWake(game: GameView, dt: number, reduced: boolean, mistLimit: number) {
    const { player } = game;
    const dash = player.dashTime > 0;
    if (!player.thrusting && !dash) {
      this.exhaustWakeDebt = this.exhaustMistDebt = this.ignition = 0;
      return;
    }
    const { x, z, glideVelocity } = player;
    const yaw = driveHeading(player);
    const ux = Math.sin(yaw);
    const uz = Math.cos(yaw);
    const momentum = Math.min(1, Math.hypot(glideVelocity.x, glideVelocity.z) / GLIDE_MAX_SPEED);
    this.ignition = Math.min(1, this.ignition + dt * 10);
    const launch = reduced ? 1 : 0.35 + 0.65 * this.ignition;
    const length = DRIVE.back + (dash ? 3.2 : (1.14 + 0.74 * momentum) * launch);
    for (let side = -1; side <= 1; side += 2) {
      this.exhaustMouth.set(
        x - ux * DRIVE.back + uz * DRIVE.side * side,
        DRIVE.height,
        z - uz * DRIVE.back - ux * DRIVE.side * side,
      );
      this.exhaustTip.x = x - ux * length + uz * 0.395 * side;
      this.exhaustTip.z = z - uz * length - ux * 0.395 * side;
      this.jets.feed(
        THRUSTER_LANE + Number(side === 1),
        this.exhaustMouth,
        this.exhaustTip,
        'thruster',
        dash ? 0.68 : 0.92 + momentum * 0.23,
        0.98,
        dt,
        reduced,
      );
    }
    this.exhaustWakeDebt = Math.min(
      3,
      this.exhaustWakeDebt + dt * (reduced ? 12 : 22 + 24 * this.detail),
    );
    while (this.exhaustWakeDebt >= 1) {
      this.exhaustWakeDebt--;
      this.film.wet(x - ux * (length - 0.14), z - uz * (length - 0.14), 0.87, 0.7);
    }
    // A soft steam wake shares the existing haze pool; no extra per-jet particle system.
    if (reduced) return;
    this.exhaustMistDebt += dt * mistLimit * 0.42;
    while (this.exhaustMistDebt >= 1) {
      this.exhaustMistDebt--;
      const side = this.exhaustSide++ % 2 ? 1 : -1;
      this.mist.add(
        x - ux * length + uz * 0.39 * side,
        0.35,
        z - uz * length - ux * 0.39 * side,
        -ux * 2.35,
        -uz * 2.35,
        true,
      );
    }
  }

  draw(game: GameView, dt: number, reduced: boolean, detail = 1) {
    const mistLimit = this.mist.configure(dt, detail, game.enemies.length, reduced);
    const crowd = Math.min(1, Math.max(0, (game.enemies.length - 24) / 80));
    this.detail = T.MathUtils.clamp(detail * (1 - 0.46 * crowd), 0, 1);
    nozzle(game.player, this.origin);
    for (const event of game.events) this.showSignal(event, reduced);
    if (game.phase === 'combat') {
      this.links.show(dt, reduced);
      this.forks.show(dt, reduced);
    } else {
      this.links.clear();
      this.forks.clear();
    }
    this.wreck.draw(game.events, dt, reduced, this.detail, game.scrap?.parts);
    this.dodge.visible = game.phase === 'combat' && game.player.dodgeFlash > 0;
    if (this.dodge.visible) this.dodge.position.set(game.player.x, 1.94, game.player.z);
    this.thrusterWake(game, dt, reduced, mistLimit);
    this.stream(game, dt, reduced, mistLimit);
    if (
      !this.casts &&
      (game.effects?.length || (game.player.streamLanes.length > 3 && game.player.mutator === 'M04'))
    )
      this.casts = new CastEffects(this.group);
    this.casts?.draw(game);
    const boss = game.yokai;
    if (boss && boss.parry > 0) {
      const { x, z, dx, dz, length } = boss.deflection;
      this.muzzle.set(x, 1.15, z);
      this.exhaustTip.x = x + dx * length;
      this.exhaustTip.z = z + dz * length;
      this.jets.feed(
        PARRY_LANE,
        this.muzzle,
        this.exhaustTip,
        'narrow',
        1.25,
        Math.min(1, boss.parry * 12),
        dt,
        reduced,
      );
    }
    this.jets.draw(
      dt,
      reduced,
      game.player.boosted,
      !isBaseMutator(game.player.mutator) || isWater(game.player.nozzle),
    );
    this.counterjet.draw(dt);
    this.mist.draw(dt);
    this.packets.show(game, reduced);
    this.droplets.show(dt);
    this.ripples.show(dt, game.echoFronts, reduced);
    this.film.draw(dt, reduced);
  }

  clear() {
    this.jets.clear();
    this.casts?.clear();
    this.round.visible = false;
    this.bullets.count = 0;
    this.counterjet.mesh.visible = false;
    this.links.clear();
    this.forks.clear();
    this.dodge.visible = false;
    this.mist.clear();
    this.droplets.clear();
    this.ripples.clear();
    this.film.clear();
    this.wreck.clear();
    this.packets.clear();
    this.ignition = 0;
    this.exhaustSide =
      this.exhaustWakeDebt =
      this.exhaustMistDebt =
      this.sprayDebt =
      this.mistDebt =
      this.laneCursor =
        0;
  }
}
