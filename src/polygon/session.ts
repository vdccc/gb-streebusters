import { prepareBoss } from './boss-setups';
import { Game, STEP } from '../game';
import type { Input } from '../model';
import { readPair, type NozzlePair } from '../nozzle-pair';
import { applyEdits, DEFAULT_RULES, RULE_DESCRIPTORS, type RuleEdit, type Rules } from '../rules';
import type { ActorId, TrialObserver } from './events';
import { Ledger } from './ledger';
import { SpawnSchedule, validateScenario, type SpawnSpec, type TrialSpec } from './scenario';
import { Tape, TapeCursor, type PlaybackTarget, type TapeAction, type TapeEntry } from './tape';

export type TrialEnd = 'defeat' | 'victory' | 'horizon' | 'clear' | 'encounter';
export interface SessionOptions {
  readonly record?: boolean;
  readonly observer?: () => TrialObserver;
  readonly policy?: (game: Game, action: Extract<TapeAction, { kind: 'policy' }>) => boolean;
  readonly warmup?: {
    readonly entries: readonly TapeEntry[];
    readonly ready: (game: Game) => boolean;
  };
}

function changeRules(game: Game, edits: readonly RuleEdit[]) {
  const previous = game.rules;
  const next = applyEdits(previous, edits);
  for (const { key } of edits) {
    if (RULE_DESCRIPTORS.find((d) => d.key === key)?.timing === 'reset')
      throw new RangeError(`${key}: reset required`);
  }
  game.setRules(next);
  const tree: Record<string, Record<string, Record<string, unknown>>> = previous;
  for (const { key, value } of edits) {
    const [family, id, field] = key.split('.');
    const before = tree[family][id][field];
    game.observe?.emit('edit', key, { kind: 'edit', key, before, after: value });
  }
  return true;
}

function validPair(pair: NozzlePair) {
  const parsed = readPair(pair);
  return (
    pair.slots.length === 2 &&
    pair.mutators.length === 2 &&
    parsed.active === pair.active &&
    parsed.slots.every((id, i) => id === pair.slots[i] && parsed.mutators[i] === pair.mutators[i])
  );
}

function createGame(spec: TrialSpec, rules: Rules, observer: TrialObserver) {
  const errors = validateScenario(spec, spec.terrain, rules);
  if (errors.length) throw new RangeError(errors.join('; '));
  const trial = spec.terminal !== 'campaign';
  if (!trial && spec.spawns.length) throw new RangeError('Campaign uses fleet arrivals');
  const game = new Game(spec.short, spec.seed, false, spec.route, spec.start, {
    trial,
    variationSeed: spec.variationSeed,
    rules,
    observer,
  });
  game.configureTrial(spec);
  return game;
}

function isBoss(s: SpawnSpec) {
  return s.kind === 'permit' || s.kind === 'fund' || s.kind === 'market';
}

/** A candidate owns all mutable state, including the observer and any unfinished spawn batch. */
class Run implements PlaybackTarget {
  readonly game: Game;
  readonly tape = new Tape();
  readonly ledger: Ledger;
  readonly schedule: SpawnSchedule;
  readonly spec: TrialSpec;
  readonly inspector: { actorId?: ActorId; event?: number } = {};
  pair: NozzlePair;
  reason?: TrialEnd;
  paused = true;
  speed: 1 | 0.25 = 1;
  accumulator = 0;
  cursor?: TapeCursor;
  private recording = false;
  private origin = 0;
  private batch: readonly SpawnSpec[] = [];
  private seat = 0;
  private bosses = 0;
  private preparing = true;
  private readonly liveFixtures = new Map<string, SpawnSpec>();
  private readonly pendingRespawns = new Map<string, { spec: SpawnSpec; due: number }>();
  respawns = 0;

  constructor(
    recipe: TrialSpec,
    private readonly options: SessionOptions,
  ) {
    const spec = (this.spec = structuredClone(recipe));
    const rules = applyEdits(DEFAULT_RULES, spec.edits);
    for (const s of spec.spawns) if (isBoss(s)) this.bosses += s.count;
    this.ledger = new Ledger(options.observer?.(), options.record);
    this.game = createGame(spec, rules, {
      record: (event) => {
        if (this.preparing) return;
        this.ledger.record(this.origin ? { ...event, tick: event.tick - this.origin } : event);
      },
    });
    this.pair = structuredClone(spec.pair);
    this.schedule = new SpawnSchedule(spec.spawns);
    this.prepare();
  }

