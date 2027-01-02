import assert from 'node:assert/strict';
import { writeFile, appendFile } from 'node:fs/promises';
import { chromium, type Browser, type Page } from 'playwright-core';
import { createServer } from 'vite';
import type { Game } from '../src/game';
import type { Enemy } from '../src/model';
import type { Streets } from '../src/view';
import {
  CASUAL_NOZZLE_ORDER,
  compatible,
  hasMutators,
  isCasualNozzle,
  MUTATORS,
  NOZZLE_ORDER,
  NOZZLES,
  type Mutator,
  type NozzleId,
} from '../src/nozzles';

type Range = { game: Game; streets: Streets; target: Enemy };
type TestWindow = typeof window & { range: Range };
const report = '/tmp/weapon-browser.tsv';
const errors: string[] = [];
const failures: string[] = [];
const mods = Object.keys(MUTATORS) as Mutator[];

// Only expose references inside this test page. No gameplay or input handlers are replaced.
async function open(browser: Browser, url: string, touch = false, reduced = touch) {
  const page = await browser.newPage({
    locale: 'en-US',
    viewport: touch ? { width: 430, height: 900 } : { width: 1280, height: 720 },
    reducedMotion: reduced ? 'reduce' : 'no-preference',
    hasTouch: touch,
    isMobile: touch,
  });
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.route('**/src/main.ts', async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    const body = source.replace(
      /function startStreet\([^)]*\)\s*\{/,
      '$&window.range = { get game() { return game ?? practice.game; }, streets };',
    );
    assert.notEqual(body, source);
    await route.fulfill({ response, body });
  });
  await page.clock.install();
  await page.goto(url + '?route=2');
  await page.locator('#street[data-camera=attract]').waitFor();
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 500);
  return page;
}

async function press(page: Page, selector: string, touch: boolean) {
  const button = page.locator(selector);
  if (touch) await button.tap();
  else await button.click();
  await page.clock.fastForward(50);
}

async function prepare(page: Page, id: NozzleId, mod: Mutator, touch: boolean, dry: boolean) {
  const backup = id === 'wide' ? 'conductor' : 'wide';
  await page.locator('#hud[data-phase=prep]').waitFor();
  await press(page, '#open-bench', touch);
  await page.selectOption('#nozzle-a', id);
  await page.selectOption('#nozzle-b', backup);
  if (hasMutators(id)) await page.selectOption('#mutator-a', mod);
  await page.selectOption('#mutator-b', 'standard');
  await press(page, '#close-bench', touch);
  await page.evaluate(() => {
    const { game } = (window as TestWindow).range;
    Object.assign(game.player, { x: 0.5, z: -0.5 });
  });
  await press(page, '#skip-prep', touch);
  await page.locator('#hud[data-phase=combat]').waitFor();
  const active = page.locator('#swap-nozzle');
  if ((await active.getAttribute('data-nozzle')) !== id) await press(page, '#swap-nozzle', touch);
  await press(page, '#swap-nozzle', touch);
  assert.equal(await active.getAttribute('data-nozzle'), backup);
  await press(page, '#swap-nozzle', touch);
  assert.equal(await active.getAttribute('data-nozzle'), id);
  assert.equal(await active.getAttribute('data-mutator'), mod);

  await page.evaluate((dry) => {
    const range = (window as TestWindow).range;
    const game = range.game;
    if (dry) game.player.water = 0;
    const position = { x: game.player.x + 2.5, z: game.player.z };
    game['fight']['spawn']('clerk', position);
    range.target = game.enemies.at(-1)!;
    // Same fixed steering as Polygon. Keep normal clerk HP, armor and hit processing.
    Object.assign(range.target, { fixture: { controller: 'fixed', position } });
  }, dry);
}

async function targetInfo(page: Page) {
  return page.evaluate(() => {
    const { target, game, streets } = (window as TestWindow).range;
    const screen = { x: 0, z: 0 };
    streets.project(target, screen);
    const { nozzle, mutator, x, z, aim } = game.player;
    return {
      water: game.player.water,
      nozzle,
      mutator,
      x,
      z,
      aim,
      tick: game.combatTick,
      hp: target.hp,
      error: Math.hypot(aim.x - target.x, aim.z - target.z),
      distance: Math.hypot(x - target.x, z - target.z),
      point: { x: screen.x, y: screen.z },
      hit: document.elementFromPoint(screen.x, screen.z)?.id,
      wet: target.wet,
    };
  });
}

