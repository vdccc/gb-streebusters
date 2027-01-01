import type { Rules } from './rules';
import { ABRASION_LEVELS } from './abrasion';
import { t } from './i18n';
import type { EnemyKind, Point } from './model';
import { hullEntry } from './grid';
import { RUST_GATES } from './corrosion';
import { GEAR_IDS, isDrillOnly, type GearId } from './expansion/ids';
import { entries } from './expansion/registry';
import { forkGroups, forkRecipes } from './expansion/gear-forks';

const gearCards = Object.fromEntries(
  GEAR_IDS.map((id) => [id, [entries[id].label, entries[id].description] as const]),
) as Record<GearId, readonly [string, string]>;

export function gearMaxRank(id: GearId) {
  return id >= 'G11' && id <= 'G14' ? MAX_RANK : 1;
}

export const KIT = {
  rotor: [
    t('Meter Wasp', 'Оса-счётчик'),
    t(
      'An orbiting service drone chips at a nearby machine. Higher ranks hit harder.',
      'Ремонтный дрон кружит вокруг тебя и жалит ближайшего бота. Чем выше ранг, тем больнее.',
    ),
  ],
  ring: [
    t('Drain Bell', 'Сливной колокол'),
    t(
      'Automatically sends a pressure ring through nearby machines. Higher ranks widen the ring.',
      'Сам бьёт по ботам вокруг кольцевой волной. Чем выше ранг, тем шире кольцо.',
    ),
  ],
  echo: [
    t('Pressure Echo', 'Эхо давления'),
    t(
      'Manual Pulse kills in the inner ⅔ send traveling waves. Up to 5 hops, −35% per hop. First 3 stun.',
      'Запусти Импульс вручную. Убитые в пределах ⅔ радиуса пускают волны. До 5 скачков, −35% за скачок. Первые 3 оглушают.',
    ),
  ],
  gate: [
    t('Pressure Gate', 'Клапан давления'),
    t(
      'Adds 12% side-gear impact per rank. Pair with Drain Bell III or Turbine Bearings III.',
      'Каждый ранг усиливает удары доп. снаряжения на 12%. Сочетай со «Сливным колоколом III» или «Подшипниками турбины III».',
    ),
  ],
  coil: [
    t('Return Coil', 'Возвратная катушка'),
    t(
      'Gear recharges 12% faster per rank. Pair with Meter Wasp III.',
      'Каждый ранг ускоряет перезарядку снаряжения на 12%. Сочетай с «Осой-счётчиком III».',
    ),
  ],
  abrasion: [
    t('Abrasive Jet', 'Абразивная струя'),
    t(
      'Pressurized Narrow spray deals more hull damage and bypasses part of heavy armor.',
      'Под напором «Игла» наносит больше урона корпусу и частично пробивает тяжёлую броню.',
    ),
  ],
  returnJet: [
    t('Return to Sender', 'Возврат отправителю'),
    t(
      'Counterjet reverses up to three caught bolts back along their incoming paths.',
      'Контрструя отправляет до трёх пойманных снарядов обратно по той же траектории.',
    ),
  ],
  lastDrop: [
    t('Last Drop', 'Последняя капля'),
    t(
      'Empty the tank in combat to fire Counterjet in every direction.',
      'Опустоши бак в бою, и Контрструя ударит во все стороны.',
    ),
  ],
  breakaway: [
    t('Breakaway Planter', 'Взрывная клумба'),
    t(
      'When bots destroy a planter, its last splash clears nearby hostile bolts.',
      'Когда боты ломают клумбу, последний всплеск смывает вражеские снаряды вокруг.',
    ),
  ],
  capacitor: [
    t('Capacitor Bank', 'Блок конденсаторов'),
    t(
      'Counterjet stores up to 3 caught bolts. Chain Conductor spends one per discharge for +3 damage to each bot it shocks.',
      'Контрструя копит до трёх зарядов за перехват снарядов. «Проводник» тратит один заряд за раз: +3 урона каждому боту, которого ударит током.',
    ),
  ],
  grinding: [
    t('Grinding Paste', 'Притирочная паста'),
    t(
      'Rust Injector + Abrasive Jet. Pressurized Narrow builds rust 50% faster on heavies. A gold bar means 1.2s to finish with a fast ram.',
      'Инъектор ржавчины + Абразивная струя. Под напором «Иглы» тяжёлые боты ржавеют на 50% быстрее. Видишь золотую полоску? У тебя 1,2 с, чтобы добить бота тараном с разгона.',
    ),
  ],
  rust: [
    t('Rust Injector', 'Инъектор ржавчины'),
    t(
      'Keep the hose on a bot for 0.7s to rust its drive. Slows movement up to 36%, even on bosses.',
      'Поливай бота 0,7 с, и его привод заржавеет. Замедляет до 36% даже боссов.',
    ),
  ],
  bumper: [
    t('Momentum Plow', 'Инерционный отвал'),
    t(
      'Lose 15% less speed per rank when ramming bots. Heavy hulls still slow you more.',
      'Каждый ранг снижает потерю скорости при таране на 15%. Тяжёлые боты по-прежнему тормозят сильнее.',
    ),
  ],
  kickturn: [
    t('Kickturn', 'Разворот'),
    t(
      'Unlimited Kickturns per glide. Release Glide and steer back at speed. Each turn costs 4 L.',
      'За одно скольжение можно развернуться сколько угодно раз. На скорости отпусти Скольжение и рули назад. Каждый разворот стоит 4 л.',
    ),
  ],
  magnet: [
    t('Salvage Reel', 'Лебёдка'),
    t(
      'Adds 1.4 m of pickup range per rank. Pair with Drain Bell III.',
      'Каждый ранг даёт +1,4 м к радиусу сбора. Сочетай со «Сливным колоколом III».',
    ),
  ],
  bearings: [
    t('Turbine Bearings', 'Подшипники турбины'),
    t(
      'Coast with 8% less drag per rank on wet roads. Pair with Pressure Gate.',
      'Каждый ранг снижает трение на мокрой дороге на 8% при езде накатом. Сочетай с «Клапаном давления».',
    ),
  ],
  surge: [
    t('Gutter Surge', 'Ливневая волна'),
    t(
      'Drain Bell fork: a second wave hits beyond the ring. Locks out Catch Basin.',
      'Ветка Сливного колокола: вторая волна бьёт за пределами кольца. Блокирует «Водосборник».',
    ),
  ],
  basin: [
    t('Catch Basin', 'Водосборник'),
    t(
      'Drain Bell fork: manual Pulse reels in salvage and pushes wet bots 50% harder. Locks out Gutter Surge.',
      'Ветка Сливного колокола: ручной Импульс притягивает лом и отбрасывает мокрых ботов на 50% сильнее. Блокирует «Ливневую волну».',
    ),
  ],
  wing: [
    t('Wasp Fleet', 'Рой ос'),
    t(
      'Evolution: Meter Wasp clips a second machine for half damage per volley.',
      'Эволюция: каждый залп Осы-счётчика задевает второго бота и наносит ему половину урона.',
    ),
  ],
  rider: [
    t('Wake Rider', 'На гребне'),
    t(
      'Wet-road Kickturns send a 2.5 m wake to each side. It shoves bots without damage or extra water.',
      'Разворот на мокрой дороге пускает волну на 2,5 м в обе стороны. Она отбрасывает ботов без урона и расхода воды.',
    ),
  ],
  patch: [
    t('Pit Stop', 'Пит-стоп'),
    t('Restore 25 crew health immediately.', 'Сразу восстанавливает 25 ед. прочности меха.'),
  ],
  flush: [
    t('Tank Flush', 'Промывка бака'),
    t('Restore 40 litres of hose water immediately.', 'Сразу добавляет в бак 40 л воды.'),
  ],
  voucher: [
    t('Overtime Voucher', 'Сверхурочные'),
    t('Bank 12 civic points for field works or repairs.', 'Получи 12 ГО на оборону или ремонт.'),
  ],
  ...gearCards,
} as const;
export type FieldCard = keyof typeof KIT;
export function isGearCard(card: FieldCard): card is GearId {
  return card in gearCards;
}
export const combinations = ['rotor', 'ring', 'gate', 'coil', 'magnet', 'bearings'] as const;
export const MAX_RANK = 3;
type Rank = (typeof combinations)[number] | 'abrasion' | 'bumper' | 'kickturn' | 'echo' | 'rust';
type DropKind = 'xp' | 'magnet' | 'cache' | 'impeller';
export type Salvage = Point & {
  id: number;
  kind: DropKind;
  value: number;
  pulling: boolean;
  origin?: Point;
  held?: boolean;
};
type Target = Point & { hp: number; radius?: number; kind?: EnemyKind };
type WaspSource = 'rotor' | 'G15' | 'G16';
type Clip = (from: Point, dir: Point, distance: number, radius: number, fraction: number) => number;

