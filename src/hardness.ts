import { UNITS } from './content';
import { rustStrength } from './corrosion';

/**
 * Pure hardness / pressure model shared by every hose and projectile path.
 *
 * Hardness is normalized to 0..1. Light hulls have none; heavier limpets gain
 * hardness from their mass with a concave curve so mid-weight hulls sit in the
 * middle of the band and bosses approach 1.
 */
export interface AttackProfile {
  /** Impulse relative to a unit-mass hull (mass * speed for a projectile, or jet impulse per tick). */
  momentum: number;
  /** Nominal stream / projectile width in tiles. */
  width: number;
  /** Effective pressure = pressure buff × weapon innate coefficient. */
  pressure: number;
}

const LIGHT_KINDS: Record<string, true> = {
  courier: true,
  clerk: true,
  sludge: true,
  drone: true,
};
const HARDNESS_FLOOR = 0.08;
const HARDNESS_RANGE = 0.92;
const MASS_SPAN = 9;
const MASS_CURVE = 0.8;

export const WIDTH_REFERENCE = 0.2;
export const PRESSURE_EXPONENT = 0.7;
export const PRESSURE_GAIN = 0.5;
export const MOMENTUM_GAIN = 0.15;
export const HARDNESS_EXPONENT = 2.2;
/** Share of hull hardness removed by a fully corroded surface. */
export const CORROSION_SOFTEN = 0.85;
/** Share of closed market armor bypassed by a fully corroded surface. */
export const CORROSION_ARMOR_BYPASS = 1;
/** Damage multiplier earned when a corroded hull is hit by an attack that already outmatched it. */
export const SOFTEN_BONUS = 70;

const CORROSION_BY_SOURCE: Readonly<Record<string, number>> = {
  wide: 1.6,
  triple: 1.15,
  narrow: 1,
  rotary: 1,
  hammer: 1,
  conductor: 1,
  gau: 0.8,
  shrapnel: 0.15,
  railgun: 0.05,
};

function clamp(value: number, min: number, max: number) {
  return value < min ? min : value > max ? max : value;
}

/** Base hardness derived from hull mass and kind. */
export function enemyHardness(kind: string, mass?: number): number {
  if (LIGHT_KINDS[kind]) return 0;
  const hull = mass ?? UNITS[kind as keyof typeof UNITS]?.mass ?? 1;
  const scaled = clamp((hull - 1) / MASS_SPAN, 0, 1);
  if (scaled <= 0) return 0;
  return HARDNESS_FLOOR + HARDNESS_RANGE * Math.pow(scaled, MASS_CURVE);
}

/** Effective pressure buff × weapon innate coefficient. */
export function effectivePressure(pressureBuff: number, innate: number) {
  return Math.max(0, pressureBuff) * Math.max(0, innate);
}

/** Narrower streams concentrate force; wider streams spread it. */
export function widthFocus(width: number) {
  return Math.sqrt(WIDTH_REFERENCE / Math.max(width, 0.02));
}

/** How strongly an attack bites through armor before corrosion is applied. */
export function penetration(attack: AttackProfile) {
  const focus = widthFocus(attack.width);
  const pressure = Math.pow(Math.max(0, attack.pressure), PRESSURE_EXPONENT);
  const momentum = Math.max(0, attack.momentum);
  return (PRESSURE_GAIN * pressure + MOMENTUM_GAIN * momentum) * focus;
}

/** Hardness remaining after corrosion eats the surface. */
export function effectiveHardness(base: number, exposure = 0) {
  const hull = Math.max(0, base);
  const soft = CORROSION_SOFTEN * clamp(rustStrength(exposure), 0, 1);
  return hull * (1 - soft);
}

/**
 * Damage multiplier from hardness. Zero-hardness hulls always take full
 * damage; under-penetration falls off as a power law; corrosion both lowers
 * hardness and, once the hull is breached, exposes soft internals.
 */
export function hardnessDamageScale(base: number, exposure: number, attack: AttackProfile) {
  const hull = Math.max(0, base);
  if (hull <= 0) return 1;
  const soft = CORROSION_SOFTEN * clamp(rustStrength(exposure), 0, 1);
  const softened = hull * (1 - soft);
  const pen = penetration(attack);
  if (pen < softened) return Math.pow(Math.max(0, pen) / Math.max(softened, 1e-6), HARDNESS_EXPONENT);
  const overmatch = clamp((pen - hull) / Math.max(hull, 0.05), 0, 1);
  return 1 + SOFTEN_BONUS * soft * overmatch;
}

/** Shove follows the same penetration curve, damped so one hit cannot launch a boss. */
export function hardnessShoveScale(base: number, exposure: number, attack: AttackProfile) {
  return Math.sqrt(hardnessDamageScale(base, exposure, attack));
}

/** Share of closed market armor bypassed by abrasion and corrosion. */
export function armorBypass(penetrationShare = 0, exposure = 0) {
  return clamp(
    Math.max(0, penetrationShare) + CORROSION_ARMOR_BYPASS * clamp(rustStrength(exposure), 0, 1),
    0,
    1,
  );
}

/**
 * Intrinsic corrosion per second when no injector is fitted. Street Fan is the
 * best corroder, the Railgun the least; moderate jets fall in between.
 */
export function corrosionRate(source: string, width: number, pressure: number) {
  if (Object.hasOwn(CORROSION_BY_SOURCE, source)) return CORROSION_BY_SOURCE[source];
  const spread = Math.max(0.05, width) / WIDTH_REFERENCE;
  const damping = Math.pow(Math.max(0.1, pressure), 0.25);
  return clamp((0.9 * spread) / damping, 0.05, 1.4);
}

/** Corrosion rate with an injector fitted: existing behaviour retains its 1/s ceiling. */
export function gatedCorrosionRate(source: string, width: number, pressure: number, rustGear: number) {
  const base = corrosionRate(source, width, pressure);
  return rustGear > 0 ? Math.min(1, base) : base;
}
