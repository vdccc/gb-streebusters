import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const server = await preview({
  preview: { host: '127.0.0.1', port: 0 },
  logLevel: 'silent',
});
try {
  const address = server.httpServer.address();
  assert(address && typeof address !== 'string');
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
    args: ['--enable-unsafe-swiftshader'],
  });
  const errors: string[] = [];
  try {
    for (const touch of [false, true]) {
      const page = await browser.newPage({
        viewport: touch ? { width: 820, height: 390 } : { width: 1366, height: 768 },
        isMobile: touch,
        hasTouch: touch,
      });
      page.setDefaultTimeout(40_000);
      page.on('pageerror', (err) => errors.push(err.message));
      page.on('console', (m) => {
        if (m.type() === 'error' && /three|webgl|shader/i.test(m.text())) errors.push(m.text());
      });
      try {
        await page.goto(`http://127.0.0.1:${address.port}/?short=1`);
        const prep = page.locator('#start-prep');
        await (touch ? prep.tap() : prep.click());
        const street = page.locator('#street');
        const endPrep = page.getByRole('button', { name: 'End prep' });
        if (touch) await endPrep.tap();
        else await endPrep.click();
        if (!touch) {
          await page.getByRole('button', { name: 'Map', exact: true }).click();
          await street.and(page.locator('[data-camera=district]')).waitFor();
        }
        const alert = page.getByRole('status').and(page.locator('#landing-alert'));
        await alert.filter({ hasText: 'South quay · Ship inbound' }).waitFor();
        const inbound = await alert.boundingBox();
        assert(inbound && inbound.x >= 0 && inbound.x + inbound.width <= page.viewportSize()!.width);
        await alert.filter({ hasText: 'South quay · Ramp down' }).waitFor();
        await alert.filter({ hasText: 'West quay · Ship inbound' }).waitFor();
        await alert.filter({ hasText: 'West quay · Ramp down' }).waitFor();
        if (!touch && process.env.QA_LANDING_SCREENSHOT)
          await page.screenshot({ path: process.env.QA_LANDING_SCREENSHOT });
        await alert.waitFor({ state: 'hidden' });
      } finally {
        await page.close();
      }
    }
    assert.deepEqual(errors, []);
    console.log(
      'PASS desktop and touch: production ship approach, readable dock warning and west ramp down.',
    );
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
