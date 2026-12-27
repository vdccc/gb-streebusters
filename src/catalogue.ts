import { ABRASION_WAVES, abrasionBonus } from './abrasion';
import { BOSS_TACTICS, BUILD, DISTRICTS, IMPACTS, UNITS, UPGRADES } from './content';
import { GRIND_RAM_SPEED, GRIND_WINDOW, RUST_GATES, RUST_STUN, rustSlow } from './corrosion';
import { JET_CORE, JET_RANGE } from './counterjet';
import {
  BURST_LITERS,
  BURST_COOLDOWN,
  PULSE_LITERS,
  PULSE_RADIUS,
  PULSE_SECONDS,
  RELAY_RADIUS,
} from './fight';
import { EMERGENCY_TANK, MECH_REPAIR, type Game } from './game';
import type { Transport } from './landing';
import type { BuildKind, District, EnemyKind, UpgradeId } from './model';
import {
  COAST_REDUCTION,
  DASH_COOLDOWN,
  DASH_COST,
  DASH_MIN_SPEED,
  DASH_SECONDS,
  DASH_SPEED,
  GLIDE_DRAIN,
  GLIDE_MAX_SPEED,
  GLIDE_RAM_SPEED,
  KICKTURN_COST,
  SLIPSTREAM_DRAIN,
  SLIPSTREAM_SPEED,
  WAKE_REACH,
} from './movement';
import {
  BACKSTOP,
  HAMMER_MODS,
  MUTATORS,
  NOZZLES,
  NOZZLE_ORDER,
  type Mutator,
  type NozzleId,
} from './nozzles';
import {
  ECHO_GATES,
  EVOLUTION_WAVE,
  GLIDE_WAVES,
  KIT,
  MAX_RANK,
  evolutions,
  recipes,
  recipeStatus,
  type Evolution,
  type FieldCard,
} from './survivors';
import { itemArt, replayArt, type ArtKey } from './upgrade-art';
import { objectiveNames } from './world';
import './catalogue.css';

type Entry = { key: ArtKey; name: string; effect: string; spec: string; recipe?: Evolution };
type Inventory = Map<ArtKey, string>;
type Action = Extract<ArtKey, `action:${string}`>;
type Group = { name: string; entries: Entry[] };

function keys<T extends object>(record: T) {
  return Object.keys(record) as (keyof T & string)[];
}

const percent = (scale: number) => `${Math.round(scale * 100)}%`;

function nozzle(id: NozzleId): Entry {
  const part = NOZZLES[id];
  let effect = part.description;
  if (id === 'hammer') {
    effect +=
      ' The valve opens for 0.18 s every 0.48 s. While gliding, each powered beat kicks you 1.5 m/s opposite your aim, up to 17 m/s. Aim behind you to accelerate.';
  }
  if (id === 'conductor') {
    effect =
      'Soak a pack with Street Fan. Press Q or tap the nozzle, then spray a wet bot under pressure. The arc jumps to the nearest visible wet ground bot within 3 m, up to three times. Jumps deal 9, 6 and 3 damage before armor. Chains recharge in 0.4 s. Fits Standard or Flow Saver.';
  }
  return {
    key: `nozzle:${id}`,
    name: part.label,
    effect,
    spec: `${(7.6 * part.reach).toFixed(2)} m · ${(9 * part.consumption).toFixed(2)} L/s while open · ${percent(part.damage)} damage · ${percent(part.pressure)} pressure${id === 'rotary' ? ' at the nozzle' : ''}`,
  };
}

const modifierEffect = {
  standard: 'Keeps the original spray pattern. Jets stop at the first machine or wall.',
  bank: 'Rebound once off a hard wall. A machine still stops the jet. Needle only.',
  saver: 'Use less water at the expense of knockback. Fits every nozzle.',
  gau: 'Water Hammer only. ' + HAMMER_MODS.gau.description,
  railgun: 'Water Hammer only. ' + HAMMER_MODS.railgun.description,
  backstop: `Water Hammer only. Deal ${percent(BACKSTOP.damage - 1)} more damage before armor if a wall or barricade sits within ${BACKSTOP.distance} m behind the first bot along the jet. Other bots, the rim and the canal don’t count.`,
} satisfies Record<Mutator, string>;

