import vector from './dashboard.svg?raw';
import { decimal, language, t } from './i18n';
import { GadgetCache, gadgetIds, GADGET_SLOTS, type Gadget } from './gadgets';
import { actionArt } from './art-actions';
import { itemArt, jetPath, upgradePath } from './upgrade-art';
import { EMERGENCY_TANK } from './game';
import { PULSE_SECONDS, PULSE_LITERS } from './fight';
import { CONDUCTOR_CAPACITOR_MAX, DASH_COST, DASH_MIN_SPEED } from './movement';
import type { GameView, Player } from './model';
import { MUTATORS, NOZZLES } from './nozzles';
import type { NozzlePair } from './nozzle-pair';

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const put = (node: Element, value: string) => {
  if (node.textContent !== value) node.textContent = value;
};
const attribute = (node: Element, name: string, value: string) => {
  if (node.getAttribute(name) !== value) node.setAttribute(name, value);
};

const pulseLabels = {
  disabled: t('OFF', 'ВЫКЛ'),
  dry: t('DRY', 'СУХО'),
  ready: t('READY', 'ГОТОВ'),
};

function pulseState({ player, rules }: GameView) {
  const pulse = rules?.ability.pulse;
  if (pulse?.enabled === false) return 'disabled';
  if (player.pulseCooldown > 0) return 'cooldown';
  return player.water < (pulse?.cost ?? PULSE_LITERS) ? 'dry' : 'ready';
}

function dashState({ phase, player, rules }: GameView) {
  if (phase !== 'combat') return 'idle';
  if (player.dashTime > 0) return 'active';
  if (rules?.ability.dash.enabled === false) return 'idle';

  const chain = player.dashChain === 1;
  if (!chain && player.dashCooldown > 0) return 'cooldown';
  if (player.water < (rules?.ability.dash.cost ?? DASH_COST)) return 'dry';
  const { x, z } = player.glideVelocity;
  if (!player.gliding || Math.hypot(x, z) < DASH_MIN_SPEED) return 'idle';
  return chain ? 'chain' : 'ready';
}

const dashLabels = {
  idle: 'недоступен',
  active: 'выполняется',
  cooldown: 'перезарядка',
  dry: 'мало воды',
  chain: 'можно повторить',
  ready: 'готов',
};

export class Dashboard {
  private readonly root = document.getElementById('dashboard')!;
  private readonly items = new Map<string, Element>();
  private readonly reduced = matchMedia('(prefers-reduced-motion: reduce)');
  private art: SVGSVGElement;
  private switcher = document.querySelector<HTMLButtonElement>('#swap-nozzle')!;
  private switchHome = document.getElementById('dashboard-switch-home')!;
  private readonly visibleSize = matchMedia('(min-width: 1030px) and (min-height: 610px)');
  private readonly water = document.querySelector<HTMLProgressElement>('#water-meter')!;
  private readonly health = document.querySelector<HTMLProgressElement>('#health-meter')!;
  private readonly pointReadout = document.getElementById('civic-points')!;
  private readonly rack = new GadgetCache();
  private gadgets?: readonly Gadget[];
  private readonly warnings = document.createElement('span');
  private readonly mobile = document.createElement('div');
  private readonly mobileHealthFill = document.createElement('i');
  private readonly mobileWaterFill = document.createElement('i');
  private readonly mobileHealthValue = document.createElement('b');
  private readonly mobileWaterValue = document.createElement('b');
  private lowWater = false;
  private lowHealth = false;
  private pulse: HTMLButtonElement;
  private readonly pulseReadout = document.getElementById('pulse-status')!;
  private readonly dash = document.createElement('span');
  private readonly dashValue = document.createElement('b');
  private readonly capacitor = document.createElement('span');
  private readonly capacitorFill = document.createElement('span');
  private readonly capacitorBank = document.createElement('span');
  private previous = {
    water: -1,
    hp: -1,
    maxHp: -1,
    pulse: -1,
    dashTenths: -1,
    capacitor: -1,
    capacitorBank: -1,
    capacitorBankOwned: false,
    points: -1,
    pressure: -1,
    reserves: -1,
    reserveLimit: -1,
  };
  private readonly impact = document.getElementById('mech-impact')!;
  private hitCue?: Animation;
  private lastHP = 100;
  private previousPlayer: Player | undefined;

