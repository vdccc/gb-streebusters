import { fieldOffer } from './catalogue';
import { itemArt, stampUpgrade } from './upgrade-art';
import type { Game } from './game';
import { KIT, isGearCard, recipes, siblings, type FieldCard, type FieldKit } from './survivors';
import { language, t } from './i18n';
import './survivors.css';

function draftKind(card: FieldCard, field: FieldKit, kind: string) {
  if (!isGearCard(card) || card in recipes) return kind;
  const limit = field.gearLimit(card);
  if (limit === 1) return t('GADGET', 'ГАДЖЕТ');
  const rank = field.cardRank(card) + 1;
  return t(`RANK ${rank}/${limit}`, `РАНГ ${rank}/${limit}`);
}

function draftEffect(card: FieldCard, effect: string) {
  const excluded = siblings(card);
  if (!excluded.length) return effect;
  const names = excluded.map((id) => KIT[id][0]).join(', ');
  return t(`${effect} Locks out: ${names}.`, `${effect} Блокирует: ${names}.`);
}

export type FieldKitAction =
  | { kind: 'reroll' }
  | { kind: 'later' }
  | { kind: 'choose'; card: FieldCard };

export class FieldKitHUD {
  private queue = document.querySelector<HTMLButtonElement>('#field-upgrades')!;
  private count = this.queue.querySelector('span')!;
  private pending = 0;
  private xp = -1;
  private level = 0;
  private meter = document.createElement('div');
  private label = document.createElement('span');
  private bar = document.createElement('progress');
  private sheet = document.createElement('dialog');
  private caption = document.createElement('p');
  private options = document.createElement('div');
  private reroll = document.createElement('button');
  private cards: readonly FieldCard[] | null = null;
  private game: Game | null = null;
  constructor(
    openDraft: () => void,
    private readonly onAction?: (action: FieldKitAction) => void,
  ) {
    this.queue.onclick = openDraft;
    this.meter.className = 'kit-meter';
    this.bar.setAttribute('aria-label', t('Salvage experience', 'Опыт за сбор лома'));
    this.meter.append(itemArt('action:salvage', 'mark'), this.label, this.bar);
    document.querySelector('.mission-strip')!.append(this.meter);
    this.meter.title = t(
      'Collect turquoise salvage to bank upgrades. Violet reels and gold boss caches attract the whole street.',
      'Собирай бирюзовый лом для улучшений. Фиолетовые катушки и золотые тайники боссов притягивают лом со всей улицы.',
    );
    this.sheet.className = 'kit-draft';
    this.sheet.setAttribute('aria-labelledby', 'kit-heading');
    this.caption.id = 'kit-caption';
    this.sheet.setAttribute('aria-describedby', this.caption.id);
    const header = document.createElement('header'),
      heading = document.createElement('h2');
    heading.id = 'kit-heading';
    heading.textContent = t('Choose your field kit', 'Выбери полевой комплект');
    header.append(heading, this.caption);
    this.options.className = 'kit-options';
    this.reroll.type = 'button';
    this.reroll.className = 'kit-reroll';
    this.reroll.onclick = () => {
      if (this.game?.survivors.reroll()) this.onAction?.({ kind: 'reroll' });
      this.draw(this.game);
    };
    const actions = document.createElement('footer');
    actions.className = 'sheet-actions';
    const later = document.createElement('button');
    later.id = 'field-later';
    later.className = 'text-button';
    later.type = 'button';
    later.textContent = t('Later', 'Позже');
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
    this.onAction?.({ kind: 'later' });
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
    this.onAction?.({ kind: 'choose', card });
    this.returnToField(game);
  }
  private drawMeter(field: Game['survivors']) {
    if (this.xp === field.xp && this.level === field.level) return;
    this.xp = field.xp;
    this.level = field.level;
    const goal = field.goal;
    this.label.textContent =
      language === 'ru'
        ? `КОМПЛЕКТ ${this.level} · ${this.xp}/${goal}`
        : `KIT ${this.level} · ${this.xp}/${goal} XP`;
    this.bar.max = goal;
    this.bar.value = Math.min(this.xp, goal);
  }
  private drawQueue(pending: number) {
    if (this.pending === pending) return;
    this.pending = pending;
    this.queue.hidden = !pending;
    if (!pending) return;
    this.count.textContent = String(pending);
    const label =
      language === 'ru'
        ? `Доступно улучшений: ${pending}`
        : `${pending} ${pending === 1 ? 'upgrade' : 'upgrades'} ready`;
    this.queue.setAttribute('aria-label', label);
  }
  draw(game: Game | null) {
    this.game = game;
    const field = game?.survivors;
    const hidden = game?.phase !== 'prep' && game?.phase !== 'combat';
    if (this.meter.hidden !== hidden) this.meter.hidden = hidden;
    if (field && !hidden) this.drawMeter(field);
    this.drawQueue(field && !hidden && !field.choices.length ? field.pending : 0);
    if (!field || !field.choices.length || this.meter.hidden) {
      if (this.sheet.open) this.sheet.close();
      this.cards = null;
      return;
    }
    if (this.cards === field.choices) return;
    this.cards = field.choices;
    this.caption.textContent =
      language === 'ru'
        ? `Уровень ${field.draftLevel} · Доступно: ${field.pending}. Выбери улучшение, чтобы продолжить, или отложи выбор.`
        : `Level ${field.draftLevel} · ${field.pending} ready. Pick one to resume or save it for later.`;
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
      const offer = fieldOffer(card, field);
      number.textContent = `${i + 1}  /  ${draftKind(card, field, offer.kind)}`;
      title.textContent = offer.name;
      details.textContent = draftEffect(card, offer.effect);
      b.append(number, title, details);
      b.onclick = () => this.choose(i);
      this.options.append(b);
    });
    this.reroll.disabled = !field.rerolls;
    this.reroll.textContent = field.rerolls
      ? t('Redraw requisition · 1 this wave', 'Сменить варианты · 1 раз за волну')
      : t('Redraw spent this wave', 'До следующей волны сменить нельзя');
    if (!this.sheet.open) this.sheet.showModal();
    this.options.scrollTop = 0;
    this.options.querySelector('button')?.focus({ preventScroll: true });
  }
}
