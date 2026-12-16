import { expect, test } from 'bun:test';
import { ABRASION_WAVES } from './abrasion';
import { Fight } from './fight';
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
  if (burst) fight.step(0, { ...input, spray: false, burst: true });
  else
    for (let i = 0; i < 30; i++) {
      // Same geometry and armor each tick so only the fitting changes damage.
      unit.open = open;
      game.survivors.rank.abrasion = rank;
      fight.practiceHose(STEP, input);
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

test('each rank is draftable only from its wave gate, and IV is the cap', () => {
  const game = new Game(true);
  const kit = game.survivors;
  // Pass through the real draft roll/choose logic; reserve a single synthetic pick on demand.
  const roll = () => {
    kit['unspent'] = 1;
    kit.level++;
    expect(kit.openDraft()).toBe(true);
    return kit.choices.includes('abrasion');
  };
  let wave = 1;
  for (const gate of ABRASION_WAVES) {
    while (wave < gate - 1) {
      kit.startWave();
      wave++;
    }
    for (let i = 0; i < 8; i++) {
      expect(roll()).toBe(false);
      kit.choose(kit.choices[0]);
    }
    kit.startWave();
    wave++;
    for (let i = 0; i < 32; i++) {
      if (roll()) {
        expect(kit.choose('abrasion')).toBe(true);
        break;
      }
      kit.choose(kit.choices[0]);
    }
    expect(kit.rank.abrasion).toBe(ABRASION_WAVES.indexOf(gate) + 1);
  }
  expect(equippedGadgets(game).find((card) => card.id === 'abrasion')?.rank).toBe(4);
  for (let i = 0; i < 10; i++) {
    expect(roll()).toBe(false);
    kit.choose(kit.choices[0]);
  }
});