function modifier(id: Mutator): Entry {
  const part = MUTATORS[id];
  return {
    key: `mutator:${id}`,
    name: part.label,
    effect: modifierEffect[id],
    spec:
      id === 'gau' || id === 'railgun'
        ? `${HAMMER_MODS[id].damage} damage · ${part.consumption} L/shot`
        : `${percent(part.reach)} reach · ${percent(part.consumption)} water · ${percent(part.push)} shove`,
  };
}

type Rank = keyof Game['survivors']['rank'];
const rankLimit: Record<Rank, number> = {
  abrasion: ABRASION_WAVES.length,
  rust: RUST_GATES.length,
  echo: ECHO_GATES.length,
  bumper: GLIDE_WAVES.length,
  kickturn: 2,
  coil: MAX_RANK,
  gate: MAX_RANK,
  magnet: MAX_RANK,
  rotor: MAX_RANK,
  ring: MAX_RANK,
  bearings: MAX_RANK,
};

const recipeLabels = {
  owned: '',
  excluded: 'Locked out',
  eligible: 'Eligible',
  locked: 'Not yet eligible',
};
const exclusions: Partial<Record<Evolution, Evolution>> = { basin: 'surge', surge: 'basin' };

function gates(steps: readonly { wave: number; level: number }[]) {
  return steps.map(({ wave, level }) => `Wave ${wave}, kit ${level}`).join(' · ');
}

const fieldSpecs: Partial<Record<FieldCard, string>> = {
  abrasion: `Waves ${ABRASION_WAVES.join(' / ')}`,
  bumper: `Waves ${GLIDE_WAVES.join(' / ')}`,
  echo: gates(ECHO_GATES),
  rust: gates(RUST_GATES),
  kickturn: 'Wave 2+ · One upgrade to rank 2/2',
  returnJet: 'Wave 2+ · Single unlock',
  capacitor: 'Wave 2+ · Single unlock · Up to 3 charges',
  breakaway: 'Wave 2+ · Single unlock',
  lastDrop: 'Wave 2+ · Single unlock',
};

const fieldEffects: Partial<Record<FieldCard, string>> = {
  rotor:
    'The orbiting drone hits its nearest target within 4.5 m every 1.65 s. Deals 4, 6 or 8 damage by rank.',
  ring: 'Hits all machines within 2.2, 2.7 or 3.2 m every 3.1 s. Deals 5, 6 or 7 damage by rank.',
  bearings: `Release Glide and let go of steering on a freshly washed road. Coast drag drops by ${percent(COAST_REDUCTION)} per rank. Braking stays the same.`,
  rider: `In combat, a ${KICKTURN_COST} L Kickturn on a freshly washed road sends a wake ${WAKE_REACH} m to each side of your new heading. It pushes each bot once and stops at cover. No damage or extra water.`,
  abrasion: `Pressurized Needle hits deal ${ABRASION_WAVES.map((_, i) => percent(abrasionBonus(i + 1))).join(' / ')} extra damage and bypass the same share of armor reduction.`,
  rust: `After 0.7 s of spray, rust slows even bosses. Maximum slow by rank: ${RUST_GATES.map((_, i) => percent(rustSlow(i + 1))).join(' / ')}. Rank IV stuns for ${RUST_STUN} s at full rust, once until it wears off.`,
  echo: 'Kill a machine within 1.8 m with a manual Pulse. Its wreck sends out a wave. Each new kill carries 65% damage onward, up to five hops. The first three stun for 0.3 s. Heavier wrecks and higher ranks send stronger waves farther.',
  capacitor:
    'Store one charge for each bolt Counterjet catches, even with Return to Sender. Charges carry between waves. A Chain Conductor hit that jumps spends one charge, raising jump damage to 12, 9 and 6 before armor. A lone hit costs no charge.',
  breakaway: 'When an enemy destroys a planter, its last splash clears hostile bolts within 2.5 m.',
  lastDrop: 'Spend the last drop in combat to fire a 360° Counterjet. Damages within 3 m and shoves out to 5 m. Refill any amount to rearm.',
  grinding: `Pressurized Needle builds rust 50% faster on heavy machines. When the gold bar fills, ram at ${GRIND_RAM_SPEED} m/s or faster within ${GRIND_WINDOW} s to finish the target.`,
  surge:
    'An automatic Drain Bell hit sends a half-strength wave through the 3.2–5.1 m band after 0.37 s.',
  basin: `Manual Pulse adds ${PULSE_RADIUS} m to pickup reach for an instant and shoves wet bots 50% harder.`,
};

