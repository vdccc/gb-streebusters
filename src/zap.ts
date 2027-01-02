/**
 * Deterministic Chain Conductor / continuous zap stream.
 *
 * Pure API:
 *   castZap({ origin, aim, targets, primaryId, visible, rng, config })
 *     Resolves exactly one pulse: a primary arc (jump 0) plus every peer
 *     reachable through branching jump layers. A dry primary expands one
 *     layer (`unsoakedJumps` = 1); a soaked primary expands up to three
 *     (`soakedJumps` = 3). Returns `{ primaryId, arcs, effects }`.
 *
 * Continuous stream API:
 *   const stream = new ZapStream({ config: { ... }, rng });
 *   const ticks = stream.step(dt, { held, origin, aim, targets, visible });
 *   // or one fixed 60 Hz tick at a time:
 *   const tick = stream.tick({ held, origin, aim, targets, visible });
 *   stream.stop();      // releases the beam and re-arms cooldown from now
 *   stream.endWave();   // full reset for a wave boundary (`reset()` does the same)
 *
 * `ZapStream.step(dt, input)` advances an accumulator in whole `tickSeconds`
 * (1/60 s default) steps and returns the `ZapTickResult` for every fixed tick
 * covered by `dt` (normally zero or one; a large `dt` may return several).
 * Inactive frames still advance the cooldown clock.
 *
 * Per tick while held:
 *   - With a target acquired, `arcs` contains the primary beam (jump 0,
 *     `fromId: null`, `from` = caster origin) followed by every branching
 *     parent→child arc, ordered by jump layer, surface gap and target id.
 *     Geometry is re-evaluated from the current target positions every tick.
 *   - With no target acquired, `arcs` contains one empty-air arc along `aim`
 *     (jump 0, `fromId: null`, `toId: null`) clipped to `range` or the first
 *     blocked line of sight. It deals no damage, consumes no RNG and emits no
 *     effects, so the held stream still visibly reaches into empty space.
 *   - A damage/scramble pulse fires when the cooldown has elapsed (`fired:
 *     true`): only then do `arcs[*].damage` and `effects` carry nonzero damage.
 *     On a visual-only tick (`fired: false`), `arcs` still carries the current
 *     beam shape with `damage: 0`, and `effects` is empty. Apply damage and
 *     debuffs from `effects` (or from fired arcs); never apply visual-only
 *     arcs twice.
 *
 * Target rules:
 *   - Candidates are `{ id, x, z, radius?, wet?, alive?, hp? }`. Invalid/dead
 *     targets (`alive === false` or `hp <= 0`) are skipped. A target id is
 *     zapped at most once per pulse, even if the list repeats it.
 *   - Primary acquisition uses caster-to-target surface gap <= effective reach
 *     `zapReach(range)` = min(`range * 0.7`, 7) tiles. Raw defaults (10) reach
 *     7 tiles; the Fight's stock 7.6 * 1.24 = 9.424 raw reach becomes ~6.6
 *     tiles. With `primaryId`, that exact target must also be in range and
 *     visible.
 *     Without it, `aim` selects the most on-axis target inside `aimCone`
 *     (smallest angular error, then surface gap, then id); without `aim` the
 *     nearest visible target in range wins (surface gap, then id).
 *   - From the primary, the pulse expands in breadth-first jump layers, with
 *     each jump measured from the struck target's hull edge (never from the
 *     caster origin). All peers within `jumpRange` surface gap and line of
 *     sight of any target in the previous layer are zapped together, not just
 *     one chain path. Each zapped target becomes a source for the next layer
 *     (up to the primary's budget). A target reachable through multiple paths
 *     takes the fewest jumps; ties break by surface gap from the source, then
 *     target id for output ordering, then earlier source in the previous
 *     layer. Parent ties prefer the smaller surface gap, then the earlier
 *     source. Output arcs are ordered by layer, then surface gap, then id.
 *   - The jump-depth budget is 1 layer for a dry primary and 3 layers for a
 *     soaked primary (target `wet === true`). With default budgets `jump`
 *     never exceeds 3. A dry primary's jump-1 peers never expand further.
 *   - Damage for a target at jump `j` is linear:
 *       base(target) * max(0, 1 - damageDecay * j)
 *     where base is `unsoakedDamage` (0.32, 10% of the old dry value) for a
 *     dry target and `soakedDamage` (8) for a soaked target. Default decay
 *     0.25 => soaked 8 / 6 / 4 / 2 and dry 0.32 / 0.24. Later pulses are
 *     spaced by `cooldownSeconds` (the re-arm window, 0.125 s = 7.5 fixed
 *     ticks, so pulses alternate 8/7 tick gaps and average two discharges per
 *     0.25 s).
 *   - Every zapped target receives a scramble command on a fired pulse:
 *     unit direction `(dx, dz)` from the injected RNG, `duration` seconds and
 *     suggested `speed` tiles/second. One RNG call per zapped target, in arc
 *     order; no RNG calls on empty, air-only or visual-only ticks.
 *   - An unsoaked target also receives a slow command: `slow: { amount,
 *     duration }` (default 30% speed loss for 1.2 s), so dry zaps are primarily
 *     a debuff. Soaked targets carry `slow: null` and keep the heavy damage,
 *     scramble and three-layer branch.
 *
 * Integration notes for Fight (`src/fight.ts`):
 *   - While the conductor trigger is held, call `stream.step(dt, { held,
 *     origin: player, aim: player.aim, targets, visible })`. Map each enemy to
 *     `{ id: enemy.id, x: enemy.x, z: enemy.z, radius: UNITS[enemy.kind].radius,
 *     wet: enemy.wet > 0, hp: enemy.hp }`; map bosses/faces similarly. `visible`
 *     can be `(from, to) => this.clearLane(from, to, distance(from, to))`.
 *     Include only live targets (or let `alive`/`hp` filter them).
 *   - For each result tick: emit each `arc` as the existing `arc` game event
 *     (`from`, `at`) and signal `crackle` on the primary when `fired`. For each
 *     `effect`, apply damage through `electricalHit(unit, effect.damage)` (so
 *     arc shields/armor/mechanics run), and apply the scramble to runtime
 *     state, e.g.
 *       unit.scrambleUntil = time + effect.scramble.duration;
 *       unit.scrambleDx = effect.scramble.dx;
 *       unit.scrambleDz = effect.scramble.dz;
 *       unit.scrambleSpeed = effect.scramble.speed;
 *       when (effect.slow) apply a 30% slow for 1.2 s through the existing
 *       status `slow` / `slowUntil` fields, taking the stronger active slow.
 *     While `time < unit.scrambleUntil`, enemy movement should walk along
 *     `(scrambleDx, scrambleDz) * scrambleSpeed` (or scale to the unit's own
 *     speed, and still honor an active slow), then resume normally at expiry.
 *     A fresh pulse overwrites the direction and refreshes both timers.
 *   - Disable the old one-shot `standard`/`conduct` path for the standard
 *     conductor when this stream is wired in, or call `castZap` from that hit
 *     path if a single pulse is wanted; `ZapStream` owns the cooldown/re-arm
 *     window and per-pulse duplicate prevention.
 */
