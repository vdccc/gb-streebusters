import type { Point } from '../model';

export type CranePartId = 1 | 2 | 3;

export interface Coupling extends Point {
  readonly id: CranePartId;
  readonly radius: number;
  readonly maxHp: number;
  readonly wet: 0;
  hp: number;
  /** Corrosion exposure in seconds, capped at FULL_RUST. */
  corrosion?: number;
  /** Seconds before corrosion fades after the last exposure. */
  rustHold?: number;
  /** Latches the rank IV rust stun until corrosion fully fades. */
  rustStunned?: boolean;
  /** Effective Rust Injector rank (or Oxygenic's fallback level). */
  rustRank?: number;
  /** Remaining immobilisation in seconds. */
  stun?: number;
}
