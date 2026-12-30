import type { BuildKind, ContextAction, Input, Phase, Point, UpgradeId } from '../model';
import type { NozzlePair } from '../nozzle-pair';
import type { RuleEdit } from '../rules';
import type { FieldCard } from '../survivors';

export interface TapeClock {
  readonly phase: Phase;
  readonly combatTick: number;
}

/** Spawn IDs reference immutable recipes in the trial schedule. */
export type TapeAction =
  | { kind: 'swap'; slot: 0 | 1 }
  | { kind: 'equipment'; pair: NozzlePair }
  | { kind: 'upgrade'; upgrade: UpgradeId }
  | { kind: 'openDraft' | 'reroll' | 'later' }
  | { kind: 'choose'; card: FieldCard }
  | { kind: 'purchase'; item: BuildKind | 'bottle' }
  | { kind: 'place'; build: BuildKind; at: Point }
  | { kind: 'repair'; target: 'mech' | number }
  | { kind: 'interact'; interaction: ContextAction['kind'] }
  | { kind: 'bottle' }
  | { kind: 'spawn'; id: string }
  | { kind: 'policy'; command: string; target?: string; at?: Point }
  | { kind: 'edit'; edits: readonly RuleEdit[] }
  | { kind: 'skip' | 'pause' | 'resume' };

export type TapeEntry = TapeClock & { readonly seq: number } & (
    | { kind: 'step'; input: Input }
    | TapeAction
  );

export class Tape {
  private readonly records: TapeEntry[] = [];

  get entries(): readonly TapeEntry[] {
    return this.records;
  }

  /** Capture resolved world input immediately before Game.step, including prep. */
  step({ phase, combatTick }: TapeClock, input: Input) {
    const { x, z, aim, spray, refill, glide, dash, burst, pulse } = input;
    this.records.push({
      seq: this.records.length,
      phase,
      combatTick,
      kind: 'step',
      input: { x, z, aim: { x: aim.x, z: aim.z }, spray, refill, glide, dash, burst, pulse },
    });
  }

  action({ phase, combatTick }: TapeClock, action: TapeAction) {
    this.records.push({ ...structuredClone(action), seq: this.records.length, phase, combatTick });
  }
}

/** Return true only if the action or simulation step actually completed. */
export interface PlaybackTarget extends TapeClock {
  action(action: TapeAction): true | string | false;
  step(input: Input): true | string | false;
}

export class TapeError extends Error {
  constructor(
    readonly index: number,
    detail: string,
  ) {
    super(`tape[${index}]: ${detail}`);
  }
}

export class TapeCursor {
  private cursor = 0;
  private failure?: TapeError;

  constructor(private readonly entries: readonly TapeEntry[]) {}

  get index() {
    return this.cursor;
  }

  /** Drain leading actions and at most one step. A trailing paused prefix is valid. */
  advance(target: PlaybackTarget): boolean {
    if (this.failure) throw this.failure;
    while (this.cursor < this.entries.length) {
      const entry = this.entries[this.cursor];
      if (!entry || entry.seq !== this.cursor) this.stop('missing or out-of-order record');
      if (target.phase !== entry.phase || target.combatTick !== entry.combatTick) {
        this.stop(
          `expected ${entry.phase}@${entry.combatTick}, got ${target.phase}@${target.combatTick}`,
        );
      }
      this.consume(target, entry);
      this.cursor++;
      if (entry.kind === 'step') return true;
    }
    return false;
  }

  private consume(target: PlaybackTarget, entry: TapeEntry) {
    let result;
    try {
      result = entry.kind === 'step' ? target.step(entry.input) : target.action(entry);
    } catch (error) {
      this.stop(`${entry.kind}: ${String(error)}`);
    }
    if (result !== true) this.stop(`${entry.kind}: ${result || 'blocked'}`);
  }

  private stop(detail: string): never {
    this.failure = new TapeError(this.cursor, detail);
    throw this.failure;
  }
}
