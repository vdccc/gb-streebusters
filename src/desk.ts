import { stampUpgrade } from './upgrade-art';
import { ControlsHelp } from './controls-help';
import type { Dashboard } from './dashboard';
import './streak.css';
import { graphicsMode, type GraphicsMode } from './graphics';
import { MECH_REPAIR } from './game';
import type { BuildFeedback } from './build-guide';
import { BUILD, CLANKER, DISTRICTS, POLICY, UPGRADES } from './content';
import type { BuildKind, GameView, Phase, UpgradeId } from './model';

export type Settings = {
  volume: number;
  sensitivity: number;
  reduced: boolean;
  subtitles: boolean;
  graphics: GraphicsMode;
};
export type DeskActions = {
  start: (short: boolean) => void;
  startPrep: () => void;
  resume: () => void;
  pause: () => void;
  openBench: () => void;
  menu: () => void;
  restart: () => void;
  skip: () => void;
  select: (kind: BuildKind) => void;
  upgrade: (id: UpgradeId) => void;
  repairMech: (site: 'field' | 'upgrade') => void;
  settings: (patch: Partial<Settings>) => void;
  closeHelper: () => void;
};

export type PausePanel = 'settings' | 'bench';
type Overlay = PausePanel | 'briefing' | 'helper' | 'upgrade' | 'stamp' | 'evacuation' | 'summary';
type Surface = Overlay | 'dispatch' | 'field';

const PHASE: Record<Phase, string> = {
  prep: 'Preparation',
  combat: 'Defense',
  upgrade: 'Equipment',
  eviction: 'Rezoned',
  defeat: 'Evacuation',
  summary: 'Report',
};
const TOOLS = ['planter', 'barrier', 'sprinkler', 'tap'] as const;
const numbers = new Intl.NumberFormat();
const formatNumber = (value: number) => numbers.format(Math.round(value));
const formatPercent = (value: number) => `${Math.round(value * 100)}%`;
const touchMode = () => document.documentElement.classList.contains('touch-play');
const inputCopy = (value: string) => (touchMode() ? value.replace(/Tap E/g, 'Tap Use') : value);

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
  choice.title = `${tool.name} · ${tool.cost} civic points. ${inputCopy(tool.description)}`;
  choice.setAttribute('aria-label', `${tool.name}, ${tool.cost} civic points`);
  choice.setAttribute('aria-description', inputCopy(tool.description));
  choice.setAttribute('aria-pressed', 'false');

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS(svg.namespaceURI, 'use');
  svg.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', `#${kind}-icon`);
  svg.append(use);
  choice.append(svg);

  const key = String(index + 1);
  choice.setAttribute('aria-keyshortcuts', key);
  addText(choice, 'kbd', key).setAttribute('aria-hidden', 'true');
  addText(choice, 'span', tool.name, 'tool-name');
  addText(choice, 'span', String(tool.cost), 'tool-cost');
  choice.addEventListener('click', () => select(kind));
  return { choice, kind, cost: tool.cost };
}

function warningFor(game: GameView): string {
  if (game.map.objectives.some(({ hp, capacity }) => hp > 0 && hp <= capacity * 0.25)) {
    return 'An objective is close to being claimed.';
  }
  if (game.player.hp <= 28) return 'Low health. Keep clear of the machines.';
  if (game.player.water <= game.player.tank * 0.2) return 'Low water. Refill at a blue tap.';
  return '';
}

type ObjectiveGauge = { row: HTMLElement; value: HTMLElement; bar: HTMLProgressElement; shown: number };

const SHORT_PROPERTY: Record<string, string> = {
  'Marina Flats': 'Marina',
  'Old Post House': 'Post',
  'Market Square': 'Market',
  'Co-op Housing': 'Co-op',
  'Tram Depot': 'Depot',
  'Union Square': 'Union',
  'Northbank Co-op': 'Northbank',
  'Maple Court': 'Maple',
  'Library Commons': 'Library',
};

