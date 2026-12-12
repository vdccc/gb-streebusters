import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, type Page } from 'playwright-core';
import { preview } from 'vite';

const server = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' });
const shots = process.env.QA_DASHBOARD_SCREENSHOTS;
if (shots) await mkdir(shots, { recursive: true });

async function screenshot(page: Page, name: string) {
  if (shots) await page.screenshot({ path: `${shots}/${name}.png` });
}

async function visibleText(page: Page, selector: string, value: string) {
  await page.waitForFunction(
    ([selector, value]) => document.querySelector(selector)?.textContent === value,
    [selector, value] as const,
  );
}

async function cluster(page: Page, width: number, height: number, wide: boolean) {
  const box = await page.locator('#dashboard-art').boundingBox();
  assert(box && box.width > 0 && box.height > 0);
  assert(Math.abs(box.x + box.width / 2 - width / 2) < 2, 'dashboard must be centered');
  if (wide) assert(box.width <= width * 0.64, 'the cockpit should leave the sides of play clear');
  assert(box.y >= height * 0.51, 'gauges stay in the lower half');
  assert(box.y + box.height <= height, 'no cutoff at the bottom');
  if (wide) assert(height - (box.y + box.height) <= 16, 'cockpit anchored to the bottom edge');
  assert.equal(await page.locator('#hud').getAttribute('data-dashboard'), wide ? 'wide' : 'compact');
  for (const id of ['#water-value', '#health-value', '#dash-pulse .dash-bolt']) {
    assert(await page.locator(id).isVisible());
    const face = await page.locator(id).boundingBox();
    assert(face && face.x >= box.x && face.x + face.width <= box.x + box.width);
  }
  assert.equal(await page.locator('#nozzle-1').isVisible(), wide);
  assert.equal(await page.locator('#gadget-1').isVisible(), wide);
  assert.equal(await page.locator('#dashboard [id^="dash-build-"]').count(), 0);
  assert.equal(await page.locator('#build-buttons .build-button:visible').count(), 4);
}

try {
  const address = server.httpServer.address();
  assert(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}/`;
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
    args: ['--enable-unsafe-swiftshader'],
  });
  const errors: string[] = [];
  try {
    const desktop = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    desktop.on('pageerror', (error) => errors.push(error.message));
    await desktop.goto(url);
    await desktop.locator('#start-run').click();
    await cluster(desktop, 1366, 768, true);
    await visibleText(desktop, '#water-value', '300');
    await visibleText(desktop, '#health-value', '100');
    await visibleText(desktop, '#dash-points-value', '36');
    await visibleText(desktop, '#dash-reserve-value', '0/4');
    await visibleText(desktop, '#dash-nozzle-0', 'NEEDLE');
    await screenshot(desktop, 'desktop-prep');
    if (shots) {
      const blank = await desktop.addStyleTag({
        content: 'body { background:#fff } #street, .hud-top, .hud-bottom { visibility:hidden }',
      });
      await screenshot(desktop, 'light-backdrop');
      await blank.evaluate((node) => node.parentNode?.removeChild(node));
    }

    await desktop.locator('#buy-tank').click();
    await visibleText(desktop, '#dash-points-value', '24');
    await visibleText(desktop, '#dash-reserve-value', '1/4');
    await desktop.locator('#build-buttons [data-kind=sprinkler]').click();
    assert.equal(
      await desktop.locator('#build-buttons [data-kind=sprinkler]').getAttribute('aria-pressed'),
      'true',
    );
    assert.equal(await desktop.locator('#dashboard [data-empty=true][id^=gadget-]').count(), 4);
    await desktop.locator('#swap-nozzle').click();
    await desktop.locator('#nozzle-2[data-active=true]').waitFor();
    await desktop.keyboard.press('q');
    await desktop.locator('#nozzle-1[data-active=true]').waitFor();
    await desktop.locator('#skip-prep').click();

    await desktop.locator('#dash-fire-pulse').click();
    await visibleText(desktop, '#water-value', '292');
    assert.match((await desktop.locator('#pulse-status').textContent()) ?? '', /^[1-5]s$/);
    assert(await desktop.locator('#build-buttons [data-kind=sprinkler]').isDisabled());
    await desktop.locator('#use-tank').click();
    await visibleText(desktop, '#water-value', '300');
    await visibleText(desktop, '#dash-reserve-value', '0/4');
    await desktop.keyboard.press('Escape');
    await desktop.locator('#nozzle-a').selectOption('hammer');
    await visibleText(desktop, '#dash-nozzle-0', 'WATER HAMMER');
    await desktop.locator('#resume-game').click();
    await screenshot(desktop, 'desktop-defense');
    await desktop.close();

    const touch = await browser.newPage({
      viewport: { width: 390, height: 740 },
      hasTouch: true,
      isMobile: true,
    });
    touch.on('pageerror', (error) => errors.push(error.message));
    await touch.goto(url);
    await touch.locator('#start-run').tap();
    await cluster(touch, 390, 740, false);
    await visibleText(touch, '#water-value', '300');
    await touch.locator('#swap-nozzle').tap();
    await touch.locator('#swap-nozzle[data-nozzle=wide]').waitFor();
    await screenshot(touch, 'touch-portrait');
    await touch.setViewportSize({ width: 740, height: 390 });
    await cluster(touch, 740, 390, false);
    await screenshot(touch, 'touch-landscape');
    await touch.locator('#skip-prep').tap();
    await touch.locator('#dash-fire-pulse').tap();
    await visibleText(touch, '#water-value', '292');
    await touch.close();
    assert.deepEqual(errors, []);
    console.log(
      'PASS cockpit: live instruments, prep actions, both nozzle slots, Pulse, desktop and touch',
    );
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
