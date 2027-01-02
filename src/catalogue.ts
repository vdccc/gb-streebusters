import { ABRASION_LEVELS, abrasionBonus } from './abrasion';
import { BOSS_TACTICS, BUILD, DISTRICTS, IMPACTS, UNITS, UPGRADES } from './content';
import { GRIND_RAM_SPEED, GRIND_WINDOW, RUST_GATES, RUST_STUN, rustSlow } from './corrosion';
import { JET_CORE, JET_RANGE } from './counterjet';
import { isExpansionId, type MachineId, type ModId, type WaterId } from './expansion/ids';
import { entries } from './expansion/registry';
import { hydrogenicBurstDamage } from './expansion/water-charges';
import {
  BURST_LITERS,
  BURST_COOLDOWN,
  PULSE_LITERS,
  PULSE_RADIUS,
  PULSE_SECONDS,
  RELAY_RADIUS,
} from './fight';
import { EMERGENCY_TANK, MECH_REPAIR, type Game } from './game';
import { decimal, language, t } from './i18n';
import type { Transport } from './landing';
import type { BuildKind, District, EnemyKind, UpgradeId } from './model';
import {
  COAST_REDUCTION,
  CONDUCTOR_CAPACITOR_CHARGE,
  CONDUCTOR_CAPACITOR_DRAIN,
  DASH_COOLDOWN,
  DASH_COST,
  DASH_MIN_SPEED,
  DASH_SECONDS,
  DASH_SPEED,
  GLIDE_DRAIN,
  GLIDE_MAX_SPEED,
  GLIDE_RAM_SPEED,
  KICKTURN_COST,
  SLIPSTREAM_DRAIN,
  SLIPSTREAM_SPEED,
  WAKE_REACH,
} from './movement';
import type { NozzlePair } from './nozzle-pair';
import {
  BASE_NOZZLE_ORDER,
  compatible,
  hasMutators,
  isBaseMutator,
  isWater,
  NOZZLE_ORDER,
  type BaseMutator,
  HAMMER_INTERVAL,
  HAMMER_KICK,
  HAMMER_MODS,
  HAMMER_SHOT_SHARE,
  MUTATORS,
  NOZZLES,
  ROTOR_CONVERGED_DAMAGE,
  CASUAL_NOZZLE_ORDER,
  type Mutator,
  type NozzleId,
} from './nozzles';
import {
  ECHO_GATES,
  GADGET_LEVEL,
  GEAR_LEVEL,
  gearMaxRank,
  isGearCard,
  siblings,
  GLIDE_LEVELS,
  KIT,
  MAX_RANK,
  evolutions,
  recipes,
  recipeStatus,
  type Evolution,
  type FieldCard,
} from './survivors';
import { itemArt, replayArt, type ArtKey } from './upgrade-art';
import {
  ZAP_COOLDOWN_SECONDS,
  ZAP_DAMAGE_DECAY,
  ZAP_JUMP_RANGE,
  ZAP_SCRAMBLE_SECONDS,
  ZAP_SOAKED_DAMAGE,
  ZAP_SOAKED_JUMPS,
  ZAP_UNSOAKED_DAMAGE,
  zapReach,
} from './zap';
import { objectiveNames } from './world';
import './catalogue.css';

type Entry = { key: ArtKey; name: string; effect: string; spec: string; recipe?: Evolution };
type Inventory = Map<ArtKey, string>;
type Action = Extract<ArtKey, `action:${string}`>;
type Group = { id: string; name: string; entries: Entry[] };

function keys<T extends object>(record: T) {
  return Object.keys(record) as (keyof T & string)[];
}

const percent = (scale: number) => `${Math.round(scale * 100)}%`;

function waterStats(id: WaterId) {
  const tuning = entries[id].tuning;
  const reach = 'range' in tuning ? tuning.range.shipped : tuning.reach.shipped;
  const range = `${decimal(reach)} ${t('m', 'м')}`;
  const damage = decimal(tuning.damage.shipped);
  if (id === 'W08') {
    const jet = decimal(entries.W08.tuning.jet.shipped);
    return t(
      `${range} launch + ${jet} m jet · ${damage} damage/s`,
      `Пуск на ${range} + струя ${jet} м · Урон ${damage}/с`,
    );
  }
  if (id === 'W06') {
    const tuning = entries.W06.tuning;
    const bubbles = tuning.bubbles.shipped;
    const minBurst = decimal(hydrogenicBurstDamage(1, tuning.burst.shipped));
    const maxBurst = decimal(hydrogenicBurstDamage(tuning.capacityMax.shipped, tuning.burst.shipped));
    return t(
      `${range} · ${damage} damage/bubble · ${bubbles}/emission · ${minBurst}–${maxBurst} burst`,
      `${range} · ${damage} урона/пузырь · ${bubbles}/выпуск · ${minBurst}–${maxBurst} взрыв`,
    );
  }
  if (id === 'W01') {
    const { span, thickness, lifetime } = entries.W01.tuning;
    const life = decimal(lifetime.shipped / 60);
    return t(
      `${range} · ${damage} damage · ${decimal(span.shipped)} × ${decimal(thickness.shipped)} m wall for ${life} s`,
      `${range} · Урон ${damage} · Стена ${decimal(span.shipped)} × ${decimal(thickness.shipped)} м на ${life} с`,
    );
  }
  if (id === 'W03') {
    const { grow, capture } = entries.W03.tuning;
    return t(
      `${range} · ${damage} burst damage · +${decimal(grow.shipped)} m grow · captures ≤${decimal(capture.shipped)} mass`,
      `${range} · Урон при разрыве ${damage} · Прирост +${decimal(grow.shipped)} м · Захват массы ≤${decimal(capture.shipped)}`,
    );
  }
  if (id === 'W04') {
    return t(`${range} · ${damage} damage per spike`, `${range} · Урон шипа ${damage}`);
  }
  if (id === 'W05') {
    const limit = entries.W05.tuning.limit.shipped;
    return t(
      `${range} · ${damage} damage · up to ${limit} targets`,
      `${range} · Урон ${damage} · До ${limit} целей`,
    );
  }
  return t(`${range} · ${damage} damage`, `${range} · Урон ${damage}`);
}

