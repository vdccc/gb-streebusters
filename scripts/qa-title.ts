import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const server = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' });
const listen = server.httpServer.address();
assert(listen && typeof listen === 'object');
const base = `http://127.0.0.1:${listen.port}/?district=expanded`;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
  args: ['--enable-unsafe-swiftshader'],
});
try {
  const layouts = [
    { name: 'desktop', width: 1220, height: 740, touch: false },
    { name: 'landscape', width: 740, height: 360, touch: true },
    { name: 'portrait', width: 360, height: 740, touch: true },
  ];
  for (const { name, width, height, touch } of layouts) {
    const page = await browser.newPage({
      viewport: { width, height },
      hasTouch: touch,
      isMobile: touch,
    });
    try {
      const errors: string[] = [];
      page.on('pageerror', (err) => errors.push(err.message));
      await page.goto(base);
      await page.locator('#street[data-camera=depot]').waitFor();
      const gate = page.locator('#depot-gate');
      const menu = page.locator('#depot-menu');
      const depotWater = page.locator('#depot-water');
      const assertGate = async () => {
        const rect = await gate.boundingBox();
        assert(
          rect &&
            rect.y >= 0 &&
            rect.x >= 0 &&
            rect.x + rect.width <= width &&
            rect.y + rect.height <= height &&
            rect.height >= 43.9,
          `${name}: unusable gate ${JSON.stringify(rect)}`,
        );
      };
      await assertGate();
      assert(await page.locator('#hud').isHidden());
      assert(
        await page.evaluate(() => {
          const street = document.querySelector<HTMLCanvasElement>('#street')!;
          return (
            street.width >= street.clientWidth && getComputedStyle(street).imageRendering !== 'pixelated'
          );
        }),
      );
      if (process.env.QA_TOUCH_SCREENSHOTS) await page.screenshot({ path: `/tmp/sb-depot-${name}.png` });
      const testX = Math.floor(width * 0.53),
        testY = Math.floor(height * 0.55);
      if (touch) {
        const cs = await page.context().newCDPSession(page);
        await cs.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x: testX, y: testY }],
        });
        await page.waitForFunction(
          () => document.querySelector<HTMLProgressElement>('#depot-water')!.value < 98,
        );
        await cs.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        const beforeGlide = await depotWater.evaluate((p: HTMLProgressElement) => p.value);
        const glide = await page.locator('#depot [data-action="glide"]').boundingBox();
        assert(glide);
        await cs.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [
            { x: Math.round(glide.x + glide.width / 2), y: Math.round(glide.y + glide.height / 2) },
          ],
        });
        try {
          await page.waitForFunction(
            (before) => document.querySelector<HTMLProgressElement>('#depot-water')!.value <= before - 7,
            beforeGlide,
          );
        } finally {
          await cs.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        }
      } else {
        await page.mouse.move(testX, testY);
        await page.mouse.down();
        await page.waitForFunction(
          () => document.querySelector<HTMLProgressElement>('#depot-water')!.value < 98,
        );
        await page.mouse.up();
        const low = await depotWater.evaluate((p: HTMLProgressElement) => p.value);
        // Screen-relative right is also mostly east with the depot's angled camera.
        await page.keyboard.down('d');
        try {
          await page.waitForFunction(
            (min) => document.querySelector<HTMLProgressElement>('#depot-water')!.value > min,
            low,
          );
        } finally {
          await page.keyboard.up('d');
        }
      }
      if (touch) await menu.tap();
      else await menu.click();
      await page.locator('#street[data-camera=attract]').waitFor();
      for (const selector of ['#start-run', '#start-short', '#open-settings']) {
        const button = await page.locator(selector).boundingBox();
        assert(button && button.y + button.height <= height, `${name}: clipped ${selector}`);
        if (selector !== '#open-settings') assert(button.height >= 44, name);
      }
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name);
      if (process.env.QA_TOUCH_SCREENSHOTS)
        await page.screenshot({ path: `/tmp/sb-title-final-${name}.png` });
      await page.locator('#return-depot').click();
      await assertGate();
      if (touch) await gate.tap();
      else await page.keyboard.press('Enter');
      await page.locator('#hud[data-phase=prep]').waitFor();
      assert(await page.locator('#depot').isHidden());
      assert.equal(
        await page.locator('#water-meter').evaluate((p: HTMLProgressElement) => p.value),
        100,
      );
      await page.locator('.build-button[data-kind=tap]').click();
      await page.locator('#build-tools[data-placement=ready]').waitFor();
      const bounds = await page.locator('#build-tools').boundingBox();
      assert(
        bounds &&
          bounds.x >= 0 &&
          bounds.x + bounds.width <= width &&
          bounds.y >= 0 &&
          bounds.y + bounds.height <= height,
        `${name}: clipped gear belt`,
      );
      if (touch) {
        assert(await page.locator('#placement-confirm').isDisabled());
        await page.locator('#placement-cancel').tap();
      } else {
        assert(await page.locator('#placement-confirm').isHidden());
        await page.locator('#placement-cancel').click();
      }
      await page.locator('#skip-prep').click();
      await page.getByText('Defend Market Square', { exact: true }).waitFor();
      assert.equal(await page.locator('#call-missed').textContent(), '0/3 calls lost');
      assert.deepEqual(errors, []);
      console.log(`PASS depot ${name}: optional practice, accessible gate, and fresh first wave`);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
  await server.close();
}