import type { Point } from './model';

export interface ZapTarget extends Point {
  id: number;
  /** Collision radius in tiles; used for surface-to-surface range checks. */
  radius?: number;
  /** True when the hull is soaked; soaked targets take significant damage. */
  wet?: boolean;
  /** Defaults to true. */
  alive?: boolean;
  /** Optional hit points; targets with hp <= 0 are skipped. */
  hp?: number;
}

/** Returns true when there is an unobstructed lane from `from` to `to`. */
export type ZapVisibility = (from: Point, to: Point) => boolean;

export interface ZapConfig {
  /**
   * Raw caster-to-target reach for primary acquisition, in tiles. Effective
   * acquisition uses `zapReach(range)`, which applies ZAP_RANGE_SCALE and
   * ZAP_RANGE_CAP.
   */
  range: number;
  /**
   * Maximum surface-to-surface gap for a chain jump, measured from the struck
   * target's hull edge, in tiles (default 4.5).
   */
  jumpRange: number;
  /** Half-angle in radians for aimed primary acquisition. */
  aimCone: number;
  /** Maximum jump layers after a dry primary (1). */
  unsoakedJumps: number;
  /** Maximum jump layers after a soaked primary (3). */
  soakedJumps: number;
  /** Linear fraction of base damage lost per jump (0.25 => 1, .75, .5, .25). */
  damageDecay: number;
  /** Base damage dealt to an unsoaked target (0.32). */
  unsoakedDamage: number;
  /** Base damage dealt to a soaked target (8). */
  soakedDamage: number;
  /** Scramble duration in seconds (0.9). */
  scrambleSeconds: number;
  /** Suggested scramble walk speed in tiles per second (1.6). */
  scrambleSpeed: number;
  /** Fraction of walk speed removed from an unsoaked target (0.3). */
  slow: number;
  /** Seconds the unsoaked slow lasts (1.2). */
  slowSeconds: number;
  /** Seconds between stream damage pulses and target re-arm (0.125). */
  cooldownSeconds: number;
  /** Fixed stream tick length in seconds (1/60). */
  tickSeconds: number;
}

