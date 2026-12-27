import { Yokai, YOKAI_RADIUS, DEMOLITION_TIME } from './yokai';
import { EnemyScrap } from './enemy-scrap';
import { ARRIVAL, FRAGRANCE_WAVES, HYDROGEN_BANTER, UTILITY_GRANTS } from './civic';
import { BOSSES, BUILD, POLICY, TANK_CAPACITY, TANK_UPGRADE, UPGRADES } from './content';
import { Fight } from './fight';
import {
  approachVelocity,
  DASH_COOLDOWN,
  DASH_COST,
  DASH_MIN_SPEED,
  DASH_SECONDS,
  DASH_SPEED,
  GLIDE_DRAIN,
  GLIDE_MAX_SPEED,
  GLIDE_MIN_SPEED,
  isSlipstream,
  Kickturn,
  KICKTURN_COST,
  RECOIL_LIMIT,
  SLIPSTREAM_DRAIN,
  SLIPSTREAM_SPEED,
} from './movement';
import { FieldKit, type FieldCard } from './survivors';
import { StreetScenery } from './destruction';
import { CALL_ORDER, MISSED_CALL_LIMIT } from './calls';
import { ISLAND_RADIUS, outsideTown, rimDistance } from './island';
import type {
  BuildKind,
  CallStatus,
  ContextAction,
  Deployable,
  DistrictMap,
  GameEvent,
  GameView,
  Input,
  Notice,
  Objective,
  Phase,
  Player,
  Point,
  Signal,
  Tap,
  Tile,
  UpgradeId,
} from './model';
import {
  cellAt,
  claimConstructionYard,
  distance,
  districtFor,
  Flow,
  frontage,
  makeMap,
  surroundingFor,
  NO_CELL,
} from './world';
import { ScrapStreak } from './streak';

export const STEP = 1 / 60;
export const EMERGENCY_TANK = { price: 12, liters: 40, limit: 5 } as const;
export const MECH_REPAIR = { price: 12, health: 25, maxHealth: 100 } as const;
const LAPS = 10;
const REPAIR = 10;
const PERMIT_REPAIR = 4;
export const EVACUATION = 3.1;
const REZONING = 4.4;
const ECONOMY_BONUS = 2;
const PLAYER_RADIUS = 0.25;
const WALK_SPEED = 5.4;
const PROP_PLOW_SPEED = 8;
const PROP_PLOW_LOSS = 0.75;
const TAP_FLOW = 48; // L/s, doubling after two seconds at the same tap.
const TAP_RAMP_SECONDS = 2;
const REFILLING = { kind: 'refill', label: 'Refilling' } as const;
const GENERAL_THREAT = 'Protect the marked properties. Keep an open lane to a tap.';
const TIMINGS = { normal: [20, 90], short: [9, 11] } as const;
const CALL_TIMINGS = { normal: [20, 46], short: [9, 24] } as const;
const UPGRADE_LIST = Object.keys(UPGRADES) as UpgradeId[];
const EMPTY_LEVELS: Record<UpgradeId, number> = {
  width: 0,
  reach: 0,
  force: 0,
  tank: 0,
  refill: 0,
  recycle: 0,
  sprinkler: 0,
  barrier: 0,
  helper: 0,
  permit: 0,
  economy: 0,
  reserve: 0,
};

/** Retain the old score footprint. The new piers and freight lanes give room
 * to maneuver, not automatic points for an untouched outer ring of clean land. */
function scoreFootprint(map: DistrictMap) {
  const report = map.tiles.filter(
    (tile) => !tile.solid && rimDistance(tile, 'croatia') >= ISLAND_RADIUS - 21,
  );
  return { report, pavement: report };
}

export class Game implements GameView {
  map: DistrictMap;
  private scoring: { report: Tile[]; pavement: Tile[] };
  readonly scrap = new EnemyScrap();
  readonly streak = new ScrapStreak();
  private scrapBlocked = (x: number, z: number) => this.blocked(cellAt(x, z));
  scenery = this.newScenery();
  player: Player;
  phase: Phase = 'prep';
  timer: number;
  wave = 1;
  pressure = 0;
  points = 36;
  emergencyTanks = 0;
  deployables: Deployable[] = [];
  events: GameEvent[] = [];
  notice: Notice | null = null;
  build: BuildKind | null = null;
  choices: UpgradeId[] = [];
  levels = { ...EMPTY_LEVELS };
  pickup: Point | null = null;
  stamp = 0;
  evicted = false;
  disabled = 0;
  liters = 0;
  completed = 0;
  call: CallStatus | null = null;
  yokai?: Yokai;

  navigation = new Flow();
  private housingCheck = new Flow();
  private placementKey = NO_CELL;
  private placementValid = false;

  private readonly durations: readonly [number, number];
  readonly survivors: FieldKit;
  private fight = new Fight(this);
  private occupied = new Map<number, Deployable>();
  private noticeTime = 0;
  private clankerGrants = 0;
  private lastClankerWave = 0;
  private repairPermits = 0;
  private hintTimes = new Map<string, number>();
  private runningClock = 0;
  private worldClock = 0;
  private cleanSeconds = 0;

  private desirability = 0;
  private defenseScore = 0;
  private cleanWork = 0;
  private efficiencyCredit = 0;
  private glideHeld = false;
  private ramRecovery = 0;
  private ramClutchSpent = false;
  private readonly kickturn = new Kickturn();
  private readonly travelFrom = { x: 0, z: 0 };
  private readonly travelTo = { x: 0, z: 0 };
  private hoseBusy = false;
  private refillTap?: Tap | Deployable;
  private refillSeconds = 0;
  private layoutChanged = true;
  private rng: number;

  constructor(
    readonly short = false,
    seed = 0x53425553,
    oneCall = false,
    readonly route = 1 + ((seed >>> 0) % 6),
    readonly start: 'campaign' | 'yokai' = 'campaign',
  ) {
    const district = start === 'yokai' ? districtFor(LAPS) : districtFor(1);
    this.map = makeMap(district, surroundingFor(district, route));
    this.scoring = scoreFootprint(this.map);
    this.player = this.newPlayer();
    this.rng = seed || 1;
    this.survivors = new FieldKit(seed, start === 'yokai' ? LAPS : 0);
    const timings = oneCall ? CALL_TIMINGS : TIMINGS;
    this.durations = short ? timings.short : timings.normal;
    this.timer = this.durations[0];
    this.loadCivicSites();
    if (start === 'yokai') {
      this.wave = LAPS;
      claimConstructionYard(this.map);
      this.startFinale();
      return;
    }
    this.survivors.startWave();
    if (oneCall) {
      this.call = { target: CALL_ORDER[0], missed: 0, limit: MISSED_CALL_LIMIT };
      this.say('Dispatch', 'One address per wave. Start when you’re ready.', 6);
    } else {
      this.say('Dispatch', 'Protect the marked properties. Use prep to place a sprinkler.', 9);
    }
  }