type Mode = 'mouse' | 'touch' | 'polygon' | 'polygon-reduced' | 'dry';

async function aim(page: Page, touch: boolean) {
  // The field camera pans with the cursor, so track the hull until the reticle settles.
  for (let frame = 0; frame < 14; frame++) {
    const { point, error } = await targetInfo(page);
    if (!touch) await page.mouse.move(point.x, point.y);
    await page.clock.fastForward(100);
    if (frame >= 2 && (touch || error < 0.15)) break;
  }
}

async function pose(page: Page, name: string, stage: 'early' | 'landed') {
  const reduced = await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const mode = reduced ? 'reduced' : 'normal';
  await page.screenshot({ path: `/tmp/weapon-${name}-${mode}-${stage}.png` });
}

async function garage(page: Page, touch: boolean) {
  const hits = () => page.evaluate(() => (window as TestWindow).range.streets.garageHits);
  for (const fitting of ['hammer', 'rotary', 'octo']) {
    if (fitting === 'octo') {
      await page.selectOption('#test-mutator', 'octo');
      await page.clock.fastForward(50);
    } else await press(page, `[data-fitting=${fitting}]`, touch);
    assert.equal(await hits(), 0, `Premature plate contact: ${fitting}`);
    await pose(page, `garage-${fitting}`, 'early');
    for (let frame = 0; frame < 24 && !(await hits()); frame++) await page.clock.fastForward(17);
    assert((await hits()) > 0, `No garage plate contact: ${fitting}`);
    if (fitting !== 'hammer') await page.clock.fastForward(100);
    await pose(page, `garage-${fitting}`, 'landed');
  }
}

async function launch(page: Page, before: Snapshot) {
  await page.clock.fastForward(17);
  const early = await targetInfo(page);
  assert.equal(early.tick - before.tick, 1, 'Expected one fixed simulation step');
  assert.equal(early.hp, before.hp, `Instant damage: ${before.nozzle}/${before.mutator}`);
  return early;
}

async function land(page: Page, early: Snapshot, deadline: number) {
  let after = early;
  while (after.tick < deadline && after.hp === early.hp) {
    const previous = after.tick;
    await page.clock.fastForward(deadline - previous > 12 && previous - early.tick >= 6 ? 100 : 17);
    after = await targetInfo(page);
    assert(after.tick > previous, 'Combat stalled with shot in flight');
  }
  return after;
}

async function fire(page: Page, id: NozzleId, mod: Mutator, mode: Mode) {
  const touch = mode === 'touch';
  const cdp = touch ? await page.context().newCDPSession(page) : null;
  const first = await targetInfo(page);
  await aim(page, touch);
  assert.equal(first.nozzle, id);
  assert.equal(first.mutator, mod);
  assert(first.hp > 0);
  const beat = mod === 'M13' || mod === 'M14';
  const before = await targetInfo(page);
  assert.equal(before.hit, 'street', JSON.stringify(before));
  if (!touch) assert(before.error < 0.25, JSON.stringify(before));
  assert.equal(first.hp, before.hp, 'HP changed before the player fired');
  if (cdp)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [before.point] });
  else await page.mouse.down();
  const dryCast = mode === 'dry' && id === 'W01';
  const capture =
    (mode.startsWith('polygon') && id === 'W10') ||
    (id === 'rotary' && mod === 'quad') ||
    (mod === 'standard' && (id === 'hammer' || id === 'narrow')) ||
    dryCast;
  const name = mode.startsWith('polygon') ? 'polygon' : `${dryCast ? 'dry' : 'combat'}-${id}`;
  let early: Snapshot;
  let after: Snapshot;
  try {
    early = await launch(page, before);
    if (dryCast) {
      const airborne = await page.evaluate(() => {
        const { game } = (window as TestWindow).range;
        return game.flights.some((shot) => shot.mass > 0 && shot.speed > 0);
      });
      assert(airborne, 'Dry Loom failed to launch an emergency trickle');
    }
    if (capture) await pose(page, name, 'early');
    const deadline = before.tick + (mod === 'railgun' ? 60 : 100);
    after = beat ? early : await land(page, early, deadline);
    if (dryCast) {
      assert(before.hp > after.hp && before.hp - after.hp < 1, 'Expected one weak trickle hit');
      await pose(page, name, 'landed');
      while (after.tick - before.tick < 12) {
        await page.clock.fastForward(17);
        const next = await targetInfo(page);
        assert(next.tick > after.tick, 'Dry trickle stalled');
        after = next;
      }
    }
    if (mod === 'railgun') assert.equal(after.tick - before.tick, 60, 'Expected one-second charge');
  } finally {
    if (cdp) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdp.detach();
    } else await page.mouse.up();
  }
  // Release after one tick. Double Knock's echo at +12 must never hide a missed first slug.
  if (beat) after = await land(page, early, before.tick + 10);
  if (capture && !dryCast) await pose(page, name, 'landed');
  await record(mode, before, early, after);
  await page.clock.fastForward(34);
  if (dryCast) {
    await pose(page, name + '-release', 'early');
    await page.clock.fastForward(100);
    const settled = await page.evaluate(() => {
      const { game, target } = (window as TestWindow).range;
      return [game.player.water, game.liters, game.splashes.length, game.flights.length, target.hp];
    });
    assert.deepEqual(settled.slice(0, 4), [0, 0, 0, 0], 'Dry trickle leaked a paid or held effect');
    assert(settled[4] <= after.hp && before.hp - settled[4] < 2, 'Expected only trickle damage');
    assert.deepEqual(errors, []);
  }
}

