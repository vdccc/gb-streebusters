import assert from 'node:assert/strict';
import { chromium, type Locator, type Page } from 'playwright-core';
import { createServer } from 'vite';
import type { Game } from '../src/game';

type QueueWindow = typeof window & { queueGame: Game };

// Follow the real HUD, input and report paths; seed salvage, Pulse targets and fixture time.
async function installSalvageFixture(page: Page) {
  await page.route('**/src/main.ts', async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    const gamePath = source.match(/from ["']([^"']*\/game\.ts(?:\?[^"']*)?)["']/)?.[1];
    assert(gamePath);
    const fixture = `import { Game as QueueGame, STEP as queueStep } from ${JSON.stringify(gamePath)};
      const step = QueueGame.prototype.step;
      let relay, target, tick=0;
      const chain=[];
      let seeded = false, hurry = false, report = false;
      window.addEventListener('qa:hurry', () => { hurry = true; });
      window.addEventListener('qa:report', () => { report = true; });
      QueueGame.prototype.step = function(dt, input) {
        if (this.wave === 2 && this.phase === 'combat' && input.pulse) {
          Object.assign(this.player, { x: 0.5, z: -0.5 });
          // Inner kill, outer kill, then two targets outside the direct ring.
          for (const [x, hp] of [[2.8,1],[-1,1],[-3,4],[-5,20]]) {
            this.fight.spawn('clerk', { x, z: -0.5 });
            this.enemies.at(-1).hp = hp;
          }
          relay=this.enemies.at(-2);
          target=this.enemies.at(-1);
        }
        if (target) {
          const first=this.events.length;
          step.call(this,dt,input);
          tick++;
          chain.push(...this.events.slice(first).filter(e=>e.kind==='echo').map(e=>e.echoHop));
          if (tick===1 && (relay.hp!==4 || target.hp!==20)) throw Error('instant Echo');
          if (tick>2 && target.stun && target.hp<20) document.body.dataset.echoChain=chain.join(',');
          return;
        }
        if (this.phase !== 'combat' || this.wave !== 1) return step.call(this, dt, input);
        if (!seeded) {
          seeded = true;
          window.queueGame = this;
          Object.assign(this.player, { x: -5.5, z: -0.5 });
          for (let i = 0; i < 18; i++) this.survivors.drop(this.player, 2);
        }
        if (report) {
          // A 12 XP cache starts travelling on the last tick, but only arrives in prep.
          this.survivors.xp = this.survivors.goal - 12;
          this.survivors.drop({ x: this.player.x + 1.5, z: this.player.z }, 16);
          this.timer = dt;
        }
        step.call(this, dt, input);
        if (hurry) {
          hurry = false;
          for (let i = 0; i < 277 && this.phase === 'combat'; i++) step.call(this, queueStep, input);
        }
      };`;
    await route.fulfill({ response, body: fixture + '\n' + source });
  });
}

async function clickable(button: Locator, width: number, height: number, touch: boolean) {
  const box = await button.boundingBox();
  assert(box && box.x >= 0 && box.y > 0 && box.x + box.width <= width && box.y + box.height <= height);
  assert(box.height >= 44 && box.width >= 44, 'adequate touch target');
  assert(await button.locator(touch ? 'small' : 'kbd').isVisible());
  assert.equal(await button.locator('span').textContent(), '2');
  const page = button.page();
  const center = box.x + box.width / 2;
  if (touch) {
    assert(box.x >= 0 && box.x + box.width <= width && box.y > 0.4 * height, 'thumb-reachable cue');
  } else {
    const pulse = await page.locator('#dash-fire-pulse').boundingBox();
    assert(
      pulse && box.y + box.height <= pulse.y && box.y > 0.55 * height,
      'above Pulse in the lower HUD',
    );
    if ((await page.locator('#hud').getAttribute('data-dashboard')) === 'wide') {
      assert(Math.abs(center - width / 2) < 1, 'aligned with the cockpit centerline');
    } else {
      assert(center > pulse.x && center < pulse.x + pulse.width, 'inside the compact cockpit');
    }
  }
  for (const id of ['swap-nozzle', 'open-bench', 'repair-mech']) {
    const other = await page.locator('#' + id).boundingBox();
    if (!other) continue;
    assert(
      box.x >= other.x + other.width ||
        box.x + box.width <= other.x ||
        box.y >= other.y + other.height ||
        box.y + box.height <= other.y,
      'clear of ' + id,
    );
  }
  assert(
    await button.evaluate((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    }),
    'the indicator itself receives clicks and taps',
  );
}