  get echoFronts() {
    return this.fight.echoFronts;
  }

  get flameJet() {
    return this.fight.threats.flameJet;
  }

  get threats() {
    return this.fight.threats.bolts;
  }

  get airdrops() {
    return this.fight.airdrops;
  }

  get landings() {
    return this.fight.landings.vessels;
  }

  get enemies() {
    return this.fight.enemies;
  }

  get score() {
    const waves = 260 * this.completed;
    const clean = Math.floor(this.cleanSeconds * (this.short ? 5 : 1));
    const defense = this.defenseScore;
    const efficiency = Math.max(0, Math.floor(this.efficiencyCredit - this.liters * 0.75));
    const chain = this.streak.bonus;
    return {
      total: waves + clean + defense + efficiency + chain,
      waves,
      clean,
      defense,
      efficiency,
      chain,
    };
  }

  get forecast() {
    if (this.yokai)
      return this.yokai.berserk
        ? 'Yokai: dodge the spin and spray the green cards. Break the mask to stop the flame.'
        : 'Yokai: flank the guard and break the case. Pass near purple canisters for an automatic 80 L refill.';
    const shift = this.phase === 'prep' ? this.wave : Math.min(this.wave + 1, LAPS);
    const incoming = ARRIVAL[shift] ?? GENERAL_THREAT;
    const policy = POLICY[shift];
    const damaged = this.map.objectives.find((o) => o.hp > 0 && o.hp < o.capacity * 0.55);
    let advice = '';
    if (this.player.water < this.player.tank * 0.3)
      advice = ' Your tank is low. Refill at the west blue tap.';
    else if (damaged) advice = ` ${damaged.name} is exposed. Repair it during prep.`;
    else if (shift > 1 && !this.deployables.length) advice = ' Use prep to place a defense.';
    return `Wave ${shift}: ${incoming}${policy ? ` ${policy}` : ''}${advice}`;
  }

  get interaction(): ContextAction | null {
    return this.findInteraction();
  }

  get placement() {
    return this.placementAt(this.player.aim);
  }

  placementAt(at: Point) {
    if (this.phase !== 'prep' || !this.build) return null;
    const index = cellAt(at.x, at.z);
    if (index === NO_CELL) return null;
    const tile = this.map.tiles[index];
    const valid = this.canPlace(this.build, index);
    const linked = valid && this.build === 'sprinkler' && this.fight.nearestRelay(tile) === tile;
    return { at: tile, valid, linked };
  }

  step(dt: number, input: Input) {
    if (this.phase === 'upgrade' || this.phase === 'summary' || this.survivors.choices.length) return;
    if (this.phase === 'eviction' || this.phase === 'defeat') {
      const remaining = this.timer - dt;
      this.timer = remaining <= 1e-8 ? 0 : remaining;
      if (this.evicted) this.stamp = 1 - this.timer / REZONING;
      if (this.timer === 0) this.phase = 'summary';
      return;
    }

    this.clock(dt);
    this.movePlayer(dt, input);
    if (this.phase === 'combat') {
      this.streak.step(dt);
      this.fight.step(dt, input);
      if (this.player.water <= 0) this.player.boosted = this.player.thrusting = false;
    }
    if (
      this.player.hp <= 0 ||
      (!this.call && !this.yokai && !this.map.objectives.some((o) => o.hp > 0))
    ) {
      this.finish(false);
      return;
    }

    if (this.phase === 'prep') {
      this.survivors.pickup(dt, this.player);
      if (this.call) return; // Give the player time to walk the block.
    }
    if (this.call && this.phase === 'combat' && this.map.objectives[this.call.target].hp <= 0) {
      this.resolve(true);
      return;
    }
    if (this.phase === 'combat') {
      this.fight.stepGear(dt);
      if (this.yokai) {
        this.timer = this.yokai.age;
        if (!this.map.demolished && this.timer >= DEMOLITION_TIME) this.demolishDistrict();
        if (this.yokai.parts.core.hp <= 0) {
          this.wreck(this.yokai, 30);
          this.defenseScore += 500;
          this.finish(true);
        }
        return;
      }
    }
    this.timer = Math.max(0, this.timer - dt);
    // The timer is a survival limit, not a mandatory wait after the last kill.
    if (this.timer <= 1e-8 || (this.phase === 'combat' && this.fight.cleared)) this.advance();
  }

  stopHose() {
    this.hoseBusy = false;
    this.fight.stopHose();
  }

  // The garage and simulation tests exercise real controls without advancing a shift.
  stepPractice(dt: number, input: Input) {
    this.clock(dt);
    this.movePlayer(dt, input);
    this.fight.practiceHose(dt, input);
    if (this.player.water <= 0) this.player.boosted = this.player.thrusting = false;
  }

  fitImpeller(fitting: 'pump' | 'clutch') {
    if (this.phase !== 'prep' || this.survivors.choices.length || this.survivors.impeller !== 'carried')
      return false;
    this.survivors.impeller = fitting;
    this.signal('build', this.player);
    return true;
  }

  spendRamClutch() {
    if (this.survivors.impeller !== 'clutch' || this.ramClutchSpent) return false;
    this.ramClutchSpent = true;
    return true;
  }

  get emergencyTankLimit() {
    return EMERGENCY_TANK.limit + this.levels.reserve;
  }

  get kickturnsRemaining() {
    return this.kickturn.remaining(this.survivors.rank.kickturn, this.player.gliding);
  }

  get canBuyTank() {
    return (
      this.phase === 'prep' &&
      this.player.hp > 0 &&
      !this.survivors.choices.length &&
      this.emergencyTanks < this.emergencyTankLimit &&
      this.points >= EMERGENCY_TANK.price
    );
  }

  get affordableTanks() {
    if (!this.canBuyTank) return 0;
    return Math.min(
      this.emergencyTankLimit - this.emergencyTanks,
      Math.floor(this.points / EMERGENCY_TANK.price),
    );
  }

  buyEmergencyTank(all = false) {
    const count = all ? this.affordableTanks : Number(this.canBuyTank);
    if (!count) return false;
    this.points -= count * EMERGENCY_TANK.price;
    this.emergencyTanks += count;
    this.signal('build', this.player);
    return true;
  }

  get canUseTank() {
    return (
      (this.phase === 'prep' || this.phase === 'combat') &&
      this.player.hp > 0 &&
      !this.survivors.choices.length &&
      this.emergencyTanks > 0 &&
      // Match the whole-liter cockpit gauge: the last partial liter already reads full.
      Math.ceil(this.player.water) < this.player.tank
    );
  }

