import { expect, test } from 'bun:test';
import { ATTACK_IDS, SUPPORT_IDS } from '../expansion/ids';
import { Game } from '../game';
import { local, scriptedInput } from './controllers';
import { fixture, FIXTURE_VARIANTS } from './fixtures';
import { TrialSession } from './session';

function run(s: TrialSession, steps: number) {
  for (let tick = 0; tick < steps && !s.reason; tick++) {
    if (!s.advance(scriptedInput(s)))
      throw new Error(`blocked at ${s.combatTick}: ${s.conflict?.reason}`);
  }
}

test('F1 arrivals wait for an actual ramp or five parachutes, then deliver every seat', () => {
  for (const variant of ['ship', 'carrier', 'catapult', 'airdrop']) {
    const s = new TrialSession(fixture('F1', { variant }));
    const drop = variant === 'airdrop';
    const idle = { ...scriptedInput(s), spray: false };
    s.advance(idle);
    expect(s.game.enemies).toHaveLength(0);
    if (drop) expect(s.game.airdrops[0]?.sites).toHaveLength(5);
    else expect(String(s.game.landings[0]?.transport)).toBe(variant);
    while (!s.game.enemies.length && s.combatTick < 300 && s.advance(idle)) {}
    expect(s.game.enemies).toHaveLength(drop ? 5 : 1);
    for (const body of s.game.enemies) expect(drop ? body.airdropped : body.landed).toBeTrue();
  }
});

test('F6 blocked return takes the detour to water but cannot retrace a straight line', () => {
  const s = new TrialSession(fixture('F6', { variant: 'blocked' }));
  run(s, 555);
  expect(s.game.player.water).toBeGreaterThan(200);
  expect(s.game.player.x).toBeCloseTo(-3.5, 0);
  run(s, 45);
  expect(s.game.player.x).toBeLessThan(-2);
});

test('F1 rotates commands with the targets, passive hulls can be shoved but fixed plates stay put', () => {
  for (const bearing of ['N', 'E', 'S', 'W'] as const) {
    const s = new TrialSession(fixture('F1', { bearing }));
    run(s, 60);
    const u = s.game.enemies[0];
    expect({ x: u.x, z: u.z }).toEqual(local(s.spec.transform!, 0, 4));
    expect(u.hp).toBeLessThan(100000);
    expect(s.game.player.water).toBeCloseTo(292.08, 6);
  }
  const p = new TrialSession(fixture('F1', { variant: 'passive' }));
  run(p, 20);
  expect(p.game.enemies[0].z).toBeLessThan(p.spec.spawns[0].position.z);
});

test('recorded command timing does not rewind the effect of stun', () => {
  const spec = fixture('F1', { variant: 'recorded' });
  const free = new TrialSession(spec);
  const stunned = new TrialSession({ ...spec, spawns: [{ ...spec.spawns[0], status: { stun: 0.5 } }] });
  for (const s of [free, stunned]) {
    for (let i = 0; i < 60; i++) s.advance({ ...scriptedInput(s), spray: false });
  }
  expect(free.game.enemies[0].x).toBeGreaterThan(stunned.game.enemies[0].x + 0.8);
});

test('F2 Stitch reaches the rear only in paid bursts; Standard and wall do not', () => {
  function line(variant: string, stitch: boolean) {
    const spec = fixture('F2', { variant });
    if (stitch) spec.pair.mutators[0] = 'M01';
    const s = new TrialSession(spec);
    let hits = 0,
      gap = 0;
    for (let i = 0; i < 180; i++) {
      const hp = s.game.enemies[1].hp;
      s.advance(scriptedInput(s));
      if (hp > s.game.enemies[1].hp) hits++;
      else if (hits) gap++;
    }
    expect(scriptedInput(s).spray).toBeFalse();
    return { hits, gap, front: s.game.enemies[0].hp, water: s.game.player.water };
  }
  const a = line('line', false),
    b = line('line', true);
  expect(a.hits).toBe(0);
  expect(b.hits).toBeGreaterThan(0);
  expect(b.gap).toBeGreaterThan(10);
  expect(b.front).toBeGreaterThan(a.front);
  expect(b.water).toBeCloseTo(a.water, 6);
  expect(line('wall', true).hits).toBe(0);
});

