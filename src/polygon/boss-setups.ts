import { CRANE_ORIGIN, cranePartPoint } from '../spider-crane';
import type { Game } from '../game';
import type { Input, Point } from '../model';
import type { CranePartId } from '../expansion/receiver';
import type { TrialSpec } from './scenario';

const strikes = ['slash', 'thrust', 'spin', 'flame'];
const craneParts: readonly CranePartId[] = [1, 2, 3];
const cranePhases = ['locked', 'exposed', 'broken'];
export const BOSS_VARIANTS = [
  'permit',
  'fund',
  'market-closed',
  'market-open',
  'yokai-demolition',
  'yokai-hunt',
  'yokai-guard',
  'yokai-counter',
  'yokai-draw',
  'yokai-cards',
  'yokai-berserk',
  'yokai-broken',
  'yokai-supply',
  ...strikes.flatMap((s) => ['windup', 'recovery'].map((p) => `yokai-${s}-${p}`)),
  'receiver',
  ...craneParts.flatMap((id) =>
    cranePhases
      .filter((phase) => !(id === 3 && phase === 'broken'))
      .map((phase) => `receiver-${id}-${phase}`),
  ),
];

function craneCheckpoint(id: CranePartId) {
  const face = cranePartPoint(id);
  const dx = face.x - CRANE_ORIGIN.x;
  const dz = face.z - CRANE_ORIGIN.z;
  const gap = Math.hypot(dx, dz) || 1;
  return {
    position: { x: face.x + (dx / gap) * 4, z: face.z + (dz / gap) * 4 },
    aim: face,
  };
}

export function bossPosition(variant: string): { position: Point; aim: Point } {
  if (variant.startsWith('receiver')) {
    const id = Number(variant.split('-')[1]) as CranePartId;
    if (id >= 1 && id <= 3) return craneCheckpoint(id);
    return { position: { x: 0.5, z: 8.5 }, aim: cranePartPoint(1) };
  }
  const aim = { x: -0.5, z: -5.5 };
  if (variant.includes('spin')) return { position: { x: -0.5, z: -13.5 }, aim };
  const near = variant.includes('slash') || variant.includes('flame');
  return { position: { x: aim.x, z: aim.z + (near ? 4 : 8) }, aim };
}

/** Replay actual simulation ticks, never assign a phase while leaving its private clocks stale. */
function seek(game: Game, variant: string, input: Input, ready: () => boolean) {
  for (let tick = 0; tick <= 1200; tick++) {
    if (game.phase !== 'combat') break;
    if (ready()) return;
    game.step(1 / 60, input);
    game.events.length = 0;
  }
  throw new RangeError(`F7 ${variant}: checkpoint unreachable at tick ${game.combatTick}`);
}

function prepareReceiver(game: Game, spec: TrialSpec, input: Input) {
  const boss = game.receiver!;
  const [, branch, phase] = spec.variant.split('-');
  const target = Number(branch) as CranePartId;
  for (const [id, hp] of Object.entries(spec.partHp ?? {})) {
    const part = boss.couplings.find((c) => String(c.id) === id);
    if (!part || !(hp >= 0 && hp <= part.maxHp)) throw new RangeError(`partHp.${id}`);
    part.hp = hp;
    if (!hp) boss.breakOrder.push(part.id);
  }
  if (target === 3 && (phase === 'exposed' || phase === 'broken')) {
    for (const id of [1, 2] as const) {
      const part = boss.couplings[id - 1];
      if (part.hp > 0) {
        part.hp = 0;
        boss.breakOrder.push(id);
      }
    }
  }
  if (boss.breakOrder.length >= 3) throw new RangeError('partHp: no live coupling');
  if (!target) return;
  const until = (ready: () => boolean) => seek(game, spec.variant, input, ready);
  if (phase === 'locked') return until(() => boss.phase === 'straightWarn');
  if (phase === 'exposed') {
    return until(() => boss.phase === 'exposed' && boss.active?.id === target);
  }
  if (phase === 'broken') {
    until(() => boss.phase === 'exposed' && boss.active?.id === target);
    input.spray = true;
    return until(() => boss.breakOrder.includes(target));
  }
}