  useEmergencyTank() {
    if (!this.canUseTank) return false;
    this.emergencyTanks--;
    this.topUp(EMERGENCY_TANK.liters);
    this.signal('refill', this.player);
    return true;
  }

  topUp(liters: number) {
    const p = this.player;
    p.water = Math.min(p.tank, p.water + liters);
    if (p.water === p.tank) this.stopRefill();
  }

  get mechRepairHealth() {
    return Math.max(0, Math.min(MECH_REPAIR.health, MECH_REPAIR.maxHealth - this.player.hp));
  }

  get canRepairMech() {
    return (
      (this.phase === 'prep' || this.phase === 'upgrade') &&
      !this.survivors.choices.length &&
      this.player.hp > 0 &&
      this.mechRepairHealth > 0 &&
      this.points >= MECH_REPAIR.price
    );
  }

  repairMech() {
    if (!this.canRepairMech) return false;
    this.points -= MECH_REPAIR.price;
    this.player.hp += this.mechRepairHealth;
    this.signal('build', this.player);
    return true;
  }

  skip() {
    if (this.phase === 'prep' && !this.survivors.choices.length) this.advance();
  }

  select(kind: BuildKind) {
    if (this.yokai && kind === 'tap') return;
    if (this.phase === 'prep' && !this.survivors.choices.length)
      this.build = kind === this.build ? null : kind;
  }

  place(at: Point, notify = true) {
    if (this.phase !== 'prep' || !this.build || this.survivors.choices.length) return false;
    const index = cellAt(at.x, at.z);
    if (!this.canPlace(this.build, index)) {
      const message =
        this.points < BUILD[this.build].cost
          ? 'Not enough civic points.'
          : 'Site occupied or route blocked.';
      if (notify) this.say('Dispatch', message, 2.4);
      return false;
    }
    const { x, z } = this.map.tiles[index];
    const kind = this.build;
    const capacity =
      BUILD[kind].hp + (kind === 'barrier' || kind === 'planter' ? this.levels.barrier * 40 : 0);
    const item = { x, z, kind, hp: capacity, capacity };
    this.points -= BUILD[kind].cost;
    this.deployables.push(item);
    this.occupied.set(index, item);
    this.layoutChanged = true;
    this.placementKey = NO_CELL;
    this.signal('build', item);
    return true;
  }

  interact() {
    if (this.survivors.choices.length) return false;
    const action = this.findInteraction();
    if (!action) return false;
    switch (action.kind) {
      case 'helper':
        this.grantUtility();
        return true;
      case 'pickup':
        this.pickup = null;
        this.points += 9;
        this.signal('build', this.player);
        break;
      case 'repair':
        this.repair(action.target);
        break;
    }
    return false;
  }

  private get canDraft() {
    return this.player.hp > 0 && (this.phase === 'prep' || this.phase === 'combat');
  }

  openFieldDraft() {
    if (!this.canDraft || !this.survivors.openDraft()) return false;
    this.stopHose();
    this.player.boosted = this.player.thrusting = false;
    this.signal('upgrade', this.player);
    return true;
  }

  closeFieldDraft() {
    return this.survivors.closeDraft();
  }

  chooseFieldCard(card: FieldCard) {
    if (!this.canDraft || !this.survivors.choose(card)) return false;
    if (card === 'patch') this.player.hp = Math.min(100, this.player.hp + 25);
    if (card === 'flush') this.topUp(40);
    if (card === 'voucher') this.points += 12;
    this.signal('stamp', this.player);
    return true;
  }

  buyUpgrade(id: UpgradeId) {
    if (this.phase !== 'upgrade' || !this.choices.includes(id)) return false;
    this.applyUpgrade(id);
    this.choices = [];
    this.nextWave();
    return true;
  }

  private applyUpgrade(id: UpgradeId) {
    this.levels[id]++;
    if (id === 'permit') this.repairPermits++;
    if (id === 'tank') {
      this.player.tank += TANK_UPGRADE;
      this.player.water += TANK_UPGRADE;
    }
    if (id === 'barrier') {
      for (const item of this.deployables) {
        if (!this.isWall(item.kind)) continue;
        item.capacity += 40;
        item.hp += 40;
      }
    }
    this.signal('upgrade', this.player);
  }

  private grantUtility() {
    if (this.notice?.grant) this.notice = null;
    if (this.clankerGrants >= 4) return;
    if (!this.clankerGrants) {
      this.points += 5;
      this.clankerGrants++;
      this.lastClankerWave = this.wave;
      this.announceGrant('Field grant issued: +5 CP. I put the rest of the funding in the plan.');
      return;
    }
    if (this.wave - this.lastClankerWave < 4 - this.levels.helper) return;

    const sprinklers = this.deployables.some((item) => item.kind === 'sprinkler');
    let utility: UpgradeId | undefined;
    if (this.player.water < this.player.tank / 2 && this.levels.refill < 3) utility = 'refill';
    else if (sprinklers && this.levels.sprinkler < 3) utility = 'sprinkler';
    else utility = UTILITY_GRANTS.find((id) => this.levels[id] < 3);
    if (!utility) return;

    this.clankerGrants++;
    this.lastClankerWave = this.wave;
    this.applyUpgrade(utility);
    const upgrade = UPGRADES[utility];
    this.announceGrant(`Free field upgrade: ${upgrade.name}. ${upgrade.description}`);
  }

  private announceGrant(text: string) {
    // The Clanker dialog freezes the clock. Retire the grant on the next step.
    this.say('Coolcode', text, 0, { grant: true });
  }

  random() {
    this.rng ^= this.rng << 13;
    this.rng ^= this.rng >>> 17;
    this.rng ^= this.rng << 5;
    return (this.rng >>> 0) / 4294967296;
  }

  signal(kind: Signal, at: Point, strength?: number) {
    this.events.push({ kind, at: { x: at.x, z: at.z }, strength });
  }

  say(speaker: string, text: string, seconds = 5, details?: Omit<Notice, 'speaker' | 'text'>) {
    if (details?.subtitle && this.notice && !this.notice.subtitle) return;
    if (speaker === 'Neon' || speaker === 'Hydrogen') {
      const key = `${speaker}:${text}`;
      if ((this.hintTimes.get(key) ?? 0) > this.runningClock) return;
      this.hintTimes.set(key, this.runningClock + (speaker === 'Neon' ? 22 : 55));
    }

    this.notice = { speaker, text, ...details };
    this.noticeTime = seconds;
  }

  private terrainBlocks(index: number) {
    return index === NO_CELL || this.map.tiles[index].solid || this.scenery.blocked(index);
  }

  readonly blocked = (index: number) => this.terrainBlocks(index) || this.isWallAt(index);

  private isWallAt(cell: number) {
    const item = this.occupied.get(cell);
    return item !== undefined && this.isWall(item.kind);
  }

