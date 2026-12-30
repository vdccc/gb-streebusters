import type { ActorId, TrialEvent, TrialObserver } from './events';
import { Ledger } from './ledger';
import type { TrialEnd, TrialSession } from './session';

type Hit = Extract<TrialEvent, { kind: 'impact' }>;
type Resource = Extract<TrialEvent, { kind: 'resource' }>;
const second = 60;
const opening = second * 3;
function divide(n: number, d: number) {
  return d > 0 ? n / d : null;
}
function dictionary<T>(): Record<string, T> {
  return Object.create(null);
}
function add(table: Record<string, number>, key: string, value = 1) {
  table[key] = (table[key] ?? 0) + value;
}
function snapshot<T, U>(table: Record<string, T>, project: (value: T) => U) {
  const result = dictionary<U>();
  for (const key in table) result[key] = project(table[key]);
  return result;
}
function fail(event: TrialEvent, message: string): never {
  throw new Error(`Trial event ${event.seq} at tick ${event.tick}: ${message}`);
}

/** Each bucket is advanced before admitting damage at the next tick. A long
 * silence can only reduce the sum, so never walk more than one revolution. */
class Window {
  private readonly ring = new Float64Array(second);
  private cursor = 0;
  private sum = 0;
  private best = 0;
  private start = 0;
  advance(tick: number) {
    if (tick <= this.cursor) return;
    const end = Math.max(second, this.cursor + 1);
    if (tick >= end && this.sum > this.best + 1e-10) {
      this.best = this.sum;
      this.start = end - second;
    }
    if (tick - this.cursor >= second) {
      this.sum = 0;
      this.ring.fill(0);
      this.cursor = tick;
      return;
    }
    while (this.cursor < tick) {
      const index = ++this.cursor % second;
      this.sum -= this.ring[index];
      this.ring[index] = 0;
    }
  }
  hit(tick: number, amount: number) {
    this.advance(tick);
    this.sum += amount;
    this.ring[tick % second] += amount;
  }
  read(ticks: number) {
    // Do not advance to the next tick: its slot still belongs to this window.
    this.advance(ticks - 1);
    const complete = ticks >= second;
    const latest = this.sum > this.best + 1e-10;
    return {
      rollingDps: complete ? Math.max(0, this.sum) : null,
      peakDps: complete ? (latest ? this.sum : this.best) : null,
      peakStart: complete ? (latest ? ticks - second : this.start) : null,
    };
  }
}

class Damage {
  private readonly window = new Window();
  private early = 0;
  private readonly totals = {
    attempted: 0,
    mitigated: 0,
    absorbed: 0,
    effective: 0,
    overkill: 0,
    kills: 0,
    hits: 0,
    firstHit: null as number | null,
    firstKill: null as number | null,
  };
  waterSpent = 0;
  record(e: Hit) {
    const t = this.totals;
    t.attempted += e.attempted;
    t.mitigated += e.mitigated;
    t.absorbed += e.absorbed;
    t.overkill += e.overkill;
    if (!e.effective) return;
    t.hits++;
    t.firstHit ??= e.tick;
    if (e.killed) {
      t.kills++;
      t.firstKill ??= e.tick;
    }
    t.effective += e.effective;
    this.window.hit(e.tick, e.effective);
    if (e.tick < opening) this.early += e.effective;
  }
  read(ticks: number) {
    const t = this.totals;
    return {
      ...t,
      raw: t.attempted - t.mitigated,
      waterSpent: this.waterSpent,
      hpPerLiter: divide(t.effective, this.waterSpent),
      ...this.window.read(ticks),
      openingDps: ticks >= opening ? this.early / 3 : null,
      sustainedDps: divide(t.effective * second, ticks),
    };
  }
}
export interface DamageStats {
  attempted: number;
  mitigated: number;
  raw: number;
  absorbed: number;
  effective: number;
  overkill: number;
  kills: number;
  hits: number;
  firstHit: number | null;
  firstKill: number | null;
  waterSpent: number;
  hpPerLiter: number | null;
  rollingDps: number | null;
  peakDps: number | null;
  peakStart: number | null;
  openingDps: number | null;
  sustainedDps: number | null;
}

