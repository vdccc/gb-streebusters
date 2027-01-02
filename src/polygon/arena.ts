import type { Point } from '../model';
import type { NozzlePair } from '../nozzle-pair';
import type { RuleEdit } from '../rules';
import { fixture } from './fixtures';
import type { SpawnSpec, TrialSpec } from './scenario';

export const ARENA_RESPAWN_TICKS = 30;
export const ARENA_HORIZON = 60 * 60 * 60;

export interface ArenaOptions {
  readonly pair?: NozzlePair;
  readonly edits?: readonly RuleEdit[];
}

/**
 * Manual practice yard: open street around the mech, four packs of stationary
 * dummies that respawn shortly after death, and a refill tap within walking range.
 */
export function arena(options: ArenaOptions = {}): TrialSpec {
  const base = fixture('F2');
  const origin = base.player.position;
  const at = (x: number, z: number): Point => ({ x: origin.x + x, z: origin.z + z });
  const dummy = (id: string, x: number, z: number): SpawnSpec => ({
    id,
    kind: 'clerk',
    variant: 'normal',
    position: at(x, z),
    facing: 0,
    tick: 0,
    count: 1,
    spacing: 0,
    controller: 'dummy',
  });
  const spawns: SpawnSpec[] = [
    // North pack: the first seat stays directly ahead of the starting mech.
    dummy('front', 0, -3),
    dummy('north-left', -2, -5),
    dummy('north-right', 2, -5),
    // East pack.
    dummy('east-lead', 5, 0),
    dummy('east-north', 7, -2),
    dummy('east-south', 7, 2),
    // South pack (behind the refill tap).
    dummy('south-lead', 0, 6),
    dummy('south-left', -2, 8),
    dummy('south-right', 2, 8),
    // West pack.
    dummy('west-lead', -5, 0),
    dummy('west-north', -7, -2),
    dummy('west-south', -7, 2),
  ];
  const terrain = structuredClone(base.terrain);
  terrain.taps = [{ ...at(0, 2), active: true }];
  return {
    ...base,
    terrain,
    spawns,
    phase: 'combat',
    control: 'manual',
    terminal: 'horizon',
    horizon: ARENA_HORIZON,
    director: 'fixed',
    respawn: ARENA_RESPAWN_TICKS,
    player: {
      ...base.player,
      position: origin,
      aim: at(0, -4),
      velocity: { x: 0, z: 0 },
      hp: 100,
      water: 300,
      tank: 300,
      pulseCooldown: 0,
      burstCooldown: 0,
      dashCooldown: 0,
    },
    pair: options.pair ?? base.pair,
    edits: options.edits ?? [],
  };
}
