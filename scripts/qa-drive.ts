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
  walk(game, tap, step);

  if (game.build !== 'sprinkler') game.select('sprinkler');
  for (const site of sprinklerSites) {
    if (game.points < BUILD.sprinkler.cost) break;
    if (!game.deployables.some((item) => distance(item, site) < 0.5)) game.place(site);
  }
}

const dodgeDirections = [
  { x: 0, z: 0 },
  ...Array.from({ length: 8 }, (_, i) => {
    const angle = (i * Math.PI) / 4;
    return { x: Math.cos(angle), z: Math.sin(angle) };
  }),
];

export function defenseSteer(game: Game, home: Point): Point {
  const { player } = game;
  const disks: { at: Point; radius: number }[] = [];
  const lanes: { from: Point; dx: number; dz: number; length: number }[] = [];
  for (const drop of game.airdrops) {
    if (distance(drop, player) < 3.65) disks.push({ at: drop, radius: 1.8 });
  }
  for (const enemy of game.enemies) {
    if (enemy.impact) {
      const radius = (IMPACTS[enemy.kind]?.radius ?? 0) + 0.45;
      if (distance(enemy.impact, player) < radius + 1.9) disks.push({ at: enemy.impact, radius });
    }
    for (const ray of enemy.threat?.rays ?? []) lanes.push({ ...ray, from: enemy.threat!.from });
  }
  for (const bolt of game.threats) {
    if (distance(bolt, player) < 5) lanes.push({ ...bolt, from: bolt, length: 4.2 });
  }
  const penalty = (at: Point) => {
    let bad = 0;
    for (const { at: center, radius } of disks) {
      bad += 24 * Math.max(0, radius - distance(at, center));
    }
    for (const { from, dx, dz, length } of lanes) {
      const along = Math.max(0, Math.min(length, (at.x - from.x) * dx + (at.z - from.z) * dz));
      const miss = Math.hypot(at.x - from.x - dx * along, at.z - from.z - dz * along);
      bad += 30 * Math.max(0, 0.79 - miss);
    }
    return bad;
  };
  const walkHome = { x: (home.x - player.x) * 4, z: (home.z - player.z) * 4 };
  if (!disks.length && !lanes.length) return walkHome;
  // The driver only reacts to marks and shots visible to the player. It retreats
  // outside the actual impact radius rather than zigzagging into larger blasts.
  const length = Math.max(1, Math.hypot(walkHome.x, walkHome.z));
  const lead = (dir: Point, amount: number) => ({
    x: player.x + dir.x * amount,
    z: player.z + dir.z * amount,
  });
  const forward = { x: walkHome.x / length, z: walkHome.z / length };
  if (!penalty(player) && !penalty(lead(forward, 1))) return walkHome;
  let best = dodgeDirections[0];
  let low = Infinity;
  for (const dir of dodgeDirections) {
    const probe = { x: player.x, z: player.z };
    let mid = 0;
    for (let n = 0; n < 6; n++) {
      game.slide(probe, dir.x * 0.25, dir.z * 0.25, 0.25);
      if (n === 2) mid = penalty(probe);
    }
    const score = penalty(probe) + mid * 0.26 + distance(probe, home);
    if (score >= low) continue;
    best = dir;
    low = score;
  }
  return best;
}

export function defenseInput(game: Game): Input {
  // The headless campaign driver deliberately opens a queued pick as a player can.
  if (game.survivors.pending) game.openFieldDraft();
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
  const tap = game.map.taps[0];
  return {
    ...idle,
    ...defenseSteer(game, tap),
    aim: target,
    spray: range < 7.5 + game.levels.reach * 1.5,
    burst: player.water >= 19 && player.burstCharge < 1 && (player.burstCharge > 0 || range < 3),
    releaseBurst: player.burstCharge === 1,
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
