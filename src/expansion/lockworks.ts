import { t } from '../i18n';
import type { DistrictLayout, Rect } from './layout';

const westAvenue: Rect = [-12.5, -13.5, -10.5, 13.5];

export const LOCKWORKS: DistrictLayout<'lockworks'> = {
  district: 'lockworks',
  properties: [
    { x: -8.5, z: -8.5, name: t('West Warehouse', 'Западный склад') },
    { x: 8.5, z: -8.5, name: t('East Warehouse', 'Восточный склад') },
    { x: 0.5, z: 0.5, name: t('Lock House', 'Шлюзовая станция') },
  ],
  solids: [],
  taps: [
    { x: -12.5, z: -8.5 },
    { x: 12.5, z: -8.5 },
  ],
  start: { x: -10.5, z: -6.5 },
  helper: { x: -7.5, z: -5.5 },
  streets: [
    [-13.5, -9.5, 13.5, -7.5],
    [-13.5, 8.5, 13.5, 10.5],
    westAvenue,
    [-0.5, -13.5, 1.5, 13.5],
    [10.5, -13.5, 12.5, 13.5],
    [-10.5, -3.5, 10.5, -2.5],
    [-10.5, 3.5, 10.5, 4.5],
  ],
  reservations: [
    [-11.5, -4.5, -6.5, -2.5],
    // Keep the eastern staging bays and their escorts clear.
    [6.5, 3.5, 10.5, 4.5],
  ],
};
