import assert from 'node:assert/strict';
import { Game, STEP } from '../src/game';
import {
  ATTACK_IDS,
  SUPPORT_IDS,
  MOD_IDS,
  WATER_IDS,
  GEAR_IDS,
  type ExpansionId,
  type GearId,
  isExpansionId,
} from '../src/expansion/ids';
import { BASE_NOZZLE_ORDER, compatible } from '../src/nozzles';
import { equip, tune, readGaragePair, type NozzlePair } from '../src/nozzle-pair';
import { gearMaxRank, isGearCard, type FieldCard } from '../src/survivors';
import { CampaignPilot, upgradePriority } from './qa-drive';
import { cellAt } from '../src/world';

const ids = [...WATER_IDS, ...MOD_IDS, ...GEAR_IDS, ...ATTACK_IDS, ...SUPPORT_IDS];
const builds = {
  night: ['G15', 'rotor', 'magnet', 'gate'],
  spotter: ['G16', 'rotor', 'gate', 'magnet'],
  depot: ['G17', 'G11', 'bearings', 'magnet', 'rotor'],
  main: ['G18', 'G11', 'coil', 'magnet', 'rotor'],
} satisfies Record<string, FieldCard[]>;
type Build = keyof typeof builds;
type Run = {
  seed: number;
  route: number;
  variationSeed: number;
  build: Build;
  short: boolean;
  yard: 'east' | 'circuit' | 'west';
};
type Evidence = Run & { wave: number; tick: number; action: string };
const examples = new Map<ExpansionId, Evidence>();

function bench(game: Game, credit: (id: ExpansionId, action: string) => void) {
  const original = readGaragePair(null);
  function refit(pair: NozzlePair, id: ExpansionId) {
    game.equip(pair);
    assert(game.player.nozzle === id || game.player.mutator === id);
    credit(id, 'equip');
  }
  for (const id of WATER_IDS) refit(equip(original, 0, id), id);
  for (const id of MOD_IDS) {
    const base = BASE_NOZZLE_ORDER.find((n) => compatible(n, id) === id);
    assert(base);
    refit(tune(equip(original, 0, base), 0, id), id);
  }
  game.equip(original);
}

function pick(game: Game, build: Build, credit: (id: GearId, action: string) => void) {
  const kit = game.survivors;
  const wasp = build === 'night' || build === 'spotter';
  // Bank levels for late tools. Wasp builds use early picks to acquire their prerequisites.
  if (game.wave < 12 && !wasp) return;
  if (game.wave < 14 && (wasp ? kit.rank.rotor === 3 : kit.cardRank('G11') === 3)) return;
  if (!game.openFieldDraft()) return;
  const priority: readonly FieldCard[] = builds[build];
  const best = () => priority.find((c) => kit.choices.includes(c));
  const tool = wasp ? 'rotor' : 'G11';
  if (!best() || (kit.cardRank(tool) < 3 && best() !== tool)) kit.reroll();
  const single = kit.choices.find((c) => isGearCard(c) && gearMaxRank(c) === 1);
  const card = best() ?? single ?? kit.choices.find((c) => c !== 'wing');
  assert(card && game.chooseFieldCard(card));
  if (isGearCard(card)) {
    assert(kit.cardRank(card) > 0);
    credit(card, 'draft');
  }
}

function placeCircuit(game: Game) {
  // Keep the circuit off the northern unloading files but inside the Wick Wagon's reach.
  game.select('cabinet');
  if (!game.place({ x: 4.5, z: -29.5 })) return;
  game.select('sprinkler');
  game.place({ x: 5.5, z: -29.5 });
}

function drive(run: Run) {
  const game = new Game(run.short, run.seed, false, run.route, 'campaign', {
    variationSeed: run.variationSeed,
  });
  function credit(id: ExpansionId, action: string) {
    if (examples.has(id)) return;
    examples.set(id, { ...run, wave: game.wave, tick: game.combatTick, action });
  }
  const pilot = new CampaignPilot((g) => pick(g, run.build, credit));
  const pair = equip(readGaragePair(null), 1, 'conductor');
  function arrivals() {
    for (const enemy of game.enemies) {
      const id = enemy.kind;
      if (!isExpansionId(id) || examples.has(id)) continue;
      const phase = game.statuses?.get(enemy.id)?.phase;
      if (id === 'S07') continue;
      if ((id === 'S11' || id === 'S12' || id === 'S14') && phase !== 'active') continue;
      credit(id, phase === 'active' || phase === 'announce' ? phase : 'arrival');
    }
  }
  function fight() {
    let steps = 0;
    while (game.phase === 'combat') {
      assert(++steps <= 6000, `stalled on wave ${game.wave}`);
      const input = pilot.input(game);
      if (game.wave === 15 && run.yard === 'east') {
        input.x = 8.5 - game.player.x;
        input.z = 5.5 - game.player.z;
      }
      const wick = game.intents.find((mark) => mark.source === 'S07' && mark.remaining === 1);
      const tile = wick && game.map.tiles[cellAt(wick.x, wick.z)];
      const wet = tile && tile.wet >= 0.25;
      game.step(STEP, input);
      if (wet && tile.wet === 0) credit('S07', 'dry');
      if (game.wave >= 11) arrivals();
      game.events.length = 0;
    }
  }
  while (game.phase === 'prep' && !game.receiver) {
    if (game.wave === 11) bench(game, credit);
    if (game.wave === 15 && run.yard === 'circuit') placeCircuit(game);
    if (game.wave === 15 && run.yard === 'east') {
      game.select('sprinkler');
      game.place({ x: 8.5, z: 6.5 });
    }
    if (game.wave >= 17) game.equip({ ...pair, active: 1 });
    pilot.prepare(game, (input) => game.step(STEP, input));
    fight();
    if (game.choices.length) {
      const upgrade = upgradePriority.find((id) => game.choices.includes(id)) ?? game.choices[0];
      assert(game.buyUpgrade(upgrade));
    }
  }
  return {
    ...run,
    wave: game.wave,
    phase: game.phase,
    gear: game.survivors.gear,
    rotor: game.survivors.rank.rotor,
  };
}

const seeds = [1, 2, 4, 5, 7, 8];
const matrix: Run[] = seeds.map((variationSeed) => ({
  seed: 0x53425553,
  variationSeed,
  route: 1 + (variationSeed % 6),
  build: 'depot',
  short: true,
  yard: variationSeed === 4 ? 'circuit' : 'east',
}));
const drafts: [number, Build][] = [
  [1, 'night'],
  [11, 'spotter'],
  [2, 'depot'],
  [4, 'main'],
  [13, 'depot'],
  [38, 'depot'],
  [1, 'depot'],
];
for (const [seed, build] of drafts)
  matrix.push({ seed, variationSeed: 1, route: 2, short: true, build, yard: 'west' });
const runs = matrix.map(drive);
const missing = ids.filter((id) => !examples.has(id));
const report = JSON.stringify(
  { runs, missing, examples: Object.fromEntries(ids.map((id) => [id, examples.get(id)])) },
  null,
  2,
);
if (Bun.argv[2]) await Bun.write(Bun.argv[2], report + '\n');
else console.log(report);
assert.deepEqual(missing, [], 'No legal campaign example');
