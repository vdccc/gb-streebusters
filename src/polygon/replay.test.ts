import { expect, test } from 'bun:test';
import { UNITS } from '../content';
import { HOSE_SPEED } from '../flight';
import { STEP } from '../game';
import { DEFAULT_RULES, type RuleEdit } from '../rules';
import { distance } from '../world';
import { edit, restoreDefaults, ruleDiff, undo, useCurrent } from './edits';
import { fixture } from './fixtures';
import { exportCSV, exportJSON, importJSON } from './io';
import { pin, firstDifference, replayB, restore } from './replay';
import { TrialSession } from './session';

const damage = { kind: 'number', key: 'nozzle.narrow.damage', value: 2 } satisfies RuleEdit;
function fire(session: TrialSession, count: number) {
  const input = { x: 0, z: 0, spray: true, burst: false, pulse: false, aim: session.spec.player.aim };
  for (let i = 0; i < count; i++)
    if (!session.advance(input)) throw new Error(`blocked at tick ${session.combatTick}`);
}
function line() {
  return new TrialSession(fixture('F2'));
}

test('live edits affect only newly launched packets; undo is a taped inverse', () => {
  const a = line(),
    b = line();
  fire(a, 20);
  fire(b, 20);
  const hp = a.game.enemies[0].hp;
  edit(a, [damage]);
  expect(a.combatTick).toBe(20);
  const front = a.game.enemies[0];
  const gap = distance(a.game.player, front) - UNITS[front.kind].radius;
  const arrival = Math.ceil(gap / (HOSE_SPEED * STEP));
  fire(a, arrival - 1);
  fire(b, arrival - 1);
  expect(front.hp).toBe(b.game.enemies[0].hp);
  expect(front.hp).toBeLessThan(hp);
  const beforeEditArrives = front.hp;
  fire(a, 1);
  fire(b, 1);
  const normal = beforeEditArrives - b.game.enemies[0].hp;
  expect(normal).toBeGreaterThan(0);
  expect(beforeEditArrives - front.hp).toBeCloseTo(
    (normal * damage.value) / DEFAULT_RULES.nozzle.narrow.damage,
    7,
  );
  const edited = beforeEditArrives - front.hp;
  expect(undo(a)).toBe(true);
  fire(a, arrival - 1);
  expect(beforeEditArrives - front.hp).toBeCloseTo(edited * arrival, 7);
  const beforeUndoArrives = front.hp;
  fire(a, 1);
  expect(beforeUndoArrives - front.hp).toBeCloseTo(normal, 7);
  const editTicks = a.ledger.events.filter((e) => e.kind === 'edit').map((e) => e.tick);
  expect(editTicks).toEqual([20, 20 + arrival]);
  const restored = restore(pin(a));
  expect(restored.game.enemies[0].hp).toBe(a.game.enemies[0].hp);
});

test('invalid edit batch preserves history; reset applies once and rebuilds a paused arm', () => {
  const s = line();
  fire(s, 15);
  const game = s.game;
  expect(() => edit(s, [damage, { kind: 'number', key: 'player.mech.speed', value: -1 }])).toThrow(
    'player.mech.speed',
  );
  expect(s.game).toBe(game);
  expect(ruleDiff(s.game.rules)).toEqual([]);
  edit(s, [damage, { kind: 'number', key: 'player.mech.tank', value: 240 }]);
  expect(s.paused).toBe(true);
  expect(s.game.player.water).toBe(240);
  expect(s.combatTick).toBe(0);
  expect(s.spec.edits).toContainEqual(damage);
  restoreDefaults(s, 'nozzle');
  expect(s.game.rules.nozzle.narrow.damage).toBe(DEFAULT_RULES.nozzle.narrow.damage);
  expect(s.game.player.tank).toBe(240);
  useCurrent(s);
  expect(s.spec.edits.map((e) => e.key)).toEqual(['player.mech.tank']);
  restoreDefaults(s);
  expect(s.spec.edits).toEqual([]);
});

test('pin by value, replay Stitch against the same inputs, branch at a paused tick', () => {
  const s = line();
  fire(s, 120);
  const a = pin(s);
  s.reset();
  fire(s, 1);
  expect(a.result.elapsedTicks).toBe(120);
  const b = replayB(a, {
    ...a.spec,
    pair: { ...a.spec.pair, mutators: ['M01', a.spec.pair.mutators[1]] },
  });
  fire(b, 120);
  const second = pin(b);
  expect(restore(a).game.enemies[1].hp).toBe(100000);
  expect(b.game.enemies[1].hp).toBeLessThan(100000);
  expect(firstDifference(a, second)?.tick).toBeLessThan(120);
  const branch = restore(a, 12);
  expect(branch.paused).toBe(true);
  expect(branch.combatTick).toBe(13);
  expect(branch.cursor).toBeUndefined();
  expect(firstDifference(a, importJSON(exportJSON(a)))).toBeUndefined();
  const csv = exportCSV(a, second);
  expect(csv).toContain('"B"');
  expect(csv).toContain('"part"');
});

