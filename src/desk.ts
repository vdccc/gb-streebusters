import { mountBuildHelp } from './build-help';
import { environmentBrief } from './civic';
import { itemArt, replayArt, stampUpgrade } from './upgrade-art';
import { ControlsHelp } from './controls-help';
import type { Dashboard } from './dashboard';
import './streak.css';
import { graphicsMode, type GraphicsMode } from './graphics';
import { MECH_REPAIR } from './game';
import type { BuildFeedback } from './build-guide';
import { BOSSES, BOSS_TACTICS, BUILD, CLANKER, DISTRICTS, POLICY, UPGRADES } from './content';
import { decimal, language, t } from './i18n';
import { bearingLabel } from './landing';
import { approach, receiverAction, threatenedLot } from './expansion/hud';
import { cranePartName } from './spider-crane';
import { CAMPAIGN_WAVES, EXTRA_DISTRICTS } from './progression';
import { CALL_ORDER } from './calls';
import './expansion/hud.css';
import type { BuildKind, GameView, Phase, UpgradeId } from './model';
import { surroundingFor } from './world';

export type Settings = {
  volume: number;
  sensitivity: number;
  stickScale: number;
  reduced: boolean;
  subtitles: boolean;
  graphics: GraphicsMode;
};
export type DeskActions = {
  start: (short: boolean) => void;
  resume: () => void;
  pause: () => void;
  openBench: () => void;
  menu: () => void;
  restart: () => void;
  skip: () => void;
  select: (kind: BuildKind) => void;
  upgrade: (id: UpgradeId) => void;
  repairProperties: (index?: number) => void;
  repairMech: (site: 'field' | 'upgrade') => void;
  settings: (patch: Partial<Settings>) => void;
  nextTrack: () => boolean;
  hasNextTrack: () => boolean;
  hasMusic: () => boolean;
  closeHelper: () => void;
};

export type PausePanel = 'settings' | 'bench';
type Overlay = PausePanel | 'briefing' | 'helper' | 'upgrade' | 'stamp' | 'evacuation' | 'summary';
type Surface = Overlay | 'dispatch' | 'field';

const PHASE: Record<Phase, string> = {
  prep: t('Prep', 'Подготовка'),
  combat: t('Defense', 'Оборона'),
  upgrade: t('Equipment', 'Снаряжение'),
  eviction: t('Rezoned', 'Перепланировка'),
  defeat: t('Evacuation', 'Эвакуация'),
  summary: t('Report', 'Отчёт'),
};
const TOOLS = ['planter', 'barrier', 'sprinkler', 'tap', 'cabinet'] as const;
const CP = t('CP', 'ГО');
const HP = t('HP', 'ед.');
const TERRAIN = { island: t('island', 'остров'), canyon: t('canyon', 'каньон') };
const SPEAKERS: Record<string, string> = {
  Dispatch: t('Dispatch', 'Диспетчер'),
  Neon: t('Neon', 'Неон'),
  Hydrogen: t('Hydrogen', 'Водород'),
};
const numbers = new Intl.NumberFormat(language);
const formatNumber = (value: number) => numbers.format(Math.round(value));
const formatPercent = (value: number) => `${Math.round(value * 100)}%`;
const touchMode = () => document.documentElement.classList.contains('touch-play');

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

function text(node: HTMLElement, value: string): void {
  if (node.textContent !== value) node.textContent = value;
}

function hide(node: HTMLElement, hidden: boolean): void {
  if (node.hidden !== hidden) node.hidden = hidden;
}

function label<T = string>(id: string, render: (value: T) => string = String) {
  const node = el(id);
  let previous: T;
  return (value: T) => {
    if (value === previous) return;
    previous = value;
    text(node, render(value));
  };
}

function button(id: string, handler: () => void): void {
  el(id).addEventListener('click', handler);
}

function clock(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}

function meter(node: HTMLProgressElement, value: number, max: number): void {
  if (node.max !== max) node.max = max;
  if (node.value !== value) node.value = value;
}

function setPressed(node: HTMLButtonElement, pressed: boolean): void {
  const value = pressed ? 'true' : 'false';
  if (node.getAttribute('aria-pressed') !== value) node.setAttribute('aria-pressed', value);
}

function addText(parent: HTMLElement, tag: string, value: string, className = ''): HTMLElement {
  const child = document.createElement(tag);
  if (className) child.className = className;
  child.textContent = value;
  parent.append(child);
  return child;
}

function createButton(parent: HTMLElement, className = ''): HTMLButtonElement {
  const choice = document.createElement('button');
  choice.type = 'button';
  choice.className = className;
  parent.append(choice);
  return choice;
}

type ToolButton = { choice: HTMLButtonElement; kind: BuildKind; cost: number };

