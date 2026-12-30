// The two strands share a pitch and rotate half a turn apart. Keep the throat
// straight inside the mech, then open out along a quadratic profile.
export const ROTOR = { throat: 0.5, slope: 0.18, curve: 0.04, pitch: 2.4, speed: 7.5 };

export function orbitRadius(distance: number) {
  const d = Math.max(0, distance - ROTOR.throat);
  return d * (ROTOR.slope + ROTOR.curve * d);
}
