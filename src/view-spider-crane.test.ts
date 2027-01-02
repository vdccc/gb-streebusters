import { expect, test } from 'bun:test';
import * as T from 'three';
import { Game } from './game';
import { SpiderCrane } from './spider-crane';
import { ReceiverView } from './view-receiver';
import { makeMap } from './world';

function stage(position = { x: 0.5, z: 7.5 }) {
  const game = new Game(false);
  game.wave = 19;
  game.map = makeMap('spillway');
  game.phase = 'combat';
  Object.assign(game.player, position);
  game.receiver = new SpiderCrane(game);
  const view = new ReceiverView();
  return { game, boss: game.receiver, view };
}

function render(game: Game, view: ReceiverView, reduced = false) {
  view.draw(game, reduced);
  return view.group;
}

function stepTo(boss: SpiderCrane, ready: () => boolean, limit = 2000) {
  for (let tick = 0; tick < limit; tick++) {
    if (ready()) return;
    boss.beforeMove();
    boss.step();
  }
  throw new Error('unreachable');
}

function lamp(root: T.Object3D, name: string) {
  const mesh = root.getObjectByName(name);
  if (!(mesh instanceof T.Mesh) || !(mesh.material instanceof T.MeshLambertMaterial))
    throw new Error(`${name} is not a lambert mesh`);
  return mesh.material;
}

test('spider crane exposes distinct legs, slewing tower, boom, dangling cargo and part pods', () => {
  const { game, view } = stage();
  const group = render(game, view);
  expect(group.getObjectByName('Spider Crane')).toBeDefined();
  expect(group.getObjectByName('Crane chassis')).toBeDefined();
  expect(group.getObjectByName('Crane slew')).toBeDefined();
  expect(group.getObjectByName('Crane boom')).toBeDefined();
  expect(group.getObjectByName('Hanging cargo block')).toBeDefined();
  expect(group.getObjectByName('Crane warning lamp')).toBeDefined();
  for (const id of [1, 2, 3]) {
    expect(group.getObjectByName(`Crane part ${id}`)).toBeDefined();
    expect(group.getObjectByName(`Crane beacon ${id}`)).toBeDefined();
  }
  view.dispose();
});

test('boom raises, slams down and swings the hanging cargo through both attacks', () => {
  const { game, boss, view } = stage();
  const group = render(game, view);
  const cargo = group.getObjectByName('Hanging cargo block')!;
  const boom = group.getObjectByName('Crane boom')!;
  const slew = group.getObjectByName('Crane slew')!;
  const pitch = () => boom.parent!.rotation.x;
  const restPitch = pitch();
  const restCargo = cargo.rotation.x;

  stepTo(boss, () => boss.phase === 'straightWarn');
  for (let i = 0; i < 30; i++) {
    boss.beforeMove();
    boss.step();
  }
  render(game, view);
  expect(pitch()).toBeLessThan(restPitch - 0.3);
  expect(cargo.rotation.x).toBeGreaterThan(restCargo + 0.15);
  expect(group.getObjectByName('crane-straight-tell')!.visible).toBe(true);
  expect(group.getObjectByName('crane-sweep-tell')!.visible).toBe(false);

  stepTo(boss, () => boss.phase === 'straightStrike');
  for (let i = 0; i < 6; i++) {
    boss.beforeMove();
    boss.step();
  }
  render(game, view);
  expect(pitch()).toBeGreaterThan(0.1);
  expect(group.getObjectByName('crane-straight-tell')!.visible).toBe(true);

  stepTo(boss, () => boss.phase === 'exposed');
  render(game, view);
  expect(group.getObjectByName('crane-straight-tell')!.visible).toBe(false);
  const focus = group.getObjectByName('crane-focus')!;
  expect(focus.visible).toBe(true);
  expect(focus.position.x).toBeCloseTo(boss.active!.x - boss.x);
  expect(focus.position.z).toBeCloseTo(boss.active!.z - boss.z);

  for (let i = 0; i < 210; i++) {
    boss.beforeMove();
    boss.step();
  }
  stepTo(boss, () => boss.phase === 'sweepWarn');
  render(game, view);
  expect(group.getObjectByName('crane-sweep-warn')!.visible).toBe(true);
  expect(group.getObjectByName('crane-sweep-tell')!.visible).toBe(false);
  expect(group.getObjectByName('crane-straight-tell')!.visible).toBe(false);
  expect(slew.rotation.y).toBeLessThan(boss.yaw);
  const warnYaw = slew.rotation.y;

  stepTo(boss, () => boss.phase === 'sweepStrike');
  for (let i = 0; i < 12; i++) {
    boss.beforeMove();
    boss.step();
  }
  render(game, view);
  expect(group.getObjectByName('crane-sweep-warn')!.visible).toBe(false);
  expect(group.getObjectByName('crane-sweep-tell')!.visible).toBe(true);
  const blade = group.getObjectByName('crane-sweep-blade')!;
  expect(blade.visible).toBe(true);
  expect(blade.rotation.y).toBeCloseTo(boss.sweepOffset);
  expect(slew.rotation.y).toBeGreaterThan(warnYaw);
  expect(Math.abs(cargo.rotation.z)).toBeGreaterThan(0.1);
});

test('weak-point beacons glow only while exposed and go dark when a part breaks', () => {
  const { game, boss, view } = stage();
  stepTo(boss, () => boss.phase === 'exposed');
  const group = render(game, view);
  const active = group.getObjectByName('Crane beacon 1')!;
  const locked = group.getObjectByName('Crane beacon 2')!;
  expect(active.visible).toBe(true);
  expect(lamp(group, 'Crane beacon 1').emissive.g).toBeGreaterThan(
    lamp(group, 'Crane beacon 2').emissive.g,
  );
  expect(lamp(group, 'Crane part 1').emissive.g).toBeGreaterThan(lamp(group, 'Crane part 2').emissive.g);
  expect(active.visible && locked.visible).toBe(true);
  boss.damage(boss.active!, 100);
  render(game, view);
  expect(group.getObjectByName('Crane beacon 1')!.visible).toBe(false);
  expect(group.getObjectByName('Crane part 1')!.rotation.z).not.toBe(0);

  const reduced = stage();
  stepTo(reduced.boss, () => reduced.boss.phase === 'exposed');
  const still = render(reduced.game, reduced.view, true);
  expect(still.getObjectByName('crane-focus')!.visible).toBe(true);
});

test('shutdown slumps the crane and hides all telegraphs', () => {
  const { game, boss, view } = stage();
  for (const id of [1, 2, 3] as const) {
    stepTo(boss, () => boss.active?.id === id);
    boss.damage(boss.active!, 100);
  }
  const group = render(game, view);
  const boom = group.getObjectByName('Crane boom')!;
  expect(boss.done).toBe(true);
  expect(boom.parent!.rotation.x).toBeGreaterThan(0.3);
  expect(group.getObjectByName('crane-straight-tell')!.visible).toBe(false);
  expect(group.getObjectByName('crane-sweep-tell')!.visible).toBe(false);
  expect(group.getObjectByName('crane-focus')!.visible).toBe(false);
  const broken = [1, 2, 3].map((id) => group.getObjectByName(`Crane beacon ${id}`)!);
  expect(broken.every((beacon) => !beacon.visible)).toBe(true);
});
