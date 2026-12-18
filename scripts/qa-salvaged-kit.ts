import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright-core';
import { createServer } from 'vite';

const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' });
await server.listen();

// Seed only the unusual late-game pickup so that the production Bench UI,
// gate and one-time craft can be checked without replaying six waves.
async function seedPart(page: Page) {
  await page.route('**/src/main.ts', async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    const gamePath = source.match(/from ["']([^"']*\/game\.ts(?:\?[^"']*)?)["']/)?.[1];
    assert(gamePath);
    const driver = `import {Game as SalvageQAGame} from ${JSON.stringify(gamePath)};
      const step=SalvageQAGame.prototype.step;
      let offered=false;
      let prepared=false;
      window.addEventListener('qa:recover-impeller',()=>offered=true);
      SalvageQAGame.prototype.step=function(dt,input){
        if(!prepared && this.phase==='prep'){
          prepared=true;
          this.timer=40;
        }
        if(offered && this.phase==='prep') {
          offered=false;
          this.survivors.dropImpeller(this.player);
        }
        return step.call(this,dt,input);
      };`;
    await route.fulfill({ response, body: driver + '\n' + source });
  });
}
try {
  const url = server.resolvedUrls?.local[0];
  assert(url);
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
    args: ['--enable-unsafe-swiftshader'],
  });
  try {
    for (const [width, height, touch, choice] of [
      [1280, 720, false, 'pump'],
      [390, 740, true, 'clutch'],
      [568, 320, true, 'pump'],
    ] as const) {
      const page = await browser.newPage({
        viewport: { width, height },
        hasTouch: touch,
        isMobile: touch,
      });
      page.setDefaultTimeout(14_000);
      const errors: Error[] = [];
      page.on('pageerror', (error) => errors.push(error));
      await seedPart(page);
      await page.goto(new URL('?short=1', url).href);
      await page.locator('#start-prep').click();
      const open = page.getByRole('button', { name: 'Fitting Bench' });
      await open.click();
      const bench = page.getByRole('dialog', { name: 'Fitting Bench' });
      const back = bench.getByRole('button', { name: 'Back to prep' });
      const status = page.locator('#impeller-status');
      await bench.waitFor();
      assert(await status.isHidden(), 'no starter impeller');
      await back.click();
      await page.evaluate(() => window.dispatchEvent(new CustomEvent('qa:recover-impeller')));
      await page.getByText('Salvaged Impeller recovered.', { exact: false }).waitFor();
      await open.click();
      await page.getByText('One part, one permanent fitting.', { exact: true }).waitFor();
      await page.locator(`[data-impeller="${choice}"]`).click();
      await page
        .getByText(choice === 'pump' ? 'Booster Pump installed.' : 'Ram Clutch installed.')
        .waitFor();
      assert(await page.locator('[data-impeller="pump"]').isDisabled());
      assert(await page.locator('[data-impeller="clutch"]').isDisabled());
      assert(await back.evaluate((element) => document.activeElement === element));
      await back.click();
      await page.getByRole('button', { name: 'End prep' }).click();
      await open.waitFor({ state: 'hidden' });
      assert.deepEqual(errors, []);
      console.log(
        `PASS ${width}×${height}: pickup, ${choice} Bench install, no second craft, back to prep and combat`,
      );
      await page.close();
    }
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
