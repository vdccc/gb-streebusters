import assert from 'node:assert/strict';
import { chromium, type Locator, type Page } from 'playwright-core';
import { preview } from 'vite';

const pairKey = 'streetbusters.v1.nozzlePair';
const savedPair = JSON.stringify({ slots: ['narrow', 'wide'], mutators: ['bank', 'saver'], active: 1 });

async function checkBay(page: Page, saved: boolean) {
  await page.locator('#street[data-camera=attract]').waitFor();
  const { width, height } = page.viewportSize()!;
  const bounds = await page.locator('#garage-stage').boundingBox();
  assert(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width);
  assert(bounds.y + bounds.height <= height && bounds.height > 100, 'live bay must fit on screen');
  for (const id of ['start-run', 'start-short', 'open-briefing', 'open-settings', 'open-equipment']) {
    const box = await page.locator(`#${id}`).boundingBox();
    assert(box && box.x >= 0 && box.y >= 0, id);
    assert(box.x + box.width <= width && box.y + box.height <= height, id);
    assert(
      box.x >= bounds.x + bounds.width ||
        box.y >= bounds.y + bounds.height ||
        box.x + box.width <= bounds.x ||
        box.y + box.height <= bounds.y,
      `bay must not cover ${id}`,
    );
  }
  assert.equal(await page.locator('.dispatch-actions button').count(), 2);
  assert.equal(await page.locator('#menu-best').textContent(), '1,234');
  assert.equal(await page.locator('#start-bonglandia, #prototype-link, #depot').count(), 0);
  assert.equal(await page.getByRole('button', { name: /test spray/i }).count(), 0);
  const fittings = page.locator('[data-fitting]');
  assert.equal(await fittings.count(), 6);
  for (const button of await fittings.all()) {
    const box = await button.boundingBox();
    assert(
      box && box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height,
    );
    assert(
      await button.evaluate((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
      }),
      `Unreachable fitting: ${await button.getAttribute('aria-label')}`,
    );
  }
  const selected = page.locator('[data-fitting][aria-pressed=true]');
  assert.equal(await selected.getAttribute('data-fitting'), saved ? 'wide' : 'narrow');
  assert.equal(await page.locator('#test-readout').getAttribute('aria-busy'), 'false');
  assert.match(await page.locator('#test-readout').innerText(), /3 targets at 4 tiles/);
}

async function catalogue(page: Page, touch: boolean) {
  const activate = (button: Locator) => (touch ? button.tap() : button.press('Enter'));
  await activate(page.locator('#open-equipment'));
  const dialog = page.getByRole('dialog', { name: 'Equipment' });
  await dialog.waitFor();
  assert.equal(await page.locator('#test-readout').getAttribute('aria-busy'), 'false');
  const drawings = new Set<string>();
  const entries = new Set<string>();
  const groups = await dialog.locator('[data-group]').all();
  assert.equal(groups.length, 6);
  for (const group of groups) {
    await activate(group);
    for (const entry of await dialog.locator('[data-entry]').all()) {
      await activate(entry);
      const key = await entry.getAttribute('data-entry');
      assert(key);
      entries.add(key);
      const svg = dialog.locator('.catalogue-stage svg.item-demo');
      assert.equal(await svg.getAttribute('data-art'), key);
      const drawing = await svg.evaluate((el) => {
        const box = (el as SVGSVGElement).getBBox();
        return {
          width: box.width,
          paths: Array.from(
            el.querySelectorAll('path,circle,rect,line,polygon'),
            (node) => node.outerHTML,
          ).join(';'),
          active: el.getAnimations({ subtree: true }).length,
        };
      });
      assert(drawing.width > 32 && drawing.paths, `Missing effect for ${key}`);
      assert(!drawings.has(drawing.paths), `Duplicate effect for ${key}`);
      drawings.add(drawing.paths);
      if (touch) assert.equal(drawing.active, 0, `Reduced motion for ${key}`);
    }
    await activate(dialog.locator('#replay-art'));
  }
  assert(drawings.size >= 60);
  assert(entries.has('nozzle:conductor') && entries.has('field:capacitor'));
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.activeElement?.id === 'open-equipment');
  console.log(`PASS ${drawings.size} equipment illustrations via ${touch ? 'touch' : 'keyboard'}`);
}

async function fire(page: Page, id: string, input: 'tap' | 'click' | 'Enter' | 'Space') {
  const button = page.locator(`[data-fitting=${id}]`);
  if (input === 'tap' || input === 'click') await button[input]();
  else await button.press(input);
  await page.locator('#test-readout[aria-busy=true]').waitFor();
  assert.equal(await button.getAttribute('aria-pressed'), 'true');
}

