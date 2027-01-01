import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright-core';
import { createServer } from 'vite';
import type { Game } from '../src/game';

type FixtureWindow = typeof window & { kickturnFixture: Game };

const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' });
await server.listen();

async function fixture(page: Page) {
  // Start on the unobstructed east-west street. Keep terrain, props and collisions live.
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
          Object.assign(this.player, { x: -12.5, z: -0.5 });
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
        step.call(this, dt, input);
      };
    `;
    await route.fulfill({ response, body: setup + source });
  });
}

// Each RAF runs the production accumulator and its six fixed steps, even on slow GPUs.
async function advance(page: Page, frames = 1) {
  for (let i = 0; i < frames; i++) await page.clock.fastForward(100);
}

function motion(page: Page) {
  return page.evaluate(() => {
    const game = (window as FixtureWindow).kickturnFixture;
    const { x, z, water, glideVelocity, gliding, thrusting, dashTime, dashCooldown } = game.player;
    return { x, z, water, vx: glideVelocity.x, gliding, thrusting, dashTime, dashCooldown };
  });
}

async function touchControls(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const { width, height } = page.viewportSize()!;
  const pad = await page.locator('#hud .touch-pad').boundingBox();
  const range = Math.max(24, (pad?.width ?? 96) * 0.3);
  // Past the slide ring for Glide, and around 0.6 range for a non-gliding
  // Kickturn reverse steer.
  const slideDx = Math.max(30, Math.round(range * 1.3));
  const reverseDx = Math.round(range * 0.6);
  type Contact = { id: number; x: number; y: number };
  const contacts: Contact[] = [];
  const base = { x: Math.min(56, width * 0.2), y: height - 60 };
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd') =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...contacts] });
  const release = async () => {
    if (!contacts.length) return;
    contacts.length = 0;
    await send('touchEnd');
  };
  return {
    thrust: async () => {
      contacts.push({ id: 1, x: base.x, y: base.y });
      await send('touchStart');
      contacts[0].x = base.x + slideDx;
      await send('touchMove');
    },
    release,
    reverse: async () => {
      contacts.push({ id: 3, x: base.x, y: base.y });
      await send('touchStart');
      contacts[0].x = base.x - reverseDx;
      await send('touchMove');
    },
    dash: async () => {
      // Quick two taps in the left half; the sliding finger may stay down.
      await page.evaluate(
        ({ x, y }) => {
          const canvas = document.getElementById('street')!;
          for (let tap = 0; tap < 2; tap++) {
            const init: PointerEventInit = {
              pointerId: 40 + tap,
              pointerType: 'touch',
              clientX: x,
              clientY: y,
              bubbles: true,
              cancelable: true,
              isPrimary: false,
              button: 0,
              buttons: 1,
            };
            canvas.dispatchEvent(new PointerEvent('pointerdown', init));
            canvas.dispatchEvent(new PointerEvent('pointerup', { ...init, buttons: 0 }));
          }
        },
        { x: base.x + 20, y: base.y - 40 },
      );
    },
  };
}

async function enterCombat(page: Page) {
  if ((await page.locator('#hud').getAttribute('data-phase')) === 'combat') return;
  const skip = await page.locator('#skip-prep').boundingBox();
  assert(skip);
  const point = [skip.x + skip.width / 2, skip.y + skip.height / 2] as const;
  // Chromium suppresses the first synthesized tap after a touch drag while the test clock is paused.
  for (let attempt = 0; attempt < 2; attempt++) {
    await page.touchscreen.tap(...point);
    await advance(page, 2);
    if ((await page.locator('#hud').getAttribute('data-phase')) === 'combat') return;
  }
  assert.equal(await page.locator('#hud').getAttribute('data-phase'), 'combat');
}

async function kickturn(page: Page, touch: boolean) {
  // Touch slide gestures are combat-only, so enter combat before testing powered turns.
  if (touch) await enterCombat(page);
  const pad = touch ? await touchControls(page) : null;
  if (pad) await pad.thrust();
  else {
    await page.keyboard.down('d');
    await page.keyboard.down('Shift');
  }
  await advance(page, 5);
  const before = await motion(page);
  assert(before.vx > 11, 'powered approach');

  if (pad) {
    await pad.release();
    await pad.reverse();
  } else {
    await page.keyboard.up('d');
    await page.keyboard.up('Shift');
    await page.keyboard.down('a');
  }
  await advance(page);
  const turned = await motion(page);
  assert(turned.vx < 0 && Math.abs(before.water - turned.water - 4) < 1e-6, 'one paid Kickturn');
  assert.equal(await page.locator('#dash-kickturns').textContent(), 'TURN ∞');
  if (pad) await pad.release();
  else await page.keyboard.up('a');
  await advance(page, 10);
  assert.equal((await motion(page)).gliding, false);
}

async function keyboardLaunch(page: Page) {
  await page.keyboard.down('d');
  await page.keyboard.down('Shift');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await advance(page, 5);
  assert.equal((await motion(page)).dashCooldown, 0, 'Double tap at rest was not buffered');
  await page.keyboard.down('d'); // Playwright repeats the held key, now above launch speed.
  await advance(page);
  assert.equal((await motion(page)).dashCooldown, 0, 'repeat is not a fresh press');
  await page.keyboard.press('x');
  await advance(page);
  assert.equal((await motion(page)).dashCooldown, 0, 'X is unbound');
}

async function checkTargets(page: Page) {
  const targets = await page.locator('.touch-action').evaluateAll((buttons) =>
    buttons.map((button) => {
      const { x, y, width, height, right, bottom } = button.getBoundingClientRect();
      const center = document.elementFromPoint(x + width / 2, y + height / 2);
      return {
        name: button.getAttribute('data-action'),
        fits: x >= 0 && y >= 0 && right <= innerWidth && bottom <= innerHeight,
        reachable: width >= 44 && height >= 44 && button.contains(center),
        hidden: (button as HTMLButtonElement).hidden,
        hit: center ? `${center.tagName}#${center.id}.${center.className}` : 'none',
        rect: [x, y, width, height],
      };
    }),
  );
  const state = await page.evaluate(() => ({
    cls: document.documentElement.className,
    phase: document.getElementById('hud')?.dataset.phase,
    rigHidden: document.querySelector<HTMLElement>('#hud .touch-rig')?.hidden,
  }));
  assert.equal(targets.filter(({ name }) => name === 'glide' || name === 'dash').length, 0);
  for (const action of ['burst', 'pulse', 'use']) {
    const target = targets.find(({ name }) => name === action);
    assert(
      target?.fits && target.reachable,
      `${action}: visible 44px target with a clear center ${JSON.stringify({ target, state })}`,
    );
  }
  const arc = await page.locator('.touch-action:visible').evaluateAll((buttons) =>
    buttons.map((button) => ({
      name: button.getAttribute('data-action'),
      angle: getComputedStyle(button).getPropertyValue('--angle').trim(),
    })),
  );
  assert.deepEqual(
    arc.map(({ name }) => name),
    ['burst', 'pulse', 'use'],
  );
  assert.equal(new Set(arc.map(({ angle }) => angle)).size, 3, 'quick actions fan into an arc');
}

