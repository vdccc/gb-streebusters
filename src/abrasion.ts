export const ABRASION_LEVELS = [3, 5, 7, 9] as const;
const BONUSES = [0, 0.1, 0.2, 0.3, 0.4] as const;

export function abrasionBonus(rank: number) {
  return BONUSES[rank] ?? 0;
}
