import { decimal, t } from '../i18n';
import type { ActorId, TrialEvent } from './events';

const lanes = {
  lock: t('Lock', 'Захват'),
  hit: t('Hit', 'Удар'),
  refill: t('Refill', 'Заправка'),
  edit: t('Edit', 'Правка'),
};
type Lane = keyof typeof lanes;
const columns = 240;

function laneOf(e: TrialEvent): Lane | undefined {
  if (e.kind === 'impact') return 'hit';
  if (e.kind === 'edit') return 'edit';
  if (e.kind === 'intent' && (e.state === 'lock' || e.state === 'warn')) return 'lock';
  if (e.kind === 'resource' && e.resource === 'water' && e.after > e.before) return 'refill';
}

export function actorName(id: ActorId) {
  return typeof id === 'number' ? `#${id}` : id;
}

export function amount(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return '—';
  return decimal(Math.round(n * 100) / 100);
}

export interface Contact {
  target: ActorId;
  first: number | null;
  firstSeq: number;
  damage: number;
  blocked: number;
  killed: boolean;
}

export class Timeline {
  readonly contacts = new Map<ActorId, Contact>();
  readonly targets = new Set<ActorId>();
  readonly sources = new Set<string>();
  readonly rows: TrialEvent[] = [];
  readonly bars = new Map<Lane, Uint8Array>();
  private processed = 0;
  edits = 0;

  constructor(
    readonly horizon: number,
    readonly target?: ActorId,
    readonly source?: string,
  ) {
    for (const key of Object.keys(lanes) as Lane[]) this.bars.set(key, new Uint8Array(columns));
  }

  append(events: readonly TrialEvent[], through: number) {
    while (this.processed < events.length && events[this.processed].tick < through) {
      const e = events[this.processed++];
      this.targets.add(e.targetId);
      this.sources.add(e.source);
      if (e.kind === 'edit') this.edits++;
      if (this.source !== undefined && this.source !== e.source) continue;
      if (e.kind === 'impact') this.contact(e);
      if (this.target !== undefined && this.target !== e.targetId) continue;
      this.rows.push(e);
      const lane = laneOf(e);
      if (lane) this.mark(lane, e.tick, e.kind === 'intent' ? e.duration : 1);
    }
  }

  private mark(lane: Lane, tick: number, duration: number) {
    const scale = columns / this.horizon;
    const start = Math.min(columns - 1, Math.floor(tick * scale));
    const end = Math.ceil((tick + duration) * scale);
    this.bars.get(lane)!.fill(1, start, Math.max(start + 1, end));
  }

  private contact(e: Extract<TrialEvent, { kind: 'impact' }>) {
    let row = this.contacts.get(e.targetId);
    if (!row) {
      row = { target: e.targetId, first: null, firstSeq: e.seq, damage: 0, blocked: 0, killed: false };
      this.contacts.set(e.targetId, row);
    }
    if (row.first === null && e.effective > 0) {
      row.first = e.tick;
      row.firstSeq = e.seq;
    }
    row.damage += e.effective;
    row.blocked += e.absorbed + e.mitigated;
    row.killed ||= e.killed;
  }
}

/** A bounded path per lane, independent of how many contacts a burst produced. */
function path(bins: Uint8Array) {
  let d = '';
  for (let i = 0; i < bins.length; ) {
    if (!bins[i]) {
      i++;
      continue;
    }
    const start = i;
    while (bins[i]) i++;
    d += `M${start} 1H${i}V9H${start}Z`;
  }
  return d;
}

