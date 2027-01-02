import { entries } from '../expansion/registry';
import { decimal, t } from '../i18n';
import type { Input } from '../model';
import { equip, tune, type NozzlePair } from '../nozzle-pair';
import {
  compatible,
  isWater,
  MUTATORS,
  NOZZLES,
  NOZZLE_ORDER,
  type Mutator,
  type NozzleId,
} from '../nozzles';
import { RULE_DESCRIPTORS, type RuleDescriptor, type RuleEdit } from '../rules';
import { itemArt } from '../upgrade-art';
import type { Streets } from '../view';
import { arena } from './arena';
import { edit, ruleDiff, ruleValue } from './edits';
import { LiveStats } from './live-stats';
import { TrialSession } from './session';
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

type NumberRule = Extract<RuleDescriptor, { kind: 'number' }>;

function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}
function field(title: string, control: HTMLElement) {
  const label = node('label', '', 'poly-field');
  label.append(node('span', title), control);
  return label;
}
function numeric(value: number, min: number, max: number, step: number) {
  const control = node('input');
  control.type = 'number';
  Object.assign(control, { min, max, step, value });
  control.required = true;
  return control;
}
function labelOf(id: string) {
  if (Object.hasOwn(NOZZLES, id)) return NOZZLES[id as NozzleId].label;
  if (Object.hasOwn(MUTATORS, id)) return MUTATORS[id as Mutator].label;
  if (Object.hasOwn(entries, id)) return entries[id as keyof typeof entries].label;
  if (id === 'mech') return t('Mech', 'Мех');
  return id;
}
function focusStreet() {
  document.getElementById('street')?.focus({ preventScroll: true });
}
const compactQuery = '(max-width: 979px), (max-height: 570px)';

