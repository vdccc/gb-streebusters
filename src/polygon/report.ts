import { t } from '../i18n';
import type { ActorId, TrialEvent } from './events';
import { Metrics, metrics, type TrialMetrics } from './metrics';
import { firstDifference, type Recording } from './replay';
import type { TrialEnd, TrialSession } from './session';
import { actorName, amount, mountTimeline, resolution, Timeline } from './timeline';
import './report.css';

interface Hooks {
  seek(elapsedTicks: number): void;
  highlight(id: ActorId | undefined): void;
}

const endings: Record<TrialEnd, string> = {
  defeat: t('Defeat', 'Поражение'),
  victory: t('Victory', 'Победа'),
  horizon: t('Time limit', 'Время вышло'),
  clear: t('Street cleared', 'Улица зачищена'),
  encounter: t('Encounter over', 'Бой окончен'),
};
const labels = {
  propertiesStanding: t('Lots standing', 'Уцелело зданий'),
  propertyHp: t('Lots, HP', 'Здания, ОЗ'),
  propertyLoss: t('Lost, HP', 'Урон зданиям, ОЗ'),
  mechHp: t('Mech, HP', 'Мех, ОЗ'),
  waterSpent: t('Spent, L', 'Расход, л'),
  hpPerLiter: t('HP/L', 'ОЗ/л'),
  effective: t('Damage, HP', 'Урон, ОЗ'),
  kills: t('Kills', 'Уничтожено'),
  firstHit: t('First hit, tick', 'Попадание, такт'),
  firstKill: t('First kill, tick', 'Уничтожение, такт'),
  rollingDps: t('Last 1 s, HP/s', 'За 1 с, ОЗ/с'),
  peakDps: t('Peak, HP/s', 'Пик, ОЗ/с'),
  peakStart: t('Peak start, tick', 'Начало пика, такт'),
  openingDps: t('First 3 s, HP/s', 'За 3 с, ОЗ/с'),
  sustainedDps: t('Mean, HP/s', 'Среднее, ОЗ/с'),
  cpSpent: t('CP spent', 'Расход ОС'),
  denominatorTicks: t('DPS span, ticks', 'Расчёт урона, такт.'),
  firstBreach: t('First breach, tick', 'Первый ущерб, такт'),
  priorityKill: t('Priority kill, tick', 'Главная цель, такт'),
  clearTick: t('Clear, tick', 'Победа, такт'),
  attempted: t('Power, HP', 'Сила, ОЗ'),
  mitigated: t('Mitigated, HP', 'Защита, ОЗ'),
  absorbed: t('Shield, HP', 'Щит, ОЗ'),
  overkill: t('Excess, HP', 'Избыток, ОЗ'),
  paidSpend: t('Dispatch cost', 'Цена отправки'),
  bodies: t('Bodies deployed', 'Высадилось'),
  failedRedirects: t('Missed returns', 'Пропущено возвратов'),
  points: t('CP left', 'Осталось ОС'),
  reserves: t('Bottles left', 'Осталось баллонов'),
};
type Metric = keyof typeof labels;
type Sample = Partial<Pick<TrialMetrics, Metric>>;
const keys = Object.keys(labels) as Metric[];
const pageSize = 8;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(text: string, action: () => void) {
  const node = el('button', text);
  node.type = 'button';
  node.onclick = action;
  return node;
}

function select(label: string) {
  const node = el('select');
  node.setAttribute('aria-label', label);
  return node;
}

function change(node: HTMLElement, value: string) {
  if (node.textContent !== value) node.textContent = value;
}

function delta(a?: number | null, b?: number | null) {
  if (a == null || b == null) return '—';
  const d = amount(b - a);
  return b > a && d !== '0' ? `+${d}` : d;
}