type Snapshot = { nozzle: NozzleId; mutator: Mutator; distance: number; hp: number; tick: number };

async function record(mode: string, before: Snapshot, early: Snapshot, after: Snapshot) {
  const { nozzle: id, mutator: mod } = before;
  const damage = before.hp - Math.max(0, after.hp);
  const row = [
    mode,
    id,
    mod,
    before.distance,
    before.hp,
    early.hp,
    after.hp,
    damage,
    after.tick - before.tick,
  ];
  await appendFile(report, row.join('\t') + '\n');
  console.log(damage > 0 ? 'PASS' : 'FAIL', ...row);
  if (!(damage > 0)) failures.push(JSON.stringify({ mode, id, mod, before, after }));
}

async function restart(page: Page, touch: boolean) {
  await press(page, '#pause-game', touch);
  await press(page, '#pause-restart', touch);
}

async function interrupted(page: Page, touch: boolean) {
  const first = await targetInfo(page);
  const { x, y } = first.point;
  if (touch) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await cdp.detach();
    await page.clock.fastForward(100);
    assert.equal((await targetInfo(page)).water, first.water, 'Cancelled tap fired');
    await page.touchscreen.tap(x, y);
  } else await page.mouse.click(x, y);
  await press(page, '#pause-game', touch);
  await press(page, '#resume-game', touch);
  await page.clock.fastForward(100);
  const resumed = await targetInfo(page);
  assert.equal(resumed.hp, first.hp, 'Paused tap hit the clerk');
  assert.equal(resumed.water, first.water, 'Paused tap spent water');
}

async function freshPress(page: Page, touch: boolean, held: boolean) {
  const previous = await page.evaluate(() => {
    const { game, streets } = (window as TestWindow).range;
    const point = { x: 0, z: 0 };
    streets.project({ x: game.player.x - 3, z: game.player.z }, point);
    return { x: point.x, y: point.z };
  });
  await page.mouse.move(previous.x, previous.y);
  await page.clock.fastForward(100);
  const before = await targetInfo(page);
  assert(before.aim.x < before.x, JSON.stringify(before));
  assert.equal(before.hit, 'street');
  const { x, y } = before.point;
  const cdp = touch ? await page.context().newCDPSession(page) : null;
  if (cdp) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    if (!held) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    if (!held) await page.mouse.up();
  }
  assert.equal((await targetInfo(page)).tick, before.tick);
  const early = await launch(page, before);
  if (held && cdp) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [previous] });
    await page.clock.fastForward(17);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  } else if (held) await page.mouse.up();
  await cdp?.detach();
  const after = await land(page, early, before.tick + 10);
  await record(`${touch ? 'touch' : 'mouse'}-${held ? 'fresh' : 'tap'}`, before, early, after);
  await page.clock.fastForward(100);
  assert.equal((await targetInfo(page)).water, early.water, 'Sticky firing after release');
}

async function edges(page: Page, touch: boolean) {
  for (const mod of ['M13', 'M14', 'standard'] as const) {
    const id = mod === 'standard' ? 'W01' : 'hammer';
    await prepare(page, id, mod, touch, false);
    if (mod === 'M14') await interrupted(page, touch);
    await freshPress(page, touch, false);
    await restart(page, touch);
    if (mod !== 'M14' && id !== 'W01') continue;
    await prepare(page, id, mod, touch, false);
    await freshPress(page, touch, true);
    await restart(page, touch);
  }
}

