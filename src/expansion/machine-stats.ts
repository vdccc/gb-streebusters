import type { MachineId } from './ids';

export const MACHINE_COST = Object.freeze({
  A01: 2,
  A02: 3,
  A03: 4,
  A04: 2,
  A05: 3,
  A06: 2,
  A07: 3,
  A08: 3,
  A09: 3,
  A10: 2,
  A11: 3,
  A12: 3,
  A13: 4,
  A14: 4,
  A15: 4,
  S01: 3,
  S02: 3,
  S03: 4,
  S04: 3,
  S05: 3,
  S06: 3,
  S07: 2,
  S08: 4,
  S09: 3,
  S10: 3,
  S11: 3,
  S12: 2,
  S13: 2,
  S14: 2,
  S15: 3,
} satisfies Record<MachineId, 2 | 3 | 4>);

const chassis = {
  2: { hp: 30, speed: 2.4, radius: 0.39, mass: 1, reward: 3, hit: 10 },
  3: { hp: 45, speed: 1.85, radius: 0.42, mass: 1.3, reward: 4, hit: 14 },
  4: { hp: 72, speed: 1.45, radius: 0.55, mass: 3, reward: 5, hit: 18 },
};

export function machineTable<T>(make: (id: MachineId) => T) {
  const table = {} as Record<MachineId, T>;
  for (const id of Object.keys(MACHINE_COST) as MachineId[]) table[id] = make(id);
  return table;
}

export function machineStats(id: MachineId) {
  const cost = MACHINE_COST[id];
  return { cost, ...chassis[cost] };
}
