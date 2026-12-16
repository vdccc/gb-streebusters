import { ABRASION_WAVES } from './abrasion';
import type { Point } from './model';
import { RUST_GATES } from './corrosion';

export const KIT = {
  rotor: ['Meter Wasp', 'An orbiting service drone chips at a nearby machine. Higher ranks hit harder.'],
  ring: [
    'Drain Bell',
    'Automatically sends a pressure ring through nearby machines. Higher ranks widen the ring.',
  ],
  echo: [
    'Pressure Echo',
    'Manual Pulse kills in the inner ⅔ send traveling waves. Up to 5 hops, −35% per hop. First 3 stun.',
  ],
  gate: ['Pressure Gate', 'Adds 12% side-gear impact per rank. Pair with Drain Bell III from wave 4.'],
  coil: ['Return Coil', 'Gear recharges 12% faster per rank. Pair with Meter Wasp III from wave 4.'],
  abrasion: [
    'Abrasive Jet',
    'Pressurized Narrow spray deals more hull damage and bypasses part of heavy armor.',
  ],
  returnJet: [
    'Return to Sender',
    'Counterjet reverses up to three caught bolts back along their incoming paths.',
  ],
  breakaway: [
    'Breakaway Planter',
    'When bots destroy a planter, its last splash clears nearby hostile bolts.',
  ],
  grinding: [
    'Grinding Paste',
    'Rust Injector + Abrasive Jet. Pressurized Narrow builds rust 50% faster on heavies. A gold bar means 1.2s to finish with a fast ram.',
  ],
  rust: [
    'Rust Injector',
    'Keep the hose on a bot for 0.7s to rust its drive. Slows movement up to 36%, even on bosses.',
  ],
  bumper: [
    'Momentum Plow',
    'Lose 15% less speed per rank when ramming bots. Heavy hulls still slow you more.',
  ],
  kickturn: [
    'Kickturn',
    'Upgrade your brake dash: release Glide and steer back at speed. Each turn still costs 4 L.',
  ],
  magnet: ['Salvage Reel', 'Adds 1.4 m of pickup range per rank. Pair with Drain Bell III from wave 4.'],
  surge: ['Gutter Surge', 'Drain Bell fork: a second wave hits beyond the ring. Locks out Catch Basin.'],
  basin: [
    'Catch Basin',
    'Drain Bell fork: manual Pulse reels in salvage and pushes wet bots 50% harder. Locks out Gutter Surge.',
  ],
  wing: ['Wasp Fleet', 'Evolution: Meter Wasp clips a second machine for half damage per volley.'],
  patch: ['Pit Stop', 'Restore 25 crew health immediately.'],
  flush: ['Tank Flush', 'Restore 40 litres of hose water immediately.'],
  voucher: ['Overtime Voucher', 'Bank 12 civic points for field works or repairs.'],
} as const;
export type FieldCard = keyof typeof KIT;
type Rank =
  | 'abrasion'
  | 'bumper'
  | 'kickturn'
  | 'echo'
  | 'rust'
  | 'rotor'
  | 'ring'
  | 'gate'
  | 'coil'
  | 'magnet';
type DropKind = 'xp' | 'magnet' | 'cache' | 'impeller';
export type Salvage = Point & { id: number; kind: DropKind; value: number; pulling: boolean };
type Target = Point & { hp: number };
export const SALVAGE_CAP = 128;
const combinations: Rank[] = ['rotor', 'ring', 'gate', 'coil', 'magnet'];
const ECHO_GATES = [
  { wave: 1, level: 2 },
  { wave: 4, level: 6 },
  { wave: 7, level: 8 },
];
const EVOLUTION_WAVE = 4;
const GLIDE_WAVES = [2, 4, 7];
const NO_CHOICES: readonly FieldCard[] = Object.freeze([]);
const OPENING_XP = 8;
const OPENING_DRAFT_GAP = 4.5;
const SUPPORT_PER_RANK = 0.12;
const WASP_RANGE = 4.5;
const WASP_INTERVAL = 1.65;
const BELL_INTERVAL = 3.1;
const BELL_ECHO_STRENGTH = 0.5;

