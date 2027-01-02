import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright-core';
import { preview } from 'vite';

async function checkFittings(page: Page, touch: boolean) {
  const a = page.getByRole('group', { name: 'Slot A', exact: true });
  const b = page.getByRole('group', { name: 'Slot B', exact: true });
  const nozzle = a.getByRole('combobox', { name: 'Nozzle A' });
  const modA = a.getByRole('combobox', { name: 'Mutator A' });
  const modB = b.getByRole('combobox', { name: 'Mutator B' });
  const bank = modA.locator('option[value=bank]');
  const illustrations = new Set<string>();

  async function checkDemo(part: typeof a, key: string) {
    const demo = part.locator(`.item-demo[data-art="${key}"]`);
    assert(await demo.isVisible(), `Missing ${key} preview`);
    illustrations.add(await demo.innerHTML());
  }

  await checkDemo(a, 'mutator:standard');
  await checkDemo(b, 'mutator:standard');
  await checkDemo(b, 'nozzle:wide');
  for (const [id, label] of [
    ['triple', 'Trident'],
    ['rotary', 'Twin Rotor'],
    ['hammer', 'Water Hammer'],
    ['conductor', 'Chain Conductor'],
    ['narrow', 'Needle'],
  ]) {
    await nozzle.selectOption(id);
    const selected = a.getByRole('button', { pressed: true });
    assert.equal(await selected.innerText(), label);
    assert.equal(await selected.locator('.item-mark').count(), 1);
    assert.equal(await bank.isEnabled(), id === 'narrow');
    assert.equal(
      await modA.locator('option[value=saver]').isEnabled(),
      id !== 'conductor',
      `Flow Saver option for ${id}`,
    );
    await checkDemo(a, `nozzle:${id}`);
    if (id === 'rotary') {
      for (const variant of ['quad', 'octo']) {
        await modA.selectOption(variant);
        await checkDemo(a, `mutator:${variant}`);
      }
    }
    if (id === 'hammer') {
      assert.equal(await modA.inputValue(), 'standard');
      assert.match(await a.locator('output').innerText(), /L\/shot/);
      assert.match(await a.locator('output').innerText(), /0\.16 s/);
      for (const variant of ['gau', 'railgun']) {
        await modA.selectOption(variant);
        await checkDemo(a, 'mutator:' + variant);
        assert.match(await a.locator('output').innerText(), /L\/shot/);
      }
      await modA.selectOption('standard');
    }
    if (id === 'conductor') {
      assert.equal(await modA.inputValue(), 'standard');
      assert.match(
        await a.locator('output').innerText(),
        /Reach 6\.60 m.*Capacitor 27\.6%\/s.*within 4\.5 m of each struck bot/,
      );
    }
  }

  assert.equal(await modA.inputValue(), 'standard');
  await modA.selectOption('bank');
  await modB.selectOption('saver');
  await checkDemo(a, 'mutator:bank');
  await checkDemo(b, 'mutator:saver');
  assert.equal(illustrations.size, 13, 'Each nozzle and mutator has a different illustration');
  assert.match(await a.locator('output').innerText(), /Reach 105%.*Flow 108%/);

  const fan = a.getByRole('button', { name: 'Street Fan' });
  if (touch) await fan.tap();
  else await fan.press('Enter');
  assert.equal(await nozzle.inputValue(), 'wide');
  assert.equal(await modA.inputValue(), 'saver');
  assert.equal(await modB.inputValue(), 'bank');
  assert(await bank.isDisabled());
  await checkDemo(b, 'nozzle:narrow');
  await checkDemo(b, 'mutator:bank');
  await nozzle.selectOption('narrow');
  assert.equal(await modA.inputValue(), 'bank');
  assert.equal(await modB.inputValue(), 'saver');
}

async function checkConductor(page: Page, touch: boolean, press: (selector: string) => Promise<void>) {
  const slot = page.getByRole('group', { name: 'Slot A', exact: true });
  const fitting = slot.getByRole('button', { name: 'Chain Conductor' });
  if (touch) await fitting.tap();
  else await fitting.press('Enter');
  assert.equal(await page.locator('#mutator-a').inputValue(), 'standard');
  assert(
    await page.locator('#mutator-a option[value=saver]').isDisabled(),
    'Flow Saver must be unavailable on Chain Conductor',
  );
  await page.locator('#nozzle-b').selectOption('conductor');
  assert.equal(await page.locator('#nozzle-a').inputValue(), 'wide');
  assert.equal(await page.locator('#mutator-a').inputValue(), 'saver');
  assert.equal(await page.locator('#mutator-b').inputValue(), 'standard');
  await press('#close-bench');

  await page.locator('#hud[data-phase=prep]:not([inert])').waitFor();
  const active = page.locator('#swap-nozzle[data-nozzle=conductor][data-mutator=standard]');
  await active.waitFor();
  const meter = page.locator('#dash-capacitor');
  assert(await meter.isVisible(), 'conductor capacitor meter visible without Bank');
  assert.equal(await meter.getAttribute('data-slot'), '1');
  assert.equal(await meter.getAttribute('data-bank'), '0');
  if (touch) await press('#swap-nozzle');
  else await page.keyboard.press('q');
  await page.locator('#swap-nozzle[data-nozzle=wide][data-mutator=saver]').waitFor();
  if (touch) await press('#swap-nozzle');
  else await page.keyboard.press('q');
  await active.waitFor();
  await page.reload();
  await page.locator('[data-fitting=conductor][aria-pressed=true]').waitFor();
  await press('#start-run');
  await active.waitFor();
  assert.match((await active.getAttribute('aria-label'))!, /Switch to Street Fan · Flow Saver/);
}

