import { t } from '../i18n';
import type { DistrictLayout, Rect } from './layout';

const bypasses: Rect[] = [
  [-12.5, -13.5, -10.5, 13.5],
  [10.5, -13.5, 12.5, 13.5],
];

export const EXCHANGE: DistrictLayout<'exchange'> = {
  district: 'exchange',
  properties: [
    { x: -8.5, z: 8.5, name: t('West Depot', 'Западное депо') },
    { x: 8.5, z: 8.5, name: t('East Depot', 'Восточное депо') },
    { x: 0.5, z: -9.5, name: t('Sorting Office', 'Сортировочная станция') },
  ],
  taps: [
    { x: 0.5, z: 6.5 },
    { x: 0.5, z: -6.5 },
  ],
  start: { x: -3.5, z: 6.5 },
  helper: { x: 3.5, z: 6.5 },
  solids: [],
  streets: [...bypasses, [-13.5, -5.5, 13.5, -3.5], [-13.5, 3.5, 13.5, 5.5]],
  reservations: [
    [-2.5, -4.5, 4.5, -2.5],
    [6.5, 3.5, 10.5, 4.5],
  ],
};