  private prepare() {
    this.preparing = !!this.options.warmup || this.spec.fixture === 'F7';
    for (const [index, command] of this.spec.setup.entries()) {
      if (!this.action(command)) throw new Error(`setup[${index}]: ${command.kind} blocked`);
    }
    if (!this.admit()) throw new Error(`Tick 0: ${this.schedule.conflict?.reason}`);
    if (this.spec.fixture === 'F7') {
      prepareBoss(this.game, this.spec);
      this.origin = this.game.combatTick;
    }
    const warmup = this.options.warmup;
    if (warmup) {
      const cursor = new TapeCursor(warmup.entries);
      while (cursor.index < warmup.entries.length) cursor.advance(this);
      if (this.reason || !warmup.ready(this.game)) throw new Error('Warm-up missed requested state');
      this.origin = this.game.combatTick;
    }
    this.preparing = false;
    if (this.spec.fixture === 'F7') {
      const { receiver, observe, wave } = this.game;
      if (receiver)
        observe?.emit(
          'receiver',
          receiver.active?.id ?? 'receiver',
          { kind: 'phase', phase: receiver.phase, wave },
          'receiver',
        );
      for (const actor of this.game.enemies)
        observe?.emit(actor.kind, actor.id, {
          kind: 'spawn',
          role: actor.kind,
          opportunity: actor.fixture?.id ?? String(actor.id),
          cost: 0,
        });
    }
    this.recording = this.options.record !== false;
    this.game.events.length = 0;
    this.paused = true;
  }

  get phase() {
    return this.game.phase;
  }
  get combatTick() {
    return this.game.combatTick - this.origin;
  }

  private due() {
    if (this.phase !== 'combat') return false;
    if (this.seat < this.batch.length || !this.schedule.pending) return true;
    const batch = this.schedule.due(this.combatTick, this.game);
    if (!batch.ok) {
      this.paused = true;
      this.accumulator = 0;
      this.game.observe?.emit('spawn', batch.id, {
        kind: 'action',
        result: 'rejected',
        reason: batch.reason,
      });
      return false;
    }
    this.batch = batch.spawns;
    this.seat = 0;
    return true;
  }

  private admit() {
    if (this.phase !== 'combat') return true;
    if (!this.due()) return false;
    while (this.seat < this.batch.length) {
      if (!this.action({ kind: 'spawn', id: this.batch[this.seat].id })) return false;
    }
    return true;
  }

  private equip(pair: NozzlePair) {
    if (!validPair(pair) || this.game.survivors.choices.length) return false;
    this.game.equip(pair);
    this.pair = structuredClone(pair);
    return true;
  }

  private execute(command: TapeAction): boolean {
    const game = this.game;
    switch (command.kind) {
      case 'pause':
      case 'resume':
        if (!this.cursor) {
          this.paused = command.kind === 'pause';
          this.accumulator = 0;
        }
        if (!this.paused) this.schedule.resume();
        return true;
      case 'swap':
        return command.slot !== this.pair.active && this.equip({ ...this.pair, active: command.slot });
      case 'equipment':
        return this.phase === 'prep' && this.equip(command.pair);
      case 'upgrade':
        return game.buyUpgrade(command.upgrade);
      case 'openDraft':
        return game.openFieldDraft();
      case 'later':
        return game.closeFieldDraft();
      case 'choose':
        return game.chooseFieldCard(command.card);
      case 'reroll':
        return game.survivors.reroll();
      case 'purchase':
        if (command.item === 'bottle') return game.buyEmergencyTank();
        if (this.phase !== 'prep' || game.survivors.choices.length) return false;
        game.select(command.item);
        return true;
      case 'place': {
        const previous = game.build;
        if (previous !== command.build) game.select(command.build);
        if (game.build === command.build && game.place(command.at, false)) return true;
        game.build = previous;
        return false;
      }
      case 'repair':
        return command.target === 'mech' ? game.repairMech() : game.repairProperties(command.target);
      case 'interact': {
        const interaction = game.interaction;
        if (interaction?.kind !== command.interaction || game.survivors.choices.length) return false;
        const points = game.points;
        return game.interact() || points !== game.points;
      }
      case 'bottle':
        return game.useEmergencyTank();
      case 'spawn': {
        if (!this.due() || this.batch[this.seat]?.id !== command.id) return false;
        const spec = this.batch[this.seat++];
        game.arrival(spec);
        if (this.respawnsFixture(spec)) this.liveFixtures.set(spec.id, spec);
        if (isBoss(spec)) this.bosses--;
        return true;
      }
      case 'policy':
        if (command.command === 'pump' || command.command === 'clutch')
          return game.fitImpeller(command.command);
        return this.options.policy?.(game, command) ?? false;
      case 'edit':
        return changeRules(game, command.edits);
      case 'skip':
        if (this.phase !== 'prep' || game.survivors.choices.length) return false;
        game.skip();
        return true;
    }
  }

  private respawnsFixture(spec: SpawnSpec) {
    return Boolean(this.spec.respawn && spec.controller === 'dummy' && spec.variant === 'normal');
  }

