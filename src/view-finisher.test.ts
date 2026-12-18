import { expect, test } from 'bun:test';
import { InstancedMesh, Quaternion } from 'three';
import { FULL_RUST } from './corrosion';
import { Game } from './game';
import { Actors } from './view-actors';

test('finisher chevrons mark only living, fully rusted rammable heavies with Grinding Paste', () => {
  const game = new Game();
  const fight = game['fight'];
  game.skip();
  fight['spawn']('market', { x: 2, z: 2 });
  fight['spawn']('drone', { x: 4, z: 2 });
  fight['spawn']('clerk', { x: 6, z: 2 });
  fight['spawn']('dozer', { x: 8, z: 2 });
  const heavy = fight.enemies[0];
  for (const unit of fight.enemies) unit.corrosion = FULL_RUST;
  fight.enemies[3].hp = 0;
  heavy.hp = 1; // The icon must stay full-size even when the health fill is almost invisible.
  const actors = new Actors(new Quaternion());
  const marks = actors.group.getObjectByName('ram-finisher-chevrons') as InstancedMesh;
  actors.draw(game, 0, true);
  expect(marks.count).toBe(0);
  game.survivors.grinding = true;
  actors.draw(game, 0, true);
  expect(marks.count).toBe(1);
  actors.draw(game, 19, false);
  expect(marks.count).toBe(1);
  heavy.corrosion = FULL_RUST - 0.01;
  actors.draw(game, 19, false);
  expect(marks.count).toBe(0);
  heavy.corrosion = FULL_RUST;
  game.phase = 'prep';
  actors.draw(game, 19, false);
  expect(marks.count).toBe(0);
});
