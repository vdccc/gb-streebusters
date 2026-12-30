import { t } from '../i18n';
import { bearingFor, type Bearing } from '../landing';
import type { GameView } from '../model';
import type { Receiver, ReceiverPhase } from './receiver';

export function approach(game: GameView, index: number): Bearing {
  return game.dispatch?.trips[index].bearing ?? bearingFor(game.wave, index);
}

const actions: Record<ReceiverPhase, string> = {
  rise: t('Intake', 'Набор давления'),
  track: t('Tracking', 'Наведение'),
  lock: t('Locked', 'Захват'),
  discharge: t('Discharge', 'Выброс'),
  return: t('Return', 'Возврат'),
  exposed: t('Open hatch', 'Открыт люк'),
  bypass: t('Bypass', 'Перепуск'),
  recovery: t('Recovery', 'Пауза'),
  warn: t('Leave pad', 'Покинь круг'),
  blast: t('Blast', 'Сброс'),
  clear: t('Clear', 'Отбой'),
  shutdown: t('Offline', 'Отключён'),
};

export function receiverAction(boss: Receiver) {
  const { phase, routed, relief, candidate } = boss;
  if (phase === 'exposed' && !boss.active) return t(`Hatch ${routed} broken`, `Люк ${routed} разбит`);
  const name = actions[phase];
  const id = phase === 'track' || phase === 'lock' ? candidate : (relief ?? routed);
  return id ? `${name} ${id}` : name;
}

export function threatenedLot(boss?: Receiver) {
  return !boss || boss.routed || (boss.phase === 'bypass' && !boss.remaining) ? -1 : boss.propertyIndex;
}
