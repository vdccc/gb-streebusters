import { machineStats, machineTable } from './expansion/machine-stats';
import { entries } from './expansion/registry';
import { t } from './i18n';
import type { BuildKind, District, EnemyKind, UpgradeId } from './model';

export const DISTRICTS = {
  croatia: { name: t('Croatia', 'Хорватия'), site: t('Luka District', 'Район Лука'), code: 'HR–01' },
  europe: {
    name: t('Central Europe', 'Центральная Европа'),
    site: t('Tram Quarter', 'Трамвайный квартал'),
    code: 'CE–02',
  },
  canada: { name: t('Canada', 'Канада'), site: t('Northbank', 'Северный берег'), code: 'CA–03' },
  lockworks: { name: t('Canal', 'Канал'), site: t('Lockworks', 'Шлюзы'), code: 'LW–04' },
  exchange: {
    name: t('Freight', 'Грузовая станция'),
    site: t('Exchange Yard', 'Сортировочный парк'),
    code: 'EY–05',
  },
  spillway: { name: t('Reservoir', 'Водохранилище'), site: t('Spillway', 'Водосброс'), code: 'SW–06' },
} satisfies Record<District, { name: string; site: string; code: string }>;

export const BUILD = {
  planter: {
    name: t('Planter', 'Клумба'),
    cost: 8,
    hp: 34,
    description: t(
      'Absorbs nearby sludge and blocks bots, but lets sprinkler spray through. Stays until destroyed or you leave.',
      'Впитывает жижу вокруг, преграждает путь ботам, но пропускает струи поливателя. Стоит, пока её не сломают или ты не уедешь.',
    ),
  },
  barrier: {
    name: t('Technical Debt', 'Техдолг'),
    cost: 6,
    hp: 180,
    description: t(
      'Resists enemy strikes. Stays until destroyed or you leave the district.',
      'Держит удар. Стоит, пока его не сломают или ты не уедешь из района.',
    ),
  },
  sprinkler: {
    name: t('Sprinkler', 'Поливатель'),
    cost: 18,
    hp: 28,
    description: t(
      'Softens bots and cleans pavement. Clustered heads share one line and lose pressure.',
      'Ослабляет ботов и моет асфальт. Соседние поливатели делят одну трубу, и напор падает.',
    ),
  },
  cabinet: {
    name: t('Switchbox', 'Щиток'),
    cost: 14,
    hp: 24,
    description: t(
      'Shocks up to three bots for 8 each along wet pavement. Three connected tiles, no diagonals. Recharges in 2 s.',
      'Бьёт током до трёх ботов на мокром асфальте. По 8 урона каждому. Дальность — три смежные клетки без диагоналей. Зарядка за 2 с.',
    ),
  },
  tap: {
    name: t('Field tap', 'Кран'),
    cost: 22,
    hp: 38,
    description: t(
      'A backup tap that refills an idle hose automatically.',
      'Запасной кран. Пока не стреляешь, сам наполняет бак.',
    ),
  },
} satisfies Record<BuildKind, { name: string; cost: number; hp: number; description: string }>;

export const TANK_CAPACITY = 300;
export const TANK_UPGRADE = TANK_CAPACITY / 4;

export const UPGRADES = {
  width: {
    name: t('Splash Zone', 'Мокрое дело'),
    description: t('Widen the hose stream by 25%.', 'Струя из шланга на 25% шире.'),
  },
  reach: {
    name: t('Extended Jurisdiction', 'Расширение полномочий'),
    description: t('Spray 1.5 m farther.', 'Струя бьёт на 1,5 м дальше.'),
  },
  force: {
    name: t('Water Under Pressure', 'Вода под давлением'),
    description: t(
      'Increase knockback and saturation.',
      'Струя сильнее отбрасывает и быстрее мочит ботов.',
    ),
  },
  tank: {
    name: t('Context Window', 'Окно контекста'),
    description: t(
      `Add ${TANK_UPGRADE} L to your tank and refill the extra space.`,
      `Бак вмещает ещё ${TANK_UPGRADE} л. Вода уже внутри.`,
    ),
  },
  refill: {
    name: t('Constitutional Plumbing', 'Право на водопровод'),
    description: t('Refill 40% faster.', 'Бак наполняется на 40% быстрее.'),
  },
  recycle: {
    name: t('Prompt Caching', 'Кэш промптов'),
    description: t(
      'Use 12% less water per second of spraying.',
      'При стрельбе расход воды на 12% ниже.',
    ),
  },
  sprinkler: {
    name: t('Prompt Injection', 'Инъекция промпта'),
    description: t(
      'Adds a light sprinkler pulse every 9, 7, or 5 seconds at ranks 1–3.',
      'Поливатель даёт слабый импульс раз в 9, 7 или 5 с на рангах 1–3.',
    ),
  },
  barrier: {
    name: t('Debt Restructuring', 'Реструктуризация долга'),
    description: t(
      'Existing and new barricades and planters gain 40 HP.',
      'Все баррикады и клумбы, в том числе новые, получают 40 ед. прочности.',
    ),
  },
  helper: {
    name: t('AGI Soon™', 'Скоро AGI™'),
    description: t('Coolcode offers field grants more often.', 'Coolcode чаще выдаёт гранты на месте.'),
  },
  permit: {
    name: t('Hallucinated Permit', 'Мнимое разрешение'),
    description: t(
      'Your next repair costs 4 CP instead of 10 CP.',
      'Следующий ремонт стоит 4 ГО вместо 10.',
    ),
  },
  economy: {
    name: t('Token Economy', 'Экономика токенов'),
    description: t('Earn 2 extra CP at the end of each wave.', 'Получай ещё 2 ГО в конце каждой волны.'),
  },
  reserve: {
    name: t('Reserve Rack', 'Запасная стойка'),
    description: t(
      'Carry one more emergency bottle per rank.',
      'Каждый ранг даёт место ещё для одной запасной бутылки.',
    ),
  },
} satisfies Record<UpgradeId, { name: string; description: string }>;

