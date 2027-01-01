import {
  BACKSTOP,
  BASE_NOZZLE_ORDER,
  HAMMER_OPEN,
  isBaseMutator,
  isWater,
  type BaseMutator,
  HAMMER_MODS,
  compatible,
  MUTATORS,
  NOZZLES,
  CASUAL_NOZZLE_ORDER,
  type Mutator,
  type NozzleId,
} from './nozzles';
import { equip, tune, type NozzlePair } from './nozzle-pair';
import { itemArt, jetPath, replayArt, type ArtKey } from './upgrade-art';
import { decimal, language, t } from './i18n';
import type { Game } from './game';
import { DEFAULT_RULES } from './rules';

const effects: Record<BaseMutator, string> = {
  standard: t(
    'Unmodified flow. Keeps the nozzle’s full reach and shove.',
    'Обычная струя. Дальность и сила толчка не меняются.',
  ),
  bank: t(
    'Needle only. Bounce once off a wall. −15% reach, +15% water use.',
    'Только для Иглы. Один отскок от стены. Дальность −15%, расход воды +15%.',
  ),
  saver: t('Use 20% less water for 30% less shove.', 'Расход воды −20%, сила толчка −30%.'),
  quad: t(
    'Twin Rotor only. Land all four spirals on one bot for Needle damage.',
    'Для двойного ротора. Попади в бота всеми четырьмя струями, чтобы нанести урон «Иглы».',
  ),
  octo: t(
    'Twin Rotor only. Eight spirals cover a crowd. Four hits per bot reach the Needle damage cap.',
    'Для двойного ротора. Восемь струй накрывают толпу. Четыре попадания в бота дают максимум — урон «Иглы».',
  ),
  gau: HAMMER_MODS.gau.description,
  railgun: HAMMER_MODS.railgun.description,
  backstop:
    language === 'ru'
      ? `Только для Гидроудара. Дальность −15%. Урон ×${decimal(BACKSTOP.damage)}, ` +
        `если позади меха в пределах ${decimal(BACKSTOP.distance)} кл. есть стена или баррикада.`
      : `Hammer only. −15% reach. Deal ${BACKSTOP.damage}× damage with a wall or barricade ` +
        `within ${BACKSTOP.distance} tile behind the hull.`,
};

function mountPart(host: HTMLElement, select: HTMLSelectElement) {
  const row = document.createElement('div');
  row.className = 'bench-part';
  const effect = document.createElement('p');
  effect.id = `${select.id}-effect`;
  select.setAttribute('aria-describedby', effect.id);
  row.append(select.parentElement!, effect);
  host.append(row);

  let diagram: SVGSVGElement;
  const replay = () => replayArt(diagram);
  select.addEventListener('focus', replay);
  row.addEventListener('pointerenter', replay);
  return (key: ArtKey, description: string) => {
    if (effect.textContent !== description) effect.textContent = description;
    if (diagram?.dataset.art === key) return;
    diagram?.remove();
    diagram = itemArt(key, 'demo');
    row.prepend(diagram);
    if (!host.closest('[hidden]')) replay();
  };
}

export function modifierDescription(fitting: NozzleId, modifier: Mutator) {
  if (isWater(fitting)) {
    return t(
      'Standard only. Swap fittings to use a mutator.',
      'Только «Стандарт». Для модификатора смени насадку.',
    );
  }
  return isBaseMutator(modifier) ? effects[modifier] : MUTATORS[modifier].description;
}

