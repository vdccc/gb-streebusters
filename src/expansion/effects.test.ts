import { expect, test } from 'bun:test';
import { FULL_RUST } from '../corrosion';
import { Game } from '../game';
import type { TrialEvent } from '../polygon/events';
import { Observation } from '../polygon/observe';
import { applyHit, StrongestLanes, type Target } from './effects';

test('strongest lane wins a shared pool regardless of contact order; other Rotor victims survive selection', () => {
  const front = { id: 1, poolId: 'body' };
  const side = { id: 2, poolId: 'body' };
  const other = { id: 3, poolId: 'other' };
  const lanes = new StrongestLanes<typeof front>();
  lanes.add(front, 0.6, 0);
  lanes.add(other, 0.4, 1);
  lanes.add(front, 1.2, 4);
  lanes.add(side, 1.2, 2);
  lanes.add(front, 1, 1);
  lanes.add(side, 0.6, 0);
  expect(lanes.winners).toMatchObject([
    { target: side, scale: 1.2, lane: 2, contacts: 4 },
    { target: other, scale: 0.4, lane: 1, contacts: 1 },
  ]);
  lanes.clear();
  lanes.add(other);
  expect(lanes.winners).toMatchObject([{ target: other, scale: 1, lane: 0, contacts: 1 }]);
});

test('a delayed kill charges one owner, one finite shield and only the remaining HP', () => {
  let tick = 2;
  const events: TrialEvent[] = [];
  const observe = new Observation({ record: (event) => events.push(event) }, () => tick);
  const launch = observe.activate(17, 'railgun', undefined, 1, 2);
  const source = observe.activate(17, 'shrapnel', launch);
  tick = 42;
  const target: Target = {
    kind: 'device',
    id: 33,
    poolId: 'jaw',
    geometry: { x: 2, z: 1 },
    owner: { hp: 25 },
  };
  const shield = { hp: 5 };
  const hit = { source, amount: 50, applied: 40, shield, wet: true, direct: false };
  expect(applyHit(target, hit, observe)).toEqual({
    attempted: 50,
    mitigated: 10,
    absorbed: 5,
    effective: 25,
    overkill: 10,
    killed: true,
  });
  expect(shield.hp).toBe(0);
  expect(target.owner.hp).toBe(0);
  expect(events[0]).toMatchObject({ kind: 'impact', before: 25, after: 0, poolId: 'jaw', wet: true });
  expect(events[1]).toMatchObject({
    kind: 'death',
    targetId: 33,
    owner: 17,
    tick,
    source: 'shrapnel',
    secondary: true,
    parent: launch.activation,
    root: launch.root,
    slot: 1,
    rank: 2,
  });
  expect(applyHit(target, hit, observe).killed).toBe(false);
  expect(events.filter((event) => event.kind === 'death')).toHaveLength(1);
});

test('Yokai guards, Railgun armor, rust execution and draw protection use the real part pools', () => {
  const events: TrialEvent[] = [];
  const game = new Game(false, 41, false, 1, 'yokai', {
    observer: { record: (event) => events.push(event) },
  });
  game.skip();
  const boss = game.yokai!;
  const { body, core } = boss.parts;
  function part(owner: typeof body): Target {
    return { kind: 'yokaiPart', id: owner.id, poolId: owner.id, geometry: owner, owner, boss };
  }
  const shot = { source: 'railgun', amount: 100, railgun: true };
  expect(applyHit(part(core), shot, game.observe).mitigated).toBe(100);
  expect(applyHit(part(body), shot, game.observe).effective).toBe(40);
  const remaining = body.hp;
  const rust = { source: 'narrow', amount: 1, rust: true, exposure: FULL_RUST };
  expect(applyHit(part(body), rust, game.observe)).toMatchObject({ effective: remaining, killed: true });
  expect(boss.action).toBe('draw');
  expect(applyHit(part(core), shot, game.observe).effective).toBe(0);
  expect(core.hp).toBe(core.capacity);
  expect(events.filter((event) => event.kind === 'impact')).toHaveLength(4);
});

test('signed wreck HP stays private to combat; streak credit and wetness are independent', () => {
  const events: TrialEvent[] = [];
  const observe = new Observation({ record: (event) => events.push(event) }, () => 0);
  const target: Target = {
    kind: 'unit',
    id: 8,
    poolId: 8,
    geometry: { x: 0, z: 1 },
    owner: {
      id: 8,
      kind: 'clerk',
      x: 0,
      z: 1,
      hp: 4,
      capacity: 4,
      livery: 0,
      facing: 0,
      wet: 0,
      windup: 0,
    },
  };
  applyHit(target, { source: 'narrow', amount: 1, direct: true }, observe);
  expect(target.owner.directHit).toBe(0.95);
  expect(target.owner.wet).toBe(0);
  target.owner.directHit = 0.3;
  const echo = { source: 'echo', amount: 10, signed: true, wet: true };
  expect(applyHit(target, echo, observe)).toMatchObject({ effective: 3, overkill: 7, killed: true });
  expect(target.owner).toMatchObject({ hp: -7, wet: 1, directHit: 0.3 });
  expect(events[1]).toMatchObject({ before: 3, after: 0, effective: 3, overkill: 7 });
});