function mountTool(
  parent: HTMLElement,
  kind: BuildKind,
  index: number,
  select: DeskActions['select'],
): ToolButton {
  const tool = BUILD[kind];
  const choice = createButton(parent, 'build-button');
  choice.dataset.kind = kind;
  const price = language === 'ru' ? `городские очки: ${tool.cost}` : `${tool.cost} civic points`;
  choice.setAttribute('aria-label', `${tool.name}, ${price}`);
  choice.setAttribute('aria-description', tool.description);
  choice.setAttribute('aria-pressed', 'false');

  choice.append(itemArt(`build:${kind}`, 'mark'));

  const key = String(index + 1);
  choice.setAttribute('aria-keyshortcuts', key);
  addText(choice, 'kbd', key).setAttribute('aria-hidden', 'true');
  addText(choice, 'span', tool.name, 'tool-name');
  addText(choice, 'span', `${tool.cost} ${CP}`, 'tool-cost');
  choice.addEventListener('click', () => select(kind));
  return { choice, kind, cost: tool.cost };
}

type ObjectiveGauge = {
  repair: HTMLButtonElement;
  row: HTMLElement;
  value: HTMLElement;
  bar: HTMLProgressElement;
  alert: HTMLElement;
  shown: number;
};

const SHORT_PROPERTY = {
  croatia: [t('Marina', 'Порт'), t('Post', 'Почта'), t('Market', 'Рынок')],
  europe: [t('Co-op', 'Жильё'), t('Depot', 'Депо'), t('Union', 'Союз')],
  canada: [t('Northbank', 'Берег'), t('Maple', 'Клён'), t('Library', 'Библ.')],
  lockworks: [t('West shed', 'Зап. склад'), t('East shed', 'Вост. склад'), t('Locks', 'Шлюзы')],
  exchange: [t('West depot', 'Зап. депо'), t('East depot', 'Вост. депо'), t('Sorting', 'Сортир.')],
  spillway: [t('West home', 'Зап. дом'), t('East home', 'Вост. дом'), t('Pump', 'Насос')],
};

function mountObjective(
  parent: HTMLElement,
  map: GameView['map'],
  index: number,
  restore: DeskActions['repairProperties'],
): ObjectiveGauge {
  const { name } = map.objectives[index];
  const row = document.createElement('div');
  row.className = 'objective';
  row.append(itemArt(`objective:${map.district}:${index as 0 | 1 | 2}`, 'mark'));
  addText(row, 'span', name, 'objective-full');
  const short = SHORT_PROPERTY[map.district][index];
  addText(row, 'span', short, 'objective-short').setAttribute('aria-hidden', 'true');
  row.title = name;
  const value = addText(row, 'strong', '');
  const bar = document.createElement('progress');
  bar.setAttribute('aria-label', language === 'ru' ? `${name}: прочность` : `${name} integrity`);
  row.append(bar);
  const alert = addText(row, 'span', '', 'sr-only');
  alert.setAttribute('role', 'status');
  const repair = createButton(el('repair-items'), 'property-repair');
  repair.addEventListener('click', () => restore(index));
  parent.append(row);
  return { repair, row, value, bar, alert, shown: -1 };
}

type Yokai = NonNullable<GameView['yokai']>;

const YOKAI_ACTIONS = {
  slash: t('Slash', 'Взмах'),
  thrust: t('Thrust', 'Укол'),
  spin: t('Spin', 'Вихрь'),
  flame: t('Flame', 'Пламя'),
  draw: t('Drawing sword', 'Обнажает меч'),
  recover: t('Recovering', 'Приходит в себя'),
} as const;

function yokaiAction(boss: Yokai): string {
  const { action, winding, parts, parry } = boss;
  if (boss.countering) return t('Counterthrust', 'Ответный укол');
  if (boss.counterCharge > 0) {
    return `${t('Counter', 'Контратака')} ${Math.floor(boss.counterCharge * 100)}%`;
  }
  if (action === 'hunt' || action === 'guard') {
    if (parry > 0) return t('Deflected', 'Отбито');
    return parts.arm.hp > 0 ? t('Front guard', 'Блок спереди') : t('Damaged guard', 'Блок ослаблен');
  }
  const attack = YOKAI_ACTIONS[action];
  if (!winding) return attack;
  return language === 'ru' ? `Замах: ${attack}` : `${attack} windup`;
}

class YokaiHud {
  private panel = el('yokai-hud');
  private stage = label('yokai-stage');
  private action = label('yokai-action');
  private target = label('yokai-target');
  private center = el<HTMLProgressElement>('yokai-center');
  private sides = (['left', 'mask', 'arm', 'right'] as const).map((part) => ({
    part,
    bar: el<HTMLProgressElement>(`yokai-${part}`),
  }));

  draw(boss: Yokai | undefined, combat: boolean): void {
    hide(this.panel, !boss);
    if (!boss) return;
    const { parts, berserk, action, winding } = boss;
    const exposed = parts.body.hp <= 0 && action !== 'draw';
    const target = exposed ? parts.core : parts.body;
    this.target(exposed ? t('Cards', 'Карты') : t('Case', 'Корпус'));
    meter(this.center, Math.max(0, target.hp), target.capacity);
    for (const { part, bar } of this.sides) {
      const { hp, capacity } = parts[part];
      meter(bar, Math.max(0, hp), capacity);
    }

    this.panel.toggleAttribute('data-exposed', exposed);
    if (!combat) return;
    const armor = berserk ? t('Berserk', 'Ярость') : t('Armored', 'В броне');
    this.stage(action === 'draw' ? t('Case opening', 'Корпус открыт') : armor);
    this.action(yokaiAction(boss));
    this.panel.toggleAttribute('data-winding', winding);
  }
}