export type WaspShot = Point & {
  from: Point;
  ux: number;
  uz: number;
  speed: number;
  mass: number;
  remaining: number;
  damage: number;
  source: WaspSource;
  primary?: Target;
};

export const SALVAGE_CAP = 128;
export const recipes = {
  surge: [
    ['ring', 3],
    ['gate', 1],
  ],
  basin: [
    ['ring', 3],
    ['magnet', 1],
  ],
  wing: [
    ['rotor', 3],
    ['coil', 1],
  ],
  rider: [
    ['bearings', 3],
    ['gate', 1],
  ],
  grinding: [
    ['rust', 1],
    ['abrasion', 1],
  ],
  ...forkRecipes,
} as const satisfies Partial<Record<FieldCard, readonly (readonly [Rank | GearId, number])[]>>;
export type Evolution = keyof typeof recipes;
export const evolutions = Object.keys(recipes) as readonly Evolution[];
const exclusions: readonly (readonly Evolution[])[] = [['surge', 'basin'], ...forkGroups];
export function siblings(card: FieldCard): readonly Evolution[] {
  const group = exclusions.find((ids) => ids.includes(card as Evolution));
  return group ? group.filter((id) => id !== card) : [];
}

export function recipeStatus(kit: FieldKit, id: Evolution) {
  if (kit.cardRank(id)) return 'owned';
  if (siblings(id).some((other) => kit.cardRank(other))) return 'excluded';
  for (const [part, minimum] of kit.rules?.evolution[id].recipe ?? recipes[id]) {
    if (kit.cardRank(part) < minimum) return 'locked';
  }
  return 'eligible';
}

