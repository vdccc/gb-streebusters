import { t } from './i18n';

const WINDOW = 2.4;
const MINIMUM = 3;

/** Score pressure chains without handing out combat buffs or paying for unattended kills. */
export class ScrapStreak {
  count = 0;
  best = 0;
  bonus = 0;
  private remaining = 0;

  get progress() {
    return this.remaining / WINDOW;
  }

  get badge() {
    if (this.count < MINIMUM) return null;
    if (this.count >= 16) return t('OVERPRESSURE', 'СВЕРХДАВЛЕНИЕ');
    if (this.count >= 10) return t('SCRAP STORM', 'ШКВАЛ ЛОМА');
    if (this.count >= 6) return t('PILEUP', 'ЗАВАЛ');
    return t('CHAIN REACTION', 'ЦЕПНАЯ РЕАКЦИЯ');
  }

  step(dt: number) {
    if (!this.count) return;
    this.remaining -= dt;
    if (this.remaining < 1e-8) this.end();
  }

  add() {
    this.count++;
    this.best = Math.max(this.count, this.best);
    this.remaining = WINDOW;
    if (this.count >= MINIMUM) this.bonus += Math.min(24, this.count * 2);
  }

  end() {
    this.count = 0;
    this.remaining = 0;
  }
}