  // Raised sprinkler spray clears low planters, not barricades or scenery.
  readonly sprinklerBlocked = (index: number) =>
    this.terrainBlocks(index) || this.occupied.get(index)?.kind === 'barrier';

  slide(at: Point, dx: number, dz: number, radius: number, flying = false) {
    if (this.clearAt(at.x + dx, at.z, radius, flying)) at.x += dx;
    if (this.clearAt(at.x, at.z + dz, radius, flying)) at.z += dz;
  }

  obstacle(index: number) {
    return this.occupied.get(index);
  }

  refreshRoutes() {
    if (!this.layoutChanged) return;
    this.layoutChanged = false;
    this.buildFlow(this.navigation, NO_CELL, true);
  }

  attackable(index: number) {
    return (!this.call || this.call.target === index) && (this.map.objectives[index]?.hp ?? 0) > 0;
  }

  damageObjective(index: number, damage: number) {
    if (!this.attackable(index)) return;
    const objective = this.map.objectives[index];
    objective.hp = Math.max(0, objective.hp - damage);
    if (objective.hp > 0) return;
    this.layoutChanged = true;
    if (this.call) {
      this.signal('claim', objective);
      return;
    }
    for (const tile of this.map.tiles) {
      if (!frontage(objective, tile)) continue;
      tile.claimed = true;
      tile.dirt = Math.max(tile.dirt, 0.75);
    }
    this.signal('claim', objective);
  }

  private removeBuild(item: Deployable) {
    this.fight.unlink(item);
    this.occupied.delete(cellAt(item.x, item.z));
    this.deployables.splice(this.deployables.indexOf(item), 1);
    this.layoutChanged = true;
    this.placementKey = NO_CELL;
  }

  damageBuild(item: Deployable, damage: number) {
    item.hp -= damage;
    if (item.hp > 0) return;
    this.removeBuild(item);
    this.signal('claim', item);
  }

  wreck(at: Point, reward: number, direct = false, ramFrom?: Point) {
    if (direct && this.phase === 'combat') this.streak.add();
    this.survivors.drop(at, reward);
    this.disabled++;
    this.points += reward;
    this.efficiencyCredit += reward * 3;
    const streak = direct && this.phase === 'combat' ? this.streak.count : 0;
    this.events.push({ kind: 'shutdown', at: { x: at.x, z: at.z }, from: ramFrom, streak });
    return streak;
  }

  clean(index: number, amount: number) {
    if (index === NO_CELL) return;
    const tile = this.map.tiles[index];
    const removed = Math.min(tile.dirt, amount);
    tile.dirt -= removed;
    if (tile.dirt < 0.001) tile.dirt = 0;
    tile.wet = Math.max(tile.wet, 0.8);
    this.cleanWork += removed;
    if (this.cleanWork >= 2.5) {
      this.points++;
      this.cleanWork -= 2.5;
    }
    this.efficiencyCredit += removed * 1.4;
  }

  private isWall(kind: BuildKind) {
    return kind === 'barrier' || kind === 'planter';
  }

  private newPlayer(): Player {
    const { x, z } = this.map.start;
    return {
      x,
      z,
      hp: 100,
      water: TANK_CAPACITY,
      tank: TANK_CAPACITY,
      pulseCooldown: 0,
      perfectFlash: 0,
      burstCooldown: 0,
      dashTime: 0,
      dashCooldown: 0,
      dashChain: 0,
      dashAge: Infinity,
      dodged: false,
      dodgeFlash: 0,
      glideVelocity: { x: 0, z: 0 },
      thrusting: false,
      boosted: false,
      gliding: false,
      refilling: false,
      hurt: 0,
      aim: { x, z: z - 1 },
      moving: false,
      spraying: false,
      streamEnd: { x, z },
      nozzle: 'narrow',
      mutator: 'standard',
      streamLanes: [],
    };
  }

  private advance() {
    if (this.phase === 'prep') {
      this.phase = 'combat';
      this.timer = this.durations[1];
      this.build = null;
      this.notice = null;
      this.refreshRoutes();
      if (this.yokai) this.timer = 0;
      else this.fight.begin(this.timer, BOSSES[this.wave]);
      this.signal('wave', this.player);
    } else if (this.phase === 'combat') {
      this.resolve();
    }
  }

  private resolve(missedCall = false) {
    if (missedCall && this.call) {
      this.call.missed++;
    } else {
      this.completed++;
    }
    this.survivors.endWave();
    this.streak.end();
    this.fight.clear();
    this.player.moving = false;
    this.hoseBusy = false;
    this.stopRefill();
    this.stopGlide();

    const lot = this.call && this.map.objectives[this.call.target];
    const districtHealth = lot
      ? (3 * lot.hp) / lot.capacity
      : this.map.objectives.reduce((sum, o) => sum + o.hp / o.capacity, 0);
    const cleaned =
      this.scoring.report.reduce((sum, t) => sum + (1 - t.dirt) * (t.claimed ? 0.25 : 1), 0) /
      this.scoring.report.length;
    this.defenseScore += Math.round(42 * districtHealth);
    const income = missedCall ? 7 : 6 + Math.floor(4 * districtHealth + cleaned * 5);
    this.points += income + ECONOMY_BONUS * this.levels.economy;
    this.desirability = Math.min(1.5, this.desirability + cleaned * districtHealth * 0.06);
    this.pressure = (this.call ? this.wave : this.completed) * 0.58 + this.desirability;
    if (this.call && this.call.missed >= this.call.limit) {
      this.finish(false);
      return;
    }
    if (this.wave === LAPS) {
      if (this.call) this.finish(true);
      else this.startFinale();
      return;
    }

    // Apply the existing free recovery before quoting optional paid repairs.
    if (this.call || this.wave >= 3)
      this.player.hp = Math.min(MECH_REPAIR.maxHealth, this.player.hp + (this.call ? 32 : 10));
    this.timer = 0;
    this.phase = 'upgrade';
    const pool = UPGRADE_LIST.filter((id) => this.levels[id] < 3);
    this.choices = Array.from(
      { length: 3 },
      () => pool.splice(Math.floor(this.random() * pool.length), 1)[0],
    );
    this.signal('upgrade', this.player);
  }

  private demolishDistrict() {
    const { map } = this;
    map.demolished = true;
    this.stopRefill();
    this.signal('crash', this.yokai!);
    for (const tap of map.taps) {
      tap.active = false;
      this.signal('splash', tap, 1.6);
    }
    for (let i = this.deployables.length - 1; i >= 0; i--) {
      const item = this.deployables[i];
      if (item.kind === 'tap') this.damageBuild(item, item.hp);
    }

    for (const lot of map.objectives) {
      lot.hp = 0;
      delete lot.construction;
    }
    for (const lot of [...map.buildings, ...map.objectives]) this.signal('claim', lot);
    // The opening strike also levels Northbank's snowbanks and stacked timber.
    // Keep the outside of the island solid, including the irregular shoreline.
    for (const tile of map.tiles) {
      if (!tile.solid || rimDistance(tile, map.district) < 0) continue;
      tile.solid = false;
      if (tile.ground === 'garden') tile.ground = 'paving';
    }
    this.layoutChanged = true;
  }