  private item<T extends Element = SVGElement>(id: string) {
    return this.items.get(id) as T;
  }

  constructor(pulse: () => void) {
    this.root.insertAdjacentHTML('afterbegin', vector);
    this.art = this.root.querySelector('svg')!;
    this.warnings.className = 'sr-only';
    this.warnings.setAttribute('role', 'status');
    this.mobile.className = 'mobile-vitals';
    this.mobile.setAttribute('aria-hidden', 'true');
    for (const [kind, art, fill, value] of [
      ['health', 'action:repair', this.mobileHealthFill, this.mobileHealthValue],
      ['water', 'action:refill', this.mobileWaterFill, this.mobileWaterValue],
    ] as const) {
      const item = document.createElement('div');
      item.className = `mv-item mv-${kind}`;
      const track = document.createElement('span');
      track.className = 'mv-track';
      track.append(fill);
      value.className = 'mv-value';
      const readout = document.createElement('span');
      readout.className = 'mv-readout';
      readout.append(itemArt(art, 'mark'), value);
      if (kind === 'health') item.append(track, readout);
      else item.append(readout, track);
      this.mobile.append(item);
    }
    for (const fill of [this.mobileHealthFill, this.mobileWaterFill]) fill.style.width = '100%';
    this.dash.id = 'dash-status';
    this.dashValue.className = 'sr-only';
    this.dash.append(itemArt('action:dash', 'mark'), this.dashValue);
    this.root.append(this.warnings, this.dash, this.mobile);
    this.capacitor.id = 'dash-capacitor';
    this.capacitor.hidden = true;
    this.capacitor.setAttribute('role', 'meter');
    this.capacitor.setAttribute('aria-valuemin', '0');
    this.capacitor.setAttribute('aria-valuemax', String(CONDUCTOR_CAPACITOR_MAX));
    this.capacitorFill.className = 'capacitor-fill';
    this.capacitorFill.append(document.createElement('b'));
    this.capacitorBank.className = 'capacitor-bank';
    this.capacitorBank.hidden = true;
    for (let i = 0; i < 3; i++) this.capacitorBank.append(document.createElement('i'));
    this.capacitor.append(itemArt('field:capacitor', 'mark'), this.capacitorFill, this.capacitorBank);
    for (const element of this.art.querySelectorAll('[id]')) this.items.set(element.id, element);
    put(this.item('dashboard-title'), t('Breakwater cockpit', 'Кабина Breakwater'));
    put(
      this.item('desktop-hud-description'),
      t(
        'Live water and health dials, nozzle fittings, reserves, civic points, Dash and Pulse recovery, and acquired mech gadgets.',
        'Вода и прочность, насадки, запасные баки, городские очки, перезарядка рывка и импульса, снаряжение меха.',
      ),
    );
    for (let i = 0; i < 2; i++) {
      put(this.item(`dash-nozzle-${i}`), `${t('Nozzle', 'Насадка')} ${i + 1}`);
    }
    put(this.item('structural-pressure'), decimal(0, 1));
    put(this.item('dash-kickturns'), t('TURN 1', 'РАЗВОРОТ 1'));
    attribute(this.item('dash-gadgets'), 'aria-label', t('Equipment: none', 'Снаряжение: нет'));
    for (let i = 1; i <= GADGET_SLOTS; i++) {
      put(this.item(`dash-gadget-title-${i}`), t('Empty gadget slot', 'Пустой слот снаряжения'));
    }
    const defs = this.art.querySelector('defs')!;
    for (const id of gadgetIds) {
      const symbol = document.createElementNS('http://www.w3.org/2000/svg', 'symbol');
      symbol.id = `dash-part-${id}`;
      symbol.setAttribute('viewBox', '0 0 32 32');
      symbol.setAttribute('stroke', 'currentColor');
      symbol.setAttribute('stroke-width', '2.4');
      symbol.setAttribute('stroke-linecap', 'round');
      symbol.setAttribute('stroke-linejoin', 'round');
      symbol.setAttribute('fill', 'none');
      symbol.innerHTML =
        id === 'pump' || id === 'clutch'
          ? actionArt[`action:${id}`].mark
          : `<path d="${upgradePath(id)}"/>`;
      defs.append(symbol);
    }
    this.pulse = this.installButton(
      'dash-pulse-mount',
      'dash-fire-pulse',
      t('Fire water pulse', 'Выпусти водяной импульс'),
      pulse,
    );
    this.pulse.setAttribute('aria-keyshortcuts', 'Space');
    this.visibleSize.addEventListener('change', this.layout);
    new MutationObserver(this.layout).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });
    this.layout();
  }

  private installButton(mount: string, id: string, label: string, click: () => void) {
    const el = document.createElement('button');
    el.type = 'button';
    el.id = id;
    el.className = 'dash-hit';
    el.setAttribute('aria-label', label);
    el.title = label;
    el.addEventListener('click', click);
    this.item(mount).append(el);
    return el;
  }

  private layout = () => {
    const wide = this.visibleSize.matches && !document.documentElement.classList.contains('touch-play');
    const hud = document.getElementById('hud')!;
    if (hud.dataset.dashboard === (wide ? 'wide' : 'compact')) return;
    hud.dataset.dashboard = wide ? 'wide' : 'compact';
    this.art.setAttribute('viewBox', wide ? '64 43 1312 291' : '336 104 768 224');
    this.art.setAttribute('width', wide ? '1312' : '768');
    this.art.setAttribute('height', wide ? '291' : '224');
    (wide ? this.item('dash-nozzle-mount') : this.switchHome).append(this.switcher);
    (wide ? this.root : this.switchHome).append(this.capacitor);
  };

  nozzlePair(pair: NozzlePair) {
    const slot = pair.slots.indexOf('conductor');
    this.capacitor.dataset.slot = String(slot);
    this.capacitor.dataset.active = String(slot === pair.active);
    this.drawCapacitor(
      Math.max(0, this.previous.capacitor),
      Math.max(0, this.previous.capacitorBank),
      this.previous.capacitorBankOwned,
    );
    for (const i of [0, 1] as const) {
      const label = NOZZLES[pair.slots[i]].label;
      const mod = pair.mutators[i];
      put(
        this.item(`dash-nozzle-${i}`),
        (mod === 'standard' ? label : `${label} · ${MUTATORS[mod].label}`).toUpperCase(),
      );
      const mark = this.item(`dash-mod-${i}`);
      const numbered = mod.startsWith('M');
      attribute(mark, 'font-size', numbered ? '12' : '15');
      const symbol = mod === 'bank' ? '↗' : mod === 'saver' ? t('S', 'Э') : '';
      put(mark, numbered ? mod.slice(1) : symbol);
      attribute(this.item(`nozzle-${i + 1}`), 'data-active', String(i === pair.active));
      attribute(this.item(`dash-jet-${i}`), 'd', jetPath(pair.slots[i], mod));
    }
  }

  private drawCapacitor(charge: number, bank: number, bankOwned: boolean) {
    const meter = this.capacitor;
    this.previous.capacitor = charge;
    this.previous.capacitorBank = bank;
    this.previous.capacitorBankOwned = bankOwned;
    const slot = meter.dataset.slot;
    meter.hidden = slot === undefined || slot === '-1';
    if (meter.hidden) {
      this.switcher.removeAttribute('aria-describedby');
      return;
    }

    const value = Math.max(0, Math.min(CONDUCTOR_CAPACITOR_MAX, Math.round(charge)));
    const bankLabel = bankOwned
      ? language === 'ru'
        ? `, Блок конденсаторов: зарядов ${bank} из 3`
        : `, Capacitor Bank: ${bank} of 3 charges`
      : '';
    attribute(this.switcher, 'aria-describedby', meter.id);
    attribute(
      meter,
      'aria-label',
      language === 'ru'
        ? `Проводник, конденсатор: ${value}%${bankLabel}`
        : `Chain Conductor capacitor: ${value}%${bankLabel}`,
    );
    attribute(meter, 'aria-valuenow', String(value));
    attribute(meter, 'data-depleted', String(value <= 0));
    attribute(meter, 'data-bank', String(bankOwned ? bank : 0));
    meter.style.setProperty('--charge', `${value}%`);
    this.capacitorBank.hidden = !bankOwned;
    for (let i = 0; i < this.capacitorBank.children.length; i++) {
      attribute(this.capacitorBank.children[i], 'data-filled', String(i < bank));
    }
  }

  private liquid(side: 'water' | 'health', ratio: number) {
    const x = side === 'water' ? 450 : 990;
    // Leave the icon on the blue-black portion at every level.
    const y = ratio === 0 ? 301 : Math.round(294 - 96 * ratio);
    const crest =
      side === 'water'
        ? `M${x - 98} ${y + 2}Q${x - 43} ${y - 7} ${x} ${y}T${x + 98} ${y - 2}`
        : `M${x - 98} ${y}H${x + 98}`;
    attribute(this.item(`${side}-liquid`), 'd', `${crest}V311H${x - 98}Z`);
    const sweep = this.item(`${side}-sweep`);
    attribute(sweep, 'stroke-dashoffset', String(100 - Math.round(ratio * 100)));
    attribute(sweep, 'opacity', ratio > 0 ? '1' : '0');
  }

  private drawWarnings(player: Player, maxHp: number) {
    const lowWater = player.water <= player.tank * 0.2;
    const lowHealth = player.hp <= maxHp * 0.28;
    if (lowWater === this.lowWater && lowHealth === this.lowHealth) return;
    this.lowWater = lowWater;
    this.lowHealth = lowHealth;
    this.mobile.classList.toggle('is-low-water', lowWater);
    this.mobile.classList.toggle('is-low-health', lowHealth);
    attribute(this.item('water'), 'data-low', String(lowWater));
    attribute(this.item('health'), 'data-low', String(lowHealth));
    const water = lowWater ? t('Low water.', 'Мало воды.') : '';
    const health = lowHealth ? t('Low health.', 'Низкая прочность.') : '';
    this.warnings.textContent = `${water} ${health}`.trim();
  }

  private drawDash(game: GameView) {
    const state = dashState(game);
    const tenths = state === 'cooldown' ? Math.ceil(game.player.dashCooldown * 10) : 0;
    if (this.dash.dataset.dash === state && this.previous.dashTenths === tenths) return;
    this.previous.dashTenths = tenths;
    attribute(this.dash, 'data-dash', state);
    const label = language === 'ru' ? dashLabels[state] : state;
    put(
      this.dashValue,
      tenths
        ? `${t('Dash in ', 'Рывок через ')}${decimal(tenths / 10, 1)}${t('s', ' с')}`
        : `${t('Dash', 'Рывок')}: ${label}`,
    );
  }

  draw(game: GameView) {
    const { player } = game;
    const water = Math.max(0, Math.min(player.tank, Math.ceil(player.water)));
    const maxHp = game.rules?.player.mech.hp ?? 100;
    const hp = Math.max(0, Math.min(maxHp, Math.ceil(player.hp)));
    if (this.health.max !== maxHp) this.health.max = maxHp;
    if (this.water.max !== player.tank) this.water.max = player.tank;
    if (this.water.value !== water) this.water.value = water;
    if (this.health.value !== hp) this.health.value = hp;

    const waterRatio = Math.round((100 * water) / player.tank);
    put(this.item('water-value'), String(water));
    put(this.mobileWaterValue, String(water));
    if (waterRatio !== this.previous.water) {
      this.liquid('water', waterRatio / 100);
      this.mobileWaterFill.style.width = `${waterRatio}%`;
      this.previous.water = waterRatio;
    }
    if (hp !== this.previous.hp || maxHp !== this.previous.maxHp) {
      this.liquid('health', hp / maxHp);
      this.mobileHealthFill.style.width = `${Math.round((100 * hp) / maxHp)}%`;
      this.previous.maxHp = maxHp;
      put(this.item('health-value'), String(hp));
      put(this.mobileHealthValue, String(hp));
      this.previous.hp = hp;
    }
    const turns = game.kickturnsRemaining ?? 1;
    put(this.item('dash-kickturns'), `${t('TURN', 'РАЗВОРОТ')} ${turns === Infinity ? '∞' : turns}`);
    const tank = this.item('water');
    const boosted = player.thrusting && player.boosted;
    attribute(tank, 'data-boosted', String(boosted));
    attribute(
      this.water,
      'aria-label',
      boosted
        ? t('Water tank, Glide boost active', 'Бак с водой, ускорение при скольжении включено')
        : t('Water tank', 'Бак с водой'),
    );
    attribute(
      tank,
      'data-pressure',
      player.thrusting ? (player.spraying ? 'dual' : 'jet') : player.spraying && water ? 'hose' : 'idle',
    );
    attribute(
      tank,
      'data-jet',
      player.thrusting ? 'thrust' : player.gliding ? 'coast' : water ? 'ready' : 'dry',
    );
    this.drawWarnings(player, maxHp);
    this.drawDash(game);
    const charge = Math.max(0, Math.min(CONDUCTOR_CAPACITOR_MAX, Math.round(player.capacitor ?? 0)));
    const bankOwned = !!game.survivors?.capacitor;
    const bank = bankOwned ? game.survivors!.capacitorCharge : 0;
    if (
      charge !== this.previous.capacitor ||
      bank !== this.previous.capacitorBank ||
      bankOwned !== this.previous.capacitorBankOwned
    ) {
      this.drawCapacitor(charge, bank, bankOwned);
    }
    if (this.previousPlayer !== player) this.hitCue?.cancel();
    else if (this.lastHP > hp) {
      const reduced = document.documentElement.dataset.reduced === 'true' || this.reduced.matches;
      this.impact.firstElementChild!.textContent = '−' + (this.lastHP - hp) + t(' HP', ' ед.');
      this.hitCue?.cancel();
      this.hitCue = this.impact.animate(
        [{ opacity: reduced ? 0.65 : 1 }, { opacity: 0.65, offset: 0.55 }, { opacity: 0 }],
        { duration: 520 },
      );
    }
    this.previousPlayer = player;
    this.lastHP = hp;

    const points = Math.floor(game.points);
    if (points !== this.previous.points) {
      put(this.item('dash-points-value'), String(points));
      put(this.pointReadout, String(points));
      this.previous.points = points;
    }
    const press = Math.round(game.pressure * 10);
    if (press !== this.previous.pressure) {
      const value = decimal(press / 10, 1);
      put(this.item('structural-pressure'), value);
      attribute(this.water, 'aria-description', t('Pressure ', 'Давление ') + value);
      this.previous.pressure = press;
    }
    const reserve = game.emergencyTanks ?? 0;
    const reserveLimit = game.emergencyTankLimit ?? EMERGENCY_TANK.limit;
    const shelf = this.item('dash-reserve-segments');
    if (reserveLimit !== this.previous.reserveLimit) {
      while (shelf.children.length > reserveLimit) shelf.lastElementChild!.remove();
      while (shelf.children.length < reserveLimit) {
        const bottle = document.createElementNS(shelf.namespaceURI, 'use');
        bottle.setAttribute('href', '#dash-reserve-bottle');
        shelf.append(bottle);
      }
      // Preserve the five-bottle rail at base rank. Tighten the spacing and
      // width just enough for the extra bottles without moving the readout.
      const spacing = (EMERGENCY_TANK.limit * 22) / reserveLimit;
      const scale = Math.min(1, (spacing - 4) / 14);
      for (const [i, bottle] of Array.from(shelf.children).entries()) {
        attribute(bottle, 'x', '0');
        attribute(bottle, 'transform', `translate(${364 + i * spacing} 0) scale(${scale} 1)`);
      }
    }
    if (reserve !== this.previous.reserves || reserveLimit !== this.previous.reserveLimit) {
      put(this.item('dash-reserve-value'), `${reserve}/${reserveLimit}`);
      for (let i = 0; i < shelf.children.length; i++) {
        attribute(shelf.children[i], 'data-filled', String(i < reserve));
      }
      this.previous.reserves = reserve;
      this.previous.reserveLimit = reserveLimit;
    }
    const pulse = game.rules?.ability.pulse;
    const cooldown = pulse?.cooldown ?? PULSE_SECONDS;
    const pulsePct = Math.round(clamp(1 - player.pulseCooldown / cooldown) * 100);
    if (pulsePct !== this.previous.pulse) {
      attribute(this.item('dash-pulse-level'), 'width', String((262 * pulsePct) / 100));
      this.previous.pulse = pulsePct;
    }
    const status = pulseState(game);
    const readout =
      status === 'cooldown' ? `${Math.ceil(player.pulseCooldown)}${t('s', ' с')}` : pulseLabels[status];
    put(this.pulseReadout, readout);
    attribute(this.item('dash-pulse'), 'data-state', status);
    const flash =
      game.phase === 'combat' && status === 'cooldown' && player.pulseCooldown > cooldown - 0.4;
    attribute(this.item('dash-pulse'), 'data-flash', String(flash));
    attribute(
      this.item('dash-perfect'),
      'visibility',
      player.perfectFlash > 0 && game.phase === 'combat' ? 'visible' : 'hidden',
    );
    const disabled = game.phase !== 'combat' || status !== 'ready';
    if (this.pulse.disabled !== disabled) this.pulse.disabled = disabled;
    this.drawGadgets(game);
  }

  private drawGadgets(game: GameView) {
    const next = this.rack.read(game);
    if (next === this.gadgets) return;
    const labels = next.map(
      ({ name, rank, evolved }) =>
        `${name}, ${t('rank', 'ранг')} ${rank}${evolved ? t(', evolved', ', эволюция') : ''}`,
    );
    const equipment = labels.join('; ') || t('none', 'нет');
    attribute(this.item('dash-gadgets'), 'aria-label', `${t('Equipment', 'Снаряжение')}: ${equipment}`);
    const extra = next.length - GADGET_SLOTS;
    put(this.item('dash-more'), extra > 0 ? `+${extra}` : '');

    for (let i = 0; i < GADGET_SLOTS; i++) {
      const gadget = next[i];
      const old = this.gadgets?.[i];
      if (this.gadgets && old?.id === gadget?.id && old?.rank === gadget?.rank) continue;
      const n = i + 1;
      const slot = this.item(`gadget-${n}`);
      const icon = this.item(`dash-gadget-icon-${n}`);
      attribute(slot, 'data-empty', String(!gadget));
      attribute(slot, 'data-kind', gadget?.id ?? '');
      attribute(slot, 'data-evolved', String(gadget?.evolved ?? false));
      if (gadget) attribute(icon, 'href', `#dash-part-${gadget.id}`);
      else icon.removeAttribute('href');
      put(this.item(`dash-gadget-rank-${n}`), gadget ? String(gadget.rank) : '');
      const label = labels[i] ?? t('Empty gadget slot', 'Пустой слот снаряжения');
      put(this.item(`dash-gadget-title-${n}`), label);
      attribute(slot, 'aria-label', label);
    }
    this.gadgets = next;
  }
}
