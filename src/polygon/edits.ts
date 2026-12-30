import { applyEdits, DEFAULT_RULES, RULE_DESCRIPTORS, type RuleEdit, type Rules } from '../rules';
import { evolutions, siblings, type FieldCard } from '../survivors';
import type { TrialSpec } from './scenario';
import type { TrialSession } from './session';

export const BUILD_ID = 'streetbusters-polygon-1';

/** Deterministic over JSON key order, optional properties and the active locale. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_, item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    return Object.fromEntries(
      Object.keys(item)
        .sort()
        .map((key) => [key, item[key]]),
    );
  });
}

export function fingerprint(value: unknown) {
  let hash = 2166136261;
  for (const byte of new TextEncoder().encode(canonical(value))) hash = Math.imul(hash ^ byte, 16777619);
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export const RULES_FINGERPRINT = fingerprint(
  RULE_DESCRIPTORS.map((d) => ({
    key: d.key,
    kind: d.kind,
    shipped: d.shipped,
    timing: d.timing,
    ...(d.kind === 'number' ? { min: d.min, max: d.max, step: d.step } : {}),
    ...(d.kind === 'choice' ? { choices: d.choices } : {}),
  })),
);

const descriptors = new Map(RULE_DESCRIPTORS.map((d) => [d.key, d]));
type Key = RuleEdit['key'];
export function ruleValue(rules: Rules, key: Key): RuleEdit['value'] {
  const tree: Record<string, Record<string, Record<string, RuleEdit['value']>>> = rules;
  const [family, id, field] = key.split('.');
  return tree[family][id][field];
}

function at(rules: Rules, key: Key) {
  const { kind } = descriptors.get(key)!;
  return { kind, key, value: ruleValue(rules, key) } as RuleEdit;
}

export function ruleDiff(rules: Rules) {
  const diff: RuleEdit[] = [];
  for (const { key, shipped } of RULE_DESCRIPTORS) {
    const value = ruleValue(rules, key);
    if (value === shipped || (Array.isArray(value) && canonical(value) === canonical(shipped))) continue;
    diff.push(at(rules, key));
  }
  return diff;
}

export function illegalKit(spec: TrialSpec, rules: Rules) {
  const counts = new Map<FieldCard, number>();
  const caps: Record<string, { maxRank: number }> = rules.gear;
  for (const card of spec.kit) {
    const rank = (counts.get(card) ?? 0) + 1;
    if (rank > (caps[card]?.maxRank ?? 1)) return `kit.${card}: rank exceeds cap`;
    if (siblings(card).some((sibling) => counts.has(sibling)))
      return `kit.${card}: incompatible evolution`;
    counts.set(card, rank);
  }
  for (const card of evolutions) {
    if (!counts.has(card)) continue;
    for (const [part, rank] of rules.evolution[card].recipe) {
      if ((counts.get(part) ?? 0) < rank) return `kit.${card}: requires ${part} ${rank}`;
    }
  }
}

function startingSpec(spec: TrialSpec, rules: Rules): TrialSpec {
  const edits = ruleDiff(rules);
  const player = { ...spec.player };
  const original = applyEdits(DEFAULT_RULES, spec.edits);
  if (!spec.sandbox && !illegalKit(spec, original)) {
    const error = illegalKit(spec, rules);
    if (error) throw new RangeError(error);
  }
  for (const stat of ['tank', 'hp'] as const) {
    const max = rules.player.mech[stat];
    const previous = original.player.mech[stat];
    if (previous === max) continue;
    if (stat === 'tank') {
      player.water = player.water === player.tank ? max : Math.min(player.water, max);
      player.tank = max;
    } else player.hp = player.hp === previous ? max : Math.min(player.hp, max);
  }
  const mode = rules.trial.director.mode;
  const director = mode === original.trial.director.mode ? spec.director : mode;
  return { ...spec, player, edits, director };
}

type Inverse = { start: Pick<TrialSpec, 'edits' | 'director' | 'player'> } | { edits: RuleEdit[] };
const histories = new WeakMap<TrialSession['game'], Inverse[]>();
function transact(session: TrialSession, edits: readonly RuleEdit[], remember: boolean) {
  if (!edits.length) return;
  const { game, spec } = session;
  const rules = applyEdits(game.rules, edits);
  const history = histories.get(game) ?? [];
  const reset = !!session.reason || edits.some((e) => descriptors.get(e.key)!.timing === 'reset');
  let inverse: Inverse;
  if (reset) {
    const { edits, player, director } = startingSpec(spec, game.rules);
    inverse = { start: { edits, player, director } };
    session.reset(startingSpec(spec, rules));
  } else {
    inverse = { edits: edits.map((e) => at(game.rules, e.key)) };
    if (!session.action({ kind: 'edit', edits })) throw new Error('Edit blocked during replay');
  }
  if (remember) history.push(inverse);
  histories.set(session.game, history);
}

export function edit(session: TrialSession, edits: readonly RuleEdit[]) {
  transact(session, edits, true);
}

export function undo(session: TrialSession) {
  const history = histories.get(session.game);
  const inverse = history?.at(-1);
  if (!history || !inverse) return false;
  if ('start' in inverse) session.reset({ ...session.spec, ...inverse.start });
  else transact(session, inverse.edits, false);
  history.pop();
  histories.set(session.game, history);
  return true;
}

export function restoreDefaults(session: TrialSession, keyOrFamily?: string) {
  const changes = ruleDiff(session.game.rules).filter(
    ({ key }) => !keyOrFamily || key === keyOrFamily || key.startsWith(`${keyOrFamily}.`),
  );
  edit(
    session,
    changes.map(({ key }) => at(DEFAULT_RULES, key)),
  );
}

export function useCurrent(session: TrialSession) {
  session.reset(startingSpec(session.spec, session.game.rules));
}