export interface ScrambleCommand {
  /** Unit random-walk direction. */
  dx: number;
  dz: number;
  /** Seconds the scramble lasts. */
  duration: number;
  /** Suggested walk speed in tiles per second. */
  speed: number;
}

export interface SlowCommand {
  /** Fraction of walk speed removed (0.3 => 30% slower). */
  amount: number;
  /** Seconds the slow lasts. */
  duration: number;
}

export interface ZapEffect {
  id: number;
  jump: number;
  damage: number;
  soaked: boolean;
  scramble: ScrambleCommand;
  /** Slow debuff for an unsoaked hit; null for a soaked hit. */
  slow: SlowCommand | null;
}

export interface ZapArc {
  /** Source target id, or null when the arc starts at the caster origin. */
  fromId: number | null;
  from: Point;
  /** Target id, or null for an empty-air primary beam. */
  toId: number | null;
  to: Point;
  /** 0 for the primary/air beam; 1..3 for branching jumps. */
  jump: number;
  damage: number;
  soaked: boolean;
}

export interface ZapPulse {
  primaryId: number | null;
  arcs: ZapArc[];
  effects: ZapEffect[];
}

export interface ZapInput {
  origin: Point;
  aim?: Point | null;
  targets: readonly ZapTarget[];
  /** Explicit primary target id; must be in range and visible. */
  primaryId?: number | null;
  visible?: ZapVisibility;
  rng?: () => number;
  config?: Partial<ZapConfig>;
}

export interface ZapStreamOptions {
  config?: Partial<ZapConfig>;
  rng?: () => number;
}

export interface ZapStreamInput extends Omit<ZapInput, 'config' | 'rng'> {
  held: boolean;
}

export interface ZapTickResult {
  tick: number;
  time: number;
  /** True when held and a primary target is acquired. */
  active: boolean;
  /** True when this tick fired a damage/scramble pulse (cooldown elapsed). */
  fired: boolean;
  primaryId: number | null;
  /**
   * Primary beam arc first, then branching arcs ordered by jump layer; or a
   * single `toId: null` empty-air arc while held with no primary.
   */
  arcs: ZapArc[];
  /** Damage/scramble commands for this tick; empty on visual-only and air ticks. */
  effects: ZapEffect[];
}

/** Raw default stream reach before ZAP_RANGE_SCALE and ZAP_RANGE_CAP. */
export const ZAP_RANGE = 10;
/** Fraction of a nozzle's raw listed reach the conductor stream actually acquires. */
export const ZAP_RANGE_SCALE = 0.7;
/** Hard ceiling on conductor primary reach in tiles (surface-to-surface). */
export const ZAP_RANGE_CAP = 7;
/** Default chain jump reach in tiles, measured surface-to-surface from a struck target. */
export const ZAP_JUMP_RANGE = 4.5;
export const ZAP_AIM_CONE = Math.PI / 3;
export const ZAP_UNSOAKED_JUMPS = 1;
export const ZAP_SOAKED_JUMPS = 3;
export const ZAP_DAMAGE_DECAY = 0.25;
export const ZAP_UNSOAKED_DAMAGE = 0.32;
export const ZAP_SOAKED_DAMAGE = 8;
export const ZAP_SCRAMBLE_SECONDS = 0.9;
export const ZAP_SCRAMBLE_SPEED = 1.6;
export const ZAP_UNSOAKED_SLOW = 0.3;
export const ZAP_UNSOAKED_SLOW_SECONDS = 1.2;
export const ZAP_COOLDOWN_SECONDS = 0.125;
export const ZAP_TICK_SECONDS = 1 / 60;

