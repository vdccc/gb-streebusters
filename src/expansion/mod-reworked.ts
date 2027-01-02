import { t } from '../i18n';
import { knob, type Family, type Mechanic } from './behavior';

const empty = (): Mechanic => ({});

export const entries = {
  M26: {
    label: t('Hedge', 'Живая изгородь'),
    description: t(
      'Spike bubble flies while held; releasing bursts spikes in every direction.',
      'Пузырь с шипами летит, пока зажат огонь; при отпускании шипы разлетаются во все стороны.',
    ),
    tuning: {
      spikes: knob(t('Spikes', 'Число шипов'), 'count', 20, 8, 32, 1),
      spikeLength: knob(t('Spike length', 'Длина шипа'), 'tiles', 2.6, 0.5, 6, 0.1),
      damage: knob(t('Damage', 'Урон'), 'HP', 6, 1, 30, 0.5),
    },
    behavior: { create: empty },
  },
  M27: {
    label: t('Blackhole', 'Чёрная дыра'),
    description: t(
      'On release, spikes strike every enemy in radius through walls, then the bubble collapses and drags them in hard enough to damage. Water Under Pressure boosts both hits, and colliding victims rebound apart.',
      'При отпускании шипы бьют по всем врагам в радиусе сквозь стены, затем пузырь схлопывается и втягивает их с силой, достаточной для урона. Вода под давлением усиливает оба удара, а столкнувшиеся враги разлетаются в стороны.',
    ),
    tuning: {
      radius: knob(t('Radius', 'Радиус'), 'tiles', 4.5, 1, 10, 0.1),
      spikeDamage: knob(t('Spike damage', 'Урон шипов'), 'HP', 9, 0, 30, 0.5),
      pull: knob(t('Pull force', 'Сила притяжения'), 'tiles/s', 12, 1, 60, 1),
      collapseDamage: knob(t('Collapse damage', 'Урон схлопывания'), 'HP', 21, 0, 50, 0.5),
      rebound: knob(t('Rebound speed', 'Скорость отскока'), 'tiles/s', 5, 0, 16, 0.5),
    },
    behavior: { create: empty },
  },
  M28: {
    label: t('Glaves', 'Глефы'),
    description: t(
      'Holding fire fills three rings around you with flying droplet knives; each lasts up to 7.5s and dies on hitting an enemy.',
      'Пока держишь огонь, вокруг тебя заполняются три кольца летящих капель-ножей; каждое живёт до 7,5 с и гаснет, попав во врага.',
    ),
    tuning: {
      perRing: knob(t('Knives per ring', 'Капель на кольцо'), 'count', 6, 2, 12, 1),
      lifetime: knob(t('Lifetime', 'Время жизни'), 'ticks', 450, 60, 600, 10),
      damage: knob(t('Damage', 'Урон'), 'HP', 7.5, 1, 60, 0.5),
      interval: knob(t('Launch interval', 'Интервал пуска'), 'ticks', 8, 1, 60, 1),
    },
    behavior: { create: empty },
  },
  M29: {
    label: t('Oxygenic', 'Кислородный'),
    description: t(
      'Bubbles never explode; instead they apply all corrosion gear effects to saturated bots, or corrosion level 1 if none are fitted.',
      'Пузыри не взрываются: они накладывают все эффекты коррозийного снаряжения на пропитанных ботов, или коррозию 1-го уровня, если снаряжение не стоит.',
    ),
    tuning: {
      corrosion: knob(t('Corrosion level', 'Уровень коррозии'), 'level', 1, 0, 3, 1),
      interval: knob(t('Interval', 'Интервал'), 'ticks', 15, 1, 120, 1),
      slow: knob(t('Slow', 'Замедление'), '%', 30, 0, 100, 1),
    },
    behavior: { create: empty },
  },
  M30: {
    label: t('Sprinkler', 'Поливатель'),
    description: t(
      'The risen pipe sprays rotating fan jets in all directions.',
      'Поднятая труба распыляет вращающиеся веерные струи во все стороны.',
    ),
    tuning: {
      jets: knob(t('Jets', 'Число струй'), 'count', 6, 2, 12, 1),
      spin: knob(t('Spin speed', 'Скорость вращения'), 'rad/s', 2.2, 0.2, 10, 0.1),
      damage: knob(t('Damage', 'Урон'), 'HP', 7, 1, 60, 0.5),
      reach: knob(t('Reach', 'Дальность'), 'tiles', 3.5, 0.5, 10, 0.1),
    },
    behavior: { create: empty },
  },
} satisfies Family<'M26' | 'M27' | 'M28' | 'M29' | 'M30'>;
