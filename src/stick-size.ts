export const STICK_SCALE = {
  min: 0.75,
  max: 1.75,
  step: 0.05,
  default: 1.25,
} as const;

export function clampStickScale(value: unknown): number {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? value : STICK_SCALE.default;
  const clamped = Math.min(STICK_SCALE.max, Math.max(STICK_SCALE.min, numeric));
  return Number((Math.round(clamped / STICK_SCALE.step) * STICK_SCALE.step).toFixed(2));
}

type StyleTarget = { style: { setProperty(property: string, value: string): void } };

export function applyStickScale(root: StyleTarget, value: unknown): number {
  const scale = clampStickScale(value);
  root.style.setProperty('--stick-scale', String(scale));
  return scale;
}