class ReceiverHud {
  private panel = el('receiver-hud');
  private action = label('receiver-action');
  private risk = label('receiver-risk');
  private time = label<number>('receiver-time', (tenths) =>
    tenths < 0 ? '' : `${decimal(tenths / 10, 1)}${t('s', ' с')}`,
  );
  private branches = [1, 2, 3].map((id) => {
    const bar = el<HTMLProgressElement>(`receiver-${id}`);
    const name = cranePartName(id as 1 | 2 | 3);
    bar.setAttribute('aria-label', name);
    bar.title = name;
    return bar;
  });

  draw({ receiver, phase }: GameView) {
    hide(this.panel, !receiver);
    if (!receiver) return;
    const prep = phase === 'prep';
    const state = prep ? 'prep' : receiver.phase;
    if (this.panel.dataset.phase !== state) this.panel.dataset.phase = state;
    this.action(prep ? t('Break 3 crane locks', 'Разбей 3 замка крана') : receiverAction(receiver));
    this.time(prep ? -1 : Math.ceil(receiver.remaining / 6));
    const index = threatenedLot(receiver);
    const lot = SHORT_PROPERTY.spillway[index];
    this.risk(!prep && lot ? t(`At risk: ${lot}`, `Угроза: ${lot}`) : '');
    for (const face of receiver.couplings) {
      const bar = this.branches[face.id - 1];
      meter(bar, face.hp, face.maxHp);
      bar.parentElement!.toggleAttribute('data-open', face === receiver.active);
      bar.parentElement!.toggleAttribute('data-broken', !face.hp);
    }
  }
}

class FieldHud {
  private root = el('hud');
  private skip = el('prep-actions');
  private bench = el('open-bench');
  private repair = el<HTMLButtonElement>('repair-mech');
  private repairQuote = el('repair-mech-quote');
  private yokai = new YokaiHud();
  private phase = label('phase-name');
  private receiver = new ReceiverHud();
  private wave = label<number | string>('wave-number', (value) =>
    typeof value === 'number' ? `${t('Wave', 'Волна')} ${value}` : value,
  );
  private waveLimit = label<number>('wave-limit', (max) => (max ? `/${max}` : ''));
  private mobileWave = label('mobile-wave-number');
  private mobileWaveLimit = label<number>('mobile-wave-limit', (max) => (max ? `/${max}` : ''));
  private clock = el('wave-clock');
  private time = label('wave-clock', clock);
  private districtTag = el('district-tag');
  private districtMotif = label('district-motif');
  private districtBearings = label('district-bearings');
  private districtName = label('district-name');
  private readonly chain = el('scrap-chain');
  private readonly chainCount = label<number>('scrap-chain-count', (count) => `${count}×`);
  private readonly chainLabel = label('scrap-chain-label');
  private chainProgress = -1;
  private wideRepairs = false;
  private repairs = el<HTMLDetailsElement>('repairs');
  private repairAll = el<HTMLButtonElement>('repair-all');
  private objectives = el('objective-list');
  private trackedObjectives: GameView['map']['objectives'] | null = null;
  private gauges: ObjectiveGauge[] = [];
  private build = el('build-tools');
  private tools: ToolButton[];
  private effect = label('build-effect');
  private price = label<number>('build-price', (cost) => (cost ? `${cost} ${CP}` : ''));
  private hint = label('build-hint');
  private interaction = el('interaction');
  private interactionKey = el('interaction-key');
  private interactionMarks = {
    refill: itemArt('action:refill', 'mark'),
    repair: itemArt('action:repair', 'mark'),
    helper: itemArt('action:clanker', 'mark'),
    pickup: itemArt('action:fragrance', 'mark'),
  };
  private interactionMark?: SVGSVGElement;
  private interactionLabel = label('interaction-label');
  private notice = el('notice');
  private noticeSpeaker = label('notice-speaker');
  private noticeText = label('notice-text');
  private policy = el('policy-notice');
  private policyText = label('policy-text');

  constructor(
    private readonly actions: DeskActions,
    private readonly dashboard: Dashboard,
  ) {
    const toolbar = el('build-buttons');
    this.tools = TOOLS.map((kind, index) => mountTool(toolbar, kind, index, actions.select));
    mountBuildHelp(toolbar);
    button('repair-all', () => actions.repairProperties());
    button('skip-prep', actions.skip);
    button('open-bench', actions.openBench);
    this.repair.querySelector('strong')!.prepend(itemArt('action:repair', 'mark'));
    button('repair-mech', () => actions.repairMech('field'));
    button('pause-game', actions.pause);
  }