  /** Respawn dead practice dummies at their original seats without touching the run. */
  private reapRespawns() {
    const delay = this.spec.respawn;
    if (!delay || this.preparing || this.game.phase !== 'combat') return;
    const alive = new Set<string>();
    for (const unit of this.game.enemies) {
      if (unit.hp > 0 && unit.fixture) alive.add(unit.fixture.id);
    }
    for (const [id, spec] of this.liveFixtures) {
      if (alive.has(id)) continue;
      this.liveFixtures.delete(id);
      this.pendingRespawns.set(id, { spec, due: this.combatTick + delay });
    }
    for (const [id, entry] of [...this.pendingRespawns]) {
      if (this.combatTick < entry.due) continue;
      try {
        this.game.arrival(entry.spec);
        this.liveFixtures.set(id, entry.spec);
        this.pendingRespawns.delete(id);
        this.respawns++;
      } catch {
        entry.due = this.combatTick + 1;
      }
    }
  }

  action(command: TapeAction) {
    if (this.reason) return false;
    const phase = this.phase;
    const combatTick = this.combatTick;
    if (!this.execute(command)) return false;
    if (this.recording) this.tape.action({ phase, combatTick }, command);
    return true;
  }

  private outcome(): TrialEnd | undefined {
    const { terminal, horizon, encounter } = this.spec;
    if (this.phase === 'defeat') return 'defeat';
    if (this.phase === 'eviction') return terminal === 'encounter' ? 'encounter' : 'victory';
    if (this.preparing) return;
    if (this.phase === 'combat') {
      if (terminal === 'clear' && !this.schedule.pending && this.game.cleared) return 'clear';
      if (terminal === 'encounter' && !encounter && !this.bosses) {
        const alive = this.game.enemies.some((u) => u.fixture && isBoss(u.fixture) && u.hp > 0);
        if (!alive) return 'encounter';
      }
    }
    if (this.combatTick >= horizon) return 'horizon';
  }

  get blocked() {
    return !!(
      this.reason ||
      this.schedule.conflict ||
      this.game.survivors.choices.length ||
      (this.phase !== 'prep' && this.phase !== 'combat')
    );
  }

  /** Replay must supply every scheduled admission explicitly before its step. */
  step(input: Input) {
    if (this.blocked) return false;
    if (!this.preparing && this.phase === 'combat' && (!this.due() || this.seat < this.batch.length))
      return false;
    if (this.recording) this.tape.step(this, input);
    this.game.step(STEP, input);
    this.reapRespawns();
    this.reason = this.outcome();
    if (this.reason) this.paused = true;
    return true;
  }

  advance(input: Input) {
    if (this.cursor) return !this.reason && this.cursor.advance(this);
    return !this.blocked && this.admit() && this.step(input);
  }
}

/** Explicit advance is one single-step, including when paused. Only play consumes display time. */
export class TrialSession {
  private run: Run;

  constructor(
    spec: TrialSpec,
    private readonly options: SessionOptions = {},
  ) {
    this.run = new Run(spec, options);
  }

  get game() {
    return this.run.game;
  }
  get spec() {
    return this.run.spec;
  }
  get pair() {
    return this.run.pair;
  }
  get ledger() {
    return this.run.ledger;
  }
  get tape() {
    return this.run.tape;
  }
  get inspector() {
    return this.run.inspector;
  }
  get paused() {
    return this.run.paused;
  }
  get reason() {
    return this.run.reason;
  }
  get preRoll() {
    return this.options.warmup?.entries ?? [];
  }
  get combatTick() {
    return this.run.combatTick;
  }
  get conflict() {
    return this.run.schedule.conflict;
  }
  get cursor() {
    return this.run.cursor?.index;
  }
  get respawns() {
    return this.run.respawns;
  }
  get speed() {
    return this.run.speed;
  }
  set speed(value: 1 | 0.25) {
    this.run.speed = value;
  }

  reset(spec = this.spec) {
    this.run = new Run(spec, this.options);
  }

  replay(entries: readonly TapeEntry[]) {
    this.reset();
    this.run.cursor = new TapeCursor(structuredClone(entries));
  }

  takeover() {
    this.run.cursor = undefined;
  }

  /** Apply a new fitting or mutator to the running session without resetting it. */
  liveEquip(pair: NozzlePair) {
    if (this.run.cursor || !validPair(pair) || this.game.survivors.choices.length) return false;
    this.game.equip(pair);
    this.run.pair = structuredClone(pair);
    return true;
  }

  action(command: TapeAction) {
    if (!this.run.cursor) return this.run.action(command);
    if (command.kind !== 'pause' && command.kind !== 'resume') return false;
    this.run.paused = command.kind === 'pause';
    this.run.accumulator = 0;
    return true;
  }

  advance(input: Input) {
    return this.run.advance(input);
  }

  play(seconds: number, input: () => Input) {
    const run = this.run;
    if (run.paused || !Number.isFinite(seconds) || seconds <= 0) return 0;
    run.accumulator += seconds * run.speed;
    let steps = 0;
    while (!run.paused && run.accumulator >= STEP - 1e-12) {
      run.accumulator -= STEP;
      if ((!run.cursor && run.blocked) || !run.advance(input())) {
        run.paused = true;
        break;
      }
      steps++;
    }
    if (run.paused || run.blocked) run.accumulator = 0;
    return steps;
  }
}
