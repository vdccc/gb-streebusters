import './field-cluster.css';
import type { GameView } from './model';

export class FieldCluster {
  private readonly panel = document.getElementById('field-cluster')!;
  private readonly health = document.getElementById('health-value')!;
  private readonly healthMeter = document.getElementById('health-meter') as HTMLProgressElement;
  private readonly points = document.getElementById('civic-points')!;
  private readonly pressure = document.getElementById('structural-pressure')!;
  private readonly motion = matchMedia('(prefers-reduced-motion: reduce)');
  private player?: GameView['player'];
  private priorHealth = -1;
  private priorPoints = -1;
  private priorPressure = -1;
  private turns: (Animation | undefined)[] = [];

  private tick(target: HTMLElement, slot: number, rising: boolean, enabled: boolean) {
    this.turns[slot]?.cancel();
    if (!enabled) return;
    this.turns[slot] = target.animate(
      [
        { opacity: 0.74, transform: `translateY(${rising ? 2 : -2}px)` },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      { duration: 230, easing: 'cubic-bezier(.15,.55,.3,1)' },
    );
  }

  draw(game: Pick<GameView, 'player' | 'points' | 'pressure'>) {
    const reduced = this.motion.matches || document.documentElement.dataset.reduced === 'true';
    const fresh = this.player !== game.player;
    this.player = game.player;
    if (reduced || fresh) for (const turn of this.turns) turn?.cancel();
    const enabled = !reduced && !fresh;
    const health = Math.max(0, Math.min(100, Math.ceil(game.player.hp)));
    if (health !== this.priorHealth) {
      this.panel.style.setProperty('--health-gap', String(100 - health));
      this.panel.style.setProperty('--health-turn', `${45 + health * 2.7}deg`);
      this.panel.dataset.vital = health <= 28 ? 'critical' : health <= 56 ? 'strained' : 'safe';
      this.health.textContent = `${health} HP`;
      this.healthMeter.value = health;
      this.tick(this.health, 0, health > this.priorHealth, enabled);
      this.priorHealth = health;
    }

    const points = Math.floor(game.points);
    if (points !== this.priorPoints) {
      this.points.textContent = String(points);
      this.tick(this.points, 1, points > this.priorPoints, enabled);
      this.priorPoints = points;
    }
    const pressure = Math.round(game.pressure * 10);
    if (pressure !== this.priorPressure) {
      this.pressure.textContent = (pressure / 10).toFixed(1);
      this.tick(this.pressure, 2, pressure > this.priorPressure, enabled);
      this.priorPressure = pressure;
    }
  }
}
