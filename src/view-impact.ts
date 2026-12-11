import type { GameEvent, Point } from './model';

/** One short, damped camera impulse at a time; outputs pixels in screen-right/screen-up space.
 * Scale at render time so the same kick reads in both the island overview and close follow. */
export class StreetImpact {
  x = 0;
  y = 0;
  private age = 1;
  private power = 0;
  private dx = 0;
  private dy = 1;
  private lock = 0;
  private chain = 0;
  private chainTime = 0;
  private distantLock = 0;
  private ramLock = 0;

  reset() {
    this.x = this.y = this.power = this.chain = this.chainTime = this.distantLock = this.lock = 0;
    this.ramLock = 0;
    this.age = 1;
  }

  private kick(power: number, x: number, y: number) {
    // Impacts compete instead of accumulating energy when a horde collapses together.
    if (power < this.power * Math.exp(-this.age * 10) || (this.lock > 0 && power <= this.power)) return;
    const length = Math.hypot(x, y);
    this.dx = length > 0.001 ? x / length : 0;
    this.dy = length > 0.001 ? y / length : -1;
    this.power = power;
    this.age = 0;
    this.lock = 0.085;
  }

  step(dt: number, events: readonly GameEvent[], player: Point, disabled: boolean) {
    if (disabled) return this.reset();
    this.age += dt;
    this.lock -= dt;
    this.distantLock -= dt;
    this.ramLock -= dt;
    this.chainTime -= dt;
    if (this.chainTime <= 0) this.chain = 0;
    for (const { kind, at, from, strength } of events) {
      const dx = at.x - (from?.x ?? player.x);
      const dz = at.z - (from?.z ?? player.z);
      switch (kind) {
        case 'glide':
          this.kick(4.5, -dx, dz);
          break;
        case 'ram':
          if (this.ramLock <= 0) {
            this.kick(6.7, -dx, dz);
            this.ramLock = 0.26;
          }
          break;
        case 'burst':
          this.kick(6.5, -dx, dz);
          break;
        case 'pulse':
          if (strength === undefined) this.kick(9.5, 0, -1);
          break;
        case 'hit':
          if (strength === 1 || strength === undefined) this.kick(8, dx, -dz);
          break;
        case 'airdrop':
          this.kick(15 / (1 + Math.hypot(dx, dz) * 0.1), 0.14, -1);
          break;
        case 'stamp':
          this.kick(strength === undefined ? 11 : 6, 0, -1);
          break;
        case 'claim':
          if (strength === undefined && this.distantLock <= 0) {
            this.kick(5.5, -dx, dz);
            this.distantLock = 0.45;
          }
          break;
        case 'shutdown':
          if (this.distantLock > 0) break;
          if (!this.chain) this.chainTime = 0.24;
          if (++this.chain >= 3) {
            this.kick(3.5, dx, -dz);
            this.distantLock = 0.52;
            this.chain = 0;
          }
          break;
      }
    }
    if (!this.power || this.age >= 0.34) {
      this.x = this.y = 0;
      return;
    }
    const envelope = this.power * Math.exp(-this.age * 15) * (1 - this.age / 0.34);
    const kick = envelope * Math.cos(this.age * 41);
    const rumble = envelope * Math.sin(this.age * 65) * 0.23;
    this.x = this.dx * kick - this.dy * rumble;
    this.y = this.dy * kick + this.dx * rumble;
  }
}