function rankLabel(id: Rank, earned: number) {
  // The first Kickturn is standard equipment. Its only pick unlocks unlimited turns.
  return `Rank ${earned + Number(id === 'kickturn')}/${rankLimit[id]}`;
}

function offerKind(id: FieldCard, kit: Game['survivors']) {
  if (id in rankLimit) {
    const rank = id as Rank;
    return rankLabel(rank, kit.rank[rank] + 1).toUpperCase();
  }
  if (id in recipes) return 'EVOLUTION';
  return id === 'returnJet' || id === 'breakaway' || id === 'capacitor' || id === 'lastDrop'
    ? 'GADGET'
    : 'SUPPLY';
}

function offerEffect(id: FieldCard, kit: Game['survivors']) {
  if (id === 'abrasion') {
    const bonus = percent(abrasionBonus(kit.rank.abrasion + 1));
    return `Pressurized Needle hits deal +${bonus} damage and bypass ${bonus} of armor reduction.`;
  }
  if (id === 'bearings') {
    const reduction = percent((kit.rank.bearings + 1) * COAST_REDUCTION);
    return `Release Glide and steering on a freshly washed road for ${reduction} less coast drag.`;
  }
  if (id === 'grinding') return fieldEffects.grinding!;
  if (id !== 'rust' || !kit.rank.rust) return KIT[id][1];
  if (kit.rank.rust + 1 === RUST_GATES.length)
    return `Full corrosion stuns a bot for ${RUST_STUN} s, once until the rust wears off.`;
  const slow = percent(rustSlow(kit.rank.rust + 1));
  return `Sustained hose spray slows movement by up to ${slow}, even on bosses.`;
}

export function fieldOffer(id: FieldCard, kit: Game['survivors']) {
  return { name: KIT[id][0], kind: offerKind(id, kit), effect: offerEffect(id, kit) };
}

function field(id: FieldCard): Entry {
  const [name, description] = KIT[id];
  const effect = fieldEffects[id] ?? description;
  const key = `field:${id}` as const;
  if (!(id in recipes)) {
    const spec =
      fieldSpecs[id] ??
      (id in rankLimit ? `Field kit · ${rankLimit[id as Rank]} ranks` : 'Supply · Immediate use');
    return { key, name, effect, spec };
  }

  const recipe = id as Evolution;
  const requirements = recipes[recipe]
    .map(([id, minimum]) => `${KIT[id][0]} ${'I'.repeat(minimum)}`)
    .join(' + ');
  const spec = `Wave ${EVOLUTION_WAVE}+ · ${requirements} or higher`;
  const fork = exclusions[recipe];
  const exclusion = fork ? `Locks out ${KIT[fork][0]}.` : 'No exclusions.';
  return { key, name, effect: `${effect} ${exclusion}`, spec, recipe };
}

const upgradeEffects: Partial<Record<UpgradeId, string>> = {
  reserve: 'Carry one extra emergency bottle per rank. Capacity rises from five to eight bottles.',
  width: 'Increase the stream’s starting width by 20% and its flare by 25% per rank.',
  force: 'Increase hose, Pulse and Counterjet damage and knockback by 19% per rank.',
  helper: 'Reduce the wait between Coolcode’s grants by one wave per rank, down to one wave.',
  permit: 'Pay 4 CP instead of 10 CP for your next property or field repair. Does not cover the mech.',
  sprinkler: 'Sprinklers add a 5-damage pulse at full pressure every 9, 7 or 5 seconds by rank.',
};

function upgrade(id: UpgradeId): Entry {
  const { name, description } = UPGRADES[id];
  return {
    key: `upgrade:${id}`,
    name,
    effect: upgradeEffects[id] ?? description,
    spec: 'Wave reward · 3 ranks',
  };
}

