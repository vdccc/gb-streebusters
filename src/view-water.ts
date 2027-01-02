import * as T from 'three';
import { IMPACTS } from './content';
import { MAX_ENEMIES } from './content';
import { PULSE_RADIUS } from './fight';
import { ArcBatch } from './view-arcs';
import { CounterjetFan } from './view-counterjet';
import type { GameEvent, GameView, Point } from './model';
import { WaterStreamBank } from './view-water-jets';
import { MAX_FLIGHTS } from './flight';
import { CastEffects } from './view-water-casts';
import { SplashBeads } from './view-water-splashes';
import { PavementFilm } from './view-water-film';
import { WreckEffects } from './view-wreck';
import { DRIVE, driveHeading } from './view-mech';
import { GLIDE_EXHAUST_SPEED, GLIDE_MAX_SPEED, LAUNCH_EXHAUST_SPEED } from './movement';
import { gold, groundRing, paper, rust, water } from './view-craft';
import { waterDropGeometry, waterDropMaterial } from './view-water-drop';

const tau = Math.PI * 2;
const PALE = 0xc8f6ff;
const SPRAY = [water, 0x77ddf3, PALE];
const SPARK = [gold, 0xf3dd94, PALE];
const CHIPS = [rust, 0xd88764, paper];
const SLUDGE = [0x9d5a84, 0xcb8caf, 0x613451];
const SLUDGE_IMPACT = IMPACTS.drone!;
const sludgeGeo = new T.OctahedronGeometry(0.5, 0);
const up = new T.Vector3(0, 1, 0);
const rippleGeo = groundRing(0.88, 1, 40);
const dropletCap = 360;
const rippleCap = 19;
// Big slugs are authored against the collision width; the old 0.34 factor left them ~3x tiny.
export const HAMMER_SLUG_VISUAL_SCALE = 3;
const HAMMER_SLUG_MIN_WIDTH = 0.2;
const ROUND_RADIUS_FACTOR = 0.34;
const ROUND_RADIUS_MIN = 0.075;
const ROUND_RADIUS_MAX = 0.26;
const ROUND_STRETCH = 1.35;
const ringCapacity = rippleCap + MAX_ENEMIES * 3 + MAX_FLIGHTS;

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
  readonly mesh = new T.InstancedMesh(waterDropGeometry, waterDropMaterial(), dropletCap);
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
    this.mesh.renderOrder = 7;
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    // Establish instanceColor before first draw so the shader always sees droplet tints.
    this.mesh.setColorAt(0, this.color.setHex(PALE));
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
      this.brush.scale.set(size, size * (1 + Math.min(speed, 13) * 0.1), size);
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

class SludgePackets {
  readonly mesh = new T.InstancedMesh(sludgeGeo, new T.MeshBasicMaterial(), MAX_ENEMIES * 3);
  private readonly brush = new T.Object3D();
  private readonly tint = new T.Color();

  constructor() {
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  }

