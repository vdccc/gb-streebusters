import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' });
await server.listen();
try {
  const url = server.resolvedUrls?.local[0];
  assert(url);
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
    args: ['--enable-unsafe-swiftshader'],
  });
  try {
    for (const viewport of [
      { width: 1366, height: 768 },
      { width: 390, height: 740 },
      { width: 740, height: 390 },
    ]) {
      const touch = viewport.width < 1000;
      const page = await browser.newPage({ viewport, hasTouch: touch, isMobile: touch });
      page.setDefaultTimeout(15_000);
      const failures: string[] = [];
      page.on('pageerror', (error) => failures.push(error.message));
      try {
        await page.route('**/src/main.ts', async (route) => {
          const response = await route.fetch();
          const source = await response.text();
          const gamePath = source.match(/from ["']([^"']*\/game\.ts(?:\?[^"']*)?)["']/)?.[1];
          assert(gamePath);
          // Arrange reproducible damage and a nearly elapsed first wave. All purchases use real UI.
          const fixture = `import {Game as RepairTestGame} from ${JSON.stringify(gamePath)};
            const step=RepairTestGame.prototype.step;
            let arranged=false;
            RepairTestGame.prototype.step=function(dt,input){
              if(this.phase==='combat' && this.wave===1 && !arranged){
                this.player.hp=50;
                this.timer=Math.min(0.5,this.timer);
                arranged=true;
              }
              return step.call(this,dt,input);
            };`;
          await route.fulfill({ response, body: fixture + '\n' + source });
        });
        const press = async (selector: string) => {
          const control = page.locator(selector).first();
          await (touch ? control.tap() : control.click());
        };
        const waitForStatus = async (site: string, health: number, points?: number) => {
          const status = page.locator(`#${site}-repair-status`);
          await status
            .filter({ hasText: new RegExp(`^${health}/100 HP · ${points ?? '\\d+'} CP available$`) })
            .waitFor();
          return Number((await status.textContent())?.match(/(\d+) CP available/)?.[1]);
        };

        await page.goto(url);
        await press('#start-run');
        await press('#open-bench');
        await waitForStatus('bench', 100, 36);
        assert(await page.locator('#bench [data-mech-repair]').isDisabled());
        await press('#close-bench');
        await press('#skip-prep');
        await page.locator('#hud[data-phase=combat]').waitFor();
        assert(!(await page.locator('[data-mech-repair]').first().isVisible()));

        const points = await waitForStatus('upgrade', 50);
        assert(points >= 24);
        await press('#upgrade [data-mech-repair]');
        await waitForStatus('upgrade', 75, points - 12);
        assert.equal(await page.locator('#upgrade .upgrade-choice').count(), 3);
        await press('#upgrade .upgrade-choice');
        await page.locator('#hud[data-phase=prep]').waitFor();
        await press('#open-bench');
        await waitForStatus('bench', 75, points - 12);
        await press('#bench [data-mech-repair]');
        await waitForStatus('bench', 100, points - 24);
        const repair = page.locator('#bench [data-mech-repair]');
        assert(await repair.isDisabled());
        const rect = await repair.boundingBox();
        assert(rect && rect.x >= 0 && rect.x + rect.width <= viewport.width);
        assert(!touch || rect.height >= 44);
        await press('#close-bench');
        assert.equal(
          await page.locator('#health-meter').evaluate((node: HTMLProgressElement) => node.value),
          100,
        );
        assert.deepEqual(failures, []);
        console.log(`PASS ${viewport.width}×${viewport.height}: wave report and Bench repairs`);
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
