import { BURST_COOLDOWN } from './fight';
import type { Player, Point } from './model';
import './burst-meter.css';

function ring(parent: HTMLElement) {
  const meter = document.createElement('span');
  meter.className = 'cooldown-ring';
  meter.hidden = true;
  meter.setAttribute('aria-hidden', 'true');
  parent.append(meter);
  return meter;
}

function recover(meter: HTMLElement, player: Player | null) {
  const left = player?.burstCooldown ?? 0;
  meter.hidden = left <= 1e-8;
  if (!meter.hidden)
    meter.style.setProperty('--recovery', `${100 * Math.max(0, 1 - left / BURST_COOLDOWN)}%`);
}

/** One progress ring beside desktop aim, or inside the equivalent touch button. */
export class BurstMeter {
  private readonly meter: HTMLElement;
  private readonly touch: HTMLElement;
  constructor(parent: HTMLElement, button: HTMLButtonElement) {
    this.meter = ring(parent);
    this.meter.id = 'counterjet-cooldown';
    this.touch = ring(button);
  }

  draw(player: Player | null, pointer: Point | null, touch: boolean) {
    recover(this.touch, touch ? player : null);
    recover(this.meter, touch ? null : player);
    if (this.meter.hidden) return;
    this.meter.style.left = pointer ? `${Math.max(16, Math.min(innerWidth - 16, pointer.x))}px` : '50%';
    this.meter.style.top = pointer
      ? `${pointer.z + (pointer.z > innerHeight - 55 ? -27 : 27)}px`
      : '60%';
  }
}
