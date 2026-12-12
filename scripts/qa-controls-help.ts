import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, type Locator, type Page } from 'playwright-core';
import { preview } from 'vite';

const server = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' });
const shots = process.env.QA_CONTROLS_SCREENSHOTS;
if (shots) await mkdir(shots, { recursive: true });

function activate(node: Locator, touch: boolean) {
  return touch ? node.tap() : node.click();
}

async function guide(page: Page, selector: string, touch: boolean, count: number) {
  const panel = page.locator(selector);
  const primary = panel.locator(touch ? '.touch-guide' : '.keyboard-guide');
  const alternate = panel.locator(touch ? '.keyboard-guide' : '.touch-guide');
  assert(await primary.isVisible());
  assert(await alternate.isHidden());
  assert.equal(await primary.locator('dd').count(), count);
  assert.match(
    await primary
      .locator('dd')
      .allTextContents()
      .then((items) => items.join(' ')),
    /[Mm]ove/,
  );
}

async function noOverlap(a: Locator, other: Locator) {
  const first = await a.boundingBox();
  const second = await other.boundingBox();
  assert(first);
  if (!second) return;
  assert(
    first.x + first.width <= second.x ||
      second.x + second.width <= first.x ||
      first.y + first.height <= second.y ||
      second.y + second.height <= first.y,
    `overlap: ${a} and ${other}`,
  );
}

try {
  const address = server.httpServer.address();
  assert(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}/`;
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
    args: ['--enable-unsafe-swiftshader'],
  });
  try {
    for (const [name, width, height, touch] of [
      ['desktop', 1366, 768, false],
      ['compact', 1024, 600, false],
      ['portrait', 390, 740, true],
      ['landscape', 740, 390, true],
    ] as const) {
      const page = await browser.newPage({
        viewport: { width, height },
        hasTouch: touch,
        isMobile: touch,
      });
      page.setDefaultTimeout(20_000);
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.goto(url);
        const titleHelp = page.locator('#dispatch .controls summary');
        await activate(titleHelp, touch);
        await guide(page, '#dispatch .controls', touch, touch ? 11 : 13);
        await activate(titleHelp, touch);
        await activate(page.locator('#open-settings'), touch);
        assert(await page.locator('#pause-controls').isHidden(), 'only an in-game pause shows Controls');
        await activate(page.locator('#settings-back'), touch);
        await activate(page.locator('#start-run'), touch);
        await page.locator('#hud[data-phase=prep]').waitFor();
        const spawn = page.locator('#spawn-controls');
        await spawn.waitFor();
        await guide(page, '#spawn-controls', touch, 6);
        if (shots) await page.screenshot({ path: `${shots}/${name}-spawn.png` });
        const box = await spawn.boundingBox();
        assert(
          box && box.x >= 0 && box.y > 0 && box.x + box.width <= width && box.y + box.height <= height,
        );
        for (const other of [
          '#pause-game',
          '#skip-prep',
          '#open-bench',
          '.tank-rack',
          '.objectives',
          '#build-tools',
          '.touch-actions',
        ]) {
          await noOverlap(spawn, page.locator(other));
        }

        await activate(page.locator('#pause-game'), touch);
        const paused = page.getByRole('dialog', { name: 'Shift paused' });
        await paused.waitFor();
        assert(await spawn.isHidden(), 'spawn reminder should not sit under the modal');
        const summary = page.locator('#pause-controls summary');
        await summary.waitFor();
        assert((await page.locator('#pause-controls dl:visible').count()) === 0);
        const time = await page.locator('#wave-clock').textContent();
        if (touch) await summary.tap();
        else {
          await page.keyboard.press('Tab');
          assert(await summary.evaluate((node) => node === document.activeElement));
          await page.keyboard.press('Space');
        }
        await guide(page, '#pause-controls', touch, touch ? 11 : 13);
        assert.equal(await page.locator('#wave-clock').textContent(), time);
        assert(await page.locator('#volume').isVisible(), 'settings still available');
        if (name === 'desktop') {
          const resume = await page.locator('#resume-game').boundingBox();
          assert(resume && resume.y + resume.height <= height, 'Resume is not pushed below fold');
        }
        if (shots) await page.screenshot({ path: `${shots}/${name}-pause.png` });
        if (touch) await activate(page.locator('#resume-game'), touch);
        else await page.keyboard.press('Escape');
        await paused.waitFor({ state: 'hidden' });
        await spawn.waitFor();

        await activate(page.locator('#dismiss-spawn-controls'), touch);
        await spawn.waitFor({ state: 'hidden' });
        assert(await page.locator('#street').evaluate((node) => node === document.activeElement));
        await activate(page.locator('#pause-game'), touch);
        await paused.waitFor();
        await activate(page.locator('#pause-restart'), touch);
        await spawn.waitFor(); // A new run can show the reminder; not every wave.
        await activate(page.locator('#skip-prep'), touch);
        await page.locator('#hud[data-phase=combat]').waitFor();
        assert(await spawn.isHidden(), 'leaving prep removes the help without pausing play');
        await activate(page.locator('#pause-game'), touch);
        await paused.waitFor();
        await activate(summary, touch);
        await guide(page, '#pause-controls', touch, touch ? 11 : 13);
        await activate(page.locator('#resume-game'), touch);
        await paused.waitFor({ state: 'hidden' });
        assert.equal(await page.locator('#hud').getAttribute('data-phase'), 'combat');
        assert(await spawn.isHidden());
        assert.deepEqual(errors, []);
        console.log(
          `PASS ${name}: title and Pause controls, non-blocking spawn card, dismiss/restart, hides in combat.`,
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
