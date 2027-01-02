import { BUILD, IMPACTS, UNITS } from '../src/content';
import { Game, STEP } from '../src/game';
import type { Input, Point, UpgradeId } from '../src/model';
import { cellAt, distance, Flow } from '../src/world';
import { GUARD_ANGLE } from '../src/yokai';
import { STRAIGHT_REACH, SWEEP_REACH } from '../src/spider-crane';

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
  const fire = game.flameJet;
  if (fire && !game.call) lanes.push({ ...fire, from: fire, length: fire.length + 4 });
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
  const front = dx * Math.sin(boss.yaw) + dz * Math.cos(boss.yaw);
  const guarded = boss.guarding && front >= Math.cos(GUARD_ANGLE);
  const turn = evade ? Math.sign(side || 1) : 0;
  const retreat = boss.action === 'spin' || boss.action === 'slash';
  const move = retreat && gap < 6 ? 1 : !lane && gap > 5.2 ? -1 : 0;
  if (player.water < 24) game.useEmergencyTank();
  return {
    ...idle,
    x: flank ? dz : move * dx + turn * Math.cos(boss.yaw),
    z: flank ? -dx : move * dz - turn * Math.sin(boss.yaw),
    aim,
    spray: gap < 7 && boss.action !== 'draw' && !guarded && !boss.countering,
    pulse: gap < 2.8,
  };
}

export function defenseInput(game: Game): Input {
  // The headless campaign driver deliberately opens a queued pick as a player can.
  if (game.survivors.pending) game.openFieldDraft();
  const card = game.survivors.choices[0];
  if (card) game.chooseFieldCard(card);
  return aimAtNearest(game);
}

