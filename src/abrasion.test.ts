import { expect, test } from 'bun:test';
import { ABRASION_LEVELS } from './abrasion';
import { Fight } from './fight';
import { JET_SPEED } from './flight';
import { equippedGadgets } from './gadgets';
import { Game, STEP } from './game';
import type { Input, Player } from './model';

const input: Input = { x: 0, z: 0, aim: { x: -7, z: -0.5 }, spray: true, pulse: false, burst: false };
function sample(
  rank: number,
  nozzle: Player['nozzle'] = 'narrow',
  water = 300,
  open = false,
  burst = false,
) {
  const game = new Game();
  const fight = new Fight(game);
  Object.assign(game.player, { x: 0.5, z: -0.5, aim: input.aim, nozzle, water });
  for (const tile of game.map.tiles) tile.solid = false;
  fight['spawn']('market', { x: -1.5, z: -0.5 });
  const unit = fight.enemies[0];
  const before = unit.hp;
  game.survivors.rank.abrasion = rank;
  unit.open = open;
  if (burst) {
    const released = { ...input, spray: false };
    fight.step(0, { ...released, burst: true });
    expect(unit.hp).toBe(before);
    for (let i = 0; i < Math.ceil(2 / (JET_SPEED * STEP)); i++) fight.practiceHose(STEP, released);
    expect(unit.hp).toBeLessThan(before);
  } else {
    for (let i = 0; i < 30; i++) {
      // Same geometry and armor each tick so only the fitting changes damage.
      unit.open = open;
      game.survivors.rank.abrasion = rank;
      fight.practiceHose(STEP, input);
    }
  }
  return { damage: before - unit.hp, used: game.liters };
}

test.each([1, 2, 3, 4])(
  'Abrasive Jet rank %i boosts pressurized Narrow and bypasses a share of armor',
  (rank) => {
    const bonus = rank * 0.1;
    const stock = sample(0, 'narrow', 300, true);
    expect(stock.damage).toBeGreaterThan(0);
    expect(sample(rank, 'narrow', 300, true).damage).toBeCloseTo(stock.damage * (1 + bonus));
    expect(sample(rank).damage).toBeCloseTo(stock.damage * (1 + bonus) * (0.45 + 0.55 * bonus));
    expect(sample(rank).used).toBe(stock.used);
  },
);
test('other nozzles, zero-water trickle and Counterjet are not upgraded', () => {
  expect(sample(4, 'wide')).toEqual(sample(0, 'wide'));
  expect(sample(4, 'narrow', 0)).toEqual(sample(0, 'narrow', 0));
  expect(sample(4, 'narrow', 300, false, true)).toEqual(sample(0, 'narrow', 300, false, true));
});

test('each rank is draftable from its KIT minimum, and IV is the cap', () => {
  const game = new Game(true);
  const kit = game.survivors;
  kit.startWave();
  Object.assign(kit.rank, {
    ring: 3,
    rotor: 3,
    gate: 3,
    magnet: 3,
    coil: 3,
    bearings: 3,
    bumper: 3,
    kickturn: 1,
    echo: 3,
    rust: 4,
  });
  kit.wing = kit.surge = kit.rider = kit.grinding = true;
  kit.breakaway = kit.returnJet = kit.lastDrop = kit.capacitor = true;
  const roll = () => {
    kit.xp = kit.goal;
    kit.pickup(0, game.player);
    expect(kit.openDraft()).toBe(true);
    return kit.choices.includes('abrasion');
  };
  for (const [rank, minimum] of ABRASION_LEVELS.entries()) {
    expect(kit.level).toBe(minimum - 2);
    expect(roll()).toBe(false);
    kit.choose(kit.choices[0]);
    expect(roll()).toBe(true);
    expect(kit.rank.abrasion).toBe(rank);
    expect(kit.choose('abrasion')).toBe(true);
  }
  expect(equippedGadgets(game).find((card) => card.id === 'abrasion')?.rank).toBe(4);
  for (let i = 0; i < 10; i++) {
    expect(roll()).toBe(false);
    kit.choose(kit.choices[0]);
  }
});
