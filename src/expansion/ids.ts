export const WATER_IDS = Object.freeze([
  'W01',
  'W02',
  'W03',
  'W04',
  'W05',
  'W06',
  'W07',
  'W08',
  'W09',
  'W10',
  'W11',
  'W12',
] as const);
export const MOD_IDS = Object.freeze([
  'M01',
  'M02',
  'M03',
  'M04',
  'M05',
  'M06',
  'M07',
  'M08',
  'M09',
  'M10',
  'M11',
  'M12',
  'M13',
  'M14',
  'M15',
  'M16',
  'M17',
  'M18',
  'M19',
  'M20',
  'M21',
] as const);
export const GEAR_IDS = Object.freeze([
  'G01',
  'G02',
  'G03',
  'G04',
  'G05',
  'G06',
  'G07',
  'G08',
  'G09',
  'G10',
  'G11',
  'G12',
  'G13',
  'G14',
  'G15',
  'G16',
  'G17',
  'G18',
] as const);
export const ATTACK_IDS = Object.freeze([
  'A01',
  'A02',
  'A03',
  'A04',
  'A05',
  'A06',
  'A07',
  'A08',
  'A09',
  'A10',
  'A11',
  'A12',
  'A13',
  'A14',
  'A15',
] as const);
export const SUPPORT_IDS = Object.freeze([
  'S01',
  'S02',
  'S03',
  'S04',
  'S05',
  'S06',
  'S07',
  'S08',
  'S09',
  'S10',
  'S11',
  'S12',
  'S13',
  'S14',
  'S15',
] as const);

export type WaterId = (typeof WATER_IDS)[number];
export type ModId = (typeof MOD_IDS)[number];
export type GearId = (typeof GEAR_IDS)[number];
export type AttackId = (typeof ATTACK_IDS)[number];
export type SupportId = (typeof SUPPORT_IDS)[number];
export type MachineId = AttackId | SupportId;
export type ExpansionId = WaterId | ModId | GearId | MachineId;

export function isDrillOnly(id: string) {
  return id === 'G06' || id === 'S03' || id === 'S15';
}

const families: readonly (readonly string[])[] = [WATER_IDS, MOD_IDS, GEAR_IDS, ATTACK_IDS, SUPPORT_IDS];

export function isExpansionId(value: unknown): value is ExpansionId {
  if (typeof value !== 'string') return false;
  for (const ids of families) {
    if (ids.includes(value)) return true;
  }
  return false;
}
