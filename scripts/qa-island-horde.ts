import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { NOZZLES, NOZZLE_ORDER } from '../src/nozzles';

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
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
    page.setDefaultTimeout(25_000);
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (m) => {
      if (m.type() === 'error' && /three|webgl|shader/i.test(m.text())) errors.push(m.text());
    });
    const short = `http://127.0.0.1:${address.port}/?short=1`;
    await page.goto(short);
    const street = page.locator('#street');
    const select = page.locator('#hose-nozzle');
    await select.waitFor();
    assert.deepEqual(
      await select.locator('option').allTextContents(),
      NOZZLE_ORDER.map((id) => NOZZLES[id].label),
    );
    await street.focus();
    await page.keyboard.press('q');
    assert.equal(await select.inputValue(), 'triple');
    await select.selectOption('wide');
    await page.reload();
    await select.waitFor();
    assert.equal(await select.inputValue(), 'wide');
    await page.getByRole('button', { name: 'Map', exact: true }).click();
    await page.locator('#street[data-camera=district]').waitFor();
    if (process.env.QA_ISLAND_SCREENSHOT) {
      await page.screenshot({ path: process.env.QA_ISLAND_SCREENSHOT });
    }
    await page.getByRole('button', { name: 'Map', exact: true }).click();
    await page.locator('#street[data-camera=field]').waitFor();
    await page.getByRole('button', { name: 'End prep' }).click();
    for (const id of NOZZLE_ORDER) {
      await select.selectOption(id);
      const before = await page.locator('#water-meter').evaluate((e: HTMLProgressElement) => e.value);
      await page.mouse.move(512, 252);
      await page.mouse.down();
      try {
        await page.waitForFunction(
          (value) => document.querySelector<HTMLProgressElement>('#water-meter')!.value < value,
          before - 1,
        );
      } finally {
        await page.mouse.up();
      }
    }
    assert.deepEqual(errors, []);
    console.log('PASS island/horde smoke: full-island map, five firing nozzles, Q and saved loadout');
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
