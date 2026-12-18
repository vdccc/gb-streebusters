import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright-core';
import { createServer } from 'vite';

const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' });
await server.listen();

async function fixture(page: Page) {
  // Seed the offer and clear the runway only; movement uses the real controls and ticks.
  await page.route('**/src/main.ts', async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    const gamePath = source.match(/from ["']([^"']*\/game\.ts(?:\?[^"']*)?)["']/)?.[1];
    assert(gamePath);
    const setup = `
      import { Game as KickturnFixture } from ${JSON.stringify(gamePath)};
      const step = KickturnFixture.prototype.step;
      KickturnFixture.prototype.step = function(dt, input) {
        if (!window.kickturnFixture) {
          window.kickturnFixture = this;
          this.nextWave();
          this.timer = 999;
          this.scenery.props.length = 0;
          this.scenery.blocked = () => false;
          for (const tile of this.map.tiles) tile.solid = false;
          this.survivors.xp = 200;
          this.survivors.drawSeed = (23 ^ 0x7265656c) >>> 0;
          this.survivors.tick(dt, this.player, [], () => {});
          while (this.openFieldDraft()) {
            if (this.survivors.choices.includes('kickturn')) {
              this.closeFieldDraft();
              break;
            }
            this.chooseFieldCard(this.survivors.choices[0]);
          }
        }
        const water = this.player.water;
        step.call(this, dt, input);
        if (!input.glide && Math.abs(water - this.player.water - 4) < 1e-6) {
          window.kickturnPaid = (window.kickturnPaid || 0) + 1;
        }
      };
    `;
    await route.fulfill({ response, body: setup + source });
  });
}

const url = server.resolvedUrls?.local[0];
assert(url);

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
  args: ['--enable-unsafe-swiftshader'],
});
try {
  for (const touch of [false, true]) {
    const page = await browser.newPage({
      viewport: touch ? { width: 390, height: 740 } : { width: 1366, height: 768 },
      hasTouch: touch,
      isMobile: touch,
    });
    try {
      page.setDefaultTimeout(7500);
      const issues: string[] = [];
      page.on('pageerror', (e) => issues.push(e.message));
      await fixture(page);
      await page.goto(new URL('?short=1', url).href);
      await (touch ? page.locator('#start-prep').tap() : page.locator('#start-prep').click());
      await page.locator('#field-upgrades').waitFor();
      const turns = page.locator('#dash-kickturns');
      await page.waitForFunction(
        () => document.getElementById('dash-kickturns')?.textContent === 'TURN 1',
      );
      if (touch) await page.locator('#field-upgrades').tap();
      else await page.keyboard.press('f');
      const card = page.locator('[data-field-card="kickturn"]');
      await card.waitFor();
      assert.match(await card.innerText(), /RANK 2\/2/);
      assert.match(await card.innerText(), /Unlimited Kickturns per glide/);
      if (touch) await card.tap();
      else await card.click();
      await page.waitForFunction(
        () => document.getElementById('dash-kickturns')?.textContent === 'TURN ∞',
      );
      assert(await turns.isVisible());
      const speed = () =>
        page.waitForFunction(() => (window as any).kickturnFixture.player.glideVelocity.x > 11);
      if (!touch) {
        await page.keyboard.down('d');
        await page.keyboard.down('Shift');
        await speed();
        await page.keyboard.up('d');
        await page.keyboard.up('Shift');
        await page.keyboard.down('a');
      } else {
        const cdp = await page.context().newCDPSession(page);
        const pad = await page.locator('.touch-pad').boundingBox();
        const glide = await page.locator('[data-action="glide"]').boundingBox();
        assert(pad && glide);
        const touchEvent = (
          type: 'touchStart' | 'touchEnd',
          touchPoints: { id: number; x: number; y: number }[],
        ) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
        await touchEvent('touchStart', [
          { id: 1, x: pad.x + 0.88 * pad.width, y: pad.y + pad.height / 2 },
          { id: 2, x: glide.x + glide.width / 2, y: glide.y + glide.height / 2 },
        ]);
        try {
          await speed();
        } catch (e) {
          console.log(
            await page.evaluate(() => ({
              player: (window as any).kickturnFixture.player,
              held: document.querySelector('[data-action="glide"]')?.className,
            })),
          );
          throw e;
        }
        await touchEvent('touchEnd', []);
        await touchEvent('touchStart', [
          { id: 3, x: pad.x + 0.12 * pad.width, y: pad.y + pad.height / 2 },
        ]);
      }
      try {
        await page.waitForFunction(() => (window as any).kickturnPaid === 1);
      } catch (e) {
        console.log(
          await page.evaluate(() => ({
            player: (window as any).kickturnFixture.player,
            held: document.querySelector('[data-action="glide"]')?.className,
            text: document.getElementById('dash-kickturns')?.textContent,
          })),
        );
        throw e;
      }
      assert.equal(await turns.textContent(), 'TURN ∞');
      assert.deepEqual(issues, []);
      console.log(
        `PASS ${touch ? 'touch' : 'desktop'}: unlocked unlimited Kickturns and paid 4 L using the real controls`,
      );
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
  await server.close();
}
