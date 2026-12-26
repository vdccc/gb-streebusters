import type { BuildKind, District, EnemyKind, UpgradeId } from './model';

export const DISTRICTS = {
  croatia: { name: 'Croatia', site: 'Luka District', code: 'HR–01' },
  europe: { name: 'Central Europe', site: 'Tram Quarter', code: 'CE–02' },
  canada: { name: 'Canada', site: 'Northbank', code: 'CA–03' },
} satisfies Record<District, { name: string; site: string; code: string }>;

export const BUILD = {
  planter: {
    name: 'Planter',
    cost: 8,
    hp: 34,
    description:
      'Absorbs nearby sludge and blocks bots, but lets sprinkler spray through. Stays until destroyed or you leave.',
  },
  barrier: {
    name: 'Technical Debt',
    cost: 6,
    hp: 180,
    description: 'Resists enemy strikes. Stays until destroyed or you leave the district.',
  },
  sprinkler: {
    name: 'Sprinkler',
    cost: 18,
    hp: 28,
    description: 'Softens bots and cleans pavement. Clustered heads share one line and lose pressure.',
  },
  cabinet: {
    name: 'Switchbox',
    cost: 14,
    hp: 24,
    description:
      'Shocks up to three bots for 8 each along wet pavement. Three connected tiles, no diagonals. Recharges in 2 s.',
  },
  tap: {
    name: 'Field tap',
    cost: 22,
    hp: 38,
    description: 'A backup tap that refills an idle hose automatically.',
  },
} satisfies Record<BuildKind, { name: string; cost: number; hp: number; description: string }>;

export const TANK_CAPACITY = 300;
export const TANK_UPGRADE = TANK_CAPACITY / 4;

export const UPGRADES = {
  width: { name: 'Mist Conduct', description: 'Widen the hose stream by 25%.' },
  reach: { name: 'Extended Jurisdiction', description: 'Spray 1.5 m farther.' },
  force: { name: 'Water Under Pressure', description: 'Increase knockback and saturation.' },
  tank: {
    name: 'Context Window',
    description: `Add ${TANK_UPGRADE} L to your tank and refill the extra space.`,
  },
  refill: { name: 'Constitutional Plumbing', description: 'Refill 40% faster.' },
  recycle: { name: 'Prompt Caching', description: 'Use 12% less water per second of spraying.' },
  sprinkler: {
    name: 'Prompt Injection',
    description: 'Adds a light sprinkler pulse every 9, 7, or 5 seconds at ranks 1–3.',
  },
  barrier: {
    name: 'Debt Restructuring',
    description: 'Existing and new barricades and planters gain 40 HP.',
  },
  helper: { name: 'AGI Soon™', description: 'Coolcode offers field grants more often.' },
  permit: { name: 'Hallucinated Permit', description: 'Your next repair costs 4 CP instead of 10 CP.' },
  economy: {
    name: 'Token Economy',
    description: 'Earn 2 extra CP at the end of each wave.',
  },
  reserve: { name: 'Reserve Rack', description: 'Carry one more emergency bottle per rank.' },
} satisfies Record<UpgradeId, { name: string; description: string }>;

// Simulation and instance batches must agree on the live crowd limit.
export const MAX_ENEMIES = 192;

