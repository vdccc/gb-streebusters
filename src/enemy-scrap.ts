import type { Enemy, Point } from './model';
import { UNITS } from './content';

export const SCRAP_LIMIT = 256;
export type ScrapPart = Point & {
  y: number;
  vx: number;
  vy: number;
  vz: number;
  spin: number;
  angle: number;
  age: number;
  life: number;
  size: number;
  shape: number;
  color: number;
};
const PAINT = [0xd55c3b, 0x72beb4, 0xe7a843, 0x91a6b0, 0xab6980, 0x6a8bc1, 0xa2b484, 0xc49b70];

export class EnemyScrap {
  readonly parts: ScrapPart[] = [];
  private readonly cache: ScrapPart[] = [];
  private next = 0;

  clear() {
    while (this.parts.length) this.cache.push(this.parts.pop()!);
    this.next = 0;
  }

  shatter(e: Enemy) {
    // Separate cosmetic entropy from the simulation's seeded wave/loot RNG.
    let seed = (e.livery ^ Math.imul(e.id, 0x45d9f3b)) >>> 0;
    const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const radius = UNITS[e.kind].radius;
    const count = radius > 0.8 ? 9 : radius > 0.48 ? 6 : 4;
    for (let i = 0; i < count; i++) {
      let p: ScrapPart;
      if (this.parts.length === SCRAP_LIMIT) {
        p = this.parts[this.next++ % SCRAP_LIMIT];
      } else {
        p = this.cache.pop() ?? ({} as ScrapPart);
        this.parts.push(p);
      }
      const a = e.facing + ((i + rnd() * 0.4) * Math.PI * 2) / count;
      const speed = 0.9 + rnd() * 2.4;
      p.x = e.x + Math.sin(a) * radius * 0.5;
      p.z = e.z + Math.cos(a) * radius * 0.5;
      p.y = (e.kind === 'drone' ? 1.15 : 0.25) + rnd() * radius;
      p.vx = Math.sin(a) * speed;
      p.vz = Math.cos(a) * speed;
      p.vy = 1.9 + rnd() * 2.5;
      p.spin = (rnd() - 0.5) * 13;
      p.angle = a;
      p.size = (0.18 + rnd() * 0.26) * Math.sqrt(radius / 0.4);
      p.age = 0;
      p.life = 1.6 + rnd() * 1.45;
      p.shape = i % 3;
      p.color = p.shape === 0 ? 0x323d49 : p.shape === 2 ? 0xa3aaab : PAINT[e.livery & 7];
    }
  }

  jet(from: Point, ux: number, uz: number, length: number, radius: number, impulse: number, flare = 0) {
    for (const p of this.parts) {
      const dx = p.x - from.x,
        dz = p.z - from.z,
        along = dx * ux + dz * uz;
      if (
        along < 0 ||
        along > length ||
        Math.abs(dx * uz - dz * ux) > radius + along * flare + p.size * 0.4
      )
        continue;
      const kick = Math.min(7, impulse / Math.max(0.27, p.size));
      p.vx = Math.max(-9, Math.min(9, p.vx + ux * kick));
      p.vz = Math.max(-9, Math.min(9, p.vz + uz * kick));
      p.vy = Math.min(3.2, p.vy + kick * 0.17);
      p.spin = Math.min(13, p.spin + kick * 0.5);
    }
  }

  step(dt: number, blocked?: (x: number, z: number) => boolean) {
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      if ((p.age += dt) >= p.life) {
        const last = this.parts.pop()!;
        if (i < this.parts.length) this.parts[i] = last;
        this.cache.push(p);
        continue;
      }
      const nx = p.x + p.vx * dt,
        nz = p.z + p.vz * dt;
      if (blocked?.(nx, p.z)) p.vx *= -0.32;
      else p.x = nx;
      if (blocked?.(p.x, nz)) p.vz *= -0.32;
      else p.z = nz;
      p.vy -= 9.8 * dt;
      p.y += p.vy * dt;
      let drag = 0.4;
      if (p.y <= 0.08) {
        p.y = 0.08;
        p.vy = p.vy < -1 ? -p.vy * 0.29 : 0;
        drag = 3.8;
      }
      const damping = Math.max(0, 1 - dt * drag);
      p.vx *= damping;
      p.vz *= damping;
      p.spin *= damping;
      p.angle += p.spin * dt;
    }
  }
}
