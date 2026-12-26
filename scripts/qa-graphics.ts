import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, type Page } from 'playwright-core';
import { preview } from 'vite';
import { warmedScene } from './qa-scene';

const viewport = { width: 800, height: 500 };

async function measure(page: Page) {
  return page.evaluate(
    () =>
      new Promise<{ fps: number; p95Ms: number }>((resolve) => {
        let start = 0;
        let last = 0;
        const deltas: number[] = [];
        const frame = (now: number) => {
          if (!start) start = now;
          if (last) deltas.push(now - last);
          last = now;
          const elapsed = now - start;
          if (elapsed < 2400 || !deltas.length) requestAnimationFrame(frame);
          else {
            deltas.sort((a, b) => a - b);
            resolve({
              fps: Math.round((1000 * deltas.length) / elapsed),
              p95Ms: Math.round(deltas[Math.ceil(deltas.length * 0.95) - 1]),
            });
          }
        };
        requestAnimationFrame(frame);
      }),
  );
}

const server = await preview({
  root: process.env.QA_GAME_ROOT || process.cwd(),
  preview: { host: '127.0.0.1', port: 0 },
  logLevel: 'silent',
});
try {
  const address = server.httpServer.address();
  assert(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}/?short=1`;
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
    args: ['--enable-unsafe-swiftshader'],
  });
  try {
    const baseline = !!process.env.QA_GAME_ROOT;
    if (!baseline) await warmedScene(browser);
    const screenshotDir = process.env.QA_SCREENSHOTS;
    if (screenshotDir) await mkdir(screenshotDir, { recursive: true });
    for (const mode of baseline ? ['baseline'] : ['ultra', 'balanced', 'performance']) {
      const page = await browser.newPage({ viewport, deviceScaleFactor: 1.5 });
      try {
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.goto(url);
        await page.locator('#hud[data-phase="prep"]').waitFor();
        const street = page.locator('#street');
        if (!baseline) {
          await page.keyboard.press('Escape');
          const quality = page.getByLabel('Graphics quality');
          await quality.selectOption(mode);
          await page.getByRole('button', { name: 'Resume shift' }).click();
          await page.reload();
          await page.locator('#hud[data-phase="prep"]').waitFor();
          await page.locator(`#street[data-graphics-tier="${mode}"]`).waitFor();
        }
        await page.getByRole('button', { name: 'End prep' }).click();
        await page.mouse.move(508, 221);
        await page.mouse.down();
        await page.waitForFunction(() => {
          const meter = document.querySelector<HTMLProgressElement>('#water-meter')!;
          return meter.value < meter.max * 0.98;
        });
        const summary = await measure(page);
        if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/${mode}-spray.png` });
        await page.mouse.up();
        if (screenshotDir) {
          await page.waitForTimeout(500);
          await page.screenshot({ path: `${screenshotDir}/${mode}-wet.png` });
        }
        assert.deepEqual(errors, [], 'Graphics mode should not throw browser errors');
        const resolution = await street.evaluate((el: HTMLCanvasElement) => [el.width, el.height]);
        console.log(JSON.stringify({ mode, resolution, ...summary }));
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
