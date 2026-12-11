import { BUILD, IMPACTS } from '../src/content';
import { Game, STEP } from '../src/game';
import type { Input, Point, UpgradeId } from '../src/model';
import { cellAt, distance, Flow } from '../src/world';

export const idle: Input = {
  x: 0,
  z: 0,
  aim: { x: 0.5, z: -6 },
  spray: false,
  refill: false,
  burst: false,
  pulse: false,
};

const sprinklerSites: readonly Point[] = [
  { x: -1.5, z: 2.5 },
  { x: 2.5, z: -0.5 },
  { x: 6.5, z: -1.5 },
  { x: -6.5, z: -1.5 },
  { x: 0.5, z: -1.5 },
  { x: 0.5, z: 3.5 },
  { x: -2.5, z: 1.5 },
];

export const upgradePriority: readonly UpgradeId[] = ['sprinkler', 'force', 'reach', 'width', 'tank'];

type StepInput = (input: Input) => void;

function approach(game: Game, target: Point, step: StepInput) {
  for (let i = 0; i < 60 && game.phase === 'prep'; i++) {
    const x = target.x - game.player.x;
    const z = target.z - game.player.z;
    const meters = Math.hypot(x, z);
    if (meters <= 0.09) return;
    step({ ...idle, x: x / meters, z: z / meters });
  }
  throw new Error(`Could not walk to ${target.x}, ${target.z} in wave ${game.wave}`);
}

function walk(game: Game, destination: Point, step: StepInput) {
  const target = cellAt(destination.x, destination.z);
  let current = cellAt(game.player.x, game.player.z);
  if (current === target) return;

  const route = new Flow();
  route.clear();
  route.seed(target);
  route.fill(game.blocked);
  if (route.distance[current] < 0) throw new Error(`No path to ${destination.x}, ${destination.z}`);
  while (current !== target) {
    current = route.next(current);
    approach(game, game.map.tiles[current], step);
  }
}

export function prepareShortWave(game: Game, step: StepInput) {
  const tap = game.map.taps[0];
  // Start with the resident nearest dispatch and finish by the west tap.
  for (let i = game.residents.length - 1; i >= 0; i--) {
    const resident = game.residents[i];
    if (resident.helped) continue;
    walk(game, resident, step);
    game.interact();
    walk(game, resident.service === 'meter' ? tap : game.map.helper, step);
    game.interact();
    walk(game, resident, step);
    game.interact();
    if (!resident.helped) throw new Error(`Could not fulfill ${resident.name}'s request`);
  }
  walk(game, tap, step);

  if (game.build !== 'sprinkler') game.select('sprinkler');
  for (const site of sprinklerSites) {
    if (game.points < BUILD.sprinkler.cost) break;
    if (!game.deployables.some((item) => distance(item, site) < 0.5)) game.place(site);
  }
}

export function defenseInput(game: Game): Input {
  // The headless campaign driver makes the same field choice as a player.
  const card = game.survivors.choices[0];
  if (card) game.chooseFieldCard(card);
  const { player } = game;
  let target: Point = idle.aim;
  let range = Infinity;
  for (const enemy of game.enemies) {
    const meters = distance(player, enemy);
    if (enemy.hp <= 0 || meters >= range) continue;
    target = enemy;
    range = meters;
  }
  const danger =
    game.airdrops.find((drop) => distance(player, drop) < 1.8) ??
    game.enemies.find(
      (enemy) =>
        enemy.impact && distance(player, enemy.impact) < (IMPACTS[enemy.kind]?.radius ?? 0) + 0.6,
    )?.impact;
  const tap = game.map.taps[0];
  const x = danger ? (player.x < danger.x ? -1 : 1) : (tap.x - player.x) * 4;
  const z = danger ? 0 : (tap.z - player.z) * 4;

  return {
    ...idle,
    x,
    z,
    aim: target,
    spray: range < 7.5 + game.levels.reach * 1.5,
    burst: range < 3,
    pulse: range < 2.5,
  };
}

export type CampaignDrive = 'defend' | 'idle' | null;

// Installed only on the QA page: advance the production simulation without rendering every tick.
export function installCampaignDrive() {
  let drive: CampaignDrive = null;
  window.addEventListener('qa:campaign-drive', (event) => {
    drive = (event as CustomEvent<CampaignDrive>).detail;
  });

  const step = Game.prototype.step;
  Game.prototype.step = function (dt, input) {
    if (!drive) return step.call(this, dt, input);
    const phase = this.phase;
    if (phase === 'prep') {
      if (drive === 'defend') prepareShortWave(this, (controls) => step.call(this, STEP, controls));
      this.skip();
      return;
    }
    if (phase === 'upgrade' || phase === 'summary') return;
    for (let i = 0; i < 240 && this.phase === phase; i++) {
      step.call(this, STEP, drive === 'defend' && phase === 'combat' ? defenseInput(this) : idle);
    }
  };
}
