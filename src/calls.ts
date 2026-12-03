/** The expanded playtest sends one crew to one address at a time. */
export const CALL_ORDER = [2, 2, 2, 1, 0, 2, 1, 0, 1, 2] as const;
export const MISSED_CALL_LIMIT = 3;

export function callBudget(wave: number, short: boolean) {
  return Math.round((9 + (wave - 1) * 2.4) * (short ? 0.62 : 1));
}
