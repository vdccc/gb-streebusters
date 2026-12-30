import { UPGRADES } from './content';
import { t } from './i18n';
import type { GameView } from './model';
import { KIT } from './survivors';
import { GEAR_IDS } from './expansion/ids';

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
  'bearings',
] as const;
const fittings = ['width', 'reach', 'force', 'tank', 'refill', 'recycle', 'reserve'] as const;
export const GADGET_SLOTS = 8;
const unlocks = ['grinding', 'returnJet', 'breakaway', 'capacitor', 'lastDrop'] as const;
const flags = ['wing', 'surge', 'basin', 'rider', ...unlocks] as const;
const installed = {
  pump: t('Booster Pump', 'Усиленный насос'),
  clutch: t('Ram Clutch', 'Таранная муфта'),
};
export const gadgetIds = [...gear, ...flags, ...GEAR_IDS, 'pump', 'clutch', ...fittings] as const;
type GadgetId = (typeof gadgetIds)[number];
export type Gadget = { id: GadgetId; name: string; rank: number; evolved: boolean };

// The eight indicators are a display limit, not a limit on equipped upgrades.
// Side gear keeps priority over passives, then permanent hose and tank fittings.
export function equippedGadgets({ survivors, levels }: Pick<GameView, 'survivors' | 'levels'>) {
  const result: Gadget[] = [];
  if (survivors) {
    for (const id of unlocks) {
      if (survivors[id]) result.push({ id, name: KIT[id][0], rank: 1, evolved: id === 'grinding' });
    }
    const installedGear = survivors.gear;
    for (const key of GEAR_IDS) {
      const rank = installedGear[key];
      if (!rank || key >= 'G15') continue;
      let id = key;
      if (key === 'G11' && installedGear.G17) id = 'G17';
      if (key === 'G11' && installedGear.G18) id = 'G18';
      result.push({ id, name: KIT[id][0], rank, evolved: id !== key });
    }
    for (const key of gear) {
      const rank = survivors.rank[key];
      if (!rank) continue;
      let id: GadgetId = key;
      if (key === 'rotor' && survivors.wing) id = 'wing';
      if (key === 'rotor' && installedGear.G15) id = 'G15';
      if (key === 'rotor' && installedGear.G16) id = 'G16';
      if (key === 'ring' && survivors.surge) id = 'surge';
      if (key === 'ring' && survivors.basin) id = 'basin';
      if (key === 'bearings' && survivors.rider) id = 'rider';
      result.push({
        id,
        name: KIT[id][0],
        rank: key === 'kickturn' ? rank + 1 : rank,
        evolved: id !== key,
      });
    }
    const id = survivors.impeller;
    if (id === 'pump' || id === 'clutch') {
      result.push({ id, name: installed[id], rank: 1, evolved: false });
    }
  }
  for (const id of fittings) {
    const rank = levels[id];
    if (!rank) continue;
    result.push({ id, name: UPGRADES[id].name, rank, evolved: false });
  }
  return result;
}

/** Ranks and levels mutate in place, even when only an overflow item changes. */
export class GadgetCache {
  private player?: GameView['player'];
  private impeller?: NonNullable<GameView['survivors']>['impeller'];
  private readonly previous: Partial<Record<GadgetId, number | boolean>> = {};
  private items: Gadget[] = [];

  private changed(id: GadgetId, value: number | boolean) {
    if (this.previous[id] === value) return false;
    this.previous[id] = value;
    return true;
  }

  read(game: GameView): readonly Gadget[] {
    const { player, survivors, levels } = game;
    let dirty = this.player !== player || this.impeller !== survivors?.impeller;
    for (const id of gear) if (this.changed(id, survivors?.rank[id] ?? 0)) dirty = true;
    for (const id of flags) if (this.changed(id, survivors?.[id] ?? false)) dirty = true;
    for (const id of GEAR_IDS) if (this.changed(id, survivors?.gear[id] ?? 0)) dirty = true;
    for (const id of fittings) if (this.changed(id, levels[id])) dirty = true;

    if (dirty) {
      this.player = player;
      this.impeller = survivors?.impeller;
      this.items = equippedGadgets(game);
    }
    return this.items;
  }
}
