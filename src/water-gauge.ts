import type { Player } from './model';
import { DASH_COST } from './movement';
import './water-gauge.css';

// A 280° sweep leaves room for the instrument's status window below the tank.
const START = -140;
const SWEEP = 280;
const ticks = Array.from({ length: 41 }, (_, i) => {
  const major = i % 5 === 0;
  return `<path d="M80 10v${major ? 7 : 3.4}" transform="rotate(${START + i * 7} 80 80)" stroke="${major ? '#cee6de' : '#66888a'}" stroke-width="${major ? 1.7 : 1}"/>`;
}).join('');

export class WaterGauge {
  private readonly root = document.createElement('div');
  private readonly value: HTMLElement;
  private readonly readout: HTMLElement;
  private readonly label: HTMLElement;
  private readonly jet: HTMLElement;
  private ratio = -1;

  constructor(private readonly meter: HTMLProgressElement) {
    const uid = meter.id;
    this.root.className = 'pump-dial';
    meter.before(this.root);
    this.root.innerHTML = `
      <div class="pump-glass" aria-hidden="true">
        <svg viewBox="0 0 160 160" fill="none" focusable="false">
          <defs>
            <linearGradient id="${uid}-glass" x2=".28" y2="1" gradientUnits="objectBoundingBox"><stop stop-color="#23424a"/><stop offset=".58" stop-color="#10252e"/><stop offset="1" stop-color="#091a22"/></linearGradient>
            <linearGradient id="${uid}-brine" x2=".15" y2="1"><stop stop-color="#347f80"/><stop offset="1" stop-color="#123844"/></linearGradient>
            <clipPath id="${uid}-well"><circle cx="80" cy="80" r="52"/></clipPath>
          </defs>
          <circle cx="80" cy="80" r="78" fill="#12242d" stroke="#90a6a4" stroke-width="1.5"/>
          <circle cx="80" cy="80" r="74.5" stroke="#4b666b"/>
          <circle cx="80" cy="80" r="56" fill="url(#${uid}-glass)" stroke="#48686b"/>
          <g clip-path="url(#${uid}-well)">
            <g class="pump-level"><g class="pump-ripple">
              <path d="M-16 0q12 -5 24 0t24 0t24 0t24 0t24 0t24 0t24 0t24 0v117h-192z" fill="url(#${uid}-brine)"/>
              <path d="M-16 0q12 -5 24 0t24 0t24 0t24 0t24 0t24 0t24 0t24 0" stroke="#9cf9e5" stroke-width="1.6"/>
            </g></g>
          </g>
          ${ticks}
          <path class="pump-rail" d="M40.15 127.5a62 62 0 1 1 79.7 0" pathLength="100" stroke="#2e484f" stroke-width="4.7"/>
          <path class="pump-arc" d="M40.15 127.5a62 62 0 1 1 79.7 0" pathLength="100" stroke="var(--dial-color)" stroke-width="4.7" stroke-dasharray="100 100"/>
          <g class="pump-needle"><path d="M80 17l-3.8 12H84z" fill="#ffc16f" stroke="#182a31" stroke-width="1.2"/></g>
          <path d="M67 119h26" stroke="#699494"/>
          <g stroke="#7d9997" stroke-width="1.2"><path d="m18.7 35.6 3.4 -2m115.8 0 3.4 2M77.5 152h5"/></g>
        </svg>
        <div class="pump-type"><span class="pump-kicker">WATER</span><strong class="pump-amount"><b></b> <small>L</small></strong><span class="pump-state"></span></div>
        <div class="pump-boost"><i></i><span></span></div>
      </div>`;
    this.root.append(meter);
    this.readout = this.root.querySelector('.pump-amount')!;
    if (uid === 'water-meter') this.readout.id = 'water-value';
    this.value = this.readout.querySelector('b')!;
    this.label = this.root.querySelector('.pump-state')!;
    this.jet = this.root.querySelector('.pump-boost span')!;
  }

  draw(player: Pick<Player, 'water' | 'tank' | 'spraying' | 'dashTime' | 'dashCooldown' | 'refilling'>) {
    const capacity = Math.max(1, player.tank);
    const raw = Math.max(0, Math.min(capacity, player.water));
    const liters = Math.ceil(raw);
    if (this.meter.max !== capacity) this.meter.max = capacity;
    if (this.meter.value !== liters) this.meter.value = liters;
    const percent = Math.round((100 * raw) / capacity);
    if (percent !== this.ratio) {
      this.ratio = percent;
      this.root.style.setProperty('--arc-gap', String(100 - percent));
      this.root.style.setProperty('--needle', `${START + (SWEEP * percent) / 100}deg`);
      this.root.style.setProperty('--level', `${130 - percent}px`);
    }
    const display = String(liters);
    if (this.value.textContent !== display) this.value.textContent = display;
    const state = player.refilling
      ? 'refill'
      : player.dashTime > 0
        ? 'dash'
        : raw <= 0
          ? 'empty'
          : raw <= capacity * 0.2
            ? 'low'
            : player.spraying
              ? 'flow'
              : raw >= capacity
                ? 'full'
                : 'idle';
    if (this.root.dataset.state !== state) {
      this.root.dataset.state = state;
      this.label.textContent = {
        refill: 'Filling',
        dash: 'Boost',
        empty: 'Empty',
        low: 'Reserve',
        flow: 'Flowing',
        full: 'Tank full',
        idle: 'Standby',
      }[state];
    }
    const dash =
      player.dashTime > 0
        ? 'burst'
        : raw < DASH_COST
          ? 'dry'
          : player.dashCooldown > 0
            ? 'wait'
            : 'ready';
    if (this.root.dataset.jet !== dash) {
      this.root.dataset.jet = dash;
      this.jet.textContent = { burst: 'DASH!', dry: 'NO DASH', wait: 'CYCLING', ready: 'DASH OK' }[dash];
    }
  }
}