function prepareYokai(game: Game, spec: TrialSpec, input: Input) {
  const boss = game.yokai!;
  const [, state, stage] = spec.variant.split('-');
  const until = (ready: () => boolean) => seek(game, spec.variant, input, ready);
  if (state !== 'demolition' && state !== 'spin') until(() => !!game.map.demolished);
  const hp: Record<string, number> = { ...spec.partHp };
  const broken = state === 'broken' ? 'arm' : 'body';
  if (['draw', 'cards', 'berserk', 'flame', 'spin', 'broken'].includes(state)) {
    if (hp[broken] !== undefined && hp[broken] !== 0) throw new RangeError(`partHp.${broken}: ${state}`);
    hp[broken] = 0;
  }
  if (state === 'draw' && (hp.mask !== undefined || hp.core !== undefined))
    throw new RangeError('partHp: draw');
  // A validated part loss must execute the real break transition (including blade drop).
  for (const key of Object.keys(hp)) {
    if (!Object.hasOwn(boss.parts, key)) throw new RangeError(`partHp.${key}`);
    const part = boss.parts[key as keyof typeof boss.parts];
    if (
      !Number.isFinite(hp[key]) ||
      hp[key] < 0 ||
      hp[key] > part.capacity ||
      (key === 'core' && !hp[key])
    )
      throw new RangeError(`partHp.${key}`);
    if (key === 'body' || key === 'core' || key === 'mask') continue;
    boss.damage(part, part.hp - hp[key]);
  }
  if (hp.body !== undefined) boss.damage(boss.parts.body, boss.parts.body.hp - hp.body);
  if (state === 'draw') return until(() => boss.action === 'draw');
  if (boss.berserk) until(() => boss.action !== 'draw');
  for (const key of ['core', 'mask'] as const) {
    if (hp[key] === undefined) continue;
    if (!boss.berserk) throw new RangeError(`partHp.${key}: armored`);
    boss.damage(boss.parts[key], boss.parts[key].hp - hp[key]);
  }
  if (stage) {
    until(() => boss.action === state && boss.winding);
    if (stage === 'recovery') until(() => boss.action === 'recover');
    return;
  }
  switch (state) {
    case 'guard':
    case 'counter':
      input.spray = true;
      return until(() => (state === 'counter' ? boss.countering : boss.action === 'guard'));
    case 'supply':
      return until(() => boss.supplies.drops.length > 0);
    case 'hunt':
      return until(() => boss.action === 'hunt' && !boss.berserk);
    case 'cards':
    case 'berserk':
      return until(() => boss.targets.includes(boss.parts.core));
    case 'broken':
      return until(() => !boss.parts.arm.hp);
  }
}

export function prepareBoss(game: Game, spec: TrialSpec) {
  if (!BOSS_VARIANTS.includes(spec.variant)) throw new RangeError(`F7: ${spec.variant}`);
  const input: Input = {
    x: 0,
    z: 0,
    aim: { ...spec.player.aim },
    spray: false,
    pulse: false,
    burst: false,
  };
  if (spec.variant.startsWith('receiver') && game.receiver) return prepareReceiver(game, spec, input);
  if (spec.variant.startsWith('yokai') && game.yokai) return prepareYokai(game, spec, input);
  const boss = game.enemies[0];
  if (!boss || !spec.variant.startsWith(boss.kind)) throw new RangeError('F7: missing boss');
  if (spec.variant === 'market-closed') return;
  seek(game, spec.variant, input, () =>
    spec.variant === 'market-open' ? !!boss.open : boss.windup > 0 && !!boss.impact,
  );
}
