import { BURST_COOLDOWN } from './fight';
import type { Player, Point } from './model';
import './burst-meter.css';

/** Transient feedback beside the aim point. No permanent third gauge. */
export class BurstMeter {
  private readonly meter = document.createElement('div');
  constructor(parent: HTMLElement) {
    this.meter.id = 'counterjet-cooldown';
    this.meter.hidden = true;
    parent.append(this.meter);
  }

  draw(player: Player | null, pointer: Point | null) {
    const meter = this.meter;
    if (!player || player.burstCooldown <= 1e-8) {
      if (!meter.hidden) meter.hidden = true;
      return;
    }
    meter.hidden = false;
    const label = `Counterjet ${(Math.ceil(player.burstCooldown * 10) / 10).toFixed(1)}s`;
    if (meter.textContent !== label) meter.textContent = label;
    meter.style.setProperty('--recovery', String(1 - player.burstCooldown / BURST_COOLDOWN));
    meter.style.left = pointer ? `${Math.max(58, Math.min(innerWidth - 58, pointer.x))}px` : '50%';
    meter.style.top = pointer ? `${pointer.z + (pointer.z > innerHeight - 60 ? -30 : 30)}px` : '60%';
  }
}
