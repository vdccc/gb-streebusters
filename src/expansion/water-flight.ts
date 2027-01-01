import { hullEntry } from '../grid';
import type { Point } from '../model';
import type { CombatContext } from './contracts';

export type WaterTarget = Parameters<CombatContext['hit']>[0];

/** A probe only resolves endpoint ties. A wall wins an exact tie with a hull. */
export function sweepWater(
  ctx: CombatContext,
  at: Point,
  dx: number,
  dz: number,
  length: number,
  width: number,
  motion: number,
  skip?: WaterTarget,
  coverWidth = width,
) {
  const probe = length + 1e-8;
  const end = { x: at.x + dx * probe, z: at.z + dz * probe };
  const wall = ctx.clip(at, end, coverWidth, motion);
  let distance = Math.min(length, wall);
  let target: WaterTarget | undefined;
  function consider(unit: WaterTarget, radius: number) {
    if (unit === skip || unit.hp <= 0) return;
    const entry = hullEntry(unit.x - at.x, unit.z - at.z, dx, dz, radius + width, distance);
    if (entry > distance || entry >= wall) return;
    if (entry === distance && target && target.id <= unit.id) return;
    if (!ctx.visible(at, unit)) return;
    target = unit;
    distance = entry;
  }
  for (const unit of ctx.units) consider(unit, ctx.rules.enemy[unit.kind].radius);
  for (const device of ctx.devices) if (device.remaining > 0) consider(device, device.radius);
  for (const face of ctx.bossTargets) consider(face, face.radius);
  end.x = at.x + dx * distance;
  end.z = at.z + dz * distance;
  return { target, distance, end, blocked: !target && wall <= length };
}