  private startFinale() {
    this.yokai = new Yokai(this);
    this.phase = 'prep';
    this.timer = this.durations[0];
    this.survivors.startWave();
    this.notice = null;
    this.player.water = this.player.tank;
    this.player.hp = Math.min(MECH_REPAIR.maxHealth, this.player.hp + MECH_REPAIR.health);
    this.player.pulseCooldown = this.player.hurt = 0;
    // Regroup south of the crossroads, keeping equipment and the surviving properties.
    let nearest = Infinity;
    let staging = this.map.start;
    for (const tile of this.map.tiles) {
      const gap = distance(tile, this.map.start);
      if (gap >= nearest || this.blocked(cellAt(tile.x, tile.z)) || distance(tile, this.yokai) < 5)
        continue;
      staging = tile;
      nearest = gap;
    }
    this.moveCrewTo(staging);
    this.signal('hoist', this.yokai);
  }

  private nextWave() {
    this.wave++;
    // Redeem banked picks in prep using this wave’s single reroll.
    this.survivors.startWave();
    this.phase = 'prep';
    this.timer = this.durations[0];
    const next = districtFor(this.wave);
    if (this.map.district !== next) {
      this.survivors.clearDistrict();
      this.map = makeMap(next, surroundingFor(next, this.route));
      this.scoring = scoreFootprint(this.map);
      const { x, z } = this.map.start;
      Object.assign(this.player, { x, z, aim: { x, z: z - 1 }, streamEnd: { x, z } });
      this.deployables = [];
      this.occupied.clear();
      this.pickup = null;
      this.layoutChanged = true;
      this.loadCivicSites();
    }
    if (this.wave >= 5) this.map.taps[1].active = false;
    if (this.wave === 7) claimConstructionYard(this.map);
    if (this.wave === FRAGRANCE_WAVES[this.map.district]) this.pickup = this.map.helper;
    if (this.call) {
      const was = this.call.target;
      this.call.target = CALL_ORDER[this.wave - 1];
      for (const lot of this.map.objectives) {
        lot.hp = lot.capacity;
        delete lot.construction;
      }
      this.layoutChanged = true;
      if (this.call.target !== was) this.stageCrew(this.map.objectives[this.call.target]);
      this.player.water = this.player.tank;
    }
    this.placementKey = NO_CELL;
    const policy = POLICY[this.wave];
    if (policy) this.say('Hydrogen', policy, 8);
    else {
      const banter = HYDROGEN_BANTER[this.wave % HYDROGEN_BANTER.length];
      this.say('Hydrogen', banter, 5, { subtitle: true });
    }
  }

  private finish(evicted: boolean) {
    this.yokai = undefined;
    this.fight.cancelAirdrops();
    this.fight.landings.clear();
    this.fight.threats.clear();
    this.fight.clearEchoes();
    this.survivors.endWave();
    this.streak.end();
    this.evicted = evicted;
    this.player.burstCooldown = 0;
    this.stopHose();
    this.stopRefill();
    this.stopGlide();
    this.player.moving = false;
    this.build = null;
    this.notice = null;
    this.phase = evicted ? 'eviction' : 'defeat';
    this.timer = evicted ? REZONING : EVACUATION;
    const destroyed = !evicted && this.player.hp <= 0;
    if (destroyed) {
      if (this.player.rounds) this.player.rounds.length = 0;
      this.player.railShot = undefined;
    }
    this.signal(evicted ? 'stamp' : 'defeat', this.player, destroyed ? 1 : undefined);
  }

  private clearAt(x: number, z: number, r: number, flying: boolean) {
    const nw = cellAt(x - r, z - r);
    const se = cellAt(x + r, z + r);
    if (nw === NO_CELL || se === NO_CELL) return false;
    if (flying) return true;
    return (
      !this.blocked(nw) &&
      !this.blocked(se) &&
      !this.blocked(cellAt(x + r, z - r)) &&
      !this.blocked(cellAt(x - r, z + r))
    );
  }

  private canPlace(kind: BuildKind, index: number) {
    if (
      index === NO_CELL ||
      this.scenery.blocked(index) ||
      this.points < BUILD[kind].cost ||
      this.occupied.has(index)
    )
      return false;
    const tile = this.map.tiles[index];
    const playerOffset = Math.max(Math.abs(tile.x - this.player.x), Math.abs(tile.z - this.player.z));
    if (tile.solid || playerOffset <= 0.5 + PLAYER_RADIUS) return false;
    if (this.yokai && distance(tile, this.yokai) < 2) return false;
    const { gates, objectives, taps, helper } = this.map;
    const plaza = objectives[2];
    if (
      (Math.abs(tile.x - plaza.x) < plaza.w / 2 && Math.abs(tile.z - plaza.z) < plaza.d / 2) ||
      index === cellAt(helper.x, helper.z) ||
      taps.some((tap) => index === cellAt(tap.x, tap.z))
    )
      return false;
    if (!this.isWall(kind)) return true;
    if (tile.landingFile) return false;

    const playerCell = cellAt(this.player.x, this.player.z);
    const key = index * this.map.tiles.length + playerCell;
    if (key === this.placementKey) return this.placementValid;
    this.placementKey = key;
    const routes = this.housingCheck;
    this.buildFlow(routes, index);
    if (gates.some((g) => routes.distance[cellAt(g.x, g.z)] < 0)) return (this.placementValid = false);
    routes.clear();
    routes.seed(playerCell);
    routes.fill(this.blocked, index);
    const reachable = (at: Point) => routes.distance[cellAt(at.x, at.z)] >= 0;
    this.placementValid =
      reachable(taps[0]) &&
      reachable(helper) &&
      objectives.every(
        (o) => o.hp <= 0 || this.map.tiles.some((t, i) => routes.distance[i] >= 0 && frontage(o, t)),
      );
    return this.placementValid;
  }

  gatesForCall() {
    return this.map.gates
      .filter((gate) => !outsideTown(gate) && this.navigation.distance[cellAt(gate.x, gate.z)] >= 0)
      .sort(
        (a, b) =>
          this.navigation.distance[cellAt(a.x, a.z)] - this.navigation.distance[cellAt(b.x, b.z)],
      );
  }

