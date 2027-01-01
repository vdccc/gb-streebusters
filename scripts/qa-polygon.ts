import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { chromium, type Browser, type Page } from 'playwright-core';
import { createServer, preview } from 'vite';
import { fixture } from '../src/polygon/fixtures';
import { exportJSON } from '../src/polygon/io';
import { pin, type Recording } from '../src/polygon/replay';
import { TrialSession } from '../src/polygon/session';

const desktop = { width: 1366, height: 768 };
const compact = { width: 800, height: 500 };
const phone = { width: 390, height: 844 };
const landscape = { width: 844, height: 390 };
const screenshots = process.env.QA_SCREENSHOTS || '/tmp/streetbusters-polygon';

async function capture(page: Page, name: string) {
  await page.screenshot({ path: `${screenshots}/${name}.png` });
}

async function controlsFit(page: Page) {
  const controls = ['#polygon-run', '#polygon-exit', '#polygon-setup', '.poly-clock', '.poly-meter'];
  for (const selector of controls) {
    const rect = await page.locator(selector).boundingBox();
    const viewport = page.viewportSize()!;
    assert(rect && rect.x >= 0 && rect.y >= 0, `${selector} missing or clipped`);
    assert(rect.x + rect.width <= viewport.width + 1, `${selector} exceeds viewport width`);
    assert(rect.y + rect.height <= viewport.height + 1, `${selector} exceeds viewport height`);
  }
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}

async function tick(page: Page) {
  const title = await page.locator('.poly-clock').getAttribute('title');
  assert(title);
  return parseInt(title, 10);
}

async function reach(page: Page, target: number) {
  await page.waitForFunction(
    (n) => parseInt(document.querySelector<HTMLElement>('.poly-clock')!.title, 10) >= n,
    target,
  );
}

async function download(page: Page, id: 'export' | 'csv') {
  const file = page.waitForEvent('download');
  await page.locator(`#polygon-${id}`).click();
  return readFile(await (await file).path(), 'utf8');
}

async function upload(page: Page, data: string) {
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#polygon-import').click();
  await (
    await chooser
  ).setFiles({ name: 'trial.json', mimeType: 'application/json', buffer: Buffer.from(data) });
}

function damage(record: Recording, seat: string) {
  const id = Object.keys(record.result.threats).find(
    (key) => record.result.threats[key].opportunity === seat,
  );
  assert(id, `Missing ${seat} target`);
  return record.result.targets[id]?.effective ?? 0;
}

async function compare(page: Page) {
  assert.equal(await page.locator('#polygon-fixture').inputValue(), 'F2');
  await page.locator('#polygon-run').click();
  await reach(page, 65);
  await page.locator('#polygon-pin').click();
  const original = await download(page, 'export');
  const a: Recording = JSON.parse(original);
  assert.equal(damage(a, 'rear'), 0);
  assert(damage(a, 'front') > 0);
  await page.locator('#polygon-mod-0').selectOption('M01');
  await page.locator('#polygon-replay').click();
  await reach(page, a.result.elapsedTicks);
  const b: Recording = JSON.parse(await download(page, 'export'));
  assert.equal(b.result.elapsedTicks, a.result.elapsedTicks);
  assert(damage(b, 'rear') > 0 && damage(b, 'front') < damage(a, 'front'));
  assert.deepEqual(
    b.tape.filter((e) => e.kind === 'step'),
    a.tape.filter((e) => e.kind === 'step'),
  );
  const csv = await download(page, 'csv');
  assert.match(csv, /effective_HP/);
  for (const arm of ['A', 'B']) assert(csv.includes(`"${arm}"`));
  await capture(page, 'stitch-comparison');

  await upload(page, JSON.stringify({ ...a, version: 999 }));
  await page.locator('.poly-error').waitFor();
  assert.equal(await tick(page), a.result.elapsedTicks);
  assert.equal(await page.locator('#polygon-mod-0').inputValue(), 'M01');
  assert(await page.locator('#polygon-replay').isEnabled());
  await page.locator('#polygon-reset').click();
  await upload(page, original);
  await reach(page, a.result.elapsedTicks);
  assert.equal(await page.locator('#polygon-mod-0').inputValue(), 'standard');
  assert.deepEqual(JSON.parse(await download(page, 'export')).result, a.result);
}