function nozzle(id: NozzleId): Entry {
  if (isWater(id)) {
    const { label, description, tuning } = entries[id];
    const cost = decimal(tuning.cost.shipped);
    const interval = decimal(tuning.interval.shipped / 60);
    const stats = waterStats(id);
    const supply =
      id === 'W08' ? ` + ${decimal(entries.W08.tuning.flow.shipped)} ${t('L/s', 'л/с')}` : '';
    const continuous = id === 'W06';
    const timing =
      id === 'W08'
        ? t(
            `up to ${decimal(entries.W08.tuning.duration.shipped / 60)} s`,
            `до ${decimal(entries.W08.tuning.duration.shipped / 60)} с`,
          )
        : continuous
          ? t(`${interval} s cadence`, `${interval} с шаг`)
          : t(`${interval} s between casts`, `${interval} с между выстрелами`);
    return {
      key: `nozzle:${id}`,
      name: label,
      effect: description,
      spec: continuous
        ? t(
            `${stats} · ${cost} L/bubble${supply} · ${timing}`,
            `${stats} · ${cost} л/пузырь${supply} · ${timing}`,
          )
        : t(
            `${stats} · ${cost} L/cast${supply} · ${timing}`,
            `${stats} · ${cost} л за выстрел${supply} · ${timing}`,
          ),
    };
  }
  const part = NOZZLES[id];
  let effect = part.description;
  if (id === 'hammer') {
    effect += t(
      ` Fires a piercing slug every ${decimal(HAMMER_INTERVAL)} s while held, losing damage and shove through each hull. While gliding, each paid slug kicks you ${decimal(HAMMER_KICK)} m/s opposite your aim, up to 17 m/s. Aim behind you to accelerate.`,
      ` Пока огонь зажат, каждые ${decimal(HAMMER_INTERVAL)} с вылетает пробивающий снаряд: урон и толчок слабеют с каждым пробитым корпусом. В скольжении каждый оплаченный снаряд добавляет ${decimal(HAMMER_KICK)} м/с против направления струи до предела в 17 м/с. Целься назад, чтобы разогнаться.`,
    );
  }
  if (id === 'conductor') {
    effect = t(
      `Continuous lightning stream powered by a movement-charged capacitor. A wet primary takes ${ZAP_SOAKED_DAMAGE} damage and branches to every bot within ${decimal(ZAP_JUMP_RANGE)} m of the bot just struck through up to ${ZAP_SOAKED_JUMPS} jump layers for ${decimal(ZAP_SOAKED_DAMAGE * (1 - ZAP_DAMAGE_DECAY))}, ${decimal(ZAP_SOAKED_DAMAGE * (1 - 2 * ZAP_DAMAGE_DECAY))} or ${decimal(ZAP_SOAKED_DAMAGE * (1 - 3 * ZAP_DAMAGE_DECAY))} damage. A dry primary takes ${ZAP_UNSOAKED_DAMAGE} and branches one layer for ${decimal(ZAP_UNSOAKED_DAMAGE * (1 - ZAP_DAMAGE_DECAY))}. Each pulse scrambles every zapped bot and recharges in ${decimal(ZAP_COOLDOWN_SECONDS)} s. Holding drains the capacitor (${decimal(CONDUCTOR_CAPACITOR_DRAIN * NOZZLES.conductor.consumption)}%/s, recharged ${decimal(CONDUCTOR_CAPACITOR_CHARGE)}% per tile moved while not firing).`,
      `Непрерывный поток молний от конденсатора, заряжаемого движением. Мокрая первая цель получает ${ZAP_SOAKED_DAMAGE} урона, затем разряд расходится по всем ботам в пределах ${decimal(ZAP_JUMP_RANGE)} м от только что поражённого бота до ${ZAP_SOAKED_JUMPS} слоёв на ${decimal(ZAP_SOAKED_DAMAGE * (1 - ZAP_DAMAGE_DECAY))}, ${decimal(ZAP_SOAKED_DAMAGE * (1 - 2 * ZAP_DAMAGE_DECAY))} или ${decimal(ZAP_SOAKED_DAMAGE * (1 - 3 * ZAP_DAMAGE_DECAY))} урона. Сухая первая цель получает ${ZAP_UNSOAKED_DAMAGE} и расходится на один слой на ${decimal(ZAP_UNSOAKED_DAMAGE * (1 - ZAP_DAMAGE_DECAY))}. Каждый импульс сбивает настройку всех поражённых ботов и перезаряжается за ${decimal(ZAP_COOLDOWN_SECONDS)} с. Удержание тратит конденсатор (${decimal(CONDUCTOR_CAPACITOR_DRAIN * NOZZLES.conductor.consumption)}%/с, заряд ${decimal(CONDUCTOR_CAPACITOR_CHARGE)}% за клетку движения, пока не идёт огонь).`,
    );
  }
  const reach = decimal(id === 'conductor' ? zapReach(7.6 * part.reach) : 7.6 * part.reach, 2);
  const cost = decimal(9 * part.consumption, 2);
  if (id === 'conductor') {
    const drain = decimal(CONDUCTOR_CAPACITOR_DRAIN * part.consumption, 1);
    const recharge = decimal(CONDUCTOR_CAPACITOR_CHARGE, 1);
    return {
      key: `nozzle:${id}`,
      name: part.label,
      effect,
      spec: t(
        `${reach} m · capacitor ${drain}%/s · recharge ${recharge}%/tile moved while not firing · ${ZAP_SOAKED_DAMAGE} HP wet + all peers within ${decimal(ZAP_JUMP_RANGE)} m of each struck bot up to ${ZAP_SOAKED_JUMPS} layers · ${ZAP_UNSOAKED_DAMAGE} HP dry · ${decimal(ZAP_SCRAMBLE_SECONDS)} s scramble · ${decimal(ZAP_COOLDOWN_SECONDS)} s recharge`,
        `${reach} м · конденсатор ${drain}%/с · заряд ${recharge}%/кл. движения вне огня · ${ZAP_SOAKED_DAMAGE} ОЗ по мокрым + все соседи в пределах ${decimal(ZAP_JUMP_RANGE)} м от каждого поражённого бота до ${ZAP_SOAKED_JUMPS} слоёв · ${ZAP_UNSOAKED_DAMAGE} ОЗ по сухим · Сбой ${decimal(ZAP_SCRAMBLE_SECONDS)} с · Перезарядка ${decimal(ZAP_COOLDOWN_SECONDS)} с`,
      ),
    };
  }
  if (id === 'hammer') {
    const damage = decimal(33 * part.damage * HAMMER_SHOT_SHARE, 2);
    const shotCost = decimal(9 * part.consumption * HAMMER_SHOT_SHARE, 2);
    return {
      key: `nozzle:${id}`,
      name: part.label,
      effect,
      spec: t(
        `${reach} m · ${shotCost} L/shot every ${decimal(HAMMER_INTERVAL)} s · ${damage} damage/shot · ${percent(part.pressure)} pressure`,
        `${reach} м · ${shotCost} л/выстрел каждые ${decimal(HAMMER_INTERVAL)} с · ${damage} урона/выстрел · давление ${percent(part.pressure)}`,
      ),
    };
  }
  const damage = decimal(33 * part.damage, 2);
  const pressure = percent(part.pressure);
  const output =
    id === 'rotary'
      ? t(`${damage} damage/s with one strand at the nozzle`, `${damage} урона/с одной струёй у насадки`)
      : t(`${damage} damage/s per jet`, `${damage} урона/с на струю`);
  return {
    key: `nozzle:${id}`,
    name: part.label,
    effect,
    spec: t(
      `${reach} m · ${cost} L/s while open · ${output} · ${pressure} pressure`,
      `${reach} м · ${cost} л/с при открытом клапане · ${output} · давление ${pressure}`,
    ),
  };
}

const modifierEffect = {
  standard: t(
    'Keeps the nozzle’s original spray pattern and water cost.',
    'Сохраняет форму струи и расход воды выбранной насадки.',
  ),
  quad: t(
    'Four strands spiral around your aim. Land all four on one bot to match Needle’s damage.',
    'Четыре струи вращаются вокруг прицела. Попади всеми четырьмя в одного бота, чтобы нанести столько же урона, сколько Иглой.',
  ),
  octo: t(
    'Eight strands cover a wider area. Four hits on one bot match Needle’s damage. Extra strands can hit other bots but won’t hurt that bot more.',
    'Восемь струй накрывают большую площадь. Четыре попадания по одному боту наносят столько же урона, сколько Игла. Остальные струи могут задеть других ботов, но урон по первому не вырастет.',
  ),
  bank: t(
    'Rebound once off a hard wall. A machine still stops the jet. Needle only.',
    'Струя один раз отскакивает от твёрдой стены. Машина по-прежнему останавливает струю. Только для Иглы.',
  ),
  saver: t(
    'Use less water at the expense of knockback. Fits the five original nozzles; Chain Conductor runs on its capacitor.',
    'Снижает расход воды, но ослабляет отталкивание. Подходит для пяти начальных насадок; «Проводник» работает от конденсатора.',
  ),
  gau: t('Water Hammer only. ', 'Только для Гидроудара. ') + HAMMER_MODS.gau.description,
  railgun: t('Water Hammer only. ', 'Только для Гидроудара. ') + HAMMER_MODS.railgun.description,
} satisfies Record<BaseMutator, string>;

function tuningSpec(id: ModId) {
  return Object.values(entries[id].tuning)
    .map((knob) => {
      const value = decimal(knob.shipped);
      const unit = knob.unit === 'count' || knob.unit === 'level' ? '' : knob.unit;
      return `${knob.name} ${value}${unit === '×' ? unit : unit ? ` ${unit}` : ''}`;
    })
    .join(' · ');
}

function modifier(id: Mutator): Entry {
  if (!isBaseMutator(id)) {
    const fittings = NOZZLE_ORDER.filter((nozzle) => compatible(nozzle, id) === id);
    const fits =
      fittings.length === BASE_NOZZLE_ORDER.length
        ? t('All six original nozzles', 'Все шесть начальных насадок')
        : fittings.map((nozzle) => NOZZLES[nozzle].label).join(', ');
    const tuning = tuningSpec(id);
    return {
      key: `mutator:${id}`,
      name: entries[id].label,
      effect: entries[id].description,
      spec: tuning ? `${fits} · ${tuning}` : fits,
    };
  }
  const part = MUTATORS[id];
  if (id === 'quad' || id === 'octo') {
    const range = decimal(7.6 * NOZZLES.rotary.reach, 2);
    const cost = decimal(9 * NOZZLES.rotary.consumption, 2);
    const limit = decimal(33 * ROTOR_CONVERGED_DAMAGE, 2);
    return {
      key: `mutator:${id}`,
      name: part.label,
      effect: modifierEffect[id],
      spec: t(
        `${range} m · ${cost} L/s · up to ${limit} damage/s per bot`,
        `${range} м · ${cost} л/с · до ${limit} урона/с по одному боту`,
      ),
    };
  }
  return {
    key: `mutator:${id}`,
    name: part.label,
    effect: modifierEffect[id],
    spec:
      id === 'gau' || id === 'railgun'
        ? language === 'ru'
          ? `${decimal(HAMMER_MODS[id].damage)} урона · ${decimal(part.consumption)} л/выстрел`
          : `${HAMMER_MODS[id].damage} damage · ${part.consumption} L/shot`
        : language === 'ru'
          ? `Дальность ${percent(part.reach)} · расход воды ${percent(part.consumption)} · отталкивание ${percent(part.push)}`
          : `${percent(part.reach)} reach · ${percent(part.consumption)} water · ${percent(part.push)} shove`,
  };
}

type Rank = keyof Game['survivors']['rank'];
const rankLimit: Record<Rank, number> = {
  abrasion: ABRASION_LEVELS.length,
  rust: RUST_GATES.length,
  echo: ECHO_GATES.length,
  bumper: GLIDE_LEVELS.length,
  kickturn: 2,
  coil: MAX_RANK,
  gate: MAX_RANK,
  magnet: MAX_RANK,
  rotor: MAX_RANK,
  ring: MAX_RANK,
  bearings: MAX_RANK,
};

