import { DROP_COUNT } from '../airdrop';
import { BUILD, UNITS, UPGRADES } from '../content';
import { entries } from '../expansion/registry';
import { decimal, t } from '../i18n';
import type { BuildKind, EnemyKind, Input, Point, UpgradeId } from '../model';
import { equip, tune } from '../nozzle-pair';
import { compatible, MUTATORS, NOZZLES, NOZZLE_ORDER } from '../nozzles';
import { RULE_DESCRIPTORS, type RuleDescriptor, type RuleEdit } from '../rules';
import { KIT, type FieldCard } from '../survivors';
import { itemArt } from '../upgrade-art';
import type { Streets } from '../view';
import { scriptedInput } from './controllers';
import { edit, restoreDefaults, ruleDiff, ruleValue, undo, useCurrent } from './edits';
import { fixture, FIXTURE_VARIANTS, variantLabel } from './fixtures';
import { exportCSV, exportJSON, importJSON } from './io';
import { humanQueue, ReactivePolicy, type Participant } from './policies';
import { pin, replayB, restore, type Recording } from './replay';
import { mountReport } from './report';
import type { SpawnSpec, TrialSpec } from './scenario';
import { TrialSession } from './session';
import type { TapeAction } from './tape';
import './polygon.css';

interface PolygonOptions {
  exit(): void;
  clearInput(): void;
  streets: Pick<Streets, 'aim' | 'project' | 'selectActor'>;
}
export interface PolygonController {
  readonly session: TrialSession;
  frame(dtSeconds: number, readInput: () => Input): void;
  pause(): void;
  dispose(): void;
}
const presets = {
  F1: t('Single', 'Одна цель'),
  F2: t('Line', 'Линия'),
  F3: t('Pack', 'Группа'),
  F4: t('Cover', 'Укрытие'),
  F5: t('Property', 'Защита дома'),
  F6: t('Refill', 'Заправка'),
  F7: t('Boss', 'Босс'),
  F8: t('Hazards', 'Опасные зоны'),
  campaign: t('Campaign', 'Кампания'),
};
const timing = {
  live: t('Live', 'Сразу'),
  nextSpawn: t('Next arrival', 'При высадке'),
  nextCast: t('Next attack', 'При атаке'),
  reset: t('Reset required', 'После сброса'),
};
const unitNames = {
  clerk: t('Clerk', 'Клерк'),
  courier: t('Courier', 'Курьер'),
  sludge: t('Sludge', 'Грязевик'),
  dozer: t('Dozer', 'Бульдозер'),
  inspector: t('Inspector', 'Инспектор'),
  drone: t('Drone', 'Дрон'),
  replicator: t('Replicator', 'Репликатор'),
  developer: t('Developer', 'Застройщик'),
  permit: t('Permit', 'Разрешение'),
  fund: t('Fund', 'Фонд'),
  market: t('Market', 'Рынок'),
};
function keys<T extends object>(table: T) {
  return Object.keys(table) as (keyof T & string)[];
}
function name(id: string) {
  if (Object.hasOwn(entries, id)) return `${id} · ${entries[id as keyof typeof entries].label}`;
  if (Object.hasOwn(unitNames, id)) return unitNames[id as keyof typeof unitNames];
  if (Object.hasOwn(KIT, id)) return KIT[id as FieldCard][0];
  if (Object.hasOwn(NOZZLES, id)) return NOZZLES[id as keyof typeof NOZZLES].label;
  if (Object.hasOwn(MUTATORS, id)) return MUTATORS[id as keyof typeof MUTATORS].label;
  if (Object.hasOwn(BUILD, id)) return BUILD[id as BuildKind].name;
  return id;
}
function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}
function row(...children: HTMLElement[]) {
  const group = node('div', '', 'poly-row');
  group.append(...children);
  return group;
}
function field(title: string, control: HTMLElement) {
  const label = node('label', '', 'poly-field');
  label.append(node('span', title), control);
  return label;
}
function numeric(value: number, min = 0, max = 100000, step = 1) {
  const control = node('input');
  control.type = 'number';
  Object.assign(control, { min, max, step, value });
  control.required = true;
  return control;
}
function numberOf(control: HTMLInputElement) {
  if (!control.checkValidity()) throw new RangeError(control.validationMessage);
  return control.valueAsNumber;
}
function choice<T extends string>(ids: readonly T[], current: T, label: (id: T) => string = name) {
  const control = node('select');
  for (const id of ids) control.add(new Option(label(id), id));
  control.value = current;
  return control;
}
function selectMap<T extends Record<string, string>>(table: T, current: keyof T & string) {
  return choice(keys(table), current, (id) => table[id]);
}
function check(title: string, checked = false) {
  const control = node('input');
  control.type = 'checkbox';
  control.checked = checked;
  return { control, label: field(title, control) };
}
function download(file: string, data: string) {
  const link = node('a');
  link.href = URL.createObjectURL(
    new Blob([data], { type: file.endsWith('csv') ? 'text/csv' : 'application/json' }),
  );
  link.download = `streetbusters-${file}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
const compactQuery = '(max-width: 979px), (max-height: 570px)';

const ruleGroup: Record<string, string> = {
  enemy: 'actors',
  boss: 'actors',
  dispatch: 'street',
  hazard: 'street',
  build: 'economy',
  player: 'abilities',
  ability: 'abilities',
  trial: 'street',
};

function recordedCommands(text: string) {
  return text
    .trim()
    .split(/\n+/)
    .map((line) => {
      const parts = line
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      if (parts.length !== 3)
        throw new RangeError(t('Use tick X Z per line', 'Введи такт X Z на каждой строке'));
      return { tick: parts[0], x: parts[1], z: parts[2] };
    });
}

export function mountPolygon({ exit, clearInput, streets }: PolygonOptions): PolygonController {
  let session = new TrialSession(fixture('F2'));
  let pinned: Recording | undefined;
  let history: Recording | undefined;
  let readInput: (() => Input) | undefined;
  let manual = session.spec.control === 'manual';
  let policy = new ReactivePolicy(session.spec.control === 'optimized');
  let hold = false;
  let edited = false;
  let selectedRule = RULE_DESCRIPTORS.find((d) => d.key === 'nozzle.narrow.damage')!;
  let pinnedRule: RuleDescriptor | undefined;
  let pick: ((position: Point) => void) | undefined;
  let ghostAt: Point | undefined;
  let ghostRadius = 0.5;
  const compact = matchMedia(compactQuery);
  const lifetime = new AbortController();
  const { signal } = lifetime;

  const root = node('section');
  root.id = 'polygon-ui';
  root.setAttribute('aria-label', t('Test Polygon', 'Полигон'));
  const bar = node('div', '', 'poly-bar');
  const setup = node('aside', '', 'poly-setup');
  const reportHost = node('aside');
  reportHost.id = 'polygon-report';

  const clock = node('strong', '', 'poly-clock');
  const status = node('span', '', 'poly-status');
  const notice = node('div', '', 'poly-notice');
  notice.setAttribute('role', 'status');
  const ghost = node('div', '', 'poly-ghost');
  const quick = node('div', '', 'poly-quick');
  const decisions = node('div', '', 'poly-decisions');
  const details = new Map<string, HTMLDetailsElement>();
  const report = mountReport(reportHost, {
    highlight(id) {
      session.inspector.actorId = id;
      const unit = session.game.enemies.find((u) => u.id === id || u.fixture?.id === id);
      streets.selectActor(unit?.id);
    },
    seek(tick) {
      attempt(() => {
        pause();
        const trace = history ?? pin(session);
        replace(tick === 0 ? new TrialSession(trace.spec) : restore(trace, tick - 1));
        history = trace;
      });
    },
  });

  function tell(message: string, error = false) {
    notice.textContent = message;
    notice.classList.toggle('poly-error', error);
  }
  function failed(error: unknown) {
    pause();
    const reason = error instanceof Error ? error.message : String(error);
    tell(t(`Stopped: ${reason}`, `Остановлено: ${reason}`), true);
  }
  function attempt(run: () => void) {
    tell('');
    try {
      run();
    } catch (error) {
      failed(error);
    }
    refresh();
  }
  function button(text: string, run: () => void, id = '') {
    const control = node('button', text);
    control.type = 'button';
    if (id) control.id = `polygon-${id}`;
    control.onclick = () => attempt(run);
    return control;
  }
  function section(title: string, open = false) {
    const body = node('details');
    body.open = details.get(title)?.open ?? open;
    body.append(node('summary', title));
    details.set(title, body);
    setup.append(body);
    return body;
  }
  function pause() {
    if (!session.paused) session.action({ kind: 'pause' });
    clearInput();
    if (root.isConnected) refresh();
  }
  function cancelPick() {
    pick = undefined;
    ghostAt = undefined;
    root.classList.remove('poly-picking');
  }
  function replace(next: TrialSession) {
    next.speed = session.speed;
    session = next;
    clearInput();
    streets.selectActor(undefined);
    cancelPick();
    manual = session.spec.control === 'manual';
    policy = new ReactivePolicy(session.spec.control === 'optimized');
    history = undefined;
    hold = false;
    edited = session.ledger.events.some((e) => e.kind === 'edit');
    renderSetup();
  }
  function configure(change: Partial<TrialSpec>) {
    pause();
    replace(new TrialSession({ ...session.spec, edits: ruleDiff(session.game.rules), ...change }));
  }
  function command(action: TapeAction) {
    if (!session.action(action))
      throw new Error(t(`Unavailable: ${action.kind}`, `Недоступно: ${action.kind}`));
    history = undefined;
  }
  function input() {
    if (session.cursor !== undefined) return replayInput;
    const reactive = session.spec.control === 'reactive' || session.spec.control === 'optimized';
    const frame =
      manual && readInput ? readInput() : reactive ? policy.frame(session) : scriptedInput(session);
    return hold ? { ...frame, spray: true } : frame;
  }
  // The tape cursor owns every input during playback, including one-shot actions.
  const replayInput: Input = {
    x: 0,
    z: 0,
    aim: { x: 0, z: 0 },
    spray: false,
    pulse: false,
    burst: false,
  };
  function begin() {
    document.getElementById('street')?.focus({ preventScroll: true });
    cancelPick();
    if (compact.matches) setPanels(false, false);
    history = undefined;
    command({ kind: 'resume' });
  }
  function step() {
    if (!session.paused) pause();
    history = undefined;
    session.advance(input());
  }
  function runB() {
    if (!pinned) return;
    const spec = { ...session.spec, edits: ruleDiff(session.game.rules) };
    replace(replayB(pinned, spec));
    begin();
  }
  function setPanels(left: boolean, right: boolean) {
    setup.hidden = !left;
    reportHost.hidden = !right;
    setupButton.setAttribute('aria-expanded', String(left));
    reportButton.setAttribute('aria-expanded', String(right));
    if (compact.matches && (left || right)) pause();
  }
  function takeOver() {
    pause();
    session.takeover();
    manual = true;
    history = undefined;
    edited = true;
  }
  const setupButton = button(
    t('Setup', 'Настройки'),
    () => setPanels(setup.hidden, !compact.matches && !reportHost.hidden),
    'setup',
  );
  const reportButton = button(
    t('Report', 'Отчёт'),
    () => setPanels(!compact.matches && !setup.hidden, reportHost.hidden),
    'report-toggle',
  );
  const runButton = button('', () => (session.paused ? begin() : pause()), 'run');
  const stepButton = button(t('Step', 'Шаг'), step, 'step');
  const reset = button(t('Reset', 'Сброс'), () => replace(new TrialSession(session.spec)), 'reset');
  const slow = button(
    '¼×',
    () => {
      session.speed = session.speed === 1 ? 0.25 : 1;
    },
    'speed',
  );
  const record = button(
    t('Record', 'Запись'),
    () => {
      if (!session.tape.entries.length && session.cursor === undefined) configure({ control: 'manual' });
      else takeOver();
      begin();
    },
    'record',
  );
  record.title = t('Take control and record manual input', 'Взять управление и записать свои действия');
  const pinButton = button(
    t('Pin A', 'Закрепить A'),
    () => {
      pause();
      pinned = pin(session);
      tell(
        t(
          `A saved at tick ${session.combatTick}. Change setup, then Replay B.`,
          `A сохранён на такте ${session.combatTick}. Измени настройки и запусти повтор B.`,
        ),
      );
    },
    'pin',
  );
  const replayButton = button(t('Replay B', 'Повтор B'), runB, 'replay');
  const file = node('input');
  file.type = 'file';
  file.accept = '.json,application/json';
  file.hidden = true;
  file.onchange = async () => {
    const selected = file.files?.[0];
    file.value = '';
    if (!selected) return;
    try {
      if (selected.size > 64 * 1024 * 1024)
        throw new RangeError(t('File exceeds 64 MB', 'Файл больше 64 МБ'));
      const trace = importJSON(await selected.text());
      if (signal.aborted) return;
      attempt(() => {
        replace(restore(trace));
        history = trace;
      });
    } catch (error) {
      if (!signal.aborted) failed(error);
    }
  };
  const files = [
    button(
      t('Import', 'Импорт'),
      () => {
        pause();
        file.click();
      },
      'import',
    ),
    button(t('Export', 'Экспорт'), () => download('trial.json', exportJSON(pin(session))), 'export'),
    button(
      'CSV',
      () => {
        const current = pin(session);
        download('report.csv', pinned ? exportCSV(pinned, current) : exportCSV(current));
      },
      'csv',
    ),
  ];
  const tools = row(slow, stepButton, reset, record, pinButton, replayButton, ...files);
  tools.classList.add('poly-tools');
  const exitButton = button(t('Exit', 'Выход'), exit, 'exit');
  bar.append(setupButton, runButton, clock, tools, reportButton, exitButton, file);
  const meter = selectMap(
    {
      water: t('Water', 'Вода'),
      hp: t('Health', 'Прочность'),
      lots: t('Properties', 'Дома'),
      cp: t('CP', 'ОС'),
      damage: t('Damage', 'Урон'),
    },
    'water',
  );
  meter.setAttribute('aria-label', t('Live meter', 'Показатель'));
  const value = node('strong');
  const meterRow = row(status, meter, value);
  meterRow.classList.add('poly-meter');
  const mode = button(
    '',
    () => {
      if (session.cursor !== undefined) takeOver();
      else manual = !manual;
      clearInput();
      if (!session.paused) document.getElementById('street')?.focus({ preventScroll: true });
    },
    'mode',
  );
  const fire = button(
    t('Hold fire', 'Зажать огонь'),
    () => {
      hold = !hold;
    },
    'fire',
  );
  const swap = button(
    '',
    () => command({ kind: 'swap', slot: session.pair.active === 0 ? 1 : 0 }),
    'swap',
  );
  const drive = row(mode, fire, swap);
  drive.classList.add('poly-drive');
  root.append(bar, meterRow, drive, setup, reportHost, decisions, quick, ghost, notice);

  function presetEditor() {
    const spec = session.spec;
    const group = node('div', '', 'poly-preset');
    const id = choice(keys(presets), spec.fixture, (k) =>
      k === 'campaign' ? presets[k] : `${k} · ${presets[k]}`,
    );
    id.id = 'polygon-fixture';
    const variant = choice(FIXTURE_VARIANTS[spec.fixture], spec.variant, variantLabel);
    variant.id = 'polygon-variant';
    const seed = numeric(spec.seed, 0, 0xffffffff);
    const route = numeric(spec.route, 1, 6);
    const short = check(t('Short', 'Короткая смена'), spec.short);
    const horizon = numeric(spec.horizon, 1, 5184000);
    const bearing = selectMap(
      { N: t('North', 'Север'), E: t('East', 'Восток'), S: t('South', 'Юг'), W: t('West', 'Запад') },
      spec.transform?.bearing ?? 'N',
    );
    bearing.disabled =
      spec.fixture === 'F7' ||
      spec.fixture === 'F8' ||
      spec.fixture === 'campaign' ||
      spec.variant === 'car';
    const flank = check(
      t('Flank shot', 'Выстрел сбоку'),
      spec.fixture === 'F7' && spec.transform?.bearing === 'W',
    );
    flank.label.hidden = spec.fixture !== 'F7' || spec.encounter === 'receiver';
    function load(changeFixture = false) {
      const next = fixture(id.value as TrialSpec['fixture'], {
        seed: numberOf(seed),
        route: numberOf(route),
        short: short.control.checked,
        variant: changeFixture ? undefined : variant.value,
        bearing:
          changeFixture || bearing.disabled || variant.value === 'car'
            ? 'N'
            : (bearing.value as 'N' | 'E' | 'S' | 'W'),
        flank: !changeFixture && !variant.value.startsWith('receiver') && flank.control.checked,
      });
      replace(new TrialSession(next));
    }
    id.onchange = () => attempt(() => load(true));
    variant.onchange = () => attempt(() => load());
    group.append(
      field(t('Fixture', 'Сценарий'), id),
      field(t('Variant', 'Вариант'), variant),
      row(field(t('Seed', 'Сид'), seed), field(t('Ticks', 'Такты'), horizon)),
      button(t('Apply start', 'Применить старт'), () =>
        configure({ seed: numberOf(seed), horizon: numberOf(horizon) }),
      ),
    );
    setup.append(group);
    const street = section(t('Street & schedule', 'Улица и расписание'));
    const director = selectMap(
      { fixed: t('Fixed', 'По графику'), live: t('Live', 'Адаптивно') },
      spec.director,
    );
    const variation = numeric(spec.variationSeed, 0, 0xffffffff);
    const control = selectMap(
      {
        scripted: t('Script', 'Сценарий'),
        manual: t('Manual', 'Вручную'),
        reactive: t('Reactive', 'По ситуации'),
        optimized: t('Optimized', 'Под сборку'),
      },
      spec.control,
    );
    control.onchange = () =>
      attempt(() => configure({ control: control.value as TrialSpec['control'] }));
    street.append(
      field(t('Input policy', 'Управление'), control),
      row(field(t('Route', 'Маршрут'), route), field(t('Bearing', 'Курс'), bearing)),
      short.label,
      flank.label,
      button(t('Reload preset', 'Загрузить сценарий заново'), () => load()),
      field(t('Arrivals', 'Высадка'), director),
      field(t('Variation seed', 'Сид состава'), variation),
      button(t('Apply schedule', 'Применить график'), () =>
        configure({
          director: director.value as TrialSpec['director'],
          variationSeed: numberOf(variation),
        }),
      ),
    );
    for (const [index, lot] of spec.terrain.objectives.entries()) {
      const hp = numeric(lot.hp, 0, lot.capacity, 0.01);
      hp.onchange = () =>
        attempt(() => {
          const terrain = structuredClone(spec.terrain);
          terrain.objectives[index].hp = numberOf(hp);
          configure({ terrain });
        });
      street.append(field(`${lot.name} · HP`, hp));
    }
  }
  function equipment() {
    const { pair, kit, upgrades } = session.spec;
    const panel = section(t('Equipment', 'Снаряжение'), true);
    for (const slot of [0, 1] as const) {
      const nozzle = pair.slots[slot];
      const mod = pair.mutators[slot];
      const head = choice(NOZZLE_ORDER, nozzle);
      const mods = choice(
        keys(MUTATORS).filter((m) => compatible(nozzle, m) === m),
        mod,
      );
      head.id = `polygon-nozzle-${slot}`;
      mods.id = `polygon-mod-${slot}`;
      head.onchange = () => attempt(() => configure({ pair: equip(pair, slot, head.value) }));
      mods.onchange = () => attempt(() => configure({ pair: tune(pair, slot, mods.value) }));
      const use = button(`${slot + 1}`, () => configure({ pair: { ...pair, active: slot } }));
      use.title = t('Starting slot', 'Стартовый слот');
      use.setAttribute('aria-pressed', String(slot === pair.active));
      const group = row(use, field(t('Fitting', 'Насадка'), head), field(t('Mod', 'Модуль'), mods));
      group.classList.add('poly-pair');
      use.prepend(itemArt(`nozzle:${nozzle}`, 'mark'));
      panel.append(group);
      if (mod !== 'standard' || nozzle.startsWith('W')) {
        const label = mod === 'standard' ? name(nozzle) : name(mod);
        panel.append(node('small', label, 'poly-assembly-name'));
      }
    }
    const gear = section(t('Field Kit & upgrades', 'Комплект и улучшения'));
    const card = choice(keys(KIT), 'rotor');
    const upgrade = choice(keys(UPGRADES), 'width', (id) => UPGRADES[id].name);
    const level = numeric(0, 0, 100);
    function readLevel() {
      level.value = String(upgrades[upgrade.value as UpgradeId] ?? 0);
    }
    upgrade.onchange = readLevel;
    readLevel();
    gear.append(
      field(t('Field card', 'Карта'), card),
      button(t('Add card', 'Добавить карту'), () =>
        configure({ kit: [...kit, card.value as FieldCard], sandbox: true }),
      ),
    );
    for (const [index, id] of kit.entries())
      gear.append(
        button(t(`Remove ${name(id)}`, `Убрать: ${name(id)}`), () =>
          configure({ kit: kit.filter((_, i) => i !== index) }),
        ),
      );
    gear.append(
      field(t('Upgrade', 'Улучшение'), upgrade),
      field(t('Rank', 'Ранг'), level),
      button(t('Set rank', 'Задать ранг'), () =>
        configure({ upgrades: { ...upgrades, [upgrade.value]: numberOf(level) }, sandbox: true }),
      ),
    );
  }
  function economy() {
    const spec = session.spec;
    const panel = section(t('Mech, abilities & economy', 'Мех, способности и ресурсы'));
    const { player: p } = spec;
    const stats = {
      hp: numeric(p.hp, 0.01, 100000, 0.01),
      water: numeric(p.water, 0, p.tank, 0.01),
      tank: numeric(p.tank, 1, 10000),
      pulseCooldown: numeric(p.pulseCooldown, 0, 86400, 0.01),
      burstCooldown: numeric(p.burstCooldown, 0, 86400, 0.01),
      dashCooldown: numeric(p.dashCooldown, 0, 86400, 0.01),
    };
    const labels = {
      hp: 'HP',
      water: t('Water · L', 'Вода · л'),
      tank: t('Tank · L', 'Бак · л'),
      pulseCooldown: t('Pulse · s', 'Импульс · с'),
      burstCooldown: t('Counterjet · s', 'Контрструя · с'),
      dashCooldown: t('Dash · s', 'Рывок · с'),
    };
    const points = numeric(spec.points);
    const reserves = numeric(spec.reserves);
    const pressure = numeric(spec.pressure, 0, 100000, 0.01);
    const x = numeric(p.position.x, -36, 36, 0.01);
    const z = numeric(p.position.z, -36, 36, 0.01);
    stats.tank.oninput = () => {
      stats.water.max = stats.tank.value;
    };
    panel.append(row(field('X', x), field('Z', z)));
    for (const key of keys(stats)) panel.append(field(labels[key], stats[key]));
    panel.append(
      field(t('Community points', 'Очки сообщества'), points),
      field(t('Bottles', 'Баллоны'), reserves),
      field(t('Pressure', 'Давление'), pressure),
      button(t('Apply & reset', 'Применить и сбросить'), () => {
        const player = { ...p, position: { x: numberOf(x), z: numberOf(z) } };
        for (const key of keys(stats)) player[key] = numberOf(stats[key]);
        configure({
          player,
          points: numberOf(points),
          reserves: numberOf(reserves),
          pressure: numberOf(pressure),
          sandbox: true,
        });
      }),
    );
  }
  function bossParts() {
    const { receiver, yokai } = session.game;
    if (!receiver && !yokai) return;
    const panel = section(t('Boss parts', 'Детали босса'));
    const labels = {
      arm: t('Arm', 'Рука'),
      mask: t('Mask', 'Маска'),
      left: t('Left', 'Слева'),
      right: t('Right', 'Справа'),
      body: t('Case', 'Корпус'),
      core: t('Core', 'Ядро'),
    };
    function part(id: string, title: string, hp: number, max: number) {
      const value = numeric(session.spec.partHp?.[id] ?? hp, 0, max, 0.01);
      value.onchange = () =>
        attempt(() =>
          configure({ partHp: { ...session.spec.partHp, [id]: numberOf(value) }, sandbox: true }),
        );
      panel.append(field(`${title} · HP`, value));
    }
    if (yokai)
      for (const id of keys(yokai.parts)) {
        const p = yokai.parts[id];
        part(id, labels[id], p.hp, p.capacity);
      }
    if (receiver)
      for (const face of receiver.couplings)
        part(String(face.id), `${t('Coupling', 'Муфта')} ${face.id}`, face.hp, face.maxHp);
    panel.append(
      button(t('Restore parts', 'Восстановить детали'), () => configure({ partHp: undefined })),
    );
  }
  function placement() {
    const spec = session.spec;
    const panel = section(t('Actors & placement', 'Боты и постройки'));
    const unit = choice(keys(UNITS), 'clerk');
    const variant = selectMap(
      {
        normal: t('Regular', 'Обычный'),
        roller: t('Roller', 'Каток'),
        escort: t('Escort', 'Эскорт'),
        airdrop: t('Air drop', 'Десант'),
        landed: t('Landed', 'Высадка'),
      },
      'normal',
    );
    const controller = selectMap(
      {
        fixed: t('Fixed', 'Мишень'),
        passive: t('Passive', 'Пассивный'),
        approach: t('Approach', 'Маршрут'),
        recorded: t('Recorded', 'По записи'),
        ai: t('Full AI', 'Полный ИИ'),
      },
      'ai',
    );
    const movement = node('textarea');
    movement.value = '0 1 0\n60 0 1';
    const directions = field(t('Tick, X, Z per line', 'Такт, X, Z по строкам'), movement);
    directions.hidden = true;
    const viaX = numeric(spec.player.position.x, -36, 36, 0.01);
    const viaZ = numeric(spec.player.position.z, -36, 36, 0.01);
    const waypoint = row(field(t('Via X', 'Через X'), viaX), field(t('Via Z', 'Через Z'), viaZ));
    waypoint.hidden = true;
    controller.onchange = () => {
      directions.hidden = controller.value !== 'recorded';
      waypoint.hidden = controller.value !== 'approach';
    };
    const x = numeric(spec.player.position.x, -36, 36, 0.01);
    const z = numeric(spec.player.position.z - 4, -36, 36, 0.01);
    const count = numeric(1, 1, 192);
    const spacing = numeric(30, 0, 5184000);
    const tick = numeric(0, 0, spec.horizon - 1);
    const facing = numeric(0, -360, 360);
    const hp = numeric(UNITS.clerk.hp, 0.01, 100000, 0.01);
    const target = choice(
      ['mech', ...spec.terrain.objectives.map((_, i) => `property:${i}`)],
      'mech',
      (id) =>
        id === 'mech' ? t('Mech', 'Мех') : spec.terrain.objectives[Number(id.split(':')[1])].name,
    );
    const build = choice(keys(BUILD), 'barrier');
    const position = () => ({ x: numberOf(x), z: numberOf(z) });
    function preview() {
      ghostAt = position();
      ghostRadius = session.game.rules.enemy[unit.value as EnemyKind].radius;
    }
    unit.onchange = () => {
      hp.value = String(session.game.rules.enemy[unit.value as EnemyKind].hp);
      attempt(preview);
    };
    variant.onchange = () => {
      if (variant.value === 'airdrop') unit.value = 'courier';
      if (variant.value === 'roller') unit.value = 'dozer';
      hp.value = String(session.game.rules.enemy[unit.value as EnemyKind].hp);
    };
    x.onchange = z.onchange = () => attempt(preview);
    const locate = button(
      t('Pick street tile', 'Выбрать клетку'),
      () => {
        pause();
        setPanels(false, false);
        pick = (p) => {
          x.value = String(Math.floor(p.x) + 0.5);
          z.value = String(Math.floor(p.z) + 0.5);
          preview();
          setPanels(true, false);
        };
        root.classList.add('poly-picking');
        tell(t('Tap a tile. Esc cancels.', 'Выбери клетку. Esc — отмена.'));
      },
      'pick',
    );
    function place() {
      const kind = unit.value as EnemyKind;
      let id = 1;
      while (spec.spawns.some((s) => s.id.split(':')[0] === `custom-${id}`)) id++;
      const commands = controller.value === 'recorded' ? recordedCommands(movement.value) : undefined;
      const spawn: SpawnSpec = {
        id: `custom-${id}`,
        kind,
        position: position(),
        variant: variant.value as SpawnSpec['variant'],
        controller: controller.value as SpawnSpec['controller'],
        facing: (numberOf(facing) * Math.PI) / 180,
        tick: numberOf(tick),
        spacing: numberOf(spacing),
        hp: numberOf(hp),
        count: numberOf(count),
        target: target.value,
        commands,
        ...(controller.value === 'approach'
          ? { waypoints: [{ x: numberOf(viaX), z: numberOf(viaZ) }] }
          : {}),
      };
      const arrivals =
        spawn.variant === 'airdrop'
          ? Array.from({ length: DROP_COUNT }, (_, index) => ({
              ...spawn,
              id: `${spawn.id}:${index + 1}`,
              position: { ...spawn.position, x: spawn.position.x + index - Math.floor(DROP_COUNT / 2) },
            }))
          : [spawn];
      configure({ spawns: [...spec.spawns, ...arrivals] });
    }
    panel.append(
      locate,
      row(field('X', x), field('Z', z)),
      field(t('Machine', 'Бот'), unit),
      field(t('Role', 'Роль'), variant),
      field(t('Controller', 'Управление'), controller),
      directions,
      waypoint,
      field(t('Target', 'Цель'), target),
      row(field('HP', hp), field(t('Facing °', 'Курс °'), facing)),
      row(field(t('Count', 'Число'), count), field(t('Interval', 'Интервал'), spacing)),
      field(t('Tick', 'Такт'), tick),
      button(t('Confirm actor', 'Добавить бота'), place, 'place'),
    );
    panel.append(
      field(t('Structure', 'Постройка'), build),
      button(t('Place structure', 'Построить'), () => {
        const kind = build.value as BuildKind;
        const hp = session.game.rules.build[kind].hp;
        configure({ deployables: [...spec.deployables, { kind, ...position(), hp, capacity: hp }] });
      }),
    );
    for (const item of spec.deployables)
      panel.append(
        button(
          t(`Remove ${name(item.kind)}`, `Убрать: ${name(item.kind)}`) + ` (${item.x}, ${item.z})`,
          () => configure({ deployables: spec.deployables.filter((d) => d !== item) }),
        ),
      );
    const drops = new Set<number>();
    for (const item of spec.spawns) {
      if (item.variant === 'airdrop') {
        if (drops.has(item.tick)) continue;
        drops.add(item.tick);
        panel.append(
          button(t(`Remove airdrop · ${item.tick}`, `Убрать десант · ${item.tick}`), () =>
            configure({
              spawns: spec.spawns.filter((d) => d.variant !== 'airdrop' || d.tick !== item.tick),
            }),
          ),
        );
      } else
        panel.append(
          button(t(`Remove ${item.id}`, `Убрать: ${item.id}`) + ` · ${name(item.kind)}`, () =>
            configure({ spawns: spec.spawns.filter((d) => d !== item) }),
          ),
        );
    }
  }
  function changeRule(d: RuleDescriptor, value: unknown) {
    const previous = session.game;
    const before = ruleValue(session.game.rules, d.key);
    const tick = session.combatTick;
    edit(session, [{ key: d.key, kind: d.kind, value } as RuleEdit]);
    edited = true;
    history = undefined;
    if (session.game !== previous) {
      clearInput();
      renderSetup();
    } else if (d.kind === 'number') {
      for (const field of root.querySelectorAll<HTMLInputElement>(`[data-rule="${d.key}"]`))
        field.value = String(value);
    }
    tell(
      `${d.name}: ${JSON.stringify(before)} → ${JSON.stringify(value)} ${d.unit} · ${timing[d.timing]} · ${t('tick', 'такт')} ${tick}`,
    );
  }
  function ruleField(d: RuleDescriptor, live = false) {
    const current = ruleValue(session.game.rules, d.key);
    if (d.kind === 'number') {
      const control = numeric(Number(current), d.min, d.max, d.step);
      control.dataset.rule = d.key;
      control.onchange = () => attempt(() => changeRule(d, numberOf(control)));
      return field(`${live ? name(d.key.split('.')[1]) + ' · ' : ''}${d.name} ${d.unit}`, control);
    }
    if (d.kind === 'toggle') {
      const toggle = check(d.name, Boolean(current));
      toggle.control.onchange = () => attempt(() => changeRule(d, toggle.control.checked));
      return toggle.label;
    }
    if (d.kind === 'choice') {
      const control = choice(d.choices, String(current), (id) =>
        id === 'fixed' ? t('Fixed', 'По графику') : t('Live', 'Адаптивно'),
      );
      control.onchange = () => attempt(() => changeRule(d, control.value));
      return field(d.name, control);
    }
    const recipe = node('div');
    const parts = node('div');
    const add = (part: string, rank: number) => {
      const id = choice(keys(KIT), part as FieldCard);
      const amount = numeric(rank, 1, 3);
      const line = row(
        id,
        amount,
        button(t('Remove', 'Убрать'), () => line.remove()),
      );
      parts.append(line);
    };
    if (Array.isArray(current)) for (const [part, rank] of current) add(part, rank);
    recipe.append(
      parts,
      button(t('Add part', 'Добавить деталь'), () => add('rotor', 1)),
      button(t('Apply recipe', 'Применить рецепт'), () =>
        changeRule(
          d,
          [...parts.children].map((line) => [
            line.querySelector('select')!.value,
            numberOf(line.querySelector('input')!),
          ]),
        ),
      ),
    );
    return recipe;
  }
  function renderQuick() {
    quick.replaceChildren();
    if (pinnedRule)
      quick.append(
        ruleField(pinnedRule, true),
        button(t('Unpin', 'Снять'), () => {
          pinnedRule = undefined;
          renderQuick();
        }),
      );
  }
  function ruleEditor() {
    const panel = section(t('Rules & live tuning', 'Правила и настройка на ходу'), true);
    const search = node('input');
    search.type = 'search';
    search.placeholder = t('Needle, M01, HP…', 'Игла, M01, HP…');
    const filters = {
      all: t('All rules', 'Все правила'),
      equipment: t('Equipment', 'Снаряжение'),
      actors: t('Actors', 'Боты'),
      street: t('Streets', 'Улицы'),
      abilities: t('Abilities', 'Способности'),
      economy: t('Economy', 'Ресурсы'),
    };
    const category = selectMap(filters, 'all');
    const list = node('select');
    list.id = 'polygon-rule';
    const current = node('div');
    const reset = (key?: string) => {
      restoreDefaults(session, key);
      history = undefined;
      edited = true;
      renderSetup();
    };
    function show() {
      current.replaceChildren();
      const d = RULE_DESCRIPTORS.find((d) => d.key === list.value);
      if (!d) {
        current.append(t('No matching rules', 'Нет подходящих правил'));
        return;
      }
      selectedRule = d;
      const meta = node('small', `${d.key} · ${timing[d.timing]}`);
      current.append(meta, ruleField(d));
      if (d.kind === 'number' && d.timing !== 'reset')
        current.append(
          button(
            t('Pin adjustment', 'Закрепить параметр'),
            () => {
              pinnedRule = d;
              renderQuick();
            },
            'pin-rule',
          ),
        );
      current.append(
        button(t('Restore value', 'Вернуть значение'), () => reset(d.key)),
        button(t('Restore family', 'Сбросить группу'), () => reset(d.key.split('.')[0])),
      );
    }
    function filter() {
      const term = search.value.trim().toLowerCase();
      const options: HTMLOptionElement[] = [];
      for (const d of RULE_DESCRIPTORS) {
        const [family, id] = d.key.split('.');
        const machine = family === 'mechanic' && /^[AS]/.test(id);
        const group = machine ? 'actors' : (ruleGroup[family] ?? 'equipment');
        const label = `${name(id)} · ${d.name}`;
        if (category.value !== 'all' && category.value !== group) continue;
        if (term && !`${label} ${d.key} ${d.unit}`.toLowerCase().includes(term)) continue;
        options.push(new Option(label, d.key, false, d.key === selectedRule.key));
      }
      list.replaceChildren(...options);
      show();
    }
    category.onchange = search.oninput = filter;
    list.onchange = show;
    panel.append(
      field(t('Group', 'Группа'), category),
      field(t('Search', 'Поиск'), search),
      field(t('Rule', 'Правило'), list),
      current,
      button(t('Undo', 'Отменить'), () => {
        undo(session);
        history = undefined;
        renderSetup();
      }),
      button(t('Use current edits as starting settings', 'Начинать с текущими правками'), () => {
        useCurrent(session);
        replace(session);
      }),
      button(t('Reset to defaults', 'Вернуть исходные правила'), () => reset()),
    );
    filter();
  }
  const people: Participant[] = [];
  let recognitionMode = false;
  const notes = new Map<string, string>();
  function humanTrials() {
    const panel = section(t('Manual trial queue', 'Очередь испытаний'));
    const label = node('input');
    label.maxLength = 40;
    const input = selectMap({ mouse: t('Mouse', 'Мышь'), touch: t('Touch', 'Сенсор') }, 'mouse');
    const experience = selectMap(
      { new: t('New', 'Новичок'), returning: t('Returning', 'С опытом') },
      'new',
    );
    const reduced = check(t('Reduced effects', 'Меньше эффектов'));
    const recognition = check(t('First recognition', 'Первое знакомство'), recognitionMode);
    const queue = node('div');
    const order = () => humanQueue(people, session.spec.seed, recognition.control.checked);
    function draw() {
      queue.replaceChildren();
      for (const { person, order: arm, practiceSeed } of order()) {
        const note = node('textarea');
        note.value = notes.get(person.label) ?? '';
        note.placeholder = t('Tell, outcome or disconnect', 'Признак атаки, результат или обрыв');
        note.oninput = () => notes.set(person.label, note.value);
        const remove = button(t('Remove', 'Убрать'), () => {
          people.splice(
            people.findIndex((p) => p.label === person.label),
            1,
          );
          notes.delete(person.label);
          draw();
        });
        queue.append(
          field(`${person.label} · ${arm} · ${t('Practice', 'Тренировка')} ${practiceSeed}`, note),
          remove,
        );
      }
    }
    recognition.control.onchange = () => {
      recognitionMode = recognition.control.checked;
      draw();
    };
    panel.append(
      field(t('Anonymous ID', 'Код участника'), label),
      field(t('Input', 'Устройство'), input),
      field(t('Experience', 'Опыт'), experience),
      reduced.label,
      recognition.label,
      button(t('Add participant', 'Добавить участника'), () => {
        const id = label.value.trim();
        if (!id || people.some((p) => p.label === id))
          throw new Error(t('Use a unique ID', 'Укажи уникальный код'));
        people.push({
          label: id,
          input: input.value as Participant['input'],
          experience: experience.value as Participant['experience'],
          short: session.spec.short,
          reduced: reduced.control.checked,
        });
        label.value = '';
        draw();
      }),
      queue,
      button(t('Export notes', 'Сохранить заметки'), () =>
        download(
          'participants.json',
          JSON.stringify(
            order().map((entry) => ({ ...entry, notes: notes.get(entry.person.label) ?? '' })),
          ),
        ),
      ),
    );
    if (people.length) draw();
  }
  function renderSetup() {
    const offset = setup.scrollTop;
    setup.replaceChildren();
    if (!session.spec.encounter) details.delete(t('Boss parts', 'Детали босса'));
    presetEditor();
    equipment();
    bossParts();
    ruleEditor();
    placement();
    economy();
    humanTrials();
    renderQuick();
    setup.scrollTop = offset;
  }
  let decisionKey = '';
  function decide() {
    const game = session.game;
    const cards = game.survivors.choices;
    const key = [
      game.phase,
      game.survivors.pending,
      ...cards,
      ...game.choices,
      session.cursor !== undefined,
      !!session.reason,
    ].join(':');
    if (key === decisionKey) return;
    decisionKey = key;
    decisions.replaceChildren();
    if (session.reason || session.cursor !== undefined) return;
    if (cards.length) {
      for (const card of cards)
        decisions.append(button(name(card), () => command({ kind: 'choose', card })));
      decisions.append(
        button(t('Later', 'Позже'), () => command({ kind: 'later' })),
        button(t('Reroll', 'Заменить'), () => command({ kind: 'reroll' })),
      );
    } else if (game.phase === 'upgrade') {
      for (const upgrade of game.choices)
        decisions.append(button(UPGRADES[upgrade].name, () => command({ kind: 'upgrade', upgrade })));
    } else {
      if (game.survivors.pending)
        decisions.append(
          button(t('Open Field Kit', 'Открыть комплект'), () => command({ kind: 'openDraft' })),
        );
      if (game.phase === 'prep')
        decisions.append(button(t('Start wave', 'Начать волну'), () => command({ kind: 'skip' })));
    }
  }
  let observed: TrialSession['ledger'] | undefined;
  let eventIndex = 0,
    damage = 0;
  function readMeter() {
    const { game, ledger } = session;
    if (observed !== ledger) {
      observed = ledger;
      eventIndex = damage = 0;
    }
    while (eventIndex < ledger.events.length) {
      const e = ledger.events[eventIndex++];
      if (e.kind === 'impact' && ['unit', 'coupling', 'yokaiPart'].includes(e.pool))
        damage += e.effective;
      if (e.kind === 'edit') edited = true;
    }
    switch (meter.value) {
      case 'damage':
        return `${decimal(damage, 2)} HP`;
      case 'hp':
        return `${decimal(game.player.hp, 1)} HP`;
      case 'lots':
        return `${decimal(
          game.map.objectives.reduce((sum, o) => sum + o.hp, 0),
          1,
        )} HP`;
      case 'cp':
        return String(game.points);
      default:
        return `${decimal(game.player.water, 2)} ${t('L', 'л')}`;
    }
  }
  function refresh() {
    const { paused, combatTick, reason, conflict, spec } = session;
    runButton.textContent = paused ? t('Run', 'Пуск') : t('Pause', 'Пауза');
    runButton.disabled = stepButton.disabled = !!reason;
    stepButton.disabled ||= !paused;
    replayButton.disabled = !pinned;
    pinButton.setAttribute('aria-pressed', String(!!pinned));
    slow.setAttribute('aria-pressed', String(session.speed === 0.25));
    clock.textContent = `${decimal(combatTick / 60, 2)} ${t('s', 'с')}`;
    clock.title = `${combatTick} / ${spec.horizon}`;
    value.textContent = readMeter();
    const end = {
      horizon: t('Done', 'Готово'),
      clear: t('Clear', 'Чисто'),
      defeat: t('Defeat', 'Поражение'),
      victory: t('Victory', 'Победа'),
      encounter: t('Complete', 'Завершено'),
    };
    status.textContent = [
      spec.fixture,
      reason ? end[reason] : paused ? t('Paused', 'Пауза') : '',
      spec.sandbox ? t('Sandbox', 'Песочница') : '',
      edited ? t('Edited', 'Правки') : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const autoLabel = {
      manual: t('Script', 'Сценарий'),
      scripted: t('Script', 'Сценарий'),
      reactive: t('Reactive', 'По ситуации'),
      optimized: t('Optimized', 'Под сборку'),
    };
    mode.textContent =
      session.cursor !== undefined
        ? t('Take over', 'Перехватить')
        : manual
          ? t('Manual', 'Вручную')
          : autoLabel[spec.control];
    record.setAttribute('aria-pressed', String(manual && !paused));
    record.disabled = !!reason;
    fire.setAttribute('aria-pressed', String(hold));
    fire.disabled = swap.disabled = session.cursor !== undefined || !!reason;
    swap.textContent = `${session.pair.active + 1} · ${name(session.game.player.nozzle)}`;
    if (conflict)
      tell(`${t('Spawn blocked', 'Высадка заблокирована')}: ${conflict.id} · ${conflict.reason}`, true);
    decide();
    if (!reportHost.hidden) report.update(session, pinned);
  }
  const screen = { x: 0, z: 0 },
    edge = { x: 0, z: 0 };
  function drawGhost() {
    if (ghost.hidden === !!ghostAt) ghost.hidden = !ghostAt;
    if (!ghostAt) return;
    streets.project(ghostAt, screen);
    streets.project({ x: ghostAt.x + ghostRadius, z: ghostAt.z + ghostRadius }, edge);
    Object.assign(ghost.style, {
      left: `${screen.x}px`,
      top: `${screen.z}px`,
      width: `${2 * Math.abs(edge.x - screen.x)}px`,
      height: `${2 * Math.abs(edge.z - screen.z)}px`,
    });
  }
  function keydown(event: KeyboardEvent) {
    const target = event.target;
    if (target instanceof Element && target.closest('input,select,textarea,[contenteditable]')) {
      event.stopImmediatePropagation();
      return;
    }
    if (event.code !== 'Escape' && event.code !== 'Period') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.repeat) return;
    attempt(() => {
      if (event.code === 'Period') {
        if (session.paused) step();
        return;
      }
      pause();
      cancelPick();
      if (compact.matches) setPanels(false, false);
    });
  }
  window.addEventListener('keydown', keydown, { capture: true, signal });
  window.addEventListener(
    'pointerdown',
    (event) => {
      if (!pick || root.contains(event.target as Node)) return;
      event.stopImmediatePropagation();
      event.preventDefault();
      const point = streets.aim(event.clientX, event.clientY);
      if (!point) return;
      const selected = pick;
      cancelPick();
      attempt(() => selected(point));
    },
    { capture: true, signal },
  );
  compact.addEventListener('change', () => setPanels(!compact.matches, !compact.matches), { signal });
  meter.onchange = refresh;
  renderSetup();
  setPanels(!compact.matches, !compact.matches);
  document.body.append(root);
  refresh();
  let elapsed = 0;
  return {
    get session() {
      return session;
    },
    pause,
    frame(dtSeconds, getInput) {
      readInput = getInput;
      drawGhost();
      if (session.paused) return;
      try {
        session.play(dtSeconds, input);
      } catch (error) {
        failed(error);
      }
      elapsed += dtSeconds;
      if (elapsed >= 0.1 || session.paused) {
        elapsed = 0;
        refresh();
      }
    },
    dispose() {
      lifetime.abort();
      streets.selectActor(undefined);
      root.remove();
      clearInput();
    },
  };
}