const actions: Record<Action, [string, string, string]> = {
  'action:spray': [
    'Spray',
    'Hold to wash streets and soak the first machine in each lane. An empty tank gives 24% power at 57% reach.',
    'Base flow 9 L/s · +15% from wave 3',
  ],
  'action:counterjet': [
    'Counterjet',
    'Press once to fire. While gliding, aim ahead to brake, behind to accelerate or sideways to turn. Recoil ends a dash. The core deals damage and the fan shoves. Guard up to three bolts for 0.2 s. Parry within 1.5 m in the first 80 ms to cut Pulse recharge by 0.5 s once.',
    `${BURST_LITERS} L · ${BURST_COOLDOWN} s cooldown · ${JET_CORE} m core · ${JET_RANGE} m fan`,
  ],
  'action:pulse': [
    'Pulse',
    'Press Space or tap Pulse to wash the ground and blast nearby machines outward. The blast hits hardest up close. The nearest visible sprinkler in relay range fires on its next 0.2 s tick. A mint line shows the link in prep.',
    `${PULSE_LITERS} L · ${PULSE_SECONDS} s recharge · ${PULSE_RADIUS} m blast · ${RELAY_RADIUS} m relay`,
  ],
  'action:glide': [
    'Glide',
    'Hold Shift or Glide to accelerate. Release to coast or steer back to brake. Wash a clear road for faster, cheaper Glide and wider turns.',
    `${GLIDE_MAX_SPEED} m/s · ${GLIDE_DRAIN} L/s dry · ${SLIPSTREAM_SPEED} m/s · ${SLIPSTREAM_DRAIN.toFixed(1)} L/s wet`,
  ],
  'action:dash': [
    'Chain Dash',
    `In combat, glide at ${DASH_MIN_SPEED} m/s or faster. Double-tap a movement key to dash in that direction, or tap Dash on touch. Both work while coasting. If your first dash destroys a light bot by ramming it, dash once more during the same glide. Walls and heavies break the chain.`,
    `${DASH_COST} L each · ${DASH_SPEED} m/s for ${DASH_SECONDS} s · ${DASH_COOLDOWN} s cooldown`,
  ],
  'action:dodge': [
    'Perfect Dodge',
    'Glide, then double-tap a movement key or tap Dash to slip past an incoming bolt. The first near miss in the opening 0.12 s cuts the current Pulse recharge by 0.5 s instead of 0.25 s. Direct hits still hurt.',
    'Once per dash · Near misses, dodges and parries share a 1 s limit per Pulse recharge',
  ],
  'action:kickturn': [
    'Kickturn',
    'At 8 m/s or faster, release Glide and steer back within 150 ms. Carry 80% of your speed into the turn.',
    `${KICKTURN_COST} L · Once per glide, unlimited after upgrading`,
  ],
  'action:ram': [
    'Ram',
    'Glide into bots to shove them. Fast rams deal damage and stagger heavies. A hard ram, Counterjet or manual Pulse can launch a light bot at 6 m/s or more for up to 0.22 s. Each light collision deals 8 to both bots and transfers 60% of the head-on speed. Two collisions max. Against a heavy, inspector or solid obstacle, only the launched bot takes 12.',
    `Above ${GLIDE_RAM_SPEED} m/s · 0.5 s between rams on the same machine · Speed lost: 1.25 m/s on lights, 3 m/s on heavies`,
  ],
  'action:graze': [
    'Near Miss',
    'Glide just past an incoming bolt without getting hit to shorten the current Pulse recharge.',
    '0.25 s per bolt · Up to 1 s per Pulse recharge, shared with dodges and parries',
  ],
  'action:swap': [
    'Swap nozzle',
    'Press Q or tap the nozzle to switch between your two fittings. Try soaking a group with Street Fan, then switching to Chain Conductor. Change the pair at the Fitting Bench during prep.',
    'Two slots · No water cost',
  ],
  'action:use': [
    'Use',
    'Talk to Coolcode or collect fragrance. During prep, repair a nearby standing property or field work for up to 65 HP.',
    'Repair 10 CP · 4 CP with a permit',
  ],
  'action:refill': [
    'Auto-refill',
    'Stay at the same working tap. Stop spraying, using abilities and gliding. Flow doubles over 2 s once you stop coasting.',
    'Within 1.85 m · 48–96 L/s before upgrades',
  ],
  'action:reserve': [
    'Emergency tank',
    `Buy in prep. Press R or tap +40 L to restore up to ${EMERGENCY_TANK.liters} L. No bottle is spent when the gauge reads full.`,
    `${EMERGENCY_TANK.price} CP each · Carry ${EMERGENCY_TANK.limit}–${EMERGENCY_TANK.limit + 3} with Reserve Rack`,
  ],
  'action:repair': [
    'Mech repair',
    `Restore up to ${MECH_REPAIR.health} HP during prep or between waves. Does not repair properties.`,
    `${MECH_REPAIR.price} CP · ${MECH_REPAIR.maxHealth} HP maximum`,
  ],
  'action:impeller': [
    'Salvaged Impeller',
    'Recover the part from the first heavy wreck, excluding escorts and replicas. At the Bench in prep, install either Booster Pump or Ram Clutch for the rest of the shift.',
    'Wave 7+ · One part per shift',
  ],
  'action:pump': [
    'Booster Pump',
    'Reach full refill speed 40% sooner at any tap. Maximum flow stays the same. Locks out Ram Clutch.',
    'Salvaged Impeller · Full flow in 1.2 s instead of 2 s',
  ],
  'action:clutch': [
    'Ram Clutch',
    'Halve the speed lost on the first heavy ram of each continuous glide. Works with Momentum Plow. Locks out Booster Pump.',
    'Salvaged Impeller · Lose 1.5 m/s instead of 3 m/s before upgrades',
  ],
  'action:salvage': [
    'Salvage',
    'Move within 2.2 m to draw in salvage. Press F or tap the yellow triangle to spend a queued pick. Later saves the same three cards.',
    'First pick at 8 XP · One redraw per wave',
  ],
  'action:magnet': [
    'Magnet pickup',
    'Collect to pull every loose pickup across the district to your mech.',
    'Every 17th defeat unless a boss drops a cache',
  ],
  'action:cache': [
    'Boss cache',
    'Collect the cache from a defeated boss to draw in every loose pickup and earn bonus salvage.',
    '12 XP · Boss waves 3, 6 and 10',
  ],
  'action:fragrance': [
    'Claude Code Fragrance',
    'Use near Coolcode to collect 9 civic points. Unclaimed bottles stay behind when you change districts.',
    '+9 CP · Appears on waves 2, 5 and 8',
  ],
  'action:clanker': [
    'Ask Coolcode',
    'Find Coolcode south of the west tap for local advice and 5 CP on your first visit. Later grants upgrade refill, recycling or sprinklers.',
    'Four grants per shift · Four waves apart before upgrades',
  ],
};