const recipeLabels = {
  owned: '',
  excluded: t('Locked out', 'Заблокировано'),
  eligible: t('Eligible', 'Доступно'),
  locked: t('Not yet eligible', 'Пока недоступно'),
};

function gates(levels: readonly number[]) {
  return `${t('Kit', 'Комплект')} ${levels.join(' / ')}`;
}

const gadgetGate = `${t('Kit', 'Комплект')} ${GADGET_LEVEL}+ · `;
const singleUnlock = gadgetGate + t('Single unlock', 'Один раз');

const fieldSpecs: Partial<Record<FieldCard, string>> = {
  abrasion: gates(ABRASION_LEVELS),
  bumper: gates(GLIDE_LEVELS),
  echo: gates(ECHO_GATES),
  rust: gates(RUST_GATES),
  kickturn: gadgetGate + t('One upgrade to rank 2/2', 'Одно улучшение до ранга 2/2'),
  returnJet: singleUnlock,
  capacitor: singleUnlock + t(' · Up to 3 charges', ' · До 3 зарядов'),
  breakaway: singleUnlock,
  lastDrop: singleUnlock,
};

const fieldEffects: Partial<Record<FieldCard, string>> = {
  rotor: t(
    'The orbiting drone hits its nearest target within 4.5 m every 1.65 s. Deals 4, 6 or 8 damage by rank.',
    'Дрон кружит вокруг меха и каждые 1,65 с бьёт ближайшую цель в радиусе 4,5 м. Урон по рангам: 4, 6 или 8.',
  ),
  ring: t(
    'Hits all machines within 2.2, 2.7 or 3.2 m every 3.1 s. Deals 5, 6 or 7 damage by rank.',
    'Каждые 3,1 с бьёт все машины в радиусе 2,2, 2,7 или 3,2 м. Урон по рангам: 5, 6 или 7.',
  ),
  bearings:
    language === 'ru'
      ? `Отпусти кнопку скольжения и не рули на свежевымытой дороге. Каждый ранг снижает сопротивление при движении накатом на ${percent(COAST_REDUCTION)}. Торможение не меняется.`
      : `Release Glide and let go of steering on a freshly washed road. Coast drag drops by ${percent(COAST_REDUCTION)} per rank. Braking stays the same.`,
  rider:
    language === 'ru'
      ? `В бою на свежевымытой дороге Разворот за ${KICKTURN_COST} л пускает волну на ${decimal(WAKE_REACH)} м в обе стороны от нового курса. Волна отталкивает каждого бота один раз и останавливается у укрытий. Без урона и дополнительного расхода воды.`
      : `In combat, a ${KICKTURN_COST} L Kickturn on a freshly washed road sends a wake ${WAKE_REACH} m to each side of your new heading. It pushes each bot once and stops at cover. No damage or extra water.`,
  abrasion:
    language === 'ru'
      ? `Под давлением Игла наносит на ${ABRASION_LEVELS.map((_, i) => percent(abrasionBonus(i + 1))).join(' / ')} больше урона и игнорирует такую же долю защиты брони.`
      : `Pressurized Needle hits deal ${ABRASION_LEVELS.map((_, i) => percent(abrasionBonus(i + 1))).join(' / ')} extra damage and bypass the same share of armor reduction.`,
  rust:
    language === 'ru'
      ? `Через 0,7 с под струёй ржавчина замедляет даже боссов. Предел по рангам: ${RUST_GATES.map((_, i) => percent(rustSlow(i + 1))).join(' / ')}. На IV ранге полная коррозия оглушает на ${decimal(RUST_STUN)} с один раз, пока ржавчина не сойдёт.`
      : `After 0.7 s of spray, rust slows even bosses. Maximum slow by rank: ${RUST_GATES.map((_, i) => percent(rustSlow(i + 1))).join(' / ')}. Rank IV stuns for ${RUST_STUN} s at full rust, once until it wears off.`,
  echo: t(
    'Kill a machine within 1.8 m with a manual Pulse. Its wreck sends out a wave. Each new kill carries 65% damage onward, up to five hops. The first three stun for 0.3 s. Heavier wrecks and higher ranks send stronger waves farther.',
    'Уничтожь машину в радиусе 1,8 м ручным Импульсом. Обломки пустят волну. Каждая новая жертва передаёт дальше 65% урона, до пяти раз. Первые три волны оглушают на 0,3 с. Чем тяжелее обломки и выше ранг, тем мощнее и дальше бьёт волна.',
  ),
  capacitor: t(
    'Each bolt caught by Counterjet stores one charge, even with Return to Sender. Charges carry between waves. Chain Conductor spends one charge per shock pulse for +3 damage to every bot it zaps.',
    'Каждый снаряд, пойманный Контрструёй, даёт заряд даже с «Возвратом отправителю». Заряды сохраняются между волнами. «Проводник» тратит один заряд за импульс и наносит на 3 урона больше каждому боту, которого ударит током.',
  ),
  breakaway: t(
    'When an enemy destroys a planter, its last splash clears hostile bolts within 2.5 m.',
    'Когда враг уничтожает клумбу, последний всплеск сбивает вражеские снаряды в радиусе 2,5 м.',
  ),
  lastDrop: t(
    'Spend the last drop in combat to fire a 360° Counterjet. Damages within 3 m and shoves out to 5 m. Refill any amount to rearm.',
    'Опустоши бак в бою, чтобы выпустить Контрструю на 360°. Она наносит урон в радиусе 3 м и отталкивает на расстоянии до 5 м. Для перезарядки долей хоть немного воды.',
  ),
  grinding:
    language === 'ru'
      ? `Под давлением Игла на 50% быстрее разъедает тяжёлые машины. Когда золотая шкала заполнится, у тебя есть ${decimal(GRIND_WINDOW)} с, чтобы добить цель тараном на скорости от ${decimal(GRIND_RAM_SPEED)} м/с.`
      : `Pressurized Needle builds rust 50% faster on heavy machines. When the gold bar fills, ram at ${GRIND_RAM_SPEED} m/s or faster within ${GRIND_WINDOW} s to finish the target.`,
  surge: t(
    'An automatic Drain Bell hit sends a half-strength wave through the 3.2–5.1 m band after 0.37 s.',
    'Через 0,37 с после автоматического удара Сливного колокола проходит волна в половину силы на расстоянии 3,2–5,1 м.',
  ),
  basin:
    language === 'ru'
      ? `Ручной Импульс на миг увеличивает радиус сбора на ${decimal(PULSE_RADIUS)} м и отталкивает мокрых ботов на 50% сильнее.`
      : `Manual Pulse adds ${PULSE_RADIUS} m to pickup reach for an instant and shoves wet bots 50% harder.`,
};

function rankLabel(id: Rank, earned: number) {
  // The first Kickturn is standard equipment. Its only pick unlocks unlimited turns.
  return `${t('Rank', 'Ранг')} ${earned + Number(id === 'kickturn')}/${rankLimit[id]}`;
}

function offerKind(id: FieldCard, kit: Game['survivors']) {
  if (id in rankLimit) {
    const rank = id as Rank;
    return rankLabel(rank, kit.rank[rank] + 1).toUpperCase();
  }
  if (id in recipes) return t('EVOLUTION', 'ЭВОЛЮЦИЯ');
  if (isGearCard(id)) {
    const limit = gearMaxRank(id);
    if (limit === 1) return t('GADGET', 'ГАДЖЕТ');
    return `${t('RANK', 'РАНГ')} ${kit.cardRank(id) + 1}/${limit}`;
  }
  return id === 'returnJet' || id === 'breakaway' || id === 'capacitor' || id === 'lastDrop'
    ? t('GADGET', 'ГАДЖЕТ')
    : t('SUPPLY', 'ПРИПАС');
}

function offerEffect(id: FieldCard, kit: Game['survivors']) {
  if (id === 'abrasion') {
    const bonus = percent(abrasionBonus(kit.rank.abrasion + 1));
    return language === 'ru'
      ? `Под давлением Игла наносит на ${bonus} больше урона и игнорирует ${bonus} защиты брони.`
      : `Pressurized Needle hits deal +${bonus} damage and bypass ${bonus} of armor reduction.`;
  }
  if (id === 'bearings') {
    const reduction = percent((kit.rank.bearings + 1) * COAST_REDUCTION);
    return language === 'ru'
      ? `Отпусти кнопку скольжения и не рули на свежевымытой дороге. Сопротивление при движении накатом снизится на ${reduction}.`
      : `Release Glide and steering on a freshly washed road for ${reduction} less coast drag.`;
  }
  if (id === 'grinding') return fieldEffects.grinding!;
  if (id !== 'rust' || !kit.rank.rust) return KIT[id][1];
  if (kit.rank.rust + 1 === RUST_GATES.length)
    return language === 'ru'
      ? `При полной коррозии бот оглушён на ${decimal(RUST_STUN)} с. Повторно сработает, когда ржавчина сойдёт.`
      : `Full corrosion stuns a bot for ${RUST_STUN} s, once until the rust wears off.`;
  const slow = percent(rustSlow(kit.rank.rust + 1));
  return language === 'ru'
    ? `Держи цель под струёй, чтобы замедлить её до ${slow}. Действует даже на боссов.`
    : `Sustained hose spray slows movement by up to ${slow}, even on bosses.`;
}

