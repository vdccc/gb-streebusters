import type { Enemy, Point } from './model';
import { UNITS } from './content';

export const SCRAP_LIMIT = 256;
export type ScrapPart = Point & {
  y: number;
  originX: number;
  originZ: number;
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
  heat: number;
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

  shatter(e: Enemy & { vx?: number; vz?: number }, streak = 0, ramFrom?: Point) {
    // Separate cosmetic entropy from the simulation's seeded wave/loot RNG.
    let seed = (e.livery ^ Math.imul(e.id, 0x45d9f3b)) >>> 0;
    const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const radius = UNITS[e.kind].radius;
    const base = radius > 0.8 ? 9 : radius > 0.48 ? 6 : 4;
    const count = base + (streak >= 20 ? 2 : streak >= 3 ? 1 : 0);
    for (let i = 0; i < count; i++) {
      let p: ScrapPart;
      if (this.parts.length === SCRAP_LIMIT) {
        p = this.parts[this.next++ % SCRAP_LIMIT];
      } else {
        p = this.cache.pop() ?? ({} as ScrapPart);
        this.parts.push(p);
      }
      const a = e.facing + ((i + rnd() * 0.4) * Math.PI * 2) / count;
      p.shape = i >= base ? 1 : i % 3;
      const panel = p.shape === 1;
      const speed = (panel ? 2 : 1.18) + rnd() * (panel ? 3.2 : 2);
      p.x = p.originX = e.x + Math.sin(a) * radius * 0.5;
      p.z = p.originZ = e.z + Math.cos(a) * radius * 0.5;
      p.y = (e.kind === 'drone' ? 1.15 : 0.25) + rnd() * radius;
      // Plates peel with the last hit; heavier hubs and motor teeth carry less momentum.
      const inherit = panel ? 0.31 : 0.18;
      p.vx = Math.sin(a) * speed + Math.max(-3, Math.min(3, (e.vx ?? 0) * inherit));
      p.vz = Math.cos(a) * speed + Math.max(-3, Math.min(3, (e.vz ?? 0) * inherit));
      if (ramFrom) {
        // The swept contact supplies a unit-length direction, independent of bot mass.
        p.vx += (e.x - ramFrom.x) * 3.8;
        p.vz += (e.z - ramFrom.z) * 3.8;
      }
      p.vy = (panel ? 2.8 : 1.25) + rnd() * 2.9;
      p.spin = (rnd() < 0.5 ? -1 : 1) * (panel ? 10 : 4.7) * (0.58 + rnd());
      p.angle = a;
      p.size = (0.18 + rnd() * 0.23 + (panel ? 0.1 : 0)) * Math.sqrt(radius / 0.4);
      p.age = 0;
      p.heat = streak >= 20 ? 2 : streak >= 10 ? 1 : 0;
      p.life = 1.6 + rnd() * 1.45;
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
      p.vy = Math.min(5.8, p.vy + kick * 0.17);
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
      const floor = Math.max(0.055, p.size * (p.shape === 1 ? 0.18 : 0.32));
      if (p.y <= floor) {
        p.y = floor;
        p.vy = p.vy < -0.75 ? -p.vy * (p.shape === 0 ? 0.49 : p.shape === 1 ? 0.34 : 0.23) : 0;
        drag = p.shape === 0 ? 2.4 : 4.1;
      }
      const damping = Math.max(0, 1 - dt * drag);
      p.vx *= damping;
      p.vz *= damping;
      p.spin *= damping;
      p.angle += p.spin * dt;
    }
  }
}