test('corrupt archives identify the field or exact command and leave the working trial intact', () => {
  const s = line();
  fire(s, 8);
  const a = pin(s);
  const json = exportJSON(a);
  for (const [path, value] of [
    ['spec.build', 'other'],
    ['spec.rulesFingerprint', 'old'],
    ['spec.player.extra', true],
    ['spec.terrain.tiles.0.ground', 'lava'],
    ['spec.spawns.0.count', 193],
    ['tape.0.input.spray', 1],
    ['tape.4.seq', 9],
    ['startDigest', 'wrong'],
    ['result.effective', -1],
  ] as const) {
    const copy = JSON.parse(json);
    const keys = path.split('.');
    const key = keys.pop()!;
    const parent = keys.reduce((obj, k) => obj[k], copy);
    parent[key] = value;
    expect(() => importJSON(JSON.stringify(copy))).toThrow();
  }
  expect(() => importJSON(json.replace('"x":0,', '"x":1e999,'))).toThrow('finite');
  expect(s.combatTick).toBe(8);
  expect(restore(a).game.player.water).toBe(s.game.player.water);
});

test('restored Receiver opening reproduces remaining exposure and subsequent contact', () => {
  const s = new TrialSession(fixture('F7', { variant: 'receiver-1-exposed' }));
  fire(s, 16);
  const copy = restore(importJSON(exportJSON(pin(s))));
  expect(copy.game.receiver?.remaining).toBe(s.game.receiver!.remaining);
  fire(copy, 20);
  fire(s, 20);
  const face = copy.game.receiver!.couplings[0];
  expect(face.hp).toBeLessThan(face.maxHp);
  expect(face.hp).toBe(s.game.receiver!.couplings[0].hp);
});

test('a due admission blocked by the mech restores as a conflict, not a missing seat', () => {
  const spec = fixture('F1');
  const seat = { ...spec.spawns[0], position: spec.player.position, tick: 1 };
  const session = new TrialSession({ ...spec, spawns: [seat] });
  fire(session, 1);
  expect(
    session.advance({ x: 0, z: 0, spray: false, burst: false, pulse: false, aim: spec.player.aim }),
  ).toBe(false);
  const replay = restore(importJSON(exportJSON(pin(session))));
  expect(replay.conflict?.id).toBe(seat.id);
  expect(replay.combatTick).toBe(1);
  expect(replay.game.enemies).toHaveLength(0);
});

test('next-spawn edit leaves the injured first Clerk intact across a scheduled admission', () => {
  const spec = fixture('F2');
  const spawns = spec.spawns.map((seat, index) => ({
    ...seat,
    hp: undefined,
    controller: 'passive' as const,
    tick: index * 20,
  }));
  const s = new TrialSession({ ...spec, spawns });
  fire(s, 15);
  const hp = s.game.enemies[0].hp;
  expect(hp).toBeLessThan(s.game.enemies[0].capacity);
  edit(s, [{ kind: 'number', key: 'enemy.clerk.hp', value: 81 }]);
  expect(s.game.enemies[0].hp).toBe(hp);
  fire(s, 6);
  const replay = restore(importJSON(exportJSON(pin(s))));
  expect(replay.game.enemies[1].capacity).toBe(81);
  expect(replay.game.enemies[0].capacity).toBe(DEFAULT_RULES.enemy.clerk.hp);
});

test('recipe edits cannot silently invalidate an installed fork or erase a sandbox label', () => {
  const spec = fixture('F1');
  const s = new TrialSession({ ...spec, kit: ['rotor', 'rotor', 'rotor', 'coil', 'wing'] });
  fire(s, 2);
  expect(() =>
    edit(s, [{ kind: 'recipe', key: 'evolution.wing.recipe', value: [['coil', 2]] }]),
  ).toThrow('kit.wing');
  expect(s.combatTick).toBe(2);
  expect(pin(s).sandbox).toBe(false);
  s.reset({ ...spec, kit: ['wing'] });
  const recorded = pin(s);
  expect(recorded.sandbox).toBe(true);
  expect(() => importJSON(exportJSON({ ...recorded, sandbox: false }))).toThrow('sandbox');
});
