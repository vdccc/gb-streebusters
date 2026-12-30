import type { ActorId, Attribution, PoolKind, Resource, TrialDetail, TrialObserver } from './events';

type Source = string | Attribution;

type ImpactOptions = Partial<
  Pick<
    Extract<TrialDetail, { kind: 'impact' }>,
    'poolId' | 'mitigated' | 'absorbed' | 'reason' | 'direct' | 'manual' | 'wet' | 'rust'
  >
> & { actorId?: ActorId };

/** One per observed game. Call at mutation sites, never from presentation signals. */
export class Observation {
  private seq = 0;
  private activation = 0;

  constructor(
    private readonly observer: TrialObserver,
    private readonly tick: () => number,
  ) {}

  /** Keep this value on the projectile or effect until its last descendant resolves. */
  activate(
    owner: ActorId,
    source: string,
    parent?: Attribution,
    slot = parent?.slot,
    rank = parent?.rank,
  ): Attribution {
    const activation = ++this.activation;
    return {
      owner,
      source,
      activation,
      parent: parent?.activation ?? null,
      root: parent?.root ?? activation,
      slot,
      rank,
      secondary: !!parent,
    };
  }

  emit(source: Source, targetId: ActorId, detail: TrialDetail, actorId?: ActorId) {
    const origin = typeof source === 'string' ? this.activate(actorId ?? 'mech', source) : source;
    this.observer.record({
      ...origin,
      ...detail,
      tick: this.tick(),
      seq: this.seq++,
      actorId: actorId ?? origin.owner,
      targetId,
    });
  }

  resource(
    source: Source,
    resource: Resource,
    before: number,
    after: number,
    targetId: ActorId = 'mech',
    overflow = 0,
  ) {
    if (before === after && overflow === 0) return;
    this.emit(source, targetId, { kind: 'resource', resource, before, after, overflow });
  }

  /** For legacy mutations. Supply mitigation explicitly when a lethal hit was capped at zero. */
  impact(
    source: Source,
    pool: PoolKind,
    targetId: ActorId,
    before: number,
    after: number,
    attempted: number,
    options?: ImpactOptions,
  ) {
    const { actorId, poolId = targetId, absorbed = 0, mitigated, ...flags } = options ?? {};
    const origin = typeof source === 'string' ? this.activate(actorId ?? 'mech', source) : source;
    const lost = before - after;
    const effective = Math.max(0, before) - Math.max(0, after);
    const killed = before > 0 && after <= 0;
    const reduction = mitigated ?? (after === 0 ? 0 : Math.max(0, attempted - absorbed - lost));
    const excess = attempted - reduction - absorbed - effective;

    this.emit(
      origin,
      targetId,
      {
        kind: 'impact',
        pool,
        poolId,
        before: Math.max(0, before),
        after: Math.max(0, after),
        attempted,
        mitigated: reduction,
        absorbed,
        effective,
        overkill: killed ? Math.max(0, excess) : 0,
        killed,
        ...flags,
      },
      actorId,
    );
    if (killed) this.emit(origin, targetId, { kind: 'death', pool, poolId }, actorId);
  }
}