function mountObjective(parent: HTMLElement, name: string): ObjectiveGauge {
  const row = document.createElement('div');
  row.className = 'objective';
  addText(row, 'span', name, 'objective-full');
  addText(row, 'span', SHORT_PROPERTY[name] ?? name, 'objective-short').setAttribute(
    'aria-hidden',
    'true',
  );
  row.title = name;
  const value = addText(row, 'strong', '');
  const bar = document.createElement('progress');
  bar.setAttribute('aria-label', `${name} integrity`);
  row.append(bar);
  parent.append(row);
  return { row, value, bar, shown: -1 };
}

class FieldHud {
  private root = el('hud');
  private skip = el('prep-actions');
  private bench = el('open-bench');
  private repair = el<HTMLButtonElement>('repair-mech');
  private repairQuote = el('repair-mech-quote');
  private phase = label<Phase>('phase-name', (phase) => PHASE[phase]);
  private wave = label<number>('wave-number', (value) => `Wave ${value}`);
  private time = label('wave-clock', clock);
  private districtCode = label('district-code');
  private districtName = label('district-name');
  private readonly chain = el('scrap-chain');
  private readonly chainCount = label<number>('scrap-chain-count', (count) => `${count}×`);
  private readonly chainLabel = label('scrap-chain-label');
  private chainProgress = -1;
  private objectives = el('objective-list');
  private trackedObjectives: GameView['map']['objectives'] | null = null;
  private gauges: ObjectiveGauge[] = [];
  private build = el('build-tools');
  private tools: ToolButton[];
  private hint = label('build-hint');
  private interaction = el('interaction');
  private interactionKey = el('interaction-key');
  private interactionLabel = label('interaction-label');
  private warning = el('warning');
  private notice = el('notice');
  private noticeSpeaker = label('notice-speaker');
  private noticeText = label('notice-text');
  private policy = el('policy-notice');
  private policyText = label('policy-text');

  constructor(
    actions: DeskActions,
    private readonly dashboard: Dashboard,
  ) {
    const toolbar = el('build-buttons');
    this.tools = TOOLS.map((kind, index) => mountTool(toolbar, kind, index, actions.select));
    button('skip-prep', actions.skip);
    button('open-bench', actions.openBench);
    button('repair-mech', () => actions.repairMech('field'));
    button('pause-game', actions.pause);
    this.measureHudHeader();
    this.mountLeftRail();
  }

  private measureHudHeader() {
    const header = this.root.querySelector<HTMLElement>('.hud-top');
    if (!header) return;
    new ResizeObserver(() => {
      if (this.root.hidden) return;
      const end = header.getBoundingClientRect().bottom - this.root.getBoundingClientRect().top;
      this.root.style.setProperty('--hud-header-end', `${Math.ceil(end)}px`);
    }).observe(header);
  }