/** Cart transfers produce two mutations in order, sometimes separated by an
 * action event. G18 can instead debit the tank without parking anything. */
class Water {
  private opening?: number;
  private tank?: number;
  private cart = 0;
  private debit?: Resource;
  private release?: Resource;
  private inflow = 0;
  private lost = 0;
  private overflow = 0;
  private parked = 0;
  private reclaimed = 0;
  private spent = 0;
  private readonly received = dictionary<number>();
  record(e: Resource) {
    const delta = e.after - e.before;
    this.overflow += e.overflow ?? 0;
    if (e.resource === 'cart') return this.transfer(e, delta);
    this.opening ??= e.before;
    if (this.tank !== undefined && Math.abs(e.before - this.tank) > 1e-7) fail(e, 'water discontinuity');
    this.tank = e.after;
    if (delta < 0) {
      this.debit = e;
      this.spent -= delta;
      return -delta;
    }
    const release = this.release;
    if (release && release.tick === e.tick && release.source === e.source) {
      if (delta > release.before - release.after + 1e-7) fail(e, 'cart reclaim exceeds stock');
      this.reclaimed += delta;
      this.lost -= delta;
      this.release = undefined;
    } else {
      add(this.received, e.source, delta);
      this.inflow += delta;
    }
    return 0;
  }
  private transfer(e: Resource, delta: number) {
    if (Math.abs(e.before - this.cart) > 1e-7) fail(e, 'cart discontinuity');
    this.cart = e.after;
    if (delta <= 0) {
      this.release = e;
      this.lost -= delta;
      return 0;
    }
    const debit = this.debit;
    if (
      !debit ||
      debit.tick !== e.tick ||
      debit.source !== e.source ||
      Math.abs(debit.before - debit.after - delta) > 1e-7
    )
      fail(e, 'unfunded cart transfer');
    this.debit = undefined;
    this.spent -= delta;
    this.parked += delta;
    return -delta;
  }
  read(closing = this.tank, seq = -1) {
    const { cart, inflow, spent, lost, overflow, parked, reclaimed } = this;
    const initial = this.opening ?? closing;
    if (
      initial !== undefined &&
      closing !== undefined &&
      Math.abs(initial + inflow - spent - lost - closing - cart) > 1e-7
    )
      throw new Error(`Trial water imbalance after event ${seq}`);
    return {
      opening: initial ?? null,
      closing: closing ?? null,
      cart,
      inflow,
      spent,
      lost,
      overflow,
      parked,
      reclaimed,
      received: { ...this.received },
    };
  }
}

/** Union half-open duration intervals in event order, clipping the last tail
 * at death or the actual cutoff, never at the padded horizon. */
class Duration {
  private end = 0;
  private ticks = 0;
  extend(tick: number, length: number) {
    const end = tick + length;
    this.ticks += Math.max(0, end - Math.max(this.end, tick));
    this.end = Math.max(this.end, end);
  }
  intersect(tick: number, other: Duration, overlap: Duration) {
    const end = Math.min(this.end, other.end);
    if (end > tick) overlap.extend(tick, end - tick);
  }
  read(ticks: number) {
    return Math.max(0, this.ticks - Math.max(0, this.end - ticks));
  }
}
class Times {
  private readonly spans = dictionary<Record<string, Duration>>();
  private readonly deaths = dictionary<number>();
  private readonly displacement = dictionary<number>();
  private readonly counts = dictionary<number>();
  private readonly enablers = dictionary<number>();
  end(e: Hit) {
    this.deaths[e.targetId] = e.tick + 1;
  }
  record(e: Extract<TrialEvent, { kind: 'status' }>) {
    const actor = (this.spans[e.targetId] ??= dictionary());
    const extend = (status: string) => (actor[status] ??= new Duration()).extend(e.tick, e.duration);
    extend(e.status);
    if (e.status === 'slow' || e.status === 'stun' || e.status === 'root') extend('impaired');
    if (e.distance !== undefined) add(this.displacement, String(e.targetId), e.distance);
    if (e.enabler !== undefined) add(this.enablers, String(e.enabler));
    add(this.counts, e.status);
  }
  read(ticks: number) {
    const durations = dictionary<number>();
    const victims = dictionary<Record<string, number>>();
    for (const key in this.spans) {
      const end = Math.min(ticks, this.deaths[key] ?? ticks);
      const times = (victims[key] = snapshot(this.spans[key], (d) => d.read(end)));
      for (const id in times) add(durations, id, times[id]);
    }
    return {
      durations,
      victims,
      counts: { ...this.counts },
      displacement: { ...this.displacement },
      enablers: { ...this.enablers },
    };
  }
}