export const UNITS = {
  courier: { cost: 1, hp: 18, speed: 3.05, radius: 0.34, mass: 0.77, reward: 2, hit: 8 },
  clerk: { cost: 1, hp: 20, speed: 2.15, radius: 0.39, mass: 1, reward: 2, hit: 11 },
  sludge: { cost: 1, hp: 21, speed: 1.65, radius: 0.46, mass: 0.8, reward: 2, hit: 8 },
  dozer: { cost: 4, hp: 92, speed: 1.35, radius: 0.62, mass: 4, reward: 6, hit: 26 },
  inspector: { cost: 3, hp: 45, speed: 1.85, radius: 0.42, mass: 1.3, reward: 4, hit: 19 },
  drone: { cost: 3, hp: 32, speed: 1.9, radius: 0.45, mass: 1.2, reward: 4, hit: 11 },
  replicator: { cost: 6, hp: 110, speed: 1.05, radius: 0.66, mass: 3.5, reward: 8, hit: 22 },
  developer: { cost: 5, hp: 80, speed: 1.42, radius: 0.63, mass: 3.8, reward: 7, hit: 18 },
  permit: { cost: 0, hp: 180, speed: 1.05, radius: 0.87, mass: 7, reward: 16, hit: 32 },
  fund: { cost: 0, hp: 230, speed: 1.15, radius: 0.97, mass: 8, reward: 18, hit: 39 },
  market: { cost: 0, hp: 345, speed: 1.15, radius: 1.05, mass: 10, reward: 26, hit: 52 },
} satisfies Record<
  EnemyKind,
  { cost: number; hp: number; speed: number; radius: number; mass: number; reward: number; hit: number }
>;

// Keep the attack ring and the simulation's strike in agreement.
export const MELEE_REACH_SCALE = 1.1;
export const meleeWindup = (kind: EnemyKind) =>
  kind === 'inspector' ? 0.72 : UNITS[kind].mass >= 4 ? 0.9 : 0.45;

export const IMPACTS: Partial<Record<EnemyKind, { radius: number; windup: number }>> = {
  drone: { radius: 1.35, windup: 0.85 },
  developer: { radius: 2.1, windup: 1.55 },
  permit: { radius: 2.1, windup: 1.35 },
  fund: { radius: 2.8, windup: 1.15 },
  market: { radius: 3, windup: 1.7 },
};

export const BOSS_TACTICS: Partial<Record<EnemyKind, string>> = {
  permit: 'The Permit Office is filing a claim. Spray it hard during the windup to shred the paperwork.',
  fund: 'The Property Fund aims at where you were. Bait its buyout away from the neighborhood.',
  market: 'The Housing Market opens its shutters after stamping. Dodge the stamp, then soak the core.',
};

export const BOSSES: Partial<Record<number, EnemyKind>> = { 3: 'permit', 6: 'fund', 10: 'market' };

export const POLICY: Partial<Record<number, string>> = {
  3: 'Your hose now uses 15% more water per second. Procurement calls it extended streaming.',
  4: 'Dispatch to the Tram Quarter. Upgrades and civic points carry over.',
  5: 'One public tap has closed. The other remains on the municipal supply.',
  7: 'Dispatch to Northbank. The old rail yard is now a construction zone.',
  10: 'The Housing Market is inbound. Hold at least one objective until the clock runs out.',
};

export const CLANKER = [
  {
    art: 'action:spray',
    question: 'How does this shit work?',
    answer:
      'Hold LMB to spray. Press RMB to fire Counterjet and shove clankers. Space fires Pulse. Buy defenses during prep. I can write your work order, but I cannot get the hose wet for you.',
  },
  {
    art: 'action:refill',
    question: 'Why is my water gone?',
    answer:
      "Stop spraying beside an active blue tap to refill automatically. An empty tank still gives you a weak trickle. You're absolutely right. Water should not have a token limit.",
  },
  {
    art: 'enemy:clerk',
    question: 'Why are there more bots?',
    answer:
      'More units are budgeted each wave. A cleaner district earns more civic points but attracts more investment. I regret to inform you that your street has scaled.',
  },
  {
    art: 'action:clanker',
    question: 'Can I win?',
    answer:
      'Keep an objective standing through ten waves, then take down Yokai. Rezoning still goes through. I can help draft an appeal, but not a lease.',
  },
  {
    art: 'build:sprinkler',
    question: 'Fix my build.',
    answer:
      'Put a barrier and a sprinkler near the objective, leaving a lane open. Use the pulse to buy time to refill. I have prepared a patch. Permission to turn on the tap?',
  },
] as const;
