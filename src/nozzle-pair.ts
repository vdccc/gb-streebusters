import { NOZZLE_ORDER, type NozzleId } from './nozzles';

export type NozzlePair = { slots: [NozzleId, NozzleId]; active: 0 | 1 };

const valid = (value: unknown): value is NozzleId => NOZZLE_ORDER.some((id) => id === value);

/** Import the old single-nozzle preference, but never trust a malformed/duplicate pair. */
export function readPair(saved: unknown, legacy?: unknown): NozzlePair {
  if (saved && typeof saved === 'object' && 'slots' in saved && Array.isArray(saved.slots)) {
    const [a, b] = saved.slots;
    if (valid(a) && valid(b) && a !== b) {
      return { slots: [a, b], active: 'active' in saved && saved.active === 1 ? 1 : 0 };
    }
  }
  const first = valid(legacy) ? legacy : 'narrow';
  return { slots: [first, first === 'wide' ? 'narrow' : 'wide'], active: 0 };
}

/** Selecting the other slot's fitting exchanges the two rather than duplicating it. */
export function equip(pair: NozzlePair, slot: 0 | 1, fitting: string): NozzlePair {
  if (!valid(fitting) || pair.slots[slot] === fitting) return pair;
  const slots: NozzlePair['slots'] = [...pair.slots];
  const other = slot === 0 ? 1 : 0;
  if (slots[other] === fitting) slots[other] = slots[slot];
  slots[slot] = fitting;
  return { slots, active: pair.active };
}
