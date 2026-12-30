import type { Game } from './game';
import { language } from './i18n';
import { BEARINGS, bearingLabel, bearingName, CRAFT_LIMIT, type Berth } from './landing';
import { approach } from './expansion/hud';
import { itemArt } from './upgrade-art';
import type { Streets } from './view';
import './bearings.css';

// Half the marker plus room for its pointer, even when it points at a corner.
const insetX = 36;
const insetY = 22;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
type Phase = 'preview' | 'inbound' | 'unloading';
const transports = { ship: 'корабль', carrier: 'транспорт', catapult: 'катапульта' };
const phases = { preview: 'план высадки', inbound: 'приближение', unloading: 'высадка' };

class Mark {
  readonly node = document.createElement('div');
  private readonly label = document.createElement('b');
  private readonly tip = document.createElement('i');
  private angle = NaN;
  x = NaN;
  y = NaN;
  report = '';

  constructor() {
    this.node.className = 'bearing';
    this.node.setAttribute('aria-hidden', 'true');
    this.node.append(this.label, this.tip);
    this.node.hidden = true;
  }

  show({ transport, bearing }: Berth, phase: Phase) {
    const { node, label } = this;
    const direction = bearingLabel(bearing);
    if (node.dataset.transport !== transport) {
      node.dataset.transport = transport;
      node.querySelector('svg')?.remove();
      node.prepend(itemArt(`transport:${transport}`, 'mark'));
    } else if (!node.hidden && node.dataset.phase === phase && label.textContent === direction) {
      return false;
    }
    node.hidden = false;
    node.dataset.phase = phase;
    label.textContent = direction;
    this.report =
      language === 'ru'
        ? `${bearingName[bearing]} · ${transports[transport]}: ${phases[phase]}`
        : `${bearingName[bearing]} · ${transport} ${phase}`;
    return true;
  }

  move(x: number, y: number, angle: number) {
    if (this.x !== x || this.y !== y) {
      this.x = x;
      this.y = y;
      this.node.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%)`;
    }
    if (this.angle === angle) return;
    this.angle = angle;
    const edge = 1 / Math.max(Math.abs(Math.cos(angle)) / 28, Math.abs(Math.sin(angle)) / 14);
    this.tip.style.transform = `rotate(${angle}rad) translateX(${edge}px)`;
  }
}

export class Bearings {
  private readonly marks = Array.from({ length: CRAFT_LIMIT }, () => new Mark());
  private readonly player = { x: 0, z: 0 };
  private readonly apron = { x: 0, z: 0 };
  private readonly hud = document.getElementById('hud')!;
  private readonly alert = document.getElementById('landing-alert')!;
  private readonly strip = document.querySelector<HTMLElement>('.hud-top')!;
  private readonly shelf = document.getElementById('build-tools')!;
  private readonly dash = document.getElementById('dashboard')!;
  private readonly bench = document.getElementById('open-bench')!;
  private readonly draft = document.getElementById('field-upgrades')!;
  private area!: DOMRect;
  private left = 0;
  private right = 0;
  private top = 0;
  private bottom = 0;
  private preview = false;
  private dirty = true;

  constructor(private readonly streets: Streets) {
    for (const { node } of this.marks) this.hud.append(node);
    const observer = new ResizeObserver(() => (this.dirty = true));
    for (const node of [this.hud, this.strip, this.shelf, this.dash, this.bench, this.draft]) {
      observer.observe(node);
    }
  }

  private measure(preview: boolean) {
    const area = (this.area = this.hud.getBoundingClientRect());
    let left = area.left;
    let bottom = this.dash.getBoundingClientRect().top;
    if (!this.draft.hidden) bottom = Math.min(bottom, this.draft.getBoundingClientRect().top);
    if (preview) {
      const shelf = this.shelf.getBoundingClientRect();
      if (shelf.width < area.width / 2) left = shelf.right;
      else bottom = Math.min(bottom, shelf.top);
      bottom = Math.min(bottom, this.bench.getBoundingClientRect().top);
    }
    this.left = left + insetX;
    this.right = area.right - insetX;
    this.bottom = Math.max(area.top + insetY, bottom - insetY);
    this.top = Math.min(this.bottom, this.strip.getBoundingClientRect().bottom + insetY);
    this.preview = preview;
    this.dirty = false;
  }

  draw(game: Game | null, overview: boolean) {
    const preview = game?.phase === 'prep' && !game.yokai && !game.receiver && overview;
    let count = 0;
    let changed = false;
    if (
      game &&
      !game.yokai &&
      !game.receiver &&
      (preview || (game.phase === 'combat' && game.landings.length))
    ) {
      if (this.dirty || this.preview !== preview) this.measure(preview);
      this.streets.project(game.player, this.player);
      for (let i = 0; i < CRAFT_LIMIT; i++) {
        const craft = game.landings[i];
        if (!preview && (!craft || craft.phase === 'depart')) continue;
        const berth = preview ? game.map.berths[BEARINGS.indexOf(approach(game, i))] : craft.berth;
        const phase = preview ? 'preview' : craft.phase === 'unload' ? 'unloading' : 'inbound';
        const mark = this.marks[count++];
        if (mark.show(berth, phase)) changed = true;
        this.place(mark, berth);
      }
    }
    for (let i = count; i < this.marks.length; i++) {
      const mark = this.marks[i];
      if (mark.node.hidden) continue;
      mark.node.hidden = true;
      mark.report = '';
      changed = true;
    }
    if (!changed) return;
    const [first, second] = this.marks;
    this.alert.textContent = second.report ? `${first.report}. ${second.report}` : first.report;
  }

  private place(mark: Mark, berth: Berth) {
    this.streets.project(berth.apron, this.apron);
    const { left, right, top, bottom, area } = this;
    const { x, z: y } = this.apron;
    const ox = clamp(this.player.x, left, right);
    const oy = clamp(this.player.z, top, bottom);
    const dx = x - ox;
    const dy = y - oy;
    const kx = dx ? (dx > 0 ? right - ox : left - ox) / dx : Infinity;
    const ky = dy ? (dy > 0 ? bottom - oy : top - oy) / dy : Infinity;
    const k = Math.min(kx, ky);

    // Pin offscreen targets to the edge along the player-to-apron ray. For a visible
    // apron, back off towards the player to leave the ramp and first row uncovered.
    const scale = k < 1 ? k : 1 - insetX / (Math.hypot(dx, dy) || 1);
    let px = Math.round(clamp(ox + scale * dx, left, right) - area.left);
    const py = Math.round(clamp(oy + scale * dy, top, bottom) - area.top);
    const first = this.marks[0];
    const overlap = Math.abs(first.x - px) < 2 * insetX && Math.abs(first.y - py) < 2 * insetY;
    if (mark !== first && overlap) {
      const west = first.x - 2 * insetX;
      const east = first.x + 2 * insetX;
      const preferWest = x - area.left < first.x || east > right - area.left;
      px = preferWest && west >= left - area.left ? west : east;
    }
    mark.move(px, py, Math.atan2(y - area.top - py, x - area.left - px));
  }
}
