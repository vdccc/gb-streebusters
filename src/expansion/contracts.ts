import type { YokaiPart } from '../yokai';
import type { Coupling } from './receiver';
import type { IntentLock } from './intents';
import type { Game } from '../game';
import type { Enemy, Point, Signal } from '../model';
import type { Observation } from '../polygon/observe';
import type { Cover } from './contacts';
import type { ExpansionId } from './ids';

export type CombatHook =
  | 'preMove'
  | 'postMove'
  | 'fire'
  | 'intercept'
  | 'impact'
  | 'wreck'
  | 'pickup'
  | 'draw'
  | 'intent'
  | 'settle'
  | 'endWave';

/** Definitions are shared; only the state argument belongs to a particular run. */
export type Behavior<Context, State, Events extends Partial<Record<CombatHook, unknown>>> = {
  readonly [Hook in keyof Events & CombatHook]: (
    ctx: Context,
    state: State,
    event: Events[Hook],
  ) => void;
};

export interface Definition<Tuning extends object, Hooks extends object> {
  readonly label: string;
  readonly description: string;
  readonly tuning: Readonly<Tuning>;
  readonly behavior: Readonly<Hooks>;
}

export type Definitions<Id extends ExpansionId, Entry extends Definition<object, object>> = Readonly<
  Record<Id, Entry>
>;

export interface Footprint extends Point {
  id: number;
  source: ExpansionId;
  shape: 'line' | 'disk' | 'ring' | 'box';
  end: Point;
  radius: number;
  remaining: number;
  duration: number;
  target?: number;
}

export interface CombatContext {
  readonly game: Game;
  readonly rules: Game['rules'];
  readonly tick: number;
  readonly player: Game['player'];
  readonly slot: 0 | 1;
  readonly units: readonly Enemy[];
  readonly bossTargets: readonly (YokaiPart | Coupling)[];
  readonly lights: readonly Enemy[];
  readonly covers: readonly Cover[];
  readonly bolts: Game['threats'];
  readonly observe?: Observation;
  readonly modifiers: {
    steer?: number;
    cutThrust?: boolean;
    retracing?: boolean;
    film?: boolean;
    walk: number;
    drift: number;
    recoil: number;
    ram: number;
    guard: number;
    decoy?: Point;
    waspDisabled: boolean;
  };
  readonly devices: Device[];
  readonly statuses: Map<number, Status>;
  status(unit: Enemy): Status;
  shoot(actor: Enemy, from: Point, to: Point, damage: number, speed: number, bank?: Point): void;
  reserve(lock: IntentLock): boolean;
  release(actorId: number): void;
  removeBolt(bolt: Game['threats'][number]): void;
  hurt(amount: number, source: ExpansionId): void;
  refund(liters: number, source: ExpansionId): number;
  dismiss(unit: Enemy): void;
  clip(from: Point, to: Point, radius?: number, motion?: boolean | number): number;
  visible(from: Point, to: Point): boolean;
  spend(liters: number, source: string): boolean;
  heal(target: { hp: number; capacity: number }, amount: number): number;
  hit(
    target: Enemy | Coupling | Device | YokaiPart,
    damage: number,
    source: ExpansionId,
    push?: number,
    from?: Point,
    direct?: boolean,
    /** A delayed detonation retains direct damage credit, but isn't another projectile contact. */
    contact?: boolean,
  ): void;
  /** Feed water exposure (seconds) into the enemy soak meter. */
  wet(target: Enemy, exposure: number): void;
  move(target: Point, dx: number, dz: number, radius: number): void;
  effect(mark: Footprint): void;
  intent(mark: Footprint): void;
  signal(kind: Signal, at: Point, strength?: number): void;
}

export interface Device extends Point {
  id: number;
  source: ExpansionId;
  owner: number;
  radius: number;
  hp: number;
  remaining: number;
  pushable?: boolean;
}

export interface Status {
  slowUntil?: number;
  slow?: number;
  heldUntil?: number;
  speed?: number;
  speedUntil?: number;
  braceUntil?: number;
  route?: Point;
  routeUntil?: number;
  received?: boolean;
  shieldUntil?: number;
  arcShield?: boolean;
  floorShield?: boolean;
  markedUntil?: number;
  lure?: Point;
  lureUntil?: number;
  property?: number;
  propertyUntil?: number;
  commitTick?: number;
  aim?: Point;
  exit?: boolean;
  attacking?: boolean;
  phase?: string;
  remaining?: number;
}