test('F3/F5 one Loom activation spans both outer lanes before steering left', () => {
  for (const id of ['F3', 'F5'] as const) {
    const s = new TrialSession(fixture(id, { variant: 'pack' }));
    run(s, 12);
    const line = s.game.effects.find((e) => e.source === 'W01' && e.shape === 'line')!;
    expect([line.x, line.end.x].sort((a, b) => a - b)).toEqual([-1.5, 2.5]);
    expect(line.z).toBeCloseTo(-4.5);
    expect(s.game.player.water).toBeCloseTo(s.spec.player.water - s.game.rules.mechanic.W01.cost);
    run(s, 100);
    expect(s.game.player.x).toBeCloseTo(-3.5, 0);
    expect(s.game.enemies.some((e) => e.z > -4.5)).toBeTrue();
  }
});

test('F4 Railgun loses both charges to a solid wall; the open control damages the same target', () => {
  for (const variant of ['wall', 'open']) {
    const s = new TrialSession(fixture('F4', { variant }));
    run(s, 180);
    expect(s.game.enemies[0].hp < 100000).toBe(variant === 'open');
    expect(s.game.player.water).toBeLessThan(300);
  }
});

test('F5 controlled ramp admits eight real hulls, then loses the unprotected property', () => {
  const s = new TrialSession(fixture('F5'));
  run(s, 451);
  expect(s.game.enemies).toHaveLength(8);
  expect(s.game.map.objectives[0].hp).toBeLessThan(150);
  run(s, 600);
  expect(s.reason).toBe('defeat');
});

test('F6 walks to the tap and back, freezing consumption but not the combat clock', () => {
  const s = new TrialSession(fixture('F6'));
  run(s, 300);
  expect(s.game.player.water).toBeLessThan(1);
  run(s, 45);
  expect(s.game.player.x).toBeCloseTo(-3.5, 0);
  const low = s.game.player.water;
  run(s, 180);
  expect(s.game.player.water).toBeGreaterThan(low + 60);
  run(s, 45);
  expect(s.game.player.x).toBeCloseTo(0.5, 0);
  expect(scriptedInput(s).spray).toBeTrue();
});

test('F7 Receiver checkpoint replays the next discharge, branch loss and remaining duration', () => {
  for (const branch of [1, 2, 3] as const) {
    const s = new TrialSession(fixture('F7', { variant: `receiver-${branch}-locked` }));
    expect(s.combatTick).toBe(0);
    expect(s.game.receiver!.candidate).toBe(branch);
    const advance = () => {
      for (let i = 0; i < 102; i++) s.advance({ ...scriptedInput(s), spray: false });
      expect(s.game.receiver!.active?.id).toBe(branch);
      expect(s.game.player.hp).toBe(84);
      for (let i = 0; i < 130; i++) s.advance({ ...scriptedInput(s), spray: true });
      const pump = s.game.receiver!;
      expect(pump.breakOrder).toEqual([branch]);
      return [pump.ageTicks, pump.remaining, s.game.player.water];
    };
    const result = advance();
    s.reset();
    expect(advance()).toEqual(result);
  }
});

test('F7 Yokai mid-thrust continuation matches uninterrupted combat, including next contact', () => {
  const warm = new TrialSession(fixture('F7', { variant: 'yokai-thrust-windup' }));
  const live = new TrialSession(fixture('F7', { variant: 'yokai-demolition' }));
  const idle = { ...scriptedInput(live), spray: false };
  while (live.combatTick < warm.game.combatTick) live.advance(idle);
  for (let i = 0; i < 55; i++) {
    live.advance(idle);
    warm.advance(idle);
    expect(warm.game.player.hp).toBe(live.game.player.hp);
    expect(warm.game.yokai!.z).toBe(live.game.yokai!.z);
  }
  expect(live.game.player.hp).toBeLessThan(100);
  const old = warm.game;
  expect(() => warm.reset(fixture('F7', { variant: 'yokai-guard', partHp: { arm: 999 } }))).toThrow(
    'arm',
  );
  expect(warm.game).toBe(old);
});

