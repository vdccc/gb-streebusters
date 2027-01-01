import assert from 'node:assert/strict';
import { chromium, type Browser, type Page } from 'playwright-core';
import { createServer, preview } from 'vite';
import { UPGRADES } from '../src/content';
import { type CampaignDrive, upgradePriority } from './qa-drive';
import { assertModalFits } from './qa-modal';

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
  await page.waitForFunction(
    () =>
      !document.getElementById('interaction')!.hidden &&
      document.getElementById('interaction-label')!.textContent === 'Ask Coolcode',
  );
  await page.keyboard.up('a');

  await page.keyboard.press('e');
  await page.locator('#helper').waitFor();
  await page.getByRole('button', { name: 'Why is my water gone?' }).click();
  await page.locator('#answer').filter({ hasText: 'Stop spraying beside an active blue tap' }).waitFor();
  await page.getByRole('button', { name: 'Back to the street' }).click();
  await page.locator('#helper').waitFor({ state: 'hidden' });

  // Stop on the first rendered in-range frame. Sending key-up after a separate
  // Playwright wait can let walking overshoot under software WebGL.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const panel = document.getElementById('interaction')!;
        const label = document.getElementById('interaction-label')!;
        const codes = ['KeyW'];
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
  const pressure = page.locator('#hud .dash-water[data-pressure="hose"]');
  await pressure.waitFor();
  assert.match((await pressure.locator('#structural-pressure').textContent()) ?? '', /^\d+\.\d$/);
  assert.equal(
    await pressure.locator('.dash-dial-body').evaluate((node) => getComputedStyle(node).animationName),
    'none',
    'reduced motion should also suppress the whole dial kick',
  );
  await page.waitForFunction(
    () => document.querySelector<HTMLProgressElement>('#water-meter')!.value <= 295,
  );
  await page.mouse.up();
  await page.locator('#hud .dash-water[data-pressure="idle"]').waitFor();

  // No key or button is pressed; stopping the spray within range refills the tank.
  await page.waitForFunction(
    () => document.querySelector<HTMLProgressElement>('#water-meter')!.value === 300,
  );
}

async function checkFreshShift(page: Page, mobile = false) {
  if (mobile)
    await page.waitForFunction(
      () =>
        document.getElementById('phase-name')?.textContent === 'Prep' &&
        document.getElementById('wave-number')?.textContent === 'Wave 1' &&
        document.getElementById('wave-limit')?.textContent === '/19',
    );
  else {
    await checkText(page, '#phase-name', 'Prep');
    await checkText(page, '#wave-number', 'Wave 1');
    await checkText(page, '#wave-limit', '/19');
  }
  await checkText(page, '#civic-points', '36');
  await page.waitForFunction(() =>
    ['#water-meter', '#health-meter'].every((selector) => {
      const meter = document.querySelector<HTMLProgressElement>(selector)!;
      return meter.value === meter.max && meter.max === (selector === '#water-meter' ? 300 : 100);
    }),
  );
}