  draw(game: GameView, subtitles: boolean, placement: BuildFeedback): void {
    const { phase, yokai, receiver } = game;
    const duel = !!(yokai || receiver);
    const elapsed = duel && phase === 'combat';
    const district = DISTRICTS[game.map.district];
    if (this.root.dataset.phase !== phase) this.root.dataset.phase = phase;
    this.root.toggleAttribute('data-yokai', !!yokai);
    this.yokai.draw(yokai, elapsed);
    this.receiver.draw(game);
    hide(this.districtTag, phase !== 'prep' || duel);
    if (phase === 'prep' && !duel) {
      this.districtMotif(TERRAIN[game.map.surrounding]);
      this.districtBearings(`${bearingLabel(approach(game, 0))} / ${bearingLabel(approach(game, 1))}`);
    }
    this.districtName(district.site);
    this.phase(elapsed ? t('Elapsed', 'Прошло') : PHASE[phase]);
    const duelLabel = yokai ? t('Yokai', 'Ёкай') : receiver ? t('Spider Crane', 'Паук-кран') : null;
    const limit = duel ? 0 : game.call ? CALL_ORDER.length : CAMPAIGN_WAVES;
    this.wave(duelLabel ?? game.wave);
    this.waveLimit(limit);
    this.mobileWave(duelLabel ?? String(game.wave));
    this.mobileWaveLimit(limit);
    const timeLabel = elapsed
      ? t('Elapsed time', 'Прошло времени')
      : t('Time remaining', 'Осталось времени');
    if (this.clock.ariaLabel !== timeLabel) this.clock.ariaLabel = timeLabel;
    this.time(Math.max(0, elapsed ? Math.floor(game.timer) : Math.ceil(game.timer)));
    this.dashboard.draw(game);
    hide(this.skip, phase !== 'prep');
    hide(this.bench, phase !== 'prep');
    this.drawRepair(game);

    this.drawChain(game);

    this.drawObjectives(game);
    this.drawTools(game, placement);
    this.drawInteraction(game.interaction);
    this.drawBulletins(game, subtitles);
  }

  private drawRepair(game: GameView): void {
    const show = game.phase === 'prep' && game.player.hp > 0 && game.mechRepairHealth > 0;
    hide(this.repair, !show);
    const disabled = !show || !game.canRepairMech;
    if (this.repair.disabled !== disabled) this.repair.disabled = disabled;
    if (!show) return;
    const gain = Math.ceil(game.mechRepairHealth);
    const cost = MECH_REPAIR.price;
    const quote = game.canRepairMech ? repairQuote(gain) : `${t('Need', 'Нужно')} ${cost} ${CP}`;
    text(this.repairQuote, quote);
    const title = repairTitle(gain);
    if (this.repair.title !== title) this.repair.title = title;
  }

  private drawChain(game: GameView): void {
    const streak = game.streak;
    const badge = streak?.badge;
    if (game.phase !== 'combat' || !streak || !badge) {
      hide(this.chain, true);
      return;
    }
    this.chainCount(streak.count);
    this.chainLabel(badge);
    const tier = streak.count >= 16 ? '3' : streak.count >= 6 ? '2' : '1';
    if (this.chain.dataset.tier !== tier) this.chain.dataset.tier = tier;
    const progress = Math.round(streak.progress * 100);
    if (this.chainProgress !== progress) {
      this.chainProgress = progress;
      this.chain.style.setProperty('--chain', String(progress / 100));
    }
    hide(this.chain, false);
  }

  private quote(button: HTMLButtonElement, game: GameView, index?: number) {
    const cost = game.propertyRepairCost(index);
    const caption = index === undefined ? t('Repair all', 'Чинить всё') : t('Repair', 'Чинить');
    const label = cost ? `${caption} · ${cost} ${CP}` : caption;
    text(button, label);
    if (index !== undefined) {
      const description = game.map.objectives[index].name + ': ' + label;
      if (button.getAttribute('aria-label') !== description)
        button.setAttribute('aria-label', description);
    }
    const disabled = !cost || cost > game.points;
    if (button.disabled !== disabled) button.disabled = disabled;
  }