// Simulation and instance batches must agree on the live crowd limit.
export const MAX_ENEMIES = 192;

export const UNITS = {
  courier: { cost: 1, hp: 18, speed: 3.05, radius: 0.34, mass: 0.77, reward: 2, hit: 8 },
  clerk: { cost: 1, hp: 20, speed: 2.15, radius: 0.39, mass: 1, reward: 2, hit: 11 },
  sludge: { cost: 1, hp: 21, speed: 1.65, radius: 0.46, mass: 0.8, reward: 2, hit: 8 },
  dozer: { cost: 4, hp: 92, speed: 1.35, radius: 0.62, mass: 4, reward: 6, hit: 26 },
  inspector: { cost: 3, hp: 45, speed: 1.85, radius: 0.42, mass: 1.3, reward: 4, hit: 19 },
  drone: { cost: 3, hp: 32, speed: 1.9, radius: 0.45, mass: 1.2, reward: 4, hit: 11 },
  replicator: { cost: 6, hp: 110, speed: 1.05, radius: 0.66, mass: 3.5, reward: 8, hit: 22 },
  developer: { cost: 5, hp: 80, speed: 1.42, radius: 0.63, mass: 3.8, reward: 7, hit: 18 },
  permit: { cost: 0, hp: 180, speed: 1.05, radius: 0.87, mass: 7, reward: 16, hit: 32 },
  fund: { cost: 0, hp: 230, speed: 1.15, radius: 0.97, mass: 8, reward: 18, hit: 39 },
  market: { cost: 0, hp: 345, speed: 1.15, radius: 1.05, mass: 10, reward: 26, hit: 52 },
  ...machineTable((id) => ({
    ...machineStats(id),
    get name() {
      return entries[id].label;
    },
  })),
} satisfies Record<
  EnemyKind,
  { cost: number; hp: number; speed: number; radius: number; mass: number; reward: number; hit: number }
>;

// Keep the attack ring and the simulation's strike in agreement.
export const MELEE_REACH_SCALE = 1.1;
export const meleeWindup = (kind: EnemyKind) =>
  kind === 'inspector' ? 0.72 : UNITS[kind].mass >= 4 ? 0.9 : 0.45;

export const IMPACTS: Partial<Record<EnemyKind, { radius: number; windup: number }>> = {
  drone: { radius: 1.35, windup: 0.85 },
  developer: { radius: 2.1, windup: 1.55 },
  permit: { radius: 2.1, windup: 1.35 },
  fund: { radius: 2.8, windup: 1.15 },
  market: { radius: 3, windup: 1.7 },
  // Machine intents supply their own footprints, never the stock area strike.
  ...machineTable(() => undefined),
};

export const BOSS_TACTICS: Partial<Record<EnemyKind, string>> = {
  permit: t(
    'The Permit Office is filing a claim. Spray it hard during the windup to shred the paperwork.',
    'Бюро разрешений готовит иск. Пока замахивается, дай полный напор и разнеси бумаги в клочья.',
  ),
  fund: t(
    'The Property Fund aims at where you were. Bait its buyout away from the neighborhood.',
    'Фонд недвижимости бьёт туда, где ты только что был. Вымани его подальше от домов, пусть выкупит пустырь.',
  ),
  market: t(
    'The Housing Market opens its shutters after stamping. Dodge the stamp, then soak the core.',
    'После удара печатью Рынок жилья открывает створки. Увернись от печати и залей ядро.',
  ),
};

export const BOSSES: Partial<Record<number, EnemyKind>> = { 3: 'permit', 6: 'fund', 10: 'market' };

