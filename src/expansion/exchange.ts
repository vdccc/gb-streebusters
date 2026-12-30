import type { ScheduledMotion } from './intents';
import type { Game } from '../game';
import { t } from '../i18n';
import type { Cover } from './contacts';
import type { DistrictLayout, Rect } from './layout';

const siding: Rect = [-9.5, -0.5, 9.5, 0.5];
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
  solids: [{ bounds: siding, shotTransparent: true }],
  hazards: [{ kind: 'freight', bounds: siding }],
  streets: [...bypasses, [-13.5, -5.5, 13.5, -3.5], [-13.5, 3.5, 13.5, 5.5]],
  reservations: [
    ...bypasses,
    [-3.5, 5.5, 3.5, 7.5],
    [-2.5, -4.5, 4.5, -3.5],
    [6.5, 3.5, 10.5, 4.5],
    [-0.5, -4.5, 1.5, 4.5],
  ],
};

function ticks(name: string, shipped: number) {
  return {
    kind: 'number' as const,
    name,
    unit: 'ticks',
    shipped,
    min: 1,
    max: 1800,
    step: 1,
    timing: 'reset' as const,
  };
}

export const EXCHANGE_RULES = {
  warn: ticks(t('Departure warning', 'Сигнал отправления'), 60),
  travel: ticks(t('Freight travel time', 'Время в пути'), 240),
  dwell: ticks(t('Freight stop', 'Стоянка вагона'), 120),
};

const stop = 7;
const halfWidth = 2.5;
function westBounds() {
  return { minX: -stop - halfWidth, maxX: -stop + halfWidth, minZ: -1, maxZ: 1 };
}

function center(local: number, direction: number, warn: number, travel: number) {
  const moved = Math.max(0, Math.min(travel, local + 1 - warn));
  return (direction * (2 * stop * moved)) / travel - direction * stop;
}

export class Exchange {
  readonly car: Cover = { id: -1, kind: 'car', previous: westBounds(), current: westBounds() };
  phase: 'warn' | 'travel' | 'dwell' = 'warn';
  remaining = EXCHANGE_RULES.warn.shipped;
  direction: 1 | -1 = 1;
  x = -stop;
  private elapsed = 0;

  reset() {
    this.elapsed = 0;
    this.phase = 'warn';
    this.remaining = EXCHANGE_RULES.warn.shipped;
    this.direction = 1;
    this.move(-stop);
    Object.assign(this.car.previous, this.car.current);
  }

  private move(x: number) {
    const { current, previous } = this.car;
    previous.minX = current.minX;
    previous.maxX = current.maxX;
    this.x = x;
    current.minX = x - halfWidth;
    current.maxX = x + halfWidth;
  }

  forecast(game: Game, delay: number): ScheduledMotion {
    const { warn, travel, dwell } = game.rules.hazard.exchange;
    const leg = warn + travel + dwell;
    const base = this.elapsed ? this.elapsed - 1 : -delay;
    return {
      unsafe(x, z, radius, offset) {
        const tick = base + offset;
        if (tick < 0 || Math.abs(z) > 1 + radius) return false;
        const local = tick % leg;
        const direction = tick % (leg * 2) < leg ? 1 : -1;
        const position = center(local, direction, warn, travel);
        const previous = center(local - 1, direction, warn, travel);
        return (
          x >= Math.min(previous, position) - halfWidth - radius &&
          x <= Math.max(previous, position) + halfWidth + radius
        );
      },
    };
  }

  step(game: Game) {
    if (!this.elapsed && !game.covers.includes(this.car)) game.covers.push(this.car);
    const { warn, travel, dwell } = game.rules.hazard.exchange;
    const leg = warn + travel + dwell;
    const tick = this.elapsed++ % (2 * leg);
    const local = tick % leg;
    this.direction = tick < leg ? 1 : -1;
    const arrival = warn + travel;
    this.phase = local < warn ? 'warn' : local < arrival ? 'travel' : 'dwell';
    this.remaining = (local < warn ? warn : local < arrival ? arrival : leg) - local;

    // At the last travel tick the leading face reaches the stop exactly.
    this.move(center(local, this.direction, warn, travel));
  }
}
