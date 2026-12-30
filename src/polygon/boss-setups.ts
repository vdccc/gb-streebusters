import { HEADER, VALVES } from '../expansion/valves';
import type { Game } from '../game';
import type { Input, Point } from '../model';
import type { TrialSpec } from './scenario';

const strikes = ['slash', 'thrust', 'spin', 'flame'];
const phases = ['track', 'locked', 'discharge', 'return', 'exposed', 'recovery', 'broken'];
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
  'receiver-miss',
  ...VALVES.flatMap((v) => phases.map((p) => `receiver-${v.id}-${p}`)),
];

export function bossPosition(variant: string): { position: Point; aim: Point } {
  if (variant.startsWith('receiver')) {
    const pad = VALVES[Number(variant.split('-')[1]) - 1];
    return { position: pad ? { x: pad.x, z: pad.z } : { x: 0.5, z: 8.5 }, aim: { ...HEADER } };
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
  const pump = game.receiver!;
  const [, branch, phase] = spec.variant.split('-');
  for (const [id, hp] of Object.entries(spec.partHp ?? {})) {
    const face = pump.couplings.find((c) => String(c.id) === id);
    if (!face || !(hp >= 0 && hp <= face.maxHp)) throw new RangeError(`partHp.${id}`);
    face.hp = hp;
    if (!hp) {
      pump.valves.breakBranch(face.id);
      pump.breakOrder.push(face.id);
    }
  }
  if (pump.breakOrder.length === 3) throw new RangeError('partHp: no live coupling');
  if (!branch) return;
  const until = (ready: () => boolean) => seek(game, spec.variant, input, ready);
  if (branch === 'miss') return until(() => pump.phase === 'bypass');
  if (phase === 'broken') {
    until(() => pump.active?.id === Number(branch));
    input.spray = true;
    return until(() => pump.breakOrder.includes(Number(branch) as 1 | 2 | 3));
  }
  const want = phase === 'locked' ? 'lock' : phase;
  until(
    () =>
      pump.phase === want && (want === 'recovery' || (pump.routed ?? pump.candidate) === Number(branch)),
  );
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
