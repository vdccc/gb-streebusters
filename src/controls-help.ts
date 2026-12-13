import type { GameView } from './model';
import './controls-help.css';

export class ControlsHelp {
  private readonly pause = document.querySelector<HTMLDetailsElement>('#pause-controls')!;
  private readonly spawn = document.getElementById('spawn-controls')!;
  private run: GameView | null = null;
  private dismissed = false;

  constructor(focusField: () => void) {
    const source = document.querySelector<HTMLTemplateElement>('#field-controls-guide')!.content;
    for (const host of document.querySelectorAll<HTMLElement>('[data-field-controls]')) {
      const guide = source.cloneNode(true) as DocumentFragment;
      if (host.dataset.fieldControls === 'quick') {
        for (const row of guide.querySelectorAll<HTMLElement>('dl > div')) {
          if (row.dataset.quick) row.querySelector('dd')!.textContent = row.dataset.quick;
          else row.remove();
        }
      }
      host.append(guide);
    }
    document.getElementById('dismiss-spawn-controls')!.addEventListener('click', () => {
      this.dismissed = true;
      this.spawn.hidden = true;
      focusField();
    });
  }

  drawPause(paused: boolean) {
    this.pause.hidden = !paused;
    this.pause.open = false;
  }

  drawSpawn(game: GameView | null, field: boolean) {
    if (game !== this.run) {
      this.run = game;
      this.dismissed = false;
    }
    const show =
      field &&
      !this.dismissed &&
      game?.phase === 'prep' &&
      game.wave === 1 &&
      game.map.district === 'croatia';
    if (this.spawn.hidden === show) this.spawn.hidden = !show;
  }
}