async function dashRun(page: Page, touch: boolean, coast: boolean) {
  if (touch) await enterCombat(page);
  else {
    await page.keyboard.press('Enter');
    await advance(page, 2);
  }
  const status = page.locator('#dash-status');
  if (!touch) assert(await status.isVisible());
  assert.equal(await status.getAttribute('data-dash'), 'idle');
  const pad = touch ? await touchControls(page) : null;
  if (pad) {
    await checkTargets(page);
    await pad.thrust();
    await advance(page, 5);
    if (coast) {
      await pad.release();
      await advance(page);
    }
  } else await keyboardLaunch(page);

  const before = await motion(page);
  assert(before.gliding && before.vx >= 6.5);
  assert.equal(before.thrusting, !coast);
  assert.equal(await status.getAttribute('data-dash'), 'ready');
  if (pad) await pad.dash();
  else {
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
  }
  await advance(page);
  const active = await motion(page);
  assert.equal(await status.getAttribute('data-dash'), 'active');
  assert(active.vx > 23.9 && active.dashTime > 0);

  await advance(page);
  const exit = await motion(page);
  const distance = Math.hypot(exit.x - before.x, exit.z - before.z);
  assert(Math.abs(distance - 4.8) < 1e-6, `12 dash ticks moved ${distance} tiles`);
  assert(Math.abs(before.water - exit.water - 12) < 1e-6, 'only Dash debits the tank');
  assert.equal(exit.dashTime, 0);
  assert.equal(await status.getAttribute('data-dash'), 'cooldown');
  assert.match((await status.textContent())!, /\d/);

  if (!pad) {
    await page.keyboard.press('ArrowRight');
    await page.keyboard.down('ArrowRight'); // Keep held past recovery.
  }
  await advance(page, 15);
  assert.equal((await motion(page)).dashCooldown, 0, 'neither holding nor an early press repeats');
  assert.equal(await status.getAttribute('data-dash'), coast ? 'idle' : 'ready');
  if (pad) await pad.release();
  else {
    await page.keyboard.up('ArrowRight');
    await page.keyboard.up('Shift');
    await page.keyboard.up('d');
  }
}

const url = server.resolvedUrls?.local[0];
assert(url);

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
  args: ['--enable-unsafe-swiftshader'],
});
try {
  for (const [width, height, touch] of [
    [1366, 768, false],
    [390, 740, true],
    [568, 320, true],
  ] as const) {
    const page = await browser.newPage({
      viewport: { width, height },
      hasTouch: touch,
      isMobile: touch,
    });
    try {
      page.setDefaultTimeout(7500);
      const issues: string[] = [];
      page.on('pageerror', (e) => issues.push(e.message));
      await fixture(page);
      await page.clock.install();
      await page.goto(new URL('?short=1&route=2', url).href);
      await page.locator('#hud[data-phase="prep"]').waitFor();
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
      if (!touch) assert(await turns.isVisible());
      await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
      await kickturn(page, touch);
      await dashRun(page, touch, touch && width < height);
      assert.deepEqual(issues, []);
      console.log(`PASS ${width}×${height}: unlimited Kickturn, 4 L redirect, 12 L Dash and recovery.`);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
  await server.close();
}
