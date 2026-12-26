// Keep the combat pitch: one ground tile projects to one unit across and GROUND_SCALE down.
export const CAMERA_Y = 50;
export const CAMERA_Z = 48;
export const GROUND_SCALE = CAMERA_Y / Math.hypot(CAMERA_Y, CAMERA_Z);

export function overviewHalfWidth(radius: number, aspect: number): number {
  // Fit the stern even at full approach (9 sailing + 4 standoff + hull and rim).
  // Keep the entire road in the middle 42% vertically, above the gauge and below the HUD.
  const fleet = radius + 17;
  const street = (radius + 1) * GROUND_SCALE;
  return Math.max(fleet, (street / 0.42) * aspect);
}
