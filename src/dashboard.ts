import vector from './dashboard.svg?raw';
import { GadgetCache, gadgetIds, GADGET_SLOTS, type Gadget } from './gadgets';
import { actionArt } from './art-actions';
import { itemArt, jetPath, upgradePath } from './upgrade-art';
import { EMERGENCY_TANK } from './game';
import { PULSE_SECONDS, PULSE_LITERS } from './fight';
import { DASH_COST, DASH_MIN_SPEED } from './movement';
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

function dashState({ phase, player }: GameView) {
  if (phase !== 'combat') return 'idle';
  if (player.dashTime > 0) return 'active';
  const chain = player.dashChain === 1;
  if (!chain && player.dashCooldown > 0) return 'cooldown';
  if (player.water < DASH_COST) return 'dry';
  const { x, z } = player.glideVelocity;
  if (!player.gliding || Math.hypot(x, z) < DASH_MIN_SPEED) return 'idle';
  return chain ? 'chain' : 'ready';
}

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
  private lowWater = false;
  private lowHealth = false;
  private pulse: HTMLButtonElement;
  private readonly pulseReadout = document.getElementById('pulse-status')!;
  private readonly dash = document.createElement('span');
  private readonly dashValue = document.createElement('b');
  private readonly capacitor = document.createElement('span');
  private previous = {
    water: -1,
    hp: -1,
    pulse: -1,
    dashTenths: -1,
    capacitorCharge: -1,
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
    this.dash.id = 'dash-status';
    this.dashValue.className = 'sr-only';
    this.dash.append(itemArt('action:dash', 'mark'), this.dashValue);
    this.root.append(this.warnings, this.dash);
    this.capacitor.id = 'dash-capacitor';
    this.capacitor.hidden = true;
    this.capacitor.setAttribute('role', 'meter');
    this.capacitor.setAttribute('aria-valuemin', '0');
    this.capacitor.setAttribute('aria-valuemax', '3');
    this.capacitor.append(itemArt('field:capacitor', 'mark'));
    for (let i = 0; i < 3; i++) this.capacitor.append(document.createElement('i'));
    for (const element of this.art.querySelectorAll('[id]')) this.items.set(element.id, element);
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
    this.pulse = this.installButton('dash-pulse-mount', 'dash-fire-pulse', 'Fire water pulse', pulse);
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
    this.drawCapacitor(this.previous.capacitorCharge);
    for (const i of [0, 1] as const) {
      const label = NOZZLES[pair.slots[i]].label;
      const mod = pair.mutators[i];
      put(
        this.item(`dash-nozzle-${i}`),
        (mod === 'standard' ? label : `${label} · ${MUTATORS[mod].label}`).toUpperCase(),
      );
      put(this.item(`dash-mod-${i}`), mod === 'bank' ? '↗' : mod === 'saver' ? 'S' : '');
      attribute(this.item(`nozzle-${i + 1}`), 'data-active', String(i === pair.active));
      attribute(this.item(`dash-jet-${i}`), 'd', jetPath(pair.slots[i], mod));
    }
  }

  private drawCapacitor(charge: number) {
    const meter = this.capacitor;
    this.previous.capacitorCharge = charge;
    meter.hidden = charge < 0 || meter.dataset.slot === '-1';
    if (meter.hidden) {
      this.switcher.removeAttribute('aria-describedby');
      return;
    }

    attribute(this.switcher, 'aria-describedby', meter.id);
    attribute(meter, 'aria-label', `Chain Conductor, Capacitor Bank: ${charge} of 3 charges`);
    attribute(meter, 'aria-valuenow', String(charge));
    for (let i = 1; i < meter.children.length; i++) {
      attribute(meter.children[i], 'data-filled', String(i <= charge));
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

  private drawWarnings(player: Player) {
    const lowWater = player.water <= player.tank * 0.2;
    const lowHealth = player.hp <= 28;
    if (lowWater === this.lowWater && lowHealth === this.lowHealth) return;
    this.lowWater = lowWater;
    this.lowHealth = lowHealth;
    attribute(this.item('water'), 'data-low', String(lowWater));
    attribute(this.item('health'), 'data-low', String(lowHealth));
    const water = lowWater ? 'Low water.' : '';
    const health = lowHealth ? 'Low health.' : '';
    this.warnings.textContent = `${water} ${health}`.trim();
  }

  private drawDash(game: GameView) {
    const state = dashState(game);
    const tenths = state === 'cooldown' ? Math.ceil(game.player.dashCooldown * 10) : 0;
    if (this.dash.dataset.dash === state && this.previous.dashTenths === tenths) return;
    this.previous.dashTenths = tenths;
    attribute(this.dash, 'data-dash', state);
    put(this.dashValue, tenths ? `Dash in ${(tenths / 10).toFixed(1)}s` : `Dash: ${state}`);
  }

  draw(game: GameView) {
    const { player } = game;
    const water = Math.max(0, Math.min(player.tank, Math.ceil(player.water)));
    const hp = Math.max(0, Math.min(100, Math.ceil(player.hp)));
    if (this.water.max !== player.tank) this.water.max = player.tank;
    if (this.water.value !== water) this.water.value = water;
    if (this.health.value !== hp) this.health.value = hp;

    const waterRatio = Math.round((100 * water) / player.tank);
    put(this.item('water-value'), String(water));
    if (waterRatio !== this.previous.water) {
      this.liquid('water', waterRatio / 100);
      this.previous.water = waterRatio;
    }
    if (hp !== this.previous.hp) {
      this.liquid('health', hp / 100);
      put(this.item('health-value'), String(hp));
      this.previous.hp = hp;
    }
    const turns = game.kickturnsRemaining ?? 1;
    put(this.item('dash-kickturns'), `TURN ${turns === Infinity ? '∞' : turns}`);
    const tank = this.item('water');
    const boosted = player.thrusting && player.boosted;
    attribute(tank, 'data-boosted', String(boosted));
    attribute(this.water, 'aria-label', boosted ? 'Water tank, Glide boost active' : 'Water tank');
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
    this.drawWarnings(player);
    this.drawDash(game);
    const charge = game.survivors?.capacitor ? game.survivors.capacitorCharge : -1;
    if (charge !== this.previous.capacitorCharge) this.drawCapacitor(charge);
    if (this.previousPlayer !== player) this.hitCue?.cancel();
    else if (this.lastHP > hp) {
      const reduced = document.documentElement.dataset.reduced === 'true' || this.reduced.matches;
      this.impact.firstElementChild!.textContent = '−' + (this.lastHP - hp) + ' HP';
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
      const value = (press / 10).toFixed(1);
      put(this.item('structural-pressure'), value);
      attribute(this.water, 'aria-description', 'Pressure ' + value);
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
    const pulsePct = Math.round(clamp(1 - player.pulseCooldown / PULSE_SECONDS) * 100);
    if (pulsePct !== this.previous.pulse) {
      attribute(this.item('dash-pulse-level'), 'width', String((262 * pulsePct) / 100));
      this.previous.pulse = pulsePct;
    }
    const status =
      player.pulseCooldown > 0
        ? `${Math.ceil(player.pulseCooldown)}s`
        : player.water < PULSE_LITERS
          ? 'DRY'
          : 'READY';
    put(this.pulseReadout, status);
    attribute(
      this.item('dash-pulse'),
      'data-state',
      status === 'READY' ? 'ready' : status === 'DRY' ? 'dry' : 'cooldown',
    );
    const flash = game.phase === 'combat' && player.pulseCooldown > PULSE_SECONDS - 0.4;
    attribute(this.item('dash-pulse'), 'data-flash', String(flash));
    attribute(
      this.item('dash-perfect'),
      'visibility',
      player.perfectFlash > 0 && game.phase === 'combat' ? 'visible' : 'hidden',
    );
    const disabled = game.phase !== 'combat' || status !== 'READY';
    if (this.pulse.disabled !== disabled) this.pulse.disabled = disabled;
    this.drawGadgets(game);
  }

  private drawGadgets(game: GameView) {
    const next = this.rack.read(game);
    if (next === this.gadgets) return;
    const labels = next.map(
      ({ name, rank, evolved }) => `${name}, rank ${rank}${evolved ? ', evolved' : ''}`,
    );
    attribute(this.item('dash-gadgets'), 'aria-label', `Equipment: ${labels.join('; ') || 'none'}`);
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
      const label = labels[i] ?? 'Empty gadget slot';
      put(this.item(`dash-gadget-title-${n}`), label);
      attribute(slot, 'aria-label', label);
    }
    this.gadgets = next;
  }
}
