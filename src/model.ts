import type { Attribution } from './polygon/events';
import type { FlightPose } from './flight';
import type { DefenseFlights } from './defense-flights';
import type { DispatchPlan } from './expansion/dispatch';
import type { Rules } from './rules';
import type { Device, Status } from './expansion/contracts';
import type { MachineId } from './expansion/ids';
import type { ExtraDistrict } from './progression';
import type { SpiderCrane } from './spider-crane';
import type { Footprint } from './expansion/contracts';
import type { Cover } from './expansion/contacts';
import type { Berth } from './landing';
import type { HoseLane, Mutator, NozzleId } from './nozzles';

export type Point = { x: number; z: number };
export type Surrounding = 'island' | 'canyon';
export type District = 'croatia' | 'europe' | 'canada' | ExtraDistrict;
export type Phase = 'prep' | 'combat' | 'upgrade' | 'eviction' | 'defeat' | 'summary';
export type Ground = 'road' | 'paving' | 'garden' | 'rail' | 'construction';
export type EnemyKind =
  | MachineId
  | 'clerk'
  | 'courier'
  | 'sludge'
  | 'dozer'
  | 'inspector'
  | 'drone'
  | 'replicator'
  | 'developer'
  | 'permit'
  | 'fund'
  | 'market';
export type BuildKind = 'planter' | 'barrier' | 'sprinkler' | 'tap' | 'cabinet';
export type UpgradeId =
  | 'width'
  | 'reach'
  | 'force'
  | 'tank'
  | 'refill'
  | 'recycle'
  | 'sprinkler'
  | 'barrier'
  | 'permit'
  | 'economy'
  | 'reserve'
  | 'helper';

export interface Tile extends Point {
  ground: Ground;
  dirt: number;
  wet: number;
  claimed: boolean;
  solid: boolean;
  landingFile?: true;
  shotTransparent?: true;
  reserved?: true;
}

export interface Building extends Point {
  w: number;
  d: number;
  style: number;
}

export interface Objective extends Building {
  name: string;
  hp: number;
  capacity: number;
  construction?: boolean;
}

export interface Tap extends Point {
  active: boolean;
}

export interface DistrictMap {
  demolished?: boolean;
  surrounding: Surrounding;
  district: District;
  tiles: Tile[];
  buildings: Building[];
  objectives: Objective[];
  taps: Tap[];
  gates: Point[];
  berths: readonly Berth[];
  helper: Point;
  start: Point;
}

export interface Player extends Point {
  hp: number;
  water: number;
  tank: number;
  /** Chain Conductor capacitor reserve, 0..CONDUCTOR_CAPACITOR_MAX. Recharged by movement while not firing. */
  capacitor: number;
  pulseCooldown: number;
  perfectFlash: number;
  /** Seconds until Counterjet can fire again. */
  burstCooldown: number;
  dashTime: number;
  dashCooldown: number;
  /** 0: first dash, 1: follow-up earned, 2: follow-up spent. */
  dashChain: number;
  /** Age at the start of this movement step, or Infinity outside a dash. */
  dashAge: number;
  dodged: boolean;
  dodgeFlash: number;
  /** Shared ground velocity; walking, thrust and coasting never exchange or reset it. */
  glideVelocity: Point;
  thrusting: boolean;
  boosted: boolean;
  gliding: boolean;
  refilling: boolean;
  hurt: number;
  aim: Point;
  moving: boolean;
  spraying: boolean;
  streamEnd: Point;
  nozzle: NozzleId;
  mutator: Mutator;
  hammerCharge?: number;
  rounds?: (Point & {
    ux: number;
    uz: number;
    travel: number;
    range: number;
    width: number;
    damage: number;
    mass: number;
    speed: number;
    pressure: number;
    /** Pressure buff at launch; flight keeps its own profile through swaps. */
    force?: number;
    slot: 0 | 1;
    activation?: Attribution;
  })[];
  railShot?: { from: Point; at: Point; age: number };
  streamLanes: HoseLane[];
}

/** A locked ground target and the five projected bot landing sites. */
export interface AirDrop extends Point {
  id: number;
  remaining: number;
  duration: number;
  sites: readonly Point[];
}

export interface ThreatFan {
  from: Point;
  heading: number;
  duration: number;
  rays: readonly { dx: number; dz: number; length: number }[];
}

export interface FlameJet extends Point {
  mass: number;
  speed: number;
  scale?: number;
  duration?: number;
  height?: number;
  dx: number;
  dz: number;
  length: number;
  age: number;
  clash?: number;
}

export interface ThreatBolt extends Point {
  mass: number;
  speed: number;
  travel?: number;
  ownerId?: number;
  returned?: boolean;
  dx: number;
  dz: number;
}

