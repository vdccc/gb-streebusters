import { t, language } from './i18n';
import { MUTATORS, NOZZLES } from './nozzles';
import {
  parseReplay,
  serializeReplay,
  ReplaySession,
  type ReplayEvent,
  type ReplayFile,
  type ReplaySnapshot,
  type ReplaySummary,
} from './replay';
import type { ReplayVault, StoredReplayMeta } from './replay-store';

const numbers = new Intl.NumberFormat(language);
const formatInt = (value: number) => numbers.format(Math.round(value));

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node as T;
}

function setText(node: HTMLElement, value: string) {
  if (node.textContent !== value) node.textContent = value;
}

export function formatReplayTime(seconds: number) {
  const total = Math.max(0, Math.floor(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function formatReplayBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatStoredDate(createdAt: string) {
  return createdAt.length >= 16 ? createdAt.slice(0, 16).replace('T', ' ') : createdAt;
}

export function replayDownloadName(file: ReplayFile) {
  const base =
    (file.meta.name || 'streetbusters-replay')
      .replace(/[^\w.-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 64) || 'streetbusters-replay';
  return `${base}.streetbusters-replay.json`;
}

/** Trigger a cross-browser JSON download for a replay. */
export function downloadReplay(file: ReplayFile, filename = replayDownloadName(file)) {
  const text = serializeReplay(file);
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

const PHASE_LABEL = {
  prep: t('Prep', 'Подготовка'),
  combat: t('Defense', 'Оборона'),
  upgrade: t('Equipment', 'Снаряжение'),
  eviction: t('Rezoned', 'Перепланировка'),
  defeat: t('Evacuation', 'Эвакуация'),
  summary: t('Report', 'Отчёт'),
} as const;

function eventLabel(event: ReplayEvent) {
  const num = (value: unknown) => (typeof value === 'number' ? value : 0);
  const text = (value: unknown) => (typeof value === 'string' ? value : '');
  switch (event.kind) {
    case 'start':
      return t(
        `Start · ${event.short ? 'short' : 'normal'} shift · route ${num(event.route)} · ${text(event.start)}`,
        `Старт · ${event.short ? 'короткая' : 'обычная'} смена · маршрут ${num(event.route)} · ${text(event.start)}`,
      );
    case 'waveStart':
      return t(`Wave ${num(event.wave)} started`, `Волна ${num(event.wave)} началась`);
    case 'waveEnd':
      return t(
        `Wave ${num(event.wave)} ended · ${num(event.completed)} cleared`,
        `Волна ${num(event.wave)} завершена · пройдено ${num(event.completed)}`,
      );
    case 'upgradeOffer': {
      const choices = Array.isArray(event.choices) ? event.choices.map(String).join(', ') : '';
      return t(`Upgrade offer: ${choices}`, `Выбор улучшения: ${choices}`);
    }
    case 'upgrade':
      return t(`Upgrade chosen: ${text(event.upgrade)}`, `Улучшение: ${text(event.upgrade)}`);
    case 'fieldDraft':
      return t('Field kit draft opened', 'Открыт выбор полевого комплекта');
    case 'fieldReroll':
      return t('Field kit redrawn', 'Полевой комплект перевыбран');
    case 'fieldCard':
      return t(`Field card chosen: ${text(event.card)}`, `Карта комплекта: ${text(event.card)}`);
    case 'build':
      return t(
        `Built ${text(event.build)} at ${num(event.x)}, ${num(event.z)}`,
        `Построено: ${text(event.build)} в ${num(event.x)}, ${num(event.z)}`,
      );
    case 'repair':
      return event.target === 'mech'
        ? t('Repaired mech', 'Мех отремонтирован')
        : t(
            `Repaired properties${event.index === undefined ? '' : ` #${num(event.index)}`}`,
            `Здания отремонтированы${event.index === undefined ? '' : ` №${num(event.index)}`}`,
          );
    case 'tank':
      return event.action === 'use'
        ? t('Used emergency tank', 'Использован запасной бак')
        : t(
            `Bought emergency tank${event.all ? 's' : ''}`,
            `Куплен запасной бак${event.all ? 'и' : ''}`,
          );
    case 'impeller':
      return t(
        `Fitted impeller: ${text(event.fitting)}`,
        `Установлена крыльчатка: ${text(event.fitting)}`,
      );
    case 'equip':
      return t(
        `Equipped ${text(event.nozzle)} · ${text(event.mutator)}`,
        `Снаряжено: ${text(event.nozzle)} · ${text(event.mutator)}`,
      );
    case 'interact':
      return t(`Interacted: ${text(event.interaction)}`, `Действие: ${text(event.interaction)}`);
    case 'boss':
      return t(`${text(event.boss)}: ${text(event.state)}`, `${text(event.boss)}: ${text(event.state)}`);
    case 'damage':
      return t(
        `Mech damage −${num(event.amount).toFixed(1)} (HP ${num(event.hp).toFixed(1)})`,
        `Урон меху −${num(event.amount).toFixed(1)} (ОЗ ${num(event.hp).toFixed(1)})`,
      );
    case 'propertyLost':
      return t(
        `Property lost${num(event.lost) > 1 ? ` ×${num(event.lost)}` : ''} · ${num(event.alive)} remain`,
        `Здание потеряно${num(event.lost) > 1 ? ` ×${num(event.lost)}` : ''} · осталось ${num(event.alive)}`,
      );
    case 'phase':
      return t(`Phase: ${text(event.phase)}`, `Фаза: ${text(event.phase)}`);
    case 'outcome':
      return t(
        `Outcome: ${text(event.outcome)} · score ${formatInt(num(event.score))}`,
        `Итог: ${text(event.outcome)} · счёт ${formatInt(num(event.score))}`,
      );
    default:
      return event.kind;
  }
}

function outcomeText(summary: ReplaySummary) {
  const score = formatInt(summary.score.total);
  const duration = formatReplayTime(summary.elapsed);
  const breakdown = t(
    `waves ${formatInt(summary.score.waves)} · clean ${formatInt(summary.score.clean)} · defense ${formatInt(summary.score.defense)} · water ${formatInt(summary.score.efficiency)} · chain ${formatInt(summary.score.chain)}`,
    `волны ${formatInt(summary.score.waves)} · чистота ${formatInt(summary.score.clean)} · защита ${formatInt(summary.score.defense)} · вода ${formatInt(summary.score.efficiency)} · серия ${formatInt(summary.score.chain)}`,
  );
  if (summary.outcome === 'evicted') {
    return t(
      `Evicted · ${summary.wavesCompleted} waves · score ${score} (${breakdown}) · ${summary.tick} ticks · ${duration}`,
      `Выселение · волн ${summary.wavesCompleted} · счёт ${score} (${breakdown}) · ${summary.tick} тиков · ${duration}`,
    );
  }
  if (summary.outcome === 'defeat') {
    return t(
      `Evacuated · ${summary.wavesCompleted} waves · score ${score} (${breakdown}) · ${summary.tick} ticks · ${duration}`,
      `Эвакуация · волн ${summary.wavesCompleted} · счёт ${score} (${breakdown}) · ${summary.tick} тиков · ${duration}`,
    );
  }
  return t(
    `Recording ends mid-shift · wave ${summary.wave} · score ${score} · ${summary.tick} ticks · ${duration}`,
    `Запись обрывается на смене · волна ${summary.wave} · счёт ${score} · ${summary.tick} тиков · ${duration}`,
  );
}

function snapshotTickLabel(snap: ReplaySnapshot, total: number) {
  return `${formatInt(snap.tick)} / ${formatInt(total)}`;
}

export interface ReplayViewHooks {
  onExit: () => void;
}

/** Replay viewer controls + deterministic playback state. */
export class ReplayView {
  private overlay = el('replay-overlay');
  private title = el('replay-title');
  private subtitle = el('replay-subtitle');
  private exit = el<HTMLButtonElement>('replay-exit');
  private tick = el('replay-tick');
  private time = el('replay-time');
  private phase = el('replay-phase');
  private wave = el('replay-wave');
  private timer = el('replay-timer');
  private hp = el('replay-hp');
  private water = el('replay-water');
  private capacitor = el('replay-capacitor');
  private pos = el('replay-pos');
  private enemies = el('replay-enemies');
  private enemyHp = el('replay-enemy-hp');
  private points = el('replay-points');
  private score = el('replay-score');
  private nozzle = el('replay-nozzle');
  private playButton = el<HTMLButtonElement>('replay-play');
  private stepButton = el<HTMLButtonElement>('replay-step');
  private speedSelect = el<HTMLSelectElement>('replay-speed');
  private slider = el<HTMLInputElement>('replay-slider');
  private sliderValue = el<HTMLOutputElement>('replay-slider-value');
  private eventsList = el<HTMLOListElement>('replay-events');
  private logCount = el('replay-log-count');
  private outcome = el('replay-outcome');
  private session: ReplaySession | null = null;
  private file: ReplayFile | null = null;
  private playing = false;
  private speed: 1 | 2 | 4 = 1;
  private accumulator = 0;
  private dirty = false;

  constructor(private readonly hooks: ReplayViewHooks) {
    this.playButton.addEventListener('click', () => this.toggle());
    this.stepButton.addEventListener('click', () => this.step(1));
    this.speedSelect.addEventListener('change', () => this.setSpeed(Number(this.speedSelect.value)));
    this.slider.addEventListener('input', () => {
      if (!this.session) return;
      this.pause();
      this.seek(Number(this.slider.value));
    });
    this.exit.addEventListener('click', () => this.hooks.onExit());
  }

  get active() {
    return this.session !== null;
  }

  get game() {
    return this.session?.game ?? null;
  }

  get currentTick() {
    return this.session?.tick ?? 0;
  }

  open(file: ReplayFile) {
    const session = new ReplaySession(file);
    this.file = file;
    this.session = session;
    this.accumulator = 0;
    this.playing = false;
    this.title.textContent = file.meta.name;
    const setup = file.setup;
    const mode =
      setup.start === 'yokai'
        ? t('Yokai duel', 'Дуэль с Ёкаем')
        : setup.start === 'crane'
          ? t('Crane finale', 'Финал с краном')
          : setup.short
            ? t('Short shift', 'Короткая смена')
            : t('Normal shift', 'Обычная смена');
    this.subtitle.textContent = `${mode} · ${t('Route', 'Маршрут')} ${setup.route} · ${t('Seed', 'Сид')} ${setup.seed.toString(16)} · ${file.inputs.length} ${t('ticks', 'тиков')}`;
    this.slider.min = '0';
    this.slider.max = String(session.totalTicks);
    this.slider.value = '0';
    this.eventsList.replaceChildren();
    for (const event of file.events) {
      const item = document.createElement('li');
      const tick = document.createElement('span');
      tick.className = 'replay-event-tick';
      tick.textContent = `@${event.tick}`;
      const text = document.createElement('span');
      text.className = 'replay-event-text';
      text.textContent = eventLabel(event);
      item.append(tick, text);
      this.eventsList.append(item);
    }
    this.logCount.textContent = `${file.events.length} ${t('events', 'событий')}`;
    this.outcome.hidden = true;
    this.outcome.textContent = '';
    this.outcome.dataset.state = '';
    this.overlay.hidden = false;
    document.body.classList.add('in-replay');
    this.syncPlayButton();
    this.updateView();
  }

  close() {
    this.session = null;
    this.file = null;
    this.playing = false;
    this.accumulator = 0;
    this.overlay.hidden = true;
    this.outcome.hidden = true;
    this.outcome.textContent = '';
    this.eventsList.replaceChildren();
    this.logCount.textContent = '';
    this.slider.max = '0';
    this.slider.value = '0';
    this.sliderValue.textContent = '';
    document.body.classList.remove('in-replay');
  }

  pause() {
    if (!this.playing) return;
    this.playing = false;
    this.accumulator = 0;
    this.syncPlayButton();
    this.dirty = true;
  }

  toggle() {
    if (!this.session) return;
    if (this.playing) {
      this.pause();
      this.updateView();
      return;
    }
    if (this.session.totalTicks === 0) return;
    if (this.session.ended) {
      this.session.reset();
      this.accumulator = 0;
      this.dirty = true;
    }
    this.playing = true;
    this.syncPlayButton();
    this.updateView();
  }

  step(delta: number) {
    if (!this.session) return;
    this.pause();
    const target = Math.max(0, Math.min(this.session.totalTicks, this.session.tick + delta));
    this.session.seek(target);
    this.accumulator = 0;
    this.updateView();
  }

  seek(tick: number) {
    if (!this.session) return;
    const target = Math.max(0, Math.min(this.session.totalTicks, Math.round(tick)));
    this.session.seek(target);
    this.accumulator = 0;
    this.updateView();
  }

  setSpeed(value: number) {
    this.speed = value === 4 ? 4 : value === 2 ? 2 : 1;
    this.speedSelect.value = String(this.speed);
    this.accumulator = 0;
  }

  /** Advance playback for one rendered frame; call once per animation frame. */
  frame(dt: number) {
    if (!this.session) return;
    if (!this.playing) {
      if (this.dirty) {
        this.dirty = false;
        this.updateView();
      }
      return;
    }
    const stepSeconds = 1 / 60;
    this.accumulator += dt * this.speed;
    let advanced = 0;
    const limit = Math.max(1, Math.ceil((0.1 * this.speed) / stepSeconds) + 2);
    while (this.accumulator >= stepSeconds && !this.session.ended && advanced < limit) {
      this.session.stepOne();
      this.accumulator -= stepSeconds;
      advanced++;
    }
    if (this.session.ended) {
      this.playing = false;
      this.accumulator = 0;
      this.syncPlayButton();
    }
    if (advanced || this.session.ended) this.updateView();
    else if (this.dirty) {
      this.dirty = false;
      this.updateView();
    }
  }

  private syncPlayButton() {
    this.playButton.textContent = this.playing ? t('Pause', 'Пауза') : t('Play', 'Играть');
    this.playButton.setAttribute('aria-pressed', String(this.playing));
  }

  private updateView() {
    const session = this.session;
    const file = this.file;
    if (!session || !file) return;
    const snap = session.currentSnapshot();
    const total = session.totalTicks;
    setText(this.tick, snapshotTickLabel(snap, total));
    setText(this.time, `${formatReplayTime(snap.time)} / ${formatReplayTime(total / 60)}`);
    setText(this.phase, PHASE_LABEL[snap.phase]);
    setText(this.wave, String(snap.wave));
    setText(this.timer, `${Math.max(0, snap.timer).toFixed(1)}s`);
    setText(this.hp, `${Math.round(snap.player.hp)}`);
    setText(this.water, `${Math.round(snap.player.water)}/${Math.round(snap.player.tank)} L`);
    setText(this.capacitor, `${Math.round(snap.player.capacitor)}%`);
    setText(this.pos, `${snap.player.x.toFixed(1)}, ${snap.player.z.toFixed(1)}`);
    setText(this.enemies, String(snap.enemies.count));
    setText(this.enemyHp, formatInt(snap.enemies.hp));
    setText(this.points, formatInt(snap.points));
    setText(this.score, formatInt(snap.score.total));
    this.score.title = t(
      `Waves ${snap.score.waves} · Clean ${snap.score.clean} · Defense ${snap.score.defense} · Water ${snap.score.efficiency} · Chain ${snap.score.chain}`,
      `Волны ${snap.score.waves} · Чистота ${snap.score.clean} · Защита ${snap.score.defense} · Вода ${snap.score.efficiency} · Серия ${snap.score.chain}`,
    );
    setText(
      this.nozzle,
      `${NOZZLES[snap.player.nozzle].label} · ${MUTATORS[snap.player.mutator].label}`,
    );
    if (this.slider.value !== String(snap.tick)) this.slider.value = String(snap.tick);
    setText(
      this.sliderValue,
      `${formatInt(snap.tick)} / ${formatInt(total)} · ${formatReplayTime(snap.time)}`,
    );
    this.stepButton.disabled = session.ended;
    if (session.ended) {
      const computed = session.currentSummary();
      const stored = file.summary;
      const matches =
        computed.digest === stored.digest &&
        computed.outcome === stored.outcome &&
        computed.score.total === stored.score.total &&
        computed.tick === stored.tick;
      this.outcome.hidden = false;
      this.outcome.dataset.state = matches ? 'ok' : 'warn';
      const computedText = outcomeText(computed);
      this.outcome.textContent = matches
        ? computedText
        : `${t('Replay state differs from the saved summary. ', 'Состояние повтора не совпадает с сохранённой сводкой. ')}${computedText}`;
    } else {
      this.outcome.hidden = true;
      this.outcome.dataset.state = '';
      if (this.outcome.textContent) this.outcome.textContent = '';
    }
  }
}

export interface ReplayLibraryHooks {
  vault: ReplayVault;
  onWatch: (file: ReplayFile) => void;
}

function modeLabel(meta: StoredReplayMeta) {
  if (meta.start === 'yokai') return t('Yokai duel', 'Дуэль с Ёкаем');
  if (meta.start === 'crane') return t('Crane finale', 'Финал с краном');
  return meta.short ? t('Short shift', 'Короткая смена') : t('Normal shift', 'Обычная смена');
}

function outcomeLabel(meta: StoredReplayMeta) {
  if (meta.outcome === 'evicted') return t('Evicted', 'Выселение');
  if (meta.outcome === 'defeat') return t('Evacuated', 'Эвакуация');
  return t(`Stopped · wave ${meta.wave}`, `Прервано · волна ${meta.wave}`);
}

export class ReplayLibrary {
  private backdrop = el('replay-library-backdrop');
  private panel = el('replays');
  private title = el('replays-title');
  private summary = el('replays-summary');
  private loadButton = el<HTMLButtonElement>('replay-load-file');
  private fileInput = el<HTMLInputElement>('replay-file-input');
  private clearButton = el<HTMLButtonElement>('replay-clear-all');
  private status = el('replay-library-status');
  private empty = el('replay-empty');
  private list = el<HTMLUListElement>('replay-list');
  private closeButton = el<HTMLButtonElement>('replay-library-close');
  private opener: HTMLElement | null = null;

  constructor(private readonly hooks: ReplayLibraryHooks) {
    this.closeButton.addEventListener('click', () => this.closeSheet());
    this.loadButton.addEventListener('click', () => this.fileInput.click());
    this.fileInput.addEventListener('change', () => {
      const file = this.fileInput.files?.[0];
      this.fileInput.value = '';
      if (file) void this.loadFile(file);
    });
    this.clearButton.addEventListener('click', () => void this.clearAll());
    this.list.addEventListener('click', (event) => {
      const target = event.target as HTMLElement | null;
      const button = target?.closest<HTMLButtonElement>('button[data-action]');
      if (!button) return;
      const item = button.closest<HTMLElement>('.replay-item');
      const id = item?.dataset.replayId;
      const action = button.dataset.action;
      if (!id || !action) return;
      void this.itemAction(id, action);
    });
    this.backdrop.addEventListener('click', (event) => {
      if (event.target === this.backdrop) this.closeSheet();
    });
    document.addEventListener(
      'keydown',
      (event) => {
        if (!this.isOpen()) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          this.closeSheet();
          return;
        }
        if (event.key !== 'Tab') return;
        const stops = Array.from(
          this.panel.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href]',
          ),
        ).filter((node) => node.getClientRects().length > 0);
        if (!stops.length) return;
        const first = stops[0];
        const last = stops[stops.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (active && stops.includes(active) && active !== (event.shiftKey ? first : last)) return;
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      },
      true,
    );
  }

  isOpen() {
    return !this.backdrop.hidden;
  }

  async openSheet() {
    if (!this.isOpen()) {
      this.opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      this.backdrop.hidden = false;
    }
    await this.refresh();
    if (this.isOpen()) this.title.focus({ preventScroll: true });
  }

  closeSheet() {
    if (!this.isOpen()) return;
    this.backdrop.hidden = true;
    this.fileInput.blur();
    const opener = this.opener;
    this.opener = null;
    if (opener && document.contains(opener) && !(opener as HTMLButtonElement).disabled)
      opener.focus({ preventScroll: true });
  }

  private setStatus(message: string, error = false) {
    this.status.textContent = message;
    this.status.dataset.state = message ? (error ? 'error' : 'info') : '';
  }

  async refresh() {
    try {
      const items = await this.hooks.vault.list();
      if (!this.isOpen()) return;
      this.render(items);
      this.setStatus('');
    } catch (error) {
      this.render([]);
      this.empty.hidden = true;
      this.summary.textContent = '';
      this.clearButton.hidden = true;
      this.setStatus(
        t(
          `Could not read saved replays: ${messageOf(error)}`,
          `Не удалось прочитать повторы: ${messageOf(error)}`,
        ),
        true,
      );
    }
  }

  private render(items: StoredReplayMeta[]) {
    const totalBytes = items.reduce((sum, item) => sum + item.size, 0);
    this.summary.textContent = `${items.length} ${t('stored', 'сохранено')} · ${formatReplayBytes(totalBytes)}`;
    this.clearButton.hidden = items.length === 0;
    this.empty.hidden = items.length > 0;
    this.list.replaceChildren();
    for (const meta of items) {
      const item = document.createElement('li');
      item.className = 'replay-item';
      item.dataset.replayId = meta.id;
      item.dataset.outcome = meta.outcome;
      const info = document.createElement('div');
      info.className = 'replay-item-info';
      const name = document.createElement('strong');
      name.className = 'replay-item-name';
      name.textContent = meta.name;
      const metaLine = document.createElement('span');
      metaLine.className = 'replay-item-meta';
      metaLine.textContent = `${modeLabel(meta)} · ${t('Route', 'Маршрут')} ${meta.route} · ${outcomeLabel(meta)} · ${t('Score', 'Счёт')} ${formatInt(meta.score)}`;
      const stats = document.createElement('span');
      stats.className = 'replay-item-stats';
      stats.textContent = `${formatReplayTime(meta.elapsed)} · ${formatInt(meta.ticks)} ${t('ticks', 'тиков')} · ${formatInt(meta.kills)} ${t('kills', 'устранено')} · ${formatReplayBytes(meta.size)} · ${formatStoredDate(meta.createdAt)}`;
      info.append(name, metaLine, stats);
      const actions = document.createElement('div');
      actions.className = 'replay-item-actions';
      for (const [action, label, primary] of [
        ['watch', t('Watch', 'Смотреть'), true],
        ['download', t('Download', 'Скачать'), false],
        ['delete', t('Delete', 'Удалить'), false],
      ] as const) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.action = action;
        button.className = primary ? 'primary' : action === 'delete' ? 'danger' : 'secondary';
        button.textContent = label;
        button.setAttribute('aria-label', `${label} ${meta.name}`);
        actions.append(button);
      }
      item.append(info, actions);
      this.list.append(item);
    }
  }

  private async itemAction(id: string, action: string) {
    const meta = (await this.hooks.vault.list()).find((item) => item.id === id);
    const name = meta?.name ?? t('replay', 'повтор');
    try {
      if (action === 'delete') {
        await this.hooks.vault.delete(id);
        await this.refresh();
        this.setStatus(t(`Deleted ${name}.`, `Удалено: ${name}.`));
        return;
      }
      const file = await this.hooks.vault.load(id);
      if (!file) {
        this.setStatus(t('That replay is no longer stored.', 'Этот повтор больше не сохранён.'), true);
        return;
      }
      if (action === 'download') {
        downloadReplay(file);
        this.setStatus(t(`Downloaded ${name}.`, `Скачано: ${name}.`));
        return;
      }
      if (action === 'watch') {
        this.closeSheet();
        this.hooks.onWatch(file);
      }
    } catch (error) {
      this.setStatus(
        t(
          `Could not open replay: ${messageOf(error)}`,
          `Не удалось открыть повтор: ${messageOf(error)}`,
        ),
        true,
      );
    }
  }

  private async clearAll() {
    if (!window.confirm(t('Delete all saved replays?', 'Удалить все сохранённые повторы?'))) return;
    try {
      await this.hooks.vault.clear();
      await this.refresh();
      this.setStatus(t('All stored replays were deleted.', 'Все сохранённые повторы удалены.'));
    } catch (error) {
      this.setStatus(
        t(
          `Could not clear replays: ${messageOf(error)}`,
          `Не удалось очистить повторы: ${messageOf(error)}`,
        ),
        true,
      );
    }
  }

  async loadFile(file: File) {
    let text: string;
    try {
      text = await file.text();
    } catch (error) {
      this.setStatus(
        t(`Could not read file: ${messageOf(error)}`, `Не удалось прочитать файл: ${messageOf(error)}`),
        true,
      );
      return;
    }
    await this.loadText(text);
  }

  async showError(message: string) {
    await this.openSheet();
    this.setStatus(message, true);
  }

  async loadText(text: string) {
    let file: ReplayFile;
    try {
      file = parseReplay(text);
    } catch (error) {
      this.setStatus(
        t(
          `Could not load replay: ${messageOf(error)}`,
          `Не удалось загрузить повтор: ${messageOf(error)}`,
        ),
        true,
      );
      return;
    }
    this.closeSheet();
    this.hooks.onWatch(file);
  }
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