function aimAtNearest(game: Game, tap: Point = game.map.taps[0]) {
  const { player } = game;
  let target: Point = idle.aim;
  let range = Infinity;
  for (const enemy of game.enemies) {
    const meters = distance(player, enemy);
    if (enemy.hp <= 0 || meters >= range) continue;
    target = enemy;
    range = meters;
  }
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
function chooseDefenseCard(game: Game) {
  const p = game.player;
  const kit = game.survivors;
  if (kit.pending) game.openFieldDraft();
  const card =
    kit.choices.find((c) => c === 'patch' && p.hp < 70) ??
    kit.choices.find((c) => c === 'ring' || c === 'rotor' || c === 'magnet' || c === 'wing') ??
    kit.choices[0];
  if (card) game.chooseFieldCard(card);
}

function defendTap(game: Game, tap: Point, draft: (game: Game) => void) {
  const p = game.player;
  if (game.survivors.pending) draft(game);
  if (p.water < 30) game.useEmergencyTank();
  const input = aimAtNearest(game, tap);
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
  if (near < 2 && !game.flameJet && !game.threats.length && !game.enemies.some((e) => e.impact)) {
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

// Walk the two crossings rather than aiming at a waypoint through the rail fence.
const patrols: Record<number, readonly Point[]> = {
  11: [
    { x: -9.5, z: -5.5 },
    { x: -9.5, z: -1.5 },
  ],
  14: [
    { x: -11.5, z: 4.5 },
    { x: -11.5, z: -4.5 },
  ],
};

function steer(player: Point, at: Point) {
  return { x: (at.x - player.x) * 5, z: (at.z - player.z) * 5 };
}

export class CampaignPilot {
  private patrol = 0;
  private readonly route = new Flow();
  private destination = -1;
  private revision = -1;

  constructor(private readonly draft?: (game: Game) => void) {}

  private station(game: Game): Point {
    if (game.map.district === 'spillway') return game.map.taps[1];
    if (game.map.district === 'exchange') return { x: -8.5, z: 5.5 };
    return game.map.taps[0];
  }

  prepare(game: Game, step: StepInput) {
    this.patrol = 0;
    if (game.yokai) {
      while (game.canRepairMech) game.repairMech();
    } else if (game.wave <= 10) {
      if (game.short) prepareShortWave(game, step);
      else fortify(game, step);
    } else {
      this.service(game, step);
    }
    game.skip();
  }

  private service(game: Game, step: StepInput) {
    while (game.canRepairMech) game.repairMech();
    game.repairProperties();
    const tap = game.receiver ? game.map.taps[0] : this.station(game);
    if (
      !game.short &&
      game.map.district === 'exchange' &&
      !game.deployables.some((d) => d.kind === 'tap' && distance(d, tap) < 1.8)
    ) {
      game.select('tap');
      game.place({ x: tap.x + 1, z: tap.z });
    }
    walk(game, tap, step);
    while (game.timer > STEP && game.player.water < game.player.tank) {
      step(idle);
      if (!game.player.refilling) break;
    }
    if (game.receiver) return;
    const sites = game.map.tiles.filter((t) => distance(t, tap) < 9);
    sites.sort((a, b) => distance(a, tap) - distance(b, tap));
    if (game.build !== 'sprinkler') game.select('sprinkler');
    for (const site of sites) {
      if (game.points < BUILD.sprinkler.cost) break;
      if (game.deployables.every((other) => distance(other, site) > 2.5)) game.place(site, false);
    }
  }

  private walkTo(game: Game, destination: Point) {
    const at = cellAt(game.player.x, game.player.z);
    const to = cellAt(destination.x, destination.z);
    if (this.destination !== to || this.revision !== game.layoutRevision) {
      this.destination = to;
      this.revision = game.layoutRevision;
      this.route.clear();
      this.route.seed(to);
      this.route.fill(game.blocked);
    }
    return steer(game.player, at === to ? destination : game.map.tiles[this.route.next(at)]);
  }

  private intake(game: Game): Input {
    const boss = game.receiver!;
    const { player } = game;
    if (player.water < 24) game.useEmergencyTank();
    const dx = player.x - boss.x;
    const dz = player.z - boss.z;
    const gap = Math.hypot(dx, dz) || 1;
    if (boss.phase === 'straightWarn' || boss.phase === 'straightStrike') {
      const along = dx * boss.heading.x + dz * boss.heading.z;
      const lateral = dx * boss.heading.z - dz * boss.heading.x;
      if (along > 0 && along < STRAIGHT_REACH + 1.5 && Math.abs(lateral) < 2.4) {
        const side = lateral >= 0 ? 1 : -1;
        return {
          ...idle,
          x: boss.heading.z * side,
          z: -boss.heading.x * side,
          aim: boss.active ?? { x: boss.x, z: boss.z },
        };
      }
      return idle;
    }
    if (boss.phase === 'sweepWarn' || boss.phase === 'sweepStrike') {
      if (gap < SWEEP_REACH + 2) {
        return { ...idle, x: dx / gap, z: dz / gap, aim: { x: boss.x, z: boss.z } };
      }
      return idle;
    }
    const face = boss.active;
    if (boss.phase !== 'exposed' || !face) {
      return { ...idle, aim: face ?? { x: boss.x, z: boss.z + 1.65 } };
    }
    const sx = face.x - player.x;
    const sz = face.z - player.z;
    const range = Math.hypot(sx, sz) || 1;
    if (range > 4.2) return { ...idle, ...this.walkTo(game, face), aim: face };
    return { ...idle, aim: face, spray: true, pulse: range < 2.4 };
  }

  input(game: Game): Input {
    if (game.yokai) return duelInput(game);
    if (game.receiver) return this.intake(game);
    if (game.wave <= 10 && game.short) {
      if (!this.draft) return defenseInput(game);
      if (game.survivors.pending) this.draft(game);
      return aimAtNearest(game);
    }
    const tap = this.station(game);
    const input = defendTap(game, tap, this.draft ?? chooseDefenseCard);
    const stop = patrols[game.wave]?.[this.patrol];
    if (game.wave <= 10 || (!stop && distance(game.player, tap) < 4)) return input;
    if (stop && distance(game.player, stop) < 0.4) this.patrol++;
    return { ...input, ...this.walkTo(game, stop ?? tap) };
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
  const pilots = new WeakMap<Game, CampaignPilot>();
  const present = () => {
    presenting = true;
    requestAnimationFrame(() => {
      presenting = false;
    });
  };
  const step = Game.prototype.step;
  Game.prototype.step = function (dt, input) {
    if (presenting) return;
    if (!drive) return step.call(this, dt, input);
    const phase = this.phase;
    let pilot = pilots.get(this);
    if (!pilot) pilots.set(this, (pilot = new CampaignPilot()));
    if (phase === 'prep') {
      if (drive === 'defend') pilot.prepare(this, (controls) => step.call(this, STEP, controls));
      else this.skip();
      return present();
    }
    if (phase === 'upgrade' || phase === 'summary') return;
    const receiver = this.receiver?.phase;
    const yokai = this.yokai;
    const breaks = this.receiver?.breakOrder.length;
    for (let i = 0; i < 240 && this.phase === phase; i++) {
      const controls = drive === 'defend' && phase === 'combat' ? pilot.input(this) : idle;
      step.call(this, STEP, controls);
      if (yokai && !this.yokai && this.wave === 11) drive = null;
      if (
        this.phase !== phase ||
        receiver !== this.receiver?.phase ||
        breaks !== this.receiver?.breakOrder.length
      )
        return present();
      if (this.yokai && i >= 29) return present();
      if (!sampledStreak && this.short && this.streak.badge) {
        // Present at least one earned chain before batching through its expiry.
        sampledStreak = true;
        return present();
      }
    }
  };
}