export const ECHO_GATES = [2, 6, 8] as const;
export const GLIDE_LEVELS = [3, 6, 8] as const;
export const GADGET_LEVEL = 3;
export const GEAR_LEVEL = 5;
const NO_CHOICES: readonly FieldCard[] = Object.freeze([]);
const OPENING_XP = 8;
const OPENING_DRAFT_GAP = 4.5;
const SUPPORT_PER_RANK = 0.12;
const WASP_RANGE = 4.5;
const WASP_INTERVAL = 1.65;
const WASP_SPEED = 24;
const WASP_RADIUS = 0.06;
// Polygon permits a dart per tick at 15 tiles, plus a Fleet volley already in flight.
export const MAX_WASP_SHOTS = Math.ceil((15 * 60) / WASP_SPEED) + 2;
const BELL_INTERVAL = 3.1;
const BELL_ECHO_STRENGTH = 0.5;

export class FieldKit {
  drops: Salvage[] = [];
  onPickup?: (drop: Salvage) => void;
  waspDisabled = false;
  readonly gear: Partial<Record<GearId, number>> = {};
  private gearQueue?: GearId[];
  private preferRank = false;
  rank = {
    abrasion: 0,
    bumper: 0,
    kickturn: 0,
    echo: 0,
    rust: 0,
    rotor: 0,
    ring: 0,
    gate: 0,
    coil: 0,
    magnet: 0,
    bearings: 0,
  };
  /** One optional Northbank salvage fitting per shift. */
  impeller: 'missing' | 'ground' | 'carried' | 'pump' | 'clutch' = 'missing';
  returnJet = false;
  breakaway = false;
  lastDrop = false;
  capacitor = false;
  capacitorCharge = 0;
  grinding = false;
  surge = false;
  basin = false;
  wing = false;
  rider = false;
  xp = 0;
  level = 1;
  private unspent = 0;
  private offers: FieldCard[] = [];
  private readonly solos: Evolution[] = [];
  private drafting = false;
  rerolls = 1;
  time = 0;
  ringFlash = 0;
  ringRadius = 0;
  ringOrigin: Point = { x: 0, z: 0 };
  readonly wasps: WaspShot[] = [];
  private readonly direction = { x: 0, z: 0 };
  drone: Point = { x: 0, z: 0 };
  private serial = 0;
  private defeats = 0;
  private wavesStarted = 0;
  private echoOfferedAt = 0;
  private echoOfferedRank = -1;
  private rustOfferedRank = 0;
  private nextOpeningDraftAt = 0;
  private drawSeed: number;
  private rotorClock = 0;
  private ringClock = 0;
  private echoClock = -1;
  constructor(
    seed: number,
    practicePicks = 0,
    public rules?: Rules,
  ) {
    this.unspent = practicePicks;
    this.level += practicePicks;
    this.wavesStarted = practicePicks;
    this.drawSeed = (seed ^ 0x7265656c) >>> 0;
  }
  private random() {
    this.drawSeed = (Math.imul(this.drawSeed, 1664525) + 1013904223) >>> 0;
    return this.drawSeed / 4294967296;
  }
  get goal() {
    return this.level === 1 ? OPENING_XP : this.level * 5 + Math.max(0, this.level - 4) * 2;
  }
  get pending() {
    return this.unspent;
  }
  // Rewards are spent in order. Don't pre-roll later picks: an earlier one
  // can cap a rank or unlock an evolution before the next draft opens.
  get draftLevel() {
    return this.unspent ? this.level - this.unspent + 1 : this.level;
  }
  get choices(): readonly FieldCard[] {
    return this.drafting ? this.offers : NO_CHOICES;
  }
  openDraft() {
    if (!this.unspent || this.drafting) return false;
    if (!this.offers.length) this.roll();
    this.drafting = true;
    return true;
  }
  closeDraft() {
    if (!this.drafting) return false;
    this.drafting = false;
    return true;
  }
  private evolutionChoices(slots: number): FieldCard[] {
    const ready = evolutions.filter((id) => recipeStatus(this, id) === 'eligible');
    const hand: FieldCard[] = [];
    // Both Bell forks take priority together; a lone fork joins the FIFO.
    if (ready[0] === 'surge' && ready[1] === 'basin') {
      hand.push('surge', 'basin');
      ready.splice(0, 2);
    }
    const queue = this.solos;
    for (let i = queue.length - 1; i >= 0; i--) {
      if (!ready.includes(queue[i])) queue.splice(i, 1);
    }
    for (const id of ready) if (!queue.includes(id)) queue.push(id);
    const count = Math.min(slots - hand.length, queue.length);
    for (let i = 0; i < count; i++) {
      const card = queue.shift()!;
      hand.push(card);
      queue.push(card);
    }
    return hand;
  }
  private shuffleGear() {
    const queue = GEAR_IDS.filter((id) => !(id in recipes));
    for (let i = queue.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [queue[i], queue[j]] = [queue[j], queue[i]];
    }
    // Remove drill equipment after shuffling so other seeded drafts keep their order.
    for (let i = queue.length - 1; i >= 0; i--) {
      if (isDrillOnly(queue[i])) queue.splice(i, 1);
    }
    return queue;
  }