function readings(host: HTMLElement) {
  const focus = select(t('Live reading', 'Показатель'));
  const value = el('strong');
  const top = el('div');
  top.className = 'reading';
  top.append(focus, value);
  const details = el('details');
  const table = el('table');
  const heading = table.createTHead().insertRow();
  const body = table.createTBody();
  heading.append(el('th', t('Measure', 'Показатель')), el('th', 'A'), el('th', 'B'), el('th', 'B−A'));
  for (const key of keys) {
    focus.add(new Option(labels[key], key));
    const row = body.insertRow();
    row.append(el('th', labels[key]), el('td'), el('td'), el('td'));
  }
  focus.value = 'effective';
  details.append(el('summary', t('All readings', 'Все показатели')), table);
  host.append(top, details);
  let current: Sample = {};
  focus.onchange = () => change(value, amount(current[focus.value as Metric]));
  return (b: Sample, a?: Sample) => {
    current = b;
    change(value, amount(b[focus.value as Metric]));
    table.classList.toggle('solo', !a);
    change(heading.cells[2], a ? 'B' : t('Now', 'Сейчас'));
    keys.forEach((key, i) => {
      const cells = body.rows[i].cells;
      change(cells[1], amount(a?.[key]));
      change(cells[2], amount(b[key]));
      change(cells[3], delta(a?.[key], b[key]));
    });
  };
}

function pager(host: HTMLElement, redraw: () => void) {
  const nav = el('div');
  nav.className = 'pages';
  let page = 0;
  const prev = button(t('Back', 'Назад'), () => {
    page--;
    redraw();
  });
  const next = button(t('Next', 'Далее'), () => {
    page++;
    redraw();
  });
  const count = el('span');
  nav.append(prev, count, next);
  host.append(nav);
  return {
    reset() {
      page = 0;
    },
    start(total: number) {
      const last = Math.max(0, Math.ceil(total / pageSize) - 1);
      page = Math.max(0, Math.min(last, page));
      nav.hidden = !last;
      prev.disabled = !page;
      next.disabled = page === last;
      change(count, `${page + 1} / ${last + 1}`);
      return page * pageSize;
    },
  };
}

function trace(host: HTMLElement, hooks: Hooks, choose: (target: ActorId) => void) {
  const heading = el('summary');
  const details = el('details');
  details.append(heading);
  const nodes = Array.from({ length: pageSize }, () => {
    const block = el('div');
    block.className = 'event';
    const tick = button('', () => hooks.seek(row.tick + 1));
    const actor = button('', () => choose(row.targetId));
    const text = el('p');
    const links = el('small');
    block.append(tick, actor, text, links);
    details.append(block);
    let row: TrialEvent;
    return (event?: TrialEvent) => {
      block.hidden = !event;
      if (!event || row === event) return;
      row = event;
      change(tick, `${t('Tick', 'Такт')} ${row.tick}`);
      change(actor, `${row.source} → ${actorName(row.targetId)}`);
      change(text, resolution(row));
      const owner = actorName(row.owner);
      const parent = row.parent == null ? '—' : row.parent;
      const tags = `#${row.seq} · ${owner} · ${row.activation} / ${parent} / ${row.root}`;
      change(
        links,
        `${tags}\n${t('Event · owner · use / parent / root', 'Событие · владелец · пуск / предок / источник')}`,
      );
    };
  });
  let events: readonly TrialEvent[] = [];
  const pages = pager(details, show);
  function show() {
    const start = pages.start(events.length);
    nodes.forEach((draw, i) => draw(events[start + i]));
  }
  details.ontoggle = () => {
    if (details.open) show();
  };
  host.append(details);
  return (rows: readonly TrialEvent[]) => {
    if (events !== rows) pages.reset();
    events = rows;
    change(heading, `${t('Resolution order', 'Порядок событий')} · ${events.length}`);
    if (details.open) show();
  };
}

