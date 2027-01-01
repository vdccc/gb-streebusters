import type { Game } from '../game';
import { t } from '../i18n';
import type { Point } from '../model';
import {
  HEADER,
  HEADER_TRANSFER,
  PAD_DISTANCE,
  pressureReach,
  VALVES,
  type PressureRay,
  type ValveBank,
  type ValveId,
} from './valves';

function ticks(name: string, shipped: number) {
  return {
    kind: 'number',
    name,
    unit: 'ticks',
    shipped,
    min: 1,
    max: 1800,
    step: 1,
    timing: 'nextCast',
  } as const;
}

function damage(name: string, shipped: number) {
  return {
    kind: 'number',
    name,
    unit: 'HP',
    shipped,
    min: 0,
    max: 1000,
    step: 0.1,
    timing: 'nextCast',
  } as const;
}

export const RECEIVER_RULES = {
  hp: {
    ...damage(t('Coupling health', 'Прочность муфты'), 72.6),
    min: 0.1,
    timing: 'nextSpawn' as const,
  },
  rise: ticks(t('Intake', 'Набор давления'), 78),
  track: ticks(t('Tracking', 'Наведение'), 72),
  lock: ticks(t('Locked aim', 'Фиксация прицела'), 60),
  discharge: ticks(t('Discharge', 'Выброс'), 12),
  return: ticks(t('Return', 'Обратный поток'), 30),
  exposed: ticks(t('Hatch open', 'Открытый люк'), 210),
  bypass: ticks(t('Bypass', 'Перепуск'), 90),
  recovery: ticks(t('Recovery', 'Пауза'), 90),
  warn: ticks(t('Relief warning', 'Предупреждение о сбросе'), 72),
  blast: ticks(t('Relief blast', 'Сброс давления'), 12),
  clear: ticks(t('Clear interval', 'Передышка'), 36),
  pressureHit: damage(t('Discharge damage', 'Урон от выброса'), 16),
  blastHit: damage(t('Relief damage', 'Урон от сброса'), 10),
  penalty: damage(t('Bypass damage', 'Урон от перепуска'), 5),
};

const next = {
  rise: 'track',
  track: 'lock',
  lock: 'discharge',
  return: 'exposed',
  exposed: 'recovery',
  bypass: 'recovery',
  warn: 'blast',
  blast: 'clear',
  clear: 'rise',
} as const;

export type ReceiverPhase = keyof typeof next | 'discharge' | 'recovery' | 'shutdown';

export interface Coupling extends Point {
  readonly id: ValveId;
  readonly radius: number;
  readonly maxHp: number;
  readonly wet: 0;
  hp: number;
}

export class Receiver {
  phase: ReceiverPhase = 'rise';
  ageTicks = 0;
  remaining: number;
  propertyIndex = -1;
  readonly couplings: readonly Coupling[];
  readonly breakOrder: ValveId[] = [];
  front = 0;
  routed?: ValveId;
  relief?: ValveId;
  private rules: Game['rules']['boss']['receiver'];
  private ray?: PressureRay;
  private readonly tracked = { x: 0, z: 0 };
  private struck = false;
  private blastIndex = 0;

  constructor(
    private readonly game: Game,
    readonly valves: ValveBank,
  ) {
    valves.reset();
    this.rules = game.rules.boss.receiver;
    this.remaining = this.rules.rise;
    this.markProperty();
    const { hp } = this.rules;
    this.couplings = VALVES.map(({ id, x, z }) => {
      const scale = 1.65 / Math.hypot(x - HEADER.x, z - HEADER.z);
      return {
        id,
        hp,
        maxHp: hp,
        radius: 0.65,
        wet: 0 as const,
        x: HEADER.x + (x - HEADER.x) * scale,
        z: HEADER.z + (z - HEADER.z) * scale,
      };
    });
  }

  get done() {
    return this.phase === 'shutdown';
  }

  get active(): Coupling | undefined {
    if (this.phase !== 'exposed' || !this.routed) return;
    const face = this.couplings[this.routed - 1];
    return face.hp > 0 ? face : undefined;
  }

  get heading(): Point {
    return this.ray?.heading ?? NORTH;
  }

  get length() {
    if (!this.ray) return 0;
    return this.routed ? this.ray.farEdge : this.ray.length;
  }

  get candidate() {
    return this.ray?.candidate;
  }