export const POLICY: Partial<Record<number, string>> = {
  3: t(
    'Your hose now uses 15% more water per second. Procurement calls it extended streaming.',
    'Шланг теперь расходует на 15% больше воды в секунду. В отделе закупок это зовут «расширенным стримингом».',
  ),
  4: t(
    'Dispatch to the Tram Quarter. Upgrades and civic points carry over.',
    'Выезжай в Трамвайный квартал. Улучшения и городские очки остаются с тобой.',
  ),
  5: t(
    'One public tap has closed. The other remains on the municipal supply.',
    'Один городской кран перекрыли. Второй по-прежнему подключён к водопроводу.',
  ),
  7: t(
    'Dispatch to Northbank. The old rail yard is now a construction zone.',
    'Выезжай на Северный берег. На месте старого депо теперь стройка.',
  ),
  10: t(
    'The Housing Market is inbound. Hold at least one objective until the clock runs out.',
    'Надвигается Рынок жилья. Удержи хотя бы один объект до конца волны.',
  ),
  11: t(
    'Lockworks: refill beside either warehouse. Keep both warehouses and the Lock House standing.',
    'Шлюзы: пополни бак у любого из двух складов. Удержи оба склада и шлюзовую станцию.',
  ),
  14: t(
    'Exchange Yard: refill at the sorting office tap. Keep the depots and sorting office standing.',
    'Сортировочный парк: заправься у крана сортировочной станции. Удержи депо и саму станцию.',
  ),
  17: t(
    'Spillway: use the ring road between the service houses and the pump office.',
    'Водосброс: кольцевая дорога связывает служебные дома и диспетчерскую насосной.',
  ),
  19: t(
    'The Spider Crane is next. Your properties carry their damage into the duel. Save points for repairs.',
    'Впереди бой с Пауком-краном. Повреждения зданий сохранятся. Оставь очки на ремонт.',
  ),
};

export const CLANKER = [
  {
    art: 'action:spray',
    question: t('How does this shit work?', 'Как эта хрень работает?'),
    answer: t(
      'Hold LMB to spray. Hit a bot and the droplets soak its neighbors without damaging them. Press RMB to shove clankers with Counterjet. Space fires Pulse. Buy defenses during prep.',
      'Зажми ЛКМ, чтобы поливать. Попади в бота, и брызги намочат его соседей без урона. ПКМ — Контрструя, она отбрасывает железяк. Пробел — Импульс. Закупай оборону во время подготовки.',
    ),
    touchAnswer: t(
      'Hold a finger on the street to spray. Drag to aim. Hit a bot and the droplets soak its neighbors without damaging them. Tap Counterjet to shove clankers. Tap Pulse for a blast. Buy defenses during prep.',
      'Прижми палец к улице, чтобы поливать. Веди пальцем, чтобы целиться. Попади в бота, и брызги намочат его соседей без урона. Жми «Контрструя», чтобы отбросить железяк, или «Импульс», чтобы ударить волной. Закупай оборону во время подготовки.',
    ),
  },
  {
    art: 'action:refill',
    question: t('Why is my water gone?', 'Куда делась вода?'),
    answer: t(
      "Stop spraying beside an active blue tap to refill automatically. An empty tank still gives you a weak trickle. You're absolutely right. Water should not have a token limit.",
      'Перестань поливать у работающего синего крана, и бак наполнится сам. Даже при пустом баке вода течёт тонкой струйкой. Ты абсолютно прав. У воды не должно быть лимита токенов.',
    ),
  },
  {
    art: 'enemy:clerk',
    question: t('Why are there more bots?', 'Почему ботов всё больше?'),
    answer: t(
      'Dispatch changes the bot budget by district and wave. Cleaner streets earn more civic points but attract more investment. I regret to inform you that your street has scaled.',
      'Бюджет на ботов зависит от района и волны. Чем чище улицы, тем больше городских очков и тем охотнее сюда идут инвесторы. С прискорбием сообщаю: твоя улица масштабировалась.',
    ),
  },
  {
    art: 'action:clanker',
    question: t('Can I win?', 'А победить можно?'),
    answer: t(
      'Keep a property standing in each district. Beat Yokai after wave 10, then break all three locks on the Spider Crane after wave 19. I can help draft an appeal, but not a lease.',
      'Сохрани хотя бы одно здание в каждом районе. После десятой волны победи Ёкая, а после девятнадцатой разбей три замка Паука-крана. Помогу составить жалобу, но не договор аренды.',
    ),
  },
  {
    art: 'build:sprinkler',
    question: t('Fix my build.', 'Почини мой билд.'),
    answer: t(
      'Put a barrier and a sprinkler near the objective, leaving a lane open. Use the pulse to buy time to refill. I have prepared a patch. Permission to turn on the tap?',
      'Поставь баррикаду и поливатель у объекта. Оставь проход. Импульс даст тебе время наполнить бак. Я подготовил патч. Разрешишь открыть кран?',
    ),
  },
] as const;
