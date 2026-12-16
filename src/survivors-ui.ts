import { ABRASION_WAVES, abrasionBonus } from './abrasion';
import { RUST_GATES, RUST_STUN, rustSlow } from './corrosion';
import { stampUpgrade } from './upgrade-art';
import type { Game } from './game';
import { KIT, type FieldCard } from './survivors';
import './survivors.css';

export class FieldKitHUD {
  private queue = document.querySelector<HTMLButtonElement>('#field-upgrades')!;
  private count = this.queue.querySelector('span')!;
  private meter = document.createElement('div');
  private label = document.createElement('span');
  private bar = document.createElement('progress');
  private sheet = document.createElement('dialog');
  private caption = document.createElement('p');
  private options = document.createElement('div');
  private reroll = document.createElement('button');
  private cards: readonly FieldCard[] | null = null;
  private game: Game | null = null;
  constructor(openDraft: () => void) {
    this.queue.onclick = openDraft;
    this.meter.className = 'kit-meter';
    this.bar.setAttribute('aria-label', 'Salvage experience');
    this.meter.append(this.label, this.bar);
    document.querySelector('.mission-strip')!.append(this.meter);
    this.meter.title =
      'Collect turquoise salvage to bank upgrades. Violet reels and gold boss caches attract the whole street.';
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
    const actions = document.createElement('footer');
    const later = document.createElement('button');
    later.id = 'field-later';
    later.type = 'button';
    later.textContent = 'Later';
    later.setAttribute('aria-keyshortcuts', 'Escape');
    later.onclick = () => this.dismiss();
    actions.append(this.reroll, later);
    this.sheet.append(header, this.options, actions);
    document.body.append(this.sheet);
    this.sheet.addEventListener('cancel', (e) => {
      e.preventDefault();
      this.dismiss();
    });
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
          if (!e.repeat) this.dismiss();
        } else if (e.key !== 'Tab' && e.key !== ' ' && e.key !== 'Enter') {
          e.stopImmediatePropagation();
        }
      },
      true,
    );
  }
  private dismiss() {
    if (!this.game?.closeFieldDraft()) return;
    this.returnToField(this.game);
  }
  private returnToField(game: Game) {
    this.draw(game);
    document.getElementById('street')?.focus({ preventScroll: true });
  }
  private choose(index: number) {
    const game = this.game,
      card = game?.survivors.choices[index];
    if (!game || !card || !game.chooseFieldCard(card)) return;
    this.returnToField(game);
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
    const pending = field && !this.meter.hidden && !field.choices.length ? field.pending : 0;
    if (this.queue.hidden !== !pending) this.queue.hidden = !pending;
    if (pending) {
      if (this.count.textContent !== String(pending)) {
        this.count.textContent = String(pending);
        const label = pending + (pending === 1 ? ' upgrade' : ' upgrades');
        this.queue.setAttribute('aria-label', label + ' ready');
      }
    }
    if (!field || !field.choices.length || this.meter.hidden) {
      if (this.sheet.open) this.sheet.close();
      this.cards = null;
      return;
    }
    if (this.cards === field.choices) return;
    this.cards = field.choices;
    this.caption.textContent = `Level ${field.draftLevel} · ${field.pending} ready. Pick one to resume, or save it for later.`;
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
        (card === 'kickturn'
          ? 'RANK ' + (field.rank.kickturn + 2) + '/4'
          : card === 'abrasion'
            ? `RANK ${field.rank.abrasion + 1}/${ABRASION_WAVES.length}`
            : card === 'rust'
              ? 'RANK ' + (field.rank.rust + 1) + '/4'
              : isRank
                ? 'RANK ' + (field.rank[card as keyof typeof field.rank] + 1) + '/3'
                : card === 'wing' || card === 'surge' || card === 'basin' || card === 'grinding'
                  ? 'EVOLUTION'
                  : card === 'returnJet' || card === 'breakaway'
                    ? 'GADGET'
                    : 'SUPPLY');
      title.textContent = KIT[card][0];
      details.textContent =
        card === 'kickturn'
          ? `${field.rank.kickturn === 2 ? 'Unlimited' : field.rank.kickturn + 2} Kickturns per glide. Release Glide and steer back at speed. 4 L per turn.`
          : card === 'abrasion'
            ? `Pressurized Narrow spray: +${Math.round(100 * abrasionBonus(field.rank.abrasion + 1))}% bot damage and bypasses that share of armor reduction.`
            : card === 'rust' && field.rank.rust > 0
              ? field.rank.rust === RUST_GATES.length - 1
                ? `Full corrosion briefly stuns a bot for ${RUST_STUN}s, once until the rust wears off.`
                : `Sustained hose spray slows movement by up to ${Math.round(rustSlow(field.rank.rust + 1) * 100)}%, even on bosses.`
              : KIT[card][1];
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
