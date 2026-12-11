import { ISLAND_RADIUS } from '../src/island';
import assert from 'node:assert/strict';
import { chromium, type Browser, type Page } from 'playwright-core';
import { createServer, preview } from 'vite';
import { UPGRADES } from '../src/content';
import { type CampaignDrive, upgradePriority } from './qa-drive';

const viewport = { width: 800, height: 500 };
const timeout = 5_000;

async function checkText(page: Page, selector: string, text: string) {
  await page
    .locator(selector)
    .and(page.getByText(text, { exact: true }))
    .waitFor();
}

async function checkPlacement(page: Page) {
  await page.keyboard.press('3');
  // Center of the first paving tile east of the main crossroads in this viewport.
  const tile = { x: 452, y: 258 };
  await page.mouse.move(tile.x, tile.y);
  await page.locator('#build-tools[data-placement="ready"]').waitFor();
  await page.mouse.click(tile.x, tile.y);
  await checkText(page, '#civic-points', '18');
}

async function walkToTap(page: Page) {
  await page.keyboard.down('a');
  await checkText(page, '#interaction-label', 'Ask a Clanker');
  await page.keyboard.up('a');

  await page.keyboard.press('e');
  await page.locator('#helper').waitFor();
  await page.getByRole('button', { name: 'Why is my water gone?' }).click();
  await page.locator('#answer').filter({ hasText: 'Stop spraying beside an active blue tap' }).waitFor();
  await page.getByRole('button', { name: 'Back to the street' }).click();
  await page.locator('#helper').waitFor({ state: 'hidden' });

  // Stop on the first rendered in-range frame. Sending key-up after a separate
  // Playwright wait can let inertia-free walking overshoot under software WebGL.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const panel = document.getElementById('interaction')!;
        const label = document.getElementById('interaction-label')!;
        const codes = ['KeyA', 'KeyW'];
        const stop = () => {
          observer.disconnect();
          clearTimeout(timer);
          for (const code of codes) window.dispatchEvent(new KeyboardEvent('keyup', { code }));
        };
        const observer = new MutationObserver(() => {
          if (!panel.hidden && label.textContent === 'Tank full') {
            stop();
            resolve();
          }
        });
        const timer = setTimeout(() => {
          stop();
          reject(new Error('Could not reach the west tap'));
        }, 7_000);
        observer.observe(panel, { attributes: true, childList: true, subtree: true });
        for (const code of codes)
          document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
      }),
  );
}

async function checkHose(page: Page) {
  await page.getByRole('button', { name: 'End prep' }).click();
  await checkText(page, '#phase-name', 'Defense');
  await page.locator('#build-tools').waitFor({ state: 'hidden' });
  await page.mouse.move(405, 190);
  await page.mouse.down();
  const pressure = page.locator('#hud .pump-dial[data-pressure="hose"]');
  await pressure.waitFor();
  assert.equal(
    await pressure
      .locator('.pump-crank-handle')
      .evaluate((node) => getComputedStyle(node).animationName),
    'none',
    'reduced motion should show pressure without cranking',
  );
  assert.equal(
    await pressure.locator('.pump-unit').evaluate((node) => getComputedStyle(node).animationName),
    'none',
    'reduced motion should also suppress the whole dial kick',
  );
  await page.waitForFunction(
    () => document.querySelector<HTMLProgressElement>('#water-meter')!.value <= 95,
  );
  await page.mouse.up();
  await page.locator('#hud .pump-dial[data-pressure="idle"]').waitFor();

  // No key or button is pressed; stopping the spray within range refills the tank.
  await page.waitForFunction(
    () => document.querySelector<HTMLProgressElement>('#water-meter')!.value === 100,
  );
}

async function checkFreshShift(page: Page) {
  await checkText(page, '#phase-name', 'Preparation');
  await checkText(page, '#wave-number', 'Wave 1');
  await checkText(page, '#civic-points', '36');
  await page.waitForFunction(() =>
    ['#water-meter', '#health-meter'].every((selector) => {
      const meter = document.querySelector<HTMLProgressElement>(selector)!;
      return meter.value === 100 && meter.max === 100;
    }),
  );
}

