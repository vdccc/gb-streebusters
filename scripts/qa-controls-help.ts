import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, type Locator, type Page } from 'playwright-core';
import { preview } from 'vite';
import { assertModalFits } from './qa-modal';

const server = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' });
const shots = process.env.QA_CONTROLS_SCREENSHOTS;
if (shots) await mkdir(shots, { recursive: true });

function activate(node: Locator, touch: boolean) {
  return touch ? node.tap() : node.click();
}

async function focused(node: Locator) {
  assert(await node.evaluate((el) => el === document.activeElement), `Expected focus on ${node}`);
}

async function openGuide(page: Page, touch: boolean, paused: boolean) {
  const opener = page.getByRole('button', {
    name: paused ? 'Controls' : 'Field controls',
    exact: true,
  });
  assert.equal(await opener.getAttribute('aria-controls'), 'briefing');
  assert.equal(await opener.getAttribute('aria-haspopup'), 'dialog');
  if (touch) await opener.tap();
  else if (paused) {
    await page.keyboard.press('Tab');
    await focused(opener);
    await page.keyboard.press('Space');
  } else await opener.press('Enter');
  const panel = page.getByRole('dialog', { name: 'Field controls' });
  await panel.waitFor();
  await assertModalFits(page, '#briefing', 'controls guide');
  assert.equal(await panel.getAttribute('aria-modal'), 'true');
  await focused(panel.locator('#briefing-title'));
  assert.equal(await panel.locator('#briefing-body').evaluate((node) => node.scrollTop), 0);
  assert(await page.locator('#street').evaluate((node) => node.hasAttribute('inert')));
  assert(await page.locator('#dispatch').isHidden());
  assert(await page.locator('#settings').isHidden());

  const primary = panel.locator(touch ? '.touch-guide' : '.keyboard-guide');
  const alternate = panel.locator(touch ? '.keyboard-guide' : '.touch-guide');
  assert(await primary.isVisible());
  assert(await alternate.isHidden());
  assert.equal(await primary.locator('dd').count(), touch ? 5 : 8);
  assert.match(await primary.innerText(), /move/i);
  if (touch)
    assert.match(
      await primary.innerText(),
      /push past the outer ring to slide.*double-tap while sliding to Dash in the slide direction/is,
    );
  for (const key of ['action:use', 'action:salvage', 'build:barrier']) {
    assert(await primary.locator(`svg[data-art="${key}"]`).isVisible(), key);
  }
  const tools = primary.locator('div[data-art="build:barrier"]');
  assert.match(await tools.innerText(), touch ? /tap a tile twice/i : /1–5/);
  const box = panel.locator('[data-demo="build:cabinet"]');
  assert(await box.locator('svg.brief-demo').isVisible());
  const command = box.locator(touch ? '.brief-touch' : '.brief-key');
  assert(await command.isVisible());
  assert.equal(await command.innerText(), touch ? 'Tap Switchbox' : 'Press 5');
  assert.match(await box.innerText(), /3 steps.*dry gaps.*3 ground bots.*8 damage.*2 s/is);
  const moves = panel.locator('.briefing-features');
  assert.equal(await moves.locator('.brief-demo').count(), 7);
  const dash = moves.locator('[data-demo="action:dash"]');
  const control = dash.locator(touch ? '.brief-touch' : '.brief-key');
  assert(await control.isVisible());
  assert.equal(
    await control.textContent(),
    touch ? 'double-tap while sliding to dash that way' : 'double-tap a WASD or arrow key',
  );
  assert.match(await dash.innerText(), /glide at 6\.5 m\/s.*12 L/is);
  assert.match(await moves.locator('[data-demo="action:dodge"]').innerText(), /0\.12 s.*0\.5 s/is);
  assert.equal(await moves.locator(touch ? '.brief-key:visible' : '.brief-touch:visible').count(), 0);
  assert.match(await moves.innerText(), touch ? /Counterjet\s+.*instant/i : /RMB\s+.*instant/i);
  assert.doesNotMatch(await moves.innerText(), /hold to charge/i);
  return panel;
}

