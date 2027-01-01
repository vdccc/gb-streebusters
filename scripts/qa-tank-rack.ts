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
      { width: 360, height: 740 },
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
          // Arrange water levels and report rolls; use real UI for all transactions.
          const fixture = `import {Game as ReserveTestGame} from ${JSON.stringify(gamePath)};
            const step=ReserveTestGame.prototype.step;
            const random=ReserveTestGame.prototype.random;
            ReserveTestGame.prototype.random=function(){
              return this.phase==='upgrade' ? 0.999999 : random.call(this);
            };
            ReserveTestGame.prototype.step=function(dt,input){
              const data=document.documentElement.dataset;
              if(this.phase==='combat') this.timer=Math.min(0.25,this.timer);
              if(this.phase==='prep' && data.qaReserveWater){
                this.player.water=Number(data.qaReserveWater);
                delete data.qaReserveWater;
              }
              if(this.phase==='prep' && data.qaReserveBudget){
                this.points=Number(data.qaReserveBudget);
                delete data.qaReserveBudget;
              }
              return step.call(this,dt,input);
            };`;
          await route.fulfill({ response, body: fixture + '\n' + source });
        });
        const press = async (selector: string) => {
          const control = page.locator(selector).first();
          await (touch ? control.tap() : control.click());
        };
        const openStatus = async () => {
          if (!touch) return;
          const tab = page.locator('#mobile-status-tab');
          if ((await tab.getAttribute('aria-expanded')) !== 'true') await tab.tap();
        };
        const closeStatus = async () => {
          if (!touch) return;
          const close = page.locator('#mobile-status-sheet .mobile-sheet-close');
          if (await close.isVisible()) await close.tap();
        };
        const reserve = async (count: number, limit: number) => {
          const label = `${count}/${limit}`;
          await page.waitForFunction(
            (label) =>
              document.querySelector('#dash-reserve-value')?.textContent === label &&
              document.querySelector('.tank-rack strong')?.textContent === label,
            label,
          );
          assert.equal(await page.locator('#dash-reserve-segments > use').count(), limit);
          assert.equal(await page.locator('#dash-reserve-segments > [data-filled=true]').count(), count);
        };
        const meter = page.locator('#water-meter');
        const water = async (liters: number) => {
          await page.evaluate((liters) => {
            document.documentElement.dataset.qaReserveWater = String(liters);
          }, liters);
          await page.waitForFunction(() => !document.documentElement.dataset.qaReserveWater);
          assert.equal(await meter.evaluate((el: HTMLProgressElement) => el.value), Math.ceil(liters));
        };
        const use = page.locator('#use-tank');
        const budget = async (points: number) => {
          await page.waitForFunction(
            (value) =>
              document.querySelector('#civic-points')?.textContent === value &&
              document.querySelector('#dash-points-value')?.textContent === value,
            String(points),
          );
        };
        await page.goto(url);
        await press('#start-run');
        await page.locator('#hud[data-phase="prep"]').waitFor();
        await reserve(0, 5);
        await budget(36);
        await openStatus();
        const buyAll = page.locator('#buy-all-tanks');
        const single = await page.locator('#buy-tank').boundingBox();
        const bulk = await buyAll.boundingBox();
        assert(single && bulk && single.x >= 0 && single.x + single.width <= bulk.x);
        assert(single.height >= 44 && bulk.height >= 44 && single.y === bulk.y);
        assert.equal(await buyAll.locator('b').textContent(), '36 CP');
        await press('#buy-tank');
        await budget(24);
        for (const liters of [300, 299.8]) {
          await water(liters);
          assert(await use.isDisabled());
          if (!touch) await page.keyboard.press('r');
          await use.dispatchEvent('click');
          await reserve(1, 5);
        }
        await water(220);
        assert(await use.isEnabled());
        if (touch) await press('#use-tank');
        else await page.keyboard.press('r');
        await reserve(0, 5);
        assert.equal(await meter.evaluate((el: HTMLProgressElement) => el.value), 260);
        await press('#buy-tank');
        await budget(12);

        for (let limit = 6; limit <= 8; limit++) {
          await closeStatus();
          await press('#skip-prep');
          const card = page.getByRole('button', { name: /Reserve Rack/i });
          await card.waitFor();
          await (touch ? card.tap() : card.click());
          await page.locator('#hud[data-phase=prep]').waitFor();
          await reserve(1, limit);
          await page.locator('#gadget-1[data-kind=reserve]').waitFor({ state: 'attached' });
          assert.equal(await page.locator('#dash-gadget-rank-1').textContent(), String(limit - 5));
        }
        await page.evaluate(() => (document.documentElement.dataset.qaReserveBudget = '120'));
        await budget(120);
        await openStatus();
        assert.equal(await buyAll.locator('b').textContent(), '84 CP');
        await press('#buy-all-tanks');
        await reserve(8, 8);
        await budget(36);
        assert(await buyAll.isDisabled());
        assert(await page.locator('#buy-tank').isDisabled());
        if (!touch) {
          const segments = await page.locator('#dash-reserve-segments > use').evaluateAll((uses) =>
            uses.map((use) => {
              const { width, left, right } = use.getBoundingClientRect();
              return { width, left, right };
            }),
          );
          const value = await page.locator('#dash-reserve-value').boundingBox();
          assert(value && segments[7].right < value.x);
          for (const [i, segment] of segments.entries()) {
            assert(segment.width >= 6);
            if (i) assert(segment.left - segments[i - 1].right >= 2);
          }
        }

        await water(100);
        if (touch) await press('#use-tank');
        else {
          await page.keyboard.down('r');
          await page.keyboard.down('r'); // Repeat must not spend a second bottle.
          await page.keyboard.up('r');
        }
        await reserve(7, 8);
        assert.equal(await meter.evaluate((el: HTMLProgressElement) => el.value), 140);
        assert.equal(await page.locator('#water-value').textContent(), '140');
        await budget(36);

        await closeStatus();
        await press('#pause-game');
        await press('#pause-restart');
        await page.locator('#hud[data-phase=prep]').waitFor();
        await reserve(0, 5);
        assert(await use.isDisabled());
        assert.equal(await meter.evaluate((el: HTMLProgressElement) => el.value), 300);
        await openStatus();
        await press('#buy-all-tanks');
        await reserve(3, 5);
        await budget(0);
        assert(await buyAll.isDisabled());
        assert(await page.locator('#buy-tank').isDisabled());
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
        assert.deepEqual(failures, []);
        console.log(
          `PASS ${viewport.width}×${viewport.height}: full gauge, +40 L, and 5→8 reserve slots`,
        );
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