class Uses {
  private readonly actions = dictionary<number>();
  private readonly rejections = dictionary<number>();
  private readonly intervals = dictionary<Duration>();
  private readonly intents = dictionary<number>();
  private readonly useful = new Duration();
  private readonly effects = dictionary<number>();
  private readonly events = dictionary<number>();
  private lastReady: number | null = null;
  private cooling = false;
  record(e: TrialEvent) {
    switch (e.kind) {
      case 'action':
        add(this.actions, e.result);
        if (e.result === 'rejected') add(this.rejections, e.reason ?? 'unknown');
        if (e.result === 'ready') this.lastReady = e.tick;
        break;
      case 'intent':
        add(this.intents, e.state);
        break;
      case 'status':
        (this.intervals[e.status] ??= new Duration()).extend(e.tick, e.duration);
        add(this.events, e.status);
        if (e.status === 'cooldown') this.cooling = true;
        if (e.status === 'ready-idle' || e.status === 'unaffordable' || e.status === 'no-target') {
          if (this.cooling || this.lastReady === null) this.lastReady = e.tick;
          this.cooling = false;
        }
        if (e.status === 'active' || e.status === 'eligible') {
          const { active, eligible } = this.intervals;
          if (active && eligible) active.intersect(e.tick, eligible, this.useful);
        }
        break;
      case 'impact':
        if (e.effective > 0) {
          add(this.effects, e.pool, e.effective);
          add(this.events, `hit:${e.pool}`);
        }
        break;
    }
  }
  read(ticks: number) {
    const durations = snapshot(this.intervals, (span) => span.read(ticks));
    return {
      actions: { ...this.actions },
      rejections: { ...this.rejections },
      intents: { ...this.intents },
      lastReady: this.lastReady,
      durations,
      events: { ...this.events },
      effects: { ...this.effects },
      uptime: divide(this.useful.read(ticks), durations.eligible ?? 0),
    };
  }
}

interface Activation<T> {
  source: string;
  owner: ActorId;
  root: number;
  parent: number | null;
  tick: number;
  slot: number | null;
  rank: number | null;
  targets: T;
  effective: number;
  hits: number;
  waterSpent: number;
  cost: number;
  accepted: boolean;
  cancelled: boolean;
}
function activation(e: TrialEvent): Activation<Set<ActorId>> {
  return {
    source: e.source,
    owner: e.owner,
    root: e.root,
    parent: e.parent,
    tick: e.tick,
    slot: e.slot ?? null,
    rank: e.rank ?? null,
    targets: new Set<ActorId>(),
    effective: 0,
    hits: 0,
    waterSpent: 0,
    cost: 0,
    accepted: false,
    cancelled: false,
  };
}
class Activity {
  private readonly uses = dictionary<Uses>();
  private readonly casts = dictionary<Activation<Set<ActorId>>>();
  private lastDebit?: Activation<Set<ActorId>>;
  private readonly roots = dictionary<number>();
  private readonly actors = dictionary<{
    role: string;
    opportunity: string;
    start: number;
    end?: number;
    contact?: number;
    strike?: number;
    tells: number;
    commits: number;
    strikes: number;
    damage: Counts;
  }>();
  private readonly delivered = new Set<string>();
  private readonly paid = new Set<string>();
  private spend = 0;
  private readonly offers = dictionary<number>();
  private readonly choices = dictionary<number>();
  record(e: TrialEvent) {
    (this.uses[e.source] ??= new Uses()).record(e);
    switch (e.kind) {
      case 'action': {
        const cast = (this.casts[e.activation] ??= activation(e));
        cast.accepted ||= e.result === 'accepted' || e.result === 'proc';
        cast.cancelled ||= e.result === 'cancelled';
        cast.cost = e.cost ?? cast.cost;
        return;
      }
      case 'decision':
        for (const option of e.options ?? []) add(this.offers, option);
        add(this.choices, e.choice);
        return;
      case 'spawn':
      case 'arrival':
        return this.arrival(e);
    }