  private mountLeftRail() {
    const rail = this.root.querySelector<HTMLElement>('.hud-overview');
    const objectives = this.objectives.closest<HTMLElement>('.objectives');
    if (!rail || !objectives) return;
    const roomy = matchMedia('(min-width: 1100px) and (min-height: 720px)');
    const sections = [objectives, this.build, this.policy].map((node) => {
      const home = document.createComment('Compact HUD position');
      node.before(home);
      return { node, home };
    });
    let stacked = false;
    const arrange = () => {
      const swap = roomy.matches && !touchMode();
      if (swap === stacked) return;
      stacked = swap;
      const focus = document.activeElement;
      for (const { node, home } of sections) {
        if (stacked) rail.append(node);
        else home.after(node);
      }
      this.root.classList.toggle('hud-left-stacked', stacked);
      if (focus instanceof HTMLElement && document.activeElement !== focus && this.root.contains(focus))
        focus.focus({ preventScroll: true });
    };
    roomy.addEventListener('change', arrange);
    new MutationObserver(arrange).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });
    arrange();
  }

  draw(game: GameView, subtitles: boolean, placement: BuildFeedback): void {
    const { phase } = game;
    const district = DISTRICTS[game.map.district];
    if (this.root.dataset.phase !== phase) this.root.dataset.phase = phase;
    this.districtCode(district.code);
    this.districtName(district.site);
    this.phase(phase);
    this.wave(game.wave);
    this.time(Math.max(0, Math.ceil(game.timer)));
    this.dashboard.draw(game);
    hide(this.skip, phase !== 'prep');
    hide(this.bench, phase !== 'prep');
    this.drawRepair(game);

    this.drawChain(game);

    this.drawObjectives(game.map.objectives);
    this.drawTools(game, placement);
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
    const quote = game.canRepairMech ? `+${gain} HP · ${cost} CP` : `Need ${cost} CP`;
    text(this.repairQuote, quote);
    const title = `Repair mech: restore ${gain} HP for ${cost} CP`;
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

  private drawObjectives(objectives: GameView['map']['objectives']): void {
    if (this.trackedObjectives !== objectives) {
      this.trackedObjectives = objectives;
      this.objectives.replaceChildren();
      this.gauges = objectives.map(({ name }) => mountObjective(this.objectives, name));
    }
    for (let i = 0; i < objectives.length; i++) {
      const { hp, capacity } = objectives[i];
      const gauge = this.gauges[i];
      const { row, value, bar } = gauge;
      const current = Math.max(0, Math.ceil(hp));
      if (gauge.shown === current && bar.max === capacity) continue;
      gauge.shown = current;
      const state = current === 0 ? 'lost' : current <= capacity * 0.25 ? 'low' : 'intact';
      if (row.dataset.state !== state) row.dataset.state = state;
      text(value, current ? String(current) : 'Lost');
      meter(bar, current, capacity);
    }
  }

  private drawTools(game: GameView, placement: BuildFeedback): void {
    const inPrep = game.phase === 'prep';
    hide(this.build, !inPrep);
    if (this.build.dataset.placement !== placement.state) this.build.dataset.placement = placement.state;
    const preview = placement.preview ? (placement.preview.valid ? 'valid' : 'blocked') : 'none';
    if (this.build.dataset.preview !== preview) this.build.dataset.preview = preview;
    const slots = String(placement.suggestions.length);
    if (this.build.dataset.options !== slots) this.build.dataset.options = slots;
    this.hint(placement.hint);
    for (const { choice, kind, cost } of this.tools) {
      const active = kind === game.build;
      const disabled = !inPrep || (!active && game.points < cost);
      if (choice.disabled !== disabled) choice.disabled = disabled;
      setPressed(choice, active);
    }
  }

  private drawBulletins(game: GameView, subtitles: boolean): void {
    const { interaction, notice } = game;
    if (interaction) {
      const touch = touchMode();
      this.interactionLabel(inputCopy(interaction.label));
      hide(this.interactionKey, touch || interaction.kind === 'refill');
    }
    hide(this.interaction, !interaction);

    const warning = warningFor(game);
    text(this.warning, warning);
    hide(this.warning, !warning);

    const policy = game.phase === 'prep' ? POLICY[game.wave] : undefined;
    if (policy) this.policyText(policy);
    hide(this.policy, !policy);

    const showNotice = notice && notice.text !== policy && (!notice.subtitle || subtitles);
    if (showNotice) {
      this.noticeSpeaker(notice.speaker);
      this.noticeText(inputCopy(notice.text));
    }
    hide(this.notice, !showNotice);
  }
}

function mountSlider(
  id: 'volume' | 'sensitivity',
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
    update(id === 'volume' ? { volume: current } : { sensitivity: current });
  });
}

