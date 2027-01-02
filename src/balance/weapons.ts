import type { Input, Point } from '../model';
import { CONDUCTOR_CAPACITOR_CHARGE, CONDUCTOR_CAPACITOR_MAX } from '../movement';
import { readPair } from '../nozzle-pair';
import { compatible, MUTATORS, NOZZLE_ORDER, NOZZLES, type Mutator, type NozzleId } from '../nozzles';
import type { TrialEvent, TrialObserver } from '../polygon/events';
import { fixture } from '../polygon/fixtures';
import type { SpawnSpec, TrialSpec } from '../polygon/scenario';
import { TrialSession } from '../polygon/session';

/** Fixed simulation rate and measurement window. */
export const TICKS_PER_SECOND = 60;
export const INTERVAL_SECONDS = 20;
export const BENCHMARK_TICKS = TICKS_PER_SECOND * INTERVAL_SECONDS;

/** Harness-only unlimited tank: 10,000 L is the schema ceiling. */
export const TANK_BYPASS = 10000;
/** A soft Clerk that cannot die inside a 20 s run. */
export const SOFT_TARGET_HP = 100000;
const TARGET_KIND = 'clerk';
/** North/south patrol leg for the moving-target slowdown scenario. */
const PATROL_LEG_TICKS = 50;
const HORIZON_TICKS = BENCHMARK_TICKS + 120;
const WEAPON_BAND_TOLERANCE = 0.15;
const MUTATOR_BAND_TOLERANCE = 0.3;

/** Playable weapons only: retired W02 and polygon-only W07/W09/W10/W11/W12 are excluded. */
export const WEAPON_IDS = [
  'narrow',
  'triple',
  'wide',
  'rotary',
  'hammer',
  'conductor',
  'W01',
  'W03',
  'W04',
  'W05',
  'W06',
  'W08',
] as const;
export type BenchWeaponId = (typeof WEAPON_IDS)[number];

/** Special weapons are allowed near-zero DPS and excluded from the DPS/water equality bands. */
export const SPECIAL_WEAPONS: Readonly<Record<BenchWeaponId, true | undefined>> = {
  narrow: undefined,
  triple: undefined,
  wide: undefined,
  rotary: undefined,
  hammer: undefined,
  conductor: undefined,
  W01: true,
  W03: true,
  W04: undefined,
  W05: undefined,
  W06: true,
  W08: undefined,
};

/**
 * Fixed north-facing target centre for each weapon, in tiles from the player.
 * Most weapons use 3.0 tiles. Crosscut detonates Hedge/Blackhole at maximum range
 * (9.4 tiles), so its dummy sits 0.9 tiles short of that blast. Return Main and
 * Glaves are measured at 2.5 tiles where the outer knife ring can reach. Swivel
 * Standpipe surfaces at 4.7 tiles, so its dummy sits at 4.0 tiles.
 */
export const BENCHMARK_RANGES: Record<BenchWeaponId, number> = {
  narrow: 3,
  triple: 3,
  wide: 3,
  rotary: 3,
  hammer: 3,
  conductor: 3,
  W01: 3,
  W03: 3,
  W04: 8.5,
  W05: 2.5,
  W06: 3,
  W08: 4,
};

export type MutatorCategory =
  | 'baseline'
  | 'cc-debuff'
  | 'damage-amp'
  | 'cc-debuff+damage-amp'
  | 'shape-utility';

export interface MutatorPlan {
  readonly id: Mutator;
  /** Canonical compatible weapon used for this mutator's row. */
  readonly weapon: BenchWeaponId;
  readonly category: MutatorCategory;
  readonly special: boolean;
  readonly note: string;
}

/**
 * Every key of MUTATORS gets exactly one row. Shared base mutators (saver,
 * M19-M21) use Needle as their canonical carrier. Categories describe the
 * mutator's intended soft-target role, not its measured outcome.
 */