  show(game: GameView, reduced: boolean) {
    this.mesh.count = 0;
    if (game.phase !== 'combat' || !game.defenseFlights) return;
    for (const { from, impact, progress } of game.defenseFlights.siege) {
      this.put(from, impact, progress, 0.32, SLUDGE[0]);
      if (reduced) continue;
      if (progress > 0.09) this.put(from, impact, progress - 0.09, 0.17, SLUDGE[1]);
      if (progress > 0.18) this.put(from, impact, progress - 0.18, 0.105, SLUDGE[2]);
    }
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
      varying vec2 vRing;
      void main() {
        vColor = vec4(instanceColor, strength);
        vRing = position.xz;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.);
      }`,
      fragmentShader: `
      varying vec4 vColor;
      varying vec2 vRing;
      void main() {
        float r = length(vRing);
        float band = smoothstep(.885,.915,r)*(1.-smoothstep(.95,.998,r));
        float crest = smoothstep(.925,.985,r);
        vec3 tint = mix(vColor.rgb, vec3(.86,.98,1.), crest*.42);
        gl_FragColor = vec4(tint, vColor.a*(.4+.6*band));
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

  private put(i: number, at: Point, radius: number, y: number, color: number, alpha: number) {
    this.brush.scale.set(radius, 1, radius);
    this.brush.position.set(at.x, y, at.z);
    this.brush.updateMatrix();
    this.mesh.setMatrixAt(i, this.brush.matrix);
    this.mesh.setColorAt(i, this.tint.setHex(color));
    this.alpha.setX(i, alpha);
  }

  show(dt: number, game: GameView, reduced: boolean) {
    const fronts = game.echoFronts;
    let count = 0;
    // Draw the actual fixed-step front, not a second clock or a delayed cosmetic ripple.
    if (fronts)
      for (const front of fronts) {
        if (count === MAX_ENEMIES) break;
        if (!front.radius) continue;
        const alpha = (reduced ? 0.53 : 0.96) * (1 - (0.42 * front.radius) / front.reach);
        this.put(count++, front, front.radius, 0.12, 0x54f0ca, alpha);
      }
    if (game.defenseFlights) {
      for (const p of game.defenseFlights.sprays) {
        if (count >= ringCapacity - rippleCap - MAX_FLIGHTS) break;
        const alpha = (p.extra ? 0.95 : 0.59) * (1 - (0.44 * p.radius) / p.range);
        this.put(count++, p, p.radius, 0.14, p.extra ? PALE : water, alpha);
      }
    }
    if (game.flights) {
      for (const p of game.flights) {
        if (p.source !== 'lastDrop') continue;
        this.put(count++, p, p.travel, 0.16, PALE, reduced ? 0.66 : 1);
      }
    }
    for (const ring of this.pool) {
      if (ring.age >= ring.duration) continue;
      ring.age += dt;
      const t = ring.age / ring.duration;
      if (t >= 1) continue;
      const radius = ring.end * (0.11 + t * 0.89);
      this.put(count++, ring, radius, ring.lift, ring.color, ring.strength * (1 - t) ** 2);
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
  private readonly banks = [this.jets];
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
  private readonly splashes = new SplashBeads();
  private readonly muzzle = new T.Vector3();
  private readonly bullets = new T.InstancedMesh(waterDropGeometry, waterDropMaterial(), 128);
  private readonly bullet = new T.Object3D();
  private readonly bulletDir = new T.Vector3();
  private readonly roundMaterial = waterDropMaterial();
  private readonly round = new T.Mesh(waterDropGeometry, this.roundMaterial);
  private readonly exhaustMouth = new T.Vector3();
  private readonly exhaustTip = { x: 0, z: 0 };
  private exhaustWakeDebt = 0;
  private sprinklerDebt = 0;
  private sprinklerCursor = 0;
  private ignition = 0;

  constructor() {
    this.group.add(
      this.jets.mesh,
      this.counterjet.mesh,
      this.splashes.mesh,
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
    this.bullets.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.bullets.count = 0;
    this.round.visible = false;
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

  private putBullet(x: number, y: number, z: number, radius: number, stretch: number) {
    if (this.bullets.count >= this.bullets.instanceMatrix.count) return;
    const bullet = this.bullet;
    bullet.position.set(x, y, z);
    bullet.scale.set(radius * 2, radius * 2 * stretch, radius * 2);
    bullet.updateMatrix();
    this.bullets.setMatrixAt(this.bullets.count++, bullet.matrix);
  }

  private roundRadius(width: number, slug: boolean) {
    const base = T.MathUtils.clamp(
      (width || 0.39) * ROUND_RADIUS_FACTOR,
      ROUND_RADIUS_MIN,
      ROUND_RADIUS_MAX,
    );
    return slug ? base * HAMMER_SLUG_VISUAL_SCALE : base;
  }

  private hammerRound(p: GameView['player']) {
    const batch = this.bullets;
    batch.count = 0;
    if (p.rounds)
      for (const round of p.rounds) {
        const { x, z, ux, uz, travel, range, width } = round;
        const slug = (round as { slug?: boolean }).slug === true || width >= HAMMER_SLUG_MIN_WIDTH;
        // Blend the offset barrel into the centerline without steering rounds after launch.
        const offset = Math.max(0, 1 - travel / 3);
        const bx = x + offset * (0.89 * ux - 0.398 * uz);
        const bz = z + offset * (0.89 * uz + 0.398 * ux);
        const arc = range > 0 ? travel / range : 0;
        const y = 0.87 - 0.77 * arc * arc;
        const slope = range > 0 ? (-1.54 * travel) / (range * range) : 0;
        const dir = this.bulletDir.set(ux, slope, uz);
        if (dir.lengthSq() < 1e-8) dir.set(ux, 0, uz);
        dir.normalize();
        this.bullet.quaternion.setFromUnitVectors(up, dir);
        const radius = this.roundRadius(width, slug);
        const stretch = ROUND_STRETCH;
        this.putBullet(bx, y, bz, radius, stretch);
        // Two smaller droplets trail the main slug and inherit its bearing.
        const tail = radius * stretch * 2.2;
        this.putBullet(
          bx - dir.x * tail,
          y - dir.y * tail,
          bz - dir.z * tail,
          radius * 0.5,
          stretch * 0.8,
        );
        this.putBullet(
          bx - dir.x * tail * 1.75,
          y - dir.y * tail * 1.75,
          bz - dir.z * tail * 1.75,
          radius * 0.32,
          stretch * 0.65,
        );
      }
    if (batch.count) batch.instanceMatrix.needsUpdate = true;
    const mesh = this.round;
    mesh.visible = false;
    const shot = p.railShot;
    if (!shot || shot.age >= 0.16) return;
    const { from, at, age } = shot;
    mesh.visible = true;
    mesh.position.set((from.x + at.x) / 2, 0.55, (from.z + at.z) / 2);
    const dir = this.bulletDir.set(at.x - from.x, -0.45, at.z - from.z);
    const length = Math.max(dir.length(), 0.001);
    dir.multiplyScalar(1 / length);
    mesh.quaternion.setFromUnitVectors(up, dir);
    mesh.scale.set(0.1, length / 1.375, 0.1);
    this.roundMaterial.uniforms.uOpacity.value = 1 - age / 0.16;
  }

  private stream(game: GameView, dt: number, reduced: boolean) {
    this.hammerRound(game.player);
    this.counterjet.mesh.visible = false;
    for (let i = 1; i < this.banks.length; i++) this.banks[i].mesh.visible = false;
    const flights = game.flights;
    if (!flights?.length) return;
    let bank = this.jets;
    for (let i = 0; i < flights.length; i++) {
      // Polygon tuning can extend the lifetime past the normal pool. Reuse
      // extra batches at the high-water mark without evicting live packets.
      if (i > 0 && i % MAX_FLIGHTS === 0) {
        if (bank !== this.jets) bank.draw();
        const index = i / MAX_FLIGHTS;
        if (!this.banks[index]) {
          const extra = new WaterStreamBank();
          this.banks.push(extra);
          this.group.add(extra.mesh);
        }
        bank = this.banks[index];
        bank.begin(dt, reduced);
      }
      const p = flights[i];
      if (p.source === 'lastDrop') continue;
      if (p.source === 'counterjet') {
        if (p.fan) this.counterjet.show(p, p.fan, reduced, p.travel);
      } else {
        bank.packet(p);
      }
    }
    if (bank !== this.jets) bank.draw();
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

  /** Live sprinkler heads keep shedding droplets along their expanding ripple. */
  private sprinklerSpray(game: GameView, dt: number, reduced: boolean) {
    const sprays = game.defenseFlights?.sprays;
    if (reduced || !sprays?.length) {
      this.sprinklerDebt = 0;
      return;
    }
    const rate = 34 * this.detail * sprays.length;
    this.sprinklerDebt = Math.min(8, this.sprinklerDebt + dt * rate);
    while (this.sprinklerDebt >= 1) {
      this.sprinklerDebt--;
      const spray = sprays[this.sprinklerCursor++ % sprays.length];
      this.scatter(spray, 1, 4.4 + spray.pressure * 0.5, SPRAY, 0.56);
    }
  }

  private showSignal(event: GameEvent, reduced: boolean) {
    const { at, kind, strength } = event;
    const fewer = reduced ? 0.28 : 1;
    switch (kind) {
      case 'arc':
        this.links.add(at, event.from);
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
        // Kickturn wakes carry a trail origin; gear cues emit only a point.
        const from = event.from ?? at;
        const dx = at.x - from.x,
          dz = at.z - from.z;
        const count = Math.max(1, Math.ceil(Math.hypot(dx, dz) * 3));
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
      case 'spray':
        // A swept hose packet paints pavement even when it touches no bot.
        this.film.wet(at.x, at.z, 0.68, 0.65 * (strength ?? 1));
        break;
      case 'waterHit': {
        if (reduced) break;
        const { x, z } = at;
        this.droplets.add(x - 0.2, 1, z, -1.6, 1.1, 0.4, 0.12, 0.13, water);
        this.droplets.add(x + 0.2, 1, z, 1.3, 1.8, -0.5, 0.1, 0.11, 0x77ddf3);
        break;
      }
      case 'pulse':
        this.film.wet(at.x, at.z, strength ?? PULSE_RADIUS, 0.82);
        this.showPulse(at, strength, reduced);
        break;
      case 'splash':
        this.film.wet(at.x, at.z, Math.min(2.4, (strength ?? 3) * 0.65), 0.74);
        if (strength === undefined) break;
        if (!reduced) this.scatter(at, 7, Math.min(7.5, strength * 2), SPRAY, 0.56);
        this.ripples.add(at, strength * 0.63, 0.34, water, 0.53);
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
  private thrusterWake(game: GameView, dt: number, reduced: boolean) {
    const { player } = game;
    const dash = player.dashTime > 0;
    if (!player.thrusting && !dash) {
      this.exhaustWakeDebt = this.ignition = 0;
      return;
    }
    const { x, z, glideVelocity } = player;
    const yaw = driveHeading(player);
    const ux = Math.sin(yaw);
    const uz = Math.cos(yaw);
    const momentum = Math.min(1, Math.hypot(glideVelocity.x, glideVelocity.z) / GLIDE_MAX_SPEED);
    const speed = dash ? LAUNCH_EXHAUST_SPEED : GLIDE_EXHAUST_SPEED;
    this.ignition = Math.min(dash ? 3.2 : 1.14 + 0.74 * momentum, this.ignition + dt * speed);
    const length = DRIVE.back + this.ignition;
    for (let side = -1; side <= 1; side += 2) {
      this.exhaustMouth.set(
        x - ux * DRIVE.back + uz * DRIVE.side * side,
        DRIVE.height,
        z - uz * DRIVE.back - ux * DRIVE.side * side,
      );
      this.exhaustTip.x = x - ux * length + uz * 0.395 * side;
      this.exhaustTip.z = z - uz * length - ux * 0.395 * side;
      this.jets.fixed(
        this.exhaustMouth,
        this.exhaustTip,
        true,
        dash ? 0.68 : 0.92 + momentum * 0.23,
        0.98,
        player.boosted,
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
  }

  draw(game: GameView, dt: number, reduced: boolean, detail = 1) {
    const crowd = Math.min(1, Math.max(0, (game.enemies.length - 24) / 80));
    this.detail = T.MathUtils.clamp(detail * (1 - 0.46 * crowd), 0, 1);
    for (const event of game.events) this.showSignal(event, reduced);
    if (game.phase === 'combat' || game.phase === 'prep') {
      this.links.show(dt, reduced);
      this.forks.show(dt, reduced);
    } else {
      this.links.clear();
      this.forks.clear();
    }
    this.wreck.draw(game.events, dt, reduced, this.detail, game.scrap?.parts);
    this.dodge.visible = game.phase === 'combat' && game.player.dodgeFlash > 0;
    if (this.dodge.visible) this.dodge.position.set(game.player.x, 1.94, game.player.z);
    this.jets.begin(dt, reduced);
    this.thrusterWake(game, dt, reduced);
    this.stream(game, dt, reduced);
    if (!this.casts && game.effects?.length) this.casts = new CastEffects(this.group);
    this.casts?.draw(game, reduced, this.detail);
    const boss = game.yokai;
    if (boss && boss.parry > 0) {
      const { x, z, dx, dz, length } = boss.deflection;
      this.muzzle.set(x, 1.15, z);
      this.exhaustTip.x = x + dx * length;
      this.exhaustTip.z = z + dz * length;
      this.jets.fixed(this.muzzle, this.exhaustTip, false, 1.25, Math.min(1, boss.parry * 12));
    }
    this.jets.draw();
    this.splashes.draw(game.splashes, reduced);
    this.packets.show(game, reduced);
    this.sprinklerSpray(game, dt, reduced);
    this.droplets.show(dt);
    this.ripples.show(dt, game, reduced);
    this.film.draw(dt);
  }

  clear() {
    for (const bank of this.banks) bank.clear();
    this.casts?.clear();
    this.round.visible = false;
    this.bullets.count = 0;
    this.counterjet.mesh.visible = false;
    this.links.clear();
    this.forks.clear();
    this.dodge.visible = false;
    this.splashes.clear();
    this.droplets.clear();
    this.ripples.clear();
    this.film.clear();
    this.wreck.clear();
    this.packets.clear();
    this.ignition = 0;
    this.exhaustWakeDebt = 0;
    this.sprinklerDebt = 0;
    this.sprinklerCursor = 0;
  }
}