async function exerciseDemos(page: Page, panel: Locator, touch: boolean) {
  const motion = panel.locator('#briefing-motion');
  const close = panel.getByRole('button', { name: 'Close', exact: true });
  const body = panel.locator('#briefing-body');
  const demos = panel.locator('.brief-demo');
  assert(
    await demos.evaluateAll((nodes) =>
      nodes.every((node) => node.getAnimations({ subtree: true }).length > 0),
    ),
  );
  if (!touch) {
    await page.keyboard.press('Tab');
    await focused(body);
    await page.keyboard.press('Shift+Tab');
    await focused(close);
    await page.keyboard.press('Tab');
    await focused(body);
    await page.keyboard.press('Tab');
    await focused(motion);
    await page.keyboard.press('Space');
  } else await motion.tap();
  assert.equal(await motion.getAttribute('aria-pressed'), 'true');
  assert(
    await demos.evaluateAll((nodes) =>
      nodes.every((node) =>
        node.getAnimations({ subtree: true }).every((animation) => animation.playState === 'paused'),
      ),
    ),
  );
  await activate(motion, touch);
  assert.equal(await motion.getAttribute('aria-pressed'), 'false');
  if (touch) {
    assert(await body.evaluate((node) => node.scrollHeight > node.clientHeight));
    await body.evaluate((node) => (node.scrollTop = node.scrollHeight));
  }
  const bounds = await close.boundingBox();
  const viewport = page.viewportSize()!;
  assert(bounds && bounds.x >= 0 && bounds.y >= 0);
  assert(bounds.x + bounds.width <= viewport.width && bounds.y + bounds.height <= viewport.height);
}

async function garage(page: Page, touch: boolean, name: string) {
  const preview = page.locator('[data-fitting=rotary]');
  await activate(preview, touch);
  await page.locator('#test-readout[aria-busy=true]').waitFor();
  const panel = await openGuide(page, touch, false);
  assert.equal(await page.locator('#test-readout').getAttribute('aria-busy'), 'false');
  assert(await page.locator('#hud').isHidden());
  assert.equal(await page.locator('#wave-clock').textContent(), '');
  if (page.viewportSize()!.width >= 720) {
    const columns = await panel
      .locator('.briefing-body > section')
      .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().x));
    assert(columns[0] < columns[1] && columns[1] < columns[2], 'demos, controls, then gear');
  }
  if (shots) await page.screenshot({ path: `${shots}/${name}-briefing.png` });
  await page.keyboard.press('Enter');
  await page.keyboard.press('1');
  assert(await panel.isVisible());
  await exerciseDemos(page, panel, touch);
  await page.keyboard.press('Escape');
  await page.locator('#dispatch').waitFor();
  await focused(page.locator('#open-briefing'));
  assert.equal(await page.locator('#wave-clock').textContent(), '');
  await activate(page.locator('#open-settings'), touch);
  assert(await page.locator('#pause-controls').isHidden(), 'only an in-game pause shows Controls');
  await activate(page.locator('#settings-back'), touch);
}

async function pauseGuide(page: Page, touch: boolean, escape: boolean) {
  const paused = page.getByRole('dialog', { name: 'Shift paused' });
  await activate(page.locator('#pause-game'), touch);
  await paused.waitFor();
  await assertModalFits(page, '#settings', 'pause menu');
  const clock = page.locator('#wave-clock');
  const time = await clock.textContent();
  const panel = await openGuide(page, touch, true);
  await page.keyboard.press('1');
  await page.keyboard.press('Enter');
  if (escape) await page.keyboard.press('Escape');
  else await activate(panel.getByRole('button', { name: 'Close', exact: true }), touch);
  await paused.waitFor();
  await focused(page.locator('#pause-controls'));
  assert.equal(await clock.textContent(), time);
  assert(await page.locator('#volume').isVisible(), 'settings still available');
  assert(await panel.isHidden());
}

