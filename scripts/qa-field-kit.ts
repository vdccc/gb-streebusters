import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright-core';
import { createServer } from 'vite';

// Inject only a reproducible drop, then exercise the production pickup, modal, reroll and resume path.
const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' });
await server.listen();

async function injectSalvage(page: Page) {
  await page.route('**/src/main.ts', async (route) => {
    const response = await route.fetch(),
      source = await response.text();
    // Reuse Vite's exact transformed module URL (including HMR cache busting).
    const gamePath = source.match(/from ["']([^"']*\/game\.ts(?:\?[^"']*)?)["']/)?.[1];
    assert(gamePath);
    const driver = `import {Game as FieldTestGame} from ${JSON.stringify(gamePath)};
      const original=FieldTestGame.prototype.step;
      const data=document.documentElement.dataset;
      let injected=false;
      let extra=0;
      let capstone=false;
      window.addEventListener('qa:abrasion-capstone',()=>{capstone=true;});
      window.addEventListener('qa:extra-salvage',(event)=>{extra=event.detail;});
      FieldTestGame.prototype.step=function(dt,input){
        if(!injected && this.phase==='combat'){
          for(let i=0;i<5;i++)this.wreck(this.player,2);
          injected=true;
        }
        if(extra && this.phase==='combat'){
          for(let i=0;i<extra;i++)this.wreck(this.player,2);
          extra=0;
        }
        if(capstone && this.phase==='combat'){
          capstone=false;
          const kit=this.survivors;
          while(kit.wavesStarted<8) kit.startWave();
          Object.assign(kit.rank,{abrasion:3,echo:3,rust:4,rotor:3,ring:3,gate:3,coil:3,magnet:3,kickturn:1,bumper:3});
          kit.surge=true;
          kit.wing=true;
          kit.xp=kit.goal;
        }
        const result=original.call(this,dt,input);
        data.qaTime=String(this.timer);
        return result;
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
    const page = await browser.newPage({ viewport: { width: 800, height: 640 } });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await injectSalvage(page);
    await page.goto(new URL('?short=1', url).href);
    await page.locator('#start-prep').click();
    await page.getByRole('button', { name: 'End prep' }).click();
    const sheet = page.getByRole('dialog', { name: 'Choose your field kit' });
    await page.locator('.kit-meter').filter({ hasText: '5/8 XP' }).waitFor();
    assert(!(await sheet.isVisible()), 'the old five-salvage threshold must not open the first draft');
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('qa:extra-salvage', { detail: 3 })));
    const ready = page.getByRole('button', { name: '1 upgrade ready' });
    await ready.waitFor();
    assert(await sheet.isHidden(), 'earning a choice does not interrupt combat');
    assert(await page.locator('#street').evaluate((e) => e === document.activeElement));
    const clock = () => page.evaluate(() => Number(document.documentElement.dataset.qaTime));
    await page.waitForFunction(
      (start) => Number(document.documentElement.dataset.qaTime) < start - 0.1,
      await clock(),
    );
    await page.keyboard.press('u');
    assert(await sheet.isHidden(), 'the former U binding is inactive');
    assert.equal(await ready.getAttribute('aria-keyshortcuts'), 'F');
    await page.keyboard.press('f');
    await sheet.waitFor();
    assert.equal(await sheet.locator('[data-field-card]').count(), 3);
    const frozenTime = await clock();
    const before = await sheet.locator('[data-field-card]').allTextContents();
    await sheet.getByRole('button', { name: /Redraw requisition/ }).click();
    assert.notDeepEqual(await sheet.locator('[data-field-card]').allTextContents(), before);
    assert(await sheet.getByRole('button', { name: 'Redraw spent this wave' }).isDisabled());
    const held = await sheet.locator('[data-field-card]').allTextContents();
    assert.equal(await clock(), frozenTime);
    await page.keyboard.press('Escape');
    await ready.waitFor();
    assert(await sheet.isHidden());
    await ready.click();
    await sheet.waitFor();
    assert.deepEqual(await sheet.locator('[data-field-card]').allTextContents(), held);
    assert(await sheet.getByRole('button', { name: 'Redraw spent this wave' }).isDisabled());
    await sheet.getByRole('button', { name: 'Later' }).click();
    await ready.waitFor();
    await page.keyboard.press('f');
    await sheet.waitFor();
    assert.deepEqual(await sheet.locator('[data-field-card]').allTextContents(), held);
    await page.keyboard.press('2');
    await sheet.waitFor({ state: 'hidden' });
    assert(await ready.isHidden());
    assert.match(await page.locator('.kit-meter').innerText(), /KIT 2/);
    assert(await page.locator('#street').evaluate((e) => e === document.activeElement));
    console.log(
      'PASS browser: eight salvage banks a choice without pausing. F, click, Escape, Later, redraw and pick verified.',
    );
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('qa:abrasion-capstone')));
    await ready.waitFor();
    await page.keyboard.press('f');
    await sheet.waitFor();
    const abrasion = sheet.locator('[data-field-card="abrasion"]');
    assert.match(await abrasion.innerText(), /RANK 4\/4.*Abrasive Jet.*\+40%/s);
    await abrasion.click();
    await sheet.waitFor({ state: 'hidden' });
    await page.locator('[data-kind="abrasion"][aria-label="Abrasive Jet, rank 4"]').waitFor();
    console.log('PASS browser: Abrasive Jet IV selectable at wave 8 and displayed in the cockpit.');
    await page.close();

    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
