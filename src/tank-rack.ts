import { itemArt } from './upgrade-art';
import { EMERGENCY_TANK, type Game } from './game';
import './tank-rack.css';

export class TankRack {
  private root = document.createElement('div');
  private count: HTMLElement;
  private buy: HTMLButtonElement;
  private buyAll: HTMLButtonElement;
  private affordable = -1;
  private use: HTMLButtonElement;

  constructor(activate: (action: 'buy' | 'buy-all' | 'use') => void) {
    const { price, liters } = EMERGENCY_TANK;
    this.root.className = 'tank-rack';
    this.root.setAttribute('role', 'group');
    this.root.setAttribute('aria-label', 'Emergency water tanks');
    this.root.innerHTML = `
      <span aria-live="polite"><span>Reserve </span><strong></strong></span>
      <button type="button" id="buy-tank" aria-label="Buy 1 emergency tank for ${price} CP">
        Buy 1 <b>${price} CP</b>
      </button>
      <button type="button" id="buy-all-tanks">Buy all <b></b></button>
      <button type="button" id="use-tank" aria-label="Use emergency tank, +${liters} L" title="Use one emergency tank (R)" aria-keyshortcuts="R">
        <kbd>R</kbd> +${liters} L
      </button>`;
    this.root.querySelector('span')!.prepend(itemArt('action:reserve', 'mark'));
    this.count = this.root.querySelector('strong')!;
    this.buy = this.root.querySelector('#buy-tank')!;
    this.buyAll = this.root.querySelector('#buy-all-tanks')!;
    this.use = this.root.querySelector('#use-tank')!;
    this.buy.addEventListener('click', () => activate('buy'));
    this.buyAll.addEventListener('click', () => activate('buy-all'));
    this.use.addEventListener('click', () => activate('use'));
    document.querySelector('#hud .hud-top')!.append(this.root);
  }

  draw(game: Game) {
    const count = `${game.emergencyTanks}/${game.emergencyTankLimit}`;
    if (this.count.textContent !== count) this.count.textContent = count;
    const affordable = game.affordableTanks;
    if (this.affordable !== affordable) {
      this.affordable = affordable;
      this.buy.disabled = this.buyAll.disabled = !affordable;
      const cost = affordable * EMERGENCY_TANK.price;
      this.buyAll.querySelector('b')!.textContent = affordable ? `${cost} CP` : '—';
      this.buyAll.ariaLabel = affordable
        ? `Buy all: ${affordable} emergency ${affordable === 1 ? 'tank' : 'tanks'} for ${cost} CP`
        : 'Buy all emergency tanks';
    }
    if (this.use.disabled === game.canUseTank) this.use.disabled = !game.canUseTank;
    const hidden = game.phase !== 'prep';
    if (this.buy.hidden !== hidden) this.buy.hidden = this.buyAll.hidden = hidden;
    const empty = hidden && !game.emergencyTanks;
    if (this.root.hidden !== empty) this.root.hidden = empty;
  }
}
