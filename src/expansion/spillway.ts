import { t } from '../i18n';
import type { DistrictLayout, Region } from './layout';

const roads: readonly Region[] = [
  [-0.5, -13.5, 1.5, 13.5],
  [-13.5, -0.5, 13.5, 1.5],
  { center: { x: 0.5, z: 0.5 }, radius: 7.5, width: 2.5 },
];

export const SPILLWAY: DistrictLayout<'spillway'> = {
  district: 'spillway',
  properties: [
    { x: -10.5, z: 9.5, name: t('West Service House', 'Западный служебный дом') },
    { x: 10.5, z: 9.5, name: t('East Service House', 'Восточный служебный дом') },
    { x: -5.5, z: -11.5, name: t('Pump Office', 'Диспетчерская насосной') },
  ],
  solids: [],
  taps: [
    { x: 0.5, z: 10.5 },
    { x: -10.5, z: 4.5 },
  ],
  start: { x: 0.5, z: 8.5 },
  helper: { x: 4.5, z: 10.5 },
  streets: roads,
  reservations: [
    [7.5, 0.5, 9.5, 1.5],
    [6.5, 4.5, 9.5, 6.5],
  ],
};