function mountSettings(settings: Settings, update: DeskActions['settings']): void {
  mountSlider('volume', settings.volume, update);
  mountSlider('sensitivity', settings.sensitivity, update);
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
  private forecast = label('clanker-forecast');
  private grant = el('clanker-grant');
  private selected: HTMLButtonElement | null = null;

  constructor(close: () => void) {
    const list = el('questions');
    for (const { question, answer } of CLANKER) {
      const item = createButton(list);
      item.textContent = question;
      item.setAttribute('aria-pressed', 'false');
      item.addEventListener('click', () => this.reply(item, answer));
    }
    button('close-helper', close);
  }

  reset({ forecast, notice }: GameView): void {
    if (this.selected) setPressed(this.selected, false);
    this.selected = null;
    text(this.answer, 'Choose a question to get field advice.');
    this.forecast(forecast);
    if (notice?.grant) text(this.grant, notice.text);
    hide(this.grant, !notice?.grant);
  }

  private reply(item: HTMLButtonElement, answer: string): void {
    if (this.selected === item) return;
    if (this.selected) setPressed(this.selected, false);
    this.selected = item;
    setPressed(item, true);
    text(this.answer, inputCopy(answer));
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
  private water = label<number>('record-liters', (value) => `${formatNumber(value)} L`);
  private title = label('summary-title');
  private caption = label('summary-caption');

  draw(game: GameView): void {
    const { score } = game;
    this.title(game.evicted ? 'YOU HAVE BEEN EVICTED' : 'EMERGENCY EVACUATION');
    this.caption(
      game.evicted
        ? 'Shift complete. The city has rezoned the block. Your lease was outside the context window.'
        : 'The work order closed before the shift was complete.',
    );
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
): Surface {
  if (briefing) return 'briefing';
  if (!game) return configuring ? 'settings' : 'dispatch';
  if (game.phase === 'summary') return 'summary';
  if (game.phase === 'defeat') return 'evacuation';
  if (game.phase === 'eviction') return 'stamp';
  if (paused) return paused;
  if (helper) return 'helper';
  return game.phase === 'upgrade' ? 'upgrade' : 'field';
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
    text(status, `${hp}/${MECH_REPAIR.maxHealth} HP · ${game.points} CP available`);
    text(repair, full ? 'Full health' : `+${gain} HP · ${MECH_REPAIR.price} CP`);
    if (repair.disabled !== !game.canRepairMech) {
      if (!game.canRepairMech && document.activeElement === repair)
        status.focus({ preventScroll: true });
      repair.disabled = !game.canRepairMech;
    }
    const name = full
      ? 'Mech at full health'
      : `Repair mech: restore ${gain} HP for ${MECH_REPAIR.price} CP`;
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
    button('start-prep', actions.startPrep);
    button('open-settings', () => this.configure(true));
    button('settings-back', () => this.configure(false));
    button('resume-game', actions.resume);
    button('close-bench', actions.resume);
    button('pause-restart', actions.restart);
    button('pause-menu', actions.menu);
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
    pendingShift: boolean | null,
  ): void {
    const next = surfaceFor(game, paused, helper, this.configuring, pendingShift !== null);
    if (!game) this.menuBest(best);
    const entering = next !== this.surface;
    if (next === 'summary' && game) {
      if (entering) this.report.draw(game);
      this.summaryBest(best);
    } else if (game && (next === 'field' || entering)) {
      this.field.draw(game, this.settings.subtitles, placement);
    }
    if (game && next === 'stamp') {
      const departing = String(game.stamp >= 0.4);
      if (this.cover.dataset.departing !== departing) this.cover.dataset.departing = departing;
    }
    if (entering) {
      if (next === 'briefing') text(el('briefing-mode'), pendingShift ? 'Short Shift' : 'Classic');
      if (next === 'settings') this.drawSettings(!!game);
      if (game && next === 'helper') this.clanker.reset(game);
      if (game && next === 'upgrade') this.drawUpgrade(game);
    }
    if (game && next === 'upgrade') this.mechService(game);
    this.show(next, !!game);
    if (entering && next === 'briefing') el('briefing-body').scrollTop = 0;
  }

  private configure(open: boolean): void {
    this.configuring = open;
    if (open) this.drawSettings(false);
    this.show(open ? 'settings' : 'dispatch', false);
  }

  private drawSettings(paused: boolean): void {
    this.controlsHelp.drawPause(paused);
    text(el('settings-title'), paused ? 'Shift paused' : 'Settings');
    text(el('settings-caption'), 'Adjust audio, aim, effects and subtitles.');
    hide(el('settings-back'), paused);
    hide(el('resume-game'), !paused);
    hide(el('pause-restart'), !paused);
    hide(el('pause-menu'), !paused);
  }

  private drawUpgrade(game: GameView): void {
    text(el('upgrade-caption'), `Wave ${game.wave} cleared. Pick one to continue.`);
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
    const level = addText(choice, 'span', `Level ${game.levels[id] + 1}/3`, 'upgrade-level');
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
      const focus = prior === 'settings' ? 'open-settings' : 'game-title';
      el(focus).focus({ preventScroll: true });
    }
  }

  private modalKeys(event: KeyboardEvent): void {
    if (this.cover.hidden) return;
    if (event.key === 'Escape' && this.configuring) {
      this.configure(false);
      return;
    }
    if (event.key !== 'Tab') return;
    const selectors =
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], details > summary, #briefing-body';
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
