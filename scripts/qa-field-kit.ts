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
      const open=FieldTestGame.prototype.openFieldDraft;
      FieldTestGame.prototype.openFieldDraft=function(){
        const opened=open.call(this);
        if(opened) data.qaDraftCharge=String(this.player.burstCharge);
        return opened;
      };
      let injected=false;
      let extra=0;
      let minCharge=0;
      window.addEventListener('qa:extra-salvage',(event)=>{extra=event.detail; minCharge=0;});
      window.addEventListener('qa:charge-draft', (event)=>{extra=3; minCharge=event.detail;});
      FieldTestGame.prototype.step=function(dt,input){
        if(!injected && this.phase==='combat'){
          for(let i=0;i<5;i++)this.wreck(this.player,2);
          injected=true;
        }
        if(extra && this.phase==='combat' && this.player.burstCharge >= minCharge){
          for(let i=0;i<extra;i++)this.wreck(this.player,2);
          extra=0;
        }
        if(data.qaDraftCharge && !this.survivors.choices.length && input.burst && !data.qaResumeCharge)
          data.qaResumeCharge=String(this.player.burstCharge);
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
    await page.close();

    for (const mode of ['held-mouse', 'release-mouse', 'touch'] as const) {
      const touch = mode === 'touch';
      const chargePage = await browser.newPage({
        viewport: touch ? { width: 390, height: 740 } : { width: 1080, height: 720 },
        hasTouch: touch,
        isMobile: touch,
      });
      chargePage.setDefaultTimeout(15_000);
      chargePage.on('pageerror', (e) => errors.push(e.message));
      await injectSalvage(chargePage);
      await chargePage.goto(new URL('?short=1', url).href);
      const prep = chargePage.locator('#start-prep');
      await (touch ? prep.tap() : prep.click());
      const endPrep = chargePage.getByRole('button', { name: 'End prep' });
      await (touch ? endPrep.tap() : endPrep.click());
      await chargePage.locator('.kit-meter').filter({ hasText: '5/8 XP' }).waitFor();
      const dlg = chargePage.getByRole('dialog', { name: 'Choose your field kit' });
      const meter = chargePage.locator('#water-meter');
      const charge = chargePage.locator('#burst-charge');
      const water = () => meter.evaluate((el: HTMLProgressElement) => el.value);
      const threshold = mode === 'held-mouse' ? 0.25 : 1;
      await chargePage.evaluate(
        (threshold) => window.dispatchEvent(new CustomEvent('qa:charge-draft', { detail: threshold })),
        threshold,
      );
      const cdp = touch ? await chargePage.context().newCDPSession(chargePage) : null;
      const touchButton = touch
        ? await chargePage.getByRole('button', { name: 'Counterjet', exact: true }).boundingBox()
        : null;
      const hold = async () => {
        if (cdp) {
          assert(touchButton);
          const { x, y, width, height } = touchButton;
          await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchStart',
            touchPoints: [{ x: x + width / 2, y: y + height / 2 }],
          });
        } else await chargePage.mouse.down({ button: 'right' });
      };
      const release = async () => {
        if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        else await chargePage.mouse.up({ button: 'right' });
      };
      if (!touch) await chargePage.mouse.move(540, 240);
      await hold();
      const sign = chargePage.getByRole('button', { name: '1 upgrade ready' });
      await sign.waitFor();
      assert(await dlg.isHidden(), 'an award alone must not open the draft');
      assert(await charge.isVisible(), 'Counterjet keeps charging while a choice is banked');
      // Deliberately open while holding the mouse or touch control.
      await chargePage.keyboard.press('f');
      await dlg.waitFor();
      await charge.waitFor({ state: 'hidden' });
      const frozen = Number(await chargePage.locator('html').getAttribute('data-qa-draft-charge'));
      assert(frozen >= threshold && frozen <= 1, `drafted at charge ${frozen}`);
      if (mode !== 'held-mouse') await release();
      await chargePage.waitForTimeout(750);
      assert.equal(await water(), 300, 'no shot while drafting');
      if (touch) await dlg.locator('[data-field-card]').first().tap();
      else if (mode === 'held-mouse') await chargePage.keyboard.press('2');
      else await dlg.locator('[data-field-card]').first().click();
      await dlg.waitFor({ state: 'hidden' });
      if (mode !== 'held-mouse') {
        await chargePage.waitForTimeout(120);
        assert.equal(await water(), 300, 'a release in the modal must not queue a shot');
        assert(await charge.isHidden(), 'charge needs a new press after lifting');
        if (!touch) await chargePage.mouse.move(540, 240);
        await hold();
      }
      await chargePage.waitForFunction(
        () => document.documentElement.dataset.qaResumeCharge !== undefined,
      );
      const resumed = Number(await chargePage.locator('html').getAttribute('data-qa-resume-charge'));
      assert.equal(resumed, frozen, 'resume at the exact pre-draft progress');
      await chargePage.locator('#burst-charge[data-state="ready"]').waitFor();
      assert.equal(await water(), 300);
      await release();
      await chargePage.waitForFunction(
        () => document.querySelector<HTMLProgressElement>('#water-meter')?.value === 281,
      );
      await chargePage.waitForTimeout(150);
      assert.equal(await water(), 281, 'one deliberate release fires exactly one shot');
      await chargePage.close();
      console.log(`PASS field draft Counterjet: ${mode}, frozen progress and no automatic shot`);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
