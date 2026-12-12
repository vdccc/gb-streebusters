import type { District, Point, UpgradeId } from './model';

type Service = 'meter' | 'filing';
type NeighborRequest = {
  name: string;
  near: Point;
  service: Service;
  request: string;
  thanks: string;
};

export type Resident = NeighborRequest &
  Point & {
    stage: 'waiting' | 'pending' | 'recorded';
    helped: boolean;
  };

export const NEIGHBORS = {
  croatia: [
    {
      name: 'Marija',
      near: { x: -7.5, z: 7.5 },
      service: 'meter',
      request: 'Could you check the water meter? Our courtyard tap has been sputtering.',
      thanks: 'That reading is mine to take to the water board. Thanks.',
    },
    {
      name: 'Niko',
      near: { x: -4.5, z: 7.5 },
      service: 'filing',
      request: 'Can you file our petition to keep the market path open?',
      thanks: 'A receipt! Last time they said the path was a rounding error.',
    },
  ],
  europe: [
    {
      name: 'Irena',
      near: { x: -7.5, z: 7.5 },
      service: 'meter',
      request: 'Can you read the public meter? The tram crew is getting billed for a leak.',
      thanks: 'Good. Now we can dispute the bill before they send it to the tram.',
    },
    {
      name: 'Emil',
      near: { x: -4.5, z: 7.5 },
      service: 'filing',
      request: 'Please file our request for a crossing by the depot.',
      thanks: 'One day we might even be authorized to cross.',
    },
  ],
  canada: [
    {
      name: 'Amrita',
      near: { x: -7.5, z: 7.5 },
      service: 'meter',
      request: 'Can you check the west tap before we haul the hoses over? The east one froze.',
      thanks: 'Perfect. I can get the community garden watered before dark.',
    },
    {
      name: 'Mina',
      near: { x: -4.5, z: 7.5 },
      service: 'filing',
      request: 'Can you file our objections before they replace the library with lobby space?',
      thanks: 'A filing number is not a library, but it does give us a hearing.',
    },
  ],
} satisfies Record<District, readonly NeighborRequest[]>;

export const SERVICES = {
  meter: { target: 'west blue tap', action: 'Read water meter', evidence: 'Meter reading saved' },
  filing: { target: 'Clanker terminal', action: 'File paperwork', evidence: 'Receipt printed' },
} satisfies Record<Service, { target: string; action: string; evidence: string }>;

export const FRAGRANCE_SITE: Point = { x: -3.5, z: 2.5 };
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
  10: 'The Housing Market opens its shutters after stamping. Spray then, and hold one property.',
} as Partial<Record<number, string>>;

export const HYDROGEN_BANTER = [
  'Technically, you increased the value of the property you are being evicted from.',
  'No bugs found. Four new laws generated.',
  'The investors have proposed affordable square footage. Singular.',
] as const;
