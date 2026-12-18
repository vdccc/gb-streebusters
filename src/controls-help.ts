import './controls-help.css';

export class ControlsHelp {
  private readonly pause = document.querySelector<HTMLDetailsElement>('#pause-controls')!;

  constructor() {
    const source = document.querySelector<HTMLTemplateElement>('#field-controls-guide')!.content;
    for (const host of document.querySelectorAll<HTMLElement>('[data-field-controls]')) {
      const guide = source.cloneNode(true) as DocumentFragment;
      if (host.dataset.fieldControls === 'briefing')
        for (const row of guide.querySelectorAll('[data-briefing-demo]')) row.remove();
      host.append(guide);
    }
    const panel = document.getElementById('briefing')!;
    const motion = document.getElementById('briefing-motion')!;
    motion.addEventListener('click', () => {
      const paused = panel.toggleAttribute('data-static');
      motion.setAttribute('aria-pressed', String(paused));
    });
  }

  drawPause(paused: boolean) {
    this.pause.hidden = !paused;
    this.pause.open = false;
  }
}
