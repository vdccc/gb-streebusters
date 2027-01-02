import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, type Browser, type Page } from 'playwright-core';
import { createServer, preview } from 'vite';
import type { Game } from '../src/game';
import { NOZZLE_ORDER } from '../src/nozzles';
import type { Streets } from '../src/view';

const desktop = { width: 1280, height: 720 };
const compact = { width: 800, height: 500 };
const phone = { width: 390, height: 844 };
const landscape = { width: 844, height: 390 };
const screenshots = process.env.QA_SCREENSHOTS || '/tmp/polygon-simplify';

type TestWindow = {
  range: { game: Game; streets: Streets };
  __polyGame?: Game;
};

async function capture(page: Page, name: string) {
  await page.screenshot({ path: `${screenshots}/${name}.png` });
}

async function openPage(
  browser: Browser,
  url: string,
  options: {
    viewport: { width: number; height: number };
    hasTouch?: boolean;
    isMobile?: boolean;
    locale?: string;
  },
) {
  const page = await browser.newPage(options);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.setDefaultTimeout(12_000);
  const exposeRange = async (route: Parameters<Parameters<typeof page.route>[1]>[0]) => {
    const response = await route.fetch();
    const source = await response.text();
    const body = source.replace(
      /function startStreet\([^)]*\)\s*\{/,
      '$&window.range = { get game() { return game ?? practice.game; }, streets };',
    );
    assert.notEqual(body, source);
    await route.fulfill({ response, body });
  };
  await page.route('**/src/main.ts', exposeRange);
  await page.route('**/assets/index-*.js', exposeRange);
  await page.goto(url);
  await page.locator('#street[data-camera=attract]').waitFor();
  return { page, errors };
}

async function controlsFit(page: Page) {
  const selectors = [
    '#polygon-exit',
    '#polygon-run',
    '#polygon-step',
    '#polygon-speed',
    '#polygon-reset',
    '.poly-clock',
    '#polygon-weapons-toggle',
    '#polygon-stats-toggle',
  ];
  for (const selector of selectors) {
    const element = page.locator(selector);
    if (!(await element.isVisible())) continue;
    const rect = await element.boundingBox();
    const viewport = page.viewportSize()!;
    assert(rect && rect.x >= -1 && rect.y >= -1, `${selector} missing or clipped`);
    assert(rect.x + rect.width <= viewport.width + 1, `${selector} exceeds viewport width`);
    assert(rect.y + rect.height <= viewport.height + 1, `${selector} exceeds viewport height`);
  }
  for (const id of ['#polygon-setup', '#polygon-report']) {
    const panel = page.locator(id);
    if (!(await panel.isVisible())) continue;
    const rect = await panel.boundingBox();
    const viewport = page.viewportSize()!;
    assert(rect && rect.x >= -1 && rect.y >= -1, `${id} missing or clipped`);
    assert(rect.x + rect.width <= viewport.width + 1, `${id} exceeds viewport width`);
    assert(rect.y + rect.height <= viewport.height + 1, `${id} exceeds viewport height`);
    const overflow = await panel.evaluate((element) => ({
      width: element.scrollWidth,
      client: element.clientWidth,
    }));
    assert(
      overflow.width <= overflow.client + 1,
      `${id} horizontal overflow ${overflow.width} > ${overflow.client}`,
    );
  }
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const bar = await page.locator('.poly-bar').boundingBox();
  assert(bar && bar.x >= 0 && bar.y >= 0, 'Top bar must stay inside the viewport');
}

async function tick(page: Page) {
  const title = await page.locator('.poly-clock').getAttribute('title');
  assert(title);
  return parseInt(title, 10);
}

async function reach(page: Page, target: number) {
  await page.waitForFunction(
    (minimum) => parseInt(document.querySelector<HTMLElement>('.poly-clock')!.title, 10) >= minimum,
    target,
  );
}

async function numberStat(page: Page, key: string) {
  const text = (await page.locator(`[data-stat="${key}"]`).textContent()) ?? '';
  return Number(text.replace(',', '.').replace(/[^\d.-]/g, ''));
}