export function performanceLine(fitting: NozzleId, modifier: Mutator, game?: Game) {
  const rules = game?.rules ?? DEFAULT_RULES;
  const recycle = 1 - 0.12 * (game?.levels.recycle ?? 0);
  if (isWater(fitting)) {
    const launch = rules.mechanic[fitting];
    const cost = decimal(launch.cost * recycle, 2);
    if (fitting === 'W08') {
      const rate = decimal(rules.mechanic.W08.flow * recycle, 2);
      const duration = decimal(rules.mechanic.W08.duration / 60, 2);
      const damage = decimal(rules.mechanic.W08.damage * (1 + 0.19 * (game?.levels.force ?? 0)), 1);
      return t(
        `${damage} HP/s · ${cost} L to plant + ${rate} L/s for up to ${duration} s`,
        `${damage} ОЗ/с · ${cost} л на установку + ${rate} л/с до ${duration} с`,
      );
    }
    const interval = decimal(launch.interval / 60, 2);
    const force = 1 + 0.19 * (game?.levels.force ?? 0);
    const direct = fitting === 'W07' ? rules.mechanic.W07.splash : launch.damage;
    const damage = decimal(direct * force, 1);
    return t(
      `${damage} HP · ${cost} L/cast · ${interval} s`,
      `${damage} ОЗ · ${cost} л за выстрел · ${interval} с`,
    );
  }
  const nozzle = rules.nozzle[fitting];
  const mod = rules.mod[modifier];
  const reach = Math.round(100 * nozzle.reach * mod.reach);
  const pressure = Math.round(100 * nozzle.pressure * mod.push);
  if (modifier === 'gau' || modifier === 'railgun') {
    const damage = decimal(HAMMER_MODS[modifier].damage);
    const cost = decimal(Number((mod.consumption * recycle).toFixed(3)));
    return language === 'ru'
      ? `Дальность ${reach}% · Урон ${damage} · ${cost} л/выстрел`
      : `Reach ${reach}% · ${damage} damage · ${cost} L/shot`;
  }
  const flow = nozzle.consumption * mod.consumption;
  const liters = flow * recycle * (game?.call ? 5 : 9) * ((game?.wave ?? 1) >= 3 ? 1.15 : 1);
  const customBeat = modifier === 'M13' || modifier === 'M14' || modifier === 'M15';
  const amount = customBeat
    ? decimal(liters * HAMMER_OPEN, 2) + t(' L/beat', ' л за залп')
    : decimal(liters, 2) + t(' L/s', ' л/с');
  if (!isBaseMutator(modifier)) return amount;
  const water = Math.round(100 * flow);
  return language === 'ru'
    ? `Дальность ${reach}% · Давление ${pressure}% · Расход ${water}% · ${amount}`
    : `Reach ${reach}% · Pressure ${pressure}% · Flow ${water}% · ${amount}`;
}

const groups = [
  t('Standard fittings', 'Обычные насадки'),
  t('Control crossings', 'Контроль проходов'),
  t('Time the release', 'Выбор момента'),
  t('Use cover', 'Стрельба из укрытия'),
];

function populate(select: HTMLSelectElement, patterns: HTMLElement, choose: (id: NozzleId) => void) {
  select.replaceChildren();
  let list: HTMLSelectElement | HTMLOptGroupElement = select;
  return CASUAL_NOZZLE_ORDER.map((id, i) => {
    if (!i || (i >= BASE_NOZZLE_ORDER.length && i % 3 === 0)) {
      list = document.createElement('optgroup');
      list.label = groups[i ? 1 + (i - BASE_NOZZLE_ORDER.length) / 3 : 0];
      select.append(list);
    }
    const nozzle = NOZZLES[id];
    list.append(new Option(nozzle.label, id));
    const button = document.createElement('button');
    button.type = 'button';
    button.append(itemArt(`nozzle:${id}`, 'mark'), nozzle.label);
    button.setAttribute('aria-description', nozzle.description);
    button.addEventListener('click', () => choose(id));
    patterns.append(button);
    return button;
  });
}

function mountAssembly(slot: 0 | 1, change: (apply: typeof equip, value: string) => void) {
  const letter = slot === 0 ? 'a' : 'b';
  const select = document.querySelector<HTMLSelectElement>(`#nozzle-${letter}`)!;
  const mod = document.querySelector<HTMLSelectElement>(`#mutator-${letter}`)!;
  const host = document.createElement('div');
  host.className = 'hose-assembly';
  host.setAttribute('role', 'group');
  host.setAttribute('aria-label', `${t('Slot', 'Слот')} ${letter.toUpperCase()}`);
  select.parentElement!.before(host);
  const status = document.createElement('span');
  status.id = `${select.id}-status`;
  select.before(status);
  host.setAttribute('aria-describedby', status.id);

  const nozzleDemo = mountPart(host, select);
  const patterns = document.createElement('div');
  patterns.className = 'bench-patterns';
  host.append(patterns);
  const alternatives = populate(select, patterns, (id) => change(equip, id));

  const modDemo = mountPart(host, mod);
  mod.replaceChildren();
  for (const [id, part] of Object.entries(MUTATORS)) mod.add(new Option(part.label, id));
  const line = document.createElement('output');
  line.htmlFor.add(select.id, mod.id);
  host.append(line);
  select.addEventListener('change', () => change(equip, select.value));
  mod.addEventListener('change', () => change(tune, mod.value));

  return (pair: NozzlePair, game?: Game) => {
    const fitting = pair.slots[slot];
    const modifier = pair.mutators[slot];
    select.value = fitting;
    for (const option of mod.options) {
      option.hidden = option.disabled = compatible(fitting, option.value) !== option.value;
    }
    mod.disabled = isWater(fitting);
    mod.value = modifier;
    host.dataset.active = String(slot === pair.active);
    status.textContent = slot === pair.active ? t('Active', 'В работе') : t('Standby', 'В запасе');
    alternatives.forEach((button, index) => {
      button.setAttribute('aria-pressed', String(CASUAL_NOZZLE_ORDER[index] === fitting));
    });
    nozzleDemo(`nozzle:${fitting}`, NOZZLES[fitting].description);
    modDemo(`mutator:${modifier}`, modifierDescription(fitting, modifier));
    line.value = performanceLine(fitting, modifier, game);
  };
}