export const MUTATOR_PLANS: readonly MutatorPlan[] = [
  {
    id: 'standard',
    weapon: 'narrow',
    category: 'baseline',
    special: false,
    note: 'No mutator (baseline reference).',
  },
  {
    id: 'bank',
    weapon: 'narrow',
    category: 'shape-utility',
    special: false,
    note: 'Bank shot; reach 0.85x, flow 1.15x.',
  },
  {
    id: 'saver',
    weapon: 'narrow',
    category: 'shape-utility',
    special: false,
    note: 'Flow Saver; flow 0.8x, shove 0.7x, damage unchanged. Never fits Chain Conductor.',
  },
  {
    id: 'gau',
    weapon: 'hammer',
    category: 'damage-amp',
    special: false,
    note: 'GAU Gatling firing mode.',
  },
  {
    id: 'railgun',
    weapon: 'hammer',
    category: 'damage-amp',
    special: false,
    note: 'Railgun charged shot.',
  },
  {
    id: 'quad',
    weapon: 'rotary',
    category: 'shape-utility',
    special: false,
    note: 'Quad Rotor arm pattern.',
  },
  {
    id: 'octo',
    weapon: 'rotary',
    category: 'shape-utility',
    special: false,
    note: 'Octo Rotor arm pattern.',
  },
  {
    id: 'M01',
    weapon: 'narrow',
    category: 'shape-utility',
    special: false,
    note: 'Needle Stitch: 12-tick spray, 6-tick gap; 120% lead / 75% second hull.',
  },
  {
    id: 'M02',
    weapon: 'narrow',
    category: 'damage-amp',
    special: false,
    note: 'Sight Glass: +30% focused damage after 24 contact ticks.',
  },
  {
    id: 'M03',
    weapon: 'narrow',
    category: 'shape-utility',
    special: false,
    note: 'Pilot Hole: scenery utility, -15% damage to bots.',
  },
  {
    id: 'M04',
    weapon: 'triple',
    category: 'shape-utility',
    special: false,
    note: 'Crossroads: bent side jets.',
  },
  {
    id: 'M05',
    weapon: 'triple',
    category: 'shape-utility',
    special: false,
    note: 'Ratchet: cycling lane pattern; double shove.',
  },
  {
    id: 'M07',
    weapon: 'wide',
    category: 'shape-utility',
    special: false,
    note: 'Dustpan: side-jet inward pull on light bots; out of centerline scope.',
  },
  {
    id: 'M08',
    weapon: 'wide',
    category: 'shape-utility',
    special: false,
    note: 'Storm Grate: outer jets wet only, +40% reach.',
  },
  {
    id: 'M09',
    weapon: 'wide',
    category: 'shape-utility',
    special: false,
    note: 'Squeegee: three jets, scrubs sludge.',
  },
  {
    id: 'M10',
    weapon: 'rotary',
    category: 'shape-utility',
    special: false,
    note: 'Waist Ring spiral radius shape.',
  },
  {
    id: 'M11',
    weapon: 'rotary',
    category: 'shape-utility',
    special: false,
    note: 'Governor rotor pause/reach shape.',
  },
  {
    id: 'M12',
    weapon: 'rotary',
    category: 'shape-utility',
    special: false,
    note: 'Flywheel glide mobility; -25% walking damage.',
  },
  {
    id: 'M13',
    weapon: 'hammer',
    category: 'damage-amp',
    special: false,
    note: 'Double Knock: two 60% slugs.',
  },
  {
    id: 'M14',
    weapon: 'hammer',
    category: 'damage-amp',
    special: false,
    note: 'Bell Mouth: 65% direct, 30% splash to two neighbors.',
  },
  {
    id: 'M19',
    weapon: 'narrow',
    category: 'shape-utility',
    special: false,
    note: 'Outrigger reach bracing (also compatible with all base nozzles).',
  },
  {
    id: 'M20',
    weapon: 'narrow',
    category: 'shape-utility',
    special: false,
    note: 'Washdown tap-fed wet strip; -20% direct damage (also all base nozzles).',
  },
  {
    id: 'M21',
    weapon: 'narrow',
    category: 'shape-utility',
    special: false,
    note: 'Slipstream self walk speed; shove -30% (also all base nozzles).',
  },
  {
    id: 'M22',
    weapon: 'W01',
    category: 'cc-debuff',
    special: true,
    note: 'Round Foam: foam wall becomes a round slow patch.',
  },
  {
    id: 'M23',
    weapon: 'W01',
    category: 'cc-debuff',
    special: true,
    note: 'Cone Foam: foam slows in a forward cone.',
  },
  {
    id: 'M24',
    weapon: 'W01',
    category: 'cc-debuff',
    special: true,
    note: 'Narrow Strip: foam slows along the aim strip.',
  },
  {
    id: 'M25',
    weapon: 'W01',
    category: 'cc-debuff',
    special: true,
    note: 'Diluted Foam: half slow power, larger patch.',
  },
  {
    id: 'M26',
    weapon: 'W04',
    category: 'damage-amp',
    special: false,
    note: 'Hedge: radial burst damage; no pull or stun in current code.',
  },
  {
    id: 'M27',
    weapon: 'W04',
    category: 'cc-debuff+damage-amp',
    special: false,
    note: 'Blackhole: pulls/collapses victims and deals spike + collapse damage.',
  },
  {
    id: 'M28',
    weapon: 'W05',
    category: 'damage-amp',
    special: false,
    note: 'Glaves: orbiting droplet knives.',
  },
  {
    id: 'M29',
    weapon: 'W06',
    category: 'cc-debuff',
    special: true,
    note: 'Oxygenic: corrosion slow; vulnerability applies only to hardness > 0.',
  },
  {
    id: 'M30',
    weapon: 'W08',
    category: 'damage-amp',
    special: false,
    note: 'Sprinkler: rising pipe sprays rotating fan jets.',
  },
];

/**
 * Entries that exist in MUTATORS/registry but are not reachable through any
 * playable loadout: compatible() maps all three to standard for every nozzle
 * (Conductor's signature list is empty and water mutators are restricted).
 */
export const UNPLAYABLE_MUTATORS: readonly { readonly id: Mutator; readonly reason: string }[] = [
  { id: 'M16', reason: 'Busbar: no nozzle accepts M16 (Conductor signature is empty).' },
  { id: 'M17', reason: 'Long Lead: no nozzle accepts M17 (Conductor signature is empty).' },
  { id: 'M18', reason: 'Circuit Breaker: no nozzle accepts M18 (Conductor signature is empty).' },
];