  private drawObjectives(game: GameView): void {
    const { map } = game;
    const prep = game.phase === 'prep' && !game.yokai;
    hide(this.repairs, !prep);
    const wide = prep && this.root.dataset.dashboard === 'wide';
    if (!prep || wide !== this.wideRepairs || this.trackedObjectives !== map.objectives) {
      this.repairs.open = wide;
      this.wideRepairs = wide;
    }
    if (prep) this.quote(this.repairAll, game);
    const { objectives } = map;
    if (this.trackedObjectives !== objectives) {
      this.trackedObjectives = objectives;
      el('repair-items').replaceChildren();
      this.objectives.replaceChildren();
      this.gauges = objectives.map((_, index) =>
        mountObjective(this.objectives, map, index, this.actions.repairProperties),
      );
    }
    for (let i = 0; i < objectives.length; i++) {
      const { name, hp, capacity } = objectives[i];
      const gauge = this.gauges[i];
      if (prep) this.quote(gauge.repair, game, i);
      const { row, value, bar } = gauge;
      row.toggleAttribute('data-risk', game.phase === 'combat' && i === threatenedLot(game.receiver));
      const current = Math.max(0, Math.ceil(hp));
      const state = hp <= 0 ? 'lost' : hp <= capacity * 0.25 ? 'low' : 'intact';
      if (row.dataset.state !== state) {
        row.dataset.state = state;
        const warning =
          state === 'lost' ? t('lost', 'объект потерян') : t('integrity low', 'низкая прочность');
        text(gauge.alert, state === 'intact' ? '' : `${name}: ${warning}`);
      }
      if (gauge.shown === current && bar.max === capacity) continue;
      gauge.shown = current;
      bar.setAttribute('aria-valuetext', `${current} ${t('of', 'из')} ${capacity}`);
      text(value, current ? String(current) : t('Lost', 'Потерян'));
      meter(bar, current, capacity);
    }
  }

  private drawTools(game: GameView, placement: BuildFeedback): void {
    if (game.phase !== 'prep') {
      if (!this.build.hidden) {
        this.build.hidden = true;
        for (const { choice } of this.tools) choice.disabled = true;
      }
      return;
    }
    hide(this.build, false);
    const tool = game.build && BUILD[game.build];
    this.effect(tool?.description ?? '');
    this.price(tool?.cost ?? 0);
    if (this.build.dataset.placement !== placement.state) this.build.dataset.placement = placement.state;
    const preview = placement.preview ? (placement.preview.valid ? 'valid' : 'blocked') : 'none';
    if (this.build.dataset.preview !== preview) this.build.dataset.preview = preview;
    const slots = String(placement.suggestions.length);
    if (this.build.dataset.options !== slots) this.build.dataset.options = slots;
    this.hint(placement.hint);
    for (const { choice, kind, cost } of this.tools) {
      if (kind === 'tap') hide(choice, !!game.yokai);
      const active = kind === game.build;
      const affordable = game.points >= cost;
      const available = String(affordable);
      if (choice.dataset.affordable !== available) choice.dataset.affordable = available;
      const disabled = !active && !affordable;
      if (choice.disabled !== disabled) choice.disabled = disabled;
      setPressed(choice, active);
    }
  }

  private drawInteraction(interaction: GameView['interaction']): void {
    hide(this.interaction, !interaction);
    if (!interaction) return;
    const mark = this.interactionMarks[interaction.kind];
    if (mark !== this.interactionMark) {
      this.interactionMark?.remove();
      this.interaction.prepend(mark);
      this.interactionMark = mark;
    }
    this.interactionLabel(interaction.label);
    hide(this.interactionKey, touchMode() || interaction.kind === 'refill');
  }

  private drawBulletins(game: GameView, subtitles: boolean): void {
    if (game.phase !== 'prep' || game.yokai) {
      hide(this.policy, true);
      hide(this.notice, true);
      return;
    }

    const policy = game.receiver ? game.forecast : POLICY[game.wave];
    if (policy) this.policyText(policy);
    hide(this.policy, !policy);

    const { notice } = game;
    const boss = BOSSES[game.wave];
    const tactic = boss && BOSS_TACTICS[boss];
    if (notice && !notice.grant && !notice.policy && (!notice.subtitle || subtitles)) {
      this.noticeSpeaker(SPEAKERS[notice.speaker] ?? notice.speaker);
      this.noticeText(notice.text);
    } else if (tactic) {
      this.noticeSpeaker(t('Forecast', 'Прогноз'));
      this.noticeText(tactic);
    } else {
      hide(this.notice, true);
      return;
    }
    hide(this.notice, false);
  }
}

function mountSlider(
  id: 'volume' | 'sensitivity' | 'stick-size',
  value: number,
  update: DeskActions['settings'],
): void {
  const input = el<HTMLInputElement>(id);
  const output = el(`${id}-value`);
  const report = () => text(output, formatPercent(input.valueAsNumber));
  input.valueAsNumber = value;
  report();
  input.addEventListener('input', () => {
    report();
    const current = input.valueAsNumber;
    if (id === 'volume') update({ volume: current });
    else if (id === 'sensitivity') update({ sensitivity: current });
    else update({ stickScale: current });
  });
}

function mountSettings(settings: Settings, update: DeskActions['settings']): void {
  mountSlider('volume', settings.volume, update);
  mountSlider('sensitivity', settings.sensitivity, update);
  mountSlider('stick-size', settings.stickScale, update);
  const quality = el<HTMLSelectElement>('graphics-quality');
  quality.value = settings.graphics;
  quality.addEventListener('change', () => update({ graphics: graphicsMode(quality.value) }));
  const reduced = el<HTMLInputElement>('reduce-effects');
  reduced.checked = settings.reduced;
  document.documentElement.dataset.reduced = String(reduced.checked);
  reduced.addEventListener('change', () => {
    document.documentElement.dataset.reduced = String(reduced.checked);
    update({ reduced: reduced.checked });
  });

  const subtitles = el<HTMLInputElement>('subtitles');
  subtitles.checked = settings.subtitles;
  subtitles.addEventListener('change', () => update({ subtitles: subtitles.checked }));
}

