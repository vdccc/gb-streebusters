import { t } from '../i18n';
import { knob, type Family, type Mechanic } from './behavior';

const empty = (): Mechanic => ({});

export const entries = {
  M22: {
    label: t('Round Foam', 'Круглая пена'),
    description: t(
      'Foam bursts into a round patch around the impact.',
      'Пена разрывается круглым пятном вокруг точки попадания.',
    ),
    tuning: {
      radius: knob(t('Patch radius', 'Радиус пятна'), 'tiles', 2.6, 0.5, 10, 0.1),
      slow: knob(t('Slow', 'Замедление'), '%', 57, 0, 100, 1),
    },
    behavior: { create: empty },
  },
  M23: {
    label: t('Cone Foam', 'Конус пены'),
    description: t(
      'Foam fans out in a cone widening away from you.',
      'Пена расходится конусом, расширяясь от тебя.',
    ),
    tuning: {
      length: knob(t('Cone length', 'Длина конуса'), 'tiles', 6, 1, 15, 0.5),
      angle: knob(t('Cone angle', 'Угол конуса'), 'rad', 0.5, 0.1, 1.2, 0.05),
      slow: knob(t('Slow', 'Замедление'), '%', 57, 0, 100, 1),
    },
    behavior: { create: empty },
  },
  M24: {
    label: t('Narrow Strip', 'Узкая полоса'),
    description: t(
      'Foam cuts a long narrow strip along your aim.',
      'Пена прорезает длинную узкую полосу вдоль прицела.',
    ),
    tuning: {
      length: knob(t('Strip length', 'Длина полосы'), 'tiles', 10, 2, 15, 0.5),
      width: knob(t('Strip width', 'Ширина полосы'), 'tiles', 1.5, 0.5, 4, 0.1),
      slow: knob(t('Slow', 'Замедление'), '%', 57, 0, 100, 1),
    },
    behavior: { create: empty },
  },
  M25: {
    label: t('Diluted Foam', 'Разбавленная пена'),
    description: t(
      "Soaks at half strength, but spreads on its own quickly to twice a round patch's area.",
      'Пропитывает вдвое слабее, но быстро растекается сама до площади вдвое больше круглого пятна.',
    ),
    tuning: {
      power: knob(t('Soak strength', 'Сила пропитки'), '×', 0.5, 0.1, 1, 0.05),
      area: knob(t('Area vs round', 'Площадь от круглой'), '×', 2, 1, 4, 0.25),
      growth: knob(t('Growth speed', 'Скорость роста'), 'tiles/s', 8, 1, 30, 0.5),
      slow: knob(t('Slow', 'Замедление'), '%', 57, 0, 100, 1),
    },
    behavior: { create: empty },
  },
} satisfies Family<'M22' | 'M23' | 'M24' | 'M25'>;
