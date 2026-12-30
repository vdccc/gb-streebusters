import type { ScheduledMotion } from './intents';
import type { Game } from '../game';
import { t } from '../i18n';
import type { Point } from '../model';
import type { DistrictLayout, Rect } from './layout';

const westCross: Rect = [-12.5, -13.5, -10.5, 13.5];
const channels = [
  { kind: 'current', bounds: [-10.5, -3.5, 10.5, -2.5], direction: 1 },
  { kind: 'current', bounds: [-10.5, 3.5, 10.5, 4.5], direction: -1 },
] as const;

export const LOCKWORKS = {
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
    westCross,
    [-0.5, -13.5, 1.5, 13.5],
    [10.5, -13.5, 12.5, 13.5],
    channels[0].bounds,
    channels[1].bounds,
  ],
  reservations: [
    westCross,
    [-10.5, -6.5, -7.5, -5.5],
    [-11.5, -4.5, -6.5, -2.5],
    // Dry banks for the perpendicular walk out of either channel.
    [-10.5, -4.5, 10.5, -1.5],
    [-10.5, 2.5, 10.5, 5.5],
  ],
  hazards: channels,
} satisfies DistrictLayout<'lockworks'>;

function ticks(name: string, shipped: number) {
  return {
    kind: 'number',
    name,
    unit: 'ticks',
    shipped,
    min: 1,
    max: 1800,
    step: 1,
    timing: 'nextCast',
  } as const;
}

export const LOCKWORKS_RULES = {
  warning: ticks(t('Gate warning', 'Сигнал шлюза'), 90),
  flow: ticks(t('Flow duration', 'Время течения'), 120),
  idle: ticks(t('Still water', 'Стоячая вода'), 150),
  speed: {
    kind: 'number',
    name: t('Current speed', 'Скорость течения'),
    unit: 'tiles/s',
    shipped: 1 as number,
    min: 0,
    max: 12,
    step: 0.1,
    timing: 'nextCast',
  },
} as const;

export class Lockworks {
  phase: 'warning' | 'flow' | 'idle' = 'warning';
  channel: (typeof channels)[number] = channels[0];
  remaining: number = LOCKWORKS_RULES.warning.shipped;
  private elapsed = 0;
  private flowStart = 0;
  private flowEnd = 0;
  private period = 0;
  private dx = 0;

  reset() {
    this.elapsed = 0;
    this.phase = 'warning';
    this.channel = channels[0];
    this.remaining = LOCKWORKS_RULES.warning.shipped;
  }

  forecast(game: Game, delay: number): ScheduledMotion {
    const { warning, flow, idle, speed } = game.rules.hazard.lockworks;
    const period = warning + flow + idle;
    const first = this.elapsed ? this.elapsed - 1 : -delay;
    const active = this.channel;
    const { flowStart, flowEnd, dx } = this;
    const latched = this.elapsed ? this.period : 0;
    return {
      drift(x, z, offset) {
        const tick = first + offset;
        if (tick < 0) return 0;
        if (tick < latched) return tick >= flowStart && tick < flowEnd ? current(active, x, z, dx) : 0;
        const local = (tick - latched) % period;
        if (local < warning || local >= warning + flow) return 0;
        const index =
          (Number(active === channels[1]) +
            Number(latched > 0) +
            Math.floor((tick - latched) / period)) %
          2;
        const channel = channels[index];
        return current(channel, x, z, (channel.direction * speed) / 60);
      },
    };
  }

  driftAt({ x, z }: Point) {
    if (this.phase !== 'flow') return 0;
    return current(this.channel, x, z, this.dx);
  }

  step(game: Game) {
    if (this.elapsed === this.period && this.elapsed > 0) {
      this.channel = this.channel === channels[0] ? channels[1] : channels[0];
      this.elapsed = 0;
    }
    if (!this.elapsed) {
      const rules = game.rules.hazard.lockworks;
      this.flowStart = rules.warning;
      this.flowEnd = this.flowStart + rules.flow;
      this.period = this.flowEnd + rules.idle;
      this.dx = (this.channel.direction * rules.speed) / 60;
    }

    const tick = this.elapsed++;
    this.phase = tick < this.flowStart ? 'warning' : tick < this.flowEnd ? 'flow' : 'idle';
    const end =
      this.phase === 'warning' ? this.flowStart : this.phase === 'flow' ? this.flowEnd : this.period;
    this.remaining = end - tick;
    if (this.phase !== 'flow' || !this.dx) return;

    const player = game.player;
    const drift = this.driftAt(player) * (game.mechanics?.ctx.modifiers.drift ?? 1);
    if (drift && player.dashAge === Infinity) game.slide(player, drift, 0, 0.25);
    for (const unit of game.enemies) {
      if (unit.hp <= 0 || unit.roll || unit.kind === 'drone' || unit.fixture?.controller === 'fixed')
        continue;
      const hull = game.rules.enemy[unit.kind];
      if (hull.mass >= 3) continue;
      const phase = game.statuses?.get(unit.id)?.phase;
      if (unit.kind === 'A01' && (phase === 'crossing' || phase === 'skid')) continue;
      const dx = this.driftAt(unit);
      if (dx) game.slide(unit, dx, 0, hull.radius);
    }
  }
}

function current(channel: (typeof channels)[number], x: number, z: number, dx: number) {
  const [west, north, east, south] = channel.bounds;
  if (z < north - 0.5 || z >= south + 0.5 || x <= west - 0.5 || x >= east + 0.5) return 0;
  return dx > 0 ? Math.min(dx, east + 0.5 - x) : Math.max(dx, west - 0.5 - x);
}