async function tuning(page: Page) {
  await page.locator('#polygon-reset').click();
  await page.locator('#polygon-rule').selectOption('nozzle.narrow.damage');
  await page.locator('#polygon-pin-rule').click();
  const input = page.locator('.poly-quick input');
  await input.press('.');
  assert.equal(await tick(page), 0);
  await page.locator('#polygon-speed').click();
  await page.keyboard.press('.');
  assert.equal(await tick(page), 1);
  await page.locator('#polygon-fire').click();
  await page.locator('#polygon-run').click();
  await reach(page, 10);

  await input.fill('2');
  await input.press('Tab');
  await page.locator('.poly-status').filter({ hasText: 'Edited' }).waitFor();
  await reach(page, (await tick(page)) + 6);
  await page.keyboard.press('Escape');
  const paused = await tick(page);
  const trace: Recording = JSON.parse(await download(page, 'export'));
  assert.equal(await tick(page), paused);
  assert(trace.tape.some((e) => e.kind === 'edit'));
  const hits = trace.events.flatMap((e) => (e.kind === 'impact' && e.effective ? [e.effective] : []));
  assert(hits.at(-1)! > hits[0]);
  await page.locator('#polygon-speed').click();

  await page.locator('#polygon-reset').click();
  await page.locator('#polygon-record').click();
  await page.mouse.move(desktop.width / 2, 255);
  await page.mouse.down();
  await reach(page, (await tick(page)) + 15);
  await input.fill('1.5');
  await input.press('Tab');
  await reach(page, (await tick(page)) + 15);
  await page.mouse.up();
  await page.keyboard.press('Escape');
  const manual: Recording = JSON.parse(await download(page, 'export'));
  const changed = manual.tape.findIndex((e) => e.kind === 'edit');
  assert(changed > 0);
  const held = manual.tape.filter((e) => e.kind === 'step' && e.input.spray);
  assert(held.some((e) => e.seq < changed) && held.some((e) => e.seq > changed));
  assert(damage(manual, 'front') > 0);
  await page.locator('.poly-quick button').click();
}

async function freezeDraft(page: Page) {
  const spec = fixture('F1');
  const salvage = [{ ...spec.player.position, kind: 'xp' as const, id: 1, value: 8, pulling: false }];
  const trial = new TrialSession({ ...spec, salvage });
  await upload(page, exportJSON(pin(trial)));
  await page.locator('.poly-status').filter({ hasText: 'F1' }).waitFor();
  await page.locator('#polygon-step').click();
  const choices = page.locator('.poly-decisions');
  await choices.getByText('Open Field Kit').click();
  const before = await choices.innerText();
  await choices.getByText('Reroll').click();
  assert.notEqual(await choices.innerText(), before);
  await page.keyboard.press('Escape');
  await page.keyboard.press('.');
  assert.equal(await tick(page), 1);
  await capture(page, 'draft-reroll');
  await choices.getByText('Later').click();
  await page.locator('#polygon-step').click();
  assert.equal(await tick(page), 2);
}