export type ScenarioName = 'stationary' | 'moving';

export interface ScenarioOptions {
  readonly weapon: BenchWeaponId;
  readonly mutator: Mutator;
  readonly range: number;
  readonly scenario: ScenarioName;
  /** Default true. A weapon-free moving run uses false. */
  readonly spray?: boolean;
  /** Hold target.wet at 1 each tick (used for the wet Conductor check). */
  readonly keepWet?: boolean;
}

export interface ScenarioResult {
  readonly weapon: BenchWeaponId;
  readonly mutator: Mutator;
  readonly range: number;
  readonly scenario: ScenarioName;
  readonly liters: number;
  readonly litersPerSecond: number;
  readonly waterDelta: number;
  readonly damage: number;
  readonly dps: number;
  readonly hits: number;
  readonly kills: number;
  readonly connected: boolean;
  readonly waterExempt: boolean;
  readonly capacitorDrain: number;
  readonly capacitorDrainPerSecond: number;
  readonly chargeEquivalentTiles: number;
  readonly chargeEquivalentTilesPerSecond: number;
  readonly targetHpStart: number;
  readonly targetHpAfter: number;
  readonly observedEffective: number;
  /** Net progress along the commanded patrol direction, in tiles. 0 when stationary. */
  readonly progress: number;
  /** Total path length in tiles. 0 when stationary. */
  readonly distance: number;
  readonly ccTicks: number;
  readonly ccUptimePct: number;
}

export interface WeaponRow {
  readonly id: BenchWeaponId;
  readonly label: string;
  readonly special: boolean;
  readonly waterExempt: boolean;
  readonly range: number;
  readonly liters: number;
  readonly litersPerSecond: number;
  readonly waterDeltaLiters: number;
  readonly damage: number;
  readonly dps: number;
  readonly hits: number;
  readonly kills: number;
  readonly connected: boolean;
  readonly capacitorDrain: number;
  readonly capacitorDrainPerSecond: number;
  readonly chargeEquivalentTiles: number;
  readonly chargeEquivalentTilesPerSecond: number;
  readonly targetHpStart: number;
  readonly targetHpAfter: number;
}

export interface BandOutlier {
  readonly id: string;
  readonly value: number;
  readonly direction: 'above' | 'below' | 'non-positive' | 'outside-mean';
  /** Percent beyond the ratio band (or mean band for signed metrics). */
  readonly excessPct: number | null;
  readonly requiredChangePct: number | null;
  /** Worst pairwise partner for positive metrics. */
  readonly worstPairId: string | null;
  readonly worstPairRatio: number | null;
  readonly ratioToMin: number | null;
  readonly ratioToMax: number | null;
  readonly deviationFromMeanPct: number | null;
}

export interface BandSummary {
  readonly tolerancePct: number;
  readonly targetRatio: number;
  readonly count: number;
  readonly min: number;
  readonly minId: string;
  readonly max: number;
  readonly maxId: string;
  readonly mean: number;
  readonly median: number;
  readonly ratio: number | null;
  readonly pass: boolean;
  readonly excessRatio: number | null;
  readonly gapPct: number | null;
  readonly relativeSpreadPct: number | null;
  readonly outliers: readonly BandOutlier[];
  readonly values: readonly { readonly id: string; readonly value: number }[];
}

export interface WeaponBand {
  readonly tolerancePct: number;
  readonly targetRatio: number;
  readonly criterion: string;
  readonly waterIncluded: readonly BenchWeaponId[];
  readonly waterExcluded: readonly { readonly id: BenchWeaponId; readonly reason: string }[];
  readonly dpsIncluded: readonly BenchWeaponId[];
  readonly dpsExcluded: readonly { readonly id: BenchWeaponId; readonly reason: string }[];
  readonly water: BandSummary;
  readonly dps: BandSummary;
}

export interface MutatorRow {
  readonly id: Mutator;
  readonly label: string;
  readonly weapon: BenchWeaponId;
  readonly range: number;
  readonly category: MutatorCategory;
  readonly inScope: boolean;
  readonly special: boolean;
  readonly note: string;
  readonly waterExempt: boolean;
  readonly liters: number;
  readonly litersPerSecond: number;
  readonly dps: number;
  readonly damage: number;
  readonly hits: number;
  readonly kills: number;
  readonly connected: boolean;
  readonly baselineDamage: number;
  readonly baselineDps: number;
  readonly ampPct: number | null;
  readonly slowdownPct: number | null;
  readonly slowdownVsFreePct: number | null;
  readonly ccUptimePct: number;
  readonly baselineCcUptimePct: number;
  readonly progress: number;
  readonly baselineProgress: number;
  readonly freeProgress: number;
  readonly capacitorDrain: number;
  readonly chargeEquivalentTiles: number;
}

export interface MutatorBandGroup {
  readonly metric: 'slowdown' | 'amp';
  readonly ids: readonly string[];
  readonly band: BandSummary;
}