async function info(page: Page) {
  return page.evaluate(() => {
    const { game } = (window as unknown as TestWindow).range;
    const front = game.enemies.find((unit) => unit.fixture?.id === 'front');
    return {
      tick: game.combatTick,
      x: game.player.x,
      z: game.player.z,
      hp: game.player.hp,
      water: game.player.water,
      nozzle: game.player.nozzle,
      mutator: game.player.mutator,
      enemies: game.enemies.length,
      ids: game.enemies.map((unit) => unit.id),
      fixtures: game.enemies.map((unit) => unit.fixture?.id).filter(Boolean),
      front: front
        ? {
            id: front.id,
            x: front.x,
            z: front.z,
            hp: front.hp,
            capacity: front.capacity,
            wet: front.wet,
            corrosion: front.corrosion ?? 0,
            stun: front.stun ?? 0,
          }
        : null,
      damageRule: (game.rules.nozzle as Record<string, { damage?: number }>).narrow?.damage ?? null,
      tripleRule: (game.rules.nozzle as Record<string, { damage?: number }>).triple?.damage ?? null,
      hammerRule: (game.rules.nozzle as Record<string, { damage?: number }>).hammer?.damage ?? null,
    };
  });
}

async function sameGame(page: Page) {
  return page.evaluate(
    () => (window as unknown as TestWindow).range.game === (window as unknown as TestWindow).__polyGame,
  );
}

async function projectFront(page: Page) {
  return page.evaluate(() => {
    const { game, streets } = (window as unknown as TestWindow).range;
    const target = game.enemies.find((unit) => unit.fixture?.id === 'front');
    if (!target) return null;
    const screen = { x: 0, z: 0 };
    streets.project(target, screen);
    return {
      x: screen.x,
      y: screen.z,
      hit: document.elementFromPoint(screen.x, screen.z)?.id ?? '',
    };
  });
}

async function aimAndKillFront(page: Page) {
  let point = await projectFront(page);
  assert(point, 'Missing front dummy');
  for (let frame = 0; frame < 10; frame++) {
    await page.mouse.move(point.x, point.y);
    await page.waitForTimeout(80);
    const next = await projectFront(page);
    assert(next);
    const stable = Math.hypot(next.x - point.x, next.y - point.y) < 1.5;
    point = next;
    if (frame >= 2 && stable) break;
  }
  assert.equal(point.hit, 'street');
  await page.mouse.move(point.x, point.y);
  await page.waitForTimeout(120);
  await page.mouse.down();
  try {
    await page.waitForFunction(
      () => Number(document.querySelector<HTMLElement>('[data-stat="kills"]')?.textContent ?? 0) >= 1,
    );
  } finally {
    await page.mouse.up();
  }
  await page.waitForFunction(
    () => {
      const { game } = (window as unknown as TestWindow).range;
      const front = game.enemies.find((unit) => unit.fixture?.id === 'front');
      return (
        Number(document.querySelector<HTMLElement>('[data-stat="respawns"]')?.textContent ?? 0) >= 1 &&
        game.enemies.length === 12 &&
        !!front &&
        front.hp === front.capacity
      );
    },
    undefined,
    { timeout: 12_000 },
  );
}

