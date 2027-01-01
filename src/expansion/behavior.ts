import type { Coupling } from './receiver';
import type { Shapes } from './mod-shapes';
import type { Enemy, Input, Point, ThreatBolt } from '../model';
import type { CombatContext } from './contracts';
import type { ExpansionId } from './ids';
import type { Salvage } from '../survivors';

export type Knob = {
  kind: 'number';
  name: string;
  unit: string;
  shipped: number;
  min: number;
  max: number;
  step: number;
  timing: 'live' | 'nextCast' | 'nextSpawn' | 'reset';
};
export function knob(
  name: string,
  unit: string,
  shipped: number,
  min = 0,
  max = 600,
  step = 1,
  timing: Knob['timing'] = 'nextCast',
): Knob {
  return { kind: 'number', name, unit, shipped, min, max, step, timing };
}
export interface Frame {
  input: Input;
  aim: Point;
  held: boolean;
  selected: boolean;
  paid: boolean;
  rank: number;
  actor?: Enemy;
}
export interface Pattern {
  washWidth?: number;
  shapes?: Shapes;
  bendAt?: number;
  rearScale?: number;
  angles: readonly number[];
  damage: number;
  push: number;
  width: number;
  reach: number;
  spread: number;
  propDamage: number;
  gap: boolean;
  rotorPhase: number;
  rotorRadius: number;
  pierce: number;
  secondaryScale: number;
  heading: number;
  cost: number;
  recoil: number;
}
export interface ContactEvent {
  paidSlot?: 0 | 1;
  modifier?: string;
  heading?: number;
  target: Enemy;
  damage: number;
  push: number;
  secondary: boolean;
  direct: boolean;
  source: string;
  from: Point;
}
export interface Mechanic {
  faceImpact?(ctx: CombatContext, face: Coupling, damage: number): number;
  wash?(ctx: CombatContext, from: Point, ux: number, uz: number, distance: number, width: number): void;
  contact?(ctx: CombatContext, poolId: string | number): number;
  approach?(ctx: CombatContext, unit: Enemy): void;
  property?(ctx: CombatContext, index: number, loss: number): void;
  absorb?(ctx: CombatContext, damage: number): number;
  dodge?(ctx: CombatContext): void;
  redirect?(
    ctx: CombatContext,
    actor: Enemy,
    pattern: { offsets: readonly number[]; windup: number; travel: number },
  ): Point | undefined;
  ability?(ctx: CombatContext, source: 'pulse' | 'counterjet'): void;
  afterPulse?(ctx: CombatContext, survivors: readonly Enemy[], push: (unit: Enemy) => void): void;
  preMove?(ctx: CombatContext, frame: Frame): void;
  postMove?(ctx: CombatContext, frame: Frame): void;
  fire?(ctx: CombatContext, frame: Frame): void;
  pattern?(ctx: CombatContext, frame: Frame, pattern: Pattern): void;
  impact?(ctx: CombatContext, event: ContactEvent): void;
  wreck?(ctx: CombatContext, unit: Enemy, source: string): void;
  pickup?(ctx: CombatContext, drop: Salvage): void;
  draw?(ctx: CombatContext, liters: number): void;
  intercept?(ctx: CombatContext, bolt: ThreatBolt): boolean;
  intent?(ctx: CombatContext, frame: Frame): void;
  settle?(ctx: CombatContext, frame: Frame): void;
  endWave?(ctx: CombatContext): void;
}
export interface Entry {
  label: string;
  description: string;
  tuning: Record<string, Knob>;
  behavior: { create(): Mechanic };
}
export type Family<I extends ExpansionId> = Readonly<Record<I, Entry>>;
export function settings<T extends Record<string, Entry>>(entries: T) {
  return Object.fromEntries(Object.entries(entries).map(([id, entry]) => [id, entry.tuning])) as {
    [K in keyof T]: T[K]['tuning'];
  };
}