async function freezeShots(page: Page) {
  await page.locator('#polygon-fixture').selectOption('F2');
  const fitting = page.locator('#polygon-nozzle-0');
  for (const id of ['W07', 'W09', 'W10', 'W11', 'W12']) {
    await fitting.selectOption(id);
    assert.equal(await fitting.inputValue(), id);
    assert.equal(await page.locator('#polygon-mod-0').inputValue(), 'standard');
  }
  await page.locator('#polygon-speed').click();
  for (const nozzle of ['W04', 'hammer']) {
    await page.locator('#polygon-nozzle-0').selectOption(nozzle);
    if (nozzle === 'hammer') await page.locator('#polygon-mod-0').selectOption('railgun');
    await page.locator('#polygon-run').click();
    await reach(page, 5);
    await page.keyboard.press('Escape');
    const frozen = await tick(page);
    assert(frozen < (nozzle === 'W04' ? 16 : 60), `${nozzle} paused too late`);
    await capture(page, `pause-${nozzle}`);
    await page.keyboard.press('.');
    assert.equal(await tick(page), frozen + 1);
    await page.locator('#polygon-run').click();
    await reach(page, nozzle === 'W04' ? 23 : 66);
    await page.keyboard.press('Escape');
    const trace: Recording = JSON.parse(await download(page, 'export'));
    assert(damage(trace, 'front') > 0);
    if (nozzle === 'hammer') assert(trace.result.firstHit !== null && trace.result.firstHit <= 61);
  }
  await page.locator('#polygon-speed').click();
}

async function placement(page: Page) {
  await page.locator('#polygon-fixture').selectOption('F1');
  await page.getByText('Actors & placement', { exact: true }).click();
  await page.locator('#polygon-pick').click();
  await page.mouse.click(615, 360);
  await page.locator('.poly-ghost').waitFor();
  const panel = page.locator('details:has(#polygon-place)');
  for (const label of ['X', 'Z']) await panel.getByLabel(label, { exact: true }).fill('0.5');
  await page.locator('#polygon-place').click();
  await page.locator('.poly-error').waitFor();
  assert.equal(await tick(page), 0);
  await panel.getByLabel('X', { exact: true }).fill('5.5');
  await page.locator('#polygon-place').click();
  await panel.getByText(/Remove custom-1/).waitFor();
}

async function fixtures(page: Page) {
  for (const id of ['F3', 'F4', 'F5', 'F6', 'F7', 'F8']) {
    await page.locator('#polygon-fixture').selectOption(id);
    await page.locator('.poly-status').filter({ hasText: id }).waitFor();
    await page.locator('#polygon-step').click();
    assert.equal(await tick(page), 1);
    if (id === 'F7') {
      await page.locator('#polygon-variant').selectOption('receiver-2-locked');
      await page.locator('#polygon-step').click();
      await capture(page, 'receiver-lock');
      const before = await download(page, 'export');
      await page.locator('#polygon-reset').click();
      await page.locator('#polygon-step').click();
      assert.equal(await tick(page), 1);
      assert.deepEqual(JSON.parse(await download(page, 'export')), JSON.parse(before));
    }
  }
  await page.locator('#polygon-run').click();
  await reach(page, 125);
  await page.keyboard.press('Escape');
  await capture(page, 'lockworks-warning');
  await page.locator('.poly-meter select').selectOption('damage');
  await page.setViewportSize(compact);
  await controlsFit(page);
  assert.equal(await page.locator('.poly-meter select').inputValue(), 'damage');
  await capture(page, 'compact');
}

async function touch(page: Page) {
  await page.locator('#polygon-setup').tap();
  await page.locator('#polygon-nozzle-0').selectOption('W04');
  await page.locator('#polygon-setup').tap();
  await page.locator('#polygon-record').tap();
  await page.locator('#hud .touch-rig').waitFor();
  const move = { id: 1, x: 60, y: 780 };
  const fire = { id: 2, x: 235, y: 354 };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [move, fire] });
  move.x += 32;
  fire.x += 24;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [move, fire] });
  await reach(page, (await tick(page)) + 12);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  await reach(page, (await tick(page)) + 12);
  await page.locator('#polygon-run').tap();
  const trace: Recording = JSON.parse(await download(page, 'export'));
  const inputs = trace.tape.flatMap((e) => (e.kind === 'step' ? [e.input] : []));
  assert(
    inputs.some((i) => i.spray && i.x > 0),
    'Two-finger movement + firing',
  );
  assert.equal(inputs.at(-1)?.spray, false);
  assert.equal(inputs.at(-1)?.x, 0);
  await capture(page, 'phone-ru');
  await page.setViewportSize(landscape);
  await controlsFit(page);
  await page.locator('#polygon-setup').tap();
  assert.equal(await page.locator('#polygon-nozzle-0').inputValue(), 'W04');
  await page.locator('#polygon-report-toggle').tap();
  await page.locator('#polygon-report').waitFor();
  await capture(page, 'landscape-ru');
}