export function fieldOffer(id: FieldCard, kit: Game['survivors']) {
  return { name: KIT[id][0], kind: offerKind(id, kit), effect: offerEffect(id, kit) };
}

function field(id: FieldCard): Entry {
  const [name, description] = KIT[id];
  const effect = fieldEffects[id] ?? description;
  const key = `field:${id}` as const;
  if (!(id in recipes)) {
    if (isGearCard(id)) {
      const limit = gearMaxRank(id);
      const kind = limit === 1 ? t('Gadget', 'Гаджет') : t(`${limit} ranks`, `Рангов: ${limit}`);
      return { key, name, effect, spec: `${t('Kit', 'Комплект')} ${GEAR_LEVEL}+ · ${kind}` };
    }
    const spec =
      fieldSpecs[id] ??
      (id in rankLimit
        ? language === 'ru'
          ? `Полевой комплект · Рангов: ${rankLimit[id as Rank]}`
          : `Field kit · ${rankLimit[id as Rank]} ranks`
        : t('Supply · Immediate use', 'Припас · Сразу в дело'));
    return { key, name, effect, spec };
  }

  const recipe = id as Evolution;
  const requirements = recipes[recipe]
    .map(([id, minimum]) => `${KIT[id][0]} ${'I'.repeat(minimum)}`)
    .join(' + ');
  const spec = requirements + t(' or higher', ' или выше');
  const forks = siblings(recipe).map((other) => KIT[other][0]);
  const exclusion = forks.length
    ? t(`Locks out ${forks.join(', ')}.`, `Блокирует «${forks.join('», «')}».`)
    : t('No exclusions.', 'Ничего не блокирует.');
  return { key, name, effect: `${effect} ${exclusion}`, spec, recipe };
}

const upgradeEffects: Partial<Record<UpgradeId, string>> = {
  reserve: t(
    'Carry one extra emergency bottle per rank. Capacity rises from five to eight bottles.',
    'Каждый ранг даёт место для одной запасной бутылки. Вместимость растёт с пяти до восьми бутылок.',
  ),
  width: t(
    'Increase the stream’s starting width by 20% and its flare by 25% per rank.',
    'Каждый ранг расширяет струю у насадки на 20% и увеличивает угол разброса на 25%.',
  ),
  force: t(
    'Increase hose, Pulse and Counterjet damage and knockback by 19% per rank.',
    'Каждый ранг усиливает урон и отталкивание от струи, Импульса и Контрструи на 19%.',
  ),
  helper: t(
    'Reduce the wait between Coolcode’s grants by one wave per rank, down to one wave.',
    'Каждый ранг сокращает ожидание помощи Coolcode на одну волну. Минимум — одна волна.',
  ),
  permit: t(
    'Pay 4 CP instead of 10 CP for your next property or field repair. Does not cover the mech.',
    'Заплати 4 ГО вместо 10 за следующий ремонт здания или оборонительного сооружения. Не действует на меха.',
  ),
  sprinkler: t(
    'Sprinklers add a 5-damage pulse at full pressure every 9, 7 or 5 seconds by rank.',
    'При полном давлении поливатели выпускают импульс с уроном 5 каждые 9, 7 или 5 секунд в зависимости от ранга.',
  ),
};

function upgrade(id: UpgradeId): Entry {
  const { name, description } = UPGRADES[id];
  return {
    key: `upgrade:${id}`,
    name,
    effect: upgradeEffects[id] ?? description,
    spec: t('Wave reward · 3 ranks', 'Награда за волну · 3 ранга'),
  };
}

