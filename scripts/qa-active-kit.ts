import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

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
        await press('#start-prep');
        const bench = await page.locator('#open-bench').boundingBox();
        const pulse = await page.locator('#dash-pulse-readout').boundingBox();
        assert(bench && pulse);
        assert(Math.abs(bench.x + bench.width / 2 - page.viewportSize()!.width / 2) < 2);
        assert(bench.y + bench.height < pulse.y, 'Bench should sit above Pulse');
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
        const drawings = page.locator('.bench-art svg');
        assert.equal(await drawings.count(), 8);
        assert.equal(
          new Set(await drawings.evaluateAll((nodes) => nodes.map((n) => n.innerHTML))).size,
          8,
        );
        const fitted = (slot: string) =>
          page.locator(`.bench-art [data-equipped="${slot}"]`).allInnerTexts();
        assert.deepEqual(await fitted('AB'), ['Standard']);
        for (const [id, label] of [
          ['triple', 'Trident'],
          ['rotary', 'Twin Rotor'],
          ['hammer', 'Water Hammer'],
          ['narrow', 'Needle'],
        ]) {
          await page.locator('#nozzle-a').selectOption(id);
          assert.deepEqual(await fitted('A'), [label]);
        }
        await page.locator('#mutator-a').selectOption('bank');
        await page.locator('#mutator-b').selectOption('saver');
        assert.deepEqual(await fitted('A'), ['Needle', 'Bank Shot']);
        assert.deepEqual(await fitted('B'), ['Street Fan', 'Flow Saver']);
        assert.equal(await page.locator('#pulse-mode').count(), 0, 'Pulse is always radial');
        if (touch) await press('#close-bench');
        else await page.keyboard.press('Escape');
        await page.locator('#swap-nozzle[data-nozzle=narrow][data-mutator=bank]').waitFor();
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
        await press('#start-prep');
        await press('#open-bench');
        await page.locator('#nozzle-loadout').waitFor();
        assert.equal(await page.locator('#nozzle-a').inputValue(), 'narrow');
        assert.equal(await page.locator('#mutator-a').inputValue(), 'bank');
        assert.equal(await page.locator('#mutator-b').inputValue(), 'saver');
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