export const DEFAULT_ZAP_CONFIG: Readonly<ZapConfig> = Object.freeze({
  range: ZAP_RANGE,
  jumpRange: ZAP_JUMP_RANGE,
  aimCone: ZAP_AIM_CONE,
  unsoakedJumps: ZAP_UNSOAKED_JUMPS,
  soakedJumps: ZAP_SOAKED_JUMPS,
  damageDecay: ZAP_DAMAGE_DECAY,
  unsoakedDamage: ZAP_UNSOAKED_DAMAGE,
  soakedDamage: ZAP_SOAKED_DAMAGE,
  scrambleSeconds: ZAP_SCRAMBLE_SECONDS,
  scrambleSpeed: ZAP_SCRAMBLE_SPEED,
  slow: ZAP_UNSOAKED_SLOW,
  slowSeconds: ZAP_UNSOAKED_SLOW_SECONDS,
  cooldownSeconds: ZAP_COOLDOWN_SECONDS,
  tickSeconds: ZAP_TICK_SECONDS,
});

/** Effective caster-to-target reach in tiles for a raw nozzle reach. */
export function zapReach(range: number): number {
  if (!(range > 0)) return 0;
  const scaled = range * ZAP_RANGE_SCALE;
  return scaled < ZAP_RANGE_CAP ? scaled : ZAP_RANGE_CAP;
}

const TAU = Math.PI * 2;
const EPS = 1e-9;
const ALWAYS_VISIBLE: ZapVisibility = () => true;

function resolveConfig(config?: Partial<ZapConfig>): Readonly<ZapConfig> {
  if (!config) return DEFAULT_ZAP_CONFIG;
  const defaults = DEFAULT_ZAP_CONFIG;
  return {
    range: config.range ?? defaults.range,
    jumpRange: config.jumpRange ?? defaults.jumpRange,
    aimCone: config.aimCone ?? defaults.aimCone,
    unsoakedJumps: config.unsoakedJumps ?? defaults.unsoakedJumps,
    soakedJumps: config.soakedJumps ?? defaults.soakedJumps,
    damageDecay: config.damageDecay ?? defaults.damageDecay,
    unsoakedDamage: config.unsoakedDamage ?? defaults.unsoakedDamage,
    soakedDamage: config.soakedDamage ?? defaults.soakedDamage,
    scrambleSeconds: config.scrambleSeconds ?? defaults.scrambleSeconds,
    scrambleSpeed: config.scrambleSpeed ?? defaults.scrambleSpeed,
    slow: config.slow ?? defaults.slow,
    slowSeconds: config.slowSeconds ?? defaults.slowSeconds,
    cooldownSeconds: config.cooldownSeconds ?? defaults.cooldownSeconds,
    tickSeconds: config.tickSeconds ?? defaults.tickSeconds,
  };
}

function targetable(target: ZapTarget): boolean {
  return target.alive !== false && (target.hp === undefined || target.hp > 0);
}

/** Surface-to-surface gap in tiles; zero when hulls overlap. */
function surfaceGap(a: Point, aRadius: number, b: Point, bRadius: number): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  const gap = Math.hypot(dx, dz) - aRadius - bRadius;
  return gap > 0 ? gap : 0;
}

function acquirePrimary(
  input: Omit<ZapInput, 'config' | 'rng'>,
  config: Readonly<ZapConfig>,
  visible: ZapVisibility,
): number {
  const { origin, targets } = input;
  const reach = zapReach(config.range);
  const explicit = input.primaryId;
  if (explicit !== undefined && explicit !== null) {
    for (let i = 0; i < targets.length; i++) {
      const target = targets[i];
      if (target.id !== explicit) continue;
      if (!targetable(target)) return -1;
      if (surfaceGap(origin, 0, target, target.radius ?? 0) > reach + EPS) return -1;
      return visible(origin, target) ? i : -1;
    }
    return -1;
  }

  let aimX = 0;
  let aimZ = 0;
  let aimed = false;
  if (input.aim) {
    const dx = input.aim.x - origin.x;
    const dz = input.aim.z - origin.z;
    const length = Math.hypot(dx, dz);
    if (length > EPS) {
      aimX = dx / length;
      aimZ = dz / length;
      aimed = true;
    }
  }
  const minDot = Math.cos(config.aimCone) - EPS;
  let best = -1;
  let bestDot = -Infinity;
  let bestGap = Infinity;
  let bestId = Infinity;

  for (let i = 0; i < targets.length; i++) {
    const target = targets[i];
    if (!targetable(target)) continue;
    const gap = surfaceGap(origin, 0, target, target.radius ?? 0);
    if (gap > reach + EPS) continue;
    let dot = 1;
    if (aimed) {
      const dx = target.x - origin.x;
      const dz = target.z - origin.z;
      const length = Math.hypot(dx, dz);
      dot = length <= EPS ? 1 : (dx * aimX + dz * aimZ) / length;
      if (dot < minDot) continue;
    }
    let better = false;
    if (best < 0) better = true;
    else if (aimed && dot > bestDot) better = true;
    else if ((!aimed || dot === bestDot) && gap < bestGap) better = true;
    else if ((!aimed || dot === bestDot) && gap === bestGap && target.id < bestId) better = true;
    if (!better) continue;
    if (!visible(origin, target)) continue;
    best = i;
    bestDot = dot;
    bestGap = gap;
    bestId = target.id;
  }
  return best;
}