function build(id: BuildKind): Entry {
  const { name, cost, hp, description } = BUILD[id];
  const details = {
    planter: 'Cleans within 1.3 m.',
    barrier: 'Takes 34% less melee damage.',
    sprinkler: `Up to 6.5 damage/s within 2.45 m. Pulse triggers the nearest visible head within ${RELAY_RADIUS} m. Overlap and simultaneous injections don’t stack.`,
    tap: 'Stay within 1.85 m and finish coasting to refill.',
    cabinet:
      'Wet the box and each tile along the route to at least 25%. Current travels up to 3 steps through open, unclaimed tiles, never diagonally. It hits up to 3 ground bots, nearest by path first, for 8 damage each before armor. Simultaneous hits don’t stack. Recharges in 2 s after a hit.',
  };
  return {
    key: `build:${id}`,
    name,
    effect: `${description} ${details[id]}`,
    spec: `Prep · ${cost} CP · ${hp} base HP`,
  };
}

function properties(district: District): Entry[] {
  const sites = ['Northwest', 'Northeast', 'Central plaza'];
  return ([0, 1, 2] as const).map((index) => ({
    key: `objective:${district}:${index}`,
    name: objectiveNames[district][index],
    effect:
      'Repair during prep for up to 65 HP. At 55% health or less, a Developer can turn this property into a construction site.',
    spec: `${DISTRICTS[district].site} · ${sites[index]} · ${index === 2 ? 170 : 150} HP`,
  }));
}

const machineNames: Record<EnemyKind, string> = {
  courier: 'Courier',
  clerk: 'Clerk',
  sludge: 'Sludge Hauler',
  dozer: 'Dozer',
  inspector: 'Inspector',
  drone: 'Drone',
  replicator: 'Replicator',
  developer: 'Developer',
  permit: 'Permit Office',
  fund: 'Property Fund',
  market: 'Housing Market',
};

const attacks = {
  courier:
    'The red pennant marks a fast pursuer. It chases 1.5 m farther than other machines before closing for a strike.',
  clerk:
    'Closes in on a property to file a claim. Draw it away or soak it before the melee ring closes.',
  sludge:
    'Fouls pavement and fires a continuous flame after a 0.65 s windup. Sidestep or spray into the flame with a pressurized hose to push it back.',
  dozer:
    'Sidestep when the lanes turn solid. A Clerk, Courier or Sludge Hauler in the way takes the shot. Three lanes become five at wave 6. Melee deals 2.25× damage to field works.',
  inspector:
    'Seeks unattended taps and sprinklers. A single strike destroys any field work except a barricade.',
  drone: 'Flies over walls. Leave the marked circle before it drops sludge onto the street.',
  replicator:
    'Prints up to three Clerks, seven seconds apart. Dodge between the seven spokes of its volley.',
  developer: 'Condemns a property at 55% HP or less. Repair before combat and dodge its single bolt.',
};