export function mountPolygon({ exit, clearInput, streets }: PolygonOptions): PolygonController {
  let session = new TrialSession(arena());
  let readInput: (() => Input) | undefined;
  let renderedPair = '';
  let elapsed = 0;
  const stats = new LiveStats();
  const compact = matchMedia(compactQuery);
  const lifetime = new AbortController();
  const { signal } = lifetime;

  const root = node('section');
  root.id = 'polygon-ui';
  root.setAttribute('aria-label', t('Test Polygon', 'Полигон'));
  const bar = node('div', '', 'poly-bar');
  const setup = node('aside', '', 'poly-panel poly-left');
  setup.id = 'polygon-setup';
  setup.setAttribute('aria-label', t('Weapons', 'Оружие'));
  const reportHost = node('aside', '', 'poly-panel poly-right');
  reportHost.id = 'polygon-report';
  reportHost.setAttribute('aria-label', t('Statistics', 'Статистика'));
  const notice = node('div', '', 'poly-notice');
  notice.setAttribute('role', 'status');

  function tell(message: string, error = false) {
    notice.textContent = message;
    notice.classList.toggle('poly-error', error);
  }
  function pause() {
    if (!session.paused) session.action({ kind: 'pause' });
    clearInput();
    if (root.isConnected) refresh();
  }
  function failed(error: unknown, stop = true) {
    if (stop) pause();
    const reason = error instanceof Error ? error.message : String(error);
    tell(t(`Stopped: ${reason}`, `Остановлено: ${reason}`), true);
  }
  function attempt(run: () => void, stopOnError = true) {
    tell('');
    try {
      run();
    } catch (error) {
      failed(error, stopOnError);
    }
    refresh();
  }
  function button(text: string, run: () => void, id = '') {
    const control = node('button', text);
    control.type = 'button';
    if (id) control.id = `polygon-${id}`;
    control.onclick = (event) => {
      attempt(run);
      if (event instanceof MouseEvent && event.detail > 0 && id !== 'exit') focusStreet();
    };
    return control;
  }
  function inputFrame(): Input {
    if (readInput) return readInput();
    const game = session.game;
    return {
      x: 0,
      z: 0,
      aim: { ...game.player.aim },
      spray: false,
      pulse: false,
      burst: false,
    };
  }
  function resume() {
    clearInput();
    if (session.reason) return;
    session.action({ kind: 'resume' });
    document.getElementById('street')?.focus({ preventScroll: true });
    refresh();
  }

  const exitButton = button(t('Exit', 'Выход'), exit, 'exit');
  const runButton = button('', () => (session.paused ? resume() : pause()), 'run');
  const clock = node('strong', '', 'poly-clock');
  const stepButton = button(
    t('Step', 'Шаг'),
    () => {
      if (!session.paused) pause();
      session.advance(inputFrame());
    },
    'step',
  );
  const speedButton = button(
    '1×',
    () => {
      session.speed = session.speed === 1 ? 0.25 : 1;
    },
    'speed',
  );
  const resetButton = button(t('Reset', 'Сброс'), () => resetArena(), 'reset');
  const barMain = node('div', '', 'poly-bar-main');
  barMain.append(runButton, clock, stepButton, speedButton, resetButton);

  const weaponsToggle = button(
    t('Weapons', 'Оружие'),
    () => {
      setPanels(setup.hidden, false);
    },
    'weapons-toggle',
  );
  const statsToggle = button(
    t('Stats', 'Статистика'),
    () => {
      setPanels(false, reportHost.hidden);
    },
    'stats-toggle',
  );
  const barTools = node('div', '', 'poly-bar-tools');
  barTools.append(weaponsToggle, statsToggle);
  bar.append(exitButton, barMain, barTools);

  // Left: weapon selector, then live tweaks for the selected weapon and mutator.
  const setupHead = node('div', '', 'poly-panel-head');
  setupHead.append(node('h2', t('Weapons', 'Оружие')));
  const slotsHost = node('div', '', 'poly-slots');
  const gridHost = node('div', '', 'poly-weapons');
  const modHost = node('div', '', 'poly-mod');
  const tweaksHost = node('div', '', 'poly-tweaks');
  setup.append(setupHead, slotsHost, gridHost, modHost, tweaksHost);

  // Right: live statistics.
  const statsHead = node('div', '', 'poly-panel-head');
  statsHead.append(node('h2', t('Statistics', 'Статистика')));
  const clearStatsButton = button(
    t('Clear stats', 'Сбросить статистику'),
    () => {
      stats.clear(session);
    },
    'clear-stats',
  );
  clearStatsButton.classList.add('poly-small');
  statsHead.append(clearStatsButton);
  const hero = node('div', '', 'poly-stat-hero');
  const heroLabel = node('span', t('Damage dealt', 'Нанесено урона'));
  const heroValue = node('strong');
  heroValue.dataset.stat = 'damage';
  const heroUnit = node('small');
  hero.append(heroLabel, heroValue, heroUnit);
  const statGrid = node('div', '', 'poly-stat-grid');
  const statValues = new Map<string, HTMLElement>();
  const addStat = (key: string, label: string) => {
    const card = node('div', '', 'poly-stat');
    const value = node('strong');
    value.dataset.stat = key;
    card.append(node('span', label), value);
    statGrid.append(card);
    statValues.set(key, value);
  };
  addStat('dps', t('DPS', 'У/с'));
  addStat('hits', t('Hits', 'Попадания'));
  addStat('kills', t('Kills', 'Уничтожено'));
  addStat('respawns', t('Respawns', 'Возрождений'));
  addStat('waterSpent', t('Water spent', 'Расход воды'));
  addStat('water', t('Water left', 'Вода в баке'));
  addStat('hpPerLiter', t('HP per L', 'ОЗ на л'));
  addStat('alive', t('Targets alive', 'Целей живых'));
  addStat('soaked', t('Soaked', 'Намочено'));
  addStat('corroded', t('Corroded', 'Коррозия'));
  addStat('stunned', t('Stunned', 'Оглушено'));
  addStat('pressure', t('Pressure', 'Напор'));
  addStat('time', t('Time · ticks', 'Время · такты'));
  const sourceHeading = node('h3', t('By weapon', 'По оружию'));
  const sourceTable = node('table', '', 'poly-sources');
  const sourceHead = sourceTable.createTHead().insertRow();
  sourceHead.append(
    node('th', t('Source', 'Источник')),
    node('th', t('HP', 'ОЗ')),
    node('th', t('Hits', 'Поп.')),
    node('th', t('Kills', 'Уб.')),
  );
  const sourceBody = sourceTable.createTBody();
  reportHost.append(statsHead, hero, statGrid, sourceHeading, sourceTable);

  const hint = node('div', '', 'poly-hint');
  hint.append(
    node(
      'span',
      t(
        'WASD / arrows move · Mouse aim, hold to spray · Q swap · Space pulse',
        'WASD / стрелки — ход · Мышь — прицел, зажать — струя · Q — смена · Пробел — импульс',
      ),
      'poly-hint-keys',
    ),
    node(
      'span',
      t(
        'Left stick moves · Right stick aims and sprays',
        'Левый стик — ход · Правый стик — прицел и струя',
      ),
      'poly-hint-touch',
    ),
  );

  root.append(bar, setup, reportHost, hint, notice);

  function setPanels(left: boolean, right: boolean) {
    if (compact.matches && left && right) right = false;
    setup.hidden = !left;
    reportHost.hidden = !right;
    weaponsToggle.setAttribute('aria-expanded', String(left));
    statsToggle.setAttribute('aria-expanded', String(right));
    if (right) renderStats();
  }

  function applyPair(next: NozzlePair) {
    if (JSON.stringify(next) === JSON.stringify(session.pair)) return;
    attempt(() => {
      if (!session.liveEquip(next))
        throw new Error(t('Cannot change weapon now', 'Сейчас нельзя сменить оружие'));
    }, false);
  }

  function ruleList(nozzle: NozzleId, mod: Mutator) {
    const nozzlePrefix = isWater(nozzle) ? `mechanic.${nozzle}.` : `nozzle.${nozzle}.`;
    const modPrefixes = [`mod.${mod}.`, `mechanic.${mod}.`];
    const nozzleRules = RULE_DESCRIPTORS.filter(
      (d): d is NumberRule => d.kind === 'number' && d.key.startsWith(nozzlePrefix),
    );
    const modRules = RULE_DESCRIPTORS.filter(
      (d): d is NumberRule =>
        d.kind === 'number' && modPrefixes.some((prefix) => d.key.startsWith(prefix)),
    );
    return { nozzleRules, modRules };
  }

  function tweakField(d: NumberRule, onEdit?: () => void) {
    const current = ruleValue(session.game.rules, d.key);
    const control = numeric(Number(current), d.min, d.max, d.step);
    control.dataset.rule = d.key;
    control.id = `polygon-tweak-${d.key.replaceAll('.', '-')}`;
    control.title = `${d.key} · ${d.timing}`;
    control.onchange = () => {
      attempt(() => {
        if (!control.checkValidity()) throw new RangeError(control.validationMessage);
        const value = control.valueAsNumber;
        if (value !== ruleValue(session.game.rules, d.key))
          edit(session, [{ key: d.key, kind: 'number', value } as RuleEdit]);
        control.value = String(ruleValue(session.game.rules, d.key));
        onEdit?.();
      }, false);
      focusStreet();
    };
    return field(`${d.name} · ${d.unit}`, control);
  }

  function renderTweaks() {
    const offset = setup.scrollTop;
    const { active, slots, mutators } = session.pair;
    const nozzle = slots[active];
    const mod = mutators[active];
    const { nozzleRules, modRules } = ruleList(nozzle, mod);
    tweaksHost.replaceChildren();
    const heading = node('h3', t('Weapon tweaks', 'Настройка оружия'));
    tweaksHost.append(heading);
    const group = (title: string, rules: readonly NumberRule[]) => {
      const wrap = node('div', '', 'poly-tweak-group');
      wrap.append(node('h4', title));
      for (const d of rules) wrap.append(tweakField(d));
      if (!rules.length) wrap.append(node('small', t('No live tweaks', 'Нет настроек')));
      tweaksHost.append(wrap);
    };
    group(`${t('Nozzle', 'Насадка')} · ${labelOf(nozzle)}`, nozzleRules);
    group(`${t('Mutator', 'Модуль')} · ${labelOf(mod)}`, modRules);
    const resetTweaks = node('button', t('Reset tweaks', 'Сбросить настройки'));
    resetTweaks.type = 'button';
    resetTweaks.id = 'polygon-reset-tweaks';
    resetTweaks.onclick = () => {
      attempt(() => {
        const changes: RuleEdit[] = [];
        for (const d of [...nozzleRules, ...modRules]) {
          const value = ruleValue(session.game.rules, d.key);
          if (value !== d.shipped)
            changes.push({ key: d.key, kind: 'number', value: d.shipped } as RuleEdit);
        }
        if (changes.length) edit(session, changes);
        renderTweaks();
      }, false);
      focusStreet();
    };
    tweaksHost.append(resetTweaks);
    setup.scrollTop = offset;
  }

  function renderWeapons() {
    const offset = setup.scrollTop;
    const { active, slots, mutators } = session.pair;
    renderedPair = JSON.stringify(session.pair);
    slotsHost.replaceChildren();
    slots.forEach((slot, index) => {
      const slotButton = node('button', '', 'poly-slot');
      slotButton.type = 'button';
      slotButton.dataset.slot = String(index);
      slotButton.setAttribute('aria-pressed', String(active === index));
      slotButton.title = labelOf(slot);
      slotButton.append(
        itemArt(`nozzle:${slot}`, 'mark'),
        node('span', `${index + 1} · ${labelOf(slot)}`),
      );
      slotButton.onclick = (event) => {
        if (session.pair.active !== index) applyPair({ ...session.pair, active: index as 0 | 1 });
        if (event instanceof MouseEvent && event.detail > 0) focusStreet();
      };
      slotsHost.append(slotButton);
    });
    gridHost.replaceChildren();
    for (const id of NOZZLE_ORDER) {
      const weapon = node('button', '', 'poly-weapon');
      weapon.type = 'button';
      weapon.dataset.nozzle = id;
      weapon.setAttribute('aria-pressed', String(id === slots[active]));
      weapon.title = NOZZLES[id].description;
      weapon.append(itemArt(`nozzle:${id}`, 'mark'), node('span', labelOf(id)));
      weapon.onclick = (event) => {
        applyPair(equip(session.pair, session.pair.active, id));
        if (event instanceof MouseEvent && event.detail > 0) focusStreet();
      };
      gridHost.append(weapon);
    }
    modHost.replaceChildren();
    const modSelect = node('select');
    modSelect.id = 'polygon-mod';
    for (const id of Object.keys(MUTATORS)) {
      if (compatible(slots[active], id) === id) modSelect.add(new Option(labelOf(id), id));
    }
    modSelect.value = mutators[active];
    modSelect.onchange = () => {
      applyPair(tune(session.pair, session.pair.active, modSelect.value));
      focusStreet();
    };
    modHost.append(field(t('Mutator', 'Модуль'), modSelect));
    renderTweaks();
    setup.scrollTop = offset;
  }

  function renderStats() {
    const view = stats.read(session);
    const set = (key: string, value: string) => {
      const target = key === 'damage' ? heroValue : statValues.get(key);
      if (target && target.textContent !== value) target.textContent = value;
    };
    set('damage', decimal(view.damage, 1));
    heroUnit.textContent = `${t('over', 'за')} ${decimal(view.elapsed / 60, 1)} ${t('s', 'с')} · ${decimal(view.dps, 2)} ${t('HP/s', 'ОЗ/с')}`;
    set('dps', decimal(view.dps, 2));
    set('hits', String(view.hits));
    set('kills', String(view.kills));
    set('respawns', String(view.respawns));
    set('waterSpent', `${decimal(view.waterSpent, 2)} ${t('L', 'л')}`);
    set('water', `${decimal(view.water, 1)} / ${decimal(view.tank, 0)} ${t('L', 'л')}`);
    set('hpPerLiter', view.hpPerLiter === null ? '—' : decimal(view.hpPerLiter, 1));
    set('alive', String(view.alive));
    set('soaked', String(view.soaked));
    set('corroded', String(view.corroded));
    set('stunned', String(view.stunned));
    const nozzle = session.pair.slots[session.pair.active];
    const nozzleRules = session.game.rules.nozzle as Record<string, { pressure: number }>;
    const fitting = NOZZLES[nozzle];
    const pressure =
      nozzleRules[nozzle]?.pressure ?? ('pressure' in fitting ? fitting.pressure : undefined);
    set('pressure', typeof pressure === 'number' ? `×${decimal(pressure, 2)}` : '—');
    set('time', `${decimal(view.ticks / 60, 1)} ${t('s', 'с')} · ${view.ticks} ${t('t', 'т')}`);
    sourceBody.replaceChildren();
    if (!view.sources.length) {
      const empty = sourceBody.insertRow();
      const cell = empty.insertCell();
      cell.colSpan = 4;
      cell.textContent = t('No hits yet', 'Пока нет попаданий');
      cell.className = 'poly-empty';
    } else {
      for (const row of view.sources.slice(0, 8)) {
        const tr = sourceBody.insertRow();
        tr.append(
          node('td', labelOf(row.source)),
          node('td', decimal(row.effective, 1)),
          node('td', String(row.hits)),
          node('td', String(row.kills)),
        );
      }
    }
  }

  function refresh() {
    const { paused, combatTick, reason, spec } = session;
    const pairKey = JSON.stringify(session.pair);
    if (pairKey !== renderedPair) renderWeapons();
    runButton.textContent = reason
      ? t('Done', 'Готово')
      : paused
        ? t('Resume', 'Пуск')
        : t('Pause', 'Пауза');
    runButton.disabled = !!reason;
    stepButton.disabled = !!reason || !paused;
    speedButton.textContent = session.speed === 0.25 ? '¼×' : '1×';
    speedButton.setAttribute('aria-pressed', String(session.speed === 0.25));
    clock.textContent = `${decimal(combatTick / 60, 2)} ${t('s', 'с')}`;
    clock.title = `${combatTick} / ${spec.horizon}`;
    if (!reportHost.hidden) renderStats();
  }

  function replace(next: TrialSession) {
    next.speed = session.speed;
    session = next;
    clearInput();
    streets.selectActor(undefined);
    renderedPair = '';
    stats.clear(session);
    renderWeapons();
    refresh();
  }

  function resetArena() {
    const pair = structuredClone(session.pair);
    const edits = ruleDiff(session.game.rules);
    replace(new TrialSession(arena({ pair, edits })));
  }

  function step() {
    if (!session.paused) pause();
    if (!session.reason) session.advance(inputFrame());
  }

  function keydown(event: KeyboardEvent) {
    const target = event.target;
    if (target instanceof Element && target.closest('input,select,textarea,[contenteditable]')) {
      event.stopImmediatePropagation();
      return;
    }
    if (event.code === 'Period') {
      if (event.repeat || !session.paused) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      attempt(step);
      return;
    }
    if (event.code !== 'Escape' || event.repeat) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (compact.matches && (!setup.hidden || !reportHost.hidden)) {
      setPanels(false, false);
      return;
    }
    pause();
  }
  window.addEventListener('keydown', keydown, { capture: true, signal });
  compact.addEventListener(
    'change',
    () => {
      setPanels(!compact.matches, !compact.matches);
      refresh();
    },
    { signal },
  );

  setPanels(!compact.matches, !compact.matches);
  renderWeapons();
  document.body.append(root);
  refresh();
  session.action({ kind: 'resume' });
  refresh();

  return {
    get session() {
      return session;
    },
    pause,
    frame(dtSeconds, getInput) {
      readInput = getInput;
      if (session.paused) return;
      try {
        session.play(dtSeconds, inputFrame);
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