async function splashPreview(page: Page, touch: boolean) {
  await press(page, '[data-fitting=narrow]', touch);
  for (let i = 0; i < 20; i++) {
    const active = await page.evaluate(() => (window as TestWindow).range.game.splashes.length);
    if (active) break;
    await page.clock.fastForward(17);
  }
  await page.clock.fastForward(34);
  await pose(page, 'garage-splash', 'early');
  await page.clock.fastForward(67);
  await pose(page, 'garage-splash', 'landed');
  const mask = await page.evaluate(() => (window as TestWindow).range.streets.garageHits);
  assert.equal(mask, 2, 'Splashes must not light direct-hit checkmarks');
  const report = page.locator('#test-readout');
  for (const id of ['narrow', 'rotary'] as const) {
    if (id === 'rotary') await press(page, '[data-fitting=rotary]', touch);
    for (let frame = 0; frame < 24 && (await report.getAttribute('aria-busy')) === 'true'; frame++) {
      await page.clock.fastForward(100);
    }
    const reading = await report.innerText();
    console.log(id, reading);
    const count = id === 'narrow' ? 1 : 3;
    const reach = (7.6 * NOZZLES[id].reach).toFixed(1);
    assert(reading.startsWith(`${count}/3 targets · ${reach} tiles`), reading);
  }

  await press(page, '#open-equipment', touch);
  await press(page, '#equipment-dialog [data-group=fittings]', touch);
  await press(page, '#equipment-dialog [data-entry="nozzle:conductor"]', touch);
  await page.locator('.catalogue-stage:visible').scrollIntoViewIfNeeded();
  await pose(page, 'equipment-conductor', 'early');
  await page.locator('.catalogue-stage:visible').evaluate(async (node) => {
    await Promise.all(node.getAnimations({ subtree: true }).map((animation) => animation.finished));
  });
  await pose(page, 'equipment-conductor', 'landed');
  await page.keyboard.press('Escape');
}

async function sprayAt(page: Page, touch: boolean, point: { x: number; y: number }) {
  if (!touch) {
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    return () => page.mouse.up();
  }
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  return async () => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  };
}

async function splashState(page: Page) {
  return page.evaluate(() => {
    const { game, target, streets } = (window as TestWindow).range;
    const [, near, far] = game.enemies;
    return {
      tick: game.combatTick,
      closeHP: near.hp,
      closeWet: near.wet,
      beads: streets['water']['splashes'].mesh.count,
      bars: streets['actors']['bars']['bars'].count,
      hp: far.hp,
      wet: far.wet,
      primary: target.hp,
      travel: game.splashes.at(-1)?.travel,
      water: game.player.water,
    };
  });
}

async function needleState(page: Page) {
  return page.evaluate(() => {
    const { game, streets, target } = (window as TestWindow).range;
    const water = streets['water'];
    let remaining = 0;
    for (const shot of game.player.rounds ?? []) {
      remaining = Math.max(remaining, (shot.range - shot.travel) / shot.speed);
    }
    return {
      hp: target.hp,
      wet: target.wet,
      drops: water['droplets'].mesh.count,
      rings: water['ripples'].mesh.count,
      beads: water['splashes'].mesh.count,
      jets: water['jets'].mesh.geometry.instanceCount,
      rounds: water['bullets'].count,
      remaining,
      spent: game.liters,
    };
  });
}

async function emptyLane(page: Page, touch: boolean, gau: boolean) {
  const point = await page.evaluate(() => {
    const { game, streets } = (window as TestWindow).range;
    const screen = { x: 0, z: 0 };
    streets.project({ x: game.player.x - (window.innerWidth > 700 ? 8 : 4), z: game.player.z }, screen);
    return { x: screen.x, y: screen.z };
  });
  const before = await needleState(page);
  const stop = await sprayAt(page, touch, point);
  const name = gau ? 'gau-miss' : 'needle-miss';
  for (let frame = 0; frame < 8; frame++) await page.clock.fastForward(100);
  const held = await needleState(page);
  await pose(page, name, 'early');
  await stop();
  const limit = gau ? Math.ceil(held.remaining * 10) + 1 : 4;
  let ended = held;
  for (let frame = 0; frame < limit && (ended.jets || ended.rounds); frame++) {
    await page.clock.fastForward(100);
    ended = await needleState(page);
    assert.equal(ended.drops + ended.rings + ended.beads, 0, 'Spray during free flight or expiry');
  }
  await pose(page, name, 'landed');
  console.log(name, { held, ended });
  assert(held.spent > before.spent && (gau ? held.rounds : held.jets) > 0);
  assert.equal(ended.hp, before.hp);
  assert.equal(held.drops + held.rings + held.beads, 0);
  assert.equal(ended.drops + ended.rings + ended.beads + ended.jets + ended.rounds, 0);
}