function machine(id: EnemyKind): Entry {
  const impact = IMPACTS[id];
  const footprint = impact ? ` · ${impact.radius} m radius · ${impact.windup} s windup` : '';
  return {
    key: `enemy:${id}`,
    name: machineNames[id],
    effect: id in attacks ? attacks[id as keyof typeof attacks] : BOSS_TACTICS[id]!,
    spec: `${UNITS[id].hp} base HP${footprint}`,
  };
}

const transports: Record<Transport, Omit<Entry, 'key'>> = {
  ship: {
    name: 'Landing ship',
    spec: 'Island · All eight bearings',
    effect:
      'The ship lowers its ramp and unloads up to three bots at a time. If the pier stays blocked, the remaining cargo can divert to another pier.',
  },
  carrier: {
    name: 'Cargo carrier',
    spec: 'Canyon · N, E, S, W',
    effect:
      'Twin rotors carry a pallet to a striped staging pad. Bots walk off after the hoist lowers them. A red circle marks a separate drop that targets your mech.',
  },
  catapult: {
    name: 'Catapult pod',
    spec: 'Canyon · NE, SE, SW, NW',
    effect:
      'A launcher fires a pod across the canyon. Touchdown deals no damage. The pod opens on the striped pad and waits until its bots unload or divert to a clear pad.',
  },
};

const groups: Group[] = [
  { name: 'Fittings', entries: [...NOZZLE_ORDER.map(nozzle), ...keys(MUTATORS).map(modifier)] },
  { name: 'Gear', entries: [...keys(KIT).map(field), ...keys(UPGRADES).map(upgrade)] },
  {
    name: 'Abilities',
    entries: keys(actions).map((key) => {
      const [name, effect, spec] = actions[key];
      return { key, name, effect, spec };
    }),
  },
  { name: 'Field works', entries: keys(BUILD).map(build) },
  { name: 'Properties', entries: keys(DISTRICTS).flatMap(properties) },
  {
    name: 'Machines',
    entries: [
      ...keys(UNITS).map(machine),
      {
        key: 'enemy:roller',
        name: 'Road Roller',
        spec: `Dozer · ${UNITS.dozer.hp} base HP · Waves 4, 7, 9`,
        effect:
          'The striped drum locks a lane for 0.75 s. Sidestep to send it up to 8 m through light bots for 16 damage each. It stops on you for 16 damage. A wall or heavy bot costs it 20 HP and stuns it for 0.8 s.',
      },
      ...keys(transports).map((id): Entry => ({ key: `transport:${id}`, ...transports[id] })),
    ],
  },
];

function inventory(game: Game): Inventory {
  const items: Inventory = new Map();
  const kit = game.survivors;
  for (const id of keys(kit.rank)) {
    if (!kit.rank[id]) continue;
    items.set(`field:${id}`, rankLabel(id, kit.rank[id]));
  }
  for (const id of evolutions) {
    if (kit[id]) items.set(`field:${id}`, 'Evolved');
  }
  if (kit.returnJet) items.set('field:returnJet', 'Equipped');
  if (kit.capacitor) items.set('field:capacitor', `Equipped · ${kit.capacitorCharge}/3 charges`);
  if (kit.breakaway) items.set('field:breakaway', 'Equipped');
  if (kit.lastDrop) items.set('field:lastDrop', 'Equipped');
  if (kit.impeller === 'carried') items.set('action:impeller', 'Recovered');
  if (kit.impeller === 'clutch' || kit.impeller === 'pump') {
    items.set(`action:${kit.impeller}`, 'Installed');
  }
  for (const id of keys(game.levels)) {
    if (game.levels[id]) items.set(`upgrade:${id}`, `Rank ${game.levels[id]}/3`);
  }

  items.set(`nozzle:${game.player.nozzle}`, `Active · ${MUTATORS[game.player.mutator].label}`);
  items.set(`mutator:${game.player.mutator}`, 'Active');
  // The bench owns the second assembly; Game tracks only the firing nozzle.
  for (const slot of ['a', 'b']) {
    const fitting = document.querySelector<HTMLSelectElement>(`#nozzle-${slot}`)!.value as NozzleId;
    if (fitting === game.player.nozzle) continue;
    const mod = document.querySelector<HTMLSelectElement>(`#mutator-${slot}`)!.value as Mutator;
    items.set(`nozzle:${fitting}`, `Standby · ${MUTATORS[mod].label}`);
    items.set(`mutator:${mod}`, mod === game.player.mutator ? 'Both slots' : 'Standby');
  }

  items.set('action:reserve', `${game.emergencyTanks}/${game.emergencyTankLimit} in reserve`);
  for (const id of keys(BUILD)) {
    let count = 0;
    for (const item of game.deployables) if (item.kind === id && item.hp > 0) count++;
    if (count) items.set(`build:${id}`, `${count} placed`);
  }
  return items;
}