    const actor = this.actors[e.targetId];
    if (actor && e.kind === 'status' && e.status === 'contact') actor.contact ??= e.tick;
    if (actor && e.kind === 'death' && e.pool === 'unit') actor.end = e.tick + 1;
    const attacker = this.actors[e.actorId];
    if (!attacker) return;
    if (e.kind === 'intent') {
      if (e.state === 'warn') attacker.tells++;
      if (e.state === 'commit') attacker.commits++;
      return;
    }

    if (e.kind !== 'impact' || !e.effective) return;
    add(attacker.damage, e.pool, e.effective);
    attacker.strikes++;
    if (e.pool === 'property') attacker.strike ??= e.tick;
  }
  private arrival(e: Extract<TrialEvent, { kind: 'spawn' | 'arrival' }>) {
    if (e.cost && !this.paid.has(e.opportunity)) {
      this.paid.add(e.opportunity);
      this.spend += e.cost;
    }
    if (e.kind !== 'spawn') return;
    this.delivered.add(e.opportunity);
    this.actors[e.targetId] = {
      role: e.role,
      opportunity: e.opportunity,
      start: e.tick,
      tells: 0,
      commits: 0,
      strikes: 0,
      damage: dictionary(),
    };
  }
  hit(e: Hit) {
    add(this.roots, String(e.root), e.effective);
    const cast = (this.casts[e.activation] ??= activation(e));
    cast.targets.add(e.targetId);
    cast.effective += e.effective;
    if (e.effective) cast.hits++;
  }
  spendWater(e: Resource, amount: number) {
    if (!amount) return;
    if (amount < 0 && this.lastDebit) {
      this.lastDebit.waterSpent += amount;
      this.lastDebit = undefined;
      return;
    }
    this.lastDebit = this.casts[e.activation] ??= activation(e);
    this.lastDebit.waterSpent += amount;
  }
  read(ticks: number) {
    const abilities = snapshot(this.uses, (u) => u.read(ticks));
    const activations = snapshot(this.casts, (c) => ({ ...c, targets: Array.from(c.targets) }));
    const threats = snapshot(this.actors, (a) => ({
      role: a.role,
      opportunity: a.opportunity,
      spawn: a.start,
      aliveTicks: (a.end ?? ticks) - a.start,
      contact: a.contact ?? null,
      strike: a.strike ?? null,
      delay: a.contact !== undefined && a.strike !== undefined ? a.strike - a.contact : null,
      tells: a.tells,
      commits: a.commits,
      hits: a.strikes,
      damage: { ...a.damage },
    }));
    return {
      abilities,
      activations,
      roots: { ...this.roots },
      threats,
      paidSpend: this.spend,
      bodies: Object.keys(threats).length,
      opportunities: this.delivered.size,
      offers: { ...this.offers },
      choices: { ...this.choices },
    };
  }
}

