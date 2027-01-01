import { expect, test } from 'bun:test';
import { Fight } from './fight';
import { Game, STEP } from './game';
import { distance } from './world';

const idle = { x: 0, z: 0, aim: { x: 0.5, z: 1.5 }, spray: false, burst: false, pulse: false };

test('Breakaway Planter clears nearby hostile bolts once on a lethal enemy strike, without damage', () => {
  for (const mode of ['armed', 'unarmed', 'prep', 'barrier']) {
    const game = new Game(true, 1);
    const fight = new Fight(game);
    fight['spawn']('dozer', { x: 5.5, z: 0.5 });
    const [unit] = fight.enemies;
    Object.assign(game.player, { x: 8.5, z: 0.5 });
    const site = { x: 6.5, z: 0.5 };
    game.select(mode === 'barrier' ? 'barrier' : 'planter');
    expect(game.place(site)).toBe(true);
    game.deployables[0].hp = 1;
    game.survivors.breakaway = mode !== 'unarmed';
    if (mode !== 'prep') game.skip();
    game.events.length = 0;
    const health = () => [game.player.hp, unit.hp, ...game.map.objectives.map((o) => o.hp)];
    const before = health();
    function bolt(offset: number, returned = false) {
      const body = {
        x: site.x,
        z: site.z + offset,
        dx: 1,
        dz: 0,
        speed: 0.01,
        mass: 0.1,
        remaining: 8,
        damage: 1,
        pass: 'new' as const,
        returned,
      };
      fight.threats.bolts.push(body);
      return body;
    }
    const a = bolt(1);
    const b = bolt(2.4);
    const outside = bolt(2.6);
    const ally = bolt(-1, true);
    for (let i = 0; i < 4 / STEP && game.deployables.length; i++) fight.step(STEP, idle);
    expect(game.deployables).toHaveLength(0);
    expect(health()).toEqual(before);
    expect(fight.threats.bolts).toEqual(mode === 'armed' ? [outside, ally] : [a, b, outside, ally]);
    const later = bolt(1.5);
    fight.step(STEP, idle);
    expect(fight.threats.bolts).toContain(later);
    expect(game.events.filter((e) => e.kind === 'splash' && distance(e.at, site) === 0)).toHaveLength(
      mode === 'armed' ? 1 : 0,
    );
  }
});