class ClankerDesk {
  private answer = el('answer');
  private demo = itemArt('action:clanker', 'demo');
  private forecast = label('clanker-forecast');
  private grant = el('clanker-grant');
  private selected: HTMLButtonElement | null = null;

  constructor(close: () => void) {
    this.answer.before(this.demo);
    const list = el('questions');
    for (const entry of CLANKER) {
      const item = createButton(list);
      item.append(itemArt(entry.art, 'mark'), entry.question);
      item.setAttribute('aria-pressed', 'false');
      item.addEventListener('click', () => this.reply(item, entry));
    }
    button('close-helper', close);
  }

  reset({ forecast, notice, map }: GameView): void {
    if (this.selected) setPressed(this.selected, false);
    this.selected = null;
    this.showDemo('action:clanker');
    text(this.answer, environmentBrief(map));
    this.forecast(forecast);
    if (notice?.grant) text(this.grant, notice.text);
    hide(this.grant, !notice?.grant);
  }

  private showDemo(key: (typeof CLANKER)[number]['art']) {
    if (this.demo.dataset.art === key) return;
    const diagram = itemArt(key, 'demo');
    this.demo.replaceWith(diagram);
    this.demo = diagram;
  }

  private reply(item: HTMLButtonElement, entry: (typeof CLANKER)[number]): void {
    if (this.selected === item) return replayArt(this.demo);
    if (this.selected) setPressed(this.selected, false);
    this.selected = item;
    setPressed(item, true);
    this.showDemo(entry.art);
    const answer = touchMode() && 'touchAnswer' in entry ? entry.touchAnswer : entry.answer;
    text(this.answer, answer);
    replayArt(this.demo);
  }
}

class RunReport {
  private total = label('score-total', formatNumber);
  private wavePoints = label('score-waves', formatNumber);
  private clean = label('score-clean', formatNumber);
  private defense = label('score-defense', formatNumber);
  private efficiency = label('score-efficiency', formatNumber);
  private chain = label('score-chain', formatNumber);
  private waves = label('record-waves', formatNumber);
  private disabled = label('record-disabled', formatNumber);
  private longest = label('record-chain', formatNumber);
  private water = label<number>('record-liters', (value) => `${formatNumber(value)} ${t('L', 'л')}`);
  private title = label('summary-title');
  private caption = label('summary-caption');

  draw(game: GameView): void {
    const { score } = game;
    this.title(
      game.evicted
        ? t('YOU HAVE BEEN EVICTED', 'ТЕБЯ ВЫСЕЛИЛИ')
        : t('EMERGENCY EVACUATION', 'ЭКСТРЕННАЯ ЭВАКУАЦИЯ'),
    );
    let caption = t(
      'The work order closed before the shift was complete.',
      'Наряд закрыли до конца смены.',
    );
    if (game.evicted) {
      const result = game.call
        ? t('Shift complete.', 'Смена окончена.')
        : game.yokai
          ? t('Yokai defeated.', 'Ёкай повержен.')
          : t(
              'All 19 waves cleared. The Receiver is offline.',
              'Все 19 волн отбиты. Приёмник отключён.',
            );
      const reason = t(
        'The city has rezoned the block. Your lease was outside the context window.',
        'Мэрия сменила назначение квартала. Твой договор аренды не поместился в окно контекста.',
      );
      caption = `${result} ${reason}`;
    }
    this.caption(caption);
    this.total(score.total);
    this.wavePoints(score.waves);
    this.clean(score.clean);
    this.defense(score.defense);
    this.efficiency(score.efficiency);
    this.chain(score.chain);
    this.waves(game.completed);
    this.disabled(game.disabled);
    this.longest(game.streak?.best ?? 0);
    this.water(game.liters);
  }
}

function surfaceFor(
  game: GameView | null,
  paused: PausePanel | null,
  helper: boolean,
  configuring: boolean,
  briefing: boolean,
  replay = false,
): Surface {
  if (replay) return game ? 'field' : 'dispatch';
  if (briefing) return 'briefing';
  if (!game) return paused ?? (configuring ? 'settings' : 'dispatch');
  if (game.phase === 'summary') return 'summary';
  if (game.phase === 'defeat') return 'evacuation';
  if (game.phase === 'eviction') return 'stamp';
  if (paused) return paused;
  if (helper) return 'helper';
  return game.phase === 'upgrade' ? 'upgrade' : 'field';
}

function repairQuote(gain: number): string {
  return `+${gain} ${HP} · ${MECH_REPAIR.price} ${CP}`;
}

function repairTitle(gain: number): string {
  const cost = MECH_REPAIR.price;
  return language === 'ru'
    ? `Ремонт меха: восстановить ${gain} ед. прочности за ${cost} ГО`
    : `Repair mech: restore ${gain} HP for ${cost} CP`;
}

