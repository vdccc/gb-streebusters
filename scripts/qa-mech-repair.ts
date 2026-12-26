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
      { width: 2048, height: 1100 },
      { width: 1366, height: 768 },
      { width: 390, height: 740 },
      { width: 740, height: 390 },
      { width: 320, height: 600 },
      { width: 568, height: 320 },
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
              if(this.phase==='prep' && this.wave===2 && document.documentElement.dataset.qaRepairBudget){
                this.points=Number(document.documentElement.dataset.qaRepairBudget);
                delete document.documentElement.dataset.qaRepairBudget;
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
        const repair = page.locator('#repair-mech');
        const healthMeter = page.locator('#health-meter');
        const cockpitHP = () => healthMeter.evaluate((node: HTMLProgressElement) => node.value);
        const availableCP = () => page.locator('#civic-points').textContent();
        const changeBudget = (value: number) =>
          page.evaluate((points) => {
            document.documentElement.dataset.qaRepairBudget = String(points);
          }, value);

        await page.goto(url);
        await press('#start-run');
        await page.locator('#hud[data-phase="prep"]').waitFor();
        assert(await repair.isHidden(), 'no repair control at full health');
        await press('#skip-prep');
        await page.locator('#hud[data-phase=combat]').waitFor();
        assert(await repair.isHidden(), 'no repair control during combat');

        const points = await waitForStatus('upgrade', 50);
        assert(points >= 24);
        const service = page.locator('#upgrade [data-mech-repair]');
        assert.equal(await service.getAttribute('aria-describedby'), 'upgrade-repair-status');
        assert.equal(await service.getAttribute('aria-label'), 'Repair mech: restore 25 HP for 12 CP');
        await press('#upgrade [data-mech-repair]');
        await waitForStatus('upgrade', 75, points - 12);
        assert.equal(await page.locator('#upgrade .upgrade-choice').count(), 3);
        await press('#upgrade .upgrade-choice');
        await page.locator('#hud[data-phase=prep]').waitFor();
        await repair.waitFor();
        assert.match((await repair.textContent())!, /\+25 HP · 12 CP/);
        assert.equal(await cockpitHP(), 75);
        assert.equal(await page.locator('#health-value').textContent(), '75');
        assert.equal(await availableCP(), String(points - 12));
        const rect = await repair.boundingBox();
        const dial = await page.locator('#health-back').boundingBox();
        const bench = await page.locator('#open-bench').boundingBox();
        assert(rect && dial && bench && rect.x >= 0 && rect.x + rect.width <= viewport.width);
        assert(Math.abs(rect.x + rect.width / 2 - (dial.x + dial.width / 2)) < 1);
        assert(rect.y + rect.height < dial.y);
        assert(dial.y - (rect.y + rect.height) < 38);
        assert(bench.x + bench.width <= rect.x, 'Bench and Repair must not overlap');
        assert(!touch || (rect.width >= 44 && rect.height >= 44));
        await changeBudget(11);
        await page.getByText('Need 12 CP', { exact: true }).waitFor();
        assert(await repair.isDisabled());
        await changeBudget(points - 12);
        await repair.filter({ hasText: '+25 HP · 12 CP' }).waitFor();
        await press('#pause-game');
        await page.locator('#resume-game').waitFor();
        // Even a queued click delivered behind the dialog must not spend CP.
        await repair.dispatchEvent('click');
        assert.equal(await cockpitHP(), 75, 'no repairs while paused');
        await press('#resume-game');
        await page.locator('#resume-game').waitFor({ state: 'hidden' });
        assert.equal(await cockpitHP(), 75);
        assert.equal(await availableCP(), String(points - 12));
        await press('#repair-mech');
        await repair.waitFor({ state: 'hidden' });
        assert.equal(await cockpitHP(), 100);
        assert.equal(await availableCP(), String(points - 24));
        assert.equal(await page.locator('#health-value').textContent(), '100');
        assert.equal(await page.locator('#dash-points-value').textContent(), String(points - 24));
        assert.deepEqual(failures, []);
        console.log(`PASS ${viewport.width}×${viewport.height}: wave report and centered prep Repair`);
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