async function releaseTargets(page: Page) {
  // Fixed Polygon steering bypasses normal movement, including the wetness countdown.
  await page.evaluate(() => {
    const { game } = (window as TestWindow).range;
    for (const enemy of game['fight'].enemies) delete enemy.fixture;
  });
}

async function needleCheck(page: Page, touch: boolean) {
  await prepare(page, 'narrow', 'standard', touch, false);
  await emptyLane(page, touch, false);
  await aim(page, touch);
  const before = await targetInfo(page);
  const stop = await sprayAt(page, touch, before.point);
  let first = await needleState(page);
  for (let frame = 0; frame < 12 && first.hp === before.hp; frame++) {
    await page.clock.fastForward(17);
    first = await needleState(page);
  }

  await pose(page, 'needle-contact', 'early');
  assert(first.hp < before.hp && first.wet > 0);
  assert.equal(first.drops, touch ? 0 : 2);

  for (let frame = 0; frame < 3; frame++) await page.clock.fastForward(100);
  const held = await needleState(page);
  await pose(page, 'needle-contact', 'landed');
  await stop();
  assert(held.hp < first.hp && held.hp > 0 && held.jets > 0);
  assert.equal(held.drops + held.rings, 0);

  await releaseTargets(page);
  for (let frame = 0; frame < 6; frame++) await page.clock.fastForward(100);
  const ended = await needleState(page);
  await pose(page, 'needle-release', 'landed');
  console.log('Needle contact', { first, held, ended });
  assert.equal(ended.jets + ended.drops + ended.rings + ended.beads, 0);
  assert.equal(ended.wet, 0);
  await restart(page, touch);
  await prepare(page, 'hammer', 'gau', touch, false);
  await emptyLane(page, touch, true);
  await restart(page, touch);
}

async function splashCheck(browser: Browser, url: string, touch: boolean) {
  const page = await open(browser, url, touch);
  await splashPreview(page, touch);
  await press(page, '#start-run', touch);
  await needleCheck(page, touch);
  await prepare(page, 'wide', 'standard', touch, false);
  const empty = await page.evaluate(() => {
    const { game, streets, target } = (window as TestWindow).range;
    const screen = { x: 0, z: 0 };
    streets.project({ x: game.player.x - 3, z: game.player.z }, screen);
    for (const [kind, dx, dz] of [
      ['courier', 0, 2.6],
      ['inspector', -1.9, 6.4],
    ] as const) {
      const position = { x: target.x + dx, z: target.z + dz };
      game['fight']['spawn'](kind, position);
      Object.assign(game.enemies.at(-1)!, { fixture: { controller: 'fixed', position } });
    }
    return { x: screen.x, y: screen.z };
  });
  const state = () => splashState(page);
  const before = await state();
  const stop = await sprayAt(page, touch, empty);
  for (let i = 0; i < 4; i++) await page.clock.fastForward(100);
  const clear = await state();
  assert(clear.water < before.water && clear.primary === before.primary && clear.travel === undefined);
  await pose(page, 'empty', 'early');
  await stop();
  await page.clock.fastForward(100);
  await pose(page, 'empty', 'landed');

  await aim(page, touch);
  const release = await sprayAt(page, touch, (await targetInfo(page)).point);
  let flight = await state();
  for (let frame = 0; frame < 18 && flight.travel === undefined; frame++) {
    await page.clock.fastForward(17);
    flight = await state();
  }
  assert(flight.primary < before.primary && flight.travel !== undefined);
  await page.clock.fastForward(100);
  await release();
  await press(page, '#swap-nozzle', touch);
  const crossing = await state();
  assert(crossing.travel && crossing.travel > flight.travel && crossing.wet === 0);
  assert(crossing.beads > 0 && crossing.closeWet > 0);
  await pose(page, 'splash', 'early');

  await page.clock.fastForward(100);
  await page.clock.fastForward(100);
  await page.clock.fastForward(67);
  const soaked = await state();
  await pose(page, 'splash', 'landed');
  assert(soaked.wet > 0 && soaked.hp === before.hp, JSON.stringify({ before, soaked }));
  assert.equal(soaked.closeHP, before.closeHP);
  assert.equal(soaked.travel, undefined, 'Droplet still airborne after landing');
  assert.equal(soaked.beads, 0, 'No pinned droplets after impact');
  assert.equal(soaked.bars, 3, 'Full-health wet bots must show their health too');

  await releaseTargets(page);
  const end = await sprayAt(page, touch, (await targetInfo(page)).point);
  await page.clock.fastForward(100);
  await end();
  const shock = await state();
  await pose(page, 'conductor', 'landed');
  console.log({ touch, before, clear, crossing, soaked, shock });
  assert.equal(soaked.closeHP - shock.closeHP, 12, 'Close-range shock on a splashed neighbor');
  assert.equal(soaked.hp - shock.hp, 6, 'The second hop reaches a distant soaked bot');

  for (let frame = 0; frame < 7; frame++) await page.clock.fastForward(100);
  const dry = await state();
  await pose(page, 'dried', 'landed');
  assert.equal(dry.beads + dry.wet + dry.closeWet, 0, 'The wet feedback must expire');
  await page.close();
}