function mountMechService(actions: DeskActions) {
  const host = el('upgrade-service');
  host.append(el<HTMLTemplateElement>('mech-service').content.cloneNode(true));
  const status = host.querySelector<HTMLElement>('[data-mech-service-status]')!;
  const repair = host.querySelector<HTMLButtonElement>('[data-mech-repair]')!;
  status.id = 'upgrade-repair-status';
  repair.setAttribute('aria-describedby', status.id);
  repair.addEventListener('click', () => actions.repairMech('upgrade'));
  return (game: GameView) => {
    const hp = Math.floor(game.player.hp);
    const gain = Math.ceil(game.mechRepairHealth);
    const full = gain === 0;
    const balance = language === 'ru' ? `доступно ${game.points} ГО` : `${game.points} CP available`;
    text(status, `${hp}/${MECH_REPAIR.maxHealth} ${HP} · ${balance}`);
    text(repair, full ? t('Full health', 'Мех цел') : repairQuote(gain));
    if (repair.disabled !== !game.canRepairMech) {
      if (!game.canRepairMech && document.activeElement === repair)
        status.focus({ preventScroll: true });
      repair.disabled = !game.canRepairMech;
    }
    const name = full ? t('Mech at full health', 'Мех полностью исправен') : repairTitle(gain);
    if (repair.getAttribute('aria-label') !== name) repair.setAttribute('aria-label', name);
  };
}

export class Desk {
  private dispatch = el('dispatch');
  private hud = el('hud');
  private street = document.getElementById('street') as HTMLCanvasElement;
  private cover = el('cover');
  private overlays: Record<Overlay, HTMLElement> = {
    briefing: el('briefing'),
    settings: el('settings'),
    bench: el('bench'),
    helper: el('helper'),
    upgrade: el('upgrade'),
    stamp: el('stamp'),
    evacuation: el('evacuation'),
    summary: el('summary'),
  };
  private field: FieldHud;
  private controlsHelp: ControlsHelp;
  private clanker: ClankerDesk;
  private mechService: (game: GameView) => void;
  private report = new RunReport();
  private menuBest = label('menu-best', formatNumber);
  private summaryBest = label('summary-best', formatNumber);
  private surface: Surface = 'dispatch';
  private configuring = false;
  private guideInvoker: HTMLElement | null = null;

  constructor(
    private actions: DeskActions,
    private settings: Settings,
    dashboard: Dashboard,
  ) {
    this.field = new FieldHud(actions, dashboard);
    this.controlsHelp = new ControlsHelp();
    this.clanker = new ClankerDesk(actions.closeHelper);
    this.mechService = mountMechService(actions);
    mountSettings(settings, actions.settings);

    button('start-run', () => actions.start(false));
    button('start-short', () => actions.start(true));
    for (const id of ['open-briefing', 'pause-controls']) {
      button(id, () => {
        this.guideInvoker = el(id);
      });
    }
    button('close-briefing', () => this.closeGuide());
    button('open-settings', () => this.configure(true));
    button('garage-bench', actions.openBench);
    button('settings-back', () => this.configure(false));
    button('resume-game', actions.resume);
    button('close-bench', actions.resume);
    button('pause-restart', actions.restart);
    button('pause-menu', actions.menu);
    button('music-next', () => {
      if (!this.actions.nextTrack()) el<HTMLButtonElement>('music-next').disabled = true;
    });
    button('evacuation-restart', actions.restart);
    button('summary-restart', actions.restart);
    button('summary-menu', actions.menu);
    document.addEventListener('keydown', (event) => this.modalKeys(event));
  }

  draw(
    game: GameView | null,
    paused: PausePanel | null,
    helper: boolean,
    best: number,
    placement: BuildFeedback,
    replay = false,
  ): void {
    const next = surfaceFor(game, paused, helper, this.configuring, !!this.guideInvoker, replay);
    if (!game) this.menuBest(best);
    const entering = next !== this.surface;
    if (next === 'summary' && game) {
      if (entering) this.report.draw(game);
      hide(el('summary-best').parentElement!, !!game.yokai);
      this.summaryBest(best);
    } else if (game && (next === 'field' || entering)) {
      this.field.draw(game, this.settings.subtitles, placement);
    }
    if (game && next === 'stamp') {
      const departing = String(game.stamp >= 0.4);
      if (this.cover.dataset.departing !== departing) this.cover.dataset.departing = departing;
    }
    if (entering) {
      if (next === 'bench')
        text(
          el('close-bench'),
          game ? t('Back to prep', 'К подготовке') : t('Back to garage', 'В гараж'),
        );
      if (next === 'settings') this.drawSettings(game);
      if (game && next === 'helper') this.clanker.reset(game);
      if (game && next === 'upgrade') this.drawUpgrade(game);
    }
    if (game && next === 'upgrade') this.mechService(game);
    this.show(next, !!game);
    if (next === 'settings') this.drawMusicButton(!!game);
    if (entering && next === 'briefing') el('briefing-body').scrollTop = 0;
  }

