import assert from 'node:assert/strict';
import { chromium, type Locator, type Page } from 'playwright-core';
import { createServer } from 'vite';

const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' });
await server.listen();

// Leave the late pickup in prep on touch. On desktop, earn it from a wave-seven heavy.
async function seedPart(page: Page) {
  await page.route('**/src/main.ts', async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    const gamePath = source.match(/from ["']([^"']*\/game\.ts(?:\?[^"']*)?)["']/)?.[1];
    assert(gamePath);
    const driver = `import {Game as SalvageQAGame} from ${JSON.stringify(gamePath)};
      const step=SalvageQAGame.prototype.step;
      let offered=false;
      let endWave=false;
      window.addEventListener('qa:report',()=>endWave=true);
      let prepared=false;
      window.addEventListener('qa:recover-impeller',()=>offered=true);
      SalvageQAGame.prototype.step=function(dt,input){
        if(!prepared && this.phase==='prep'){
          prepared=true;
          while(this.wave<7) this.nextWave();
          Object.assign(this.player,{x:0.5,z:-0.5});
          this.timer=40;
        }
        if(offered && this.phase==='prep') {
          offered=false;
          this.survivors.dropImpeller(this.player);
        }
        if(this.wave===7 && this.phase==='combat' && input.pulse) {
          this.fight.spawn('dozer',{x:this.player.x+2.4,z:this.player.z});
          this.enemies.at(-1).hp=1;
        }
        if(endWave && this.phase==='combat') {
          endWave=false;
          this.timer=dt;
        }
        step.call(this,dt,input);
        document.documentElement.dataset.part=this.survivors.impeller;
      };`;
    await route.fulfill({ response, body: driver + '\n' + source });
  });
}

async function salvageHeavy(page: Page, icon: Locator) {
  await page.locator('#skip-prep').click();
  await page.locator('#hud[data-phase=combat]').waitFor();
  await page.keyboard.press('Space');
  await page.locator('html[data-part=ground]').waitFor();
  assert(await icon.isHidden(), 'the ground pickup is not yet in inventory');
  await page.keyboard.down('d');
  try {
    await icon.waitFor();
  } finally {
    await page.keyboard.up('d');
  }
  assert(await page.locator('#hud[data-phase=combat]').isVisible());
  assert(await page.locator('#open-bench').isHidden());
  assert.equal(await page.locator('html').getAttribute('data-part'), 'carried');
  await page.evaluate(() => window.dispatchEvent(new Event('qa:report')));
  await page.locator('#upgrade-choices button').first().click();
  await page.locator('#hud[data-phase=prep]').waitFor();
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
      const act = (control: Locator) => (touch ? control.tap() : control.click());
      const errors: Error[] = [];
      page.on('pageerror', (error) => errors.push(error));
      await seedPart(page);
      await page.goto(new URL('?short=1', url).href);
      await page.locator('#hud[data-phase="prep"]').waitFor();
      const open = page.getByRole('button', { name: 'Fitting Bench' });
      const ready = page.getByRole('img', { name: 'Salvaged Impeller recovered', exact: true });
      assert(await ready.isHidden());
      await act(open);
      const bench = page.getByRole('dialog', { name: 'Fitting Bench' });
      const back = bench.getByRole('button', { name: 'Back to prep' });
      const status = page.locator('#impeller-status');
      await bench.waitFor();
      assert(await status.isHidden(), 'no starter impeller');
      await act(back);
      if (touch) await page.evaluate(() => window.dispatchEvent(new CustomEvent('qa:recover-impeller')));
      else await salvageHeavy(page, ready);
      await ready.waitFor();
      assert(await ready.locator('svg[data-art="action:impeller"]').isVisible());
      await act(open);
      await page.getByText('One part, one permanent fitting.', { exact: true }).waitFor();
      await act(page.locator(`[data-impeller="${choice}"]`));
      await page
        .getByText(choice === 'pump' ? 'Booster Pump installed.' : 'Ram Clutch installed.')
        .waitFor();
      assert(await page.locator('[data-impeller="pump"]').isDisabled());
      assert(await page.locator('[data-impeller="clutch"]').isDisabled());
      assert(await back.evaluate((element) => document.activeElement === element));
      await act(back);
      assert(await ready.isHidden(), 'installing the part clears its reminder');
      await act(open);
      const installed = bench.locator('[data-impeller][data-installed="true"]');
      await installed.waitFor();
      assert.equal(await installed.getAttribute('data-impeller'), choice);
      assert(await installed.isDisabled());
      await act(back);
      await act(page.getByRole('button', { name: 'End prep' }));
      await open.waitFor({ state: 'hidden' });
      await act(page.locator('#pause-game'));
      const equipment = page.locator('#pause-equipment');
      await act(equipment.locator('summary'));
      const item = equipment.locator(`[data-entry="action:${choice}"]`);
      await item.waitFor();
      assert.equal(await item.locator('small').innerText(), 'Installed');
      assert.equal(await equipment.locator('[data-entry="action:impeller"]').count(), 0);
      await act(equipment.locator('[data-group="abilities"]'));
      const excluded = choice === 'pump' ? 'clutch' : 'pump';
      await act(equipment.locator(`[data-entry="action:${excluded}"]`));
      assert.equal(await equipment.locator('.catalogue-state').innerText(), 'Locked out');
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
