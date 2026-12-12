import { stampUpgrade } from './upgrade-art';
import type { Game } from './game';
import { KIT, type FieldCard } from './survivors';
import './survivors.css';

export class FieldKitHUD {
  private meter = document.createElement('div');
  private label = document.createElement('span');
  private bar = document.createElement('progress');
  private sheet = document.createElement('dialog');
  private caption = document.createElement('p');
  private options = document.createElement('div');
  private reroll = document.createElement('button');
  private cards: readonly FieldCard[] | null = null;
  private game: Game | null = null;
  constructor() {
    this.meter.className = 'kit-meter';
    this.bar.setAttribute('aria-label', 'Salvage experience');
    this.meter.append(this.label, this.bar);
    document.querySelector('.mission-strip')?.append(this.meter);
    this.meter.title =
      'Walk over turquoise salvage to draft field gear. Violet reels and gold boss caches attract the whole street.';
    this.sheet.className = 'kit-draft';
    this.sheet.setAttribute('aria-labelledby', 'kit-heading');
    const header = document.createElement('header'),
      kicker = document.createElement('small'),
      heading = document.createElement('h2');
    kicker.textContent = 'STREET WORKS  /  FIELD REQUISITION';
    heading.id = 'kit-heading';
    heading.textContent = 'Choose your field kit';
    header.append(kicker, heading, this.caption);
    this.options.className = 'kit-options';
    this.reroll.type = 'button';
    this.reroll.className = 'kit-reroll';
    this.reroll.onclick = () => {
      this.game?.survivors.reroll();
      this.draw(this.game);
    };
    this.sheet.append(header, this.options, this.reroll);
    document.body.append(this.sheet);
    this.sheet.addEventListener('cancel', (e) => e.preventDefault());
    window.addEventListener(
      'keydown',
      (e) => {
        if (!this.sheet.open) return;
        if (/^Digit[123]$/.test(e.code) || /^Numpad[123]$/.test(e.code)) {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (!e.repeat) this.choose(Number(e.code.slice(-1)) - 1);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopImmediatePropagation();
        } else if (e.key !== 'Tab' && e.key !== ' ' && e.key !== 'Enter') {
          e.stopImmediatePropagation();
        }
      },
      true,
    );
  }
  private choose(index: number) {
    const game = this.game,
      card = game?.survivors.choices[index];
    if (!game || !card || !game.chooseFieldCard(card)) return;
    this.draw(game);
    if (!this.sheet.open) document.getElementById('street')?.focus({ preventScroll: true });
  }
  draw(game: Game | null) {
    this.game = game;
    const field = game?.survivors;
    this.meter.hidden = game?.phase !== 'prep' && game?.phase !== 'combat';
    if (field && !this.meter.hidden) {
      const progress = Math.min(field.xp, field.goal);
      const meter = 'KIT ' + field.level + '  ·  ' + progress + '/' + field.goal + ' XP';
      if (this.label.textContent !== meter) {
        this.label.textContent = meter;
        this.bar.max = field.goal;
        this.bar.value = progress;
      }
    }
    if (!field || !field.choices.length || game?.phase !== 'combat') {
      if (this.sheet.open) this.sheet.close();
      this.cards = null;
      return;
    }
    if (this.cards === field.choices) return;
    this.cards = field.choices;
    this.caption.textContent = 'Salvage level ' + field.level + '  ·  Shift paused. Pick one to resume.';
    this.options.replaceChildren();
    field.choices.forEach((card, i) => {
      const b = document.createElement('button'),
        number = document.createElement('small'),
        title = document.createElement('strong'),
        details = document.createElement('span');
      b.type = 'button';
      b.dataset.fieldCard = card;
      b.setAttribute('aria-keyshortcuts', String(i + 1));
      stampUpgrade(b, card);
      const isRank = card in field.rank;
      number.textContent =
        i +
        1 +
        '  /  ' +
        (isRank
          ? 'RANK ' + (field.rank[card as keyof typeof field.rank] + 1) + '/3'
          : card === 'wing' || card === 'surge' || card === 'basin'
            ? 'EVOLUTION'
            : 'SUPPLY');
      title.textContent = KIT[card][0];
      details.textContent = KIT[card][1];
      b.append(number, title, details);
      b.onclick = () => this.choose(i);
      this.options.append(b);
    });
    this.reroll.disabled = !field.rerolls;
    this.reroll.textContent = field.rerolls
      ? 'Redraw requisition · 1 this wave'
      : 'Redraw spent this wave';
    if (!this.sheet.open) this.sheet.showModal();
    this.options.querySelector('button')?.focus({ preventScroll: true });
  }
}