async function prep(page: Page, short: boolean) {
  await page.locator('#hud[data-phase=prep]').waitFor();
  assert(await page.locator('#briefing').isHidden());
  assert.equal(await page.locator('#wave-clock').textContent(), short ? '0:09' : '0:20');
  await focused(page.locator('#street'));
}

async function stills(page: Page, system: boolean) {
  await page.emulateMedia({ reducedMotion: system ? 'reduce' : 'no-preference' });
  await page.locator('#open-settings').click();
  await page.locator('#reduce-effects').setChecked(!system);
  await page.locator('#settings-back').click();
  const panel = await openGuide(page, false, false);
  assert(await panel.locator('#briefing-motion').isHidden());
  const demos = panel.locator('.brief-demo');
  assert.equal(
    await demos.evaluateAll(
      (nodes) => nodes.flatMap((node) => node.getAnimations({ subtree: true })).length,
    ),
    0,
  );
  for (const part of ['needle', 'mech', 'ring', 'burst', 'bottle-fill']) {
    const still = demos.locator(`.demo-${part}`).first();
    assert(
      await still.evaluate((node) => {
        const svg = node as SVGGraphicsElement;
        return svg.getBBox().width > 0 && Number(getComputedStyle(svg).opacity) > 0;
      }),
      `The ${part} diagram must remain visible`,
    );
  }
  for (const move of ['dash', 'dodge']) {
    const diagram = demos.and(panel.locator(`[data-art="action:${move}"]`));
    assert(await diagram.isVisible());
    const layer = diagram.locator('[data-from]').first();
    assert.equal(await layer.evaluate((node) => getComputedStyle(node).transform), 'none');
  }
  const arc = panel.locator('svg[data-art="build:cabinet"] [data-cue="trace"] path');
  assert(
    await arc.evaluate((node) => {
      const style = getComputedStyle(node);
      return (
        style.stroke !== 'none' &&
        style.strokeDasharray === 'none' &&
        node.getBoundingClientRect().width > 0
      );
    }),
    'The wet path stays connected without motion',
  );
  await page.keyboard.press('Tab');
  await focused(panel.locator('#briefing-body'));
  await page.keyboard.press('Tab');
  await focused(panel.locator('#close-briefing'));
  await page.keyboard.press('Enter');
  await focused(page.locator('#open-briefing'));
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
      ['small-landscape', 568, 320, true],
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
        await garage(page, touch, name);
        const short = name === 'compact' || name === 'portrait';
        if (name === 'compact') await page.goto(new URL('?short=1', url).href);
        else await activate(page.locator(short ? '#start-short' : '#start-run'), touch);
        await prep(page, short);
        await pauseGuide(page, touch, true);
        if (name === 'desktop') {
          const resume = await page.locator('#resume-game').boundingBox();
          assert(resume && resume.y + resume.height <= height, 'Resume is not pushed below fold');
        }
        if (shots) await page.screenshot({ path: `${shots}/${name}-pause.png` });
        if (touch) await page.locator('#resume-game').tap();
        else await page.keyboard.press('Escape');
        await page.locator('#settings').waitFor({ state: 'hidden' });
        assert(await page.locator('#briefing').isHidden());

        await activate(page.locator('#pause-game'), touch);
        await activate(page.locator('#pause-restart'), touch);
        await page.locator('#settings').waitFor({ state: 'hidden' });
        await prep(page, short);
        await activate(page.locator('#skip-prep'), touch);
        await page.locator('#hud[data-phase=combat]').waitFor();
        await pauseGuide(page, touch, false);
        await activate(page.locator('#resume-game'), touch);
        await page.locator('#settings').waitFor({ state: 'hidden' });
        assert.equal(await page.locator('#hud').getAttribute('data-phase'), 'combat');
        assert.deepEqual(errors, []);
        console.log(`PASS ${name}: optional guide, direct prep, restart, pause and combat.`);
      } finally {
        await page.close();
      }
    }
    const reduced = await browser.newPage();
    try {
      await reduced.goto(url);
      await stills(reduced, true);
      await stills(reduced, false);
      console.log('PASS reduced motion: system and game preferences independently keep stills.');
    } finally {
      await reduced.close();
    }
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
