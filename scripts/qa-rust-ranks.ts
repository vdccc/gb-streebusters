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
    for (const [width, height, touch] of [
      [1366, 768, false],
      [360, 740, true],
    ] as const) {
      const page = await browser.newPage({
        viewport: { width, height },
        hasTouch: touch,
        isMobile: touch,
      });
      page.setDefaultTimeout(20_000);
      const failures: string[] = [];
      page.on('pageerror', (error) => failures.push(error.message));
      try {
        await page.route('**/src/main.ts', async (route) => {
          const response = await route.fetch();
          const source = await response.text();
          const gamePath = source.match(/from ["']([^"']*\/game\.ts(?:\?[^"']*)?)["']/)?.[1];
          assert(gamePath);
          // Set up an eligible Northbank draft, then use real card and spray inputs.
          const fixture = `import {Game as RustTestGame} from ${JSON.stringify(gamePath)};
            const step=RustTestGame.prototype.step;
            let arranged=false;
            let boss, lastStun=0, stuns=0;
            RustTestGame.prototype.step=function(dt,input){
              if(this.phase==='prep' && !arranged){
                arranged=true;
                while (this.wave < 7) this.nextWave();
                this.survivors.rank.rust=3;
                this.survivors.level=9;
                this.survivors.xp=this.survivors.goal;
                Object.assign(this.player, { x: 0.5, z: -0.5 });
              }
              if(this.phase==='combat' && input.spray){
                const p=this.player;
                const dx=input.aim.x-p.x, dz=input.aim.z-p.z, length=Math.hypot(dx,dz)||1;
                const at={ x:p.x+2.5*dx/length, z:p.z+2.5*dz/length };
                if(!boss){
                  this.fight.spawn('market',at);
                  boss=this.enemies.at(-1);
                  boss.hp=boss.capacity=1500;
                  boss.cooldown=99;
                }
                Object.assign(boss,at);
              }
              step.call(this,dt,input);
              if(boss){
                if(boss.stun > 0 && lastStun<=0) stuns++;
                lastStun=boss.stun||0;
                document.body.dataset.rustStunCount=String(stuns);
                document.body.dataset.rustStunTime=String(lastStun);
                document.body.dataset.rustDrive=String(Math.hypot(boss.travelX||0,boss.travelZ||0));
              }
            };`;
          await route.fulfill({ response, body: fixture + '\n' + source });
        });
        const press = async (selector: string) => {
          const control = page.locator(selector).first();
          await (touch ? control.tap() : control.click());
        };
        await page.goto(url);
        await press('#start-run');
        await page.locator('#hud[data-phase="prep"]').waitFor();
        const cue = page.locator('#field-upgrades').filter({ hasText: '1' });
        await cue.waitFor();
        if (touch) await cue.tap();
        else await page.keyboard.press('f');
        const rust = page.locator('[data-field-card="rust"]');
        await rust.waitFor();
        assert.match(await rust.innerText(), /RANK 4\/4/);
        assert.match(await rust.innerText(), /stuns a bot for 0\.5 s, once/);
        if (touch) await rust.tap();
        else await rust.click();
        await page
          .locator('[data-kind="rust"][aria-label="Rust Injector, rank 4"]')
          .waitFor({ state: 'attached' });
        await press('#pause-game');
        await press('#pause-equipment summary');
        await press('#pause-equipment [data-entry="field:rust"]');
        const details = page.locator('#pause-equipment .catalogue-detail');
        assert.match(await details.locator('.catalogue-state').innerText(), /Rank 4\/4/);
        assert.match(await details.locator('.catalogue-spec').innerText(), /Wave 7, kit 10/);
        assert.match(await details.innerText(), /Rank IV stuns for 0\.5 s/);
        await page.keyboard.press('Escape');
        await page.locator('#pause-equipment details[open]').waitFor({ state: 'hidden' });
        await press('#resume-game');
        await press('#skip-prep');
        await page.locator('#hud[data-phase=combat]').waitFor();

        const aim = await page.evaluate(() => {
          const street = document.querySelector('#street');
          for (const y of [0.41, 0.49, 0.54, 0.61]) {
            for (const x of [0.44, 0.55, 0.65, 0.36]) {
              const point = [Math.round(innerWidth * x), Math.round(innerHeight * y)] as const;
              if (document.elementFromPoint(...point) === street) return point;
            }
          }
        });
        assert(aim, 'aim point on street should not meet a control');
        const cdp = touch ? await page.context().newCDPSession(page) : null;
        if (cdp) {
          await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchStart',
            touchPoints: [{ x: aim[0], y: aim[1] }],
          });
        } else {
          await page.mouse.move(...aim);
          await page.mouse.down();
        }
        try {
          await page.waitForFunction(
            () =>
              document.body.dataset.rustStunCount === '1' &&
              Number(document.body.dataset.rustStunTime) > 0 &&
              Number(document.body.dataset.rustDrive) === 0,
          );
          await page.waitForFunction(
            () =>
              document.body.dataset.rustStunCount === '1' &&
              document.body.dataset.rustStunTime === '0' &&
              Number(document.body.dataset.rustDrive) > 0,
          );
        } finally {
          if (cdp) {
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          } else await page.mouse.up();
        }
        assert.deepEqual(failures, []);
        console.log(`PASS ${width}×${height}: earned Rust IV, hose stun once, boss drive resumes`);
      } catch (error) {
        console.error(
          'Rust QA state:',
          await page.evaluate(() => ({ ...document.body.dataset })),
          failures,
        );
        throw error;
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
