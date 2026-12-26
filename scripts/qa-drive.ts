import { BUILD, IMPACTS, UNITS } from '../src/content';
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

// Respond only to the same locked warnings and exposed machinery visible in play.
export function duelInput(game: Game): Input {
  const { player } = game;
  const boss = game.yokai!;
  const aim = boss.berserk ? boss.parts.core : boss.parts.body;
  const gap = distance(player, boss);
  const dx = (player.x - boss.x) / gap;
  const dz = (player.z - boss.z) / gap;
  const lane = boss.action === 'flame' || boss.action === 'thrust';
  const side = dx * Math.cos(boss.yaw) - dz * Math.sin(boss.yaw);
  const evade = lane && Math.abs(side * gap) < 2.2;
  const flank = boss.guarding && gap < 7;
  const turn = evade ? Math.sign(side || 1) : 0;
  const retreat = boss.action === 'spin' || boss.action === 'slash';
  const move = retreat && gap < 6 ? 1 : !lane && gap > 5.2 ? -1 : 0;
  if (player.water < 24) game.useEmergencyTank();
  return {
    ...idle,
    x: flank ? dz : move * dx + turn * Math.cos(boss.yaw),
    z: flank ? -dx : move * dz - turn * Math.sin(boss.yaw),
    aim,
    spray: gap < 7 && boss.action !== 'draw',
    pulse: gap < 2.8,
  };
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
    burst: player.water >= 19 && player.burstCooldown <= 0 && range < 3,
    pulse: range < 2.5,
  };
}

// A long shift needs active repairs, a spread of sprinklers, and room to backpedal.
function defendTap(game: Game) {
  const p = game.player,
    tap = game.map.taps[0];
  const kit = game.survivors;
  if (kit.pending) game.openFieldDraft();
  const card =
    kit.choices.find((c) => c === 'patch' && p.hp < 70) ??
    kit.choices.find((c) => c === 'ring' || c === 'rotor' || c === 'magnet' || c === 'wing') ??
    kit.choices[0];
  if (card) game.chooseFieldCard(card);
  if (p.water < 30) game.useEmergencyTank();
  const input = defenseInput(game);
  let near = Infinity;
  let dx = 0,
    dz = 0;
  for (const enemy of game.enemies) {
    const gap = distance(enemy, p);
    near = Math.min(near, gap);
    const radius = UNITS[enemy.kind].radius + 1.6;
    if (gap > radius) continue;
    const k = (radius - gap) / Math.max(0.1, gap);
    dx += k * (p.x - enemy.x);
    dz += k * (p.z - enemy.z);
  }
  if (near < 2 && !game.threats.length && !game.enemies.some((e) => e.impact)) {
    input.x = dx * 3 + (tap.x - p.x) * 0.75;
    input.z = dz * 3 + (tap.z - p.z) * 0.75;
  }
  const need = p.water < 100 && near > 2.5 && distance(p, tap) < 1.8;
  input.spray &&= !need;
  input.burst &&= near < 2.1;
  input.pulse = near < 1.6;
  return input;
}
function fortify(game: Game, step: StepInput) {
  while (game.canRepairMech) game.repairMech();
  prepareShortWave(game, step);
  const tap = game.map.taps[0];
  const sites = game.map.tiles
    .filter((t) => distance(t, tap) < 8)
    .sort((a, b) => distance(a, tap) - distance(b, tap));
  for (const at of sites) {
    if (game.points < 18) break;
    if (game.deployables.every((item) => distance(item, at) > 2.25)) game.place(at, false);
  }
  while (game.canBuyTank) game.buyEmergencyTank();
  // Use prep to refill instead of meeting the next convoy with an empty hose.
  for (let i = 0; i < 5 / STEP && game.player.water < game.player.tank; i++) {
    step(idle);
    if (!game.player.refilling) break;
  }
  // Protect the last standing address as well as the tap, without blocking its frontage.
  for (const site of game.map.objectives) {
    if (site.hp <= 0 || game.points < BUILD.sprinkler.cost) continue;
    for (const tile of game.map.tiles) {
      if (game.points < BUILD.sprinkler.cost) break;
      if (distance(tile, site) > 4.5) continue;
      if (game.deployables.every((item) => distance(item, tile) > 1.5)) game.place(tile, false);
    }
  }
}

export type CampaignDrive = 'defend' | 'idle' | null;

// Installed only on the QA page: advance the production simulation without rendering every tick.
export function installCampaignDrive() {
  let drive: CampaignDrive = null;
  window.addEventListener('qa:campaign-drive', (event) => {
    drive = (event as CustomEvent<CampaignDrive>).detail;
  });

  let sampledStreak = false;
  let presenting = false;
  const step = Game.prototype.step;
  Game.prototype.step = function (dt, input) {
    if (presenting) return;
    if (!drive) return step.call(this, dt, input);
    const phase = this.phase;
    if (phase === 'prep') {
      if (this.yokai) {
        while (this.canRepairMech) this.repairMech();
        this.skip();
        return;
      }
      if (drive === 'defend') {
        const prepare = this.short ? prepareShortWave : fortify;
        prepare(this, (controls) => step.call(this, STEP, controls));
      }
      this.skip();
      return;
    }
    if (phase === 'upgrade' || phase === 'summary') return;
    const play = this.yokai ? duelInput : this.short ? defenseInput : defendTap;
    for (let i = 0; i < 240 && this.phase === phase; i++) {
      step.call(this, STEP, drive === 'defend' && phase === 'combat' ? play(this) : idle);
      if (this.yokai && i >= 29) return;
      if (!sampledStreak && this.short && this.streak.badge) {
        // Present at least one earned chain before batching through its expiry.
        sampledStreak = presenting = true;
        requestAnimationFrame(() => {
          presenting = false;
        });
        return;
      }
    }
  };
}