const actions: Record<Action, [string, string, string]> = {
  'action:spray': [
    t('Spray', 'Струя'),
    t(
      'Hold to wash streets and soak the first bot in each jet. Droplets fly up to 8 tiles and soak up to three other bots without damage. An empty tank gives 24% power at 57% reach and no splashes.',
      'Удерживай, чтобы мыть улицы и мочить первого бота на пути каждой струи. Брызги летят на 8 клеток и мочат до трёх других ботов без урона. С пустым баком остаётся 24% мощности и 57% дальности, брызг нет.',
    ),
    t('Base flow 9 L/s · +15% from wave 3', 'Расход 9 л/с · +15% с волны 3'),
  ],
  'action:counterjet': [
    t('Counterjet', 'Контрструя'),
    t(
      'Press once to fire. While gliding, aim ahead to brake, behind to accelerate or sideways to turn. Recoil ends a dash. The core deals damage and the fan shoves. Guard up to three bolts for 0.2 s. Parry within 1.5 m in the first 80 ms to cut Pulse recharge by 0.5 s once.',
      'Нажми один раз для выстрела. В скольжении целься вперёд, чтобы затормозить, назад, чтобы ускориться, или вбок, чтобы повернуть. Отдача прерывает рывок. Центр струи наносит урон, веер отталкивает. За 0,2 с можно отбить до трёх снарядов. Парируй в радиусе 1,5 м за первые 80 мс, чтобы один раз сократить перезарядку Импульса на 0,5 с.',
    ),
    language === 'ru'
      ? `${decimal(BURST_LITERS)} л · Перезарядка ${decimal(BURST_COOLDOWN)} с · Центр ${decimal(JET_CORE)} м · Веер ${decimal(JET_RANGE)} м`
      : `${BURST_LITERS} L · ${BURST_COOLDOWN} s cooldown · ${JET_CORE} m core · ${JET_RANGE} m fan`,
  ],
  'action:pulse': [
    t('Pulse', 'Импульс'),
    t(
      'Press Space or tap Pulse to wash the ground and blast nearby machines outward. The blast hits hardest up close. The nearest visible sprinkler in relay range fires on its next 0.2 s tick. A mint line shows the link in prep.',
      'Нажми пробел или «Импульс», чтобы вымыть землю и отбросить машины вокруг. Вблизи удар сильнее. Ближайший видимый поливатель в радиусе связи сработает на следующем такте (каждые 0,2 с). При подготовке связь видна по мятной линии.',
    ),
    language === 'ru'
      ? `${decimal(PULSE_LITERS)} л · Перезарядка ${decimal(PULSE_SECONDS)} с · Удар ${decimal(PULSE_RADIUS)} м · Связь ${decimal(RELAY_RADIUS)} м`
      : `${PULSE_LITERS} L · ${PULSE_SECONDS} s recharge · ${PULSE_RADIUS} m blast · ${RELAY_RADIUS} m relay`,
  ],
  'action:glide': [
    t('Glide', 'Скольжение'),
    t(
      'Hold Shift — or push the movement stick past its outer ring on touch — to accelerate. Release or ease the stick back to coast, or steer back to brake. Wash a clear road for faster, cheaper Glide and wider turns.',
      'Удерживай Shift или веди стик движения дальше за внешнее кольцо, чтобы разогнаться. Отпусти или ослабь стик, чтобы ехать накатом, либо направь меха назад, чтобы затормозить. Вымой дорогу: скорость вырастет, расход воды снизится, а повороты станут шире.',
    ),
    language === 'ru'
      ? `На сухой дороге: ${decimal(GLIDE_MAX_SPEED)} м/с · ${decimal(GLIDE_DRAIN)} л/с · На мокрой: ${decimal(SLIPSTREAM_SPEED)} м/с · ${decimal(SLIPSTREAM_DRAIN, 1)} л/с`
      : `${GLIDE_MAX_SPEED} m/s · ${GLIDE_DRAIN} L/s dry · ${SLIPSTREAM_SPEED} m/s · ${SLIPSTREAM_DRAIN.toFixed(1)} L/s wet`,
  ],
  'action:dash': [
    t('Chain Dash', 'Серия рывков'),
    language === 'ru'
      ? `В бою разгонись в скольжении до ${decimal(DASH_MIN_SPEED)} м/с или быстрее. Дважды нажми клавишу движения для рывка в эту сторону или дважды коснись зоны левого стика в скольжении — рывок пойдёт по направлению скольжения. Работает и накатом. Если первым рывком протаранишь и уничтожишь лёгкого бота, можешь сделать ещё один рывок за то же скольжение. Стены и тяжёлые боты прерывают серию.`
      : `In combat, glide at ${DASH_MIN_SPEED} m/s or faster. Double-tap a movement key to dash in that direction, or double-tap the movement stick while sliding on touch to dash in your slide direction. Both work while coasting. If your first dash destroys a light bot by ramming it, dash once more during the same glide. Walls and heavies break the chain.`,
    language === 'ru'
      ? `По ${decimal(DASH_COST)} л · ${decimal(DASH_SPEED)} м/с на ${decimal(DASH_SECONDS)} с · Перезарядка ${decimal(DASH_COOLDOWN)} с`
      : `${DASH_COST} L each · ${DASH_SPEED} m/s for ${DASH_SECONDS} s · ${DASH_COOLDOWN} s cooldown`,
  ],
  'action:dodge': [
    t('Perfect Dodge', 'Идеальное уклонение'),
    t(
      'Glide, then double-tap a movement key (or double-tap the movement stick while sliding) to slip past an incoming bolt. The first near miss in the opening 0.12 s cuts the current Pulse recharge by 0.5 s instead of 0.25 s. Direct hits still hurt.',
      'В скольжении дважды нажми клавишу движения (или дважды коснись зоны левого стика), чтобы проскочить рядом со снарядом. Первый близкий пролёт за начальные 0,12 с сокращает текущую перезарядку Импульса на 0,5 с вместо 0,25 с. Прямые попадания всё ещё наносят урон.',
    ),
    t(
      'Once per dash · Near misses, dodges and parries share a 1 s limit per Pulse recharge',
      'Раз за рывок · Близкие пролёты, уклонения и парирования вместе дают до 1 с за перезарядку Импульса',
    ),
  ],
  'action:kickturn': [
    t('Kickturn', 'Разворот'),
    t(
      'At 8 m/s or faster, release Glide (Shift, or ease the touch stick back inside its ring) and steer back within 150 ms. Carry 80% of your speed into the turn.',
      'На скорости от 8 м/с отпусти скольжение (Shift или ослабь сенсорный стик обратно внутрь кольца) и направь меха назад за 150 мс. Сохранишь 80% скорости.',
    ),
    language === 'ru'
      ? `${decimal(KICKTURN_COST)} л · Раз за скольжение, после улучшения — без ограничений`
      : `${KICKTURN_COST} L · Once per glide, unlimited after upgrading`,
  ],
  'action:ram': [
    t('Ram', 'Таран'),
    t(
      'Glide into bots to shove them. Fast rams deal damage and stagger heavies. A hard ram, Counterjet or manual Pulse can launch a light bot at 6 m/s or more for up to 0.22 s. Each light collision deals 8 to both bots and transfers 60% of the head-on speed. Two collisions max. Against a heavy, inspector or solid obstacle, only the launched bot takes 12.',
      'Врезайся в ботов в скольжении, чтобы их оттолкнуть. Быстрый таран наносит урон и ошеломляет тяжёлых ботов. Сильный таран, Контрструя или ручной Импульс могут отбросить лёгкого бота со скоростью от 6 м/с на срок до 0,22 с. При столкновении с другим лёгким ботом оба получают 8 урона, а второму передаётся 60% скорости по линии удара. Максимум два столкновения. При ударе о тяжёлого бота, инспектора или препятствие только отброшенный бот получает 12 урона.',
    ),
    language === 'ru'
      ? `Свыше ${decimal(GLIDE_RAM_SPEED)} м/с · 0,5 с между ударами по одной машине · Потеря скорости: 1,25 м/с на лёгких, 3 м/с на тяжёлых`
      : `Above ${GLIDE_RAM_SPEED} m/s · 0.5 s between rams on the same machine · Speed lost: 1.25 m/s on lights, 3 m/s on heavies`,
  ],
  'action:graze': [
    t('Near Miss', 'Близкий пролёт'),
    t(
      'Glide just past an incoming bolt without getting hit to shorten the current Pulse recharge.',
      'Проскользни вплотную к снаряду, не задев его, чтобы сократить текущую перезарядку Импульса.',
    ),
    t(
      '0.25 s per bolt · Up to 1 s per Pulse recharge, shared with dodges and parries',
      '0,25 с за снаряд · Вместе с уклонениями и парированиями до 1 с за перезарядку Импульса',
    ),
  ],
  'action:swap': [
    t('Swap nozzle', 'Смена насадки'),
    t(
      'Sweep a group with Street Fan. Press Q or tap the nozzle to swap to Chain Conductor. Movement charges its capacitor; hold the trigger to arc to every bot near the target. Change your pair at the Fitting Bench during prep.',
      'Намочи группу «Веером». Нажми Q или коснись насадки, чтобы взять «Проводник». Движение заряжает его конденсатор; удерживай спуск, чтобы разряд бил по всем ближайшим ботам. Сменить пару можно в Мастерской при подготовке.',
    ),
    t('Two slots · No water cost', 'Два слота · Без расхода воды'),
  ],
  'action:use': [
    t('Use', 'Использовать'),
    t(
      'Talk to Coolcode or collect fragrance. During prep, repair a nearby standing property or field work for up to 65 HP.',
      'Поговори с Coolcode или забери духи. При подготовке можно восстановить до 65 ед. прочности ближайшему уцелевшему зданию или оборонительному сооружению.',
    ),
    t('Repair 10 CP · 4 CP with a permit', 'Ремонт 10 ГО · С разрешением 4 ГО'),
  ],
  'action:refill': [
    t('Auto-refill', 'Автозаправка'),
    t(
      'Stay at the same working tap. Stop spraying, using abilities and gliding. Flow doubles over 2 s once you stop coasting.',
      'Оставайся у одного работающего крана. Не стреляй, не применяй способности и не скользи. Когда перестанешь катиться, за 2 с напор удвоится.',
    ),
    t('Within 1.85 m · 48–96 L/s before upgrades', 'В радиусе 1,85 м · 48–96 л/с без улучшений'),
  ],
  'action:reserve': [
    t('Emergency tank', 'Запасной бак'),
    language === 'ru'
      ? `Купи при подготовке. Нажми R или «+40 л», чтобы долить до ${EMERGENCY_TANK.liters} л. При полном баке бутылка не тратится.`
      : `Buy in prep. Press R or tap +40 L to restore up to ${EMERGENCY_TANK.liters} L. No bottle is spent when the gauge reads full.`,
    language === 'ru'
      ? `По ${EMERGENCY_TANK.price} ГО · Запас: ${EMERGENCY_TANK.limit}–${EMERGENCY_TANK.limit + 3} с улучшением «${UPGRADES.reserve.name}»`
      : `${EMERGENCY_TANK.price} CP each · Carry ${EMERGENCY_TANK.limit}–${EMERGENCY_TANK.limit + 3} with Reserve Rack`,
  ],
  'action:repair': [
    t('Mech repair', 'Ремонт меха'),
    language === 'ru'
      ? `Восстанови до ${MECH_REPAIR.health} ед. прочности при подготовке или между волнами. Здания не ремонтирует.`
      : `Restore up to ${MECH_REPAIR.health} HP during prep or between waves. Does not repair properties.`,
    language === 'ru'
      ? `${MECH_REPAIR.price} ГО · Максимальная прочность: ${MECH_REPAIR.maxHealth} ед.`
      : `${MECH_REPAIR.price} CP · ${MECH_REPAIR.maxHealth} HP maximum`,
  ],
  'action:impeller': [
    t('Salvaged Impeller', 'Трофейная крыльчатка'),
    t(
      'Recover the part from the first heavy wreck, excluding escorts and replicas. At the Bench in prep, install either Booster Pump or Ram Clutch for the rest of the shift.',
      'Забери деталь из обломков первой тяжёлой машины. Эскорт и копии не в счёт. При подготовке в Мастерской установи Усиленный насос или Таранную муфту до конца смены.',
    ),
    t('Wave 7+ · One part per shift', 'Волна 7+ · Одна деталь за смену'),
  ],
  'action:pump': [
    t('Booster Pump', 'Усиленный насос'),
    t(
      'Reach full refill speed 40% sooner at any tap. Maximum flow stays the same. Locks out Ram Clutch.',
      'У любого крана заправка выходит на полную скорость на 40% быстрее. Максимальный напор не меняется. Блокирует Таранную муфту.',
    ),
    t(
      'Salvaged Impeller · Full flow in 1.2 s instead of 2 s',
      'Трофейная крыльчатка · Полный напор за 1,2 с вместо 2 с',
    ),
  ],
  'action:clutch': [
    t('Ram Clutch', 'Таранная муфта'),
    t(
      'Halve the speed lost on the first heavy ram of each continuous glide. Works with Momentum Plow. Locks out Booster Pump.',
      'При первом таране тяжёлого бота за непрерывное скольжение теряешь вдвое меньше скорости. Совместима с Инерционным отвалом. Блокирует Усиленный насос.',
    ),
    t(
      'Salvaged Impeller · Lose 1.5 m/s instead of 3 m/s before upgrades',
      'Трофейная крыльчатка · Потеря 1,5 м/с вместо 3 м/с без улучшений',
    ),
  ],
  'action:salvage': [
    t('Salvage', 'Лом'),
    t(
      'Move within 2.2 m to draw in salvage. Press F or tap the yellow triangle to spend a queued pick. Later saves the same three cards.',
      'Подойди на 2,2 м, чтобы притянуть лом. Нажми F или коснись жёлтого треугольника, чтобы выбрать накопленное улучшение. Кнопка «Позже» сохранит те же три карты.',
    ),
    t(
      'First pick at 8 XP · One redraw per wave',
      'Первый выбор за 8 ед. опыта · Одна замена карт за волну',
    ),
  ],
  'action:magnet': [
    t('Magnet pickup', 'Магнит'),
    t(
      'Collect to pull every loose pickup across the district to your mech.',
      'Подбери магнит, чтобы притянуть к меху все предметы, лежащие в районе.',
    ),
    t(
      'Every 17th defeat unless a boss drops a cache',
      'За каждого 17-го врага, если с босса не выпал тайник',
    ),
  ],
  'action:cache': [
    t('Boss cache', 'Тайник босса'),
    t(
      'Collect the cache from a defeated boss to draw in every loose pickup and earn bonus salvage.',
      'Забери тайник побеждённого босса, чтобы притянуть все разбросанные предметы и получить дополнительный лом.',
    ),
    t('12 XP · Boss waves 3, 6 and 10', '12 ед. опыта · Волны с боссами: 3, 6 и 10'),
  ],
  'action:fragrance': [
    t('Claude Code Fragrance', 'Духи Claude Code'),
    t(
      'Use near Coolcode to collect 9 civic points. Unclaimed bottles stay behind when you change districts.',
      'Нажми «Использовать» рядом с Coolcode и получи 9 городских очков. Если сменишь район, несобранные флаконы останутся там.',
    ),
    t('+9 CP · Appears on waves 2, 5 and 8', '+9 ГО · Появляются на волнах 2, 5 и 8'),
  ],
  'action:clanker': [
    t('Ask Coolcode', 'Спросить Coolcode'),
    t(
      'Find Coolcode south of the west tap for local advice and 5 CP on your first visit. Later grants upgrade refill, recycling or sprinklers.',
      'Найди Coolcode к югу от западного крана. При первой встрече получишь местный совет и 5 ГО. Затем Coolcode улучшает заправку, переработку или поливатели.',
    ),
    t(
      'Four grants per shift · Four waves apart before upgrades',
      'Помощь четыре раза за смену · Без улучшений — раз в четыре волны',
    ),
  ],
};