function fades(base: number, jump: number, decay: number): number {
  const remaining = 1 - decay * jump;
  return remaining > 0 ? base * remaining : 0;
}

function scrambleFor(rng: () => number, config: Readonly<ZapConfig>): ScrambleCommand {
  let roll = rng();
  if (!(roll >= 0)) roll = 0;
  else if (roll >= 1) roll = 1 - Number.EPSILON;
  const angle = roll * TAU;
  return {
    dx: Math.cos(angle),
    dz: Math.sin(angle),
    duration: config.scrambleSeconds,
    speed: config.scrambleSpeed,
  };
}

function pushArc(
  arcs: ZapArc[],
  effects: ZapEffect[] | null,
  fromId: number | null,
  from: Point,
  target: ZapTarget,
  jump: number,
  damage: number,
  rng: () => number,
  config: Readonly<ZapConfig>,
) {
  const soaked = target.wet === true;
  arcs.push({
    fromId,
    from: { x: from.x, z: from.z },
    toId: target.id,
    to: { x: target.x, z: target.z },
    jump,
    damage,
    soaked,
  });
  if (effects) {
    effects.push({
      id: target.id,
      jump,
      damage,
      soaked,
      scramble: scrambleFor(rng, config),
      slow: soaked ? null : { amount: config.slow, duration: config.slowSeconds },
    });
  }
}

interface ZapEdge {
  parentIndex: number;
  targetIndex: number;
  parentOrder: number;
  gap: number;
}

/** Picks the best visible parent for `id` after its first-choice edge was blocked. */
function fallbackEdge(
  targets: readonly ZapTarget[],
  frontier: readonly number[],
  id: number,
  config: Readonly<ZapConfig>,
  visible: ZapVisibility,
  blocked: ZapEdge,
): ZapEdge | null {
  const edges: ZapEdge[] = [];
  for (let order = 0; order < frontier.length; order++) {
    const parentIndex = frontier[order];
    const parent = targets[parentIndex];
    const parentRadius = parent.radius ?? 0;
    for (let c = 0; c < targets.length; c++) {
      const candidate = targets[c];
      if (candidate.id !== id || !targetable(candidate)) continue;
      const gap = surfaceGap(parent, parentRadius, candidate, candidate.radius ?? 0);
      if (gap > config.jumpRange + EPS) continue;
      edges.push({ parentIndex, targetIndex: c, parentOrder: order, gap });
    }
  }
  edges.sort((a, b) => a.gap - b.gap || a.parentOrder - b.parentOrder || a.targetIndex - b.targetIndex);
  for (const edge of edges) {
    if (edge.parentIndex === blocked.parentIndex && edge.targetIndex === blocked.targetIndex) continue;
    if (visible(targets[edge.parentIndex], targets[edge.targetIndex])) return edge;
  }
  return null;
}

/**
 * Expands every reachable peer layer by layer. Each target takes its
 * least-jump path; all peers in a layer are zapped rather than a single path.
 */