async function desktopFlow(page: Page) {
  const before = await page.evaluate(() => ({ ...localStorage }));
  await page.locator('#polygon').click();
  await page.locator('#polygon-ui').waitFor();
  await reach(page, 1);
  assert(await page.locator('#polygon-setup').isVisible(), 'Weapon panel must be visible on desktop');
  assert(await page.locator('#polygon-report').isVisible(), 'Stats panel must be visible on desktop');
  await controlsFit(page);
  const weaponIds = await page
    .locator('#polygon-setup [data-nozzle]')
    .evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.nozzle));
  assert.deepEqual(weaponIds, [...NOZZLE_ORDER]);
  const stacked = await page.evaluate(() => {
    const grid = document.querySelector('.poly-weapons')!.getBoundingClientRect();
    const tweaks = document.querySelector('.poly-tweaks')!.getBoundingClientRect();
    const mod = document.querySelector('.poly-mod')!.getBoundingClientRect();
    const left = document.querySelector('#polygon-setup')!.getBoundingClientRect();
    const right = document.querySelector('#polygon-report')!.getBoundingClientRect();
    return {
      tweaksBelow: tweaks.top >= grid.bottom && tweaks.top >= mod.bottom,
      columns: left.right < right.left,
    };
  });
  assert(stacked.tweaksBelow, 'Weapon tweaks must sit below the weapon selector');
  assert(stacked.columns, 'Left and right panels must not overlap');
  await capture(page, 'desktop');

  // Walk manually with the keyboard; dummies stay put without homing.
  const walkStart = await info(page);
  await page.locator('#street').focus();
  await page.keyboard.down('KeyD');
  await page.waitForFunction(
    (x) => (window as unknown as TestWindow).range.game.player.x > x + 0.25,
    walkStart.x,
  );
  await page.keyboard.up('KeyD');
  await page.waitForTimeout(120);
  const walked = await info(page);
  assert(walked.x > walkStart.x + 0.25, 'Manual movement must move the mech');
  assert(walked.tick > walkStart.tick, 'Arena clock must keep running');
  for (const id of walked.fixtures) {
    const start = await page.evaluate((fixture) => {
      const { game } = (window as unknown as TestWindow).range;
      const unit = game.enemies.find((u) => u.fixture?.id === fixture);
      return unit ? { x: unit.x, z: unit.z } : null;
    }, id);
    const seat = await page.evaluate((fixture) => {
      const { game } = (window as unknown as TestWindow).range;
      const unit = game.enemies.find((u) => u.fixture?.id === fixture);
      return unit?.fixture?.position ?? null;
    }, id);
    assert(start && seat, `Missing dummy ${id}`);
    assert(
      Math.hypot(start.x - seat.x, start.z - seat.z) < 0.02,
      `Dummy ${id} moved without weapon forces`,
    );
  }

  // Switch weapons and tune live without resetting the simulation.
  await page.evaluate(() => {
    (window as unknown as TestWindow).__polyGame = (window as unknown as TestWindow).range.game;
  });
  const beforeSwitch = await info(page);
  await page.locator('.poly-weapon[data-nozzle="triple"]').click();
  await page.waitForFunction(
    () => (window as unknown as TestWindow).range.game.player.nozzle === 'triple',
  );
  const switched = await info(page);
  assert(await sameGame(page), 'Switching weapons must keep the same game session');
  assert(switched.tick >= beforeSwitch.tick, 'Switching weapons must not rewind the clock');
  assert.equal(switched.x, beforeSwitch.x, 'Switching weapons must not move the mech');
  assert.equal(switched.z, beforeSwitch.z, 'Switching weapons must not move the mech');
  assert.deepEqual(switched.ids, beforeSwitch.ids, 'Switching weapons must not reset enemies');
  await page.locator('#polygon-mod').selectOption('M04');
  await page.waitForFunction(
    () => (window as unknown as TestWindow).range.game.player.mutator === 'M04',
  );
  assert(await sameGame(page), 'Switching mutators must keep the same game session');
  await page.locator('#polygon-mod').selectOption('standard');
  await page.waitForFunction(
    () => (window as unknown as TestWindow).range.game.player.mutator === 'standard',
  );
  const damageInput = page.locator('[data-rule="nozzle.triple.damage"]');
  await damageInput.scrollIntoViewIfNeeded();
  await damageInput.fill('2.5');
  await damageInput.press('Tab');
  await page.waitForFunction(
    () => (window as unknown as TestWindow).range.game.rules.nozzle.triple.damage === 2.5,
  );
  const tweaked = await info(page);
  assert(await sameGame(page), 'Live tweaking must keep the same game session');
  assert(tweaked.tripleRule === 2.5);
  assert(tweaked.tick > switched.tick, 'Live tweaking must not pause or reset the run');
  assert.equal(tweaked.x, switched.x, 'Live tweaking must not move the mech');
  await capture(page, 'desktop-tweaked');

  // Kill a dummy, see it respawn, and watch stats accumulate.
  await aimAndKillFront(page);
  assert(await sameGame(page), 'Killing and respawning must not restart the session');
  const respawned = await info(page);
  assert.equal(respawned.enemies, 12);
  assert(respawned.front && respawned.front.hp === respawned.front.capacity);
  assert.equal(respawned.front?.wet, 0);
  assert.equal(respawned.front?.corrosion, 0);
  assert.equal(respawned.front?.stun, 0);
  assert((await numberStat(page, 'damage')) > 0, 'Damage stat must update');
  assert((await numberStat(page, 'hits')) > 0, 'Hits stat must update');
  assert((await numberStat(page, 'kills')) >= 1, 'Kills stat must update');
  assert((await numberStat(page, 'respawns')) >= 1, 'Respawns stat must update');
  assert((await numberStat(page, 'waterSpent')) > 0, 'Water spent must update');
  const damageBeforeSwitch = await numberStat(page, 'damage');
  await capture(page, 'desktop-respawn');

  // Changing weapons after combat keeps cumulative statistics.
  await page.locator('.poly-weapon[data-nozzle="wide"]').click();
  await page.waitForFunction(
    () => (window as unknown as TestWindow).range.game.player.nozzle === 'wide',
  );
  assert(await sameGame(page));
  assert((await numberStat(page, 'damage')) >= damageBeforeSwitch);

  // Clear stats leaves the simulation and its clock untouched.
  const clearTick = await tick(page);
  await page.locator('#polygon-clear-stats').click();
  assert.equal(await numberStat(page, 'damage'), 0);
  assert.equal(await numberStat(page, 'kills'), 0);
  assert.equal(await numberStat(page, 'respawns'), 0);
  assert.equal(await numberStat(page, 'waterSpent'), 0);
  await page.waitForFunction(
    (previous) => parseInt(document.querySelector('.poly-clock')!.getAttribute('title')!, 10) > previous,
    clearTick,
  );
  assert(await sameGame(page), 'Clear stats must not reset the session');
  assert.equal((await info(page)).enemies, 12);

  // Pause, single-step and resume.
  await page.locator('#polygon-run').click();
  await page.waitForTimeout(140);
  const frozen = await tick(page);
  await page.waitForTimeout(140);
  assert.equal(await tick(page), frozen, 'Paused clock must stay frozen');
  await page.locator('#polygon-step').click();
  assert.equal(await tick(page), frozen + 1, 'Step advances exactly one tick');
  await page.locator('#polygon-run').click();
  await reach(page, frozen + 2);

  // Reset returns the arena to tick zero while keeping weapon and tweak choices.
  await page.locator('#polygon-reset').click();
  await page.waitForFunction(() => {
    const { game } = (window as unknown as TestWindow).range;
    return game.combatTick === 0 && game.enemies.length === 12;
  });
  const reset = await info(page);
  assert.equal(reset.x, 0.5);
  assert.equal(reset.z, 0.5);
  assert.equal(reset.nozzle, 'wide');
  assert.equal(reset.tripleRule, 2.5);
  assert.equal(await numberStat(page, 'damage'), 0);
  await page.waitForTimeout(140);
  assert.equal(await tick(page), 0, 'Reset leaves the arena paused until resumed');
  await capture(page, 'desktop-reset');

  await page.locator('#polygon-exit').click();
  await page.locator('#street[data-camera=attract]').waitFor();
  assert.deepEqual(await page.evaluate(() => ({ ...localStorage })), before);
}