export interface Enemy extends Point {
  roller?: boolean;
  roll?: { dx: number; dz: number; left: number; length: number };
  airdropped?: boolean;
  landed?: boolean;
  id: number;
  kind: EnemyKind;
  hp: number;
  capacity: number;
  /** Stable manufacture code: paint, chassis proportions and optional fittings. */
  livery: number;
  facing: number;
  /** Normalized soaked wetness, 0..1; stays above zero while the hull is soaked. */
  wet: number;
  /** Continuous water exposure progress, 0..1, before the hull becomes soaked. */
  soak?: number;
  /** Last simulation step that applied water exposure; runtime only. */
  soakTick?: number;
  /** Simulation time (seconds) when Conductor scrambling ends; runtime only. */
  scrambleUntil?: number;
  /** Random unit walk direction assigned by the latest zap pulse; runtime only. */
  scrambleDx?: number;
  scrambleDz?: number;
  /** Panic walk speed in tiles/second; runtime only. */
  scrambleSpeed?: number;
  /** Seconds of direct hose exposure stored by Rust Injector. */
  corrosion?: number;
  stun?: number;
  windup: number;
  impact?: Point;
  threat?: ThreatFan;
  open?: boolean;
}

export interface Deployable extends Point {
  primed?: boolean;
  kind: BuildKind;
  chargeCooldown?: number;
  hp: number;
  capacity: number;
}

export type Signal =
  | 'intercept'
  | 'flyover'
  | 'airdrop'
  | 'rotors'
  | 'hoist'
  | 'spring'
  | 'latch'
  | 'foghorn'
  | 'landing-ramp'
  | 'spool'
  | 'crash'
  | 'volley'
  | 'railshot'
  | 'shrapnel'
  | 'spray'
  | 'glide'
  | 'dash'
  | 'dodge'
  | 'graze'
  | 'perfect'
  | 'relay'
  | 'wake'
  | 'compress'
  | 'arc'
  | 'crackle'
  | 'clack'
  | 'skid'
  | 'ram'
  | 'burst'
  | 'pulse'
  | 'echo'
  | 'counterjet'
  | 'splash'
  | 'waterHit'
  | 'sludge'
  | 'shutdown'
  | 'hit'
  | 'refill'
  | 'build'
  | 'claim'
  | 'wave'
  | 'upgrade'
  | 'stamp'
  | 'defeat';
export type GameEvent = {
  kind: Signal;
  echoHop?: number;
  at: Point;
  strength?: number;
  from?: Point;
  /** Terrain-clipped outline for a single Counterjet release. */
  fan?: readonly Point[];
  /** Direct-chain count at this exact contact, even inside a multi-kill frame. */
  streak?: number;
  lethalRam?: boolean;
  lane?: number;
  nozzle?: NozzleId;
};
export type Notice = {
  speaker: string;
  text: string;
  subtitle?: boolean;
  grant?: true;
  policy?: true;
};
export type ContextAction = {
  kind: 'refill' | 'repair' | 'helper' | 'pickup';
  label: string;
};

export interface Score {
  total: number;
  waves: number;
  clean: number;
  defense: number;
  efficiency: number;
  chain: number;
}

export interface CallStatus {
  target: number;
  missed: number;
  limit: number;
}

export interface GameView {
  readonly splashes: readonly FlightPose[];
  readonly receiver?: SpiderCrane;
  readonly effects?: readonly Footprint[];
  readonly intents?: readonly Footprint[];
  readonly covers?: readonly Cover[];
  readonly statuses?: ReadonlyMap<number, Status>;
  readonly devices?: readonly Device[];
  readonly dispatch?: DispatchPlan;
  readonly rules?: Rules;
  readonly yokai?: import('./yokai').Yokai;
  readonly route: number;
  readonly streak?: import('./streak').ScrapStreak;
  readonly survivors?: import('./survivors').FieldKit;
  readonly scrap?: import('./enemy-scrap').EnemyScrap;
  readonly scenery?: import('./destruction').StreetScenery;
  call: CallStatus | null;
  map: DistrictMap;
  player: Player;
  phase: Phase;
  timer: number;
  wave: number;
  short: boolean;
  pressure: number;
  points: number;
  readonly kickturnsRemaining?: number;
  readonly emergencyTanks?: number;
  readonly emergencyTankLimit?: number;
  readonly mechRepairHealth: number;
  propertyRepairCost(index?: number): number;
  readonly canRepairMech: boolean;
  enemies: readonly Enemy[];
  readonly airdrops?: readonly AirDrop[];
  readonly landings?: readonly import('./landing').LandingCraft[];
  readonly threats?: readonly ThreatBolt[];
  readonly flights?: readonly FlightPose[];
  readonly defenseFlights?: Pick<DefenseFlights, 'sprays' | 'siege'>;
  readonly echoFronts?: readonly (Point & { radius: number; reach: number })[];
  readonly flameJet?: FlameJet;
  deployables: readonly Deployable[];
  forecast: string;
  events: readonly GameEvent[];
  notice: Notice | null;
  interaction: ContextAction | null;
  build: BuildKind | null;
  placement: { at: Point; valid: boolean; linked: boolean } | null;
  choices: readonly UpgradeId[];
  levels: Readonly<Record<UpgradeId, number>>;
  pickup: Point | null;
  stamp: number;
  evicted: boolean;
  score: Score;
  disabled: number;
  liters: number;
  completed: number;
}

export type Input = {
  x: number;
  z: number;
  aim: Point;
  spray: boolean;
  /** Legacy input; taps refill automatically. */
  refill?: boolean;
  glide?: boolean;
  /** One-step press during an existing Glide. */
  dash?: boolean;
  /** One-step Counterjet press, not a held button. */
  burst: boolean;
  pulse: boolean;
};