export interface MutatorBands {
  readonly tolerancePct: number;
  readonly criterion: string;
  readonly ccDebuff: MutatorBandGroup;
  readonly damageAmp: MutatorBandGroup;
}

export interface BalanceReport {
  readonly harness: {
    readonly version: number;
    readonly tickRate: number;
    readonly ticks: number;
    readonly intervalSeconds: number;
    readonly targetKind: string;
    readonly targetHp: number;
    readonly tankBypassLiters: number;
    readonly patrolLegTicks: number;
    readonly ranges: Readonly<Record<BenchWeaponId, number>>;
    readonly definitions: readonly string[];
  };
  readonly weaponBand: WeaponBand;
  readonly weapons: readonly WeaponRow[];
  readonly mutatorBands: MutatorBands;
  readonly mutators: readonly MutatorRow[];
  readonly unplayableMutators: readonly {
    readonly id: Mutator;
    readonly label: string;
    readonly reason: string;
  }[];
  readonly supplementary: {
    readonly conductorWet: {
      readonly damage: number;
      readonly dps: number;
      readonly hits: number;
      readonly capacitorDrain: number;
      readonly chargeEquivalentTiles: number;
    };
  };
  readonly sanity: { readonly ok: boolean; readonly issues: readonly string[] };
}

const baseRecipe = fixture('F1');

function makeSpec(options: ScenarioOptions): TrialSpec {
  const base = baseRecipe;
  const position = base.player.position;
  const target: Point = { x: position.x, z: position.z - options.range };
  const commands: { tick: number; x: number; z: number }[] = [];
  if (options.scenario === 'moving') {
    for (let tick = 0; tick < HORIZON_TICKS; tick += PATROL_LEG_TICKS)
      commands.push({ tick, x: 0, z: Math.floor(tick / PATROL_LEG_TICKS) % 2 === 0 ? -1 : 1 });
  }
  const spawn: SpawnSpec = {
    id: 'soft',
    kind: TARGET_KIND,
    variant: 'normal',
    position: target,
    facing: 0,
    tick: 0,
    count: 1,
    spacing: 0,
    controller: options.scenario === 'moving' ? 'recorded' : 'fixed',
    hp: SOFT_TARGET_HP,
    ...(commands.length ? { commands } : {}),
  };
  const alternate: NozzleId = options.weapon === 'wide' ? 'narrow' : 'wide';
  const pair = readPair({
    slots: [options.weapon, alternate],
    mutators: [options.mutator, 'standard'],
    active: 0,
  });
  return {
    ...base,
    fixture: 'F1',
    variant: 'fixed',
    terrain: base.terrain,
    spawns: [spawn],
    horizon: HORIZON_TICKS,
    terminal: 'horizon',
    director: 'fixed',
    control: 'manual',
    edits: [],
    player: {
      ...base.player,
      position: { ...position },
      aim: { ...target },
      velocity: { x: 0, z: 0 },
      water: TANK_BYPASS,
      tank: TANK_BYPASS,
      hp: 100,
      pulseCooldown: 0,
      burstCooldown: 0,
      dashCooldown: 0,
    },
    pair,
    upgrades: {},
    kit: [],
    deployables: [],
    salvage: [],
    points: 0,
    reserves: 0,
    pressure: 0,
    phase: 'combat',
  };
}