  gearLimit(id: GearId) {
    const caps: Partial<Record<FieldCard, { maxRank: number }>> | undefined = this.rules?.gear;
    return caps?.[id]?.maxRank ?? gearMaxRank(id);
  }

  private offerGear(hand: FieldCard[], avoid: readonly FieldCard[]) {
    const queue = (this.gearQueue ??= this.shuffleGear());
    let first = -1;
    let repeat = -1;
    for (let i = 0; i < queue.length; i++) {
      const id = queue[i];
      const rank = this.gear[id] ?? 0;
      if (rank >= this.gearLimit(id)) continue;
      if (avoid.includes(id)) {
        repeat = i;
        continue;
      }
      if (first < 0) first = i;
      if (!this.preferRank || rank) {
        first = i;
        break;
      }
    }
    const index = first < 0 ? repeat : first;
    if (index < 0) return;
    const [card] = queue.splice(index, 1);
    queue.push(card);
    hand.push(card);
    this.preferRank = !this.preferRank;
  }

  private roll(avoid: readonly FieldCard[] = NO_CHOICES) {
    const level = this.draftLevel;
    const fresh = !avoid.length;
    const sideTool = fresh && level === 2 && !this.rank.ring && !this.rank.rotor;
    const introduceRust = fresh && level === RUST_GATES[0] && !this.rank.rust;
    const hand = this.evolutionChoices(sideTool || introduceRust ? 2 : 3);
    if (introduceRust) hand.push('rust');
    if (hand.length === 3) {
      this.offers = hand;
      return;
    }

    const limits = this.rules?.gear;
    const pool: FieldCard[] = combinations.filter(
      (k) => this.rank[k] < (limits?.[k].maxRank ?? MAX_RANK),
    );
    if (
      level >= ABRASION_LEVELS[this.rank.abrasion] &&
      this.rank.abrasion < (limits?.abrasion.maxRank ?? ABRASION_LEVELS.length)
    )
      pool.push('abrasion');
    // Use this queued pick's original KIT level, not the total earned so far.
    const rustReady =
      level >= RUST_GATES[this.rank.rust] &&
      this.rank.rust < (limits?.rust.maxRank ?? RUST_GATES.length);
    if (rustReady && !introduceRust) pool.push('rust');
    if (level >= GADGET_LEVEL) {
      if (!this.returnJet) pool.push('returnJet');
      if (!this.breakaway) pool.push('breakaway');
      if (!this.capacitor) pool.push('capacitor');
      if (!this.lastDrop) pool.push('lastDrop');
      if (!this.rank.kickturn) pool.push('kickturn');
    }
    if (
      level >= GLIDE_LEVELS[this.rank.bumper] &&
      this.rank.bumper < (limits?.bumper.maxRank ?? GLIDE_LEVELS.length)
    )
      pool.push('bumper');

    const spares: FieldCard[] = ['patch', 'flush', 'voucher'];
    const guaranteed: FieldCard[] = [];
    if (level >= 3 && level % 2 === 1) {
      const offset = ((level - 3) / 2) % spares.length;
      for (let i = 0; i < spares.length; i++) {
        const card = spares[(offset + i) % spares.length];
        if (avoid.includes(card)) continue;
        guaranteed.push(card);
        break;
      }
    }
    const room = 3 - hand.length - Number(sideTool);
    const unlocked = Math.min(
      limits?.echo.maxRank ?? ECHO_GATES.length,
      ECHO_GATES.filter((minimum) => level >= minimum).length,
    );
    const echoReady = this.rank.echo < unlocked;
    const newEcho = unlocked > this.echoOfferedAt || this.rank.echo !== this.echoOfferedRank;
    if (echoReady && fresh && room > guaranteed.length && newEcho) {
      guaranteed.unshift('echo');
      this.echoOfferedAt = unlocked;
      this.echoOfferedRank = this.rank.echo;
    } else if (echoReady && level >= 5) pool.push('echo');
    if (rustReady && fresh && room > guaranteed.length && this.rank.rust > this.rustOfferedRank) {
      guaranteed.unshift('rust');
      this.rustOfferedRank = this.rank.rust;
    }

    const shuffled = pool
      .map((card) => ({ card, order: this.random() }))
      .sort((a, b) => a.order - b.order)
      .map((x) => x.card);
    if (sideTool) hand.push(shuffled.find((c) => c === 'ring' || c === 'rotor')!);
    const fillTo = 3 - guaranteed.length;
    if (level >= GEAR_LEVEL && hand.length < fillTo) this.offerGear(hand, avoid);
    const fill = (cards: FieldCard[], repeated: boolean) => {
      for (const card of cards) {
        if (hand.length >= fillTo) break;
        if (avoid.includes(card) !== repeated) continue;
        if (guaranteed.includes(card) || hand.includes(card)) continue;
        hand.push(card);
      }
    };
    fill(shuffled, false);
    fill(spares, false);
    if (!fresh) {
      fill(shuffled, true);
      fill(spares, true);
    }
    hand.push(...guaranteed);
    this.offers = hand;
  }
  reroll() {
    if (!this.rerolls || !this.choices.length) return false;
    this.rerolls--;
    this.roll(this.choices);
    return true;
  }
  private bankDrafts() {
    // The opening delay throttles earning, never spending. Keep overflow XP
    // and let later waves credit every threshold crossed by a single pickup.
    const opening = this.wavesStarted === 1;
    if (opening && this.time + 1e-8 < this.nextOpeningDraftAt) return;
    while (this.xp >= this.goal) {
      this.xp -= this.goal;
      this.level++;
      this.unspent++;
      if (opening) {
        this.nextOpeningDraftAt = this.time + OPENING_DRAFT_GAP;
        break;
      }
    }
  }
  choose(card: FieldCard) {
    if (!this.choices.includes(card)) return false;
    this.install(card);
    this.unspent--;
    this.offers = [];
    this.closeDraft();
    return true;
  }

