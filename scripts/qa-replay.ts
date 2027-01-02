import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { chromium, type Browser, type Page } from 'playwright-core';
import { preview } from 'vite';
import { parseReplay, type ReplayFile } from '../src/replay';
import { assertModalFits } from './qa-modal';

const outDir = '/tmp/replay-verify';
mkdirSync(outDir, { recursive: true });
const executablePath =
  process.env.CHROMIUM_PATH ||
  (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : chromium.executablePath());
const { server, url } = await (async () => {
  const server = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' });
  const address = server.httpServer.address();
  assert(address && typeof address !== 'string');
  return { server, url: `http://127.0.0.1:${address.port}/` };
})();

function collectErrors(page: Page, errors: string[], label: string) {
  page.on('pageerror', (error) => errors.push(`${label} pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`${label} console: ${message.text()}`);
  });
}

async function assertTargets(page: Page, selector: string, label: string) {
  const bad = await page.locator(selector).evaluate((root) => {
    const visible = (el: Element) => {
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      return (
        style.display !== 'none' && style.visibility !== 'hidden' && box.width > 0 && box.height > 0
      );
    };
    return Array.from(root.querySelectorAll<HTMLElement>('button, select, input[type="range"]'))
      .filter(visible)
      .filter((el) => {
        const box = el.getBoundingClientRect();
        return box.width < 44 || box.height < 44;
      })
      .map((el) => {
        const box = el.getBoundingClientRect();
        return `${(el.textContent ?? el.id ?? el.getAttribute('aria-label') ?? el.tagName)
          .trim()
          .replace(/\s+/g, ' ')
          .slice(0, 24)} (${Math.round(box.width)}x${Math.round(box.height)})`;
      });
  });
  assert.deepEqual(bad, [], `${label}: controls under 44px`);
}

async function assertBoxInViewport(page: Page, selector: string, label: string) {
  const box = await page.locator(selector).boundingBox();
  const viewport = page.viewportSize()!;
  assert(box, `${label}: missing ${selector}`);
  assert(box.x >= -0.5 && box.y >= -0.5, `${label}: ${selector} starts outside viewport`);
  assert(box.x + box.width <= viewport.width + 0.5, `${label}: ${selector} overflows right`);
  assert(box.y + box.height <= viewport.height + 0.5, `${label}: ${selector} overflows bottom`);
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    `${label}: document overflows horizontally`,
  );
}

async function downloadBy(page: Page, click: () => Promise<void>, destination: string) {
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), click()]);
  const filename = download.suggestedFilename();
  assert.match(filename, /\.streetbusters-replay\.json$/, 'download filename');
  await download.saveAs(destination);
  return filename;
}

async function seekTo(page: Page, tick: number) {
  await page.locator('#replay-slider').evaluate((input, value) => {
    (input as HTMLInputElement).value = String(value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, tick);
  await page.waitForFunction((value) => {
    const text = document.getElementById('replay-tick')?.textContent ?? '';
    return text.startsWith(`${value} /`);
  }, tick);
}

async function pauseReplay(page: Page) {
  const play = page.locator('#replay-play');
  for (let attempt = 0; attempt < 4; attempt++) {
    if ((await play.getAttribute('aria-pressed')) !== 'true') return;
    if (await page.locator('#replay-step').isDisabled()) {
      await page.waitForFunction(
        () => document.getElementById('replay-play')?.getAttribute('aria-pressed') === 'false',
      );
      return;
    }
    await play.evaluate((node) => (node as HTMLButtonElement).click());
    await page.waitForTimeout(40);
    if ((await play.getAttribute('aria-pressed')) === 'false') return;
  }
  assert.equal(await play.getAttribute('aria-pressed'), 'false');
}

async function chooseReplayFile(page: Page, path: string) {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser', { timeout: 10000 }),
    page.locator('#replay-load-file').click(),
  ]);
  await chooser.setFiles(path);
}

async function checkReplayEnd(page: Page, expected: ReplayFile) {
  await pauseReplay(page);
  const total = Number(await page.locator('#replay-slider').getAttribute('max'));
  assert.equal(total, expected.inputs.length);
  await seekTo(page, total);
  await page.locator('#replay-outcome').waitFor();
  assert.equal(await page.locator('#replay-outcome').getAttribute('data-state'), 'ok');
  const outcome = (await page.locator('#replay-outcome').textContent()) ?? '';
  assert.match(outcome, new RegExp(`${expected.summary.tick} ticks`));
  const score = Number(
    ((await page.locator('#replay-score').textContent()) ?? '').replace(/[^0-9]/g, ''),
  );
  assert.equal(score, expected.summary.score.total);
  const phaseLabels: Record<string, string> = {
    prep: 'Prep',
    combat: 'Defense',
    upgrade: 'Equipment',
    eviction: 'Rezoned',
    defeat: 'Evacuation',
    summary: 'Report',
  };
  assert.equal(await page.locator('#replay-phase').textContent(), phaseLabels[expected.summary.phase]);
  assert.equal(await page.locator('#replay-step').isDisabled(), true);
}

const errors: string[] = [];
let browser: Browser | undefined;
const downloadedPath = `${outDir}/library-download.streetbusters-replay.json`;
const pausePath = `${outDir}/pause-download.streetbusters-replay.json`;
let downloaded: ReplayFile;

try {
  browser = await chromium.launch({
    executablePath,
    args: ['--enable-unsafe-swiftshader'],
  });

  // ------------------------------------------------------------------ desktop
  {
    const context = await browser.newContext({
      viewport: { width: 800, height: 500 },
      acceptDownloads: true,
    });
    try {
      const page = await context.newPage();
      collectErrors(page, errors, 'desktop');
      page.setDefaultTimeout(12000);
      await page.goto(url);
      await page.locator('#dispatch').waitFor();
      await assertBoxInViewport(page, '#open-replays', 'desktop title replays button');
      await page.locator('#start-short').click();
      await page.locator('#hud[data-phase="prep"]').waitFor();

      // Real controls: build a sprinkler, move, end prep, spray.
      await page.keyboard.press('3');
      await page.mouse.move(452, 258);
      await page.locator('#build-tools[data-placement="ready"]').waitFor();
      await page.mouse.click(452, 258);
      await page.waitForFunction(() => document.getElementById('civic-points')?.textContent === '18');
      await page.keyboard.down('d');
      await page.waitForTimeout(280);
      await page.keyboard.up('d');
      await page.locator('#skip-prep').click();
      await page.locator('#hud[data-phase="combat"]').waitFor();
      await page.mouse.move(405, 190);
      await page.mouse.down();
      await page.waitForTimeout(700);
      await page.mouse.up();
      await page.waitForTimeout(120);

      // Pause autosaves and the pause menu exposes Save replay + Replays.
      await page.keyboard.press('Escape');
      await page.locator('#settings').waitFor();
      assert(await page.locator('#pause-save-replay').isVisible());
      assert(await page.locator('#pause-replays').isVisible());
      await assertModalFits(page, '#settings', 'pause sheet desktop');
      await assertTargets(page, '#settings', 'pause sheet desktop');
      await page.locator('#pause-replays').click();
      await page.locator('#replays').waitFor();
      await page.locator('.replay-item').first().waitFor();
      assert.equal(await page.locator('.replay-item').count(), 1);
      assert.match((await page.locator('#replays-summary').textContent()) ?? '', /^1 stored · /);
      const itemText = (await page.locator('.replay-item').first().innerText()).replace(/\s+/g, ' ');
      assert.match(itemText, /Short shift/);
      assert.match(itemText, /Route [1-6]/);
      await assertModalFits(page, '#replays', 'replay library desktop');
      await assertTargets(page, '#replays', 'replay library desktop');
      await assertBoxInViewport(page, '#replays', 'replay library desktop');
      await page.screenshot({ path: `${outDir}/library-desktop.png` });

      // Download from the library menu and validate the JSON.
      const suggested = await downloadBy(
        page,
        () => page.locator('.replay-item [data-action="download"]').click(),
        downloadedPath,
      );
      assert.match(suggested, /\.streetbusters-replay\.json$/);
      const downloadedText = readFileSync(downloadedPath, 'utf8');
      downloaded = parseReplay(downloadedText);
      assert.equal(downloaded.setup.short, true);
      assert.equal(downloaded.setup.start, 'campaign');
      assert.ok(downloaded.inputs.length > 30, 'recorded inputs');
      assert.ok(downloaded.actions.some((action) => action.kind === 'select'));
      assert.ok(downloaded.actions.some((action) => action.kind === 'place'));
      assert.ok(downloaded.actions.some((action) => action.kind === 'skip'));
      assert.ok(downloaded.actions.some((action) => action.kind === 'clearInput'));
      assert.ok(downloaded.snapshots.length >= 2);
      assert.ok(downloaded.events.some((event) => event.kind === 'build'));
      assert.ok(downloaded.events.some((event) => event.kind === 'waveStart'));
      assert.equal(downloaded.summary.outcome, 'incomplete');
      console.log(
        `PASS replay record/download: ${downloaded.inputs.length} ticks, ${downloaded.actions.length} actions, ${downloaded.snapshots.length} snapshots, ${downloaded.events.length} events, ${downloadedText.length} bytes`,
      );

      // Save replay from the pause sheet and compare with the stored payload.
      await page.locator('#replay-library-close').click();
      await page.locator('#replays').waitFor({ state: 'hidden' });
      await downloadBy(page, () => page.locator('#pause-save-replay').click(), pausePath);
      const paused = parseReplay(readFileSync(pausePath, 'utf8'));
      assert.equal(paused.inputs.length, downloaded.inputs.length);
      assert.equal(paused.summary.digest, downloaded.summary.digest);
      console.log('PASS pause Save replay download matches stored payload');

      // Reload: recording persists in the browser store.
      await page.reload();
      await page.locator('#dispatch').waitFor();
      await page.locator('#open-replays').click();
      await page.locator('#replays').waitFor();
      await page.locator('.replay-item').first().waitFor();
      assert.equal(await page.locator('.replay-item').count(), 1);
      assert.match((await page.locator('#replays-summary').textContent()) ?? '', /^1 stored · /);
      console.log('PASS stored replay persists across reload');

      // Watch stored replay: pause, step, seek, speed, stats/events, final state.
      await page.locator('.replay-item [data-action="watch"]').click();
      await page.locator('#replay-overlay').waitFor();
      await page.locator('#replay-title').waitFor();
      assert.match((await page.locator('#replay-subtitle').textContent()) ?? '', /Short shift/);
      await pauseReplay(page);
      await seekTo(page, 0);
      const startTick = Number(await page.locator('#replay-slider').inputValue());
      await page.locator('#replay-step').click();
      await page.waitForFunction(
        (tick) =>
          (document.getElementById('replay-tick')?.textContent ?? '').startsWith(`${tick + 1} /`),
        startTick,
      );
      const steppedTick = Number(await page.locator('#replay-slider').inputValue());
      assert.equal(steppedTick, startTick + 1);
      await page.waitForTimeout(150);
      assert.equal(Number(await page.locator('#replay-slider').inputValue()), steppedTick);

      await seekTo(page, 20);
      assert.match((await page.locator('#replay-pos').textContent()) ?? '', /-?\d+\.\d, -?\d+\.\d/);
      assert.match((await page.locator('#replay-water').textContent()) ?? '', /L/);
      assert.match((await page.locator('#replay-capacitor').textContent()) ?? '', /%/);
      assert.ok(Number(await page.locator('#replay-enemies').textContent()) >= 0);
      assert.equal(await page.locator('#replay-events li').count(), downloaded.events.length);
      assert.equal(
        await page.locator('#replay-log-count').textContent(),
        `${downloaded.events.length} events`,
      );
      await assertTargets(page, '#replay-overlay', 'replay overlay desktop');
      await assertBoxInViewport(page, '#replay-overlay', 'replay overlay desktop');

      await page.locator('#replay-speed').selectOption('4');
      const beforePlay = Number(await page.locator('#replay-slider').inputValue());
      await page.locator('#replay-play').click();
      await page.waitForFunction(
        (tick) => Number((document.getElementById('replay-slider') as HTMLInputElement).value) > tick,
        beforePlay,
      );
      await pauseReplay(page);
      const afterSpeed = Number(await page.locator('#replay-slider').inputValue());
      assert.ok(afterSpeed > beforePlay, 'speed playback advanced');
      await page.waitForTimeout(120);
      assert.equal(Number(await page.locator('#replay-slider').inputValue()), afterSpeed);
      await page.screenshot({ path: `${outDir}/overlay-desktop.png` });

      await checkReplayEnd(page, downloaded);
      await page.locator('#replay-exit').click();
      await page.locator('#replay-overlay').waitFor({ state: 'hidden' });
      await page.locator('#dispatch').waitFor();
      assert.equal(await page.evaluate(() => document.body.classList.contains('in-replay')), false);
      console.log('PASS replay play/pause/step/seek/speed/stats/events/final state');

      // Delete stored replay, then load the downloaded JSON via the file picker.
      await page.locator('#open-replays').click();
      await page.locator('#replays').waitFor();
      await page.locator('.replay-item').first().waitFor();
      await page.locator('.replay-item [data-action="delete"]').click();
      await page.locator('#replay-empty').waitFor();
      assert.equal(await page.locator('.replay-item').count(), 0);
      assert.match((await page.locator('#replays-summary').textContent()) ?? '', /^0 stored/);
      assert.equal(await page.locator('#replay-clear-all').isHidden(), true);
      await chooseReplayFile(page, downloadedPath);
      await page.locator('#replay-overlay').waitFor();
      await checkReplayEnd(page, downloaded);
      await page.locator('#replay-exit').click();
      await page.locator('#dispatch').waitFor();
      console.log('PASS delete + load downloaded replay JSON');

      // Corrupt file shows a graceful error and keeps the library open.
      const badPath = `${outDir}/bad.streetbusters-replay.json`;
      writeFileSync(badPath, JSON.stringify({ format: 'streetbusters-replay', version: 99 }));
      await page.locator('#open-replays').click();
      await page.locator('#replays').waitFor();
      await chooseReplayFile(page, badPath);
      await page.locator('#replay-library-status[data-state="error"]').waitFor();
      assert.match(
        (await page.locator('#replay-library-status').textContent()) ?? '',
        /Could not load replay/,
      );
      assert.equal(await page.locator('#replays').isVisible(), true);
      assert.equal(await page.locator('#replay-overlay').isHidden(), true);
      await page.locator('#replay-library-close').click();
      await page.locator('#replays').waitFor({ state: 'hidden' });
      rmSync(badPath, { force: true });
      console.log('PASS corrupt replay file handled gracefully');

      // Replay playback must not record itself.
      await page.locator('#open-replays').click();
      await page.locator('#replays').waitFor();
      assert.match((await page.locator('#replays-summary').textContent()) ?? '', /^0 stored/);
      await page.locator('#replay-library-close').click();
      console.log('PASS replay playback did not store a replay');

      // Pause, restart and menu actions preserve the run, and Clear all empties the library.
      await page.locator('#start-short').click();
      await page.locator('#hud[data-phase="prep"]').waitFor();
      await page.waitForTimeout(180);
      await page.keyboard.press('Escape');
      await page.locator('#settings').waitFor();
      await page.locator('#pause-restart').click();
      await page.locator('#hud[data-phase="prep"]').waitFor();
      await page.keyboard.down('d');
      await page.waitForTimeout(220);
      await page.keyboard.up('d');
      await page.keyboard.press('Escape');
      await page.locator('#settings').waitFor();
      await page.locator('#pause-menu').click();
      await page.locator('#dispatch').waitFor();
      await page.locator('#open-replays').click();
      await page.locator('#replays').waitFor();
      await page.locator('.replay-item').nth(1).waitFor();
      assert.equal(await page.locator('.replay-item').count(), 2);
      page.once('dialog', (dialog) => dialog.accept());
      await page.locator('#replay-clear-all').click();
      await page.locator('#replay-empty').waitFor();
      assert.equal(await page.locator('.replay-item').count(), 0);
      assert.match((await page.locator('#replays-summary').textContent()) ?? '', /^0 stored/);
      await page.locator('#replay-library-close').click();
      console.log('PASS pause/restart/menu autosave and Clear all');
    } finally {
      await context.close();
    }
  }

  // ------------------------------------------------------------------- mobile
  {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      acceptDownloads: true,
    });
    try {
      const page = await context.newPage();
      collectErrors(page, errors, 'mobile');
      page.setDefaultTimeout(12000);
      await page.goto(url);
      await page.locator('#dispatch').waitFor();
      await page.locator('#open-replays').waitFor();
      assertBoxInViewport(page, '#open-replays', 'mobile title replays button');
      assert.equal(
        await page
          .locator('#open-replays')
          .evaluate((node) => node.getBoundingClientRect().height >= 44),
        true,
      );

      // Create a stored replay from a real mobile run, then open the library list.
      await page.locator('#start-short').tap();
      await page.locator('#hud[data-phase="prep"]').waitFor();
      await page.keyboard.press('Escape');
      await page.locator('#settings').waitFor();
      await assertModalFits(page, '#settings', 'pause sheet mobile');
      await assertTargets(page, '#settings', 'pause sheet mobile');
      await page.locator('#pause-replays').tap();
      await page.locator('#replays').waitFor();
      await page.locator('.replay-item').first().waitFor();
      assert.equal(await page.locator('.replay-item').count(), 1);
      assert.match((await page.locator('#replays-summary').textContent()) ?? '', /^1 stored · /);
      await assertModalFits(page, '#replays', 'replay library mobile');
      await assertTargets(page, '#replays', 'replay library mobile');
      await assertBoxInViewport(page, '#replays', 'replay library mobile');
      await page.screenshot({ path: `${outDir}/library-mobile.png` });

      // Load the downloaded JSON file and inspect the mobile replay overlay.
      await chooseReplayFile(page, downloadedPath);
      await page.locator('#replay-overlay').waitFor();
      await page.locator('#replay-title').waitFor();
      await pauseReplay(page);
      await seekTo(page, 20);
      await assertTargets(page, '#replay-overlay', 'replay overlay mobile');
      await assertBoxInViewport(page, '#replay-overlay', 'replay overlay mobile');
      await page.screenshot({ path: `${outDir}/overlay-mobile.png` });
      await checkReplayEnd(page, downloaded);
      await page.locator('#replay-exit').tap();
      await page.locator('#replay-overlay').waitFor({ state: 'hidden' });
      // Exiting returns to the paused live run that opened the replay.
      await page.locator('#settings').waitFor();
      await page.locator('#pause-menu').tap();
      await page.locator('#dispatch').waitFor();
      assert.equal(await page.evaluate(() => document.body.classList.contains('in-replay')), false);
      console.log('PASS mobile library + overlay fit, final state and clean return');
    } finally {
      await context.close();
    }
  }

  assert.deepEqual(errors, [], `console/page errors:\n${errors.join('\n')}`);
  console.log('PASS replay QA complete');
} finally {
  if (browser) await browser.close().catch(() => {});
  await server.close();
}
