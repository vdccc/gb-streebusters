import { t } from './i18n';
import type { District, DistrictMap, UpgradeId } from './model';

export function environmentBrief({ district, surrounding, taps }: DistrictMap): string {
  const approach =
    surrounding === 'island'
      ? t(
          'Watch the docks. Ships can land on all eight sides of the island.',
          'Следи за причалами. Корабли могут высадить ботов с любой из восьми сторон острова.',
        )
      : t(
          'Watch the canyon rim. Carriers take the main approaches. Catapults cover the diagonals.',
          'Следи за краем каньона. По основным путям идёт транспорт, по диагоналям бьют катапульты.',
        );
  if (district === 'lockworks' || district === 'exchange' || district === 'spillway')
    return `${approach} ${t('Both taps work.', 'Оба крана работают.')}`;
  const supply =
    district === 'canada'
      ? t(
          'The east tap froze. Use the west tap north of me.',
          'Восточный кран замёрз. Западный — к северу от меня.',
        )
      : !taps[1].active
        ? t(
            'The city shut off the east tap. The west tap still works.',
            'Мэрия перекрыла восточный кран. Западный ещё работает.',
          )
        : t(
            'Both taps work. The west one is just north of me.',
            'Оба крана работают. Западный — чуть севернее меня.',
          );
  return `${approach} ${supply}`;
}

export const FRAGRANCE_WAVES: Partial<Record<District, number>> = { croatia: 2, europe: 5, canada: 8 };
export const UTILITY_GRANTS = ['refill', 'recycle', 'sprinkler'] as const satisfies readonly UpgradeId[];

export const ARRIVAL = {
  1: t(
    'Clerks file claims on buildings; sludge fouls lanes. Put a sprinkler by a property.',
    'Клерки заявляют права на здания, жижевозы пачкают дороги. Поставь поливатель у здания.',
  ),
  2: t(
    'Dozers can break barricades. Save a pulse for lighter machines piling up behind them.',
    'Бульдозеры ломают баррикады. Прибереги импульс для лёгких ботов, которые скопятся за ними.',
  ),
  3: t(
    'Permit Office: interrupt its windup with sustained spray.',
    'Бюро разрешений: не отпускай струю во время замаха, чтобы сорвать атаку.',
  ),
  4: t(
    'Inspectors target field equipment. Interrupt them before they can disable it.',
    'Инспекторы охотятся за сооружениями. Останови их, пока они не отключили оборудование.',
  ),
  5: t(
    'Drones fly over barricades and foul the ground. Keep a lane clear to the west tap.',
    'Дроны перелетают через баррикады и заливают улицу грязью. Оставь проход к западному крану.',
  ),
  6: t(
    'Developers convert damaged buildings. Bait the Property Fund’s marked attack away from homes.',
    'Застройщики перестраивают повреждённые здания. Уведи метку атаки Фонда недвижимости от домов.',
  ),
  7: t(
    'Replicators print clerks. Hit the printers first or budget for a lot of paper.',
    'Репликаторы печатают клерков. Сначала бей по принтерам, иначе разоришься на бумаге.',
  ),
  9: t(
    'Pressure Echo equipped? Finish a heavy bot in the inner ⅔ of Pulse to blast its pack.',
    'Есть «Эхо давления»? Добей тяжёлого бота в пределах ⅔ радиуса импульса, чтобы накрыть всю группу.',
  ),
  10: t(
    'The Housing Market opens its shutters after stamping. Spray then, and hold one property.',
    'После удара печатью Рынок жилья открывает створки. Бей струёй в этот момент и защити хотя бы одно здание.',
  ),
} as Partial<Record<number, string>>;

export const HYDROGEN_BANTER = [
  t(
    'Technically, you increased the value of the property you are being evicted from.',
    'Формально ты повысил стоимость жилья, из которого тебя выселяют.',
  ),
  t('No bugs found. Four new laws generated.', 'Ошибок не найдено. Сгенерировано четыре новых закона.'),
  t(
    'The investors have proposed affordable square footage. Singular.',
    'Инвесторы предложили доступный квадратный метр. Один.',
  ),
] as const;