interface Exposure {
  pad: ActorId;
  start: number;
  usefulTicks: number;
  hpLost: number;
}
class ReceiverStats {
  private readonly openings: Exposure[] = [];
  private current?: Exposure;
  private lastUseful = -1;
  private failed = 0;
  private phase: string | null = null;
  record(e: TrialEvent) {
    if (e.kind === 'phase') {
      this.phase = e.phase;
      if (e.phase === 'bypass') this.failed++;
      this.current = undefined;
      if (e.phase === 'exposed') {
        this.current = { pad: e.targetId, start: e.tick, usefulTicks: 0, hpLost: 0 };
        this.openings.push(this.current);
      }
    }
    if (e.kind !== 'impact' || e.pool !== 'coupling' || !e.effective || !this.current) return;
    this.current.pad = e.poolId;
    this.current.hpLost += e.effective;
    if (e.tick !== this.lastUseful) this.current.usefulTicks++;
    this.lastUseful = e.tick;
  }
  read() {
    return {
      phase: this.phase,
      failedRedirects: this.failed,
      openings: this.openings.map((o) => ({ ...o })),
    };
  }
}

function damage(table: Record<string, Damage>, key: ActorId) {
  return (table[key] ??= new Damage());
}

/** Feed through Ledger for sequence and per-impact balance validation. */
export class Metrics implements TrialObserver {
  private readonly total = new Damage();
  private readonly sources = dictionary<Damage>();
  private readonly targets = dictionary<Damage>();
  private readonly pools = dictionary<Damage>();
  private readonly owners = dictionary<Damage>();
  private readonly incoming = dictionary<Damage>();
  private readonly blocked = dictionary<number>();
  private readonly water = new Water();
  private readonly statuses = new Times();
  private readonly activity = new Activity();
  private readonly boss = new ReceiverStats();
  private readonly gains = dictionary<number>();
  private readonly costs = dictionary<number>();
  private firstBreach: number | null = null;
  private lastEvent = -1;
  private edits = 0;

  record(e: TrialEvent) {
    this.lastEvent = e.seq;
    this.activity.record(e);
    this.boss.record(e);
    switch (e.kind) {
      case 'impact':
        this.hit(e);
        break;
      case 'resource':
        this.resource(e);
        break;
      case 'status':
        this.statuses.record(e);
        break;
      case 'edit':
        this.edits++;
        break;
    }
  }
  private hit(e: Hit) {
    damage(this.pools, `${e.pool}:${e.poolId}`).record(e);
    if (e.reason) add(this.blocked, e.reason);
    if (e.pool === 'property' && e.effective) this.firstBreach ??= e.tick;
    if (e.pool !== 'unit' && e.pool !== 'coupling' && e.pool !== 'yokaiPart') {
      damage(this.incoming, e.pool).record(e);
      return;
    }
    if (e.killed) this.statuses.end(e);
    this.total.record(e);
    this.activity.hit(e);
    damage(this.sources, e.source).record(e);
    damage(this.owners, e.owner).record(e);
    damage(this.targets, e.targetId).record(e);
  }
  private resource(e: Resource) {
    if (e.resource === 'water' || e.resource === 'cart') {
      const cost = this.water.record(e);
      this.total.waterSpent += cost;
      damage(this.sources, e.source).waterSpent += cost;
      this.activity.spendWater(e, cost);
      return;
    }
    const delta = e.after - e.before;
    add(delta > 0 ? this.gains : this.costs, e.resource, Math.abs(delta));
  }
  read(elapsedTicks: number, denominatorTicks = elapsedTicks, closingWater?: number) {
    const stats = (d: Damage) => d.read(denominatorTicks);
    const incoming = snapshot(this.incoming, stats);
    return {
      ...stats(this.total),
      elapsedTicks,
      denominatorTicks,
      sources: snapshot(this.sources, stats),
      targets: snapshot(this.targets, stats),
      pools: snapshot(this.pools, stats),
      owners: snapshot(this.owners, stats),
      incoming,
      blocked: { ...this.blocked },
      water: this.water.read(closingWater, this.lastEvent),
      cpSpent: this.costs.cp ?? 0,
      gains: { ...this.gains },
      costs: { ...this.costs },
      propertyLoss: incoming.property?.effective ?? 0,
      firstBreach: this.firstBreach,
      edits: this.edits,
      statuses: this.statuses.read(elapsedTicks),
      ...this.activity.read(elapsedTicks),
      ...this.boss.read(),
    };
  }
  summary(session: TrialSession): TrialMetrics {
    const { game, reason, spec, combatTick } = session;
    const ticks = reason && spec.terminal === 'horizon' ? spec.horizon : combatTick;
    let propertiesStanding = 0,
      propertyHp = 0;
    for (const lot of game.map.objectives)
      if (lot.hp > 0) {
        propertiesStanding++;
        propertyHp += lot.hp;
      }
    const result = this.read(combatTick, ticks, game.player.water);
    const priority = spec.spawns[0]?.id;
    const key = Object.keys(result.threats).find((id) => result.threats[id].opportunity === priority);
    return {
      ...result,
      reason: reason ?? null,
      propertiesStanding,
      propertyHp,
      mechHp: game.player.hp,
      wave: game.wave,
      points: game.points,
      reserves: game.emergencyTanks,
      priorityKill: key ? (result.targets[key]?.firstKill ?? null) : null,
      unresolved: game.enemies.filter((u) => u.hp > 0).map((u) => u.id),
      clearTick:
        reason === 'victory' || reason === 'clear' || reason === 'encounter' ? combatTick : null,
    };
  }
}