function contacts(host: HTMLElement, choose: (id: ActorId) => void, hooks: Hooks) {
  const heading = el('h3', t('First hits · tick / HP lost', 'Первые попадания · такт / урон'));
  const empty = el('p', t('No impacts yet', 'Пока нет попаданий'));
  host.append(heading, empty);
  let live: Timeline;
  let base: Timeline | undefined;
  let ids: ActorId[] = [];
  let ticks = 0;
  const nodes = Array.from({ length: pageSize }, () => {
    const row = el('div');
    row.className = 'contact';
    let id: ActorId;
    const actor = button('', () => choose(id));
    const first = button('', () => hooks.seek(live.contacts.get(id)!.first! + 1));
    const comparison = el('small');
    row.append(actor, first, comparison);
    host.append(row);
    return (key?: ActorId) => {
      row.hidden = key === undefined;
      if (key === undefined) return;
      id = key;
      const b = live.contacts.get(id);
      const a = base?.contacts.get(id);
      actor.setAttribute('aria-pressed', String(live.target === id));
      change(actor, actorName(id) + (b?.killed ? t(' · down', ' · уничтожен') : ''));
      first.disabled = b?.first == null || b.first >= ticks;
      change(first, `${base ? 'B ' : ''}${amount(b?.first)} / ${amount(b?.damage ?? 0)}`);
      const diff = `A ${amount(a?.first)} / ${amount(a?.damage ?? 0)} · B−A ${delta(a?.damage ?? 0, b?.damage ?? 0)}`;
      const blocked = `${t('Blocked', 'Защита')}: ${amount(b?.blocked)}`;
      comparison.hidden = !base && !b?.blocked;
      change(comparison, base ? diff : blocked);
    };
  });
  const pages = pager(host, show);
  function show() {
    empty.hidden = !!ids.length;
    const start = pages.start(ids.length);
    nodes.forEach((draw, i) => draw(ids[start + i]));
  }
  return (timeline: Timeline, elapsed: number, other?: Timeline) => {
    if (live !== timeline) pages.reset();
    live = timeline;
    base = other;
    ticks = elapsed;
    const ordered = Array.from(live.contacts.values());
    ordered.sort((a, b) => (a.first ?? Infinity) - (b.first ?? Infinity) || a.firstSeq - b.firstSeq);
    ids = ordered.map((c) => c.target);
    if (base) {
      for (const key of base.contacts.keys()) {
        if (!live.contacts.has(key)) ids.push(key);
      }
    }
    show();
  };
}

function filters(host: HTMLElement, hooks: Hooks, redraw: () => void) {
  const target = select(t('Target or part', 'Цель или деталь'));
  const source = select(t('Source', 'Источник'));
  const group = el('div');
  group.className = 'filters';
  group.append(target, source);
  host.append(group);
  const ids: ActorId[] = [];
  const known = new Set<ActorId>();
  const sources = new Set<string>();
  function reset() {
    target.replaceChildren(new Option(t('All targets', 'Все цели'), ''));
    source.replaceChildren(new Option(t('All sources', 'Все источники'), ''));
    ids.length = 0;
    known.clear();
    sources.clear();
  }
  reset();
  function choose(id?: ActorId) {
    const index = id === undefined ? -1 : ids.indexOf(id);
    target.selectedIndex = index + 1;
    hooks.highlight(id);
    redraw();
  }
  target.onchange = () => choose(ids[target.selectedIndex - 1]);
  source.onchange = redraw;
  return {
    choose,
    reset,
    get target() {
      return ids[target.selectedIndex - 1];
    },
    get source() {
      return source.value || undefined;
    },
    sync(live: Timeline, base?: Timeline) {
      for (const index of [live, base]) {
        if (!index) continue;
        for (const id of index.targets) {
          if (known.has(id)) continue;
          known.add(id);
          target.add(new Option(actorName(id), String(ids.length)));
          ids.push(id);
        }
        for (const name of index.sources) {
          if (sources.has(name)) continue;
          sources.add(name);
          source.add(new Option(name, name));
        }
      }
    },
  };
}

function sampleStatus(session: TrialSession, live: Timeline) {
  const { reason, paused, spec, combatTick } = session;
  const state = reason ? endings[reason] : paused ? t('Paused', 'Пауза') : t('Running', 'Идёт бой');
  const flags = [
    state,
    `${combatTick}/${spec.horizon} ${t('ticks', 'такт.')}`,
    `${amount(combatTick / 60)} ${t('s', 'с')}`,
  ];
  if (spec.sandbox) flags.push(t('Sandbox', 'Песочница'));
  if (live.edits) flags.push(`${t('Edited', 'Изменено')}: ${live.edits}`);
  return flags.join(' · ');
}