test('F7 every selectable checkpoint starts paused at the requested live phase', () => {
  for (const variant of FIXTURE_VARIANTS.F7) {
    const s = new TrialSession(fixture('F7', { variant }));
    expect(s.paused).toBeTrue();
    expect(s.combatTick).toBe(0);
    if (variant.endsWith('windup')) expect(s.game.yokai?.winding).toBeTrue();
    if (variant.endsWith('recovery'))
      expect(s.game.yokai?.action ?? s.game.receiver?.phase).toMatch(/^recover/);
    if (variant.endsWith('exposed'))
      expect(String(s.game.receiver?.active?.id)).toBe(variant.split('-')[1]);
    if (variant === 'yokai-counter') expect(s.game.yokai?.countering).toBeTrue();
    if (variant === 'market-open') expect(s.game.enemies[0].open).toBeTrue();
    if (variant === 'permit' || variant === 'fund') expect(s.game.enemies[0].windup).toBeGreaterThan(0);
  }
});

test('F4 freight and F8 rail drills still move cover, while the control lane stays open', () => {
  for (const [id, variant] of [
    ['F4', 'car'],
    ['F8', 'rail'],
    ['F8', 'rail-off'],
  ] as const) {
    const s = new TrialSession(fixture(id, { variant }));
    run(s, (s.spec.hazard?.warningTick ?? 0) + 90);
    const car = s.game.covers.find((cover) => cover.kind === 'car');
    if (variant === 'rail-off') expect(car).toBeUndefined();
    else expect(car!.current.minX).toBeGreaterThan(car!.previous.minX);
  }
});

test('F8 pad drill tracks and locks, while its control lane has no valves', () => {
  for (const variant of ['pad', 'pad-off']) {
    const s = new TrialSession(fixture('F8', { variant }));
    run(s, s.spec.hazard!.warningTick + 75);
    if (variant === 'pad-off') expect(s.game.valves).toBeUndefined();
    else expect(s.game.machinery?.phase).toBe('locked');
  }
});

test('F8 every attack starts with a viable mark, including bank, clamp and trip stripe', () => {
  for (const variant of ATTACK_IDS) {
    const s = new TrialSession(fixture('F8', { variant }));
    const unit = s.game.enemies[0];
    let committed = false;
    for (let i = 0; i < 320 && !committed; i++) {
      s.advance(scriptedInput(s));
      const state = s.game.combat.status(unit);
      committed = !!state.attacking && !!state.phase && state.phase !== 'seek';
    }
    expect([variant, committed]).toEqual([variant, true]);
  }
});

test('F8 every support has the real prerequisites to announce its intervention', () => {
  for (const variant of SUPPORT_IDS) {
    const s = new TrialSession(fixture('F8', { variant }));
    const unit = s.game.enemies[0];
    run(s, 1);
    expect([variant, s.game.combat.status(unit).phase]).toEqual([
      variant,
      expect.stringMatching(/^(announce|warn)$/),
    ]);
  }
});

test('F8 aligned current and no-current runs retain identical initial attack timing', () => {
  for (const variant of ['current', 'current-off']) {
    const s = new TrialSession(fixture('F8', { variant }));
    run(s, 210);
    const state = s.game.combat.status(s.game.enemies[0]);
    expect(state.phase).toBe('seek');
    run(s, 1);
    expect(state.phase).toBe('rails');
    expect(s.game.machinery?.phase === 'flow').toBe(variant === 'current');
  }
});

test('campaign recipe preserves the same route, CP and breakable props as the garage', () => {
  const g = new Game(true, 53, false, 2);
  const s = new TrialSession(fixture('campaign', { short: true, seed: 53, route: 2 }));
  expect(s.game.points).toBe(g.points);
  expect(s.game.map.surrounding).toBe(g.map.surrounding);
  expect(s.game.scenery.props).toEqual(g.scenery.props);
});