async function smoke(page: Page, url: string) {
  await page.goto(url);
  const borough = page.locator('#start-bonglandia');
  await borough.waitFor();
  assert(await borough.isDisabled(), 'Bonglandia should be locked on a fresh profile');
  const controls = page.locator('.controls');
  assert.equal(await controls.getAttribute('open'), null);
  const controlToggle = page.getByText('Field controls', { exact: true });
  await controlToggle.focus();
  await page.keyboard.press('Enter');
  await controls.getByText('Interact', { exact: true }).waitFor();
  await page.keyboard.press('Enter');
  await controls.getByText('Interact', { exact: true }).waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('heading', { name: 'Settings', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Back to dispatch' }).click();
  const start = page.getByRole('button', { name: /Short shift/ });
  await start.click();
  await checkText(page, '#phase-name', 'Preparation');
  await checkText(page, '#civic-points', '36');
  await checkPlacement(page);
  console.log('PASS browser: boot and pointer placement');

  await walkToTap(page);
  await checkHose(page);
  console.log('PASS browser: movement, Clanker, hose, and refill');

  await page.keyboard.press('Escape');
  await page.getByRole('heading', { name: 'Shift paused' }).waitFor();
  await page.getByRole('button', { name: 'Restart', exact: true }).click();
  await checkFreshShift(page);
  await page.keyboard.down('Shift');
  try {
    await page.locator('#hud .pump-dial[data-jet="thrust"][data-pressure="jet"]').waitFor();
    await page.waitForFunction(
      () => document.querySelector<HTMLProgressElement>('#water-meter')!.value <= 87,
    );
  } finally {
    await page.keyboard.up('Shift');
  }
  await page.locator('#hud .pump-dial[data-jet="coast"][data-pressure="idle"]').waitFor();
  console.log('PASS browser: pause, restart, Shift thrust drains water and release coasts');
}

async function checkTouchPlay(browser: Browser, url: string) {
  const page = await browser.newPage({
    viewport: { width: 360, height: 740 },
    hasTouch: true,
    isMobile: true,
  });
  page.setDefaultTimeout(9000);
  const session = await page.context().newCDPSession(page);
  type Contact = { id: number; x: number; y: number };
  const contacts = new Map<number, Contact>();
  const send = async (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel') =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints: [...contacts.values()] });
  const down = async (id: number, x: number, y: number) => {
    contacts.set(id, { id, x: Math.round(x), y: Math.round(y) });
    await send('touchStart');
  };
  const up = async (id: number) => {
    contacts.delete(id);
    await send('touchEnd');
  };
  const box = async (selector: string) => {
    const rect = await page.locator(selector).boundingBox();
    assert(rect, `Missing ${selector}`);
    return rect;
  };
  const hold = async (selector: string, id: number) => {
    const rect = await box(selector);
    await down(id, rect.x + rect.width / 2, rect.y + rect.height / 2);
  };
  try {
    await page.goto(url);
    await page.locator('.controls summary').tap();
    await page.getByText('Use the left stick to move.', { exact: false }).waitFor();
    await page.locator('.controls summary').tap();
    if (process.env.QA_TOUCH_SCREENSHOTS) await page.screenshot({ path: '/tmp/sb-arcade-menu.png' });
    await page.locator('#start-run').tap();
    await checkFreshShift(page);
    const rig = page.locator('#hud .touch-rig');
    await rig.waitFor();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

    const street = page.locator('#street');
    const mapView = page.getByRole('button', { name: 'Map', exact: true });
    await street.and(page.locator('[data-camera=follow]')).waitFor();
    if (process.env.QA_TOUCH_SCREENSHOTS) await page.screenshot({ path: '/tmp/sb-arcade-prep.png' });
    await mapView.tap();
    assert.equal(await mapView.getAttribute('aria-pressed'), 'true');
    await street.and(page.locator('[data-camera=district]')).waitFor();
    await page.locator('.build-button[data-kind="sprinkler"]').tap();
    const map = await box('#street');
    const horizontal = Math.max(
      ISLAND_RADIUS + 3,
      (ISLAND_RADIUS * (25 / Math.hypot(25, 24)) + 2.2) * (map.width / map.height),
    );
    const scale = map.width / (2 * horizontal);
    const referenceScale = 800 / (2 * 11.9 * 1.6);
    const floor = [
      Math.round(map.x + map.width / 2 + (52 * scale) / referenceScale),
      Math.round(map.y + map.height / 2 + (8 * scale) / referenceScale),
    ] as const;
    const tools = page.locator('#build-tools');
    await tools.and(page.locator('[data-placement=ready]')).waitFor();
    assert(!(await page.getByText('This tile is unavailable.', { exact: true }).isVisible()));
    await page.touchscreen.tap(...floor);
    await tools.and(page.locator('[data-placement=confirm][data-preview=valid]')).waitFor();
    await checkText(page, '#civic-points', '36');
    await page.touchscreen.tap(...floor);
    await checkText(page, '#civic-points', '18');
    await mapView.tap();
    assert.equal(await mapView.getAttribute('aria-pressed'), 'false');
    await street.and(page.locator('[data-camera=follow]')).waitFor();

    const pad = await box('#hud .touch-pad');
    await down(1, pad.x + 3, pad.y + pad.height / 2);
    await checkText(page, '#interaction-label', 'Ask a Clanker');
    await up(1);
    await page.locator('[data-action="use"]').tap();
    await page.locator('#helper').waitFor();
    await page.locator('#close-helper').tap();
    await rig.waitFor();

    await down(1, pad.x + 16, pad.y + 16);
    await checkText(page, '#interaction-label', 'Tank full');
    await up(1);
    await page.locator('#skip-prep').tap();
    await checkText(page, '#phase-name', 'Defense');

    // Keep an active joystick contact inside its dead zone so the spray and
    // cancellation checks don't drift away from the tap while reading the HUD.
    const combatPad = await box('#hud .touch-pad');
    await down(1, combatPad.x + combatPad.width / 2, combatPad.y + combatPad.height / 2);
    await down(2, map.x + map.width * 0.6, map.y + map.height * 0.4);
    const activeGauge = page.locator('#hud .pump-dial[data-pressure="hose"]');
    await activeGauge.waitFor();
    assert.notEqual(
      await activeGauge.locator('.pump-unit').evaluate((node) => getComputedStyle(node).animationName),
      'none',
      'active hose should crank the whole dial',
    );
    assert(
      await activeGauge.evaluate((node) => {
        const splash = node.querySelector('.pump-spatter');
        // Check the fan's designed reach, not a random frame while it pulses.
        return splash && parseFloat(getComputedStyle(splash).width) > node.clientWidth * 0.44;
      }),
      'the inked spray should extend well beyond the gauge housing',
    );
    const firstDrop = activeGauge.locator('.pump-leaks i').first();
    assert.equal(
      await firstDrop.evaluate((node) => getComputedStyle(node).animationPlayState),
      'running',
    );
    assert.equal(await firstDrop.evaluate((node) => getComputedStyle(node).pointerEvents), 'none');
    await page.waitForFunction(
      () => document.querySelector<HTMLProgressElement>('#water-meter')!.value <= 95,
    );
    // Cancel both contacts as a mobile browser would on interruption.
    contacts.clear();
    await send('touchCancel');
    await page.locator('#hud .pump-dial[data-pressure="idle"]').waitFor();
    assert.equal(
      await page
        .locator('#hud .touch-pad span')
        .evaluate((node) => (node as HTMLElement).style.transform),
      '',
    );
    await page.waitForFunction(
      () => document.querySelector<HTMLProgressElement>('#water-meter')!.value === 100,
    );
    if (process.env.QA_TOUCH_SCREENSHOTS) await page.screenshot({ path: '/tmp/sb-arcade-portrait.png' });

    await page.locator('#pause-game').tap();
    await page.getByRole('heading', { name: 'Shift paused' }).waitFor();
    await page.locator('#resume-game').tap();
    await rig.waitFor();
    await page.locator('[data-action="pulse"]').tap();
    await page
      .locator('[data-action="pulse"]')
      .filter({ hasText: /Pulse [1-5]s/ })
      .waitFor();
    const widthCheck = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    assert(widthCheck);

    await page.setViewportSize({ width: 740, height: 360 });
    await rig.waitFor();
    assert((await box('#street')).height >= 180);
    assert(await page.locator('[data-action="use"]').isVisible());
    assert(await page.locator('[data-action="glide"]').isVisible());
    if (process.env.QA_TOUCH_SCREENSHOTS)
      await page.screenshot({ path: '/tmp/sb-arcade-landscape.png' });

    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto(new URL('?bonglandia=1', url).href);
    await page.locator('#bonglandia-start').tap();
    await page.locator('.bonglandia .touch-pad').waitFor();
    await page.locator('#street[data-camera=follow]').waitFor();
    await page.locator('#bonglandia-map').tap();
    await page.locator('#street[data-camera=district]').waitFor();
    await page.locator('#bonglandia-map').tap();
    await page.locator('#street[data-camera=follow]').waitFor();

    await hold('[data-action="service"]', 1);
    await checkText(page, '#bonglandia-quota', '1 / 4');
    await up(1);
    await page.locator('#bonglandia-pause').tap();
    await page.locator('#bonglandia-resume').tap();
    await page.locator('[data-action="service"]').waitFor();
    if (process.env.QA_TOUCH_SCREENSHOTS) await page.screenshot({ path: '/tmp/sb-arcade-borough.png' });
  } catch (error) {
    if (process.env.QA_TOUCH_SCREENSHOTS) await page.screenshot({ path: '/tmp/sb-arcade-failure.png' });
    throw error;
  } finally {
    await page.close();
  }
}

async function checkBorough(page: Page, url: string) {
  await page.locator('#bonglandia-start').click();
  await checkText(page, '#bonglandia-quota', '0 / 4');
  await page.keyboard.down('e');
  try {
    await checkText(page, '#bonglandia-quota', '1 / 4');
  } finally {
    await page.keyboard.up('e');
  }
  const firstTicket = page.locator('#bonglandia-tickets li:first-child');
  await firstTicket.and(page.locator('[data-state="complete"]')).waitFor();

  await page.keyboard.press('Escape');
  await page.locator('#bonglandia-resume').waitFor();
  await page.locator('#bonglandia-retry').click();
  await checkText(page, '#bonglandia-quota', '0 / 4');
  assert.notEqual(await firstTicket.getAttribute('data-state'), 'complete');
  await page.keyboard.press('Escape');
  await page.locator('#bonglandia-return:visible').click();
  await page.waitForURL(url);
  await page.locator('#start-short').waitFor();
}

async function setDrive(page: Page, mode: CampaignDrive) {
  await page.evaluate((next) => {
    window.dispatchEvent(new CustomEvent('qa:campaign-drive', { detail: next }));
  }, mode);
}

async function pickUpgrade(page: Page, wave: number, checkImmediate?: 'click' | 'keyboard') {
  await page
    .locator('#upgrade-caption')
    .filter({ hasText: `Wave ${wave} cleared.` })
    .waitFor();
  const choices = page.locator('#upgrade-choices button');
  const names = await choices.locator('strong').allTextContents();
  const preferred = upgradePriority.map((id) => UPGRADES[id].name).find((name) => names.includes(name));
  const index = preferred ? names.indexOf(preferred) : 0;
  if (checkImmediate) await setDrive(page, null);
  if (checkImmediate === 'keyboard') {
    await choices.nth(index).focus();
    await page.keyboard.press(String(index + 1));
  } else {
    await choices.nth(index).click();
  }
  if (checkImmediate) {
    await page.locator('#upgrade').waitFor({ state: 'hidden' });
    // Sample the first visible field, not a later state reached after a timed intermission.
    assert.equal(await page.locator('#phase-name').textContent(), 'Preparation');
    assert.equal(await page.locator('#wave-number').textContent(), `Wave ${wave + 1}`);
    assert.equal(
      await page.locator('#street').evaluate((node) => node === document.activeElement),
      true,
    );
  }
}

async function checkEarlyDefeat(page: Page) {
  await page.locator('#start-run').click();
  await checkFreshShift(page);
  await setDrive(page, 'idle');
  const summary = page.locator('#summary');
  const outcome = summary.or(page.locator('#upgrade')).filter({ visible: true });
  for (let wave = 1; wave <= 3; wave++) {
    await outcome.waitFor();
    if (await summary.isVisible()) break;
    await pickUpgrade(page, wave);
  }
  await checkText(page, '#summary-title', 'EMERGENCY EVACUATION');
  assert(Number(await page.locator('#record-waves').textContent()) < 10);
  await setDrive(page, null);
  await page.locator('#summary-restart').click();
  await checkFreshShift(page);
  await page.keyboard.press('Escape');
  await page.locator('#pause-menu').click();
  const borough = page.locator('#start-bonglandia');
  await borough.waitFor();
  assert(await borough.isDisabled(), 'Evacuation must not unlock Bonglandia');
  await page.locator('#menu-distinction').waitFor({ state: 'hidden' });
  console.log('PASS browser: early defeat and clean restart');
}

async function checkDockedHud(page: Page) {
  await page.setViewportSize({ width: 1366, height: 768 });
  const rail = page.locator('#hud.hud-left-stacked .hud-overview');
  await rail.locator('#policy-notice').waitFor();
  const box = async (selector: string) => {
    const rect = await page.locator(selector).boundingBox();
    assert(rect, `Missing HUD element: ${selector}`);
    return rect;
  };
  try {
    const [build, policy, tank, pulse, crew, health, points, pressure, pause, map, nozzle] =
      await Promise.all(
        [
          '#build-tools',
          '#policy-notice',
          '#hud .pump-dial',
          '#hud .pulse',
          '#field-cluster',
          '#field-cluster .status-dial',
          '#field-cluster .status-civic',
          '#field-cluster .status-pressure',
          '#pause-game',
          '#map-view',
          '.field-loadout',
        ].map(box),
      );
    assert(await rail.locator('.objectives').isVisible());
    assert(await rail.locator('.build-button svg').first().isVisible());
    assert(await rail.locator('.build-button .tool-name').first().isHidden());
    assert(build.y + build.height <= policy.y, 'policy follows the compact tools');
    assert(policy.y + policy.height <= tank.y + 1, 'long policy cannot cover the tank');
    assert(tank.y + tank.height < pulse.y, 'pulse sits below the tank');
    assert(Math.abs(tank.x + tank.width / 2 - (pulse.x + pulse.width / 2)) < 3);
    assert(crew.x > 900 && health.width >= 110 && health.width < 144, 'smaller right-hand health dial');
    assert(
      Math.abs(tank.y + tank.height / 2 - (health.y + health.height / 2)) < 3,
      'tank and crew dials share a centerline',
    );
    assert(points.y >= health.y + health.height && Math.abs(points.y - pressure.y) < 3);
    assert(points.x + points.width <= pressure.x, 'Civic Points and Pressure sit side by side');
    assert(
      await page.locator('#field-cluster').evaluate((node) => {
        const style = getComputedStyle(node);
        return (
          style.backgroundImage === 'none' &&
          style.backgroundColor === 'rgba(0, 0, 0, 0)' &&
          style.boxShadow === 'none' &&
          style.borderTopWidth === '0px'
        );
      }),
      'no shared backing plate behind the crew gauges',
    );
    assert([pause, map, nozzle].every((control) => control.y + control.height < crew.y));
    const streak = await page.locator('#scrap-chain').evaluate((node: HTMLElement) => {
      // Sample the layout without changing this campaign's real streak score.
      node.hidden = false;
      const { x, y, width } = node.getBoundingClientRect();
      node.hidden = true;
      return { x, y, width };
    });
    assert(Math.abs(streak.x + streak.width / 2 - 1366 / 2) < 3, 'streak at the horizontal center');
    assert(streak.y < 60, 'streak uses the free top-center slot');
  } finally {
    await page.setViewportSize(viewport);
  }
  await page.locator('#hud:not(.hud-left-stacked) .hud-bottom #build-tools').waitFor();
  console.log('PASS browser: annotated wide HUD positions and compact fallback');
}

async function checkCompletion(page: Page, url: string) {
  const commendation = 'Neighbors’ Commendation · 6 residents helped';
  await page.locator('#start-short').click();
  await checkFreshShift(page);
  await setDrive(page, 'defend');
  await pickUpgrade(page, 1, 'click');
  await setDrive(page, 'defend');
  await pickUpgrade(page, 2, 'keyboard');
  await checkDockedHud(page);
  await setDrive(page, 'defend');
  for (let wave = 3; wave < 10; wave++) await pickUpgrade(page, wave);

  await checkText(page, '#summary-title', 'YOU HAVE BEEN EVICTED');
  await checkText(page, '#record-waves', '10');
  await checkText(page, '#record-helped', '6');
  assert(
    Number(await page.locator('#record-chain').textContent()) >= 3,
    'hose play should earn a streak',
  );
  assert.match((await page.locator('#score-chain').textContent()) ?? '', /[1-9]/);
  await checkText(page, '#summary-distinction', commendation);
  await page.locator('#summary-bonglandia').waitFor();
  await setDrive(page, null);
  await page.locator('#summary-restart').click();
  await checkFreshShift(page);

  await page.reload();
  await checkText(page, '#menu-distinction', commendation);
  await page.locator('#start-bonglandia:enabled').click();
  await checkBorough(page, url);
  await page.locator('#start-bonglandia:enabled').waitFor();
  await checkText(page, '#menu-distinction', commendation);
  console.log('PASS browser: equipment click/key advances immediately, full shift and clean restart');
}

async function checkPage(browser: Browser, check: (page: Page) => Promise<void>) {
  const page = await browser.newPage({ viewport, reducedMotion: 'reduce' });
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  page.setDefaultTimeout(timeout);
  try {
    await check(page);
    assert.deepEqual(errors, [], 'Uncaught browser errors');
  } finally {
    await page.close();
  }
}

async function checkCampaign(browser: Browser) {
  const dev = await createServer({
    server: { host: '127.0.0.1', port: 0, hmr: false },
    logLevel: 'silent',
  });
  try {
    await dev.listen();
    const url = dev.resolvedUrls?.local[0];
    assert(url, 'Dev server has no local URL');
    await checkPage(browser, async (page) => {
      // Vite dev shares the exact Game module between the app and the external input driver.
      await page.route('**/src/main.ts', async (route) => {
        const response = await route.fetch();
        const source = await response.text();
        const driver = 'import { installCampaignDrive } from "/scripts/qa-drive.ts";';
        await route.fulfill({ response, body: `${driver}\ninstallCampaignDrive();\n${source}` });
      });
      await page.goto(url);
      await checkEarlyDefeat(page);
      await checkCompletion(page, url);
    });
  } finally {
    await dev.close();
  }
}

const bundled = chromium.executablePath();
const executablePath =
  process.env.CHROMIUM_PATH ||
  ((await Bun.file(bundled).exists()) ? bundled : undefined) ||
  Bun.which('chromium') ||
  Bun.which('chromium-browser') ||
  Bun.which('google-chrome') ||
  Bun.which('google-chrome-stable');
if (!executablePath)
  throw new Error(
    'Chromium not found. Run `bunx playwright-core install chromium` or set CHROMIUM_PATH.',
  );

const server = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' });
try {
  const address = server.httpServer.address();
  assert(address && typeof address !== 'string', 'Preview server has no TCP address');
  const browser = await chromium.launch({
    executablePath,
    timeout,
    args: ['--enable-unsafe-swiftshader'],
  });
  try {
    const url = `http://127.0.0.1:${address.port}/`;
    if (!process.env.QA_TOUCH_ONLY)
      await checkPage(browser, async (page) => {
        await smoke(page, url);
        await page.goto(new URL('?bonglandia=1', url).href);
        await checkBorough(page, url);
        assert(
          await page.locator('#start-bonglandia').isDisabled(),
          'Debug access must not unlock the menu',
        );
        console.log('PASS browser: secret debug launch, ticket, restart and return');
      });
    await checkTouchPlay(browser, url);
    console.log(
      'PASS browser: mobile follow camera and map, preview and confirm placement, movement, two-finger hose, cancel, rotation and Bonglandia',
    );
    if (!process.env.QA_TOUCH_ONLY) await checkCampaign(browser);
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
