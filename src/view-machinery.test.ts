import { expect, test } from 'bun:test';
import { Box3, InstancedMesh, Matrix4, Vector3 } from 'three';
import { planDispatch } from './expansion/dispatch';
import { Game } from './game';
import { MachineryView } from './view-machinery';
import { makeMap } from './world';

function footprint(mesh: InstancedMesh) {
  const transform = new Matrix4();
  const vertex = new Vector3();
  const bounds = new Box3();
  const source = mesh.geometry.getAttribute('position');
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, transform);
    for (let j = 0; j < source.count; j++) {
      vertex.fromBufferAttribute(source, j).applyMatrix4(transform);
      bounds.expandByPoint(vertex);
    }
  }
  return bounds;
}

function occupied(view: MachineryView, game: Game, reduced = false) {
  view.draw(game, reduced);
  const bounds = new Box3();
  view.group.traverseVisible((part) => {
    if (part instanceof InstancedMesh && part.count) bounds.union(footprint(part));
  });
  return !bounds.isEmpty();
}

for (const district of ['lockworks', 'exchange', 'spillway'] as const) {
  test(`${district}: no machinery is rendered during combat`, () => {
    const game = new Game();
    game.map = makeMap(district);
    game.phase = 'combat';
    const view = new MachineryView(district);
    expect(view.group.getObjectByName('freight-car')).toBeUndefined();
    expect(view.group.getObjectByName('fenced-siding')).toBeUndefined();
    expect(occupied(view, game)).toBe(false);
    view.dispose();
  });
}

test('chapter-two dispatch staging bays still draw during prep', () => {
  const game = new Game();
  game.map = makeMap('lockworks');
  game.phase = 'prep';
  game.wave = 11;
  game.dispatch = planDispatch({
    wave: 11,
    short: false,
    seed: 41,
    route: 1,
    variationSeed: 1,
  });
  const view = new MachineryView('lockworks');
  expect(occupied(view, game)).toBe(true);
  view.dispose();
});