function breakdown(host: HTMLElement) {
  const group = el('details');
  const content = el('p');
  group.append(el('summary', t('Stock and effects', 'Запасы и эффекты')), content);
  host.append(group);
  let current: TrialMetrics;
  let source: string | undefined;
  let target: ActorId | undefined;

  function show() {
    if (!group.open || !current) return;
    const { water, statuses, unresolved, openings } = current;
    const lines: string[] = [];
    function list(title: string, values: Record<string, number>) {
      const entries = Object.entries(values).map(([name, value]) => `${name} ${amount(value)}`);
      if (entries.length) lines.push(`${title}: ${entries.join(', ')}`);
    }
    lines.push(`${t('Tank, L', 'Бак, л')}: ${amount(water.opening)} → ${amount(water.closing)}`);
    lines.push(
      `${t('In / spent / lost, L', 'Приход / расход / потери, л')}: ${amount(water.inflow)} / ${amount(water.spent)} / ${amount(water.lost)}`,
    );
    lines.push(
      `${t('Parked / reclaimed / cart, L', 'Передано / возвращено / в тележке, л')}: ${amount(water.parked)} / ${amount(water.reclaimed)} / ${amount(water.cart)}`,
    );
    lines.push(`${t('Overflow, L', 'Перелив, л')}: ${amount(water.overflow)}`);
    list(t('Received, L', 'Получено, л'), water.received);
    list(t('Blocked', 'Без урона'), current.blocked);
    list(t('Offers', 'Предложения'), current.offers);
    list(t('Picks', 'Выбор'), current.choices);
    if (unresolved.length)
      lines.push(`${t('Still active', 'В бою')}: ${unresolved.map(actorName).join(', ')}`);
    if (target === undefined) list(t('Status ticks', 'Эффекты, такт.'), statuses.durations);
    else {
      list(actorName(target), statuses.victims[target] ?? {});
      const threat = current.threats[target];
      if (threat)
        lines.push(
          `${t('Contact / strike / delay, ticks', 'Контакт / удар / задержка, такт.')}: ${amount(threat.contact)} / ${amount(threat.strike)} / ${amount(threat.delay)}`,
        );
    }
    for (const o of openings) {
      lines.push(
        `${t('Pad', 'Площадка')} ${o.pad} · ${t('Tick', 'Такт')} ${o.start} · ${o.usefulTicks} ${t('hit ticks', 'такт. с уроном')} · ${amount(o.hpLost)} ${t('HP', 'ОЗ')}`,
      );
    }
    const sources = source ? [source] : Object.keys(current.abilities);
    for (const id of sources) {
      const a = current.abilities[id];
      if (!a) continue;
      const d = current.sources[id];
      if (d)
        lines.push(
          `${id}: ${amount(d.effective)} ${t('HP', 'ОЗ')} · ${amount(d.sustainedDps)} ${t('HP/s', 'ОЗ/с')} · ${amount(d.waterSpent)} ${t('L', 'л')}`,
        );
      list(id, a.actions);
      list(`${id} · ${t('Rejected', 'Отклонено')}`, a.rejections);
      list(id, a.intents);
      if (a.uptime != null) lines.push(`${id} · ${t('Active', 'Активно')} ${amount(a.uptime * 100)}%`);
    }
    change(content, lines.join('\n'));
  }
  group.ontoggle = show;
  return (value: TrialMetrics, actor?: ActorId, id?: string) => {
    current = value;
    target = actor;
    source = id;
    show();
  };
}

