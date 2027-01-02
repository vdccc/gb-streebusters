import { metrics, type TrialMetrics } from './metrics';
import type { TrialSession } from './session';

export interface SourceStats {
  readonly source: string;
  readonly effective: number;
  readonly hits: number;
  readonly kills: number;
}

export interface LiveReadout {
  readonly damage: number;
  readonly dps: number;
  readonly hits: number;
  readonly kills: number;
  readonly respawns: number;
  readonly waterSpent: number;
  readonly hpPerLiter: number | null;
  readonly sources: readonly SourceStats[];
  readonly alive: number;
  readonly soaked: number;
  readonly corroded: number;
  readonly stunned: number;
  readonly ticks: number;
  readonly elapsed: number;
  readonly water: number;
  readonly tank: number;
}

interface Totals {
  damage: number;
  hits: number;
  kills: number;
  waterSpent: number;
  respawns: number;
  sources: Map<string, SourceStats>;
}

function collect(m: TrialMetrics, respawns: number): Totals {
  const sources = new Map<string, SourceStats>();
  for (const [source, stats] of Object.entries(m.sources))
    sources.set(source, {
      source,
      effective: stats.effective,
      hits: stats.hits,
      kills: stats.kills,
    });
  return {
    damage: m.effective,
    hits: m.hits,
    kills: m.kills,
    waterSpent: m.waterSpent,
    respawns,
    sources,
  };
}

const empty = (): Totals => ({
  damage: 0,
  hits: 0,
  kills: 0,
  waterSpent: 0,
  respawns: 0,
  sources: new Map(),
});

/** Live statistics with a baseline that Clear stats can move without touching the run. */
export class LiveStats {
  private ledger: unknown;
  private base: Totals = empty();
  private baseTick = 0;

  clear(session: TrialSession) {
    this.ledger = session.ledger;
    this.base = collect(metrics(session), session.respawns);
    this.baseTick = session.combatTick;
  }

  read(session: TrialSession): LiveReadout {
    if (this.ledger !== session.ledger) {
      this.ledger = session.ledger;
      this.base = empty();
      this.baseTick = 0;
    }
    const current = collect(metrics(session), session.respawns);
    const elapsed = Math.max(0, session.combatTick - this.baseTick) / 60;
    const damage = Math.max(0, current.damage - this.base.damage);
    const hits = Math.max(0, current.hits - this.base.hits);
    const kills = Math.max(0, current.kills - this.base.kills);
    const waterSpent = Math.max(0, current.waterSpent - this.base.waterSpent);
    const sources: SourceStats[] = [];
    for (const [source, now] of current.sources) {
      const before = this.base.sources.get(source);
      const effective = Math.max(0, now.effective - (before?.effective ?? 0));
      const sourceHits = Math.max(0, now.hits - (before?.hits ?? 0));
      const sourceKills = Math.max(0, now.kills - (before?.kills ?? 0));
      if (effective > 0 || sourceHits > 0 || sourceKills > 0)
        sources.push({ source, effective, hits: sourceHits, kills: sourceKills });
    }
    sources.sort((a, b) => b.effective - a.effective || b.hits - a.hits);
    const game = session.game;
    let soaked = 0,
      corroded = 0,
      stunned = 0;
    for (const unit of game.enemies) {
      if (unit.wet > 0) soaked++;
      if ((unit.corrosion ?? 0) > 0) corroded++;
      if ((unit.stun ?? 0) > 0) stunned++;
    }
    return {
      damage,
      dps: elapsed > 0 ? damage / elapsed : 0,
      hits,
      kills,
      respawns: Math.max(0, current.respawns - this.base.respawns),
      waterSpent,
      hpPerLiter: waterSpent > 0 ? damage / waterSpent : null,
      sources,
      alive: game.enemies.length,
      soaked,
      corroded,
      stunned,
      ticks: session.combatTick,
      elapsed: Math.max(0, session.combatTick - this.baseTick),
      water: game.player.water,
      tank: game.player.tank,
    };
  }
}
