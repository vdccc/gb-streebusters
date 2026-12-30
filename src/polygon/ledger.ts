import type { TrialEvent, TrialObserver } from './events';

function invalid(event: TrialEvent, reason: string): never {
  throw new Error(`Trial event ${event.seq} at tick ${event.tick}: ${reason}`);
}

function checkImpact(event: Extract<TrialEvent, { kind: 'impact' }>) {
  const { attempted, mitigated, absorbed, effective, overkill, before, after, killed } = event;
  const least = Math.min(before, after, attempted, mitigated, absorbed, effective, overkill);
  const tolerance = 16 * Number.EPSILON * Math.max(1, before, attempted);
  const raw = attempted - mitigated;
  const accounted = absorbed + effective + overkill;

  if (!Number.isFinite(raw + accounted + before + after) || least < 0) {
    invalid(event, 'invalid damage or HP');
  }
  if (Math.abs(before - after - effective) > tolerance || Math.abs(raw - accounted) > tolerance) {
    invalid(event, `unbalanced damage for ${event.pool}:${event.poolId}`);
  }
  if (killed !== (before > 0 && after === 0) || (after > 0 && overkill > tolerance)) {
    invalid(event, 'inconsistent lethal hit');
  }
}

/** A recorded trial retains ordered detail; batch runs can stream straight into metrics. */
export class Ledger implements TrialObserver {
  private readonly records: TrialEvent[] = [];
  private lastTick = 0;
  private lastSeq = -1;

  constructor(
    private readonly sink?: TrialObserver,
    private readonly retain = true,
  ) {}

  get events(): readonly TrialEvent[] {
    return this.records;
  }

  record(event: TrialEvent) {
    if (!Number.isSafeInteger(event.seq) || event.seq <= this.lastSeq)
      invalid(event, 'invalid sequence');
    if (!Number.isSafeInteger(event.tick) || event.tick < this.lastTick) invalid(event, 'invalid tick');
    if (event.kind === 'impact') checkImpact(event);
    if (event.kind === 'resource') {
      const { before, after, overflow = 0 } = event;
      if (!Number.isFinite(before + after + overflow) || overflow < 0)
        invalid(event, 'invalid resource');
    }

    this.sink?.record(event);
    if (this.retain) {
      const nested = event.kind === 'edit' || event.kind === 'decision';
      this.records.push(nested ? structuredClone(event) : { ...event });
    }
    this.lastTick = event.tick;
    this.lastSeq = event.seq;
  }
}