type Counts = Record<string, number>;
type Groups = Record<string, DamageStats>;
export interface TrialMetrics extends DamageStats {
  elapsedTicks: number;
  denominatorTicks: number;
  sources: Groups;
  pools: Groups;
  targets: Groups;
  owners: Groups;
  incoming: Groups;
  blocked: Counts;
  water: {
    opening: number | null;
    closing: number | null;
    cart: number;
    inflow: number;
    spent: number;
    lost: number;
    overflow: number;
    parked: number;
    reclaimed: number;
    received: Counts;
  };
  cpSpent: number;
  gains: Counts;
  costs: Counts;
  propertyLoss: number;
  firstBreach: number | null;
  edits: number;
  statuses: {
    durations: Counts;
    victims: Record<string, Counts>;
    counts: Counts;
    displacement: Counts;
    enablers: Counts;
  };
  abilities: Record<
    string,
    {
      actions: Counts;
      events: Counts;
      effects: Counts;
      rejections: Counts;
      intents: Counts;
      durations: Counts;
      uptime: number | null;
      lastReady: number | null;
    }
  >;
  activations: Record<string, Activation<ActorId[]>>;
  roots: Counts;
  threats: Record<
    string,
    {
      role: string;
      opportunity: string;
      spawn: number;
      aliveTicks: number;
      contact: number | null;
      strike: number | null;
      delay: number | null;
      tells: number;
      commits: number;
      hits: number;
      damage: Counts;
    }
  >;
  paidSpend: number;
  bodies: number;
  opportunities: number;
  offers: Counts;
  choices: Counts;
  phase: string | null;
  failedRedirects: number;
  openings: Exposure[];
  reason: TrialEnd | null;
  propertiesStanding: number;
  propertyHp: number;
  mechHp: number;
  wave: number;
  points: number;
  reserves: number;
  priorityKill: number | null;
  unresolved: ActorId[];
  clearTick: number | null;
}

/** Aligned prefix for a pinned arm. Do not count impacts due on the next step. */
export function measure(events: readonly TrialEvent[], elapsedTicks: number) {
  const collector = new Metrics();
  const ledger = new Ledger(collector, false);
  for (const event of events) {
    if (event.tick >= elapsedTicks) break;
    ledger.record(event);
  }
  return collector.read(elapsedTicks);
}

const live = new WeakMap<Ledger, { cursor: number; collector: Metrics }>();
/** Each reset or replay replaces the ledger, and with it the incremental meter. */
export function metrics(session: TrialSession): TrialMetrics {
  const { ledger } = session;
  let state = live.get(ledger);
  if (!state) {
    state = { cursor: 0, collector: new Metrics() };
    live.set(ledger, state);
  }
  const events = ledger.events;
  while (state.cursor < events.length) state.collector.record(events[state.cursor++]);
  return state.collector.summary(session);
}