async function profile(page: Page) {
  return page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage } }));
}

async function device(browser: Browser, url: string, mobile: boolean) {
  const page = await browser.newPage({
    viewport: mobile ? phone : desktop,
    hasTouch: mobile,
    isMobile: mobile,
    locale: 'en-US',
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(10000);
  try {
    await page.goto(url);
    if (mobile) {
      await page.locator('#open-settings').click();
      await page.locator('#graphics-quality').selectOption('performance');
      await page.locator('#reduce-effects').check();
      await page.locator('#volume').press('Home');
      await page.locator('#settings-back').click();
      await page.locator('#language').selectOption('ru');
      await page.locator('#polygon').filter({ hasText: 'Полигон' }).waitFor();
    }
    const before = await profile(page);
    await page.locator('#polygon').click();
    await page.locator('#polygon-ui').waitFor();
    await controlsFit(page);
    if (mobile) await touch(page);
    else {
      await compare(page);
      await tuning(page);
      await freezeDraft(page);
      await freezeShots(page);
      await placement(page);
      await fixtures(page);
    }
    await page.locator('#polygon-exit').click();
    await page.locator('#street[data-camera=attract]').waitFor();
    assert.deepEqual(await profile(page), before);
    await page.locator('#polygon').click();
    assert.equal(await tick(page), 0);
    assert(await page.locator('#polygon-replay').isDisabled());
    await page.locator('#polygon-exit').click();
    assert.deepEqual(await profile(page), before);
    await page.locator('[data-fitting=narrow]').click();
    await page.locator('#test-readout[aria-busy=true]').waitFor();
    await page.locator('#start-run').click();
    await page.locator('#hud[data-phase=prep]').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('#pause-restart').click();
    await page.locator('#settings').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#civic-points').innerText(), '36');
    assert.match(await page.locator('#wave-number').innerText(), /1$/);
    assert.deepEqual(errors, []);
  } catch (error) {
    console.error(errors, await page.locator('.poly-notice').allTextContents());
    await capture(page, 'failure');
    throw error;
  } finally {
    await page.close();
  }
}

async function performanceProbe(browser: Browser, url: string) {
  const page = await browser.newPage({ viewport: compact });
  try {
    await page.route('**/src/main.ts', (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        body: `import { benchmark } from '/scripts/qa-polygon-scene.ts'; window.results = benchmark();`,
      }),
    );
    await page.goto(url);
    const report = await page.evaluate<{ runs: { geometries: number; textures: number }[] }>(
      'window.results',
    );
    assert(report);
    console.log(JSON.stringify(report));
    const warm = report.runs[1];
    for (const run of report.runs.slice(2)) {
      assert.equal(run.geometries, warm.geometries);
      assert.equal(run.textures, warm.textures);
    }
  } finally {
    await page.close();
  }
}

await mkdir(screenshots, { recursive: true });
const config = { host: '127.0.0.1', port: 0 };
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
  args: ['--enable-unsafe-swiftshader'],
});
try {
  const dev = await createServer({ server: { ...config, hmr: false, watch: null }, logLevel: 'silent' });
  await dev.listen();
  const server = process.env.QA_DEV ? dev : await preview({ preview: config, logLevel: 'silent' });
  try {
    for (const mobile of [false, true]) await device(browser, server.resolvedUrls!.local[0], mobile);
    await performanceProbe(browser, dev.resolvedUrls!.local[0]);
    console.log(`PASS Polygon desktop, compact, phone, landscape. Captures: ${screenshots}`);
  } finally {
    if (server !== dev) await server.close();
    await dev.close();
  }
} finally {
  await browser.close();
}
