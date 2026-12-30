import { expect, test } from 'bun:test';
import { applyEdits, DEFAULT_RULES as stock, RULE_DESCRIPTORS, type RuleEdit } from './rules';
import { NOZZLES } from './nozzles';
import { UNITS } from './content';
import { recipes } from './survivors';

test('all shipped descriptors round-trip through the same bounded editor as trial edits', () => {
  const edits = RULE_DESCRIPTORS.map(({ kind, key, shipped }) => ({
    kind,
    key,
    value: shipped,
  })) as RuleEdit[];
  expect(applyEdits(stock, edits)).toEqual(stock);
});
test('separate trials share only immutable unchanged paths', () => {
  expect(applyEdits(stock, [])).toBe(stock);
  const a = applyEdits(stock, [
    { kind: 'number', key: 'nozzle.narrow.damage', value: 1.75 },
    { kind: 'number', key: 'nozzle.narrow.width', value: 0.31 },
    { kind: 'toggle', key: 'ability.dash.enabled', value: false },
    { kind: 'choice', key: 'trial.director.mode', value: 'live' },
  ]);
  const b = applyEdits(a, [{ kind: 'number', key: 'enemy.clerk.hp', value: 85 }]);
  expect(b.nozzle.narrow).toMatchObject({ damage: 1.75, width: 0.31 });
  expect(b.ability.dash.enabled).toBe(false);
  expect(b.trial.director.mode).toBe('live');
  expect(b.enemy.clerk.hp).toBe(85);
  expect(a.enemy.clerk.hp).toBe(UNITS.clerk.hp);
  expect(stock.nozzle.narrow.damage).toBe(NOZZLES.narrow.damage);
  expect(b.nozzle.triple).toBe(stock.nozzle.triple);
  expect(Object.isFrozen(b.enemy.clerk)).toBe(true);
});
test('invalid imports report the first key and cannot partially change the base', () => {
  for (const value of [Infinity, NaN, -1, 25.1, 0.001, '1']) {
    expect(() =>
      applyEdits(stock, [
        { kind: 'number', key: 'enemy.clerk.hp', value: 49 },
        { kind: 'number', key: 'nozzle.narrow.damage', value },
        { kind: 'number', key: 'enemy.fund.hp', value: 0 },
      ] as RuleEdit[]),
    ).toThrow('nozzle.narrow.damage');
  }
  expect(stock.enemy.clerk.hp).toBe(UNITS.clerk.hp);
});
test('malformed choices, toggles, edit kinds and keys never coerce or silently fall back', () => {
  for (const edit of [
    { kind: 'choice', key: 'trial.director.mode', value: 'auto' },
    { kind: 'toggle', key: 'ability.glide.enabled', value: 1 },
    { kind: 'toggle', key: 'enemy.clerk.hp', value: true },
    { kind: 'number', key: 'enemy.__proto__.hp', value: 1 },
  ])
    expect(() => applyEdits(stock, [edit as RuleEdit])).toThrow(edit.key);
});
test('rank caps and recipes update atomically, without retaining caller arrays', () => {
  const cap: RuleEdit = { kind: 'number', key: 'gear.rotor.maxRank', value: 2 };
  expect(() => applyEdits(stock, [cap])).toThrow(cap.key);
  const parts: ['rotor', number][] = [['rotor', 2]];
  const change: RuleEdit = { kind: 'recipe', key: 'evolution.wing.recipe', value: parts };
  const forks: RuleEdit[] = [
    {
      kind: 'recipe',
      key: 'evolution.G15.recipe',
      value: [
        ['rotor', 2],
        ['magnet', 1],
      ],
    },
    {
      kind: 'recipe',
      key: 'evolution.G16.recipe',
      value: [
        ['rotor', 2],
        ['gate', 1],
      ],
    },
  ];
  const next = applyEdits(stock, [cap, change, ...forks]);
  expect(applyEdits(stock, [change, ...forks, cap])).toEqual(next);
  parts[0][1] = 1;
  expect(next.evolution.wing.recipe).toEqual([['rotor', 2]]);
  expect(Object.isFrozen(next.evolution.wing.recipe[0])).toBe(true);
  expect(stock.evolution.wing.recipe).toEqual(recipes.wing);
});
test('reject invalid prerequisites and both direct and transitive recipe cycles', () => {
  const key = 'evolution.wing.recipe';
  for (const value of [
    [],
    [['unknown', 1]],
    [
      ['ring', 1],
      ['ring', 2],
    ],
    [['ring', 4]],
    [['rust', 0]],
    [['coil', 1.5]],
    [['rider', 2]],
    [['wing', 1]],
  ]) {
    const imported: unknown = { kind: 'recipe', key, value };
    expect(() => applyEdits(stock, [imported as RuleEdit])).toThrow(key);
  }
  const a = applyEdits(stock, [{ kind: 'recipe', key, value: [['rider', 1]] }]);
  expect(() =>
    applyEdits(a, [{ kind: 'recipe', key: 'evolution.rider.recipe', value: [['wing', 1]] }]),
  ).toThrow('evolution.rider.recipe');
});