const server = await preview({
  preview: { host: '127.0.0.1', port: 0 },
  logLevel: 'silent',
});

try {
  const address = server.httpServer.address();
  assert(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}/`;
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
    args: ['--enable-unsafe-swiftshader'],
  });
  const errors: string[] = [];
  try {
    for (const touch of [false, true]) {
      const page = await browser.newPage({
        viewport: touch ? { width: 390, height: 740 } : { width: 1366, height: 768 },
        isMobile: touch,
        hasTouch: touch,
      });
      page.on('pageerror', (error) => errors.push(error.message));
      page.setDefaultTimeout(15_000);
      const press = async (selector: string) => {
        const node = page.locator(selector);
        if (touch) await node.tap();
        else await node.click();
      };
      try {
        await page.goto(url);
        await press('#start-run');
        await page.locator('#hud[data-phase=prep]').waitFor();
        const bench = await page.locator('#open-bench').boundingBox();
        if (touch) {
          assert(bench && bench.width >= 44 && bench.height >= 44, 'Bench reachable in prep dock');
          assert(await page.locator('#mobile-prep-dock').isVisible());
        } else {
          const pulse = await page.locator('#dash-pulse-readout').boundingBox();
          assert(bench && pulse);
          assert(Math.abs(bench.x + bench.width / 2 - page.viewportSize()!.width / 2) < 2);
          assert(bench.y + bench.height < pulse.y, 'Bench should sit above Pulse');
        }
        assert.equal(await page.locator('#prep-actions #open-bench').count(), 0);

        await press('#pause-game');
        await page.getByRole('heading', { name: 'Shift paused' }).waitFor();
        assert(await page.locator('#volume').isVisible());
        assert(await page.locator('#nozzle-loadout').isHidden());
        await press('#resume-game');

        await press('#open-bench');
        await page.getByRole('dialog', { name: 'Fitting Bench' }).waitFor();
        assert(await page.locator('#nozzle-loadout').isVisible());
        assert(await page.locator('#volume').isHidden());
        assert(await page.locator('#graphics-quality').isHidden());
        await page.waitForFunction(() => document.activeElement?.id === 'bench-title');
        assert(await page.locator('#impeller-work').isHidden());
        await checkFittings(page, touch);
        assert.equal(await page.locator('#pulse-mode').count(), 0, 'Pulse is always radial');
        if (touch) await press('#close-bench');
        else await page.keyboard.press('Escape');
        await page.locator('#swap-nozzle[data-nozzle=narrow][data-mutator=bank]').waitFor();
        assert.match(
          (await page.locator('#swap-nozzle').getAttribute('aria-label'))!,
          /Needle · Bank Shot equipped\. Switch to Street Fan · Flow Saver/,
        );
        await press('#skip-prep');
        assert(await page.locator('#open-bench').isHidden());
        if (touch) {
          await page.getByRole('button', { name: 'Counterjet', exact: true }).waitFor();
          await page.locator('[data-action="pulse"]').filter({ hasText: 'Pulse' }).tap();
        } else {
          await page.getByRole('button', { name: 'Fire water pulse' }).click();
        }
        await page.waitForFunction(
          () => document.querySelector<HTMLProgressElement>('#water-meter')?.value === 292,
        );
        await press('#swap-nozzle');
        await page.locator('#swap-nozzle[data-nozzle=wide][data-mutator=saver]').waitFor();
        await press('#pause-game');
        await page.locator('#resume-game').waitFor();
        assert(await page.locator('#nozzle-loadout').isHidden());
        // Direct change events still must not mutate combat loadout.
        await page.evaluate(() => {
          for (const [id, value] of [
            ['nozzle-a', 'hammer'],
            ['mutator-b', 'standard'],
          ]) {
            const select = document.getElementById(id) as HTMLSelectElement;
            select.value = value;
            select.dispatchEvent(new Event('change', { bubbles: true }));
          }
        });
        await press('#resume-game');
        await page.locator('#swap-nozzle[data-nozzle=wide][data-mutator=saver]').waitFor();

        await page.reload();
        await press('#start-run');
        await page.locator('#hud[data-phase=prep]').waitFor();
        await press('#open-bench');
        await page.locator('#nozzle-loadout').waitFor();
        assert.equal(await page.locator('#nozzle-a').inputValue(), 'narrow');
        assert.equal(await page.locator('#mutator-a').inputValue(), 'bank');
        assert.equal(await page.locator('#mutator-b').inputValue(), 'saver');
        assert.equal(await page.locator('#nozzle-b').inputValue(), 'wide');
        const activeSlot = page.getByRole('group', { name: 'Slot B', exact: true });
        assert(await activeSlot.getByText('Active', { exact: true }).isVisible());
        await checkConductor(page, touch, press);
        console.log(
          `PASS ${touch ? 'touch' : 'desktop'}: centered dedicated Bench, persistent fittings, radial Pulse, combat edit lock`,
        );
      } finally {
        await page.close();
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
