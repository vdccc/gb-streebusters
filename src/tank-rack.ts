import { itemArt } from './upgrade-art';
import { EMERGENCY_TANK, type Game } from './game';
import './tank-rack.css';

export class TankRack {
  private root = document.createElement('div');
  private count: HTMLElement;
  private buy: HTMLButtonElement;
  private use: HTMLButtonElement;

  constructor(activate: (action: 'buy' | 'use') => void) {
    const { price, liters } = EMERGENCY_TANK;
    this.root.className = 'tank-rack';
    this.root.setAttribute('role', 'group');
    this.root.setAttribute('aria-label', 'Emergency water tanks');
    this.root.innerHTML = `
      <span aria-live="polite">Reserve <strong></strong></span>
      <button type="button" id="buy-tank" aria-label="Buy emergency tank for ${price} CP" title="Buy an emergency tank during prep">Buy <b>${price} CP</b></button>
      <button type="button" id="use-tank" aria-label="Use emergency tank, +${liters} L" title="Use one emergency tank (R)" aria-keyshortcuts="R">
        <kbd>R</kbd> +${liters} L
      </button>`;
    this.root.querySelector('span')!.prepend(itemArt('action:reserve', 'mark'));
    this.count = this.root.querySelector('strong')!;
    this.buy = this.root.querySelector('#buy-tank')!;
    this.use = this.root.querySelector('#use-tank')!;
    this.buy.addEventListener('click', () => activate('buy'));
    this.use.addEventListener('click', () => activate('use'));
    document.querySelector('#hud .hud-top')!.append(this.root);
  }

  draw(game: Game) {
    const count = `${game.emergencyTanks}/${game.emergencyTankLimit}`;
    if (this.count.textContent !== count) this.count.textContent = count;
    if (this.buy.disabled === game.canBuyTank) this.buy.disabled = !game.canBuyTank;
    if (this.use.disabled === game.canUseTank) this.use.disabled = !game.canUseTank;
    const hidden = game.phase !== 'prep';
    if (this.buy.hidden !== hidden) this.buy.hidden = hidden;
    const empty = hidden && !game.emergencyTanks;
    if (this.root.hidden !== empty) this.root.hidden = empty;
  }
}
