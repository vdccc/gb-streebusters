import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

// Inject only a reproducible drop, then exercise the production pickup, modal, reroll and resume path.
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
    const page = await browser.newPage({ viewport: { width: 800, height: 640 } });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/src/main.ts', async (route) => {
      const response = await route.fetch(),
        source = await response.text();
      // Reuse Vite's exact transformed module URL (including HMR cache busting).
      const gamePath = source.match(/from ["']([^"']*\/game\.ts(?:\?[^"']*)?)["']/)?.[1];
      assert(gamePath);
      const driver = `import {Game as FieldTestGame} from ${JSON.stringify(gamePath)};
        const original=FieldTestGame.prototype.step;
        let injected=false;
        let extra=0;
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
          return original.call(this,dt,input);
        };`;
      await route.fulfill({ response, body: driver + '\n' + source });
    });
    await page.goto(new URL('?short=1', url).href);
    await page.getByRole('button', { name: 'End prep' }).click();
    const sheet = page.getByRole('dialog', { name: 'Choose your field kit' });
    await page.locator('.kit-meter').filter({ hasText: '5/8 XP' }).waitFor();
    assert(!(await sheet.isVisible()), 'the old five-salvage threshold must not open the first draft');
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('qa:extra-salvage', { detail: 3 })));
    await sheet.waitFor();
    assert.equal(await sheet.locator('[data-field-card]').count(), 3);
    const before = await sheet.locator('[data-field-card]').allTextContents();
    await sheet.getByRole('button', { name: /Redraw requisition/ }).click();
    assert.notDeepEqual(await sheet.locator('[data-field-card]').allTextContents(), before);
    assert(await sheet.getByRole('button', { name: 'Redraw spent this wave' }).isDisabled());
    await page.keyboard.press('Escape');
    assert(await sheet.isVisible());
    await page.keyboard.press('2');
    await sheet.waitFor({ state: 'hidden' });
    assert.match(await page.locator('.kit-meter').innerText(), /KIT 2/);
    assert(await page.locator('#street').evaluate((e) => e === document.activeElement));
    assert.deepEqual(errors, []);
    console.log(
      'PASS browser: first draft opens at eight salvage, redraw exhausted, keyboard selection resumed the street.',
    );
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
