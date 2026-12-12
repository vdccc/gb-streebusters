import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const binary = process.env.CHROMIUM_PATH || chromium.executablePath();
const server = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' });
try {
  const address = server.httpServer.address();
  assert(address && typeof address !== 'string');
  const browser = await chromium.launch({
    executablePath: binary,
    args: ['--enable-unsafe-swiftshader'],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 820, height: 390 },
      hasTouch: true,
      isMobile: true,
    });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const cs = await page.context().newCDPSession(page);
    const tap = (selector: string) => page.locator(selector).tap();
    const camera = (mode: string) => page.locator(`#street[data-camera=${mode}]`).waitFor();
    const touch = (type: 'touchStart' | 'touchEnd', x?: number, y?: number) =>
      cs.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: x === undefined ? [] : [{ x, y: y!, id: 1 }],
      });
    const dot = () =>
      page.locator('#prototype-position').evaluate((node) => (node as HTMLElement).offsetTop);
    await page.goto(`http://127.0.0.1:${address.port}/?district=expanded`);
    await camera('depot');
    await tap('#depot-gate');
    await camera('follow');
    await page.locator('#prototype-meters').waitFor();
    assert(await page.locator('#field-cluster').isVisible());
    assert.equal(await page.locator('#prototype-meters span').count(), 1);
    const build = page.locator('#build-tools');
    await tap('.build-button[data-kind=sprinkler]');
    await build.and(page.locator('[data-placement=ready][data-preview=valid]')).waitFor();
    assert(Number(await build.getAttribute('data-options')) > 0);
    const middle = [410, 195] as const;
    await page.touchscreen.tap(...middle); // The worker is standing on this tile.
    await build.and(page.locator('[data-placement=confirm][data-preview=blocked]')).waitFor();
    assert(!(await page.getByText('This tile is unavailable.', { exact: true }).isVisible()));
    if (process.env.QA_TOUCH_SCREENSHOTS)
      await page.screenshot({ path: '/tmp/sb-placement-blocked-confirm.png' });
    await page.touchscreen.tap(...middle); // A second street tap is still only a preview.
    assert(!(await page.getByText('This tile is unavailable.', { exact: true }).isVisible()));
    assert.equal(await page.locator('#civic-points').textContent(), '36');
    await tap('#placement-confirm');
    await page.getByText('This tile is unavailable.', { exact: true }).waitFor();
    assert.equal(await page.locator('#civic-points').textContent(), '36');

    // The street two tiles east of spawn is clear; the follow camera's half-height is 7.4.
    await page.touchscreen.tap(Math.round(410 + (2 * 390) / 14.8), 195);
    await build.and(page.locator('[data-placement=confirm][data-preview=valid]')).waitFor();
    if (process.env.QA_TOUCH_SCREENSHOTS)
      await page.screenshot({ path: '/tmp/sb-placement-confirm.png' });
    assert.equal(await page.locator('#civic-points').textContent(), '36');
    await tap('#placement-confirm');
    await page.waitForFunction(() => document.getElementById('civic-points')!.textContent === '18');
    assert(await page.locator('#placement-confirm').isDisabled());
    await tap('#placement-cancel');
    await build.and(page.locator('[data-placement=choose]')).waitFor();
    await tap('#map-view');
    await camera('district');
    await page.locator('#prototype-position').waitFor();
    const initial = await dot();
    const paused = await page.locator('#wave-clock').textContent();
    await page.waitForTimeout(1250);
    assert.equal(await page.locator('#wave-clock').textContent(), paused);
    if (process.env.QA_TOUCH_SCREENSHOTS) await page.screenshot({ path: '/tmp/sb-expanded-map.png' });

    await tap('#map-view');
    await camera('follow');
    const pad = await page.locator('#hud .touch-pad').boundingBox();
    assert(pad);
    await touch('touchStart', Math.round(pad.x + pad.width / 2), Math.round(pad.y + pad.height - 4));
    await page.waitForTimeout(4500);
    await touch('touchEnd');
    if (process.env.QA_TOUCH_SCREENSHOTS) await page.screenshot({ path: '/tmp/sb-expanded-prep.png' });

    await tap('#map-view');
    await camera('district');
    await page.locator('#prototype-position').waitFor();
    const traveled = (await dot()) - initial;
    assert(
      traveled > 65,
      `Expected travel beyond old southern arena edge, got ${traveled}px on overview`,
    );
    await tap('#map-view');
    await camera('follow');

    await tap('#skip-prep');
    await page.locator('#hud[data-phase=combat]').waitFor();
    await page.locator('#prototype-meters').waitFor();
    await page.locator('#build-tools').waitFor({ state: 'hidden' });
    await touch('touchStart', 570, 160);
    await page.waitForFunction(
      () => document.querySelector<HTMLProgressElement>('#water-meter')!.value < 98,
    );
    await touch('touchEnd');
    const marker = await page.locator('#prototype-warning').boundingBox();
    const status = await page.locator('#call-status').boundingBox();
    const clock = await page.locator('.shift-clock').boundingBox();
    for (const control of [clock, status]) {
      if (
        marker &&
        control &&
        marker.x < control.x + control.width &&
        marker.x + marker.width > control.x
      )
        assert(
          marker.y >= control.y + control.height,
          'call direction marker covers the clock or call status',
        );
    }
    if (process.env.QA_TOUCH_SCREENSHOTS) await page.screenshot({ path: '/tmp/sb-expanded-combat.png' });
    await tap('#pause-game');
    await page.getByRole('heading', { name: 'Shift paused' }).waitFor();
    await tap('#pause-menu');
    await page.locator('#depot-gate').waitFor();

    assert.deepEqual(errors, []);
    console.log(
      `PASS expanded district: selection hints, attempted placement, follow camera, map pause, traveled ${traveled}px past the old arena, combat and return to menu.`,
    );
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
