import type { Game } from '../game';
import { cellAt, Flow } from '../grid';
import type { Input, Point } from '../model';
import type { NozzlePair } from '../nozzle-pair';
import { SWEEP_REACH, STRAIGHT_REACH } from '../spider-crane';
import { streamSeed } from './random';
import type { TrialSession } from './session';

export interface Participant {
  label: string;
  input: 'touch' | 'mouse';
  experience: 'new' | 'returning';
  short: boolean;
  reduced: boolean;
}

/** A sealed roster can be randomized before testing. First recognition is between participants. */
export function humanQueue(people: readonly Participant[], seed: number, recognition = false) {
  const labels = new Set<string>();
  const strata = new Map<string, number>();
  const shuffled = people
    .map((person) => {
      const label = person.label.trim();
      if (!label || labels.has(label)) throw new Error('Empty or repeated participant label');
      labels.add(label);
      return { person: { ...person, label }, rank: streamSeed(seed, 'policy', `order:${label}`) };
    })
    .sort((a, b) => a.rank - b.rank);
  return shuffled.map(({ person }) => {
    const group = [person.input, person.experience, person.short, person.reduced].join(':');
    const serial = strata.get(group) ?? streamSeed(seed, 'policy', group) & 1;
    strata.set(group, serial + 1);
    const order: 'A' | 'B' | 'AB' | 'BA' = recognition
      ? serial % 2
        ? 'B'
        : 'A'
      : serial % 2
        ? 'BA'
        : 'AB';
    return { person, order, practiceSeed: streamSeed(seed, 'policy', `practice:${person.label}`) };
  });
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
function closest<T extends Point>(items: readonly T[], from: Point, usable: (item: T) => boolean) {
  let best: T | undefined;
  let range = Infinity;
  for (const item of items) {
    if (!usable(item)) continue;
    const d = distance(from, item);
    if (d < range) {
      best = item;
      range = d;
    }
  }
  return best;
}

function pickTarget(game: Game) {
  if (game.receiver) return game.receiver.active;
  if (game.yokai) return closest(game.yokai.targets, game.player, (p) => p.hp > 0);
  let target;
  let range = Infinity;
  for (const enemy of game.enemies) {
    if (enemy.hp <= 0) continue;
    const d = distance(game.player, enemy);
    if (d < range || (d === range && target && enemy.id < target.id)) {
      target = enemy;
      range = d;
    }
  }
  return target;
}

function craneGoal(game: Game) {
  const boss = game.receiver!;
  const p = game.player;
  const dx = p.x - boss.x;
  const dz = p.z - boss.z;
  const gap = Math.hypot(dx, dz) || 1;
  if (boss.phase === 'straightWarn' || boss.phase === 'straightStrike') {
    const along = dx * boss.heading.x + dz * boss.heading.z;
    const lateral = dx * boss.heading.z - dz * boss.heading.x;
    if (along > 0 && along < STRAIGHT_REACH && Math.abs(lateral) < 2.5) {
      const side = lateral >= 0 ? 1 : -1;
      return {
        x: p.x + boss.heading.z * side * 3,
        z: p.z - boss.heading.x * side * 3,
      };
    }
    return undefined;
  }
  if (boss.phase === 'sweepWarn' || boss.phase === 'sweepStrike') {
    if (gap < SWEEP_REACH + 2) {
      return {
        x: boss.x + (dx / gap) * (SWEEP_REACH + 2.5),
        z: boss.z + (dz / gap) * (SWEEP_REACH + 2.5),
      };
    }
    return undefined;
  }
  return boss.phase === 'exposed' ? boss.active : undefined;
}

function prepare(session: TrialSession, latePair?: NozzlePair) {
  const { game } = session;
  if (game.phase === 'upgrade') {
    const upgrade = game.choices.find((id) => id === 'force' || id === 'recycle') ?? game.choices[0];
    if (!session.action({ kind: 'upgrade', upgrade })) throw new Error('Upgrade blocked');
  }
  if (game.phase !== 'prep') return;
  if (
    latePair &&
    game.wave === 11 &&
    game.player.nozzle !== latePair.slots[latePair.active] &&
    !session.action({ kind: 'equipment', pair: latePair })
  )
    throw new Error('Bench blocked');
  if (game.canRepairMech) session.action({ kind: 'repair', target: 'mech' });
  for (const [target, lot] of game.map.objectives.entries()) {
    if (lot.hp > 0 && lot.hp < lot.capacity) session.action({ kind: 'repair', target });
  }
  if (!game.emergencyTanks) session.action({ kind: 'purchase', item: 'bottle' });
  if (game.player.water >= game.player.tank - 1 || game.yokai) session.action({ kind: 'skip' });
}

/** Hold a selected hand across the next opportunity rather than spending every pick immediately. */
function draft(session: TrialSession, hold: boolean) {
  const kit = session.game.survivors;
  if (!kit.choices.length && !session.action({ kind: 'openDraft' })) return false;
  if (hold && session.action({ kind: 'later' })) return true;
  const card = kit.choices.find((c) => c === 'rust' || c === 'rotor' || c === 'ring') ?? kit.choices[0];
  if (!session.action({ kind: 'choose', card })) throw new Error('Draft blocked');
  return false;
}

export function idle(aim: Point): Input {
  return { x: 0, z: 0, aim: { x: aim.x, z: aim.z }, spray: false, pulse: false, burst: false };
}

// Decisions are snapshots, never references to moving actors. Read at 10 Hz; execute one sample later.
export class ReactivePolicy {
  private next?: Input;
  private current?: Input;
  private last = -Infinity;
  private heldUntil = 0;
  private refilling = false;
  private readonly route = new Flow();
  private destination = -1;
  private revision = -1;
  private street?: Game['map'];
  constructor(
    private readonly optimized = false,
    private readonly latePair?: NozzlePair,
  ) {}

  frame(session: TrialSession) {
    const { game, combatTick: tick } = session;
    const prep = game.phase !== 'combat';
    if (game.survivors.choices.length || (tick >= this.heldUntil && (prep || tick % 60 === 0))) {
      if (draft(session, !prep && tick % 240 === 0)) this.heldUntil = tick + 60;
    }
    if (prep) prepare(session, this.latePair);
    if (game.phase === 'prep') return this.decide(game);
    if (!this.current) this.current = idle(game.player.aim);
    if (tick - this.last >= 6) {
      if (game.player.water < 15 && game.emergencyTanks) session.action({ kind: 'bottle' });
      this.current = this.next ?? this.current;
      this.next = this.decide(game);
      this.last = tick;
      return this.current;
    }
    if (this.current.pulse || this.current.burst)
      this.current = { ...this.current, pulse: false, burst: false };
    return this.current;
  }

  private decide(game: Game) {
    const p = game.player;
    const target = pickTarget(game);
    const input = idle(target ?? p.aim);
    const d = target ? distance(p, target) : Infinity;
    const stop = this.optimized && p.nozzle === 'wide' ? 2.4 : 4;
    let goal: Point | undefined = game.receiver ? craneGoal(game) : d > stop ? target : undefined;
    const threshold = this.optimized && p.nozzle === 'hammer' ? 45 : 20;
    this.refilling = game.phase === 'prep' || p.water < (this.refilling ? p.tank - 2 : threshold);
    if (this.refilling) {
      const tap = closest(game.map.taps, p, (t) => t.active);
      if (tap) goal = tap;
      else this.refilling = false;
    }
    if (goal && distance(p, goal) > 0.42) this.walk(game, goal, input);
    if (!this.refilling && d < 7) {
      input.spray = true;
      input.pulse = d < 3 && p.pulseCooldown <= 0;
      input.burst = d < 4 && p.burstCooldown <= 0 && !input.pulse;
    }
    return input;
  }

  private walk(game: Game, goal: Point, input: Input) {
    const p = game.player;
    const dest = cellAt(goal.x, goal.z);
    if (dest < 0) return;
    if (this.street !== game.map || this.revision !== game.layoutRevision || dest !== this.destination) {
      this.route.clear();
      this.route.seed(dest);
      this.route.fill((i) => game.blocked(i));
      this.destination = dest;
      this.revision = game.layoutRevision;
      this.street = game.map;
    }
    const at = cellAt(p.x, p.z);
    const next = this.route.next(at);
    const to = next === at ? goal : game.map.tiles[next];
    const length = distance(p, to);
    if (!length) return;
    input.x = (to.x - p.x) / length;
    input.z = (to.z - p.z) / length;
  }
}
