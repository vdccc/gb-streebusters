import type { District, DistrictMap, UpgradeId } from './model';

export function environmentBrief({ district, surrounding, taps }: DistrictMap): string {
  const approach =
    surrounding === 'island'
      ? 'Watch the docks. Ships can land on all eight sides of the island.'
      : 'Watch the canyon rim. Carriers take the main approaches. Catapults cover the diagonals.';
  if (district === 'canada') return `${approach} The east tap froze. Use the west tap north of me.`;
  if (!taps[1].active) return `${approach} The city shut off the east tap. The west tap still works.`;
  return `${approach} Both taps work. The west one is just north of me.`;
}

export const FRAGRANCE_WAVES = { croatia: 2, europe: 5, canada: 8 } satisfies Record<District, number>;
export const UTILITY_GRANTS = ['refill', 'recycle', 'sprinkler'] as const satisfies readonly UpgradeId[];

export const ARRIVAL = {
  1: 'Clerks file claims on buildings; sludge fouls lanes. Put a sprinkler by a property.',
  2: 'Dozers can break barricades. Save a pulse for lighter machines piling up behind them.',
  3: 'Permit Office: interrupt its windup with sustained spray.',
  4: 'Inspectors target field equipment. Interrupt them before they can disable it.',
  5: 'Drones fly over barricades and foul the ground. Keep a lane clear to the west tap.',
  6: 'Developers convert damaged buildings. Bait the Property Fund’s marked attack away from homes.',
  7: 'Replicators print clerks. Hit the printers first or budget for a lot of paper.',
  9: 'Pressure Echo equipped? Finish a heavy bot in the inner ⅔ of Pulse to blast its pack.',
  10: 'The Housing Market opens its shutters after stamping. Spray then, and hold one property.',
} as Partial<Record<number, string>>;

export const HYDROGEN_BANTER = [
  'Technically, you increased the value of the property you are being evicted from.',
  'No bugs found. Four new laws generated.',
  'The investors have proposed affordable square footage. Singular.',
] as const;