export function mountReport(host: HTMLElement, hooks: Hooks) {
  const root = el('section');
  root.className = 'trial-report';
  root.setAttribute('aria-label', t('Trial report', 'Отчёт об испытании'));
  const status = el('p');
  root.append(status);
  const numbers = readings(root);
  const comparison = el('p');
  const settings = el('details');
  const setup = el('p');
  settings.append(el('summary', t('Test conditions', 'Условия испытания')), setup);
  root.append(comparison, settings);

  const filter = filters(root, hooks, () => {
    reindex();
    draw();
  });
  const details = breakdown(root);
  const time = el('div');
  time.className = 'time-strip';
  root.append(time);
  const bars = mountTimeline(time, hooks.seek);
  const hits = contacts(root, filter.choose, hooks);
  const log = trace(root, hooks, filter.choose);
  host.replaceChildren(root);

  let session: TrialSession;
  let pinned: Recording | null | undefined;
  let events: readonly TrialEvent[] | undefined;
  let live: Timeline;
  let base: Timeline | undefined;
  let prefix = new Metrics();
  let cursor = 0;
  let result: TrialMetrics;
  let last = -1;
  let count = -1;
  let paused = false;
  function reindex() {
    const { horizon } = session.spec;
    live = new Timeline(horizon, filter.target, filter.source);
    base = pinned ? new Timeline(horizon, filter.target, filter.source) : undefined;
  }
  function draw() {
    const ticks = session.combatTick;
    live.append(session.ledger.events, Infinity);
    if (pinned && ticks <= pinned.result.elapsedTicks) {
      base?.append(pinned.events, ticks === pinned.result.elapsedTicks ? Infinity : ticks);
    }
    details(result, filter.target, filter.source);
    filter.sync(live, base);
    bars(live, ticks);
    hits(live, ticks, pinned && ticks <= pinned.result.elapsedTicks ? base : undefined);
    log(live.rows);
    change(status, sampleStatus(session, live));
  }
  function compare(a: Recording, ticks: number): Sample {
    const end = a.result.elapsedTicks;
    const status = a.result.reason ? endings[a.result.reason] : t('Partial', 'Часть записи');
    const text = [`A · ${status} · ${end} ${t('ticks', 'такт.')}`];
    if (a.sandbox) text.push(t('Sandbox', 'Песочница'));
    if (ticks > end) text.push(t('Past A’s last tick', 'Запись A закончилась'));
    if (ticks === end || session.reason) {
      const diff = firstDifference(a, { ...a, events: session.ledger.events, result });
      text.push(
        diff
          ? t(
              `First difference at tick ${diff.tick}: ${diff.field}`,
              `Первое отличие на такте ${diff.tick}: ${diff.field}`,
            )
          : t('Identical sample', 'Результаты совпали'),
      );
    }
    change(comparison, text.join(' · '));
    if (ticks > end) return {};
    if (ticks === end) return a.result;
    while (cursor < a.events.length && a.events[cursor].tick < ticks) {
      prefix.record(a.events[cursor++]);
    }
    return prefix.read(ticks);
  }
  return {
    update(next: TrialSession, a?: Recording | null) {
      const ticks = next.combatTick;
      const changed = events !== next.ledger.events || ticks < last;
      const refresh = changed || a !== pinned || paused !== next.paused;
      if (!refresh && ticks === last && count === events?.length) return;
      if (!refresh && !next.paused && !next.reason && ticks - last < 6) return;
      session = next;
      if (changed) filter.reset();
      if (changed || a !== pinned) {
        prefix = new Metrics();
        cursor = 0;
        pinned = a;
        events = next.ledger.events;
        reindex();
        const s = session.spec;
        const shift = s.short ? t('Short', 'Короткая смена') : t('Full', 'Полная смена');
        const mode = s.director === 'fixed' ? t('Fixed', 'По расписанию') : t('Live', 'Адаптивно');
        change(
          setup,
          `${s.fixture} · ${s.variant} · ${t('Seed', 'Сид')} ${s.seed} · ${t('Route', 'Маршрут')} ${s.route} · ${shift} · ${mode} · ${s.control}\n${s.pair.slots.join(' / ')} · ${s.pair.mutators.join(' / ')}\n${s.kit.join(', ')}`,
        );
      }
      last = ticks;
      paused = next.paused;
      count = next.ledger.events.length;
      comparison.hidden = !a;
      result = metrics(session);
      numbers(result, a ? compare(a, ticks) : undefined);
      draw();
    },
  };
}
