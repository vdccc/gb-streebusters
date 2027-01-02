// All strands share a pitch. Keep the throat straight inside the mech,
// then open out along a quadratic profile. Beyond mid range the expansion
// tapers so the spiral ends at 75% of its earlier width. Past that stock
// mouth, reach upgrades only approach a bounded cap instead of widening the
// whole pattern with distance.
export const ROTOR = {
  throat: 0.5,
  slope: 0.18,
  curve: 0.04,
  taperStart: 5,
  taperEnd: 7.5,
  endScale: 0.75,
  capGrowth: 0.6,
  capStretch: 3,
  widthGrowth: 0.4,
  widthHalf: 2,
  maxScale: 1.35,
  pitch: 2.4,
  speed: 7.5,
};

export function orbitRadius(distance: number) {
  const d = Math.max(0, distance - ROTOR.throat);
  const radius = d * (ROTOR.slope + ROTOR.curve * d);
  if (d <= ROTOR.taperStart) return radius;
  const t = Math.min(1, (d - ROTOR.taperStart) / (ROTOR.taperEnd - ROTOR.taperStart));
  const tapered = radius * (1 - (1 - ROTOR.endScale) * t);
  if (d <= ROTOR.taperEnd) return tapered;
  const end = ROTOR.taperEnd * (ROTOR.slope + ROTOR.curve * ROTOR.taperEnd) * ROTOR.endScale;
  return end + ROTOR.capGrowth * (1 - Math.exp(-(d - ROTOR.taperEnd) / ROTOR.capStretch));
}

/** Diminishing returns on Splash Zone for Twin Rotor: stock width plus at most 40%. */
export function rotorWidthGain(levels: number) {
  const n = Math.max(0, levels);
  return 1 + (ROTOR.widthGrowth * n) / (n + ROTOR.widthHalf);
}

/** The spiral's spatial radius never tracks an edited or upgraded width linearly. */
export function rotorScale(width: number, stock: number) {
  return Math.min(ROTOR.maxScale, width / stock);
}
