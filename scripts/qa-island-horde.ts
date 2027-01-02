import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { compatible, hasMutators, MUTATORS, CASUAL_NOZZLE_ORDER, NOZZLES } from '../src/nozzles';
import { MOD_IDS } from '../src/expansion/ids';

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
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
    page.setDefaultTimeout(25_000);
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (m) => {
      if (m.type() === 'error' && /three|webgl|shader/i.test(m.text())) errors.push(m.text());
    });
    await page.goto(`http://127.0.0.1:${address.port}/?route=2`);
    await page.locator('#start-run').click();
    await page.locator('#hud[data-phase="prep"]').waitFor();
    const street = page.locator('#street');
    const swap = page.locator('#swap-nozzle');
    const slotA = page.locator('#nozzle-a');
    const slotB = page.locator('#nozzle-b');
    const current = () => swap.getAttribute('data-nozzle');
    await swap.waitFor();
    assert.equal(await page.locator('#hud select').count(), 0);
    assert.equal(await current(), 'narrow');
    await swap.click();
    assert.equal(await current(), 'wide');
    assert(await street.evaluate((el) => el === document.activeElement));
    await page.keyboard.press('q');
    assert.equal(await current(), 'narrow');
    await page.locator('#open-bench').click();
    await slotA.waitFor();
    const mod = page.locator('#mutator-a');
    assert.equal(CASUAL_NOZZLE_ORDER.length, 13);
    for (const slot of [slotA, slotB]) {
      assert.deepEqual(
        await slot.locator('option').allTextContents(),
        CASUAL_NOZZLE_ORDER.map((id) => NOZZLES[id].label),
      );
    }
    await page.keyboard.press('Tab');
    assert(await slotA.evaluate((e) => e === document.activeElement));
    await page.keyboard.press('Tab');
    assert(
      await page
        .locator('.bench-patterns button')
        .first()
        .evaluate((e) => e === document.activeElement),
    );
    for (let i = 0; i <= CASUAL_NOZZLE_ORDER.length; i++) await page.keyboard.press('Tab');
    assert(await slotB.evaluate((e) => e === document.activeElement));
    await page.locator('#mutator-a').selectOption('bank');
    await slotA.selectOption('wide');
    assert.equal(await page.locator('#mutator-b').inputValue(), 'bank');
    await page.locator('#mutator-a').selectOption('saver');
    assert.equal(await slotB.inputValue(), 'narrow', 'choosing the other fitting swaps slots');
    await slotB.selectOption('rotary');
    await page.locator('#close-bench').click();
    await page.keyboard.press('q');
    assert.equal(await current(), 'rotary');
    await page.reload();
    await page.locator('#start-run').click();
    await page.locator('#hud[data-phase="prep"]').waitFor();
    await swap.waitFor();
    assert.equal(await current(), 'rotary');
    await page.keyboard.press('q');
    assert.equal(await current(), 'wide');
    await page.getByRole('button', { name: 'Map', exact: true }).click();
    await page.locator('#street[data-camera=district]').waitFor();
    const pins = page.locator('.bearing[data-phase=preview][data-transport=ship]:visible b');
    await pins.nth(1).waitFor();
    assert.deepEqual(await pins.allTextContents(), ['S', 'NW']);
    if (process.env.QA_ISLAND_SCREENSHOT) {
      await page.screenshot({ path: process.env.QA_ISLAND_SCREENSHOT });
    }
    await page.getByRole('button', { name: 'Map', exact: true }).click();
    await page.locator('#street[data-camera=field]').waitFor();
    await page.locator('.bearing:visible').first().waitFor({ state: 'hidden' });
    assert.equal(await swap.getAttribute('data-mutator'), 'saver');
    const chosen = new Set<string>();
    for (const id of CASUAL_NOZZLE_ORDER) {
      await page.locator('#open-bench').click();
      await slotA.waitFor();
      await slotA.selectOption(id);
      const choices = Object.keys(MUTATORS).filter((value) => compatible(id, value) === value);
      assert.deepEqual(
        await mod
          .locator('option:not([hidden])')
          .evaluateAll((options) => options.map((option) => option.getAttribute('value'))),
        choices,
        id,
      );
      assert.equal(await mod.isDisabled(), !hasMutators(id));
      if (hasMutators(id)) {
        for (const value of choices) {
          await mod.selectOption(value);
          assert.equal(await swap.getAttribute('data-mutator'), value, `${id}: ${value}`);
          chosen.add(value);
        }
        await mod.selectOption('standard');
      }
      const backup = await slotB.inputValue();
      assert.notEqual(id, backup);
      await page.locator('#close-bench').click();
      await page.getByRole('button', { name: 'End prep' }).click();
      await page.locator('#hud[data-phase=combat]:not([inert])').waitFor();
      assert.equal(await current(), id);
      await page.keyboard.press('q');
      assert.equal(await current(), backup);
      await page.keyboard.press('q');
      assert.equal(await current(), id);
      const before = await page.locator('#water-meter').evaluate((e: HTMLProgressElement) => e.value);
      await page.mouse.move(512, 252);
      await page.mouse.down();
      try {
        await page.waitForFunction(
          (value) => document.querySelector<HTMLProgressElement>('#water-meter')!.value < value,
          before - 1,
        );
      } finally {
        await page.mouse.up();
      }
      await page.keyboard.press('Escape');
      await page.locator('#pause-restart').waitFor();
      assert(await slotA.isHidden());
      await slotA.evaluate((e: HTMLSelectElement) => {
        e.value = 'wide';
        e.dispatchEvent(new Event('change'));
      });
      assert.equal(await current(), id);
      await page.locator('#pause-restart').click();
      await page.locator('#hud[data-phase="prep"]').waitFor();
    }
    for (const id of MOD_IDS) assert(chosen.has(id), `Missing early modifier ${id}`);
    assert.deepEqual(errors, []);
    console.log(
      'PASS island/horde smoke: full-island map, casual fittings, compatible modifiers, Q and saved loadout',
    );
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
