import type { Deployable, Enemy, Objective, Player, Point } from '../model';
import type { ActorId, Attribution, DamageResult, PoolKind } from '../polygon/events';
import type { Observation } from '../polygon/observe';
import type { Yokai, YokaiPart } from '../yokai';

type Health = { hp: number };
type Handle<K extends PoolKind, T extends Health> = {
  readonly kind: K;
  readonly id: ActorId;
  readonly poolId: ActorId;
  readonly geometry: Readonly<Point & { radius?: number }>;
  readonly owner: T;
};

export type Target =
  | Handle<'unit', Enemy & { directHit?: number }>
  | (Handle<'yokaiPart', YokaiPart> & { readonly boss: Yokai })
  | (Handle<'coupling', Health> & { readonly damage: (amount: number) => void })
  | Handle<'device', Health>
  | Handle<'mech', Player>
  | Handle<'property', Objective>
  | Handle<'build', Deployable>;

export interface Hit {
  readonly source: Attribution | string;
  readonly amount: number;
  /** After armor, before finite shields and HP clipping. */
  readonly applied?: number;
  /** Legacy hulls retain negative HP until Fight settles the wreck. */
  readonly signed?: boolean;
  readonly shield?: Health;
  readonly reason?: string;
  readonly manual?: boolean;
  readonly direct?: boolean;
  readonly wet?: boolean;
  readonly rust?: boolean;
  readonly exposure?: number;
  readonly railgun?: boolean;
}

/** Fight owns shove, interrupts and status timers. Only this adapter writes HP. */
export function applyHit(target: Target, hit: Hit, observer?: Observation): DamageResult {
  const { owner, kind, id, poolId } = target;
  const before = owner.hp;
  let applied = hit.applied ?? hit.amount;
  let attempted = Math.max(hit.amount, applied);
  if (before <= 0) applied = 0;
  if (kind === 'yokaiPart' && hit.railgun) applied *= 0.4;
  const absorbed = hit.shield ? Math.min(applied, hit.shield.hp) : 0;
  if (hit.shield && absorbed) hit.shield.hp -= absorbed;
  const damage = applied - absorbed;

  if (kind === 'unit' && before > 0) {
    if (hit.direct) owner.directHit = 0.95;
    if (hit.wet) owner.wet = 1;
  }
  if (damage > 0) {
    if (kind === 'yokaiPart') {
      target.boss.damage(owner, damage, hit.rust ? hit.exposure : 0, null);
    } else if (kind === 'coupling') target.damage(damage);
    else owner.hp = kind === 'unit' && hit.signed ? before - damage : Math.max(0, before - damage);
  }

  const after = owner.hp;
  const effective = Math.max(0, before) - Math.max(0, after);
  const killed = before > 0 && after <= 0;
  // Closed faces and guarded parts ignore damage; a rust execution can exceed the shot.
  if (kind === 'coupling' || kind === 'yokaiPart') {
    if (effective === 0) applied = absorbed;
    // Include a coupling's sub-epsilon remainder in its lethal shot, just as
    // a corrosion execution includes the HP it actually removed.
    if (killed && effective > damage) {
      applied = effective + absorbed;
      attempted = Math.max(attempted, applied);
    }
  }
  const mitigated = attempted - applied;
  const overkill = killed ? Math.max(0, applied - absorbed - effective) : 0;
  observer?.impact(hit.source, kind, id, before, after, attempted, {
    poolId,
    mitigated,
    absorbed,
    reason: hit.reason,
    direct: hit.direct,
    manual: hit.manual,
    wet: hit.wet,
    rust: hit.rust,
  });
  return { attempted, mitigated, absorbed, effective, overkill, killed };
}

interface Lane<T> {
  target: T;
  scale: number;
  lane: number;
  mask: number;
  contacts: number;
}

/** Reuse the short hit list across casts; resolve only after all lanes have clipped. */
export class StrongestLanes<T extends { id: ActorId; poolId?: ActorId }> {
  private readonly indices = new Map<ActorId, number>();
  private readonly active: Lane<T>[] = [];
  private readonly spare: Lane<T>[] = [];

  get winners(): readonly Readonly<Lane<T>>[] {
    return this.active;
  }

  clear() {
    this.indices.clear();
    while (this.active.length) this.spare.push(this.active.pop()!);
  }

  add(target: T, scale = 1, lane = 0, poolId = target.poolId ?? target.id) {
    const index = this.indices.get(poolId);
    let winner: Lane<T>;
    if (index === undefined) {
      winner = this.spare.pop() ?? { target, scale, lane, mask: 0, contacts: 0 };
      winner.mask = 1 << lane;
      winner.contacts = 1;
      this.indices.set(poolId, this.active.length);
      this.active.push(winner);
    } else {
      winner = this.active[index];
      if (!(winner.mask & (1 << lane))) {
        winner.mask |= 1 << lane;
        winner.contacts++;
      }
      if (winner.scale > scale || (winner.scale === scale && winner.lane <= lane)) return;
    }
    winner.target = target;
    winner.scale = scale;
    winner.lane = lane;
  }
}