  private markProperty() {
    const lots = this.game.map.objectives;
    let best = 0;
    this.propertyIndex = -1;
    for (let i = 0; i < lots.length; i++) {
      if (lots[i].hp <= best) continue;
      this.propertyIndex = i;
      best = lots[i].hp;
    }
  }

  private startCycle() {
    this.rules = this.game.rules.boss.receiver;
    if (!this.breakOrder.length) return 'rise';
    if (this.breakOrder.length === 1) this.blastIndex = 0;
    this.relief = this.breakOrder[this.blastIndex];
    this.blastIndex = (this.blastIndex + 1) % this.breakOrder.length;
    return 'warn';
  }

  private advance(): ReceiverPhase {
    switch (this.phase) {
      case 'recovery':
        return this.startCycle();
      case 'discharge':
        return this.routed ? 'return' : 'bypass';
      case 'shutdown':
        return 'shutdown';
      default:
        return next[this.phase];
    }
  }

  private enter(phase: ReceiverPhase) {
    this.phase = phase;
    this.remaining = phase === 'shutdown' ? 0 : this.rules[phase];
    this.struck = false;
    this.front = 0;
    this.game.observe?.emit(
      'receiver',
      this.routed ?? 'receiver',
      { kind: 'phase', phase, wave: this.game.wave },
      'receiver',
    );
    if (phase === 'rise') {
      this.markProperty();
      this.relief = undefined;
    } else if (phase === 'lock') {
      this.ray = this.valves.lock(HEADER, this.tracked, this.rules);
    } else if (phase === 'recovery' || phase === 'shutdown') {
      this.ray = this.routed = undefined;
      this.propertyIndex = -1;
    }
  }

  /** Leave the last tick of an opening targetable through the entire Fight step. */
  beforeMove() {
    if (this.done) return;
    if (!this.ageTicks) {
      this.rules = this.game.rules.boss.receiver;
      this.enter('rise');
    } else if (!this.remaining) this.enter(this.advance());
  }

  step() {
    if (this.done) return;
    const { player } = this.game;
    this.valves.occupy(player);
    if (this.phase === 'track') {
      this.tracked.x = player.x;
      this.tracked.z = player.z;
      this.ray = this.valves.forecast(HEADER, player, this.rules);
    }
    if (this.phase === 'discharge') {
      if (this.remaining === this.rules.discharge) this.routed = this.valves.discharge();
      this.front = Math.min(this.length, pressureReach(this.rules.discharge - this.remaining + 1));
      if (!this.struck && this.inStrip(player)) {
        this.strike(this.rules.pressureHit * HEADER_TRANSFER);
      }
    }
    if (this.phase === 'return') {
      const speed = (PAD_DISTANCE * 60) / this.rules.return;
      this.front = (speed * (this.rules.return - this.remaining + 1)) / 60;
    }
    if (this.phase === 'blast' && !this.struck) {
      const pad = this.valves.pads[this.relief! - 1];
      if ((player.x - pad.x) ** 2 + (player.z - pad.z) ** 2 <= 4) this.strike(this.rules.blastHit);
    }
    this.ageTicks++;
    this.remaining--;
    if (this.phase === 'bypass' && !this.remaining && this.propertyIndex >= 0) {
      this.game.damageObjective(this.propertyIndex, this.rules.penalty);
    }
  }

  private inStrip(player: Point) {
    const { heading, front } = this;
    const x = player.x - HEADER.x;
    const z = player.z - HEADER.z;
    const along = x * heading.x + z * heading.z;
    return along >= 0 && along <= front && Math.abs(x * heading.z - z * heading.x) <= 1;
  }

  private strike(amount: number) {
    this.struck = true;
    this.game.damageMech(amount, 'receiver');
  }

  /** Only the hit adapter calls this after clipping against solids and range. */
  damage(face: Coupling, amount: number) {
    if (face !== this.active || amount <= 0) return 0;
    const before = face.hp;
    // Avoid a phantom 121st contact from accumulated fractional Needle damage.
    face.hp = before - amount < 1e-9 ? 0 : before - amount;
    if (!face.hp) {
      this.valves.breakBranch(face.id);
      this.breakOrder.push(face.id);
      if (this.breakOrder.length === this.couplings.length) this.enter('shutdown');
    }
    return before - face.hp;
  }
}

const NORTH = { x: 0, z: -1 } as const;