async function campaign(browser: Browser, url: string, touch: boolean) {
  const page = await open(browser, url, touch);
  await garage(page, touch);
  await press(page, '#start-run', touch);
  await edges(page, touch);
  for (const id of CASUAL_NOZZLE_ORDER) {
    if (touch && id !== 'rotary' && id !== 'wide') continue;
    for (const mod of mods) {
      if (compatible(id, mod) !== mod) continue;
      if (touch && mod !== 'standard' && mod !== 'quad' && mod !== 'octo') continue;
      await prepare(page, id, mod, touch, false);
      await fire(page, id, mod, touch ? 'touch' : 'mouse');
      if (touch && id === 'wide') {
        assert((await targetInfo(page)).wet > 0);
        await press(page, '#swap-nozzle', true);
        await fire(page, 'conductor', 'standard', 'touch');
      }
      await restart(page, touch);
    }
  }
  if (!touch) {
    await prepare(page, 'narrow', 'M03', false, true);
    await fire(page, 'narrow', 'M03', 'dry');
    await restart(page, false);
    await prepare(page, 'W01', 'standard', false, true);
    await fire(page, 'W01', 'standard', 'dry');
  }
  await page.close();
}

async function polygon(browser: Browser, url: string, reduced: boolean) {
  const page = await open(browser, url, false, reduced);
  await press(page, '#polygon', false);
  await page.clock.fastForward(100);
  for (let attempt = 0; attempt < 4; attempt++) {
    const ready = await page.evaluate(() => {
      const { game } = (window as TestWindow).range;
      return game.trial && game.combatTick > 0 && game.enemies.length === 12;
    });
    if (ready) break;
    await page.clock.fastForward(100);
  }
  for (const id of NOZZLE_ORDER) {
    if (isCasualNozzle(id) || (reduced && id !== 'W10')) continue;
    await page.locator(`.poly-weapon[data-nozzle="${id}"]`).click();
    await page.clock.fastForward(50);
    const current = await page.evaluate(() => {
      const range = (window as TestWindow).range;
      range.target = range.game.enemies.find((unit) => unit.fixture?.id === 'front')!;
      return { nozzle: range.game.player.nozzle, hasTarget: !!range.target };
    });
    assert.equal(current.nozzle, id);
    assert(current.hasTarget, `Missing front target for ${id}`);
    await fire(page, id, 'standard', reduced ? 'polygon-reduced' : 'polygon');
    await press(page, '#polygon-reset', false);
    await press(page, '#polygon-run', false);
    await page.clock.fastForward(50);
  }
  await page.close();
}

const server = await createServer({
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
  logLevel: 'silent',
});
await server.listen();
try {
  const address = server.httpServer!.address();
  assert(address && typeof address === 'object');
  const url = `http://127.0.0.1:${address.port}/`;
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
    args: ['--enable-unsafe-swiftshader'],
  });
  try {
    if (process.argv.includes('--splash')) {
      await splashCheck(browser, url, false);
      await splashCheck(browser, url, true);
    } else {
      await writeFile(
        report,
        'input\tnozzle\tmutator\trange\thpBefore\thpLaunch\thpAfter\tdamage\tticks\n',
      );
      await polygon(browser, url, false);
      await polygon(browser, url, true);
      await campaign(browser, url, true);
      await campaign(browser, url, false);
    }
  } finally {
    await browser.close();
    console.log('Browser errors:', errors);
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(failures, []);
} finally {
  await server.close();
}