function resolveTree(
  targets: readonly ZapTarget[],
  origin: Point,
  primaryIndex: number,
  config: Readonly<ZapConfig>,
  visible: ZapVisibility,
  rng: () => number,
  fire: boolean,
  arcs: ZapArc[],
  effects: ZapEffect[] | null,
) {
  const primary = targets[primaryIndex];
  const primaryBase = primary.wet === true ? config.soakedDamage : config.unsoakedDamage;
  const primaryDamage = fire ? fades(primaryBase, 0, config.damageDecay) : 0;
  pushArc(arcs, effects, null, origin, primary, 0, primaryDamage, rng, config);

  const budget = Math.max(
    0,
    Math.floor(primary.wet === true ? config.soakedJumps : config.unsoakedJumps),
  );
  if (!budget) return;

  const reached = new Set<number>([primary.id]);
  let frontier: number[] = [primaryIndex];

  for (let depth = 1; depth <= budget && frontier.length; depth++) {
    const best = new Map<number, ZapEdge>();
    for (let c = 0; c < targets.length; c++) {
      const candidate = targets[c];
      if (!targetable(candidate) || reached.has(candidate.id)) continue;
      const candidateRadius = candidate.radius ?? 0;
      for (let order = 0; order < frontier.length; order++) {
        const parentIndex = frontier[order];
        const parent = targets[parentIndex];
        const gap = surfaceGap(parent, parent.radius ?? 0, candidate, candidateRadius);
        if (gap > config.jumpRange + EPS) continue;
        const current = best.get(candidate.id);
        if (current) {
          if (gap > current.gap) continue;
          if (gap === current.gap) {
            if (order > current.parentOrder) continue;
            if (order === current.parentOrder && c >= current.targetIndex) continue;
          }
        }
        best.set(candidate.id, { parentIndex, targetIndex: c, parentOrder: order, gap });
      }
    }
    if (!best.size) break;

    const layer: ZapEdge[] = [];
    for (const [id, edge] of best) {
      if (visible(targets[edge.parentIndex], targets[edge.targetIndex])) {
        layer.push(edge);
        continue;
      }
      const fallback = fallbackEdge(targets, frontier, id, config, visible, edge);
      if (fallback) layer.push(fallback);
    }
    if (!layer.length) break;

    layer.sort(
      (a, b) =>
        a.gap - b.gap ||
        targets[a.targetIndex].id - targets[b.targetIndex].id ||
        a.parentOrder - b.parentOrder ||
        a.targetIndex - b.targetIndex,
    );

    const next: number[] = [];
    for (const edge of layer) {
      const source = targets[edge.parentIndex];
      const target = targets[edge.targetIndex];
      const base = target.wet === true ? config.soakedDamage : config.unsoakedDamage;
      const damage = fire ? fades(base, depth, config.damageDecay) : 0;
      pushArc(arcs, effects, source.id, source, target, depth, damage, rng, config);
      reached.add(target.id);
      next.push(edge.targetIndex);
    }
    frontier = next;
  }
}

/** Clips an empty-air beam to `range` or the first obstructed point along `aim`. */
function airArc(
  input: Omit<ZapInput, 'config' | 'rng'>,
  config: Readonly<ZapConfig>,
  visible: ZapVisibility,
): ZapArc | null {
  const aim = input.aim;
  if (!aim) return null;
  const origin = input.origin;
  const dx = aim.x - origin.x;
  const dz = aim.z - origin.z;
  const length = Math.hypot(dx, dz);
  if (length <= EPS) return null;
  const ux = dx / length;
  const uz = dz / length;
  const range = zapReach(config.range);
  if (!(range > EPS)) return null;
  const at = (distance: number): Point => ({
    x: origin.x + ux * distance,
    z: origin.z + uz * distance,
  });
  let end = at(range);
  if (!visible(origin, end)) {
    let lo = 0;
    let hi = range;
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2;
      if (visible(origin, at(mid))) lo = mid;
      else hi = mid;
    }
    if (lo <= EPS) return null;
    end = at(lo);
  }
  return {
    fromId: null,
    from: { x: origin.x, z: origin.z },
    toId: null,
    to: end,
    jump: 0,
    damage: 0,
    soaked: false,
  };
}

/** Resolves one Chain Conductor pulse without mutating any input. */
export function castZap(input: ZapInput): ZapPulse {
  const config = resolveConfig(input.config);
  const visible = input.visible ?? ALWAYS_VISIBLE;
  const rng = input.rng ?? Math.random;
  const primaryIndex = acquirePrimary(input, config, visible);
  if (primaryIndex < 0) return { primaryId: null, arcs: [], effects: [] };
  const arcs: ZapArc[] = [];
  const effects: ZapEffect[] = [];
  resolveTree(input.targets, input.origin, primaryIndex, config, visible, rng, true, arcs, effects);
  return { primaryId: input.targets[primaryIndex].id, arcs, effects };
}