  cardRank(card: FieldCard): number {
    if (isGearCard(card)) return this.gear[card] ?? 0;
    if (card === 'patch' || card === 'flush' || card === 'voucher') return 0;
    if (card in this.rank) return this.rank[card as Rank];
    return Number(this[card as Exclude<typeof card, Rank>]);
  }

  install(card: FieldCard) {
    if (card in recipes && siblings(card).some((id) => this.cardRank(id))) return;
    if (isGearCard(card)) {
      const current = this.gear[card] ?? 0;
      if (current >= this.gearLimit(card)) return;
      this.gear[card] = current + 1;
      if (card === 'G15' || card === 'G16') this.waspDisabled = true;
    } else if (card in recipes) this[card as Exclude<Evolution, GearId>] = true;
    else if (card === 'returnJet' || card === 'breakaway' || card === 'capacitor' || card === 'lastDrop')
      this[card] = true;
    else if (card in this.rank) this.rank[card as Rank]++;
  }
  drop(at: Point, reward: number, planned?: 'cache' | 'magnet' | 'xp') {
    this.defeats++;
    // Boss caches contain extra salvage and magnetize every loose pickup.
    const kind = planned ?? (reward >= 16 ? 'cache' : this.defeats % 17 === 0 ? 'magnet' : 'xp');
    const value = kind === 'cache' ? 12 : Math.max(1, Math.min(5, Math.round(reward / 2)));
    if (this.drops.length - Number(this.impeller === 'ground') >= SALVAGE_CAP) {
      // Preserve accumulated XP even under dense hordes; never overwrite a rare cache.
      let nearest = this.drops.find((coin) => coin.kind !== 'impeller' && !coin.held)!,
        best = Infinity;
      for (const coin of this.drops) {
        if (coin.kind === 'impeller' || coin.held) continue;
        const d = (coin.x - at.x) ** 2 + (coin.z - at.z) ** 2;
        if (d < best) {
          best = d;
          nearest = coin;
        }
      }
      nearest.value += value;
      if (kind === 'cache' || (kind === 'magnet' && nearest.kind === 'xp')) nearest.kind = kind;
      return;
    }
    this.addDrop(at, kind, value);
  }
  private addDrop(at: Point, kind: DropKind, value: number) {
    const { x, z } = at;
    this.drops.push({ x, z, origin: { x, z }, id: ++this.serial, kind, value, pulling: false });
  }
  dropImpeller(at: Point) {
    if (this.impeller !== 'missing') return false;
    this.impeller = 'ground';
    this.addDrop(at, 'impeller', 0);
    return true;
  }
  clearDistrict() {
    if (this.impeller === 'ground') this.impeller = 'missing';
    this.drops.length = 0;
    this.endWave();
  }
  endWave() {
    this.closeDraft();
    this.wasps.length = 0;
    this.ringFlash = 0;
    this.echoClock = -1;
  }
  startWave() {
    this.wavesStarted++;
    // Prep is already a spending window. Credit any overflow held back by
    // wave one's throttle without disturbing a previously viewed hand.
    this.bankDrafts();
    this.rerolls = 1;
    this.rotorClock = 0;
    this.ringClock = 0;
    this.echoClock = -1;
  }
  private get pickupReach() {
    return 2.2 + 1.4 * this.rank.magnet;
  }
  catchBasin(p: Point, pulseRadius: number) {
    if (!this.basin) return;
    // Extend the Reel for this instant only. Pickups still travel and resolve normally.
    const reach2 = (this.pickupReach + pulseRadius) ** 2;
    for (const drop of this.drops) {
      if (drop.held) continue;
      if ((drop.x - p.x) ** 2 + (drop.z - p.z) ** 2 <= reach2) drop.pulling = true;
    }
  }
  // Shared by prep and combat; only tick advances automatic gear.
  pickup(dt: number, p: Point) {
    const reach = this.pickupReach;
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const coin = this.drops[i];
      if (coin.held) continue;
      const dx = p.x - coin.x,
        dz = p.z - coin.z,
        d = Math.hypot(dx, dz);
      if (d < reach) coin.pulling = true;
      if (!coin.pulling) continue;
      const travel = dt * (8 + Math.min(d * 2, 16));
      if (d > travel + 0.38) {
        coin.x += (dx * travel) / d;
        coin.z += (dz * travel) / d;
        continue;
      }
      this.xp += coin.value;
      if (coin.kind === 'impeller') this.impeller = 'carried';
      if (coin.kind === 'cache' || coin.kind === 'magnet')
        for (const other of this.drops) if (!other.held) other.pulling = true;
      this.drops[i] = this.drops[this.drops.length - 1];
      this.drops.pop();
      this.onPickup?.(coin);
    }
    this.bankDrafts();
  }
  launchWasp(target: Point, range: number, damage: number, source: WaspSource, primary?: Target) {
    const { x, z } = this.drone;
    const dx = target.x - x;
    const dz = target.z - z;
    const distance = Math.hypot(dx, dz);
    this.wasps.push({
      x,
      z,
      from: { x, z },
      ux: distance ? dx / distance : 1,
      uz: distance ? dz / distance : 0,
      speed: WASP_SPEED,
      mass: 0.025,
      remaining: range,
      damage,
      source,
      primary,
    });
  }

  advanceWasps<T extends Target>(
    dt: number,
    targets: readonly T[],
    hit: (target: T, damage: number, shot: WaspShot) => void,
    clip: Clip | undefined,
    source: WaspSource,
  ) {
    if (dt <= 0) return;
    let keep = 0;
    for (const shot of this.wasps) {
      if (shot.source !== source) {
        this.wasps[keep++] = shot;
        continue;
      }
      const step = shot.speed * dt;
      const span = Math.min(step, shot.remaining);
      this.direction.x = shot.ux;
      this.direction.z = shot.uz;
      const wall = clip?.(shot, this.direction, span, WASP_RADIUS, span / step) ?? Infinity;
      let first = wall;
      let contact: T | undefined;
      for (const target of targets) {
        // Fleet's second dart passes its volley partner's hull, not unrelated obstacles.
        if (target.hp <= 0 || target === shot.primary) continue;
        const radius = target.kind && this.rules ? this.rules.enemy[target.kind].radius : target.radius;
        const entry = hullEntry(
          target.x - shot.x,
          target.z - shot.z,
          shot.ux,
          shot.uz,
          WASP_RADIUS + (radius ?? 0),
          span,
        );
        if (entry > span || entry >= first) continue;
        first = entry;
        contact = target;
      }
      const travel = Math.min(span, first);
      shot.x += shot.ux * travel;
      shot.z += shot.uz * travel;
      shot.remaining -= travel;
      if (contact) hit(contact, shot.damage, shot);
      else if (wall > span && shot.remaining > 0) this.wasps[keep++] = shot;
    }
    this.wasps.length = keep;
  }

  tick<T extends Target>(
    dt: number,
    p: Point,
    enemies: readonly T[],
    hit: (target: T, strength: number, shot?: WaspShot) => void,
    clip?: Clip,
  ) {
    this.time += dt;
    this.pickup(dt, p);
    const phase = this.time * 2.35;
    this.drone.x = p.x + Math.cos(phase) * 0.84;
    this.drone.z = p.z + Math.sin(phase) * 0.84;
    if (this.wasps.length) this.advanceWasps(dt, enemies, hit, clip, 'rotor');
    this.ringFlash = Math.max(0, this.ringFlash - dt);
    const force = 1 + this.rank.gate * SUPPORT_PER_RANK,
      cycle = 1 / (1 + this.rank.coil * SUPPORT_PER_RANK);
    if (!this.waspDisabled && this.rank.rotor && (this.rotorClock -= dt) <= 0) {
      let primary: T | undefined;
      for (let shot = 0; shot < (this.wing ? 2 : 1); shot++) {
        let best: T | undefined,
          min = WASP_RANGE ** 2;
        for (const target of enemies) {
          if (target.hp <= 0 || target === primary) continue;
          const d = (target.x - this.drone.x) ** 2 + (target.z - this.drone.z) ** 2;
          if (d < min) {
            min = d;
            best = target;
          }
        }
        if (!best) break;
        const damage = (2 + 2 * this.rank.rotor) * force * (shot === 0 ? 1 : 0.5);
        this.launchWasp(best, WASP_RANGE, damage, 'rotor', primary);
        primary ??= best;
      }
      this.rotorClock = primary ? WASP_INTERVAL * cycle : 0.18;
    }
    if (!this.rank.ring) return;
    const innerRadius = 1.7 + this.rank.ring * 0.5;
    const ring = (radius: number, strength: number, inner?: number) => {
      const outer2 = radius ** 2;
      const inner2 = inner === undefined ? -1 : inner ** 2;
      const impact = (4 + this.rank.ring) * force * strength;
      let touched = false;
      for (const enemy of enemies) {
        if (enemy.hp <= 0) continue;
        const d2 = (enemy.x - p.x) ** 2 + (enemy.z - p.z) ** 2;
        if (d2 > outer2 || d2 <= inner2) continue;
        hit(enemy, impact);
        touched = true;
      }
      if (touched) {
        this.ringOrigin.x = p.x;
        this.ringOrigin.z = p.z;
        this.ringRadius = radius;
        this.ringFlash = 0.38;
      }
      return touched;
    };
    if (this.echoClock >= 0 && (this.echoClock -= dt) <= 0) {
      ring(3.6 + this.rank.ring * 0.5, BELL_ECHO_STRENGTH, innerRadius);
      this.echoClock = -1;
    }
    if ((this.ringClock -= dt) <= 0) {
      const fired = ring(innerRadius, 1);
      this.ringClock = fired ? BELL_INTERVAL * cycle : 0.21;
      if (fired && this.surge) this.echoClock = 0.37;
    }
  }
}
