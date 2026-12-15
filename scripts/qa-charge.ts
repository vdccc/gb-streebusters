import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright-core';
import { preview } from 'vite';

const server = await preview({
  preview: { host: '127.0.0.1', port: 0 },
  logLevel: 'silent',
});

const meter = (page: Page) =>
  page.locator('#water-meter').evaluate((node: HTMLProgressElement) => node.value);
const charge = (page: Page, state: 'charging' | 'ready') =>
  page.locator(`#burst-charge[data-state="${state}"]`).waitFor();
const waitForWater = (page: Page, liters: number) =>
  page.waitForFunction(
    (expected) => document.querySelector<HTMLProgressElement>('#water-meter')!.value === expected,
    liters,
  );

async function begin(page: Page, url: string) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.setDefaultTimeout(10_000);
  await page.goto(url);
  await page.getByRole('button', { name: /Start game/ }).click();
  await page.locator('#start-prep').click();
  await waitForWater(page, 300);
  await page.getByRole('button', { name: 'End prep' }).click();
  await page.locator('#phase-name').filter({ hasText: 'Defense' }).waitFor();
  return errors;
}

try {
  const address = server.httpServer.address();
  assert(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}/`;
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
    args: ['--enable-unsafe-swiftshader'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const mouseErrors = await begin(page, url);
    await page.mouse.move(640, 250);
    await page.mouse.click(640, 250, { button: 'right' });
    await page.waitForTimeout(210);
    assert.equal(await meter(page), 300, 'a tap must not cost water or fire');

    await page.mouse.down({ button: 'right' });
    await charge(page, 'charging');
    await charge(page, 'ready');
    assert.equal(await meter(page), 300, 'a full charge must wait for release');
    if (process.env.QA_CHARGE_SCREENSHOT)
      await page.screenshot({ path: process.env.QA_CHARGE_SCREENSHOT });
    await page.mouse.up({ button: 'right' });
    await waitForWater(page, 281);
    await page.waitForTimeout(170);
    assert.equal(await meter(page), 281, 'one release should cost exactly one shot');

    await page.mouse.down({ button: 'right' });
    await charge(page, 'ready');
    await page.keyboard.press('Escape');
    const paused = page.getByRole('heading', { name: 'Shift paused' });
    await paused.waitFor();
    await page.keyboard.press('Escape');
    await paused.waitFor({ state: 'hidden' });
    await page.mouse.up({ button: 'right' });
    await page.locator('#burst-charge').waitFor({ state: 'hidden' });
    await page.waitForTimeout(170);
    assert.equal(await meter(page), 281, 'pausing must discard the held charge');
    assert.deepEqual(mouseErrors, []);
    await page.close();

    const touch = await browser.newPage({
      viewport: { width: 390, height: 740 },
      hasTouch: true,
      isMobile: true,
    });
    const touchErrors = await begin(touch, url);
    const button = touch.locator('.touch-action[data-action="burst"]');
    assert.equal(await button.textContent(), 'Counterjet');
    await button.tap();
    assert.equal(await meter(touch), 300, 'a touch tap must not fire');

    const bounds = await button.boundingBox();
    assert(bounds, 'the touch burst control must be visible');
    const point = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    const cdp = await touch.context().newCDPSession(touch);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await charge(touch, 'ready');
    assert.equal(await meter(touch), 300, 'touch charge must wait for release');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await waitForWater(touch, 281);

    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await charge(touch, 'ready');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await touch.locator('#burst-charge').waitFor({ state: 'hidden' });
    assert.equal(await meter(touch), 281, 'an interrupted touch must discard the charge');
    assert.deepEqual(touchErrors, []);
    console.log(
      'PASS production Counterjet: mouse and touch hold, release, single charge, and cancellation',
    );
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
