import type { Player } from './model';
import './water-gauge.css';

// A 280° sweep leaves room for the instrument's status window below the tank.
const START = -140;
const SWEEP = 280;
const RAIL = 'M40.15 127.5a62 62 0 1 1 79.7 0';
const ticks = Array.from({ length: 41 }, (_, i) => {
  const major = i % 5 === 0;
  return `<path d="M80 10v${major ? 7 : 3.4}" transform="rotate(${START + i * 7} 80 80)" stroke="${major ? '#ffe4aa' : '#9b8764'}" stroke-width="${major ? 2.2 : 1.2}"/>`;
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
      <div class="pump-suspension" aria-hidden="true"><div class="pump-unit">
      <div class="pump-glass">
        <svg viewBox="0 0 160 160" fill="none" focusable="false">
          <defs>
            <pattern id="${uid}-ink" width="5" height="5" patternUnits="userSpaceOnUse"><circle cx="2.5" cy="2.5" r="0.85" fill="#06151d" opacity=".48"/></pattern>
            <clipPath id="${uid}-well"><circle cx="80" cy="80" r="52"/></clipPath>
          </defs>
          <circle class="pump-housing" cx="80" cy="80" r="77.5" fill="#d1a96b" stroke="#100f18" stroke-width="4.5"/>
          <path d="M25 29 47 13 70 7M94 7l12 4 9 5M8 81l1 14 12 22M50 145l18 6" stroke="#fff0b0" stroke-width="2.2" stroke-linecap="square"/>
          <circle cx="80" cy="80" r="71" fill="#263741" stroke="#181522" stroke-width="3"/>
          <circle cx="80" cy="80" r="55" fill="#142833" stroke="#10131d" stroke-width="4"/>
          <g clip-path="url(#${uid}-well)">
            <path d="M21 21h118v117H21z" fill="#22364a"/>
            <path d="M26 27h109l-109 54zm0 69 110-46v89H26z" fill="#142733"/>
            <path d="M24 24h112v113H24z" fill="url(#${uid}-ink)"/>
            <g class="pump-level"><g class="pump-ripple">
              <path class="pump-liquid" d="M-25 0q12 -10 26 0t26 0t26 0t26 0t26 0t26 0t26 0t26 0v118H-25z"/>
              <path class="pump-sheen" d="M-24 0q13 -6 26 0t26 0t26 0t26 0t26 0t26 0t26 0t26 0"/>
              <path d="M-24 12q14 -9 28 -3t26 1t30 -4t23 3t21 2t27 -2t26 2t31 3" stroke="#91ffe9" stroke-width="1.25" opacity=".65"/>
              <path d="M-24 18q18 -8 34 0t28 6l27 10 29 -6 25 4 29 -8 35 13v81H-24z" fill="#113846" opacity=".43"/>
              <path d="M-25 25h208v93H-25z" fill="url(#${uid}-ink)"/>
            </g></g>
          </g>
          ${ticks}
          <path class="pump-rail" d="${RAIL}" pathLength="100" stroke="#121019" stroke-width="10"/>
          <path d="${RAIL}" stroke="#3b4650" stroke-width="6.5"/>
          <path class="pump-ghost" d="${RAIL}" pathLength="100" stroke-width="6.5" stroke-dasharray="100 100"/>
          <path class="pump-arc" d="${RAIL}" pathLength="100" stroke-width="6.5" stroke-dasharray="100 100"/>
          <g class="pump-trail-needle"><path d="M80 14l-2.6 9h5.2z" fill="#f3c278" opacity=".65"/></g>
          <g class="pump-needle"><path d="M80 12l-5.8 12H86z" fill="#ffefb0" stroke="#121019" stroke-width="2.2"/></g>
          <g class="pump-seal">
            <path d="M145 73h11l3 4v6l-3 4h-11" fill="#192c33" stroke="#88a5a1" stroke-width="1.25"/>
            <path class="pump-seal-light" d="M152 76v8m4-6v4" stroke-width="1.4"/>
          </g>
          <g class="pump-crank-hub">
            <circle cx="142" cy="80" r="7" fill="#12242d" stroke="#759392" stroke-width="1.3"/>
            <g class="pump-crank-handle">
              <path d="M142 80v8l4 4" stroke="#10252e" stroke-width="5.6" stroke-linecap="round"/>
              <path d="M142 80v8l4 4" stroke="#e0b371" stroke-width="2.6" stroke-linecap="round"/>
              <circle cx="142" cy="80" r="2" fill="#eacb8b"/>
            </g>
          </g>
          <path d="M61 122h38l-4 4H65z" class="pump-indicator" stroke="#100f18" stroke-width="1.5"/>
          <g stroke="#7d9997" stroke-width="1.2"><path d="m18.7 35.6 3.4 -2m115.8 0 3.4 2M77.5 152h5"/></g>
        </svg>
        <div class="pump-type"><span class="pump-kicker">TANK</span><strong class="pump-amount"><b></b> <small>L</small></strong><span class="pump-state"></span></div>
        <div class="pump-thruster"><i></i><span></span></div>
      </div>
      <div class="pump-leaks">
        <svg class="pump-spatter" viewBox="0 0 96 58" focusable="false">
          <g class="pump-stream pump-stream-hose">
            <path d="M2 28c10 2 22-4 33-11l19-9 5 5 17-8 9 2-9 9 14 2 4 4-17 1-10 9 19 3 7 11-27-6-14 3-10-4-13 1-14-6-13-1Z"/>
            <path class="pump-water-cut" d="m18 30 18-7 12 1 11-6 10-1-11 7-10 5 18 2-16 5-15-6Z"/>
            <path class="pump-spatter-sheen" d="m15 28 16-6 8-5m13 7 17-7 10-2m-30 20 13 3 12-1"/>
          </g>
          <g class="pump-stream pump-stream-jet">
            <path d="M2 29c10-1 18-12 30-16L57 4 69 1l-6 8 15-6 14 1-14 9-12 3 16 1-13 6-21 2-8 5-21 4-15-1Z"/>
            <path class="pump-water-cut" d="m18 28 15-10 24-7-10 6 16-2-26 10-15 5Z"/>
            <path class="pump-spatter-sheen" d="m14 26 16-10 21-7m0 12 15-5"/>
          </g>
          <g class="pump-stream pump-stream-dual">
            <path d="M2 28c11 1 19-9 33-15L55 7l12-6-3 9 18-6 12 3-15 9-10-1-14 10 23 1 16 10-13 3 14 9-5 5-16-9-13 5-18-6-9 2-15-8-16-3Z"/>
            <path class="pump-water-cut" d="m17 29 20-10 20-6-7 7-12 7 19 4 14-1 14 8-16-1-10 6-15-9-15 1Z"/>
            <path class="pump-spatter-sheen" d="m13 28 16-8 12-6m12 6 11-6 14-3M35 32l14 3 10 5 13-2"/>
          </g>
          <g class="pump-flare">
            <path d="m12 29 11-12 2 8 16-5-7 10 11 4-18 2-3 6-5-7-8-1Z"/>
            <path class="pump-spatter-sheen" d="m18 31 10-1 5-4"/>
          </g>
        </svg>
        <i></i><i></i><i></i><i></i><i></i>
      </div></div></div>`;
    this.root.append(meter);
    this.readout = this.root.querySelector('.pump-amount')!;
    if (uid === 'water-meter') this.readout.id = 'water-value';
    this.value = this.readout.querySelector('b')!;
    this.label = this.root.querySelector('.pump-state')!;
    this.jet = this.root.querySelector('.pump-thruster span')!;
  }

  draw(player: Pick<Player, 'water' | 'tank' | 'spraying' | 'thrusting' | 'gliding' | 'refilling'>) {
    const capacity = Math.max(1, player.tank);
    const raw = Math.max(0, Math.min(capacity, player.water));
    const hose = raw > 0 && player.spraying;
    const thrust = raw > 0 && player.thrusting;
    const pressure = hose && thrust ? 'dual' : hose ? 'hose' : thrust ? 'jet' : 'idle';
    if (this.root.dataset.pressure !== pressure) this.root.dataset.pressure = pressure;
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
      : raw <= 0
        ? 'empty'
        : raw <= capacity * 0.2
          ? 'low'
          : hose || thrust
            ? 'flow'
            : raw >= capacity
              ? 'full'
              : 'idle';
    if (this.root.dataset.state !== state) this.root.dataset.state = state;
    const label = {
      refill: 'Filling',
      empty: 'Empty',
      low: 'Reserve',
      flow: pressure === 'dual' ? 'Max load' : pressure === 'hose' ? 'Hose on' : 'Jet feed',
      full: 'Tank full',
      idle: 'Standby',
    }[state];
    if (this.label.textContent !== label) this.label.textContent = label;
    const jet = thrust ? 'thrust' : player.gliding ? 'coast' : raw > 0 ? 'ready' : 'dry';
    if (this.root.dataset.jet !== jet) {
      this.root.dataset.jet = jet;
      this.jet.textContent = { thrust: 'THRUST', coast: 'COASTING', dry: 'JET DRY', ready: 'JET READY' }[
        jet
      ];
    }
  }
}