async function mobileFlow(page: Page) {
  await page.locator('#polygon').click();
  await page.locator('#polygon-ui').waitFor();
  await reach(page, 1);
  assert(await page.locator('#polygon-setup').isHidden(), 'Compact panels start closed');
  assert(await page.locator('#polygon-report').isHidden(), 'Compact panels start closed');
  await controlsFit(page);
  await capture(page, 'phone-start');

  await page.locator('#polygon-weapons-toggle').tap();
  await page.locator('#polygon-setup').waitFor({ state: 'visible' });
  assert(await page.locator('#polygon-report').isHidden());
  await controlsFit(page);
  await capture(page, 'phone-weapons');
  await page.evaluate(() => {
    (window as unknown as TestWindow).__polyGame = (window as unknown as TestWindow).range.game;
  });
  const before = await info(page);
  await page.locator('.poly-weapon[data-nozzle="hammer"]').tap();
  await page.waitForFunction(
    () => (window as unknown as TestWindow).range.game.player.nozzle === 'hammer',
  );
  assert(await sameGame(page), 'Mobile weapon switch must not restart the run');
  const switched = await info(page);
  assert(switched.tick >= before.tick);
  assert.equal(switched.x, before.x);
  const hammerDamage = page.locator('[data-rule="nozzle.hammer.damage"]');
  await hammerDamage.scrollIntoViewIfNeeded();
  await hammerDamage.fill('2');
  await hammerDamage.press('Tab');
  await page.waitForFunction(
    () => (window as unknown as TestWindow).range.game.rules.nozzle.hammer.damage === 2,
  );
  assert(await sameGame(page), 'Mobile live tweak must not restart the run');
  await capture(page, 'phone-tweaks');
  await page.locator('#polygon-weapons-toggle').tap();
  assert(await page.locator('#polygon-setup').isHidden());

  await page.locator('#polygon-stats-toggle').tap();
  await page.locator('#polygon-report').waitFor({ state: 'visible' });
  await controlsFit(page);
  await capture(page, 'phone-stats');
  await page.locator('#polygon-stats-toggle').tap();
  assert(await page.locator('#polygon-report').isHidden());

  // Touch rig: left stick moves, right touch sprays.
  await page.locator('#hud .touch-rig').waitFor({ state: 'visible' });
  const touchStart = await info(page);
  const cdp = await page.context().newCDPSession(page);
  const move = { id: 1, x: 60, y: 780 };
  const fire = { id: 2, x: 235, y: 354 };
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [move, fire] });
  move.x += 34;
  fire.x += 24;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [move, fire] });
  await page.waitForFunction((start) => {
    const { game } = (window as unknown as TestWindow).range;
    return game.player.x > start.x + 0.15 && game.combatTick > start.tick + 4;
  }, touchStart);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  const touchEnd = await info(page);
  assert(touchEnd.water < touchStart.water, 'Touch aim should spray water');
  await capture(page, 'phone-touch');

  await page.setViewportSize(landscape);
  await page.waitForTimeout(200);
  assert(await page.locator('#polygon-setup').isHidden());
  await controlsFit(page);
  await capture(page, 'landscape');
  await page.locator('#polygon-weapons-toggle').tap();
  await page.locator('#polygon-setup').waitFor({ state: 'visible' });
  await controlsFit(page);
  await capture(page, 'landscape-weapons');
  await page.locator('#polygon-weapons-toggle').tap();
  await page.locator('#polygon-stats-toggle').tap();
  await page.locator('#polygon-report').waitFor({ state: 'visible' });
  await controlsFit(page);
  await capture(page, 'landscape-stats');
  await page.locator('#polygon-stats-toggle').tap();
  await page.locator('#polygon-exit').tap();
  await page.locator('#street[data-camera=attract]').waitFor();
}