function build(id: BuildKind): Entry {
  const { name, cost, hp, description } = BUILD[id];
  const details = {
    planter: t('Cleans within 1.3 m.', 'Моет в радиусе 1,3 м.'),
    barrier: t('Takes 34% less melee damage.', 'Получает на 34% меньше урона в ближнем бою.'),
    sprinkler:
      language === 'ru'
        ? `До 6,5 урона/с в радиусе 2,45 м. Импульс запускает ближайший видимый поливатель в радиусе ${decimal(RELAY_RADIUS)} м. Урон в зонах пересечения и при одновременных срабатываниях не суммируется.`
        : `Up to 6.5 damage/s within 2.45 m. Pulse triggers the nearest visible head within ${RELAY_RADIUS} m. Overlap and simultaneous injections don’t stack.`,
    tap: t(
      'Stay within 1.85 m and finish coasting to refill.',
      'Остановись в радиусе 1,85 м для заправки.',
    ),
    cabinet: t(
      'Wet the box and each tile along the route to at least 25%. Current travels up to 3 steps through open, unclaimed tiles, never diagonally. It hits up to 3 ground bots, nearest by path first, for 8 damage each before armor. Simultaneous hits don’t stack. Recharges in 2 s after a hit.',
      'Намочи щиток и каждую клетку пути хотя бы на 25%. Ток проходит до трёх шагов по открытым незанятым клеткам, без диагоналей. Бьёт до трёх наземных ботов по 8 урона до вычета брони, начиная с ближайшего по пути. Одновременные удары не суммируются. Перезарядка после удара — 2 с.',
    ),
  };
  return {
    key: `build:${id}`,
    name,
    effect: `${description} ${details[id]}`,
    spec:
      language === 'ru'
        ? `Подготовка · ${cost} ГО · Базовая прочность: ${hp} ед.`
        : `Prep · ${cost} CP · ${hp} base HP`,
  };
}

function properties(district: District): Entry[] {
  const sites =
    district === 'exchange' || district === 'spillway'
      ? [t('Southwest', 'Юго-запад'), t('Southeast', 'Юго-восток'), t('North', 'Север')]
      : [
          t('Northwest', 'Северо-запад'),
          t('Northeast', 'Северо-восток'),
          district === 'lockworks' ? t('Center', 'Центр') : t('Central plaza', 'Центральная площадь'),
        ];
  return ([0, 1, 2] as const).map((index) => ({
    key: `objective:${district}:${index}`,
    name: objectiveNames[district][index],
    effect: t(
      'Repair during prep for up to 65 HP. At 55% health or less, a Developer can turn this property into a construction site.',
      'При подготовке можно восстановить до 65 ед. прочности. Если осталось 55% или меньше, застройщик может превратить здание в стройплощадку.',
    ),
    spec:
      language === 'ru'
        ? `${DISTRICTS[district].site} · ${sites[index]} · Прочность: ${index === 2 ? 170 : 150} ед.`
        : `${DISTRICTS[district].site} · ${sites[index]} · ${index === 2 ? 170 : 150} HP`,
  }));
}

const machineNames: Record<Exclude<EnemyKind, MachineId>, string> = {
  courier: t('Courier', 'Курьер'),
  clerk: t('Clerk', 'Клерк'),
  sludge: t('Sludge Hauler', 'Жижевоз'),
  dozer: t('Dozer', 'Бульдозер'),
  inspector: t('Inspector', 'Инспектор'),
  drone: t('Drone', 'Дрон'),
  replicator: t('Replicator', 'Репликатор'),
  developer: t('Developer', 'Застройщик'),
  permit: t('Permit Office', 'Бюро разрешений'),
  fund: t('Property Fund', 'Фонд недвижимости'),
  market: t('Housing Market', 'Рынок жилья'),
};

const attacks = {
  courier: t(
    'The red pennant marks a fast pursuer. It chases 1.5 m farther than other machines before closing for a strike.',
    'Быстрого преследователя выдаёт красный вымпел. Перед атакой преследует цель на 1,5 м дальше других машин.',
  ),
  clerk: t(
    'Closes in on a property to file a claim. Draw it away or soak it before the melee ring closes.',
    'Подбирается к зданию, чтобы заявить на него права. Отвлеки его или облей, пока не сомкнулось кольцо атаки.',
  ),
  sludge: t(
    'Fouls pavement and fires a continuous flame after a 0.65 s windup. Sidestep or spray into the flame with a pressurized hose to push it back.',
    'Пачкает дорогу и после подготовки длиной 0,65 с выпускает непрерывную струю огня. Шагни в сторону или направь струю воды под давлением прямо в огонь, чтобы оттеснить пламя.',
  ),
  dozer: t(
    'Sidestep when the lanes turn solid. A Clerk, Courier or Sludge Hauler in the way takes the shot. Three lanes become five at wave 6. Melee deals 2.25× damage to field works.',
    'Шагни в сторону, когда полосы станут сплошными. Клерк, курьер или жижевоз на пути примет удар на себя. С волны 6 полос станет пять вместо трёх. В ближнем бою наносит оборонительным сооружениям в 2,25 раза больше урона.',
  ),
  inspector: t(
    'Seeks unattended taps and sprinklers. A single strike destroys any field work except a barricade.',
    'Ищет незащищённые краны и поливатели. Одним ударом сносит любое оборонительное сооружение, кроме баррикады.',
  ),
  drone: t(
    'Flies over walls. Leave the marked circle before it drops sludge onto the street.',
    'Перелетает через стены. Выйди из отмеченного круга, пока дрон не сбросил жижу на улицу.',
  ),
  replicator: t(
    'Prints up to three Clerks, seven seconds apart. Dodge between the seven spokes of its volley.',
    'Печатает до трёх клерков с интервалом в семь секунд. Уворачивайся в промежутках между семью лучами залпа.',
  ),
  developer: t(
    'Condemns a property at 55% HP or less. Repair before combat and dodge its single bolt.',
    'Приговаривает здание к сносу, если осталось не больше 55% прочности. Почини здание до боя и уклоняйся от одиночных снарядов.',
  ),
};

function machine(id: EnemyKind): Entry {
  if (isExpansionId(id)) {
    const role = id[0] === 'A' ? t('Attacker', 'Атака') : t('Support', 'Поддержка');
    const hp = UNITS[id].hp;
    return {
      key: `enemy:${id}`,
      name: entries[id].label,
      effect: entries[id].description,
      spec: t(`${role} · ${hp} base HP`, `${role} · Базовая прочность: ${hp} ед.`),
    };
  }
  const impact = IMPACTS[id];
  const footprint = impact
    ? language === 'ru'
      ? ` · Радиус ${decimal(impact.radius)} м · Замах ${decimal(impact.windup)} с`
      : ` · ${impact.radius} m radius · ${impact.windup} s windup`
    : '';
  return {
    key: `enemy:${id}`,
    name: machineNames[id],
    effect: id in attacks ? attacks[id as keyof typeof attacks] : BOSS_TACTICS[id]!,
    spec:
      language === 'ru'
        ? `Базовая прочность: ${UNITS[id].hp} ед.${footprint}`
        : `${UNITS[id].hp} base HP${footprint}`,
  };
}