async function smoke(page: Page, url: string) {
  await page.goto(url);
  await page.locator('#open-briefing').focus();
  await page.keyboard.press('Enter');
  await page.locator('#briefing').getByText('Interact', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#briefing').waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('heading', { name: 'Settings', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Back to garage' }).click();
  const start = page.getByRole('button', { name: /Short shift/ });
  await start.click();
  await page.locator('#hud[data-phase="prep"]').waitFor();
  await checkText(page, '#phase-name', 'Prep');
  await checkText(page, '#civic-points', '36');
  await checkPlacement(page);
  console.log('PASS browser: boot and pointer placement');

  await walkToTap(page);
  await checkHose(page);
  console.log('PASS browser: movement, Coolcode, hose, and refill');

  await page.keyboard.press('Escape');
  await page.getByRole('heading', { name: 'Shift paused' }).waitFor();
  await page.getByRole('button', { name: 'Restart', exact: true }).click();
  await page.locator('#hud[data-phase="prep"]').waitFor();
  await checkFreshShift(page);
  await page.keyboard.down('Shift');
  try {
    await page.locator('#hud .dash-water[data-jet="thrust"][data-pressure="jet"]').waitFor();
    await page.waitForFunction(
      () => document.querySelector<HTMLProgressElement>('#water-meter')!.value <= 287,
    );
  } finally {
    await page.keyboard.up('Shift');
  }
  await page.locator('#hud .dash-water[data-jet="coast"][data-pressure="idle"]').waitFor();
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
  const move = async (id: number, x: number, y: number) => {
    contacts.set(id, { id, x: Math.round(x), y: Math.round(y) });
    await send('touchMove');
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
  try {
    await page.goto(url);
    await page.locator('#open-briefing').tap();
    await page.locator('#briefing').getByText('Sticks', { exact: true }).waitFor();
    await page.locator('#close-briefing').tap();
    if (process.env.QA_TOUCH_SCREENSHOTS) await page.screenshot({ path: '/tmp/sb-arcade-menu.png' });
    await page.locator('#start-run').tap();
    await page.locator('#hud[data-phase="prep"]').waitFor();
    await checkFreshShift(page, true);
    const rig = page.locator('#hud .touch-rig');
    await rig.waitFor();
    assert(await page.locator('.mobile-vitals').isVisible());
    assert.equal(await page.locator('.mobile-wave').textContent(), '1/19');
    assert.equal(await page.locator('#hud .hud-top .shift-clock').count(), 0);
    assert.equal(await page.locator('#mobile-status-sheet .shift-clock').count(), 1);
    assert.equal(
      await page.locator('#scrap-chain').evaluate((node) => {
        const chain = node as HTMLElement;
        const wasHidden = chain.hidden;
        chain.hidden = false;
        const display = getComputedStyle(chain).display;
        chain.hidden = wasHidden;
        return display;
      }),
      'none',
      'killstreak badge is hidden on the mobile HUD',
    );
    assert((await page.locator('#hud .bearing').count()) > 0, 'landing bearing marks exist on mobile');
    assert.deepEqual(
      await page.locator('#hud .bearing').evaluateAll((marks) =>
        marks.map((mark) => {
          const node = mark as HTMLElement;
          const wasHidden = node.hidden;
          node.hidden = false;
          const display = getComputedStyle(node).display;
          node.hidden = wasHidden;
          return display;
        }),
      ),
      Array.from({ length: await page.locator('#hud .bearing').count() }, () => 'none'),
      'landing bearing marks are hidden on the mobile HUD',
    );
    assert(await page.locator('#map-view').isHidden(), 'mobile HUD has no Map button');
    assert(
      await page.locator('.hud-right .fullscreen-button').isHidden(),
      'mobile HUD has no fullscreen button',
    );
    assert.equal(await page.locator('.mission-strip .kit-meter').count(), 0);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

    const street = page.locator('#street');
    await street.and(page.locator('[data-camera=follow]')).waitFor();
    if (process.env.QA_TOUCH_SCREENSHOTS) await page.screenshot({ path: '/tmp/sb-arcade-prep.png' });
    await page.locator('#mobile-build-tab').tap();
    await page.locator('.build-button[data-kind="sprinkler"]').tap();
    // One tile east of the mech in the 360 × 740 follow view.
    const floor = [208, 370] as const;
    const tools = page.locator('#build-tools');
    await tools.and(page.locator('[data-placement=ready]')).waitFor();
    assert(!(await page.getByText('This tile is unavailable.', { exact: true }).isVisible()));
    await page.touchscreen.tap(...floor);
    await tools.and(page.locator('[data-placement=confirm][data-preview=valid]')).waitFor();
    await checkText(page, '#civic-points', '36');
    await page.touchscreen.tap(...floor);
    await checkText(page, '#civic-points', '18');

    await page.locator('#mobile-build-tab').tap();
    await page.locator('.build-button[data-kind=cabinet]').tap();
    await checkText(page, '#build-price', '14 CP');
    await page.touchscreen.tap(...floor);
    await tools.and(page.locator('[data-placement=invalid][data-preview=blocked]')).waitFor();
    await checkText(page, '#build-hint', 'Tile blocked');
    const next = [floor[0] + 28, floor[1]] as const;
    await page.touchscreen.tap(...next);
    await tools.and(page.locator('[data-placement=confirm][data-preview=valid]')).waitFor();
    await checkText(page, '#civic-points', '18');
    await page.touchscreen.tap(...next);
    await checkText(page, '#civic-points', '4');
    await checkText(page, '#build-hint', 'Not enough CP');

    assert(await street.and(page.locator('[data-camera=follow]')).isVisible());

    // Touch anywhere in the left playfield zone and drag: the stick spawns under the finger.
    await down(1, 60, 690);
    await move(1, 20, 690);
    assert(await page.locator('#hud .touch-pad.is-held').isVisible());
    await page.waitForFunction(
      () =>
        !document.getElementById('interaction')!.hidden &&
        document.getElementById('interaction-label')!.textContent === 'Ask Coolcode',
    );
    await up(1);
    await page.locator('[data-action="use"]').tap();
    await page.locator('#helper').waitFor();
    await page.locator('#close-helper').tap();
    await rig.waitFor();

    // Approach at part stick and sample every frame: locator backoff can walk past the tap.
    await down(1, 60, 640);
    await move(1, 60, 580);
    await page.waitForFunction(
      () =>
        !document.getElementById('interaction')!.hidden &&
        document.getElementById('interaction-label')!.textContent === 'Tank full',
    );
    await up(1);
    await page.locator('#skip-prep').tap();
    await page.waitForFunction(() => document.getElementById('phase-name')?.textContent === 'Defense');

    // Keep an active joystick contact inside its dead zone so the spray and
    // cancellation checks don't drift away from the tap while reading the HUD.
    await down(1, 60, 690);
    await page.waitForTimeout(250);
    assert.equal(
      await page.locator('#water-meter').evaluate((node: HTMLProgressElement) => node.value),
      300,
      'left-half touch in combat must not spray or drain water',
    );
    const court = await box('#street');
    await down(2, court.x + court.width * 0.6, court.y + court.height * 0.4);
    const activeGauge = page.locator('#hud .dash-water[data-pressure="hose"]');
    await page.waitForFunction(
      () => document.querySelector('#hud .dash-water')?.getAttribute('data-pressure') === 'hose',
    );
    assert.notEqual(
      await activeGauge
        .locator('.dash-dial-body')
        .evaluate((node) => getComputedStyle(node).animationName),
      'none',
      'active hose should crank the whole dial',
    );
    assert.match((await activeGauge.locator('#structural-pressure').textContent()) ?? '', /^\d+\.\d$/);
    await page.waitForFunction(
      () => document.querySelector<HTMLProgressElement>('#water-meter')!.value <= 295,
    );
    // Cancel both contacts as a mobile browser would on interruption.
    contacts.clear();
    await send('touchCancel');
    await page.waitForFunction(
      () => document.querySelector('#hud .dash-water')?.getAttribute('data-pressure') === 'idle',
    );
    assert.equal(
      await page
        .locator('#hud .touch-pad span')
        .evaluate((node) => (node as HTMLElement).style.transform),
      '',
    );
    assert.equal(
      await page
        .locator('#hud .touch-aim span')
        .evaluate((node) => (node as HTMLElement).style.transform),
      '',
    );
    await page.waitForFunction(
      () => document.querySelector<HTMLProgressElement>('#water-meter')!.value === 300,
    );
    if (process.env.QA_TOUCH_SCREENSHOTS) await page.screenshot({ path: '/tmp/sb-arcade-portrait.png' });

    await page.locator('#pause-game').tap();
    await page.getByRole('heading', { name: 'Shift paused' }).waitFor();
    assert(
      await page.locator('.pause-guides .fullscreen-button').isVisible(),
      'fullscreen stays reachable in the pause menu',
    );
    await page.locator('#stick-size').fill('1.7');
    assert.equal(await page.locator('#stick-size').inputValue(), '1.7');
    await assertModalFits(page, '#settings', 'pause menu portrait');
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
    assert.equal(
      await page.locator('[data-action="glide"], [data-action="dash"]').count(),
      0,
      'Glide and Dash are gesture-driven on touch',
    );
    const arc = await page.locator('.touch-action:visible').evaluateAll((buttons) =>
      buttons.map((button) => {
        const box = button.getBoundingClientRect();
        return {
          action: button.getAttribute('data-action'),
          x: box.x,
          y: box.y,
          w: box.width,
          h: box.height,
          right: box.right,
          bottom: box.bottom,
          angle: getComputedStyle(button).getPropertyValue('--angle').trim(),
        };
      }),
    );
    assert.deepEqual(
      arc.map(({ action }) => action),
      ['burst', 'pulse', 'use'],
    );
    assert.equal(new Set(arc.map(({ angle }) => angle)).size, 3, 'quick actions fan into an arc');
    for (const button of arc) {
      assert(button.w >= 44 && button.h >= 44);
      assert(button.x >= 0 && button.y >= 0 && button.right <= 740 && button.bottom <= 360);
    }
    await page.locator('#pause-game').tap();
    await page.getByRole('heading', { name: 'Shift paused' }).waitFor();
    await assertModalFits(page, '#settings', 'pause menu landscape');
    await page.locator('#resume-game').tap();
    await page.locator('#settings').waitFor({ state: 'hidden' });
    if (process.env.QA_TOUCH_SCREENSHOTS)
      await page.screenshot({ path: '/tmp/sb-arcade-landscape.png' });
  } catch (error) {
    if (process.env.QA_TOUCH_SCREENSHOTS) await page.screenshot({ path: '/tmp/sb-arcade-failure.png' });
    throw error;
  } finally {
    await page.close();
  }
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
    assert.equal(await page.locator('#phase-name').textContent(), 'Prep');
    assert.equal(await page.locator('#wave-number').textContent(), `Wave ${wave + 1}`);
    assert.equal(
      await page.locator('#street').evaluate((node) => node === document.activeElement),
      true,
    );
  }
}

async function checkEarlyDefeat(page: Page) {
  await page.locator('#start-run').click();
  await page.locator('#hud[data-phase="prep"]').waitFor();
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
  assert(Number(await page.locator('#record-waves').textContent()) <= 3);
  await setDrive(page, null);
  await page.locator('#summary-restart').click();
  await page.locator('#hud[data-phase="prep"]').waitFor();
  await checkFreshShift(page);
  await page.keyboard.press('Escape');
  await page.locator('#pause-menu').click();
  await page.locator('#start-short').waitFor();
  console.log('PASS browser: early defeat and clean restart');
}

async function checkDockedHud(page: Page) {
  await page.setViewportSize({ width: 1366, height: 768 });
  const header = page.locator('#hud .hud-top');
  await header.locator('#policy-notice').waitFor();
  const box = async (selector: string) => {
    const rect = await page.locator(selector).boundingBox();
    assert(rect, `Missing HUD element: ${selector}`);
    return rect;
  };
  try {
    const [build, policy, dash, water, health, pulse, points] = await Promise.all(
      [
        '#build-tools',
        '#policy-notice',
        '#dashboard-art',
        '#water',
        '#health',
        '#dash-pulse',
        '#dash-points-value',
      ].map(box),
    );
    assert(await header.locator('.objectives').isVisible());
    assert(await page.locator('.hud-bottom #build-buttons [data-kind=sprinkler]').isVisible());
    await page.locator('#gadget-1[data-empty=false]').waitFor();
    assert.match((await page.locator('#dash-gadget-rank-1').textContent()) ?? '', /^[1-4]$/);
    assert(await page.locator('#dash-gadget-icon-1').isVisible());
    assert(
      policy.y + policy.height <= build.y || policy.x >= build.x + build.width,
      'policy clears tools',
    );
    assert(build.x + build.width < dash.x, 'prep tools stay to the left');
    const cx = (r: typeof dash) => r.x + r.width / 2;
    const cy = (r: typeof dash) => r.y + r.height / 2;
    assert(Math.abs(cx(dash) - 1366 / 2) < 2 && dash.y > 768 / 2);
    assert(cx(water) < cx(pulse) && cx(pulse) < cx(health));
    assert(Math.abs(cy(water) - cy(health)) < 2);
    assert(points.y > cy(health), 'points have their own readout below the health dial');
  } finally {
    await page.setViewportSize(viewport);
  }
  await page.locator('#hud[data-dashboard=compact] .hud-bottom #build-tools').waitFor();
  console.log('PASS browser: fixed objectives, prep shelf, policy and compact cockpit');
}

async function checkNewDistrict(page: Page, wave: number, district: string) {
  await checkText(page, '#wave-number', `Wave ${wave}`);
  await checkText(page, '#district-name', district);
  assert(await page.locator('#summary').isHidden());
  assert(await page.locator('#yokai-hud').isHidden());
  assert(await page.locator('#receiver-hud').isHidden());
  const policy = await page.locator('#policy-text').innerText();
  assert.doesNotMatch(policy, /current starts|railcar|numbered pad/i);
  const map = page.locator('#map-view');
  await map.click();
  assert.equal(await map.getAttribute('aria-pressed'), 'true');
  await map.click();
  await page.locator('#pause-game').click();
  await page.locator('#resume-game').click();
  await setDrive(page, 'defend');
}

async function observeReceiver(page: Page) {
  await page.evaluate(() => {
    const panel = document.querySelector<HTMLElement>('#receiver-hud')!;
    const seen = new Set<string>();
    const sample = () => {
      if (panel.getClientRects().length && panel.dataset.phase) {
        seen.add(panel.dataset.phase);
        if (panel.querySelector('[data-broken]')) seen.add('break');
        sessionStorage.setItem('qa-receiver', JSON.stringify([...seen]));
      }
      if (!document.querySelector('#summary')!.getClientRects().length) requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
}

async function checkCompletion(page: Page, short: boolean) {
  // Match the headless campaign's variation seed. The route suite separately
  // exercises random starts and retained restart seeds.
  await page.locator(short ? '#start-short' : '#start-run').evaluate((button) => {
    button.addEventListener(
      'click',
      () => {
        const random = Math.random;
        Math.random = () => {
          Math.random = random;
          return 0x53425553 / 2 ** 32;
        };
      },
      { capture: true, once: true },
    );
  });
  await page.locator(short ? '#start-short' : '#start-run').click();
  await page.locator('#hud[data-phase="prep"]').waitFor();
  await checkFreshShift(page);
  page.setDefaultTimeout(20000);
  const key = short ? 'streetbusters.v1.shortBest19' : 'streetbusters.v1.best19';
  const previous = await page.evaluate((k) => localStorage.getItem(k), key);
  if (short) {
    await page.setViewportSize({ width: 1366, height: 768 });
    // Sample a live streak, never reveal the hidden badge on the prep screen.
    await page.evaluate(() => {
      const chain = document.getElementById('scrap-chain')!;
      const watch = new MutationObserver(() => {
        if (chain.hidden) return;
        const box = chain.getBoundingClientRect();
        window.sessionStorage.setItem('qa-streak', JSON.stringify([box.x + box.width / 2, box.y]));
        watch.disconnect();
      });
      watch.observe(chain, { attributes: true, attributeFilter: ['hidden'] });
    });
  } else {
    await page.keyboard.press('q');
    assert.equal(await page.locator('#swap-nozzle').getAttribute('data-nozzle'), 'wide');
  }
  await setDrive(page, 'defend');
  await pickUpgrade(page, 1, 'click');
  await setDrive(page, 'defend');
  await pickUpgrade(page, 2, 'keyboard');
  if (short) await checkDockedHud(page);
  await setDrive(page, 'defend');
  if (short) await page.setViewportSize({ width: 1366, height: 768 });
  for (let wave = 3; wave < 10; wave++) await pickUpgrade(page, wave);

  await page.locator('#hud[data-yokai] #yokai-hud').waitFor();
  await checkText(page, '#yokai-target', 'Cards');
  await checkNewDistrict(page, 11, 'Lockworks');
  assert.equal(await page.evaluate((k) => localStorage.getItem(k), key), previous);
  for (let wave = 11; wave <= 18; wave++) {
    const next = wave === 13 ? 'Exchange Yard' : wave === 16 ? 'Spillway' : undefined;
    if (wave === 18) await observeReceiver(page);
    await pickUpgrade(page, wave, next ? 'click' : undefined);
    if (next) await checkNewDistrict(page, wave + 1, next);
  }
  await checkText(page, '#wave-number', 'Receiver');
  await checkText(page, '#summary-title', 'YOU HAVE BEEN EVICTED');
  await checkText(page, '#record-waves', '19');
  const phases: string[] = await page.evaluate(() =>
    JSON.parse(sessionStorage.getItem('qa-receiver') ?? '[]'),
  );
  for (const phase of [
    'prep',
    'rise',
    'track',
    'lock',
    'discharge',
    'bypass',
    'recovery',
    'return',
    'exposed',
    'break',
    'warn',
    'blast',
    'clear',
  ])
    assert(phases.includes(phase), `Receiver never presented ${phase}`);
  if (short) {
    const [center, top] = await page.evaluate(() =>
      JSON.parse(sessionStorage.getItem('qa-streak') || '[]'),
    );
    assert(Math.abs(center - 683) < 3 && top < 60, 'real streak at the top center');
    await page.setViewportSize(viewport);
  }
  assert(
    Number(await page.locator('#record-chain').textContent()) >= 3,
    'hose play should earn a streak',
  );
  assert.match((await page.locator('#score-chain').textContent()) ?? '', /[1-9]/);
  const finalScore = await page.locator('#score-total').textContent();
  assert(finalScore);
  await checkText(page, '#summary-best', finalScore);
  assert.equal(
    await page.evaluate((k) => Number(localStorage.getItem(k)), key),
    Number(finalScore.replace(/\D/g, '')),
  );
  assert.equal(
    await page
      .locator('#summary .score-lines')
      .getByText(/resident/i)
      .count(),
    0,
  );
  await setDrive(page, null);
  await page.locator('#summary-restart').click();
  await page.locator('#hud[data-phase="prep"]').waitFor();
  await checkFreshShift(page);

  await page.reload();
  await page.locator('#start-short').waitFor();
  assert.equal(await page.locator('#menu-distinction, #summary-distinction').count(), 0);
  console.log(
    `PASS browser: equipment click/key, full ${short ? 'short' : 'normal'} shift and clean restart`,
  );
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
      await page.goto(new URL('?route=1', url).href);
      await checkEarlyDefeat(page);
      await checkCompletion(page, true);
      await checkCompletion(page, false);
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
        for (const query of ['?district=expanded', '?bonglandia=1']) {
          await page.goto(new URL(query, url).href);
          await page.locator('#street[data-camera=attract]').waitFor();
          assert.deepEqual(
            await page
              .locator('.dispatch-actions button')
              .evaluateAll((buttons) => buttons.map((button) => button.id)),
            ['start-run', 'start-short'],
          );
          assert.equal(await page.locator('#prototype-link, #depot, #summary-bonglandia').count(), 0);
          await page.locator('#start-short').click();
          await page.locator('#hud[data-phase="prep"]').waitFor();
          await checkFreshShift(page);
        }
        console.log('PASS browser: retired launch URLs return to campaign selection');
      });
    await checkTouchPlay(browser, url);
    console.log(
      'PASS browser: mobile follow camera and map, preview and confirm placement, movement, two-finger hose, cancel, rotation',
    );
    if (!process.env.QA_TOUCH_ONLY) await checkCampaign(browser);
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