/** Run one deterministic 20 s scenario on a single anchored/moving soft Clerk. */
export function runScenario(options: ScenarioOptions): ScenarioResult {
  const spray = options.spray ?? true;
  const counts = { hits: 0, kills: 0, effective: 0 };
  let targetId = -1;
  const observer: TrialObserver = {
    record(event: TrialEvent) {
      if (event.kind !== 'impact' || event.pool !== 'unit' || event.targetId !== targetId) return;
      if (event.effective > 0) counts.hits++;
      if (event.killed) counts.kills++;
      counts.effective += event.effective;
    },
  };
  const session = new TrialSession(makeSpec(options), {
    record: false,
    observer: () => observer,
  });
  const game = session.game;
  const unit = game.enemies[0];
  if (!unit) throw new Error('Benchmark target did not spawn');
  if (game.player.nozzle !== options.weapon || game.player.mutator !== options.mutator)
    throw new Error(`Assembly mismatch: ${game.player.nozzle}/${game.player.mutator}`);
  targetId = unit.id;
  counts.hits = counts.kills = counts.effective = 0;

  const player = game.player;
  const startWater = player.water;
  const startLiters = game.liters;
  const startHp = unit.hp;
  const stationaryAim = { x: unit.x, z: unit.z };
  let capacitorDrain = 0;
  let progress = 0;
  let distance = 0;
  let ccTicks = 0;

  for (let tick = 0; tick < BENCHMARK_TICKS; tick++) {
    // The moving scenario holds wetness constant so slowdown isolates slow/CC
    // statuses, shove and pull instead of incidental soak drift.
    if (options.scenario === 'moving' || options.keepWet) {
      unit.wet = 1;
      unit.soak = 1;
    }
    let capBefore = player.capacitor;
    if (options.weapon === 'conductor') {
      player.capacitor = CONDUCTOR_CAPACITOR_MAX;
      capBefore = player.capacitor;
    }
    const aim = options.scenario === 'moving' ? { x: unit.x, z: unit.z } : stationaryAim;
    const input: Input = { x: 0, z: 0, aim, spray, pulse: false, burst: false };
    const prevX = unit.x;
    const prevZ = unit.z;
    if (!session.advance(input))
      throw new Error(
        `Benchmark stalled at tick ${tick}: ${session.reason ?? session.conflict?.reason ?? 'blocked'}`,
      );
    if (options.weapon === 'conductor') capacitorDrain += Math.max(0, capBefore - player.capacitor);
    if (options.scenario === 'moving') {
      const north = Math.floor(tick / PATROL_LEG_TICKS) % 2 === 0;
      const dx = unit.x - prevX;
      const dz = unit.z - prevZ;
      progress += dz * (north ? -1 : 1);
      distance += Math.hypot(dx, dz);
      const state = game.statuses?.get(unit.id);
      const impaired =
        (state?.slowUntil ?? 0) > tick ||
        (state?.heldUntil ?? 0) > tick ||
        (unit.stun ?? 0) > 0 ||
        unit.scrambleUntil !== undefined;
      if (impaired) ccTicks++;
    }
  }

  const liters = game.liters - startLiters;
  const waterDelta = startWater - player.water;
  const damage = startHp - unit.hp;
  const waterExempt = options.weapon === 'conductor';
  if (Math.abs(damage - counts.effective) > 1e-4)
    throw new Error(`Damage mismatch: hp ${damage} vs observed ${counts.effective}`);
  if (!waterExempt && Math.abs(liters - waterDelta) > 1e-6)
    throw new Error(`Water mismatch: liters ${liters} vs tank ${waterDelta}`);
  return {
    weapon: options.weapon,
    mutator: options.mutator,
    range: options.range,
    scenario: options.scenario,
    liters,
    litersPerSecond: liters / INTERVAL_SECONDS,
    waterDelta,
    damage,
    dps: damage / INTERVAL_SECONDS,
    hits: counts.hits,
    kills: counts.kills,
    connected: damage > 0,
    waterExempt,
    capacitorDrain,
    capacitorDrainPerSecond: capacitorDrain / INTERVAL_SECONDS,
    chargeEquivalentTiles: capacitorDrain / CONDUCTOR_CAPACITOR_CHARGE,
    chargeEquivalentTilesPerSecond: capacitorDrain / CONDUCTOR_CAPACITOR_CHARGE / INTERVAL_SECONDS,
    targetHpStart: startHp,
    targetHpAfter: unit.hp,
    observedEffective: counts.effective,
    progress,
    distance,
    ccTicks,
    ccUptimePct: (ccTicks / BENCHMARK_TICKS) * 100,
  };
}

/** Compare values against a max/min ratio band; positive values use exact ratio outliers. */
function summarizeBand(
  items: readonly { id: string; value: number }[],
  tolerance: number,
  signed = false,
): BandSummary {
  if (!items.length) throw new Error('Cannot summarize an empty band');
  const values = [...items].sort((a, b) => a.value - b.value || a.id.localeCompare(b.id));
  const first = values[0];
  const last = values[values.length - 1];
  const min = first.value;
  const max = last.value;
  const minId = first.id;
  const maxId = last.id;
  const mean = values.reduce((sum, item) => sum + item.value, 0) / values.length;
  const middle = Math.floor(values.length / 2);
  const median =
    values.length % 2 ? values[middle].value : (values[middle - 1].value + values[middle].value) / 2;
  const ratio = min > 0 ? max / min : null;
  const flat = max - min <= 1e-9;
  const pass = ratio !== null ? ratio <= 1 + tolerance + 1e-12 : flat;
  const excessRatio = ratio !== null ? ratio / (1 + tolerance) : null;
  let gapPct: number | null = null;
  if (pass) gapPct = 0;
  else if (ratio !== null) gapPct = (ratio / (1 + tolerance) - 1) * 100;
  const relativeSpreadPct = Math.abs(mean) > 1e-12 ? ((max - min) / Math.abs(mean)) * 100 : null;

  const outliers: BandOutlier[] = [];
  if (!pass) {
    if (ratio !== null) {
      for (const item of values) {
        let partner = values[0];
        let worstRatio = 1;
        for (const other of values) {
          if (other.id === item.id) continue;
          const pairRatio = Math.max(item.value / other.value, other.value / item.value);
          if (pairRatio > worstRatio) {
            worstRatio = pairRatio;
            partner = other;
          }
        }
        if (worstRatio <= 1 + tolerance + 1e-9) continue;
        const high = item.value > partner.value;
        const excessPct = (worstRatio / (1 + tolerance) - 1) * 100;
        const requiredChangePct = high
          ? -(1 - (partner.value * (1 + tolerance)) / item.value) * 100
          : (partner.value / (1 + tolerance) / item.value - 1) * 100;
        outliers.push({
          id: item.id,
          value: item.value,
          direction: high ? 'above' : 'below',
          excessPct,
          requiredChangePct,
          worstPairId: partner.id,
          worstPairRatio: worstRatio,
          ratioToMin: item.value / min,
          ratioToMax: max / item.value,
          deviationFromMeanPct: mean !== 0 ? ((item.value - mean) / Math.abs(mean)) * 100 : null,
        });
      }
    } else {
      for (const item of values) {
        const deviation = Math.abs(mean) > 1e-12 ? ((item.value - mean) / Math.abs(mean)) * 100 : null;
        if (item.value <= 0 && max > 0) {
          outliers.push({
            id: item.id,
            value: item.value,
            direction: 'non-positive',
            excessPct: null,
            requiredChangePct: null,
            worstPairId: null,
            worstPairRatio: null,
            ratioToMin: item.value / min,
            ratioToMax: item.value / max,
            deviationFromMeanPct: deviation,
          });
        } else if (signed || min <= 0) {
          const limit = (tolerance / 2) * 100;
          if (deviation === null || Math.abs(deviation) > limit + 1e-9)
            outliers.push({
              id: item.id,
              value: item.value,
              direction: 'outside-mean',
              excessPct: deviation === null ? null : Math.abs(deviation) - limit,
              requiredChangePct: null,
              worstPairId: null,
              worstPairRatio: null,
              ratioToMin: min !== 0 ? item.value / min : null,
              ratioToMax: max !== 0 ? item.value / max : null,
              deviationFromMeanPct: deviation,
            });
        }
      }
    }
  }
  return {
    tolerancePct: tolerance * 100,
    targetRatio: 1 + tolerance,
    count: values.length,
    min,
    minId,
    max,
    maxId,
    mean,
    median,
    ratio,
    pass,
    excessRatio,
    gapPct,
    relativeSpreadPct,
    outliers,
    values: values.map((item) => ({ id: item.id, value: item.value })),
  };
}

