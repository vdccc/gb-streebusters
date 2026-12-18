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
        await guide(page, '#dispatch .controls', touch, touch ? 12 : 14);
        await activate(titleHelp, touch);
        await activate(page.locator('#open-settings'), touch);
        assert(await page.locator('#pause-controls').isHidden(), 'only an in-game pause shows Controls');
        await activate(page.locator('#settings-back'), touch);
        const short = name === 'compact' || name === 'portrait';
        if (name === 'compact') await page.goto(new URL('?short=1', url).href);
        else await activate(page.locator(short ? '#start-short' : '#start-run'), touch);
        const briefing = page.getByRole('dialog', { name: 'Shift briefing' });
        const startPrep = page.locator('#start-prep');
        const hud = page.locator('#hud');
        const clock = page.locator('#wave-clock');
        await briefing.waitFor();
        assert.equal(
          await page.locator('#briefing-mode').textContent(),
          short ? 'Short Shift' : 'Classic',
        );
        await guide(page, '#briefing', touch, touch ? 6 : 8);
        assert.equal(await briefing.locator('.briefing-features > div').count(), 5);
        const demos = briefing.locator('.brief-demo');
        assert.equal(await demos.count(), 5);
        assert.equal(
          await demos.evaluateAll((nodes) =>
            nodes.every((node) => node.getAnimations({ subtree: true }).length > 0),
          ),
          true,
        );
        if (width >= 720) {
          const columns = await briefing
            .locator('.briefing-body > section')
            .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().x));
          assert(columns[0] < columns[1] && columns[1] < columns[2], 'demos, controls, then gear');
        }
        assert(await hud.isHidden());
        assert(await page.locator('#dispatch').isHidden());
        assert(await page.locator('#street').evaluate((node) => node.hasAttribute('inert')));
        assert.equal(await clock.textContent(), '', 'prep has not been created yet');
        await page.keyboard.press('Enter');
        await page.keyboard.press('1');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(1250);
        assert(await briefing.isVisible(), 'unrelated keys and time do not start prep');
        assert.equal(await clock.textContent(), '');
        const action = await startPrep.boundingBox();
        assert(action && action.x >= 0 && action.y >= 0 && action.y + action.height <= height);
        if (shots) await page.screenshot({ path: `${shots}/${name}-briefing.png` });

        if (touch) {
          const scroller = page.locator('#briefing-body');
          assert(await scroller.evaluate((node) => node.scrollHeight > node.clientHeight));
          await scroller.evaluate((node) => (node.scrollTop = node.scrollHeight));
          assert(await startPrep.isVisible());
          await startPrep.tap();
        } else {
          assert(
            await page.locator('#briefing-title').evaluate((node) => node === document.activeElement),
          );
          await page.keyboard.press('Tab');
          assert(
            await page.locator('#briefing-body').evaluate((node) => node === document.activeElement),
          );
          await page.keyboard.press('Tab');
          assert(
            await page.locator('#briefing-motion').evaluate((node) => node === document.activeElement),
          );
          await page.keyboard.press('Tab');
          assert(await startPrep.evaluate((node) => node === document.activeElement));
          await page.keyboard.press('Enter');
        }
        await page.locator('#hud[data-phase=prep]').waitFor();
        assert(await briefing.isHidden());
        assert.equal(await clock.textContent(), short ? '0:09' : '0:20');
        assert(await page.locator('#street').evaluate((node) => node === document.activeElement));

        await activate(page.locator('#pause-game'), touch);
        const paused = page.getByRole('dialog', { name: 'Shift paused' });
        await paused.waitFor();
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
        await guide(page, '#pause-controls', touch, touch ? 12 : 14);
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
        assert(await briefing.isHidden(), 'resuming must not reopen the briefing');

        await activate(page.locator('#pause-game'), touch);
        await paused.waitFor();
        await activate(page.locator('#pause-restart'), touch);
        await briefing.waitFor();
        assert(await hud.isHidden());
        assert.equal(
          await page.locator('#briefing-mode').textContent(),
          short ? 'Short Shift' : 'Classic',
        );
        assert.equal(await page.locator('#briefing-body').evaluate((node) => node.scrollTop), 0);
        const motion = page.locator('#briefing-motion');
        await activate(motion, touch);
        assert.equal(await motion.getAttribute('aria-pressed'), 'true');
        await page.waitForFunction(
          () =>
            document.querySelectorAll('.brief-demo').length === 5 &&
            [...document.querySelectorAll('.brief-demo')].every((node) =>
              node
                .getAnimations({ subtree: true })
                .every((animation) => animation.playState === 'paused'),
            ),
        );
        await activate(startPrep, touch);
        await page.locator('#hud[data-phase=prep]').waitFor();
        assert.equal(await clock.textContent(), short ? '0:09' : '0:20');
        await activate(page.locator('#skip-prep'), touch);
        await page.locator('#hud[data-phase=combat]').waitFor();
        assert(await briefing.isHidden(), 'the briefing stays closed during play');
        await activate(page.locator('#pause-game'), touch);
        await paused.waitFor();
        await activate(summary, touch);
        await guide(page, '#pause-controls', touch, touch ? 12 : 14);
        await activate(page.locator('#resume-game'), touch);
        await paused.waitFor({ state: 'hidden' });
        assert.equal(await page.locator('#hud').getAttribute('data-phase'), 'combat');
        assert(await briefing.isHidden());
        assert.deepEqual(errors, []);
        console.log(`PASS ${name}: briefing holds the full prep timer, restart, and Pause controls.`);
      } finally {
        await page.close();
      }
    }
    const reduced = await browser.newPage({ reducedMotion: 'reduce' });
    try {
      await reduced.goto(url);
      await reduced.locator('#start-run').click();
      await reduced.getByRole('dialog', { name: 'Shift briefing' }).waitFor();
      assert(await reduced.locator('#briefing-motion').isHidden());
      assert.equal(
        await reduced
          .locator('.brief-demo')
          .evaluateAll((nodes) => nodes.flatMap((node) => node.getAnimations({ subtree: true })).length),
        0,
      );
      await reduced.locator('#start-prep').click();
      await reduced.locator('#hud[data-phase=prep]').waitFor();
      console.log('PASS reduced motion: static diagrams and explicit prep start.');
    } finally {
      await reduced.close();
    }
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