async function compactFlow(page: Page) {
  await page.locator('#polygon').click();
  await page.locator('#polygon-ui').waitFor();
  await reach(page, 1);
  assert(await page.locator('#polygon-setup').isHidden());
  await page.locator('#polygon-weapons-toggle').click();
  await page.locator('#polygon-setup').waitFor({ state: 'visible' });
  await controlsFit(page);
  await capture(page, 'compact-weapons');
}

async function performanceProbe(browser: Browser, url: string) {
  const page = await browser.newPage({ viewport: compact });
  try {
    await page.route('**/src/main.ts', (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        body: `import { benchmark } from '/scripts/qa-polygon-scene.ts'; window.results = benchmark();`,
      }),
    );
    await page.goto(url);
    const report = await page.evaluate<{ runs: { geometries: number; textures: number }[] }>(
      'window.results',
    );
    assert(report);
    const warm = report.runs[1];
    for (const run of report.runs.slice(2)) {
      assert.equal(run.geometries, warm.geometries);
      assert.equal(run.textures, warm.textures);
    }
  } finally {
    await page.close();
  }
}

await mkdir(screenshots, { recursive: true });
const executable = process.env.CHROMIUM_PATH || '/usr/bin/chromium';
const browser = await chromium.launch({
  executablePath: executable,
  args: ['--enable-unsafe-swiftshader'],
});
try {
  const dev = await createServer({
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    logLevel: 'silent',
  });
  await dev.listen();
  const server = process.env.QA_DEV
    ? dev
    : await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' });
  try {
    const url = server.resolvedUrls!.local[0];
    const desktopRun = await openPage(browser, url, { viewport: desktop, locale: 'en-US' });
    await desktopFlow(desktopRun.page);
    assert.deepEqual(desktopRun.errors, []);
    await desktopRun.page.close();

    const compactRun = await openPage(browser, url, { viewport: compact, locale: 'en-US' });
    await compactFlow(compactRun.page);
    await compactRun.page.close();

    const phoneRun = await openPage(browser, url + '?lang=ru', {
      viewport: phone,
      hasTouch: true,
      isMobile: true,
      locale: 'ru-RU',
    });
    await mobileFlow(phoneRun.page);
    assert.deepEqual(phoneRun.errors, []);
    await phoneRun.page.close();

    await performanceProbe(browser, dev.resolvedUrls!.local[0]);
    console.log(`PASS Polygon desktop, compact, phone, landscape. Captures: ${screenshots}`);
  } finally {
    if (server !== dev) await server.close();
    await dev.close();
  }
} finally {
  await browser.close();
}