function weaponBand(
  weapons: readonly WeaponRow[],
  waterExcluded: readonly { id: BenchWeaponId; reason: string }[],
  dpsExcluded: readonly { id: BenchWeaponId; reason: string }[],
): WeaponBand {
  const waterBlocked = new Set(waterExcluded.map((item) => item.id));
  const dpsBlocked = new Set(dpsExcluded.map((item) => item.id));
  const waterIncluded = WEAPON_IDS.filter((id) => !waterBlocked.has(id));
  const dpsIncluded = WEAPON_IDS.filter((id) => !dpsBlocked.has(id));
  const waterRows = waterIncluded.map((id) => weapons.find((row) => row.id === id)!);
  const dpsRows = dpsIncluded.map((id) => weapons.find((row) => row.id === id)!);
  return {
    tolerancePct: WEAPON_BAND_TOLERANCE * 100,
    targetRatio: 1 + WEAPON_BAND_TOLERANCE,
    criterion:
      'Water passes when max/min <= 1.15 across all water-consuming weapons (special weapons included; only water-exempt Conductor excluded). DPS passes when max/min <= 1.15 across non-special water-consuming weapons.',
    waterIncluded,
    waterExcluded,
    dpsIncluded,
    dpsExcluded,
    water: summarizeBand(
      waterRows.map((row) => ({ id: row.id, value: row.liters })),
      WEAPON_BAND_TOLERANCE,
    ),
    dps: summarizeBand(
      dpsRows.map((row) => ({ id: row.id, value: row.dps })),
      WEAPON_BAND_TOLERANCE,
    ),
  };
}

function mutatorBandGroup(
  rows: readonly MutatorRow[],
  metric: 'slowdown' | 'amp',
  categories: readonly MutatorCategory[],
): MutatorBandGroup {
  const allowed = new Set(categories);
  const chosen = rows.filter((row) => allowed.has(row.category));
  const items = chosen.map((row) => ({
    id: row.id,
    value: (metric === 'slowdown' ? row.slowdownPct : row.ampPct) ?? Number.NaN,
  }));
  return {
    metric,
    ids: chosen.map((row) => row.id),
    band: summarizeBand(items, MUTATOR_BAND_TOLERANCE, true),
  };
}

/** Assert the mutator table covers every key in MUTATORS with a compatible carrier. */
export function assertMutatorPlans() {
  const ids = [
    ...MUTATOR_PLANS.map((plan) => plan.id),
    ...UNPLAYABLE_MUTATORS.map((item) => item.id),
  ].sort();
  const expected = Object.keys(MUTATORS).sort();
  if (ids.length !== expected.length || ids.some((id, i) => id !== expected[i]))
    throw new Error('MUTATOR_PLANS + UNPLAYABLE_MUTATORS must cover every MUTATORS key exactly once');
  for (const plan of MUTATOR_PLANS)
    if (compatible(plan.weapon, plan.id) !== plan.id)
      throw new Error(`${plan.id} is not compatible with ${plan.weapon}`);
  for (const item of UNPLAYABLE_MUTATORS)
    if (NOZZLE_ORDER.some((nozzle) => compatible(nozzle, item.id) === item.id))
      throw new Error(`${item.id} unexpectedly became compatible`);
  if (compatible('conductor', 'saver') === 'saver')
    throw new Error('Flow Saver must not fit Chain Conductor');
}