  private stageCrew(lot: Objective) {
    this.refreshRoutes();
    const at = this.gatesForCall().find((gate) => this.navigation.distance[cellAt(gate.x, gate.z)] >= 5);
    const gate = at && { cell: cellAt(at.x, at.z), at };
    if (gate) {
      let cell = gate.cell;
      while (this.navigation.distance[cell] > 2) {
        const next = this.navigation.next(cell);
        if (next === cell) break;
        cell = next;
      }
      const tile = this.map.tiles[cell];
      if (tile && this.clearAt(tile.x, tile.z, PLAYER_RADIUS, false)) {
        this.moveCrewTo(tile);
        return;
      }
    }
    const tap = [...this.map.taps]
      .filter((t) => t.active)
      .sort((a, b) => distance(a, lot) - distance(b, lot))[0];
    const dir = tap ? { x: tap.x - lot.x, z: tap.z - lot.z } : { x: 0, z: 1 };
    const size = Math.hypot(dir.x, dir.z) || 1;
    const front = { x: lot.x + (dir.x * 3.1) / size, z: lot.z + (dir.z * 3.1) / size };
    let best: Point | null = null;
    let gap = Infinity;
    for (const tile of this.map.tiles) {
      const d = distance(tile, front);
      if (d >= gap || distance(tile, lot) < 2.5 || !this.clearAt(tile.x, tile.z, PLAYER_RADIUS, false))
        continue;
      gap = d;
      best = tile;
    }
    if (!best) return;
    this.moveCrewTo(best);
  }

  private moveCrewTo({ x, z }: Point) {
    Object.assign(this.player, { x, z, aim: { x, z: z - 1 }, streamEnd: { x, z } });
  }

  private buildFlow(flow: Flow, candidate = NO_CELL, attackRoutes = false) {
    flow.clear();
    for (let k = 0; k < this.map.objectives.length; k++) {
      const objective = this.map.objectives[k];
      if (objective.hp <= 0 || (attackRoutes && !this.attackable(k))) continue;
      for (let i = 0; i < this.map.tiles.length; i++) {
        if (i !== candidate && !this.blocked(i) && frontage(objective, this.map.tiles[i]))
          flow.seed(i, k);
      }
    }
    flow.fill(this.blocked, candidate);
  }

  private newScenery() {
    return new StreetScenery(() => {
      this.layoutChanged = true;
      this.placementKey = NO_CELL;
    });
  }

  private loadCivicSites() {
    this.scrap.clear();
    this.scenery = this.newScenery();
    const { start, taps, helper, gates } = this.map;
    this.scenery.populate(this.map, [...taps, helper, start, ...gates]);
  }

  private findInteraction() {
    if (this.phase !== 'prep' && this.phase !== 'combat') return null;
    if (this.pickup && distance(this.player, this.pickup) < 1.8) {
      return { kind: 'pickup', label: 'Coolcode: Claude Code Fragrance · +9 CP' } as const;
    }
    if (distance(this.player, this.map.helper) < 1.8) {
      return { kind: 'helper', label: 'Ask Coolcode' } as const;
    }
    if (this.phase === 'combat') return this.player.refilling ? REFILLING : null;
    const target = this.nearRepair();
    if (!target) {
      if (this.player.refilling) return REFILLING;
      if (!this.closestTap()) return null;
      const label =
        this.player.water >= this.player.tank
          ? 'Tank full'
          : this.hoseBusy
            ? 'Release spray to refill'
            : this.glideHeld
              ? 'Release glide to refill'
              : this.player.gliding
                ? 'Refill after coasting'
                : 'Tap ready';
      return { kind: 'refill', label } as const;
    }
    const name = 'name' in target ? target.name : BUILD[target.kind].name;
    return { kind: 'repair', label: `Repair ${name} · ${this.repairCost} CP`, target } as const;
  }

  private closestTap() {
    return (
      this.map.taps.find((t) => t.active && distance(t, this.player) < 1.85) ??
      this.deployables.find((t) => t.kind === 'tap' && t.hp > 0 && distance(t, this.player) < 1.85)
    );
  }

  private nearRepair() {
    return (
      this.map.objectives.find((o) => this.isRepairable(o) && distance(o, this.player) < 3) ??
      this.deployables.find(
        (d) => !(this.yokai && d.kind === 'tap') && d.hp < d.capacity && distance(d, this.player) < 1.6,
      )
    );
  }

  propertyRepairCost(index?: number) {
    let jobs = 0;
    for (const [i, lot] of this.map.objectives.entries()) {
      if ((index !== undefined && i !== index) || !this.isRepairable(lot)) continue;
      jobs += index === undefined ? Math.ceil((lot.capacity - lot.hp) / 65) : 1;
    }
    return jobs * REPAIR - Math.min(this.repairPermits, jobs) * (REPAIR - PERMIT_REPAIR);
  }

  private isRepairable(lot: Objective) {
    return !this.yokai && lot.hp > 0 && lot.hp < lot.capacity;
  }

  repairProperties(index?: number) {
    if (this.phase !== 'prep' || this.player.hp <= 0 || this.survivors.choices.length) return false;
    const cost = this.propertyRepairCost(index);
    if (!cost || cost > this.points) return false;
    for (const [i, lot] of this.map.objectives.entries()) {
      if (index === undefined) {
        while (this.isRepairable(lot)) this.repair(lot);
      } else if (i === index) this.repair(lot);
    }
    return true;
  }

  private get repairCost() {
    return this.repairPermits > 0 ? PERMIT_REPAIR : REPAIR;
  }

  private repair(target: Objective | Deployable) {
    const cost = this.repairCost;
    if (this.points < cost) {
      this.say('Dispatch', `A repair costs ${cost} civic points.`, 3);
      return;
    }
    this.points -= cost;
    if (this.repairPermits > 0) this.repairPermits--;
    target.hp = Math.min(target.capacity, target.hp + 65);
    this.signal('build', target);
    this.say('Dispatch', 'Repair approved and billed.');
  }

  private startDash(input: Input, stick: number) {
    const p = this.player;
    if (!p.gliding || p.water < DASH_COST || (p.dashCooldown > 0 && p.dashChain !== 1)) return;
    const v = p.glideVelocity;
    const speed = Math.hypot(v.x, v.z);
    if (speed < DASH_MIN_SPEED) return;

    const steer = stick >= 0.5;
    const scale = DASH_SPEED / (steer ? stick : speed);
    v.x = (steer ? input.x : v.x) * scale;
    v.z = (steer ? input.z : v.z) * scale;
    this.kickturn.cancelWindow();
    p.water -= DASH_COST;
    this.liters += DASH_COST;
    p.dashChain = p.dashChain === 1 ? 2 : 0;
    p.dashTime = DASH_SECONDS;
    p.dashCooldown = DASH_COOLDOWN;
    p.dodged = false;
    this.signal('dash', p);
  }