export function mountTimeline(host: HTMLElement, seek: (elapsed: number) => void) {
  const paths = new Map<Lane, SVGPathElement>();
  const ns = 'http://www.w3.org/2000/svg';
  for (const key of Object.keys(lanes) as Lane[]) {
    const label = document.createElement('span');
    label.textContent = lanes[key];
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', `0 0 ${columns} 10`);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');

    const bar = document.createElementNS(ns, 'path');
    paths.set(key, bar);
    svg.append(bar);

    const row = document.createElement('div');
    row.dataset.lane = key;
    row.append(label, svg);
    host.append(row);
  }

  const range = document.createElement('input');
  range.type = 'range';
  range.min = '0';
  range.setAttribute('aria-label', t('Replay through tick', 'Повторить до такта включительно'));
  const label = document.createElement('output');
  const show = () => {
    label.textContent = t(`Tick ${range.value}`, `Такт ${range.value}`);
  };
  let dragging = false;
  range.oninput = () => {
    dragging = true;
    show();
  };
  range.onchange = () => {
    dragging = false;
    seek(range.valueAsNumber + 1);
  };
  range.onpointercancel = range.onblur = () => {
    dragging = false;
  };
  host.append(label, range);

  return (timeline: Timeline, ticks: number) => {
    for (const [lane, bins] of timeline.bars) paths.get(lane)!.setAttribute('d', path(bins));
    host.style.setProperty('--played', `${100 * Math.min(1, ticks / timeline.horizon)}%`);
    if (dragging) return;
    range.disabled = ticks < 2;
    range.max = String(Math.max(0, ticks - 1));
    range.value = range.max;
    show();
    if (!ticks) label.textContent = '—';
  };
}

const results = {
  requested: t('Requested', 'Запрос'),
  accepted: t('Accepted', 'Принято'),
  rejected: t('Rejected', 'Отклонено'),
  cancelled: t('Cancelled', 'Отмена'),
  ready: t('Ready', 'Готово'),
  proc: t('Triggered', 'Сработало'),
};
const states = {
  warn: t('Warning', 'Предупреждение'),
  lock: t('Lock', 'Захват'),
  commit: t('Attack', 'Атака'),
  interrupt: t('Interrupted', 'Прервано'),
  cancel: t('Cancelled', 'Отмена'),
  release: t('Release', 'Сброс'),
};
const resources = {
  water: t('Water, L', 'Вода, л'),
  cart: t('Cart, L', 'Тележка, л'),
  hp: t('HP', 'ОЗ'),
  cp: t('CP', 'ОС'),
  xp: t('XP', 'Опыт'),
  bottles: t('Bottles', 'Баллоны'),
  tank: t('Tank, L', 'Бак, л'),
};

export function resolution(e: TrialEvent): string {
  switch (e.kind) {
    case 'impact': {
      const hp = `${amount(e.before)} → ${amount(e.after)} ${t('HP', 'ОЗ')}`;
      const loss = e.effective ? `−${amount(e.effective)}` : t('Blocked', 'Без урона');
      const split = `${amount(e.attempted)} − ${amount(e.mitigated)} = ${amount(e.absorbed)} + ${amount(e.effective)} + ${amount(e.overkill)}`;
      return `${loss} · ${hp} · ${e.pool}:${e.poolId}\n${t('Power − mitigation = shield + loss + excess', 'Сила − защита = щит + урон + избыток')}\n${split}${e.reason ? ` · ${e.reason}` : ''}`;
    }
    case 'resource':
      return `${resources[e.resource]}: ${amount(e.before)} → ${amount(e.after)}`;
    case 'action':
      return `${results[e.result]}${e.reason ? ` · ${e.reason}` : ''}${e.cost == null ? '' : ` · ${amount(e.cost)} ${t('L', 'л')}`}`;
    case 'intent':
      return `${states[e.state]} · ${e.duration} ${t('ticks', 'такт.')}`;
    case 'status':
      return `${e.status} · ${e.duration} ${t('ticks', 'такт.')}${e.distance == null ? '' : ` · ${amount(e.distance)} ${t('tiles', 'кл.')}`}`;
    case 'arrival':
    case 'spawn':
      return `${e.kind === 'arrival' ? t('Arrival', 'Прибытие') : t('Spawn', 'Выход')} · ${e.role} · ${e.opportunity}`;
    case 'death':
      return `${t('Destroyed', 'Уничтожено')} · ${e.pool}:${e.poolId}`;
    case 'decision':
      return `${t('Choice', 'Выбор')} · ${e.choice}`;
    case 'edit':
      return `${e.key}: ${JSON.stringify(e.before)} → ${JSON.stringify(e.after)}`;
    case 'phase':
      return `${t('Wave', 'Волна')} ${e.wave} · ${e.phase}`;
  }
}