function fieldProgress(item: Entry, game: Game | null) {
  if (!game) return '';
  const kit = game.survivors;
  const part = kit.impeller;
  if (item.key === 'field:capacitor' && !kit.capacitor)
    return game.wave >= 2 ? 'Eligible' : 'Not yet eligible';
  if (item.key === 'nozzle:conductor' && kit.capacitor)
    return `${KIT.capacitor[0]} · ${kit.capacitorCharge}/3 charges`;
  if (item.key === 'field:kickturn' && !kit.rank.kickturn)
    return `${rankLabel('kickturn', 0)} · One turn per glide`;
  if (item.key === 'field:bearings' && kit.rank.bearings)
    return `${percent(kit.rank.bearings * COAST_REDUCTION)} less coast drag on wet roads`;
  if (item.key === 'action:impeller' && part === 'ground') return 'On the street';
  if (part === 'pump' || part === 'clutch') {
    if (item.key === 'action:impeller') return `${actions[`action:${part}`][0]} installed`;
    if (item.key === (part === 'pump' ? 'action:clutch' : 'action:pump')) return 'Locked out';
  }
  if (!item.recipe) return '';

  const status = recipeLabels[recipeStatus(kit, item.recipe, game.wave)];
  const progress = recipes[item.recipe]
    .map(([id]) => `${KIT[id][0]} ${kit.rank[id]}/${rankLimit[id]}`)
    .join(' · ');
  return `${status ? `${status} · ` : ''}Wave ${game.wave} · ${progress}`;
}

function control(label: string) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  return button;
}

function selector(label: string, className: string) {
  const row = document.createElement('div');
  row.className = className;
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', label);
  row.addEventListener('keydown', (event) => {
    if (!(event.target instanceof HTMLButtonElement)) return;
    const buttons = row.children;
    const index = Array.prototype.indexOf.call(buttons, event.target);
    const last = buttons.length - 1;
    const next: Record<string, number> = {
      ArrowRight: index + 1,
      ArrowLeft: index - 1,
      ArrowDown: index + 1,
      ArrowUp: index - 1,
      Home: 0,
      End: last,
    };
    if (!Object.hasOwn(next, event.key)) return;
    event.preventDefault();
    const target = buttons[Math.max(0, Math.min(last, next[event.key]))] as HTMLButtonElement;
    target.focus({ preventScroll: true });
    if (!target.matches('[aria-pressed=true]')) target.click();
  });
  return row;
}

