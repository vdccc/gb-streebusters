import { UPGRADES } from './content';
import type { GameView } from './model';
import { KIT } from './survivors';

const gear = [
  'rotor',
  'ring',
  'echo',
  'rust',
  'abrasion',
  'kickturn',
  'bumper',
  'gate',
  'coil',
  'magnet',
] as const;
const fittings = ['width', 'reach', 'force', 'tank', 'refill', 'recycle', 'reserve'] as const;
export const GADGET_SLOTS = 8;
const unlocks = ['grinding', 'returnJet', 'breakaway'] as const;
export const gadgetIds = [...gear, 'wing', 'surge', 'basin', ...unlocks, ...fittings] as const;
type GadgetId = (typeof gadgetIds)[number];
type Gadget = { id: GadgetId; name: string; rank: number; evolved: boolean };

// The eight indicators are a display limit, not a limit on equipped upgrades.
// Side gear keeps priority over passives, then permanent hose and tank fittings.
export function equippedGadgets({ survivors, levels }: Pick<GameView, 'survivors' | 'levels'>) {
  const result: Gadget[] = [];
  if (survivors) {
    for (const id of unlocks) {
      if (survivors[id]) result.push({ id, name: KIT[id][0], rank: 1, evolved: id === 'grinding' });
    }
    for (const key of gear) {
      const rank = survivors.rank[key];
      if (!rank) continue;
      let id: GadgetId = key;
      if (key === 'rotor' && survivors.wing) id = 'wing';
      if (key === 'ring' && survivors.surge) id = 'surge';
      if (key === 'ring' && survivors.basin) id = 'basin';
      result.push({
        id,
        name: KIT[id][0],
        rank: key === 'kickturn' ? rank + 1 : rank,
        evolved: id !== key,
      });
      if (result.length === GADGET_SLOTS) return result;
    }
  }
  for (const id of fittings) {
    const rank = levels[id];
    if (!rank) continue;
    result.push({ id, name: UPGRADES[id].name, rank, evolved: false });
    if (result.length === GADGET_SLOTS) break;
  }
  return result;
}
