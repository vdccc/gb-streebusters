import vector from './dashboard.svg?raw';
import { equippedGadgets, gadgetIds, GADGET_SLOTS } from './gadgets';
import { upgradePath } from './upgrade-art';
import { EMERGENCY_TANK } from './game';
import { PULSE_SECONDS, PULSE_LITERS } from './fight';
import type { GameView, Player } from './model';
import { NOZZLES } from './nozzles';
import type { NozzlePair } from './nozzle-pair';

const jets = {
  narrow: 'M12 12H34',
  triple: 'M12 12H35M12 10L32 4M12 14L32 20',
  wide: 'M12 12H34M12 9L29 2M12 15L29 22',
  rotary: 'M12 9C20 0 25 21 34 10M12 15C20 24 25 3 34 14',
  hammer: 'M12 12H19M24 12H31M12 9H19M12 15H19',
};
const clamp = (n: number) => Math.min(1, Math.max(0, n));
const put = (node: Element, value: string) => {
  if (node.textContent !== value) node.textContent = value;
};
const attribute = (node: Element, name: string, value: string) => {
  if (node.getAttribute(name) !== value) node.setAttribute(name, value);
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
  private readonly pressure = document.getElementById('structural-pressure')!;
  private gadgets: ReturnType<typeof equippedGadgets> | undefined;
  private pulse: HTMLButtonElement;
  private readonly pulseReadout = document.getElementById('pulse-status')!;
  private previous = {
    water: -1,
    hp: -1,
    pulse: -1,
    points: -1,
    pressure: -1,
    reserves: -1,
    reserveLimit: -1,
  };
  private lastHP = 100;
  private previousPlayer: Player | undefined;

  private item<T extends Element = SVGElement>(id: string) {
    return this.items.get(id) as T;
  }

  constructor(pulse: () => void) {
    this.root.insertAdjacentHTML('afterbegin', vector);
    this.art = this.root.querySelector('svg')!;
    for (const element of this.art.querySelectorAll('[id]')) this.items.set(element.id, element);
    const defs = this.art.querySelector('defs')!;
    for (const id of gadgetIds) {
      const symbol = document.createElementNS('http://www.w3.org/2000/svg', 'symbol');
      symbol.id = `dash-part-${id}`;
      symbol.setAttribute('viewBox', '0 0 32 32');
      const path = document.createElementNS(symbol.namespaceURI, 'path');
      path.setAttribute('d', upgradePath(id));
      path.setAttribute('stroke', 'currentColor');
      path.setAttribute('stroke-width', '2.4');
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      path.setAttribute('fill', 'none');
      symbol.append(path);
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
  };

  nozzlePair(pair: NozzlePair) {
    for (const i of [0, 1] as const) {
      put(this.item(`dash-nozzle-${i}`), NOZZLES[pair.slots[i]].label.toUpperCase());
      const mod = pair.mutators[i];
      put(this.item(`dash-mod-${i}`), mod === 'bank' ? '↗' : mod === 'saver' ? 'S' : '');
      attribute(this.item(`nozzle-${i + 1}`), 'data-active', String(i === pair.active));
      attribute(this.item(`dash-jet-${i}`), 'd', jets[pair.slots[i]]);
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
    attribute(tank, 'data-low', String(waterRatio <= 20));
    const health = this.item('health');
    attribute(health, 'data-low', String(hp <= 28));
    if (
      this.previousPlayer === player &&
      this.lastHP > hp &&
      document.documentElement.dataset.reduced !== 'true' &&
      !this.reduced.matches
    )
      health.animate([{ opacity: 0.74 }, { opacity: 1 }], { duration: 175 });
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
      put(this.pressure, (press / 10).toFixed(1));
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
    this.pulse.disabled = game.phase !== 'combat' || status !== 'READY';
    this.drawGadgets(game);
  }

  private drawGadgets(game: GameView) {
    const next = equippedGadgets(game);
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
      const label = gadget
        ? `${gadget.name}, rank ${gadget.rank}${gadget.evolved ? ', evolved' : ''}`
        : 'Empty gadget slot';
      put(this.item(`dash-gadget-title-${n}`), label);
      attribute(slot, 'aria-label', label);
    }
    this.gadgets = next;
  }
}
