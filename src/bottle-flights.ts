import type { Game } from './game';
import type { Point } from './model';
import { openDistance } from './threats';
import { cellAt, distance } from './world';

export const RELEASE_AT = 1.15;
export const LANDED_AT = RELEASE_AT + 0.65;
export const DROP_LIMIT = 3;
const CANISTER_LITERS = 80;
const PICKUP_RADIUS = 2;
export type BottleDrop = Point & { age: number; side: number };

// Start across the line of attack, then try the opposite flank and nearby clear pads.
function landingPad(game: Game, boss: Point, drops: BottleDrop[], side: number) {
  const { player, map } = game;
  const cross = Math.atan2(player.z - boss.z, player.x - boss.x) + (side * Math.PI) / 2;
  for (const radius of [3.25, 2, 1]) {
    for (let i = 0; i < 16; i++) {
      const angle = cross + i * ((Math.PI * 7) / 8);
      const x = player.x + radius * Math.cos(angle);
      const z = player.z + radius * Math.sin(angle);
      const index = cellAt(x, z);
      if (game.blocked(index) || game.obstacle(index)) continue;
      const pad = map.tiles[index];
      if (distance(pad, boss) < 2.5 || distance(pad, map.helper) < 1) continue;
      if (drops.some((other) => distance(pad, other) < 1.4)) continue;
      const dx = pad.x - player.x,
        dz = pad.z - player.z;
      if (openDistance(game.blocked, player.x, player.z, dx, dz, 1) === 1) return pad;
    }
  }
}

export class BottleFlights {
  readonly drops: BottleDrop[] = [];
  private next = 1.1;
  private side = 1;

  step(game: Game, boss: Point, dt: number) {
    const { drops } = this;
    for (let i = drops.length - 1; i >= 0; i--) {
      const drop = drops[i];
      drop.age += dt;
      if (drop.age < LANDED_AT) continue;
      if (
        Math.ceil(game.player.water) < game.player.tank &&
        distance(game.player, drop) <= PICKUP_RADIUS
      ) {
        game.topUp(CANISTER_LITERS);
        game.signal('refill', drop);
      } else if (drop.age < 16) continue;
      drops.splice(i, 1);
    }

    this.next -= dt;
    if (this.next > 0) return;
    const pad = landingPad(game, boss, drops, this.side);
    if (!pad) {
      this.next = 0.5;
      return;
    }
    if (drops.length === DROP_LIMIT) drops.shift();
    drops.push({ x: pad.x, z: pad.z, side: this.side, age: 0 });
    this.side *= -1;
    this.next = game.player.water < CANISTER_LITERS ? 2.25 : 4.25;
    game.signal('rotors', pad);
  }
}
