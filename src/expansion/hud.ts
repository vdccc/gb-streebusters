import { t } from '../i18n';
import { bearingFor, type Bearing } from '../landing';
import type { GameView } from '../model';
import { cranePartName, type SpiderCrane, type SpiderCranePhase } from '../spider-crane';

export function approach(game: GameView, index: number): Bearing {
  return game.dispatch?.trips[index].bearing ?? bearingFor(game.wave, index);
}

const actions: Record<SpiderCranePhase, string> = {
  ready: t('Crane winding up', 'Кран заводится'),
  straightWarn: t('Straight slam windup', 'Замах прямого удара'),
  straightStrike: t('Straight slam', 'Прямой удар'),
  sweepWarn: t('Sweep windup', 'Замах размаха'),
  sweepStrike: t('Sweep', 'Размах'),
  exposed: t('Weak point open', 'Слабое место открыто'),
  stagger: t('Staggered', 'Оглушён'),
  shutdown: t('Shutdown', 'Отключён'),
};

export function receiverAction(boss: SpiderCrane) {
  if (boss.phase === 'exposed') {
    const face = boss.active;
    if (!face) return t('Weak point broken', 'Слабое место разбито');
    const name = cranePartName(face.id);
    return t(`${name} exposed`, `${name}: открыто`);
  }
  return actions[boss.phase];
}

export function threatenedLot(boss?: SpiderCrane) {
  return boss?.threatenedProperty() ?? -1;
}
