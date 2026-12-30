import {
  compatible,
  isBaseMutator,
  isWater,
  NOZZLE_ORDER,
  type NozzleId,
  type Mutator,
} from './nozzles';

export type NozzlePair = { slots: [NozzleId, NozzleId]; mutators: [Mutator, Mutator]; active: 0 | 1 };

const valid = (value: unknown): value is NozzleId => NOZZLE_ORDER.some((id) => id === value);

/** Trial and in-run assemblies may use the full catalog. */
export function readPair(saved: unknown, legacy?: unknown): NozzlePair {
  if (
    saved &&
    typeof saved === 'object' &&
    'slots' in saved &&
    Array.isArray(saved.slots) &&
    saved.slots.length === 2
  ) {
    const [a, b] = saved.slots;
    if (valid(a) && valid(b) && a !== b) {
      const mods = 'mutators' in saved && Array.isArray(saved.mutators) ? saved.mutators : [];
      return {
        slots: [a, b],
        mutators: [compatible(a, mods[0]), compatible(b, mods[1])],
        active: 'active' in saved && saved.active === 1 ? 1 : 0,
      };
    }
  }
  const first = valid(legacy) ? legacy : 'narrow';
  return {
    slots: [first, first === 'wide' ? 'narrow' : 'wide'],
    mutators: ['standard', 'standard'],
    active: 0,
  };
}

/** Storage predates pairs and may contain a legacy single fitting. Never import late unlocks. */
export function readGaragePair(saved: unknown, legacy?: unknown): NozzlePair {
  const fallback = valid(legacy) && !isWater(legacy) ? legacy : 'narrow';
  const pair = readPair(saved, fallback);
  if (pair.slots.some(isWater)) return readPair(null, fallback);
  for (const slot of [0, 1] as const) {
    if (!isBaseMutator(pair.mutators[slot])) pair.mutators[slot] = 'standard';
  }
  return pair;
}

export function tune(pair: NozzlePair, slot: 0 | 1, value: string): NozzlePair {
  const mutators: NozzlePair['mutators'] = [...pair.mutators];
  mutators[slot] = compatible(pair.slots[slot], value);
  return { ...pair, mutators };
}

/** Selecting the other slot's fitting exchanges the complete assemblies. */
export function equip(pair: NozzlePair, slot: 0 | 1, fitting: string): NozzlePair {
  if (!valid(fitting) || pair.slots[slot] === fitting) return pair;
  const slots: NozzlePair['slots'] = [...pair.slots];
  const mutators: NozzlePair['mutators'] = [...pair.mutators];
  const other = slot === 0 ? 1 : 0;
  if (slots[other] === fitting) {
    slots[other] = slots[slot];
    mutators.reverse();
  } else mutators[slot] = compatible(fitting, mutators[slot]);
  slots[slot] = fitting;
  return { slots, mutators, active: pair.active };
}
