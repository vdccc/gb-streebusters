import { itemArt, type ArtKey } from './upgrade-art';
import './controls-help.css';

export class ControlsHelp {
  private readonly pause = document.querySelector<HTMLButtonElement>('#pause-controls')!;

  constructor() {
    const guide = document.querySelector<HTMLTemplateElement>('#field-controls-guide')!.content;
    for (const row of guide.querySelectorAll<HTMLElement>('dl > div[data-art]')) {
      row.querySelector('dt')!.prepend(itemArt(row.dataset.art as ArtKey, 'mark'));
    }
    const panel = document.getElementById('briefing')!;
    panel.querySelector('[data-field-controls]')!.append(guide);
    for (const row of panel.querySelectorAll<HTMLElement>('[data-demo]')) {
      const demo = itemArt(row.dataset.demo as ArtKey, 'demo');
      demo.classList.add('brief-demo');
      for (const layer of demo.querySelectorAll<SVGGElement>('[data-from]')) {
        layer.style.setProperty('--from', layer.dataset.from!);
      }
      row.prepend(demo);
    }

    const motion = document.getElementById('briefing-motion')!;
    motion.addEventListener('click', () => {
      const paused = panel.toggleAttribute('data-static');
      motion.setAttribute('aria-pressed', String(paused));
    });
  }

  drawPause(paused: boolean) {
    this.pause.hidden = !paused;
  }
}