/** Run the full deterministic baseline: weapons, mutators, bands and sanity checks. */
export function measureBalance(): BalanceReport {
  assertMutatorPlans();
  const stationaryStd = new Map<BenchWeaponId, ScenarioResult>();
  const movingStd = new Map<BenchWeaponId, ScenarioResult>();
  const movingFree = new Map<number, ScenarioResult>();

  const stdStationary = (weapon: BenchWeaponId) => {
    let result = stationaryStd.get(weapon);
    if (!result) {
      result = runScenario({
        weapon,
        mutator: 'standard',
        range: BENCHMARK_RANGES[weapon],
        scenario: 'stationary',
      });
      stationaryStd.set(weapon, result);
    }
    return result;
  };
  const stdMoving = (weapon: BenchWeaponId) => {
    let result = movingStd.get(weapon);
    if (!result) {
      result = runScenario({
        weapon,
        mutator: 'standard',
        range: BENCHMARK_RANGES[weapon],
        scenario: 'moving',
      });
      movingStd.set(weapon, result);
    }
    return result;
  };
  const freeMoving = (range: number) => {
    let result = movingFree.get(range);
    if (!result) {
      result = runScenario({
        weapon: 'narrow',
        mutator: 'standard',
        range,
        scenario: 'moving',
        spray: false,
      });
      movingFree.set(range, result);
    }
    return result;
  };

  const weapons: WeaponRow[] = WEAPON_IDS.map((id) => {
    const result = stdStationary(id);
    return {
      id,
      label: NOZZLES[id].label,
      special: !!SPECIAL_WEAPONS[id],
      waterExempt: result.waterExempt,
      range: result.range,
      liters: result.liters,
      litersPerSecond: result.litersPerSecond,
      waterDeltaLiters: result.waterDelta,
      damage: result.damage,
      dps: result.dps,
      hits: result.hits,
      kills: result.kills,
      connected: result.connected,
      capacitorDrain: result.capacitorDrain,
      capacitorDrainPerSecond: result.capacitorDrainPerSecond,
      chargeEquivalentTiles: result.chargeEquivalentTiles,
      chargeEquivalentTilesPerSecond: result.chargeEquivalentTilesPerSecond,
      targetHpStart: result.targetHpStart,
      targetHpAfter: result.targetHpAfter,
    };
  });

  const mutators: MutatorRow[] = MUTATOR_PLANS.map((plan) => {
    const range = BENCHMARK_RANGES[plan.weapon];
    const baselineStationary = stdStationary(plan.weapon);
    const baselineMoving = stdMoving(plan.weapon);
    const free = freeMoving(range);
    const stationary =
      plan.id === 'standard'
        ? baselineStationary
        : runScenario({ weapon: plan.weapon, mutator: plan.id, range, scenario: 'stationary' });
    const moving =
      plan.id === 'standard'
        ? baselineMoving
        : runScenario({ weapon: plan.weapon, mutator: plan.id, range, scenario: 'moving' });
    const ampPct =
      baselineStationary.damage > 0 ? (stationary.damage / baselineStationary.damage - 1) * 100 : null;
    const slowdownPct =
      Math.abs(baselineMoving.progress) > 1e-9
        ? (1 - moving.progress / baselineMoving.progress) * 100
        : null;
    const slowdownVsFreePct =
      Math.abs(free.progress) > 1e-9 ? (1 - moving.progress / free.progress) * 100 : null;
    return {
      id: plan.id,
      label: MUTATORS[plan.id].label,
      weapon: plan.weapon,
      range,
      category: plan.category,
      inScope: plan.category !== 'baseline' && plan.category !== 'shape-utility',
      special: plan.special,
      note: plan.note,
      waterExempt: stationary.waterExempt,
      liters: stationary.liters,
      litersPerSecond: stationary.litersPerSecond,
      dps: stationary.dps,
      damage: stationary.damage,
      hits: stationary.hits,
      kills: stationary.kills,
      connected: stationary.connected,
      baselineDamage: baselineStationary.damage,
      baselineDps: baselineStationary.dps,
      ampPct,
      slowdownPct,
      slowdownVsFreePct,
      ccUptimePct: moving.ccUptimePct,
      baselineCcUptimePct: baselineMoving.ccUptimePct,
      progress: moving.progress,
      baselineProgress: baselineMoving.progress,
      freeProgress: free.progress,
      capacitorDrain: stationary.capacitorDrain,
      chargeEquivalentTiles: stationary.chargeEquivalentTiles,
    };
  });

  const waterExcluded: { id: BenchWeaponId; reason: string }[] = [];
  const dpsExcluded: { id: BenchWeaponId; reason: string }[] = [];
  for (const id of WEAPON_IDS) {
    if (id === 'conductor') {
      waterExcluded.push({ id, reason: 'water-exempt capacitor weapon' });
      dpsExcluded.push({
        id,
        reason: 'water-exempt capacitor weapon; dry DPS is debuff-only (10% damage plus slow/scramble)',
      });
    } else if (SPECIAL_WEAPONS[id]) {
      dpsExcluded.push({ id, reason: 'special (near-zero DPS allowed)' });
    }
  }

  const mutatorBands: MutatorBands = {
    tolerancePct: MUTATOR_BAND_TOLERANCE * 100,
    criterion:
      'CC slowdown passes when max/min <= 1.30 across cc-debuff and cc-debuff+damage-amp mutators; damage amp passes when max/min <= 1.30 across damage-amp and cc-debuff+damage-amp mutators. Each group evaluates only its own metric; shape-utility and baseline rows are excluded.',
    ccDebuff: mutatorBandGroup(mutators, 'slowdown', ['cc-debuff', 'cc-debuff+damage-amp']),
    damageAmp: mutatorBandGroup(mutators, 'amp', ['damage-amp', 'cc-debuff+damage-amp']),
  };

  const wet = runScenario({
    weapon: 'conductor',
    mutator: 'standard',
    range: BENCHMARK_RANGES.conductor,
    scenario: 'stationary',
    keepWet: true,
  });

  const issues: string[] = [];
  for (const row of weapons) {
    if (!row.connected) issues.push(`${row.id}: no damage registered`);
    if (row.kills > 0 || row.targetHpAfter <= 0) issues.push(`${row.id}: target died`);
    if (row.waterExempt) {
      if (row.liters !== 0 || row.waterDeltaLiters !== 0)
        issues.push(`${row.id}: water-exempt weapon spent water`);
      if (row.capacitorDrain <= 0) issues.push(`${row.id}: no capacitor drain`);
    } else {
      if (row.liters <= 0) issues.push(`${row.id}: zero water spend`);
      if (Math.abs(row.liters - row.waterDeltaLiters) > 1e-6)
        issues.push(`${row.id}: liters/tank mismatch`);
    }
  }
  for (const row of mutators) {
    if (row.kills > 0) issues.push(`${row.id}: target died`);
    if (row.inScope && !row.connected) issues.push(`${row.id}: in-scope mutator registered no damage`);
    if (row.slowdownPct === null || row.ampPct === null)
      issues.push(`${row.id}: incomplete mutator metric`);
  }

  return {
    harness: {
      version: 1,
      tickRate: TICKS_PER_SECOND,
      ticks: BENCHMARK_TICKS,
      intervalSeconds: INTERVAL_SECONDS,
      targetKind: TARGET_KIND,
      targetHp: SOFT_TARGET_HP,
      tankBypassLiters: TANK_BYPASS,
      patrolLegTicks: PATROL_LEG_TICKS,
      ranges: { ...BENCHMARK_RANGES },
      definitions: [
        'Ticks: exactly 1200 fixed 60 Hz steps (20 s) with spray held every tick.',
        'Stationary target: single Clerk (hardness 0), 100000 HP, fixed controller at the per-weapon range; no upgrades, gear, taps or other targets.',
        'Water: game.liters delta and player tank delta over the 20 s; tank starts at 10000 L and no refill occurs. Conductor is water-exempt and reports capacitor drain plus movement-equivalent tiles.',
        'DPS: (initial HP - final HP) / 20 s, equal to observed effective damage because the target cannot die.',
        'Hits: impact events with effective > 0 on the soft target; kills must be 0.',
        'Slowdown: moving soft Clerk patrols north/south in 50-tick legs around the benchmark point with wetness held at 1 each tick. slowdownPct = (1 - mutator progress / standard-same-weapon progress) * 100; positive means slower than standard. slowdownVsFreePct uses a no-spray run at the same patrol point. ccUptimePct is the tick share with slow/held/stun or scramble active.',
        'Damage amp: ampPct = (mutator stationary damage / standard-same-weapon stationary damage - 1) * 100; negative means damage reduction.',
        'Weapon water band: max/min <= 1.15 across all water-consuming weapons, including special weapons W01/W03/W06; only water-exempt Conductor is excluded. DPS band: max/min <= 1.15 across non-special water-consuming weapons (W01/W03/W06 specials and Conductor excluded; Conductor dry DPS is a debuff baseline, while its wet supplementary run shows the significant damage). Outliers report excess/deficit relative to the feasible max/min interval.',
        'Mutator bands: cc-debuff slowdown = cc-debuff and cc-debuff+damage-amp categories, max/min <= 1.30 on slowdownPct; damage-amp amp = damage-amp and cc-debuff+damage-amp categories, max/min <= 1.30 on ampPct. Each group evaluates only its own metric; shape-utility and baseline are excluded. Values <= 0 or mixed signs fail the ratio test and are reported against a ±15% mean band.',
      ],
    },
    weaponBand: weaponBand(weapons, waterExcluded, dpsExcluded),
    weapons,
    mutatorBands,
    mutators,
    unplayableMutators: UNPLAYABLE_MUTATORS.map((item) => ({
      id: item.id,
      label: MUTATORS[item.id].label,
      reason: item.reason,
    })),
    supplementary: {
      conductorWet: {
        damage: wet.damage,
        dps: wet.dps,
        hits: wet.hits,
        capacitorDrain: wet.capacitorDrain,
        chargeEquivalentTiles: wet.chargeEquivalentTiles,
      },
    },
    sanity: { ok: issues.length === 0, issues },
  };
}