  private dash(dt: number, input: Input, stick: number) {
    const p = this.player;
    p.dashAge = Infinity;
    if (input.dash && !p.dashTime) this.startDash(input, stick);
    if (p.dashCooldown > 0) p.dashCooldown = p.dashCooldown - dt <= 1e-8 ? 0 : p.dashCooldown - dt;
    if (!p.dashTime) return 0;

    p.dashAge = DASH_SECONDS - p.dashTime;
    p.boosted = p.thrusting = false;
    const duration = Math.min(dt, p.dashTime);
    const spent = this.travel(duration, 0, 0, 'dash');
    p.dashTime = p.dashTime - spent <= 1e-8 ? 0 : p.dashTime - spent;
    if (p.dashTime > 0) return spent;

    const v = p.glideVelocity;
    const speed = Math.hypot(v.x, v.z);
    const wet = isSlipstream(this.map.tiles[cellAt(p.x, p.z)]);
    const limit = wet ? SLIPSTREAM_SPEED : GLIDE_MAX_SPEED;
    if (speed > limit) {
      v.x *= limit / speed;
      v.z *= limit / speed;
    }
    // A hard stop cannot turn a held Shift into a second launch in the same step.
    return speed === 0 ? dt : spent;
  }

  private movePlayer(dt: number, input: Input) {
    const p = this.player;
    const { x, z } = p;
    const stick = Math.hypot(input.x, input.z);
    this.glideHeld = !!input.glide;
    const water = p.water;
    const dashed = this.phase === 'combat' ? this.dash(dt, input, stick) : 0;
    const driving = dt - dashed;
    const inGlide = p.gliding || (driving > 0 && this.glideHeld && p.water > 0);
    if (driving > 0) this.drive(driving, input, stick, inGlide);
    else if (dashed && !p.glideVelocity.x && !p.glideVelocity.z) p.gliding = false;
    if (!p.gliding || !p.dashCooldown) p.dashChain = 0;
    if (water > 0 && !p.water && this.phase === 'combat') this.fight.lastDrop();

    p.moving = Math.abs(p.x - x) + Math.abs(p.z - z) > 0.001;
    p.aim.x = input.aim.x;
    p.aim.z = input.aim.z;
    p.pulseCooldown = Math.max(0, p.pulseCooldown - dt);
    if (p.perfectFlash > 0) p.perfectFlash = Math.max(0, p.perfectFlash - dt);
    if (p.dodgeFlash > 0) p.dodgeFlash = Math.max(0, p.dodgeFlash - dt);
    p.hurt = Math.max(0, p.hurt - dt);
    this.hoseBusy = input.spray || input.burst || input.pulse;
    const tap = !this.hoseBusy && !this.glideHeld && !inGlide && p.water < p.tank && this.closestTap();
    if (tap) this.refill(dt, tap);
    else this.stopRefill();
  }

  private drive(dt: number, input: Input, stick: number, inGlide: boolean) {
    const p = this.player;
    const { x, z } = p;
    const tile = this.map.tiles[cellAt(x, z)];
    const speed = WALK_SPEED * (tile.claimed ? 0.69 : 1 - tile.dirt * 0.22);
    const velocity = p.glideVelocity;
    const wet = isSlipstream(tile);
    const drain = wet ? SLIPSTREAM_DRAIN : GLIDE_DRAIN;
    const thrustFor = input.glide && p.water > 0 ? Math.min(dt, p.water / drain) : 0;
    const started = !p.thrusting && thrustFor > 0;
    const cruising = Math.hypot(velocity.x, velocity.z) >= GLIDE_MIN_SPEED;
    if (!p.gliding) this.ramClutchSpent = false;
    if (this.kickturn.steer(p, input, stick, dt, this.survivors.rank.kickturn)) {
      p.water -= KICKTURN_COST;
      this.liters += KICKTURN_COST;
      if (wet && this.phase === 'combat' && this.survivors.rider)
        this.fight.wake(-input.z / stick, input.x / stick);
      this.events.push({
        kind: 'glide',
        at: { x, z },
        from: { x: x - input.x / stick, z: z - input.z / stick },
      });
    }
    p.thrusting = thrustFor > 0;
    p.boosted = p.thrusting && wet;
    if (p.thrusting) {
      // With the stick released, stay on the current heading instead of chasing the reticle.
      const moving = stick > 0.08;
      let dx = moving ? input.x : cruising ? velocity.x : input.aim.x - x;
      let dz = moving ? input.z : cruising ? velocity.z : input.aim.z - z;
      const length = Math.hypot(dx, dz);
      dx = length > 0.001 ? dx / length : 0;
      dz = length > 0.001 ? dz / length : -1;
      if (started) this.events.push({ kind: 'glide', at: { x, z }, from: { x: x - dx, z: z - dz } });
      const spent = Math.min(p.water, thrustFor * drain);
      p.water = Math.max(0, p.water - spent);
      if (p.water <= 1e-8) p.water = 0;
      this.liters += spent;
      const target = wet ? SLIPSTREAM_SPEED : GLIDE_MAX_SPEED;
      this.travel(thrustFor, dx * target, dz * target, 'thrust');
    }
    const unpowered = dt - thrustFor;
    if (unpowered > 0 && (stick || velocity.x || velocity.z)) {
      // Feed walking intent into the existing velocity immediately, even during runout.
      const scale = speed / Math.max(1, stick);
      const bearings = wet && !stick ? this.survivors.rank.bearings : 0;
      this.travel(unpowered, input.x * scale, input.z * scale, inGlide ? 'coast' : 'walk', bearings);
    }
    p.thrusting &&= p.water > 0;
    p.boosted &&= p.thrusting;
    const remaining = Math.hypot(velocity.x, velocity.z);
    p.gliding =
      p.thrusting || (inGlide && (stick ? remaining > speed + 1e-6 : remaining >= GLIDE_MIN_SPEED));
    if (!stick && remaining < GLIDE_MIN_SPEED && !p.thrusting) velocity.x = velocity.z = 0;
  }

  private refill(dt: number, tap: Tap | Deployable) {
    const p = this.player;
    const ramp = TAP_RAMP_SECONDS * (this.survivors.impeller === 'pump' ? 0.6 : 1);
    const start = tap === this.refillTap ? Math.min(ramp, this.refillSeconds) : 0;
    this.refillTap = tap;
    // Integrate the linear rise and any time spent at full pressure separately.
    const rising = Math.min(dt, ramp - start);
    this.refillSeconds = start + rising;
    const meanFlow = 1 + (start + this.refillSeconds) / (2 * ramp);
    const liters = TAP_FLOW * (meanFlow * rising + 2 * (dt - rising));
    p.water = Math.min(p.tank, p.water + liters * (1 + 0.4 * this.levels.refill));
    p.refilling = p.water < p.tank;
    if (!p.refilling) this.stopRefill();
    if (this.runningClock % 0.25 < dt) this.signal('refill', p);
  }

