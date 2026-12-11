import assert from 'node:assert/strict';
import { BUILD } from '../src/content';
import type { Input, Phase } from '../src/model';

Object.defineProperty(globalThis, 'window', {
  value: { location: { search: '?district=expanded' } },
  configurable: true,
});
const { Game, STEP } = await import('../src/game');
const { distance, cellAt } = await import('../src/world');

// Prefer upgrades that reward active hose play over passive fieldworks.
const hoseUpgrades = ['force', 'tank', 'width', 'reach', 'refill'] as const;
const neutral = (x = 0, z = 0): Input => ({
  x,
  z,
  aim: { x: 0.5, z: 0.5 },
  spray: false,
  refill: false,
  burst: false,
  pulse: false,
});
const forced = new Game(false);
assert(forced.call);
for (let n = 0; n < 1800; n++) forced.step(STEP, neutral());
assert.equal(forced.phase, 'prep', 'prep must wait for the user');
for (let wave = 1; wave <= 3; wave++) {
  const active: number = forced.call.target;
  const safe: number = (active + 1) % 3;
  forced.skip();
  forced.damageObjective(safe, 1000);
  assert.equal(forced.map.objectives[safe].hp, forced.map.objectives[safe].capacity);
  forced.damageObjective(active, 1000);
  forced.step(STEP, neutral());
  assert.equal(forced.call.missed, wave);
  assert.equal(forced.completed, 0);
  if (wave === 3) {
    assert.equal(forced.phase, 'defeat');
    break;
  }
  assert.equal(forced.phase, 'upgrade');
  assert(forced.buyUpgrade(forced.choices[0]));
  assert.equal(forced.phase, 'prep');
  assert.equal(forced.wave, wave + 1);
  assert(forced.map.objectives.every((o) => o.hp === o.capacity));
}
console.log('PASS call rules: untimed prep, one vulnerable address, regroup, third miss ends shift.');

function shift(short: boolean, seed: number) {
  const game = new Game(short, seed);
  const phase = (): Phase => game.phase; // Methods advance this state synchronously.
  const end: Array<[number, number, number, number, Phase]> = [];
  while (game.wave <= 10 && phase() === 'prep') {
    // At most two point-defense sprinklers, no neighbor rewards or manual repairs.
    const host = game.map.objectives[game.call?.target ?? 2];
    game.select('sprinkler');
    const slots = game.map.tiles.filter(
      (t) => distance(t, host) < 3.2 && distance(t, game.player) > 1 && game.placementAt(t)?.valid,
    );
    slots.sort((a, b) => distance(a, host) - distance(b, host));
    if (slots.length) game.place(slots[0], false);
    const second = slots.find((t) => game.deployables.every((item) => distance(item, t) > 3));
    if (second) game.place(second, false);
    game.skip();
    // The Trident covers later packs which fan out across the street.
    game.player.nozzle = game.wave >= 4 ? 'triple' : 'narrow';
    for (let ticks = 0; phase() === 'combat' && ticks < 8000; ticks++) {
      const card = game.survivors.choices[0];
      if (card) game.chooseFieldCard(card);
      const me = game.player;
      const lineClear = (at: { x: number; z: number }) => {
        for (let i = 1; i <= 7; i++)
          if (game.blocked(cellAt(me.x + ((at.x - me.x) * i) / 8, me.z + ((at.z - me.z) * i) / 8)))
            return false;
        return true;
      };
      const danger = game.enemies.find(
        (e) =>
          e.impact &&
          e.windup > 0 &&
          distance(e.impact, me) < 3.2 &&
          (e.kind === 'fund' || e.kind === 'market'),
      );
      const threats = game.enemies
        .filter((e) => e.hp > 0)
        .sort((a, b) => distance(a, host) - distance(b, host));
      const close = threats.find((e) => distance(e, me) < 7.3 && lineClear(e));
      const tap = game.map.taps
        .filter((t) => t.active)
        .sort((a, b) => distance(a, me) - distance(b, me))[0];
      const needRefill = me.water < 19 && tap && distance(tap, me) < 7.25 && lineClear(tap);
      const step =
        needRefill && distance(tap, me) > 1.4 ? neutral(tap.x - me.x, tap.z - me.z) : neutral();
      if (close && !needRefill) {
        step.aim = close;
        step.spray = true;
        step.pulse = distance(close, me) < 2;
      }
      if (!close && !needRefill && threats[0]) {
        const e = threats[0];
        if (distance(e, host) < 8 && distance(me, e) > 3) {
          const candidates = game.map.tiles.filter(
            (t) =>
              !t.solid &&
              distance(t, host) < 6 &&
              distance(t, e) < 6 &&
              distance(t, e) > 2.4 &&
              lineClear(t),
          );
          candidates.sort((a, b) => distance(a, e) - distance(b, e));
          if (candidates[0]) {
            step.x = candidates[0].x - me.x;
            step.z = candidates[0].z - me.z;
          }
        }
      }
      if (danger?.impact) {
        step.x = me.x - danger.impact.x || 1;
        step.z = me.z - danger.impact.z;
      }
      game.step(STEP, step);
      game.events.length = 0;
    }
    end.push([game.wave, game.completed, Math.round(host.hp), Math.round(game.player.hp), game.phase]);
    if (phase() === 'upgrade') {
      assert(game.buyUpgrade(hoseUpgrades.find((id) => game.choices.includes(id)) ?? game.choices[0]));
      assert.equal(phase(), 'prep');
    }
  }
  return end;
}
for (const short of [false, true]) {
  const results = [1, 17, 542].map((seed) => ({
    seed,
    result: shift(short, seed),
  }));
  assert(
    results.every((run) => run.result[2]?.[0] === 3 && run.result[2]?.[1] === 3),
    'opening three calls should be reachable with a straightforward defense',
  );
  assert(
    results.every((run) => run.result.at(-1)?.[4] === 'eviction'),
    'the ten-call shift must be winnable',
  );
  console.log(
    `PASS ${short ? 'short' : 'normal'}: three full simulated shifts, held calls ${results.map((r) => r.result.at(-1)?.[1]).join('/')}`,
  );
}
const idle = new Game(false);
idle.skip();
for (let i = 0; i < 3000 && idle.phase === 'combat'; i++) idle.step(STEP, neutral());
assert(idle.phase === 'defeat' || idle.call?.missed === 1, 'an undefended job should not clear itself');
console.log('PASS the unattended crew does not clear the first normal call.');

