import type { GameView, Objective } from './model';
import { distance } from './world';
import type { Streets } from './view';

function byId(id: string) {
  return document.getElementById(id)!;
}

type ScreenPoint = { x: number; y: number };

function position(node: HTMLElement, point: ScreenPoint) {
  node.style.left = `${Math.round(point.x)}px`;
  node.style.top = `${Math.round(point.y)}px`;
}

export class DistrictIndicators {
  private readonly meters = byId('prototype-meters');
  private readonly hp = this.meters.querySelector<HTMLElement>('span:first-child i')!;
  private readonly water = this.meters.querySelector<HTMLElement>('span:last-child i')!;
  private readonly refill = byId('prototype-refill');
  private readonly warning = byId('prototype-warning');
  private readonly callStatus = byId('call-status');
  private readonly warningText = this.warning.querySelector('span')!;
  private readonly arrow = this.warning.querySelector('i')!;
  private readonly dot = byId('prototype-position');
  private readonly caption = byId('prototype-map-caption');
  private readonly threats = new Map<Objective, { hp: number; expires: number }>();
  private district: GameView['map'] | undefined;

  constructor(private readonly streets: Streets) {}

  draw(game: GameView | null, overview: boolean, now: number) {
    const active = !!game && game.phase !== 'upgrade';
    this.meters.hidden = !active || overview;
    this.dot.hidden = !active || !overview;
    this.caption.hidden = !active || !overview;
    this.refill.hidden = this.warning.hidden = true;
    if (!active || !game) return;

    if (this.district !== game.map) {
      this.district = game.map;
      this.threats.clear();
    }
    for (const lot of game.map.objectives) {
      const current = this.threats.get(lot);
      if (!current) this.threats.set(lot, { hp: lot.hp, expires: 0 });
      else if (current.hp !== lot.hp) {
        if (lot.hp < current.hp) current.expires = now + 4300;
        current.hp = lot.hp;
      }
    }
    if (overview) {
      const caption =
        game.call && game.phase === 'prep'
          ? 'District map · Off the clock'
          : 'District map · Wave paused';
      if (this.caption.textContent !== caption) this.caption.textContent = caption;
      position(this.dot, this.streets.screenPoint(game.player, 0.4));
      return;
    }
    const here = this.streets.screenPoint(game.player, 0.05);
    position(this.meters, { x: here.x, y: here.y + 13 });
    this.hp.style.transform = `scaleX(${game.player.hp / 100})`;
    this.water.style.transform = `scaleX(${game.player.water / game.player.tank})`;

    if (game.interaction?.kind === 'refill' && game.player.water < game.player.tank) {
      const tap = game.map.taps
        .filter((t) => t.active)
        .concat(
          game.deployables.flatMap((t) =>
            t.kind === 'tap' && t.hp > 0 ? [{ x: t.x, z: t.z, active: true }] : [],
          ),
        )
        .sort((a, b) => distance(a, game.player) - distance(b, game.player))[0];
      if (tap && distance(tap, game.player) < 2.5) {
        position(this.refill, this.streets.screenPoint(tap, 1.4));
        this.refill.hidden = false;
      }
    }
    if (game.phase !== 'combat') return;
    const edgeX = Math.max(75, window.innerWidth * 0.1);
    const edgeY = Math.max(65, window.innerHeight * 0.15);
    const candidate = game.map.objectives
      .filter(
        (lot, index) =>
          lot.hp > 0 &&
          (game.call ? game.call.target === index : (this.threats.get(lot)?.expires ?? 0) > now),
      )
      .map((lot) => ({ lot, ...this.streets.screenPoint(lot, 0.5) }))
      .filter(({ x, y }) => x < 42 || y < 36 || x > innerWidth - 42 || y > innerHeight - 36)
      .sort((a, b) => a.lot.hp / a.lot.capacity - b.lot.hp / b.lot.capacity)[0];
    if (!candidate) return;
    const dx = candidate.x - here.x;
    const dy = candidate.y - here.y;
    const x = Math.max(edgeX, Math.min(innerWidth - edgeX, candidate.x));
    let y = Math.max(edgeY, Math.min(innerHeight - edgeY, candidate.y));
    if (game.call && Math.abs(x - innerWidth / 2) < 160 && y < 150) {
      y = Math.min(
        innerHeight - edgeY,
        Math.max(y, this.callStatus.getBoundingClientRect().bottom + 18),
      );
    }
    position(this.warning, { x, y });
    this.arrow.style.transform = `rotate(${Math.atan2(dy, dx)}rad)`;
    if (this.warningText.textContent !== candidate.lot.name)
      this.warningText.textContent = candidate.lot.name;
    this.warning.hidden = false;
  }
}