async function calibrate(page: Page, touch: boolean) {
  const stage = (await page.locator('#garage-stage').boundingBox())!;
  // Exclude the readout: the rendered lane itself must change when the targets light up.
  const clip = { ...stage, height: stage.height * 0.75 };
  const idle = await page.screenshot({ clip });
  const trigger = touch ? 'tap' : 'click';
  for (const [id, count, liters] of [
    ['wide', 3, '13.7'],
    ['narrow', 1, '11.4'],
    ['triple', 3, '13.2'],
    ['rotary', 3, '12.6'],
    ['hammer', 1, '12.1'],
    ['conductor', 1, '14.9'],
  ] as const) {
    if (id === 'narrow') await fire(page, 'rotary', trigger);
    await fire(page, id, trigger);
    const result = page.locator('#test-readout[aria-busy=false]');
    await result.waitFor();
    const report = await result.innerText();
    assert(report.startsWith(`${count}/3`), `${id}: ${report}`);
    assert.match(report, /[5-9]\.\d tiles · \d+\.\d L/);
    assert(report.endsWith(`${liters} L`), `${id} must use Standard flow: ${report}`);
    if (id === 'wide') assert(!idle.equals(await page.screenshot({ clip })), 'empty live bay');

    await fire(page, id, touch ? 'tap' : id === 'rotary' ? 'Space' : 'Enter');
    await result.waitFor();
    assert.equal(await result.innerText(), report, `${id} must reset and repeat on activation`);
    console.log(id, report);
  }
  assert.equal(await page.locator('#menu-best').textContent(), '1,234');
  assert.equal(await page.evaluate((key) => localStorage.getItem(key), pairKey), savedPair);
}

async function start(page: Page, touch: boolean, short: boolean) {
  await fire(page, 'triple', touch ? 'tap' : 'click');
  const choice = page.locator(short ? '#start-short' : '#start-run');
  if (touch) await choice.tap();
  else await choice.click();
  await page.locator('#hud[data-phase=prep]').waitFor();
  assert.equal(await page.locator('#wave-clock').textContent(), short ? '0:09' : '0:20');
  await page.locator(touch ? '#street[data-camera=follow]' : '#street[data-camera=field]').waitFor();
  assert(await page.locator('#briefing').isHidden());
  assert.equal(await page.locator('#test-readout').getAttribute('aria-busy'), 'false');
  assert.equal(await page.locator('#wave-number').textContent(), 'Wave 1');
  assert.equal(await page.locator('.objective').count(), 3);
  assert.equal(await page.locator('#civic-points').innerText(), '36');
  const meter = page.locator('#water-meter');
  assert.equal(await meter.evaluate((p: HTMLProgressElement) => p.value), 300);
  const equipped = page.locator('#swap-nozzle');
  assert.equal(await equipped.getAttribute('data-nozzle'), short ? 'wide' : 'narrow');
  assert.equal(await equipped.getAttribute('data-mutator'), short ? 'saver' : 'standard');
  const pair = await page.evaluate((key) => localStorage.getItem(key), pairKey);
  assert.equal(pair, short ? savedPair : null);
  if (touch) await page.locator('#hud .touch-pad').waitFor();

  await page.locator('#skip-prep').click();
  await page.locator('#hud[data-phase=combat]').waitFor();
  assert.equal(await page.locator('.cooldown-ring:visible').count(), 0);
  assert.equal(
    await meter.evaluate((p: HTMLProgressElement) => p.value),
    300,
    'starting during a test must not leak water or a held trigger into play',
  );
  await page.locator('#pause-game').click();
  await page.locator('#pause-menu').click();
  await checkBay(page, short);
  await fire(page, 'narrow', 'Space');
  await page.locator('#open-settings').click();
  assert.equal(await page.locator('#test-readout').getAttribute('aria-busy'), 'false');
  await page.keyboard.press('Escape');
}

const server = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' });
const listen = server.httpServer.address();
assert(listen && typeof listen === 'object');
const base = `http://127.0.0.1:${listen.port}/`;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
  args: ['--enable-unsafe-swiftshader'],
});
try {
  const layouts = [
    { name: 'desktop', width: 1220, height: 740, touch: false },
    { name: 'landscape', width: 740, height: 360, touch: true },
    { name: 'portrait', width: 360, height: 640, touch: true },
    { name: 'small landscape', width: 568, height: 320, touch: true },
  ];
  for (const { name, width, height, touch } of layouts) {
    const page = await browser.newPage({
      viewport: { width, height },
      hasTouch: touch,
      isMobile: touch,
      reducedMotion: touch ? 'reduce' : 'no-preference',
    });
    try {
      const errors: string[] = [];
      page.on('pageerror', (err) => errors.push(err.message));
      await page.addInitScript(
        ({ pairKey, savedPair }) => {
          localStorage.setItem('streetbusters.v1.bonglandiaUnlocked', 'true');
          localStorage.setItem('streetbusters.v1.best', '1234');
          if (location.search === '?bonglandia=1') localStorage.setItem(pairKey, savedPair);
        },
        { pairKey, savedPair },
      );
      for (const short of [false, true]) {
        await page.goto(base + (short ? '?bonglandia=1' : '?district=expanded'));
        await checkBay(page, short);
        if (name === 'desktop' || name === 'portrait') {
          if (short) await calibrate(page, touch);
          else {
            await fire(page, 'hammer', touch ? 'tap' : 'Enter');
            await catalogue(page, touch);
          }
        }
        await start(page, touch, short);
      }
      assert.deepEqual(errors, []);
      console.log(`PASS ${name}: live garage, saved pair, old bookmarks and both direct starts`);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
  await server.close();
}
