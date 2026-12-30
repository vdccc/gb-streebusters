import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright-core';
import { createServer, preview } from 'vite';
import type { Game } from '../src/game';

async function pauseAndCheckRoute(page: Page, route: number, short = true) {
  await page.locator('#settings').waitFor({ state: 'hidden' });
  await page.locator('#hud[data-phase="prep"]').waitFor();
  const terrain = (bit: number) => (route & bit ? 'canyon' : 'island');
  const tag = page.locator('#district-tag');
  assert(await tag.isVisible());
  assert.equal(await tag.locator('#district-code').textContent(), `${terrain(1)} · S / NW`);
  assert.equal(await tag.locator('#district-name').textContent(), 'Luka District');
  assert.match(await page.locator('#wave-clock').innerText(), short ? /^0:0[1-9]$/ : /^0:(1\d|20)$/);

  await page.locator('#pause-game').click();
  const caption = page.locator('#settings-caption');
  await caption.waitFor();
  assert.equal(
    await caption.innerText(),
    `Luka District: ${terrain(1)} · Tram Quarter: ${terrain(2)} · Northbank: ${terrain(4)} · ` +
      `Lockworks: ${terrain(1)} · Exchange Yard: ${terrain(2)} · Spillway: ${terrain(4)}`,
  );
}

async function checkPins(page: Page, canyon: boolean, phase: 'preview' | 'inbound' | 'unloading') {
  // Read both marks and their announcement in one frame: the two approaches overlap briefly.
  const frame = await page.waitForFunction((phase) => {
    const nodes = [...document.querySelectorAll<HTMLElement>('.bearing:not([hidden])')];
    if (nodes.length !== 2 || nodes.some((node) => node.dataset.phase !== phase)) return null;
    return {
      alert: document.getElementById('landing-alert')!.textContent,
      pins: nodes.map((node) => {
        const { left, right, top, bottom } = node.getBoundingClientRect();
        return {
          left,
          right,
          top,
          bottom,
          bearing: node.querySelector('b')?.textContent,
          transport: node.dataset.transport,
          visible: node.checkVisibility() && node.querySelector('svg')?.checkVisibility(),
          pointerEvents: getComputedStyle(node).pointerEvents,
        };
      }),
    };
  }, phase);
  const { alert, pins } = (await frame.jsonValue())!;
  await frame.dispose();
  const [south, northwest] = canyon ? ['carrier', 'catapult'] : ['ship', 'ship'];
  assert.equal(alert, `South · ${south} ${phase}. Northwest · ${northwest} ${phase}`);
  assert.deepEqual(
    pins.map((pin) => [pin.bearing, pin.transport]),
    [
      ['S', south],
      ['NW', northwest],
    ],
  );
  const { width, height } = page.viewportSize()!;
  for (const pin of pins) {
    assert(pin.visible);
    assert.equal(pin.pointerEvents, 'none');
    assert(pin.left >= 0 && pin.right <= width && pin.top > 0 && pin.bottom <= height);
  }
  assert(pins[0].top >= pins[1].bottom || pins[0].left >= pins[1].right);
}

async function checkLandings(page: Page, touch: boolean, route: number) {
  const canyon = Boolean(route & 1);
  await page.locator('#resume-game').click();
  await page.getByRole('status').and(page.locator('#landing-alert')).waitFor();
  if (!touch) {
    await page.getByRole('button', { name: 'Map', exact: true }).click();
    await page.locator('#street[data-camera=district]').waitFor();
    await checkPins(page, canyon, 'preview');
  }
  const endPrep = page.getByRole('button', { name: 'End prep' });
  if (touch) await endPrep.tap();
  else await endPrep.click();
  await checkPins(page, canyon, 'inbound');
  assert(await page.locator('#district-tag').isHidden());
  await checkPins(page, canyon, 'unloading');
  if (route === 2 && process.env.QA_LANDING_SCREENSHOT)
    await page.screenshot({ path: process.env.QA_LANDING_SCREENSHOT });
  await page.locator('#landing-alert:empty').waitFor({ state: 'attached' });
  await page.locator('.bearing:visible').first().waitFor({ state: 'hidden' });
}

type RollerWindow = typeof window & { rollerGame: Game };