const transports: Record<Transport, Omit<Entry, 'key'>> = {
  ship: {
    name: t('Landing ship', 'Десантный корабль'),
    spec: t('Island · All eight bearings', 'Остров · Все восемь направлений'),
    effect: t(
      'The ship lowers its ramp and unloads up to three bots at a time. If the pier stays blocked, the remaining cargo can divert to another pier.',
      'Корабль опускает трап и высаживает до трёх ботов за раз. Если причал остаётся заблокированным, оставшийся десант может отправиться к другому причалу.',
    ),
  },
  carrier: {
    name: t('Cargo carrier', 'Грузовой вертолёт'),
    spec: t('Canyon · N, E, S, W', 'Каньон · С, В, Ю, З'),
    effect: t(
      'Twin rotors carry a pallet to a striped staging pad. Bots walk off after the hoist lowers them. A red circle marks a separate drop that targets your mech.',
      'Два винта несут поддон на полосатую площадку. Лебёдка опускает груз, и боты сходят с поддона. Красный круг отмечает отдельный сброс прямо на меха.',
    ),
  },
  catapult: {
    name: t('Catapult pod', 'Капсула катапульты'),
    spec: t('Canyon · NE, SE, SW, NW', 'Каньон · СВ, ЮВ, ЮЗ, СЗ'),
    effect: t(
      'A launcher fires a pod across the canyon. Touchdown deals no damage. The pod opens on the striped pad and waits until its bots unload or divert to a clear pad.',
      'Катапульта забрасывает капсулу через каньон. Приземление не наносит урона. Капсула раскрывается на полосатой площадке и ждёт, пока боты выйдут или переместятся на свободную площадку.',
    ),
  },
};

const nozzleEntries = CASUAL_NOZZLE_ORDER.map(nozzle);
const modifiers = keys(MUTATORS)
  .filter((id) => CASUAL_NOZZLE_ORDER.some((nozzle) => compatible(nozzle, id) === id))
  .map((id) => ({ id, item: modifier(id) }));

const groups: Group[] = [
  {
    id: 'fittings',
    name: t('Fittings', 'Насадки'),
    entries: [...nozzleEntries, ...modifiers.map(({ item }) => item)],
  },
  {
    id: 'gear',
    name: t('Gear', 'Улучшения'),
    entries: [...keys(KIT).map(field), ...keys(UPGRADES).map(upgrade)],
  },
  {
    id: 'abilities',
    name: t('Abilities', 'Способности'),
    entries: keys(actions).map((key) => {
      const [name, effect, spec] = actions[key];
      return { key, name, effect, spec };
    }),
  },
  { id: 'field-works', name: t('Field works', 'Оборона'), entries: keys(BUILD).map(build) },
  { id: 'properties', name: t('Properties', 'Здания'), entries: keys(DISTRICTS).flatMap(properties) },
  {
    id: 'machines',
    name: t('Machines', 'Машины'),
    entries: [
      ...keys(UNITS).map(machine),
      {
        key: 'enemy:roller',
        name: t('Road Roller', 'Дорожный каток'),
        spec:
          language === 'ru'
            ? `Бульдозер · Базовая прочность: ${UNITS.dozer.hp} ед. · Волны 4, 7, 9`
            : `Dozer · ${UNITS.dozer.hp} base HP · Waves 4, 7, 9`,
        effect: t(
          'The striped drum locks a lane for 0.75 s. Sidestep to send it up to 8 m through light bots for 16 damage each. It stops on you for 16 damage. A wall or heavy bot costs it 20 HP and stuns it for 0.8 s.',
          'Полосатый валец целится вдоль полосы 0,75 с. Шагни в сторону, и каток проедет до 8 м сквозь лёгких ботов, нанося каждому 16 урона. Врезавшись в меха, он остановится и нанесёт 16 урона. При ударе о стену или тяжёлого бота каток теряет 20 ед. прочности и оглушается на 0,8 с.',
        ),
      },
      ...keys(transports).map((id): Entry => ({ key: `transport:${id}`, ...transports[id] })),
    ],
  },
];

const equipped = t('Equipped', 'Установлено');
const charges = (count: number) => `${count}/3 ${t('charges', 'заряда')}`;

function inventory(game: Game, pair: NozzlePair): Inventory {
  const items: Inventory = new Map();
  const kit = game.survivors;
  for (const id of keys(kit.rank)) {
    if (!kit.rank[id]) continue;
    items.set(`field:${id}`, rankLabel(id, kit.rank[id]));
  }
  for (const id of evolutions) {
    if (kit.cardRank(id)) items.set(`field:${id}`, t('Evolved', 'Эволюция'));
  }
  for (const id of keys(kit.gear)) {
    const rank = kit.cardRank(id);
    if (!rank || id in recipes) continue;
    const limit = gearMaxRank(id);
    items.set(`field:${id}`, limit === 1 ? equipped : `${t('Rank', 'Ранг')} ${rank}/${limit}`);
  }
  if (kit.returnJet) items.set('field:returnJet', equipped);
  if (kit.capacitor) items.set('field:capacitor', `${equipped} · ${charges(kit.capacitorCharge)}`);
  if (kit.breakaway) items.set('field:breakaway', equipped);
  if (kit.lastDrop) items.set('field:lastDrop', equipped);
  if (kit.impeller === 'carried') items.set('action:impeller', t('Recovered', 'Подобрано'));
  if (kit.impeller === 'clutch' || kit.impeller === 'pump') {
    items.set(`action:${kit.impeller}`, t('Installed', 'Установлено'));
  }
  for (const id of keys(game.levels)) {
    if (game.levels[id]) items.set(`upgrade:${id}`, `${t('Rank', 'Ранг')} ${game.levels[id]}/3`);
  }

  items.set(
    `nozzle:${game.player.nozzle}`,
    `${t('Active', 'Активна')} · ${MUTATORS[game.player.mutator].label}`,
  );
  items.set(`mutator:${game.player.mutator}`, t('Active', 'Активен'));
  const standby = pair.active === 0 ? 1 : 0;
  const fitting = pair.slots[standby];
  const mod = pair.mutators[standby];
  items.set(`nozzle:${fitting}`, `${t('Standby', 'В запасе')} · ${MUTATORS[mod].label}`);
  items.set(
    `mutator:${mod}`,
    mod === game.player.mutator ? t('Both slots', 'Оба слота') : t('Standby', 'В запасе'),
  );

  items.set(
    'action:reserve',
    `${game.emergencyTanks}/${game.emergencyTankLimit} ${t('in reserve', 'в запасе')}`,
  );
  for (const id of keys(BUILD)) {
    let count = 0;
    for (const item of game.deployables) if (item.kind === id && item.hp > 0) count++;
    if (count) items.set(`build:${id}`, language === 'ru' ? `На карте: ${count}` : `${count} placed`);
  }
  return items;
}

function fieldProgress(item: Entry, game: Game | null) {
  if (!game) return '';
  const kit = game.survivors;
  const part = kit.impeller;
  if (item.key === 'field:capacitor' && !kit.capacitor)
    return kit.level >= GADGET_LEVEL ? recipeLabels.eligible : recipeLabels.locked;
  if (item.key === 'nozzle:conductor' && kit.capacitor)
    return `${KIT.capacitor[0]} · ${charges(kit.capacitorCharge)}`;
  if (item.key === 'field:kickturn' && !kit.rank.kickturn)
    return `${rankLabel('kickturn', 0)} · ${t('One turn per glide', 'Один разворот за скольжение')}`;
  if (item.key === 'field:bearings' && kit.rank.bearings)
    return language === 'ru'
      ? `Сопротивление накатом на мокрой дороге ниже на ${percent(kit.rank.bearings * COAST_REDUCTION)}`
      : `${percent(kit.rank.bearings * COAST_REDUCTION)} less coast drag on wet roads`;
  if (item.key === 'action:impeller' && part === 'ground') return t('On the street', 'На улице');
  if (part === 'pump' || part === 'clutch') {
    if (item.key === 'action:impeller') {
      const name = actions[`action:${part}`][0];
      return language === 'ru' ? `Установлено: ${name}` : `${name} installed`;
    }
    if (item.key === (part === 'pump' ? 'action:clutch' : 'action:pump')) return recipeLabels.excluded;
  }
  if (!item.recipe) return '';

  const status = recipeLabels[recipeStatus(kit, item.recipe)];
  const progress = recipes[item.recipe]
    .map(([id, minimum]) => `${KIT[id][0]} ${kit.cardRank(id)}/${minimum}`)
    .join(' · ');
  return `${status ? `${status} · ` : ''}${t('Wave', 'Волна')} ${game.wave} · ${progress}`;
}

function control(label: string) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  return button;
}

function selector(label: string, className: string) {
  const row = document.createElement('div');
  row.className = className;
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', label);
  row.addEventListener('keydown', (event) => {
    if (!(event.target instanceof HTMLButtonElement)) return;
    const line = event.target.closest('tr');
    if (line) {
      navigateFittings(event, line, event.target);
      return;
    }
    const buttons = row.children;
    const index = Array.prototype.indexOf.call(buttons, event.target);
    const last = buttons.length - 1;
    const next: Record<string, number> = {
      ArrowRight: index + 1,
      ArrowLeft: index - 1,
      ArrowDown: index + 1,
      ArrowUp: index - 1,
      Home: 0,
      End: last,
    };
    if (!Object.hasOwn(next, event.key)) return;
    event.preventDefault();
    const target = buttons[Math.max(0, Math.min(last, next[event.key]))] as HTMLButtonElement;
    target.focus({ preventScroll: true });
    if (!target.matches('[aria-pressed=true]')) target.click();
  });
  return row;
}

