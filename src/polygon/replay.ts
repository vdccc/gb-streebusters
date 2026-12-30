import type { Input } from '../model';
import type { TrialEvent } from './events';
import { BUILD_ID, RULES_FINGERPRINT, canonical, fingerprint, illegalKit } from './edits';
import { metrics, type TrialMetrics } from './metrics';
import type { StreamPosition } from './random';
import type { TrialSpec } from './scenario';
import { TrialSession, type SessionOptions } from './session';
import type { TapeEntry } from './tape';

export interface Recording {
  readonly version: 1;
  readonly build: string;
  readonly spec: TrialSpec;
  readonly preRoll: readonly TapeEntry[];
  readonly startDigest: string;
  readonly tape: readonly TapeEntry[];
  readonly interventions: readonly number[];
  readonly streams: {
    seed: number;
    director: 'fixed' | 'live';
    positions: StreamPosition[];
    kills: number;
    magnets: string[];
  } | null;
  readonly events: readonly TrialEvent[];
  readonly result: TrialMetrics;
  readonly sandbox: boolean;
}

function freeze<T>(item: T): T {
  if (item && typeof item === 'object' && !Object.isFrozen(item)) {
    for (const child of Object.values(item)) freeze(child);
    Object.freeze(item);
  }
  return item;
}

export function startDigest(session: TrialSession) {
  const { game, spec, pair, preRoll } = session;
  const {
    combatTick,
    phase,
    timer,
    player,
    enemies,
    map,
    receiver,
    yokai,
    points,
    deployables,
    trialRandom,
  } = game;
  const units = enemies.map(({ id, x, z, hp, kind, facing, windup, wet, stun }) => ({
    id,
    x,
    z,
    hp,
    kind,
    facing,
    windup,
    wet,
    stun,
  }));
  return fingerprint({
    spec,
    preRoll,
    pair,
    combatTick,
    phase,
    timer,
    player,
    units,
    map,
    points,
    deployables,
    receiver: receiver && [
      receiver.phase,
      receiver.ageTicks,
      receiver.remaining,
      receiver.breakOrder,
      receiver.couplings,
    ],
    yokai: yokai && [yokai.action, yokai.parts, yokai.winding, yokai.progress, yokai.age],
    streams: trialRandom?.snapshot(),
  });
}

function options(preRoll: readonly TapeEntry[], settings?: SessionOptions): SessionOptions {
  if (!preRoll.length || settings?.warmup) return settings ?? {};
  return { ...settings, warmup: { entries: preRoll, ready: (game) => game.phase === 'combat' } };
}

function sandbox(spec: TrialSpec) {
  if (spec.sandbox || spec.partHp || spec.spawns.some((s) => s.partHp || s.commitment)) return true;
  return spec.fixture === 'F7' && /draw|cards|berserk|broken|flame|spin/.test(spec.variant);
}

/** Pin only recorded data. Rendering signals, mutable instances and wall time never enter the archive. */
export function pin(session: TrialSession): Recording {
  const { spec, preRoll } = session;
  const tape = session.tape.entries;
  if (session.combatTick && !tape.length) throw new RangeError('tape: recording disabled');
  const initial = new TrialSession(spec, options(preRoll));
  const interventions = tape
    .filter((e) => e.kind !== 'step' && e.kind !== 'spawn' && e.kind !== 'pause' && e.kind !== 'resume')
    .map((e) => e.seq);
  return freeze(
    structuredClone({
      version: 1 as const,
      build: BUILD_ID,
      spec,
      preRoll,
      tape,
      interventions,
      startDigest: startDigest(initial),
      events: session.ledger.events,
      streams: session.game.trialRandom?.snapshot() ?? null,
      result: metrics(session),
      sandbox: sandbox(spec) || !!illegalKit(spec, initial.game.rules),
    }),
  );
}

function compatible(spec: TrialSpec) {
  if (spec.version !== 1) throw new RangeError('spec.version');
  if (spec.build !== BUILD_ID) throw new RangeError('spec.build');
  if (spec.rulesFingerprint !== RULES_FINGERPRINT) throw new RangeError('spec.rulesFingerprint');
}

export function replayB(recording: Recording, spec: TrialSpec, settings?: SessionOptions) {
  compatible(recording.spec);
  compatible(spec);
  const config = options(recording.preRoll, settings);
  const initial = new TrialSession(recording.spec, { ...config, observer: undefined });
  if (startDigest(initial) !== recording.startDigest) throw new RangeError('startDigest mismatch');
  const session = spec === recording.spec && !config.observer ? initial : new TrialSession(spec, config);
  session.replay(recording.tape);
  return session;
}

const idle: Input = { x: 0, z: 0, aim: { x: 0, z: 0 }, spray: false, pulse: false, burst: false };

/** Tick N means after the step bearing N. Without a tick also apply trailing paused commands. */
export function restore(recording: Recording, tick?: number, settings?: SessionOptions) {
  if (
    tick !== undefined &&
    (!Number.isSafeInteger(tick) || tick < 0 || tick > recording.result.elapsedTicks)
  )
    throw new RangeError('tick outside recording');
  const session = replayB(recording, recording.spec, settings);
  while (session.cursor! < recording.tape.length) {
    if (tick !== undefined && session.combatTick > tick) break;
    if (session.reason) throw new RangeError(`tape[${session.cursor}]: after ${session.reason}`);
    session.advance(idle);
    session.game.events.length = 0;
  }
  session.takeover();
  const last = recording.events.at(-1);
  if (
    tick === undefined &&
    last?.kind === 'action' &&
    last.source === 'spawn' &&
    last.result === 'rejected' &&
    session.ledger.events.length < recording.events.length
  ) {
    if (session.advance(idle) || !session.conflict)
      throw new RangeError(`events[${last.seq}]: expected spawn conflict`);
  }
  return session;
}

function differingField(a: object, b: object) {
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const left = Reflect.get(a, k),
      right = Reflect.get(b, k);
    if (left !== right && canonical(left) !== canonical(right)) return k;
  }
}

export function firstDifference(a: Recording, b: Recording) {
  const count = Math.max(a.events.length, b.events.length);
  for (let i = 0; i < count; i++) {
    const left = a.events[i],
      right = b.events[i];
    const field = left && right ? differingField(left, right) : 'missing';
    if (field)
      return {
        tick: Math.min(left?.tick ?? Infinity, right?.tick ?? Infinity),
        field: `events[${i}].${field}`,
      };
  }
  const field = differingField(a.result, b.result);
  if (field)
    return { tick: Math.min(a.result.elapsedTicks, b.result.elapsedTicks), field: `result.${field}` };
}
