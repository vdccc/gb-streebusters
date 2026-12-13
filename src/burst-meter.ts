import { BURST_LITERS } from './fight';
import type { Player, Point } from './model';
import './burst-meter.css';

/** Transient feedback beside the aim point. No permanent third gauge. */
export class BurstMeter {
  private readonly meter = document.createElement('div');
  constructor(parent: HTMLElement) {
    this.meter.id = 'burst-charge';
    this.meter.hidden = true;
    parent.append(this.meter);
  }

  draw(player: Player | null, pointer: Point | null) {
    const meter = this.meter;
    if (!player) {
      if (!meter.hidden) meter.hidden = true;
      return;
    }
    meter.hidden = false;
    const state = player.water < BURST_LITERS ? 'dry' : player.burstCharge === 1 ? 'ready' : 'charging';
    if (meter.dataset.state !== state) {
      meter.dataset.state = state;
      meter.textContent =
        state === 'dry' ? `Need ${BURST_LITERS} L` : state === 'ready' ? 'Release!' : 'Charging';
    }
    meter.style.setProperty('--charge', String(player.burstCharge));
    meter.style.left = pointer ? `${Math.max(58, Math.min(innerWidth - 58, pointer.x))}px` : '50%';
    meter.style.top = pointer ? `${pointer.z + (pointer.z > innerHeight - 60 ? -30 : 30)}px` : '60%';
  }
}