function navigateFittings(event: KeyboardEvent, line: HTMLTableRowElement, button: HTMLButtonElement) {
  const cells = line.querySelectorAll('button');
  const column = Array.prototype.indexOf.call(cells, button);
  let target: HTMLButtonElement | undefined;
  switch (event.key) {
    case 'ArrowLeft':
    case 'ArrowRight':
      target = cells[column + (event.key === 'ArrowLeft' ? -1 : 1)];
      break;
    case 'ArrowUp':
    case 'ArrowDown': {
      const next = event.key === 'ArrowUp' ? line.previousElementSibling : line.nextElementSibling;
      const choices = next?.querySelectorAll('button');
      if (choices) target = choices[Math.min(column, choices.length - 1)];
      break;
    }
    case 'Home':
    case 'End':
      target = cells[event.key === 'Home' ? 0 : cells.length - 1];
      break;
    default:
      return;
  }
  event.preventDefault();
  if (!target || target === button) return;
  target.focus({ preventScroll: true });
  target.click();
}

function fittingsTable(choice: (item: Entry, base?: Entry) => HTMLButtonElement) {
  const table = document.createElement('table');
  table.className = 'fittings-table';
  const header = table.createTHead().insertRow();
  for (const title of [t('Nozzle', 'Насадка'), t('Compatible mutators', 'Совместимые модификаторы')]) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = title;
    header.append(cell);
  }

  const body = table.createTBody();
  CASUAL_NOZZLE_ORDER.forEach((id, index) => {
    const base = nozzleEntries[index];
    const row = body.insertRow();
    const heading = document.createElement('th');
    heading.scope = 'row';
    heading.append(choice(base));
    row.append(heading);
    const options = document.createElement('div');
    for (const { id: mod, item } of modifiers) {
      if (compatible(id, mod) === mod) options.append(choice(item, base));
    }
    row.insertCell().append(options);
  });
  return table;
}

function press(button: HTMLButtonElement) {
  const scope = button.closest('[role=group]')!;
  const previous = scope.querySelector<HTMLButtonElement>('[aria-pressed=true]');
  if (previous) {
    previous.setAttribute('aria-pressed', 'false');
    previous.tabIndex = -1;
  }
  button.tabIndex = 0;
  button.setAttribute('aria-pressed', 'true');
  button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function catalogue(game: Game | null, pair: NozzlePair) {
  const panel = document.createElement('div');
  panel.className = 'catalogue';
  const categories = selector(t('Equipment groups', 'Разделы снаряжения'), 'catalogue-groups');
  const entries = selector(t('Items', 'Предметы'), 'catalogue-list');
  const detail = document.createElement('section');
  detail.className = 'catalogue-detail';
  detail.tabIndex = 0;
  detail.setAttribute('aria-label', t('Item details', 'Описание предмета'));
  const stage = document.createElement('div');
  stage.className = 'catalogue-stage';
  const replay = control(t('Replay', 'Повторить'));
  replay.id = 'replay-art';
  const text = document.createElement('div');
  text.setAttribute('aria-live', 'polite');
  text.setAttribute('aria-atomic', 'true');
  detail.append(stage, replay, text);
  panel.append(categories, entries, detail);

  const owned = game ? inventory(game, pair) : new Map<ArtKey, string>();
  const available = [...groups];
  if (game) {
    const entries = groups.flatMap((group) => group.entries.filter((item) => owned.has(item.key)));
    available.unshift({ id: 'owned', name: t('Owned', 'В наличии'), entries });
  }

  let selected: HTMLButtonElement | undefined;

  function select(item: Entry, button: HTMLButtonElement, base?: Entry) {
    press(button);
    if (button === selected) {
      replayArt(stage.querySelector<SVGSVGElement>('svg')!);
      return;
    }
    selected = button;
    const standard = base && item.key === 'mutator:standard';
    const display = standard ? base : item;
    const art = itemArt(display.key, 'demo');
    stage.replaceChildren(art);
    replay.onclick = () => {
      stage.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      replayArt(art);
    };
    replayArt(art);
    detail.scrollTop = 0;

    const name = document.createElement('h3');
    name.textContent = standard ? `${display.name} · ${item.name}` : display.name;
    const spec = document.createElement('p');
    spec.className = 'catalogue-spec';
    spec.textContent =
      base && !standard && base.name !== item.spec ? `${base.name} · ${item.spec}` : display.spec;
    const effect = document.createElement('p');
    effect.textContent = display.effect;
    text.replaceChildren(name, spec, effect);
    text.scrollTop = 0;
    let equipped = owned.get(item.key);
    if (game && base) {
      const slot = pair.slots.findIndex((id) => base.key === `nozzle:${id}`);
      equipped = slot >= 0 && item.key === `mutator:${pair.mutators[slot]}` ? owned.get(base.key) : '';
    }
    const status = [equipped, fieldProgress(display, game)].filter(Boolean).join(' · ');
    if (status) {
      const state = document.createElement('p');
      state.className = 'catalogue-state';
      state.textContent = status;
      text.append(state);
    }
  }

  function choice(item: Entry, base?: Entry) {
    const fixed =
      base?.key.startsWith('nozzle:W') &&
      item.key === 'mutator:standard' &&
      !hasMutators(base.key.slice('nozzle:'.length) as NozzleId);
    const label = fixed ? t('Standard only', 'Только «Стандарт»') : item.name;
    const button = control(label);
    if (!fixed) button.prepend(itemArt(item.key, 'mark'));
    button.dataset.entry = item.key;
    button.setAttribute('aria-pressed', 'false');
    if (base) button.setAttribute('aria-label', `${label} · ${base.name}`);
    button.tabIndex = -1;
    const status = owned.get(item.key);
    if (status && !base) {
      const rank = document.createElement('small');
      rank.textContent = status;
      button.append(rank);
    }
    button.onclick = () => select(item, button, base);
    button.onpointerenter = () => {
      if (button.matches('[aria-pressed=true]')) replayArt(stage.querySelector<SVGSVGElement>('svg')!);
    };
    return button;
  }

  function show(group: Group, tab: HTMLButtonElement) {
    press(tab);
    const fittings = group.id === 'fittings';
    panel.classList.toggle('catalogue-fittings', fittings);
    if (fittings) entries.replaceChildren(fittingsTable(choice));
    else entries.replaceChildren(...group.entries.map((item) => choice(item)));
    entries.scrollTop = entries.scrollLeft = 0;
    entries.querySelector('button')!.click();
  }

  for (const group of available) {
    const tab = control(group.name);
    tab.dataset.group = group.id;
    tab.setAttribute('aria-pressed', 'false');
    tab.tabIndex = -1;
    tab.onclick = () => show(group, tab);
    categories.append(tab);
  }
  return {
    panel,
    start: () => show(available[0], categories.firstElementChild as HTMLButtonElement),
  };
}

export function mountCatalogue(
  button: HTMLButtonElement,
  pauseHost: HTMLElement,
  currentPair: () => NozzlePair,
): (game: Game | null) => void {
  const dialog = document.createElement('dialog');
  dialog.id = 'equipment-dialog';
  const heading = document.createElement('h2');
  heading.id = 'equipment-heading';
  heading.textContent = t('Equipment', 'Снаряжение');
  dialog.setAttribute('aria-labelledby', heading.id);
  const close = control(t('Close', 'Закрыть'));
  close.onclick = () => dialog.close();
  const header = document.createElement('header');
  header.append(heading, close);
  dialog.append(header);
  document.body.append(dialog);

  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-controls', dialog.id);
  button.addEventListener('click', () => {
    const view = catalogue(null, currentPair());
    dialog.append(view.panel);
    dialog.showModal();
    view.start();
  });
  dialog.addEventListener('close', () => {
    dialog.replaceChildren(header);
    button.focus({ preventScroll: true });
  });

  const disclosure = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = t('Equipment', 'Снаряжение');
  disclosure.append(summary);
  pauseHost.append(disclosure);
  pauseHost.hidden = true;
  pauseHost.closest<HTMLElement>('#settings')!.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !disclosure.open) return;
    event.preventDefault();
    disclosure.open = false;
    summary.focus();
  });
  let paused: Game | null = null;
  disclosure.addEventListener('toggle', () => {
    if (!disclosure.open || !paused || disclosure.childElementCount > 1) return;
    const view = catalogue(paused, currentPair());
    const kit = paused.survivors;
    const level = document.createElement('p');
    level.className = 'catalogue-level';
    level.textContent =
      language === 'ru'
        ? `Волна ${paused.wave} · Комплект ${kit.level} · Опыт ${kit.xp}/${kit.goal}`
        : `Wave ${paused.wave} · Kit ${kit.level} · ${kit.xp}/${kit.goal} XP`;
    if (kit.pending)
      level.append(
        language === 'ru'
          ? ` · Доступно: ${kit.pending} · Следующий выбор: уровень ${kit.draftLevel}`
          : ` · ${kit.pending} ready · Next pick: level ${kit.draftLevel}`,
      );
    disclosure.append(level, view.panel);
    view.start();
  });

  return (game) => {
    if (paused === game) return;
    paused = game;
    pauseHost.hidden = !game;
    disclosure.open = false;
    disclosure.replaceChildren(summary);
  };
}
