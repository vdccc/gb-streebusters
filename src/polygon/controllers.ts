import type { Game } from '../game';
import { cellAt, Flow, frontage } from '../world';
import type { Enemy, Input, Point } from '../model';
import type { SpawnSpec, TrialSpec } from './scenario';
import type { TrialSession } from './session';

export type Transform = NonNullable<TrialSpec['transform']>;
const axes = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] } as const;
export function local({ origin, bearing }: Transform, right: number, forward: number): Point {
  const [x, z] = axes[bearing];
  return { x: origin.x - z * right + x * forward, z: origin.z + x * right + z * forward };
}

type Driven = Enemy & { fixture?: SpawnSpec; fixtureCursor?: number; fixtureRoute?: Flow };

function propertySteering(unit: Driven, game: Game, index: number) {
  const lot = game.map.objectives[index];
  if (!lot?.hp) return;
  const cell = cellAt(unit.x, unit.z);
  if (game.navigation.target[cell] === index) return { hunt: false };
  // The shared field leads to the closest lot. A prescribed target can be farther.
  const route = unit.fixtureRoute ?? new Flow();
  if (!unit.fixtureRoute || route.target[cell] !== index || game.blocked(route.next(cell))) {
    unit.fixtureRoute = route;
    route.clear();
    game.map.tiles.forEach((tile, i) => {
      if (!game.blocked(i) && frontage(lot, tile)) route.seed(i, index);
    });
    route.fill(game.blocked);
  }
  if (route.distance[cell] > 0) return { hunt: false, at: game.map.tiles[route.next(cell)] };
  return { hunt: false };
}
/** Only replace steering requests. Braking, attacks, stun and acceleration belong to Fight. */
export function fixtureSteering(unit: Driven, game: Game): { hunt: boolean; at?: Point } | undefined {
  const spec = unit.fixture;
  if (!spec) return;
  let cursor = unit.fixtureCursor ?? 0;
  if (spec.controller === 'recorded') {
    const commands = spec.commands!;
    const age = game.combatTick - spec.tick;
    while (cursor < commands.length && commands[cursor].tick <= age) cursor++;
    unit.fixtureCursor = cursor;
    const direction = commands[cursor - 1];
    if (direction && (direction.x || direction.z))
      return { hunt: false, at: { x: unit.x + direction.x, z: unit.z + direction.z } };
    if (!spec.target) return { hunt: false, at: unit };
  }
  if (spec.controller === 'approach') {
    const route = spec.waypoints!;
    while (
      cursor < route.length &&
      Math.hypot(route[cursor].x - unit.x, route[cursor].z - unit.z) < 0.18
    )
      cursor++;
    unit.fixtureCursor = cursor;
    if (cursor < route.length) return { hunt: false, at: route[cursor] };
  }
  if (spec.target === 'mech') return { hunt: true };
  if (spec.target?.startsWith('property:'))
    return propertySteering(unit, game, Number(spec.target.slice(9)));
  if (spec.target) {
    const target = game.enemies.find((e: Driven) => e.fixture?.id === spec.target && e.hp > 0);
    if (target) return { hunt: false, at: target };
  }
}

function walk(frame: Input, transform: Transform, right: number, forward = 0) {
  const destination = local(transform, right, forward);
  frame.x = destination.x - transform.origin.x;
  frame.z = destination.z - transform.origin.z;
}

function refill(frame: Input, transform: Transform, tick: number, variant: string) {
  const travel = variant === 'road' ? 134 : 45;
  const visit = travel * 2 + 180;
  let elapsed = tick - 300;
  if (variant === 'blocked' && elapsed >= 0) {
    // Take the side street outbound. On return the same straight command
    // as the open control meets the barricade.
    frame.spray = elapsed >= visit + 30;
    if (elapsed < 15) walk(frame, transform, 0, 1);
    else if (elapsed < 15 + travel) walk(frame, transform, -1);
    else if (elapsed < 30 + travel) walk(frame, transform, 0, -1);
    else if (elapsed >= 30 + travel + 180 && !frame.spray) walk(frame, transform, 1);
    return;
  }
  if (variant === 'repeat' && elapsed >= visit + 300) elapsed -= visit + 300;
  frame.spray = elapsed < 0 || elapsed >= visit;
  if (frame.spray) return;
  if (elapsed < travel) walk(frame, transform, -1);
  else if (elapsed >= travel + 180) walk(frame, transform, 1);
}

export function scriptedInput({
  spec,
  combatTick: tick,
}: Pick<TrialSession, 'spec' | 'combatTick'>): Input {
  const { fixture, variant, player } = spec;
  const transform = spec.transform ?? { origin: player.position, bearing: 'N' };
  const frame: Input = {
    x: 0,
    z: 0,
    aim: { ...player.aim },
    spray: tick < 180,
    pulse: false,
    burst: false,
  };
  switch (fixture) {
    case 'F1':
      frame.spray = true;
      if (variant === 'swap' && tick % 120 >= 60) frame.aim = local(transform, 3, 4);
      break;
    case 'F3':
      frame.spray = tick === 0 && variant !== 'free';
      if (tick > 0 && tick <= 45) walk(frame, transform, -1);
      break;
    case 'F4':
      if (variant === 'corner') {
        frame.glide = tick < 55;
        if (frame.glide) walk(frame, transform, tick < 25 ? 1 : 0, tick < 25 ? 0 : 1);
      }
      break;
    case 'F5':
      const pack = variant === 'pack' || variant === 'side';
      frame.spray = pack && tick === 0;
      const time = tick - Number(pack);
      if (!pack && variant !== 'convoy') frame.pulse = tick === 0;
      else if (time >= 0 && time < 45) walk(frame, transform, -1);
      break;
    case 'F6':
      refill(frame, transform, tick, variant);
      break;
    case 'F7':
      frame.spray = tick < 120;
      break;
    case 'F8':
      frame.spray = false;
      if (variant === 'A07' && tick >= 12 && tick < 37) walk(frame, transform, 1);
      break;
  }
  return frame;
}