  private stopRefill() {
    this.refillTap = undefined;
    this.refillSeconds = 0;
    this.player.refilling = false;
  }

  private stopGlide() {
    this.ramRecovery = 0;
    this.kickturn.reset();
    this.ramClutchSpent = false;
    this.player.dashTime = this.player.dashCooldown = this.player.dashChain = 0;
    this.player.dashAge = Infinity;
    this.player.dodged = false;
    this.player.dodgeFlash = 0;
    this.player.boosted = this.player.thrusting = false;
    this.player.gliding = false;
    this.player.glideVelocity.x = this.player.glideVelocity.z = 0;
    this.glideHeld = false;
  }

  private plowStreetProps(x: number, z: number, normalSpeed: number) {
    const p = this.player;
    const velocity = p.glideVelocity;
    const speed = Math.hypot(velocity.x, velocity.z);
    // A fast brush along a prop is not a head-on impact.
    if (speed < PROP_PLOW_SPEED || normalSpeed < speed * 0.5) return false;

    const r = PLAYER_RADIUS;
    const corners = [
      cellAt(x - r, z - r),
      cellAt(x + r, z - r),
      cellAt(x - r, z + r),
      cellAt(x + r, z + r),
    ];
    const props = new Set<number>();
    for (const cell of corners) {
      // Only authored breakable street props yield. Never destroy the player's cover
      // or open a hole in a foundation, a closed berth or the island boundary.
      if (cell === NO_CELL || this.map.tiles[cell].solid || this.isWallAt(cell)) return false;
      if (this.scenery.blocked(cell)) props.add(cell);
    }
    if (!props.size) return false;

    // Check the whole footprint before striking anything. Don't break a prop
    // through an immovable blocker, or charge twice for two corners in one cell.
    let remaining = speed;
    for (const cell of props) {
      if (remaining < PROP_PLOW_SPEED) return false;
      const damage = 12 + (remaining - PROP_PLOW_SPEED) * 4.8;
      if (this.scenery.propAt(cell)!.hp > damage) return false;
      remaining -= PROP_PLOW_LOSS;
    }
    for (const cell of props) {
      const prop = this.scenery.propAt(cell)!;
      this.scenery.strike(cell, prop.hp);
      this.events.push({ kind: 'ram', at: { x: prop.x, z: prop.z }, from: { x: p.x, z: p.z } });
    }
    velocity.x *= remaining / speed;
    velocity.z *= remaining / speed;
    return true;
  }

  private travel(
    dt: number,
    targetX: number,
    targetZ: number,
    mode: 'thrust' | 'coast' | 'walk' | 'dash',
    coastRank = 0,
  ) {
    const p = this.player;
    const velocity = p.glideVelocity;
    const dashing = mode === 'dash';
    const fast = velocity.x ** 2 + velocity.z ** 2 > SLIPSTREAM_SPEED ** 2;
    const limit = dashing ? DASH_SPEED : fast ? RECOIL_LIMIT : SLIPSTREAM_SPEED;
    const slices = Math.ceil((dt * limit) / PLAYER_RADIUS);
    const step = dt / slices;
    for (let i = 0; i < slices; i++) {
      const vx = velocity.x;
      const vz = velocity.z;
      if (mode !== 'dash') {
        // Held thrust should not immediately give back lost speed via the launch boost.
        approachVelocity(
          velocity,
          targetX,
          targetZ,
          step,
          mode,
          this.ramRecovery <= 0,
          p.boosted,
          coastRank,
        );
      }
      this.ramRecovery = Math.max(0, this.ramRecovery - step);
      const dx = (vx + velocity.x) * step * 0.5;
      const dz = (vz + velocity.z) * step * 0.5;
      const { travelFrom: from, travelTo: to } = this;
      from.x = p.x;
      from.z = p.z;
      to.x = p.x + dx;
      to.z = p.z + dz;
      const clipped = dashing && this.fight.clipDash(from, to);
      const blocked = this.moveSlice(to, dx, dz, step, mode !== 'walk');
      if (mode === 'walk' || this.phase !== 'combat') continue;

      // Clipping shortens the path, not the impact speed. An initial overlap
      // still needs a ram even when the heavy stopped us at the starting point.
      const speed = clipped && !blocked ? Math.hypot(vx, vz) : distance(p, from) / step;
      const retained = speed >= GLIDE_MIN_SPEED ? this.fight.ramGlide(from, p, speed, dashing) : 1;
      if (retained < 1) {
        velocity.x *= retained;
        velocity.z *= retained;
        this.ramRecovery = 0.3;
      }
      if (!dashing) continue;
      if (blocked) p.dashChain = 0;
      if (blocked || !p.dashTime || Math.hypot(velocity.x, velocity.z) < DASH_MIN_SPEED) {
        p.dashTime = 0;
        return (i + 1) * step;
      }
    }
    return dt;
  }

  private moveSlice(to: Point, dx: number, dz: number, step: number, plow: boolean) {
    const p = this.player;
    if (
      this.yokai &&
      distance(to, this.yokai) < YOKAI_RADIUS &&
      distance(to, this.yokai) < distance(p, this.yokai)
    ) {
      p.glideVelocity.x = p.glideVelocity.z = 0;
      return true;
    }
    if (to.x !== p.x) {
      if (
        this.clearAt(to.x, p.z, PLAYER_RADIUS, false) ||
        (plow && this.plowStreetProps(to.x, p.z, Math.abs(dx) / step))
      )
        p.x = to.x;
      else p.glideVelocity.x = 0;
    }
    if (to.z !== p.z) {
      if (
        this.clearAt(p.x, to.z, PLAYER_RADIUS, false) ||
        (plow && this.plowStreetProps(p.x, to.z, Math.abs(dz) / step))
      )
        p.z = to.z;
      else p.glideVelocity.z = 0;
    }
    return p.x !== to.x || p.z !== to.z;
  }

  private clock(dt: number) {
    this.scrap.step(dt, this.scrapBlocked);
    this.runningClock += dt;
    this.noticeTime -= dt;
    if (this.noticeTime <= 0) this.notice = null;
    this.worldClock += dt;
    if (this.worldClock < 0.2) return;
    const elapsed = this.worldClock;
    this.worldClock = 0;
    let clean = 0;
    for (const tile of this.map.tiles) tile.wet = Math.max(0, tile.wet - elapsed * 0.65);
    if (this.phase === 'combat' && !this.yokai) {
      for (const tile of this.scoring.pavement) {
        if (!tile.solid && !tile.claimed) clean += 1 - tile.dirt;
      }
      this.cleanSeconds += (elapsed * clean) / 70;
    }
  }
}
