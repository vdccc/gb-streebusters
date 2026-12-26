import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright-core';
import { preview } from 'vite';

const server = await preview({
  preview: { host: '127.0.0.1', port: 0 },
  logLevel: 'silent',
});

const meter = (page: Page) =>
  page.locator('#water-meter').evaluate((node: HTMLProgressElement) => node.value);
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
  if (!new URL(url).searchParams.has('short'))
    await page.getByRole('button', { name: /Start game/ }).click();
  await page.locator('#hud[data-phase="prep"]').waitFor();
  await waitForWater(page, 300);
  await page.getByRole('button', { name: 'End prep' }).click();
  await page.locator('#phase-name').filter({ hasText: 'Defense' }).waitFor();
  return errors;
}

async function dashAndRecoil(page: Page) {
  const status = page.locator('#dash-status');
  const paused = page.getByRole('heading', { name: 'Shift paused' });
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  await page.keyboard.down('d');
  await page.keyboard.down('Shift');
  for (let i = 0; i < 4; i++) await page.clock.fastForward(100);
  await page.keyboard.up('d');
  await page.keyboard.up('Shift');
  assert.equal(await status.getAttribute('data-dash'), 'ready');
  const before = await meter(page);

  // Pause between input and its first tick. Neither that edge nor paused input may fire.
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  await page.clock.fastForward(100);
  assert(await paused.isVisible());
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  await page.clock.fastForward(50);
  assert.equal(await meter(page), before);
  assert.equal(await status.getAttribute('data-dash'), 'ready');

  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.clock.fastForward(50);
  assert.equal(await status.getAttribute('data-dash'), 'active');
  assert.equal(await meter(page), before - 12);
  await page.keyboard.press('Escape');
  await page.clock.fastForward(100);
  assert(await paused.isVisible());
  await page.clock.fastForward(1800);
  await page.keyboard.press('Escape');
  await page.clock.fastForward(50);
  assert.equal(await status.getAttribute('data-dash'), 'active', 'pause preserved the paid dash');

  await page.mouse.down({ button: 'right' });
  await page.clock.fastForward(50);
  assert.equal(await meter(page), before - 31, 'Counterjet still fires during Dash');
  assert(await page.locator('#counterjet-cooldown').isVisible());
  assert.equal(await status.getAttribute('data-dash'), 'cooldown', 'recoil ended Dash early');
  const clock = await status.textContent();
  assert.match(clock!, /\d/);
  await page.mouse.up({ button: 'right' });
  for (let i = 0; i < 6; i++) await page.clock.fastForward(100);
  assert.notEqual(await status.textContent(), clock, 'recovery advances in combat');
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
    await page.clock.install();
    const mouseErrors = await begin(page, url);
    await page.mouse.move(640, 250);
    await page.mouse.down({ button: 'right' });
    await waitForWater(page, 281);
    const cooldown = page.locator('#counterjet-cooldown');
    await cooldown.waitFor();
    assert.equal(await cooldown.textContent(), '', 'only a ring, no timer text');
    await page.mouse.up({ button: 'right' });
    await page.mouse.click(640, 250, { button: 'right' });
    await page.keyboard.press('Escape');
    const paused = page.getByRole('heading', { name: 'Shift paused' });
    await paused.waitFor();
    await page.waitForTimeout(1400);
    assert.equal(await meter(page), 281, 'the second click did not spend water');
    await page.keyboard.press('Escape');
    await paused.waitFor({ state: 'hidden' });
    await cooldown.waitFor(); // Combat time, not elapsed time in the pause menu.
    await cooldown.waitFor({ state: 'hidden' });
    assert.equal(await meter(page), 281, 'early press was not queued');
    await page.mouse.down({ button: 'right' });
    await waitForWater(page, 262);
    await cooldown.waitFor({ state: 'hidden' });
    assert.equal(await meter(page), 262, 'holding past cooldown did not repeat');
    await page.mouse.up({ button: 'right' });
    await page.mouse.down({ button: 'left' });
    await page.waitForFunction(
      () => document.querySelector<HTMLProgressElement>('#water-meter')!.value < 262,
    );
    const before = await meter(page);
    await page.mouse.down({ button: 'right' });
    await cooldown.waitFor();
    await page.mouse.up({ button: 'left' });
    await cooldown.waitFor({ state: 'hidden' });
    const after = await meter(page);
    assert(before - after >= 19 && before - after < 38, 'chord fires one paid shot while spraying');
    await page.mouse.up({ button: 'right' });
    await page.waitForTimeout(140);
    assert.equal(await meter(page), after, 'releasing the chord cannot fire again');
    await dashAndRecoil(page);
    assert.deepEqual(mouseErrors, []);
    await page.close();

    const touch = await browser.newPage({
      viewport: { width: 390, height: 740 },
      hasTouch: true,
      isMobile: true,
    });
    const touchErrors = await begin(touch, new URL('?short=1', url).href);
    const button = touch.locator('.touch-action[data-action="burst"]');
    assert.equal(await button.textContent(), 'Counterjet');
    const bounds = await button.boundingBox();
    assert(bounds, 'the touch burst control must be visible');
    const point = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    const cdp = await touch.context().newCDPSession(touch);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await waitForWater(touch, 281);
    const touchRing = button.locator('.cooldown-ring');
    await touchRing.waitFor();
    assert.equal(await button.textContent(), 'Counterjet', 'touch label stays fixed during reload');
    await touchRing.waitFor({ state: 'hidden' });
    assert.equal(await meter(touch), 281, 'holding touch past recovery did not repeat');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await button.tap();
    await waitForWater(touch, 262);
    const pulse = touch.locator('.touch-action[data-action="pulse"]');
    await pulse.tap();
    await waitForWater(touch, 254);
    await pulse
      .locator('span')
      .filter({ hasText: /Pulse \d+s/ })
      .waitFor();
    assert(await pulse.locator('.item-mark').isVisible(), 'Pulse retains its icon during cooldown');
    assert.deepEqual(touchErrors, []);
    console.log(
      'PASS production Counterjet: fires on press, no repeat or buffering, cooldown freezes on pause, touch tap fires.',
    );
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