function press(button: HTMLButtonElement) {
  const previous = button.parentElement!.querySelector<HTMLButtonElement>('[aria-pressed=true]');
  if (previous) {
    previous.setAttribute('aria-pressed', 'false');
    previous.tabIndex = -1;
  }
  button.tabIndex = 0;
  button.setAttribute('aria-pressed', 'true');
  button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function catalogue(game: Game | null) {
  const panel = document.createElement('div');
  panel.className = 'catalogue';
  const categories = selector('Equipment groups', 'catalogue-groups');
  const entries = selector('Items', 'catalogue-list');
  const detail = document.createElement('section');
  detail.className = 'catalogue-detail';
  detail.tabIndex = 0;
  detail.setAttribute('aria-label', 'Item details');
  const stage = document.createElement('div');
  stage.className = 'catalogue-stage';
  const replay = control('Replay');
  replay.id = 'replay-art';
  const text = document.createElement('div');
  text.setAttribute('aria-live', 'polite');
  text.setAttribute('aria-atomic', 'true');
  detail.append(stage, replay, text);
  panel.append(categories, entries, detail);

  const owned = game ? inventory(game) : new Map<ArtKey, string>();
  const available = [...groups];
  if (game) {
    const entries = groups.flatMap((group) => group.entries.filter((item) => owned.has(item.key)));
    available.unshift({ name: 'Owned', entries });
  }

  function select(item: Entry, button: HTMLButtonElement) {
    press(button);
    if (stage.firstElementChild?.getAttribute('data-art') === item.key) {
      replayArt(stage.querySelector<SVGSVGElement>('svg')!);
      return;
    }
    const art = itemArt(item.key, 'demo');
    stage.replaceChildren(art);
    replay.onclick = () => {
      stage.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      replayArt(art);
    };
    replayArt(art);
    detail.scrollTop = 0;

    const name = document.createElement('h3');
    name.textContent = item.name;
    const spec = document.createElement('p');
    spec.className = 'catalogue-spec';
    spec.textContent = item.spec;
    const effect = document.createElement('p');
    effect.textContent = item.effect;
    text.replaceChildren(name, spec, effect);
    const status = [owned.get(item.key), fieldProgress(item, game)].filter(Boolean).join(' · ');
    if (status) {
      const state = document.createElement('p');
      state.className = 'catalogue-state';
      state.textContent = status;
      text.append(state);
    }
  }

  function show(group: Group, tab: HTMLButtonElement) {
    press(tab);
    entries.replaceChildren();
    for (const item of group.entries) {
      const choice = control(item.name);
      choice.prepend(itemArt(item.key, 'mark'));
      choice.dataset.entry = item.key;
      choice.setAttribute('aria-pressed', 'false');
      choice.tabIndex = -1;
      const status = owned.get(item.key);
      if (status) {
        const rank = document.createElement('small');
        rank.textContent = status;
        choice.append(rank);
      }
      choice.onclick = () => select(item, choice);
      choice.onpointerenter = () => {
        if (choice.matches('[aria-pressed=true]')) replayArt(stage.querySelector<SVGSVGElement>('svg')!);
      };
      entries.append(choice);
    }
    entries.scrollTop = entries.scrollLeft = 0;
    select(group.entries[0], entries.firstElementChild as HTMLButtonElement);
  }

  for (const group of available) {
    const tab = control(group.name);
    tab.dataset.group = group.name.toLowerCase().replace(' ', '-');
    tab.setAttribute('aria-pressed', 'false');
    tab.tabIndex = -1;
    tab.onclick = () => show(group, tab);
    categories.append(tab);
  }
  return {
    panel,
    start: () => show(available[0], categories.firstElementChild as HTMLButtonElement),
  };
}

export function mountCatalogue(
  button: HTMLButtonElement,
  pauseHost: HTMLElement,
): (game: Game | null) => void {
  const dialog = document.createElement('dialog');
  dialog.id = 'equipment-dialog';
  const heading = document.createElement('h2');
  heading.id = 'equipment-heading';
  heading.textContent = 'Equipment';
  dialog.setAttribute('aria-labelledby', heading.id);
  const close = control('Close');
  close.onclick = () => dialog.close();
  const header = document.createElement('header');
  header.append(heading, close);
  dialog.append(header);
  document.body.append(dialog);

  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-controls', dialog.id);
  button.addEventListener('click', () => {
    const view = catalogue(null);
    dialog.append(view.panel);
    dialog.showModal();
    view.start();
  });
  dialog.addEventListener('close', () => {
    dialog.replaceChildren(header);
    button.focus({ preventScroll: true });
  });

  const disclosure = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = 'Equipment';
  disclosure.append(summary);
  pauseHost.append(disclosure);
  pauseHost.hidden = true;
  pauseHost.closest<HTMLElement>('#settings')!.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !disclosure.open) return;
    event.preventDefault();
    disclosure.open = false;
    summary.focus();
  });
  let paused: Game | null = null;
  disclosure.addEventListener('toggle', () => {
    if (!disclosure.open || !paused || disclosure.childElementCount > 1) return;
    const view = catalogue(paused);
    const kit = paused.survivors;
    const level = document.createElement('p');
    level.className = 'catalogue-level';
    level.textContent = `Wave ${paused.wave} · Kit ${kit.level} · ${kit.xp}/${kit.goal} XP`;
    if (kit.pending) level.append(` · ${kit.pending} ready · Next pick: level ${kit.draftLevel}`);
    disclosure.append(level, view.panel);
    view.start();
  });

  return (game) => {
    if (paused === game) return;
    paused = game;
    pauseHost.hidden = !game;
    disclosure.open = false;
    disclosure.replaceChildren(summary);
  };
}
