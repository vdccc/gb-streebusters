// Field Kit gates keep the capstone in Northbank even on XP-heavy runs.
export const ABRASION_WAVES = [2, 4, 6, 8] as const;
const BONUSES = [0, 0.1, 0.2, 0.3, 0.4] as const;

export function abrasionBonus(rank: number) {
  return BONUSES[rank] ?? 0;
}