for (const seed of [1, 17, 542]) {
  const support = new Game(false, seed);
  const host = support.map.objectives[support.call!.target];
  support.survivors.rank.rotor = 3;
  support.survivors.rank.coil = 1;
  support.levels.sprinkler = 3;
  support.select('sprinkler');
  const slots = support.map.tiles
    .filter((tile) => distance(tile, host) < 3.2 && support.placementAt(tile)?.valid)
    .sort((a, b) => distance(a, host) - distance(b, host));
  assert(support.place(slots[0], false));
  const second = slots.find((tile) => distance(tile, slots[0]) > 1);
  assert(second && support.place(second, false));
  support.skip();
  for (let i = 0; i < 4000 && support.phase === 'combat'; i++) {
    const card = support.survivors.choices[0];
    if (card) support.chooseFieldCard(card);
    support.step(STEP, neutral());
    support.events.length = 0;
  }
  assert.equal(support.completed, 0, 'upgraded support alone should not win the first normal call');
  assert(support.disabled < 10, 'support should chip the pack, not replace the hose');
}
console.log('PASS three normal openings: upgraded Wasp and two upgraded sprinklers cannot AFK-clear.');

for (const short of [false, true]) {
  for (const seed of [1, 17, 542]) {
    const siege = new Game(short, seed);
    const square = siege.map.objectives[siege.call!.target];
    // Grant enough points to construct the reported twelve-head defense, then
    // observe the siege with the player well away and no active hose damage.
    siege.points = 12 * BUILD.sprinkler.cost;
    siege.levels.sprinkler = 3;
    Object.assign(siege.player, { x: 0.5, z: -19.5 });
    assert(!siege.blocked(cellAt(siege.player.x, siege.player.z)));
    siege.select('sprinkler');
    const slots = siege.map.tiles
      .filter((tile) => distance(tile, square) < 4.4 && siege.placementAt(tile)?.valid)
      .sort((a, b) => distance(a, square) - distance(b, square))
      .slice(0, 12);
    for (const tile of slots) assert(siege.place(tile, false));
    assert.equal(siege.deployables.length, 12);
    siege.skip();
    for (let i = 0; i < 4000 && siege.phase === 'combat'; i++) {
      const card = siege.survivors.choices[0];
      if (card) siege.chooseFieldCard(card);
      siege.step(STEP, neutral());
      siege.events.length = 0;
    }
    assert(siege.deployables.length < 12, 'packs should take down sprinkler heads');
    assert(square.hp < square.capacity, 'packs must reach and damage the protected square');
  }
}
console.log('PASS normal and short: packs breach twelve upgraded sprinklers in six seeded sieges.');