/**
 * Persistent continuous stream state. Feed it the same target/origin/aim
 * snapshot each frame while held; it re-acquires targets every fixed tick and
 * fires damage/scramble pulses on the cooldown boundary.
 */
export class ZapStream {
  readonly config: Readonly<ZapConfig>;
  private readonly rng: () => number;
  /** Discharge interval in fixed ticks; fractional values average across pulses. */
  private readonly cooldownTicks: number;
  private tickIndex = 0;
  private accumulator = 0;
  private nextFireTick = 0;

  constructor(options: ZapStreamOptions = {}) {
    this.config = resolveConfig(options.config);
    this.rng = options.rng ?? Math.random;
    this.cooldownTicks = Math.max(1, this.config.cooldownSeconds / this.config.tickSeconds);
  }

  /** Current fixed-tick index (also the next tick number). */
  get ticks(): number {
    return this.tickIndex;
  }

  /** Seconds until the next damage/scramble pulse can fire. */
  get cooldown(): number {
    return Math.max(0, this.nextFireTick - this.tickIndex) * this.config.tickSeconds;
  }

  /** Full reset: tick clock, accumulator and cooldown. */
  reset() {
    this.tickIndex = 0;
    this.accumulator = 0;
    this.nextFireTick = 0;
  }

  /** Wave-boundary reset; identical to reset(). */
  endWave() {
    this.reset();
  }

  /**
   * Ends the current beam. The cooldown is re-armed from the current tick so
   * releasing and re-pressing cannot bypass the re-zap window.
   */
  stop() {
    const rearm = this.tickIndex + this.cooldownTicks;
    if (this.nextFireTick < rearm) this.nextFireTick = rearm;
  }

  /** Advances exactly one fixed simulation tick. */
  tick(input: ZapStreamInput): ZapTickResult {
    const tick = this.tickIndex++;
    const time = tick * this.config.tickSeconds;
    if (!input.held) {
      return { tick, time, active: false, fired: false, primaryId: null, arcs: [], effects: [] };
    }
    const visible = input.visible ?? ALWAYS_VISIBLE;
    const primaryIndex = acquirePrimary(input, this.config, visible);
    if (primaryIndex < 0) {
      const air = airArc(input, this.config, visible);
      return {
        tick,
        time,
        active: false,
        fired: false,
        primaryId: null,
        arcs: air ? [air] : [],
        effects: [],
      };
    }
    const fire = tick >= this.nextFireTick;
    const arcs: ZapArc[] = [];
    const effects: ZapEffect[] = [];
    resolveTree(
      input.targets,
      input.origin,
      primaryIndex,
      this.config,
      visible,
      this.rng,
      fire,
      arcs,
      fire ? effects : null,
    );
    if (fire) {
      const scheduled = this.nextFireTick + this.cooldownTicks;
      // Keep the fractional phase while firing continuously, but do not let a
      // long idle gap collapse the next pulses back-to-back.
      this.nextFireTick =
        tick - this.nextFireTick >= this.cooldownTicks ? tick + this.cooldownTicks : scheduled;
    }
    return {
      tick,
      time,
      active: true,
      fired: fire,
      primaryId: input.targets[primaryIndex].id,
      arcs,
      effects: fire ? effects : [],
    };
  }

  /**
   * Consumes `dt` seconds and runs every complete fixed tick, returning one
   * result per tick. Inactive input still advances ticks so cooldown expires.
   */
  step(dt: number, input: ZapStreamInput): ZapTickResult[] {
    const results: ZapTickResult[] = [];
    if (!(dt > 0)) return results;
    this.accumulator += dt;
    const tickSeconds = this.config.tickSeconds;
    const count = Math.floor((this.accumulator + EPS) / tickSeconds);
    if (count <= 0) return results;
    this.accumulator -= count * tickSeconds;
    if (this.accumulator < 0 && this.accumulator > -1e-6) this.accumulator = 0;
    for (let i = 0; i < count; i++) results.push(this.tick(input));
    return results;
  }
}
