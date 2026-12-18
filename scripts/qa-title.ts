import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const server = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' });
const listen = server.httpServer.address();
assert(listen && typeof listen === 'object');
const base = `http://127.0.0.1:${listen.port}/`;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
  args: ['--enable-unsafe-swiftshader'],
});
try {
  const layouts = [
    { name: 'desktop', width: 1220, height: 740, touch: false },
    { name: 'landscape', width: 740, height: 360, touch: true },
    { name: 'portrait', width: 360, height: 640, touch: true },
    { name: 'small landscape', width: 568, height: 320, touch: true },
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
      await page.addInitScript(() => {
        localStorage.setItem('streetbusters.v1.bonglandiaUnlocked', 'true');
        localStorage.setItem('streetbusters.v1.best', '1234');
      });
      for (const [query, start] of [
        ['?district=expanded', '#start-run'],
        ['?bonglandia=1', '#start-short'],
      ]) {
        await page.goto(base + query);
        await page.locator('#street[data-camera=attract]').waitFor();
        const image = page.locator('img.dispatch-art');
        await image.evaluate((img: HTMLImageElement) => img.decode());
        const natural = await image.evaluate((img: HTMLImageElement) => [
          img.naturalWidth,
          img.naturalHeight,
        ]);
        assert.deepEqual(natural, [400, 200]);
        const bounds = await image.boundingBox();
        assert(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width);
        assert(bounds.y + bounds.height <= height, 'art must fit without scrolling');
        assert(Math.abs(bounds.width - bounds.height * 2) <= 1, 'keep the frame at 2:1');
        if (name === 'desktop') assert.equal(bounds.width, 400);
        for (const selector of ['#start-run', '#start-short', '#open-settings']) {
          const box = await page.locator(selector).boundingBox();
          assert(box && box.y + box.height <= height, `${selector} must stay in view`);
          assert(
            box.x >= bounds.x + bounds.width ||
              box.y >= bounds.y + bounds.height ||
              box.x + box.width <= bounds.x ||
              box.y + box.height <= bounds.y,
            `art must not cover ${selector}`,
          );
        }
        assert.equal(await page.locator('.dispatch-actions button').count(), 2);
        assert.equal(await page.locator('#menu-best').textContent(), '1,234');
        assert.equal(await page.locator('#start-bonglandia, #prototype-link, #depot').count(), 0);
        const choice = page.locator(start);
        if (touch) await choice.tap();
        else await choice.click();
        const prep = page.locator('#start-prep');
        if (touch) await prep.tap();
        else await prep.click();
        await page
          .locator(touch ? '#street[data-camera=follow]' : '#street[data-camera=field]')
          .waitFor();
        await page.locator('#hud[data-phase=prep]').waitFor();
        assert.equal(await page.locator('#wave-number').textContent(), 'Wave 1');
        assert.equal(await page.locator('.objective').count(), 3);
        if (touch) await page.locator('#hud .touch-pad').waitFor();
        await page.locator('#skip-prep').click();
        await page.locator('#hud[data-phase=combat]').waitFor();
      }
      assert.deepEqual(errors, []);
      console.log(`PASS ${name}: old bookmarks and saved unlock return to standard or short campaign`);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
  await server.close();
}
