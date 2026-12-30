export type ActorId = number | string;
export type PoolKind = 'unit' | 'yokaiPart' | 'coupling' | 'device' | 'mech' | 'property' | 'build';

export interface Attribution {
  readonly owner: ActorId;
  readonly source: string;
  readonly activation: number;
  readonly parent: number | null;
  readonly root: number;
  readonly slot?: number;
  readonly rank?: number;
  readonly secondary?: boolean;
}

export interface DamageResult {
  attempted: number;
  mitigated: number;
  absorbed: number;
  effective: number;
  overkill: number;
  killed: boolean;
}

export type Resource = 'water' | 'cart' | 'hp' | 'cp' | 'xp' | 'bottles' | 'tank';
export type TrialDetail =
  | ({
      kind: 'impact';
      pool: PoolKind;
      poolId: ActorId;
      before: number;
      after: number;
      reason?: string;
      direct?: boolean;
      manual?: boolean;
      wet?: boolean;
      rust?: boolean;
    } & DamageResult)
  | { kind: 'resource'; resource: Resource; before: number; after: number; overflow?: number }
  | {
      kind: 'action';
      result: 'requested' | 'accepted' | 'rejected' | 'cancelled' | 'ready' | 'proc';
      reason?: string;
      cost?: number;
    }
  | { kind: 'status'; status: string; duration: number; distance?: number; enabler?: number }
  | { kind: 'spawn' | 'arrival'; role: string; opportunity: string; cost: number }
  | {
      kind: 'intent';
      state: 'warn' | 'lock' | 'commit' | 'interrupt' | 'cancel' | 'release';
      duration: number;
    }
  | { kind: 'death'; pool: PoolKind; poolId: ActorId }
  | { kind: 'phase'; phase: string; wave: number }
  | { kind: 'decision'; choice: string; options?: readonly string[] }
  | { kind: 'edit'; key: string; before: unknown; after: unknown };

export type TrialEvent = Readonly<
  TrialDetail &
    Attribution & {
      tick: number;
      seq: number;
      actorId: ActorId;
      targetId: ActorId;
    }
>;

export interface TrialObserver {
  record(event: TrialEvent): void;
}