async function checkPicker(sheet: Locator, level: number, pending: number) {
  const caption = await sheet.locator('header p').innerText();
  assert.match(caption, new RegExp(`Level ${level} · ${pending} ready`));
  const reachable = await sheet.evaluate((dialog) => {
    const options = dialog.querySelector('.kit-options')!;
    const later = dialog.querySelector('#field-later')!;
    const rect = later.getBoundingClientRect();
    const center = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return (
      options.scrollWidth <= options.clientWidth &&
      options.getBoundingClientRect().bottom <= rect.top &&
      rect.width >= 44 &&
      rect.height >= 44 &&
      rect.bottom <= innerHeight &&
      later.contains(center)
    );
  });
  assert(reachable, 'all offers fit horizontally and Later remains reachable while scrolling');
  const first = sheet.locator('[data-field-card]').first();
  assert(await first.evaluate((el) => el === document.activeElement));
}

async function draftDuringDash(page: Page, sheet: Locator) {
  const status = page.locator('#dash-status');
  const motion = () =>
    page.evaluate(() => {
      const { x, water, dashTime, dashCooldown } = (window as QueueWindow).queueGame.player;
      return { x, water, dashTime, dashCooldown };
    });
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  await page.keyboard.down('d');
  await page.keyboard.down('Shift');
  for (let i = 0; i < 4; i++) await page.clock.fastForward(100);
  await page.keyboard.up('Shift');
  await page.keyboard.up('d');
  assert.equal(await status.getAttribute('data-dash'), 'ready');

  const ready = await motion();
  await page.keyboard.press('d');
  await page.keyboard.press('d');
  await page.keyboard.press('f');
  assert(await sheet.isVisible());
  await page.keyboard.press('d');
  await page.keyboard.press('d');
  await page.keyboard.press('Escape');
  await page.clock.fastForward(50);
  assert.equal((await motion()).water, ready.water, 'F discards pending and in-draft presses');
  assert.equal(await status.getAttribute('data-dash'), 'ready');

  await page.keyboard.press('d');
  await page.keyboard.press('d');
  await page.clock.fastForward(50);
  const paid = await motion();
  assert(paid.dashTime > 0 && paid.dashCooldown > 0 && paid.water === ready.water - 12);
  await page.keyboard.press('f');
  assert(await sheet.isVisible());
  await page.clock.fastForward(1900);
  assert.deepEqual(await motion(), paid, 'draft freezes the dash and its recovery');
  await page.keyboard.press('Escape');
  await page.clock.fastForward(50);
  const resumed = await motion();
  assert(resumed.x > paid.x && resumed.dashTime > 0 && resumed.dashTime < paid.dashTime);
  assert(resumed.dashCooldown < paid.dashCooldown && resumed.water === paid.water);
  await page.keyboard.press('f');
  await page.clock.resume();
}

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
      [568, 320, true],
    ] as const) {
      const page = await browser.newPage({
        viewport: { width, height },
        isMobile: touch,
        hasTouch: touch,
      });
      page.setDefaultTimeout(20_000);
      const act = (node: Locator) => (touch ? node.tap() : node.click());
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      try {
        await installSalvageFixture(page);
        if (!touch) await page.clock.install();
        await page.goto(new URL('?short=1', url).href);
        await page.locator('#hud[data-phase="prep"]').waitFor();
        await act(page.locator('#skip-prep'));
        const sheet = page.getByRole('dialog', { name: 'Choose your field kit' });
        const cue = page.locator('#field-upgrades');
        const ready = (count: number) =>
          cue.and(page.getByRole('button', { name: new RegExp(`^${count} upgrades? ready`, 'i') }));
        await ready(1).waitFor();
        assert(await sheet.isHidden(), 'earning a pick never opens the menu');
        await page.evaluate(() => window.dispatchEvent(new Event('qa:hurry')));
        await ready(2).waitFor();
        assert(await sheet.isHidden(), 'a growing queue never opens the menu');
        assert.equal(await page.locator('#hud').getAttribute('data-phase'), 'combat');
        await clickable(cue, width, height, touch);
        if (touch) {
          const nozzle = page.locator('#swap-nozzle');
          const initial = await nozzle.getAttribute('data-nozzle');
          await act(nozzle);
          assert.notEqual(await nozzle.getAttribute('data-nozzle'), initial);
          assert(await sheet.isHidden(), 'switching nozzles next to the cue stays in combat');
          await act(cue);
        } else await draftDuringDash(page, sheet);
        await sheet.waitFor();
        await checkPicker(sheet, 2, 2);
        const cards = sheet.locator('[data-field-card]');
        const original = await cards.evaluateAll((items) =>
          items.map((item) => item.getAttribute('data-field-card')),
        );
        assert.equal(original.length, 3);
        await act(sheet.locator('#field-later'));
        await sheet.waitFor({ state: 'hidden' });
        await ready(2).waitFor();
        assert(await page.locator('#street').evaluate((el) => el === document.activeElement));
        await page.evaluate(() => window.dispatchEvent(new Event('qa:report')));
        await page.locator('#upgrade-caption').filter({ hasText: 'Wave 1 cleared' }).waitFor();
        if (!touch) {
          const recovery = await page.evaluate(
            () => (window as QueueWindow).queueGame.player.dashCooldown,
          );
          assert.equal(recovery, 0, 'combat exit clears recovery');
        }
        assert(await cue.isHidden(), 'the equipment report has its own choices');
        const rewards = page.locator('#upgrade-choices button');
        assert.equal(await rewards.count(), 3);
        for (const reward of await rewards.all()) {
          assert.match(await reward.locator('.upgrade-level').innerText(), /Level 1\/3/);
          assert(await reward.locator('.item-demo').isVisible());
        }
        await act(rewards.first());
        await page.locator('#hud[data-phase=prep]').waitFor();
        await ready(3).waitFor();
        assert(await sheet.isHidden(), 'picking up leftover salvage in prep does not auto-open');
        if (touch) await act(cue);
        else await page.keyboard.press('f');
        await sheet.waitFor();
        await checkPicker(sheet, 2, 3);
        assert.deepEqual(
          await cards.evaluateAll((items) => items.map((item) => item.getAttribute('data-field-card'))),
          original,
        );
        const echo = sheet.locator('[data-field-card="echo"]');
        assert.match(await echo.innerText(), /RANK 1\/3/);
        assert.match(await echo.innerText(), /manual Pulse.*⅔/i);
        await act(echo);
        await sheet.waitFor({ state: 'hidden' });
        await page
          .locator('[data-kind="echo"][aria-label*="Pressure Echo, rank 1"]')
          .waitFor({ state: 'attached' });
        await ready(2).waitFor();
        await clickable(cue, width, height, touch);
        await act(cue);
        await sheet.waitFor();
        await checkPicker(sheet, 3, 2);
        await act(cards.first());
        await sheet.waitFor({ state: 'hidden' });
        await ready(1).waitFor();
        await act(cue);
        await sheet.waitFor();
        await checkPicker(sheet, 4, 1);
        const rust = sheet.locator('[data-field-card="rust"]');
        assert.match(await rust.innerText(), /RANK 1\/4/);
        assert.match(await rust.innerText(), /36%/);
        await act(rust);
        await page
          .locator('[data-kind="rust"][aria-label*="Rust Injector"]')
          .waitFor({ state: 'attached' });
        await cue.waitFor({ state: 'hidden' });
        assert(await sheet.isHidden(), 'the last pick closes the sheet');
        assert.equal(await page.locator('#hud').getAttribute('data-phase'), 'prep');
        await act(page.locator('#skip-prep'));
        await page.locator('#hud[data-phase=combat]').waitFor();
        if (touch) await act(page.locator('.touch-action[data-action="pulse"]'));
        else await page.keyboard.press('Space');
        await page.locator('body[data-echo-chain="1,2"]').waitFor();
        assert.deepEqual(errors, []);
        console.log(
          `PASS ${width}×${height}: live queue, prep salvage, same hand across wave boundaries, one pick per open, manual Pulse relay and stun.`,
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