export class FieldKit {
  drops: Salvage[] = [];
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
  };
  /** One optional Northbank salvage fitting per shift. */
  impeller: 'missing' | 'ground' | 'carried' | 'pump' | 'clutch' = 'missing';
  returnJet = false;
  breakaway = false;
  grinding = false;
  surge = false;
  basin = false;
  wing = false;
  xp = 0;
  level = 1;
  private unspent = 0;
  private offers: FieldCard[] = [];
  private drafting = false;
  rerolls = 1;
  time = 0;
  ringFlash = 0;
  ringRadius = 0;
  ringOrigin: Point = { x: 0, z: 0 };
  beams: (Point & { life: number })[] = [];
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
  constructor(seed: number) {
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
  private roll(avoid: readonly FieldCard[] = []) {
    const level = this.draftLevel;
    const pool: FieldCard[] = combinations.filter((k) => this.rank[k] < 3);
    const abrasionWave = ABRASION_WAVES[this.rank.abrasion];
    if (abrasionWave && this.wavesStarted >= abrasionWave) pool.push('abrasion');
    // Rank I keeps its third-pick introduction. Later ranks check both the
    // current wave and this queued pick's original KIT level.
    const rustGate = RUST_GATES[this.rank.rust];
    const rustReady = rustGate && this.wavesStarted >= rustGate.wave && level >= rustGate.level;
    const introduceRust = level === 4 && !this.rank.rust && !avoid.length;
    if (rustReady && !introduceRust) pool.push('rust');
    if (this.wavesStarted >= 2 && !this.returnJet) pool.push('returnJet');
    if (this.wavesStarted >= 2 && !this.breakaway) pool.push('breakaway');
    const recipes: FieldCard[] = [];
    if (this.wavesStarted >= EVOLUTION_WAVE) {
      if (!this.grinding && this.rank.rust && this.rank.abrasion) recipes.push('grinding');
      if (!this.surge && !this.basin && this.rank.ring === 3) {
        if (this.rank.gate) recipes.push('surge');
        if (this.rank.magnet) recipes.push('basin');
      }
      if (!this.wing && this.rank.rotor === 3 && this.rank.coil) recipes.push('wing');
    }
    // Check both the current island and this queued pick's original KIT level.
    // Preserve deferred hands, evolutions and odd-level supplies. If they fill
    // the hand, reserve Echo on the next fresh draft that has room instead.
    const unlocked = ECHO_GATES.filter((g) => this.wavesStarted >= g.wave && level >= g.level).length;
    const reserveSupply = level >= 3 && level % 2 === 1;
    const echoReady = this.rank.echo < unlocked;
    const offerEcho =
      echoReady &&
      !avoid.length &&
      recipes.length < (reserveSupply ? 2 : 3) &&
      (unlocked > this.echoOfferedAt || this.rank.echo !== this.echoOfferedRank);
    if (echoReady && !offerEcho && level >= 5) pool.push('echo');
    const kickturnWave = GLIDE_WAVES[this.rank.kickturn];
    if (kickturnWave && this.wavesStarted >= kickturnWave) pool.push('kickturn');
    const bumperWave = GLIDE_WAVES[this.rank.bumper];
    if (bumperWave && this.wavesStarted >= bumperWave) pool.push('bumper');
    const shuffled = pool
      .map((card) => ({ card, order: this.random() + (avoid.includes(card) ? 2 : 0) }))
      .sort((a, b) => a.order - b.order)
      .map((x) => x.card);
    // Always surface a newly assembled evolution; never bury it in a long roll.
    const options = [...recipes, ...shuffled];
    if (offerEcho) {
      options.splice(reserveSupply ? 1 : 2, 0, 'echo');
      this.echoOfferedAt = unlocked;
      this.echoOfferedRank = this.rank.echo;
    }
    if (introduceRust) options.splice(recipes.length, 0, 'rust');
    const spares: FieldCard[] = ['patch', 'flush', 'voucher'];
    if (recipes.length < 3 && reserveSupply) {
      // Give crews a regular chance to trade a permanent upgrade for immediate survival.
      const offset = ((level - 3) / 2) % spares.length;
      const bonus = spares
        .slice(offset)
        .concat(spares.slice(0, offset))
        .find((card) => !avoid.includes(card));
      if (bonus) {
        spares.splice(spares.indexOf(bonus), 1);
        options.splice(2, 0, bonus);
      }
    }
    if (avoid.length && options.length < 6) {
      const withheld = options.filter((k) => !recipes.includes(k) && avoid.includes(k));
      const fresh = [
        ...options.filter((k) => !withheld.includes(k)),
        ...spares.filter((k) => !avoid.includes(k)),
        ...withheld,
        ...spares.filter((k) => avoid.includes(k)),
      ];
      this.offers = fresh.slice(0, 3);
    } else this.offers = [...options, ...spares].slice(0, 3);
    // Reserve the first fresh offer of an advanced rank, but keep recipes,
    // the survival card and any newly surfaced Echo in the hand.
    if (rustReady && !avoid.length && this.rank.rust > this.rustOfferedRank) {
      if (!this.offers.includes('rust')) {
        const slot = this.offers.findLastIndex((card) => shuffled.includes(card) && card !== 'echo');
        if (slot !== -1) this.offers[slot] = 'rust';
      }
      if (this.offers.includes('rust')) this.rustOfferedRank = this.rank.rust;
    }
    // New crews should see an actual side tool on the first requisition.
    if (
      !avoid.length &&
      level === 2 &&
      !this.rank.ring &&
      !this.rank.rotor &&
      !this.offers.some((c) => c === 'ring' || c === 'rotor')
    ) {
      this.offers[1] = shuffled.find((c) => c === 'ring' || c === 'rotor')!;
    }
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
    if (card === 'surge') this.surge = true;
    else if (card === 'basin') this.basin = true;
    else if (card === 'wing') this.wing = true;
    else if (card === 'returnJet') this.returnJet = true;
    else if (card === 'breakaway') this.breakaway = true;
    else if (card === 'grinding') this.grinding = true;
    else if (card in this.rank) this.rank[card as Rank]++;
    this.unspent--;
    this.offers = [];
    this.closeDraft();
    return true;
  }
  drop(at: Point, reward: number) {
    this.defeats++;
    // Boss caches contain extra salvage and magnetize every loose pickup.
    const kind = reward >= 16 ? 'cache' : this.defeats % 17 === 0 ? 'magnet' : 'xp';
    const value = kind === 'cache' ? 12 : Math.max(1, Math.min(5, Math.round(reward / 2)));
    if (this.drops.length - Number(this.impeller === 'ground') >= SALVAGE_CAP) {
      // Preserve accumulated XP even under dense hordes; never overwrite a rare cache.
      let nearest = this.drops.find((coin) => coin.kind !== 'impeller')!,
        best = Infinity;
      for (const coin of this.drops) {
        if (coin.kind === 'impeller') continue;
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
    this.drops.push({ x: at.x, z: at.z, id: ++this.serial, kind, value, pulling: false });
  }
  dropImpeller(at: Point) {
    if (this.impeller !== 'missing') return false;
    this.impeller = 'ground';
    this.drops.push({ x: at.x, z: at.z, id: ++this.serial, kind: 'impeller', value: 0, pulling: false });
    return true;
  }
  clearDistrict() {
    if (this.impeller === 'ground') this.impeller = 'missing';
    this.drops.length = 0;
    this.endWave();
  }
  endWave() {
    this.closeDraft();
    this.beams.length = 0;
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
      if ((drop.x - p.x) ** 2 + (drop.z - p.z) ** 2 <= reach2) drop.pulling = true;
    }
  }
  // Shared by prep and combat; only tick advances automatic gear.
  pickup(dt: number, p: Point) {
    const reach = this.pickupReach;
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const coin = this.drops[i],
        dx = p.x - coin.x,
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
        for (const other of this.drops) other.pulling = true;
      this.drops[i] = this.drops[this.drops.length - 1];
      this.drops.pop();
    }
    this.bankDrafts();
  }
  tick<T extends Target>(
    dt: number,
    p: Point,
    enemies: readonly T[],
    hit: (target: T, strength: number) => void,
  ) {
    this.time += dt;
    this.pickup(dt, p);
    const phase = this.time * 2.35;
    this.drone.x = p.x + Math.cos(phase) * 0.84;
    this.drone.z = p.z + Math.sin(phase) * 0.84;
    for (let i = this.beams.length - 1; i >= 0; i--)
      if ((this.beams[i].life -= dt) <= 0) this.beams.splice(i, 1);
    this.ringFlash = Math.max(0, this.ringFlash - dt);
    const force = 1 + this.rank.gate * SUPPORT_PER_RANK,
      cycle = 1 / (1 + this.rank.coil * SUPPORT_PER_RANK);
    if (this.rank.rotor && (this.rotorClock -= dt) <= 0) {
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
        hit(best, (2 + 2 * this.rank.rotor) * force * (shot === 0 ? 1 : 0.5));
        primary ??= best;
        this.beams.push({ x: best.x, z: best.z, life: 0.17 });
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