async function rollerRun(page: Page, url: string) {
  // Keep the entire crane in view beyond the west apron at combat scale.
  await page.setViewportSize({ width: 2240, height: 780 });
  await page.unroute('**/src/main.ts');
  await page.route('**/src/main.ts', async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    const gamePath = source.match(/from ["']([^"']*\/game\.ts(?:\?[^"']*)?)["']/)?.[1];
    assert(gamePath);
    // The west carrier's first file leads straight to a staggered Clerk and Dozer.
    const setup = `
      import { Game as RollerFixture } from ${JSON.stringify(gamePath)};
      const step = RollerFixture.prototype.step;
      RollerFixture.prototype.step = function(dt, input) {
        if (!window.rollerGame) {
          window.rollerGame = this;
          while (this.wave < 4) this.nextWave();
          this.skip();
          const west = this.map.berths.find(b => b.bearing === 'W');
          const { x, z } = west.files[1][0];
          Object.assign(this.player, { x: x + 5, z });
          this.fight.landings.clear();
          this.fight.landings.schedule(west, [{ kind: 'dozer', escort: false, roller: true }], 0);
          this.fight.spawn('clerk', { x: x + 6.4, z });
          this.fight.spawn('dozer', { x: x + 8, z });
          for (const unit of this.enemies) unit.stun = 4;
        }
        step.call(this, dt, input);
      };
    `;
    await route.fulfill({ response, body: setup + source });
  });

  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1000);
  await page.goto(new URL('?short=1&route=2', url).href);
  const advance = async (frames: number) => {
    for (let i = 0; i < frames; i++) await page.clock.fastForward(100);
  };
  const capture = (stage: string) =>
    page.screenshot({ path: `${process.env.QA_ROLLER_DIR ?? '/tmp'}/roller-${stage}.png` });
  await advance(14);
  const cargo = await page.evaluate(() => {
    const craft = (window as RollerWindow).rollerGame.landings[0];
    return [craft.transport, craft.phase, craft.cargo[craft.unloaded].roller];
  });
  assert.deepEqual(cargo, ['carrier', 'ramp', true]);
  await capture('cargo');

  await advance(8);
  const before = await page.evaluate(() => {
    const game = (window as RollerWindow).rollerGame;
    const roller = game.enemies.find((unit) => unit.roller)!;
    return { hp: game.player.hp, z: game.player.z, windup: roller.windup, length: roller.roll?.length };
  });
  assert(before.windup > 0 && before.length && before.length > 5, 'locked charge covers the mech');
  await capture('spool');
  await page.keyboard.down('s');
  await advance(5);
  await page.keyboard.up('s');
  await advance(7);
  const result = await page.evaluate(() => {
    const game = (window as RollerWindow).rollerGame;
    const damage = game.enemies.map((unit) => unit.capacity - unit.hp);
    return { hp: game.player.hp, z: game.player.z, damage };
  });
  assert(result.z > before.z + 1, 'sidestepped the locked heading');
  assert.equal(result.hp, before.hp);
  assert.deepEqual(result.damage, [16, 0, 20], 'Clerk hit, ordinary Dozer stops the Roller');
  await capture('crash');
  console.log('PASS Road Roller carrier, locked corridor, keyboard sidestep and heavy crash.');
}

async function checkRouteRolls(page: Page) {
  const dev = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' });
  try {
    await dev.listen();
    const url = dev.resolvedUrls?.local[0];
    assert(url);
    // Sample the run identity, never provide route draws in a particular consumption order.
    await page.route('**/src/main.ts', async (route) => {
      const response = await route.fetch();
      const fixture = `
        import { Game as Shift } from '/src/game.ts';
        const tick = Shift.prototype.step;
        let current;
        let generation = 0;
        Shift.prototype.step = function(dt,input) {
          if (current !== this) {
            current = this;
            window.runIdentity = {generation: ++generation,route: this.route, variation: this.variationSeed};
          }
          return tick.call(this,dt,input);
        };
      `;
      await route.fulfill({ response, body: fixture + (await response.text()) });
    });
    let generation = 0;
    async function identity(short = true) {
      await page.locator('#hud[data-phase="prep"]').waitFor();
      const handle = await page.waitForFunction((previous) => {
        const run = (
          window as typeof window & {
            runIdentity?: { generation: number; route: number; variation: number };
          }
        ).runIdentity;
        return run && run.generation > previous ? run : undefined;
      }, generation);
      const { generation: current, ...run } = (await handle.jsonValue())!;
      generation = current;
      await handle.dispose();
      assert(Number.isInteger(run.route) && run.route >= 1 && run.route <= 6);
      assert(Number.isInteger(run.variation));
      await pauseAndCheckRoute(page, run.route, short);
      return run;
    }
    for (const invalid of ['0', '7', '01', 'letters']) {
      await page.goto(new URL(`?short=1&route=${invalid}`, url).href);
      generation = 0;
      await identity();
    }
    await page.goto(new URL('?short=1&route=5', url).href);
    generation = 0;
    const initial = await identity();
    assert.equal(initial.route, 5);
    await page.locator('#pause-restart').click();
    assert.deepEqual(await identity(), initial);
    await page.locator('#pause-menu').click();
    await page.locator('#start-run').click();
    const next = await identity(false);
    assert.equal(next.route, initial.route);
    assert.notEqual(next.variation, initial.variation);
    await page.locator('#pause-restart').click();
    assert.deepEqual(await identity(false), next);
    await page.locator('#pause-menu').click();
    await page.locator('#start-short').click();
    assert.notEqual((await identity()).variation, next.variation);
    if (process.env.QA_ROLLER === '1') await rollerRun(page, url);
  } finally {
    await dev.close();
  }
}

const server = await preview({
  preview: { host: '127.0.0.1', port: 0 },
  logLevel: 'silent',
});
try {
  const address = server.httpServer.address();
  assert(address && typeof address !== 'string');
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
    args: ['--enable-unsafe-swiftshader'],
  });
  const errors: string[] = [];
  try {
    for (const touch of [false, true]) {
      const page = await browser.newPage({
        viewport: touch ? { width: 820, height: 390 } : { width: 1366, height: 768 },
        isMobile: touch,
        hasTouch: touch,
      });
      page.setDefaultTimeout(40_000);
      page.on('pageerror', (err) => errors.push(err.message));
      page.on('console', (m) => {
        if (m.type() === 'error' && /three|webgl|shader/i.test(m.text())) errors.push(m.text());
      });
      try {
        for (const route of touch ? [3, 4] : [1, 2, 5, 6]) {
          await page.goto(`http://127.0.0.1:${address.port}/?short=1&route=${route}`);
          await pauseAndCheckRoute(page, route);
          if (route <= 4) await checkLandings(page, touch, route);
        }
        if (!touch) await checkRouteRolls(page);
      } finally {
        await page.close();
      }
    }
    assert.deepEqual(errors, []);
    console.log(
      'PASS routes 1–6, invalid pins, restart and fresh shifts; desktop and touch ship, carrier and catapult bearings.',
    );
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