  private closeGuide() {
    const opener = this.guideInvoker;
    if (!opener) return;
    this.guideInvoker = null;
    const paused = opener.id === 'pause-controls';
    this.show(paused ? 'settings' : 'dispatch', paused);
    opener.focus({ preventScroll: true });
  }

  private configure(open: boolean): void {
    this.configuring = open;
    if (open) this.drawSettings(null);
    this.show(open ? 'settings' : 'dispatch', false);
  }

  private drawSettings(game: GameView | null): void {
    const paused = !!game;
    const caption = game
      ? (['croatia', 'europe', 'canada', ...(game.call ? [] : EXTRA_DISTRICTS)] as const)
          .map((district) => {
            const terrain = surroundingFor(district, game.route);
            return `${DISTRICTS[district].site}: ${TERRAIN[terrain]}`;
          })
          .join(' · ')
      : t(
          'Adjust audio, aim, joysticks, effects and subtitles.',
          'Настрой звук, прицел, джойстики, эффекты и субтитры.',
        );
    this.controlsHelp.drawPause(paused);
    text(el('settings-title'), paused ? t('Shift paused', 'Пауза') : t('Settings', 'Настройки'));
    text(el('settings-caption'), game?.yokai || game?.receiver ? game.forecast : caption);
    hide(el('settings-back'), paused);
    hide(el('resume-game'), !paused);
    hide(el('pause-restart'), !paused);
    hide(el('pause-menu'), !paused);
    hide(el('pause-save-replay'), !paused);
    hide(el('pause-replays'), !paused);
  }

  private drawMusicButton(paused: boolean): void {
    const music = el<HTMLButtonElement>('music-next');
    const showMusic = paused && this.actions.hasMusic();
    hide(music, !showMusic);
    music.disabled = !showMusic || !this.actions.hasNextTrack();
  }

  private drawUpgrade(game: GameView): void {
    const caption =
      language === 'ru'
        ? `Волна ${game.wave} отбита. Выбери улучшение, чтобы продолжить.`
        : `Wave ${game.wave} cleared. Pick one to continue.`;
    text(el('upgrade-caption'), caption);
    const list = el('upgrade-choices');
    list.replaceChildren();
    for (const [index, id] of game.choices.entries()) this.mountUpgrade(list, game, id, index);
  }

  private mountUpgrade(parent: HTMLElement, game: GameView, id: UpgradeId, index: number): void {
    const upgrade = UPGRADES[id];
    const choice = createButton(parent, 'upgrade-choice');
    const key = String(index + 1);
    choice.setAttribute('aria-keyshortcuts', key);
    stampUpgrade(choice, id);
    addText(choice, 'strong', upgrade.name);
    addText(choice, 'span', upgrade.description, 'upgrade-description');
    const rank = `${t('Level', 'Уровень')} ${game.levels[id] + 1}/3`;
    const level = addText(choice, 'span', rank, 'upgrade-level');
    addText(level, 'kbd', key).setAttribute('aria-hidden', 'true');
    choice.addEventListener('click', () => this.actions.upgrade(id));
  }

  private show(next: Surface, hasGame: boolean): void {
    const modal = next !== 'dispatch' && next !== 'field';
    hide(this.dispatch, hasGame || next === 'briefing');
    hide(this.hud, !hasGame || next === 'summary' || next === 'stamp' || next === 'evacuation');
    if (next === this.surface) return;

    const prior = this.surface;
    this.surface = next;
    this.dispatch.inert = modal;
    this.hud.inert = modal;
    this.street.inert = modal;
    hide(this.cover, !modal);
    this.cover.dataset.surface = next;
    for (const [id, panel] of Object.entries(this.overlays)) hide(panel, id !== next);

    if (modal) {
      this.overlays[next].querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
    } else if (next === 'field') {
      this.street.focus({ preventScroll: true });
    } else {
      const focus =
        prior === 'bench' ? 'garage-bench' : prior === 'settings' ? 'open-settings' : 'game-title';
      el(focus).focus({ preventScroll: true });
    }
  }

  private modalKeys(event: KeyboardEvent): void {
    if (this.cover.hidden) return;
    if (event.key === 'Escape' && this.guideInvoker) {
      event.preventDefault();
      this.closeGuide();
      return;
    }
    if (event.key === 'Escape' && this.configuring) {
      this.configure(false);
      return;
    }
    if (event.key !== 'Tab') return;
    const selectors =
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], details > summary, #briefing-body, .catalogue-detail';
    const panel = this.cover.querySelector<HTMLElement>(':scope > :not([hidden])');
    const stops = Array.from(panel?.querySelectorAll<HTMLElement>(selectors) ?? []).filter(
      (control) => control.getClientRects().length > 0,
    );
    if (!stops.length) {
      event.preventDefault();
      return;
    }
    const first = stops[0];
    const last = stops[stops.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (active && stops.includes(active) && active !== (event.shiftKey ? first : last)) return;
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}