function switchLabel(id: NozzleId, modifier: Mutator, label: string) {
  if (
    modifier !== 'standard' &&
    modifier !== 'saver' &&
    modifier !== 'bank' &&
    modifier !== 'backstop'
  ) {
    return MUTATORS[modifier].label;
  }
  if (language === 'ru') {
    const short = id === 'conductor' ? 'Цепь' : NOZZLES[id].label;
    if (modifier === 'saver') return `${short} Э`;
    return id === 'conductor' ? short : label;
  }
  if (id !== 'conductor') return label;
  // Match the dial's S for Saver; a pending Field Kit shares this switch's width.
  return modifier === 'saver' ? 'Chain S' : 'Chain';
}

export function mountNozzles(
  pair: NozzlePair,
  onChange: (selection: NozzlePair) => void,
  inField: () => boolean,
  atBench: () => boolean,
) {
  let game: Game | undefined;
  const switcher = document.querySelector<HTMLButtonElement>('#swap-nozzle')!;
  const active = switcher.querySelector('strong')!;
  const standby = switcher.querySelector('small')!;
  const spray = switcher.querySelector('#nozzle-jet')!;
  const symbols = document.createElement('span');
  symbols.className = 'swap-symbols';
  const activeMark = document.createElement('span');
  activeMark.className = 'swap-symbol is-active';
  const standbyMark = document.createElement('span');
  standbyMark.className = 'swap-symbol';
  symbols.append(activeMark, standbyMark);
  switcher.prepend(symbols);
  let shownSymbols = '';
  let stopMark: SVGSVGElement;
  switcher.querySelector('b')!.replaceChildren(itemArt('action:swap', 'mark'));
  const assemblies = ([0, 1] as const).map((slot) =>
    mountAssembly(slot, (apply, value) => {
      if (atBench() && value) {
        pair = apply(pair, slot, value);
        onChange(pair);
      }
      show();
    }),
  );
  document.getElementById('bench-caption')!.textContent = t(
    'Pick two different fittings. Select the other slot’s fitting to swap both kits, mutators included.',
    'Выбери две разные насадки. Нажми на насадку из соседнего слота, чтобы поменять комплекты местами.',
  );

  function show() {
    const id = pair.slots[pair.active];
    const spare = pair.active === 0 ? 1 : 0;
    const other = pair.slots[spare];
    const mod = pair.mutators[pair.active];
    const otherMod = pair.mutators[spare];
    const label = NOZZLES[id].label + (mod === 'standard' ? '' : ` · ${MUTATORS[mod].label}`);
    active.textContent = switchLabel(id, mod, label);
    switcher.dataset.mutator = mod;
    standby.textContent = switchLabel(other, otherMod, NOZZLES[other].label);
    if (otherMod === 'backstop') standby.append((stopMark ??= itemArt('mutator:backstop', 'mark')));
    if (shownSymbols !== `${id}/${other}`) {
      shownSymbols = `${id}/${other}`;
      activeMark.replaceChildren(itemArt(`nozzle:${id}`, 'mark'));
      standbyMark.replaceChildren(itemArt(`nozzle:${other}`, 'mark'));
      activeMark.dataset.nozzle = id;
      standbyMark.dataset.nozzle = other;
    }
    spray.setAttribute('d', jetPath(id, mod));
    switcher.dataset.nozzle = id;
    switcher.title = label + ': ' + NOZZLES[id].description;
    const next =
      NOZZLES[other].label + (otherMod === 'standard' ? '' : ` · ${MUTATORS[otherMod].label}`);
    switcher.setAttribute(
      'aria-label',
      language === 'ru'
        ? `Сейчас: ${label}. Переключиться на ${next}`
        : label + ' equipped. Switch to ' + next,
    );
    for (const render of assemblies) render(pair, game);
  }

  function set(value: NozzlePair, run?: Game) {
    game = run;
    pair = value;
    show();
  }

  function swap() {
    if (!inField()) return;
    pair = { ...pair, active: pair.active === 0 ? 1 : 0 };
    show();
    onChange(pair);
  }
  switcher.addEventListener('click', swap);
  show();
  return { swap, set, current: () => pair };
}
