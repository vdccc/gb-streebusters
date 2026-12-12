import vector from './dashboard.svg?raw';
import { BUILD } from './content';
import { EMERGENCY_TANK } from './game';
import { PULSE_SECONDS, PULSE_LITERS } from './fight';
import type { BuildKind, GameView, Player } from './model';
import { NOZZLES } from './nozzles';
import type { NozzlePair } from './nozzle-pair';

const TOOLS = ['planter', 'barrier', 'sprinkler', 'tap'] as const;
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

function ticks(nodes: SVGElement[], fraction: number, line = false) {
  const count = clamp(fraction) * nodes.length;
  for (const [i, node] of nodes.entries()) {
    const f = clamp(count - i);
    if (line) {
      attribute(node, 'stroke-dasharray', f === 1 ? 'none' : `${f.toFixed(2)} 1`);
      attribute(node, 'opacity', f === 0 ? '0' : '1');
    } else {
      attribute(node, 'opacity', f.toFixed(2));
    }
  }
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
  private readonly pressure = document.getElementById('structural-pressure')!;
  private dots: SVGElement[];
  private red: SVGElement[];
  private pulses: SVGElement[];
  private fields: HTMLButtonElement[];
  private pulse: HTMLButtonElement;
  private readonly pulseReadout = document.getElementById('pulse-status')!;
  private previous = { water: -1, hp: -1, pulse: -1, points: -1, pressure: -1, reserves: -1 };
  private reserveSegments: SVGElement[];
  private lastHP = 100;
  private previousPlayer: Player | undefined;

  private item<T extends Element = SVGElement>(id: string) {
    return this.items.get(id) as T;
  }

  constructor(select: (kind: BuildKind) => void, pulse: () => void) {
    this.root.insertAdjacentHTML('afterbegin', vector);
    this.art = this.root.querySelector('svg')!;
    for (const element of this.art.querySelectorAll('[id]')) this.items.set(element.id, element);
    this.dots = Array.from(this.art.querySelectorAll('#water-progress path'));
    this.red = Array.from(this.art.querySelectorAll('#health-progress path'));
    this.pulses = Array.from(this.art.querySelectorAll('.dash-pulse-tick'));
    this.reserveSegments = Array.from(this.art.querySelectorAll('.dash-reserve-segment'));
    this.fields = TOOLS.map((kind, i) => {
      const n = i + 1;
      const label = BUILD[kind];
      put(this.item(`dash-tool-cost-${n}`), String(label.cost));
      const button = this.installButton(
        `dash-tool-mount-${n}`,
        `dash-build-${kind}`,
        `${label.name}, ${label.cost} civic points`,
        () => select(kind),
      );
      button.setAttribute('aria-keyshortcuts', String(n));
      button.setAttribute('aria-pressed', 'false');
      return button;
    });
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
    this.art.setAttribute('viewBox', wide ? '64 52 1312 348' : '336 104 768 224');
    this.art.setAttribute('width', wide ? '1312' : '768');
    this.art.setAttribute('height', wide ? '348' : '224');
    (wide ? this.item('dash-nozzle-mount') : this.switchHome).append(this.switcher);
  };

  nozzlePair(pair: NozzlePair) {
    for (const i of [0, 1] as const) {
      put(this.item(`dash-nozzle-${i}`), NOZZLES[pair.slots[i]].label.toUpperCase());
      attribute(this.item(`nozzle-${i + 1}`), 'data-active', String(i === pair.active));
      attribute(this.item(`dash-jet-${i}`), 'd', jets[pair.slots[i]]);
      put(this.item(`dash-nozzle-badge-${i}`), i === pair.active ? '●' : '');
    }
    // The lower nozzle plate is the one clickable swap target and has its own persistent hint.
    const bottom = this.item('dash-nozzle-badge-1');
    put(bottom, 'Q');
  }

  private liquid(side: 'water' | 'health', ratio: number) {
    const x = side === 'water' ? 450 : 990;
    const y = Math.round(296 - 162 * ratio);
    const crest =
      side === 'water'
        ? `M${x - 86} ${y + 2}Q${x - 43} ${y - 7} ${x} ${y}T${x + 86} ${y - 2}`
        : `M${x - 86} ${y}H${x + 86}`;
    const [fluid, edge] = this.art.querySelectorAll(`.${side}-liquid`);
    attribute(fluid, 'd', `${crest}V303H${x - 86}Z`);
    attribute(edge, 'd', crest);
    attribute(edge, 'opacity', ratio <= 0.02 || ratio >= 0.99 ? '0' : '1');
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
      ticks(this.dots, waterRatio / 100, true);
      this.liquid('water', waterRatio / 100);
      this.previous.water = waterRatio;
    }
    if (hp !== this.previous.hp) {
      ticks(this.red, hp / 100, true);
      this.liquid('health', hp / 100);
      put(this.item('health-value'), String(hp));
      this.previous.hp = hp;
    }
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
    put(
      this.item('dashboard-water-mode'),
      player.refilling
        ? 'REFILLING'
        : player.thrusting
          ? 'THRUSTER'
          : player.gliding
            ? 'COASTING'
            : player.spraying
              ? 'HOSE LIVE'
              : waterRatio <= 20
                ? 'LOW WATER'
                : 'JET READY',
    );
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
    if (reserve !== this.previous.reserves) {
      put(this.item('dash-reserve-value'), `${reserve}/${EMERGENCY_TANK.limit}`);
      for (const [i, segment] of this.reserveSegments.entries())
        attribute(
          segment,
          'fill',
          i >=
            this.reserveSegments.length -
              Math.round((reserve * this.reserveSegments.length) / EMERGENCY_TANK.limit)
            ? '#8230ac'
            : '#ca9bdd',
        );
      this.previous.reserves = reserve;
    }
    const pulsePct = Math.round(clamp(1 - player.pulseCooldown / PULSE_SECONDS) * 100);
    if (pulsePct !== this.previous.pulse) {
      ticks(this.pulses, pulsePct / 100);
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
    for (const [i, choice] of this.fields.entries()) {
      const kind = TOOLS[i];
      const active = kind === game.build;
      const locked = game.phase !== 'prep' || (!active && points < BUILD[kind].cost);
      if (choice.disabled !== locked) choice.disabled = locked;
      attribute(choice, 'aria-pressed', String(active));
      attribute(this.item(`gadget-${i + 1}`), 'data-active', String(active));
      attribute(this.item(`gadget-${i + 1}`), 'data-locked', String(locked));
    }
  }
}
