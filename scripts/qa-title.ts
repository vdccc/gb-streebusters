import assert from 'node:assert/strict';
import { chromium, type Locator, type Page } from 'playwright-core';
import { preview } from 'vite';
import { ATTACK_IDS, GEAR_IDS, MOD_IDS, SUPPORT_IDS, WATER_IDS } from '../src/expansion/ids';
import { entries as expansion } from '../src/expansion/registry';
import { CASUAL_NOZZLE_ORDER, compatible, MUTATORS, NOZZLE_ORDER, NOZZLES } from '../src/nozzles';
import { DEFAULT_RULES } from '../src/rules';
import { zapReach } from '../src/zap';
import { assertModalFits } from './qa-modal';

const polygonOnly: Record<string, true> = {
  W02: true,
  W07: true,
  W09: true,
  W10: true,
  W11: true,
  W12: true,
};
const casualWater = WATER_IDS.filter((id) => !(id in polygonOnly));
assert.deepEqual(
  CASUAL_NOZZLE_ORDER,
  NOZZLE_ORDER.filter((id) => !(id in polygonOnly)),
);

const activeMods = MOD_IDS.filter((id) =>
  CASUAL_NOZZLE_ORDER.some((base) => compatible(base, id) === id),
);
const additions = new Map<string, { label: string; description: string }>([
  ...casualWater.map((id) => [`nozzle:${id}`, expansion[id]] as const),
  ...activeMods.map((id) => [`mutator:${id}`, expansion[id]] as const),
  ...GEAR_IDS.map((id) => [`field:${id}`, expansion[id]] as const),
  ...[...ATTACK_IDS, ...SUPPORT_IDS].map((id) => [`enemy:${id}`, expansion[id]] as const),
] as const);

const pairKey = 'streetbusters.v1.nozzlePair';
const savedPair = JSON.stringify({ slots: ['W08', 'narrow'], mutators: ['standard', 'M01'], active: 1 });

async function checkBay(page: Page, saved: boolean) {
  await page.locator('#street[data-camera=attract]').waitFor();
  const { width, height } = page.viewportSize()!;
  const bounds = await page.locator('#garage-stage').boundingBox();
  assert(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width);
  assert(bounds.y + bounds.height <= height && bounds.height > 100, 'live bay must fit on screen');
  for (const id of [
    'start-run',
    'start-short',
    'garage-bench',
    'polygon',
    'open-briefing',
    'open-settings',
    'open-equipment',
    'language',
  ]) {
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
  assert.equal(await page.locator('.dispatch-actions :is(#start-run, #start-short)').count(), 2);
  assert.equal(await page.locator('#menu-best').textContent(), '1,234');
  assert.equal(await page.locator('#start-bonglandia, #prototype-link, #depot').count(), 0);
  assert.equal(await page.getByRole('button', { name: /test spray/i }).count(), 0);
  const fittings = page.locator('[data-fitting]');
  assert.deepEqual(
    await fittings.evaluateAll((els) => els.map((el) => el.getAttribute('data-fitting'))),
    [...CASUAL_NOZZLE_ORDER],
  );
  const rack = page.locator('#fittings');
  await fittings.first().scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: 'Next fittings' }).click();
  assert(await rack.evaluate((el) => el.scrollLeft > 0));
  await page.getByRole('button', { name: 'Previous fittings' }).click();
  assert.equal(await rack.evaluate((el) => el.scrollLeft), 0);
  for (const button of await fittings.all()) {
    await button.scrollIntoViewIfNeeded();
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
  assert.equal(await selected.getAttribute('data-fitting'), 'narrow');
  assert.equal(await page.locator('#test-mutator').inputValue(), saved ? 'M01' : 'standard');
  await selected.scrollIntoViewIfNeeded();
  assert.equal(await page.locator('#test-readout').getAttribute('aria-busy'), 'false');
  assert.match(await page.locator('#test-readout').innerText(), /3 targets at 4 tiles/);
}

async function checkFittings(dialog: Locator, touch: boolean) {
  const rows = dialog.locator('table tbody tr');
  const actual = await rows.evaluateAll((lines) =>
    lines.map((row) => ({
      nozzle: row.querySelector('th[scope=row] button')?.getAttribute('data-entry'),
      mods: Array.from(row.querySelectorAll('td button'), (el) => el.getAttribute('data-entry')),
    })),
  );
  assert.equal(actual.length, CASUAL_NOZZLE_ORDER.length);
  const expected = CASUAL_NOZZLE_ORDER.map((id) => ({
    nozzle: `nozzle:${id}`,
    mods: Object.keys(MUTATORS)
      .filter((mod) => compatible(id, mod) === mod)
      .map((mod) => `mutator:${mod}`),
  }));
  assert.deepEqual(actual, expected);
  const selected = dialog.locator('table button[aria-pressed=true]');
  assert.equal(await selected.getAttribute('data-entry'), expected[0].nozzle);
  if (touch) return;

  for (const [key, entry] of [
    ['ArrowRight', 'mutator:standard'],
    ['ArrowDown', 'mutator:standard'],
    ['ArrowLeft', expected[1].nozzle],
    ['ArrowUp', expected[0].nozzle],
    ['End', expected[0].mods.at(-1)],
    ['Home', expected[0].nozzle],
  ] as const) {
    await selected.press(key);
    assert.equal(await selected.getAttribute('data-entry'), entry);
    assert(await selected.evaluate((el) => el === document.activeElement));
  }
}

async function catalogue(page: Page, touch: boolean) {
  const activate = (button: Locator) => (touch ? button.tap() : button.press('Enter'));
  await activate(page.locator('#open-equipment'));
  const dialog = page.getByRole('dialog', { name: 'Equipment' });
  await dialog.waitFor();
  await assertModalFits(page, '#equipment-dialog', 'equipment dialog');
  assert.equal(await page.locator('#test-readout').getAttribute('aria-busy'), 'false');
  // Sample on the event itself; a slow renderer can finish the animation before the next RPC.
  const replay = await dialog.evaluateHandle((root) => {
    const result = { key: '', active: 0 };
    root.querySelector('#replay-art')!.addEventListener('click', () => {
      const svg = root.querySelector<SVGSVGElement>('.catalogue-stage svg')!;
      result.key = svg.dataset.art!;
      result.active = svg.getAnimations({ subtree: true }).length;
    });
    return result;
  });
  const drawings = new Set<string>();
  const entries = new Set<string>();
  const groups = await dialog.locator('[data-group]').all();
  assert.equal(groups.length, 6);
  for (const group of groups) {
    await activate(group);
    const fittings = (await group.getAttribute('data-group')) === 'fittings';
    if (fittings) await checkFittings(dialog, touch);
    for (const entry of await dialog.locator('[data-entry]').all()) {
      await activate(entry);
      const key = await entry.getAttribute('data-entry');
      assert(key);
      const repeated = entries.has(key);
      if (repeated) assert(fittings && key.startsWith('mutator:'), `Duplicate equipment entry ${key}`);
      const standard = key === 'mutator:standard';
      const artKey = standard
        ? await entry.locator('xpath=ancestor::tr/th/button').getAttribute('data-entry')
        : key;
      assert(artKey);
      if (fittings) {
        assert.equal(await dialog.locator('table [aria-pressed=true]').count(), 1);
        assert.equal(await entry.getAttribute('aria-pressed'), 'true');
      }
      entries.add(key);
      const addition = additions.get(artKey);
      const rotor = key === 'mutator:quad' || key === 'mutator:octo';
      if (rotor) {
        const detail = await dialog.locator('.catalogue-detail').innerText();
        assert.match(detail, /damage\/s per bot/);
        assert.match(detail, /Needle/);
        assert.doesNotMatch(detail, /\.\d{4,}/);
      }
      if (addition) {
        const detail = dialog.locator('.catalogue-detail');
        const title = standard ? `${addition.label} · Standard` : addition.label;
        assert.equal(await detail.locator('h3').textContent(), title, key);
        const spec = await detail.locator('.catalogue-spec').innerText();
        assert(spec && !/undefined|NaN/.test(spec), `Missing specifications for ${key}`);
        if (artKey.startsWith('nozzle:')) {
          assert.match(spec, /damage/);
          assert.match(spec, / m /);
          if (artKey === 'nozzle:W06') {
            assert.match(spec, / L\/bubble/);
            assert.match(spec, /\/emission/);
            assert.match(spec, / s cadence/);
            assert.doesNotMatch(spec, /L\/cast|between casts|л за выстрел|между выстрелами/i);
          } else {
            assert.match(spec, / L\/cast/);
          }
        }
        const effect = await detail.locator('.catalogue-spec + p').textContent();
        assert(effect?.includes(addition.description), `Wrong effect for ${key}`);
      }
      if (addition || rotor) {
        await activate(dialog.locator('#replay-art'));
        const motion = await replay.jsonValue();
        assert.equal(motion.key, artKey);
        assert.equal(motion.active > 0, !touch, `Unexpected replay motion for ${key}`);
      }
      const svg = dialog.locator('.catalogue-stage svg.item-demo');
      assert.equal(await svg.getAttribute('data-art'), artKey);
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
      assert.equal(drawings.has(drawing.paths), repeated || standard, `Unexpected effect for ${key}`);
      drawings.add(drawing.paths);
      if (touch) assert.equal(drawing.active, 0, `Reduced motion for ${key}`);
    }
    await activate(dialog.locator('#replay-art'));
  }
  await replay.dispose();
  assert.equal(additions.size, 76);
  for (const key of additions.keys()) assert(entries.has(key), `Missing equipment entry ${key}`);
  assert(entries.has('nozzle:conductor') && entries.has('field:capacitor'));
  assert(entries.has('mutator:quad') && entries.has('mutator:octo'));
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

async function previewCasts(page: Page, trigger: 'tap' | 'click') {
  const modifier = page.locator('#test-mutator');
  const result = page.locator('#test-readout[aria-busy=false]');
  for (const id of casualWater) {
    await fire(page, id, trigger);
    const expected = Object.entries(MUTATORS).filter(([mod]) => compatible(id, mod) === mod);
    if (expected.length > 1) {
      assert(await modifier.isVisible(), `${id} must expose its mutators`);
      const available = await modifier.locator('option:enabled').allTextContents();
      assert.deepEqual(
        available,
        expected.map(([, mod]) => mod.label),
        `${id} mutator options`,
      );
    } else {
      assert(await modifier.isHidden(), `${id} has only Standard`);
    }
    assert.equal(await page.locator('#test-name').textContent(), NOZZLES[id].label);
    await result.waitFor();
    const report = await result.innerText();
    const match = report.match(/^([0-3])[/]3 targets · ([0-9.]+) tiles · ([0-9.]+) L$/);
    assert(match && Number(match[2]) > 0, `${id}: ${report}`);
    const price = DEFAULT_RULES.mechanic[id].cost;
    if (id === 'W06') {
      // Practice.aimCast holds Hydrogenic for 36 ticks; each emission releases a dense bubble fan.
      const { interval, bubbles, cost } = DEFAULT_RULES.mechanic.W06;
      const perEmission = Math.max(1, Math.round(bubbles));
      const emissions = Math.ceil(36 / interval);
      const accumulated = emissions * perEmission * cost;
      const liters = Number(match[3]);
      assert(
        liters > cost * perEmission,
        `Missing continuous dense bubble emission (${perEmission} bubbles): ${report}`,
      );
      assert(
        Math.abs(liters - accumulated) < 0.06,
        `Hydrogenic preview must accumulate ${emissions} emissions × ${perEmission} bubbles (${accumulated.toFixed(1)} L): ${report}`,
      );
    } else if (id === 'W08') assert(Number(match[3]) > price, `Missing standpipe supply: ${report}`);
    else assert.equal(Number(match[3]), price, id);
  }
  await fire(page, 'W01', trigger);
  await modifier.selectOption('M22');
  await page.locator('#test-readout[aria-busy=true]').waitFor();
  await result.waitFor();
  const round = await result.innerText();
  assert(round.match(/^([0-3])[/]3 targets · ([0-9.]+) tiles · ([0-9.]+) L$/), round);
  assert.match(await page.locator('#test-effect').innerText(), /round patch/i);
  await fire(page, 'narrow', trigger);
  assert.equal(await modifier.inputValue(), 'M01');
  await result.waitFor();
  const stitch = await result.innerText();
  assert(stitch.startsWith('1/3') && stitch.endsWith('12.2 L'), stitch);
  await modifier.selectOption('saver');
  await page.locator('#test-readout[aria-busy=true]').waitFor();
  await result.waitFor();
  assert((await result.innerText()).endsWith('9.7 L'), 'Flow Saver preview must change actual spending');
}

async function garageBench(page: Page) {
  await page.locator('#garage-bench').click();
  const options = await page
    .locator('#nozzle-a option')
    .evaluateAll((nodes) => nodes.map((node) => (node as HTMLOptionElement).value));
  assert.deepEqual(options, [...CASUAL_NOZZLE_ORDER]);
  await page.locator('#nozzle-a').selectOption('W08');
  await page.locator('#nozzle-b').selectOption('narrow');
  await page.locator('#mutator-b').selectOption('M01');
  await page.locator('#close-bench').click();
  await page.reload();
  await page.locator('[data-fitting=W08][aria-pressed=true]').waitFor();
  assert(await page.locator('#test-mutator').isVisible());
  assert.equal(await page.locator('#test-mutator').inputValue(), 'standard');
  await fire(page, 'narrow', 'click');
  assert.equal(await page.locator('#test-mutator').inputValue(), 'M01');
  const saved = await page.evaluate((key) => localStorage.getItem(key), pairKey);
  assert.deepEqual(JSON.parse(saved!), {
    slots: ['W08', 'narrow'],
    mutators: ['standard', 'M01'],
    active: 0,
  });
  await page.locator('#polygon').click();
  const polygonWeapons = page.locator('#polygon-setup .poly-weapon');
  await polygonWeapons.first().waitFor();
  const ids = await polygonWeapons.evaluateAll((nodes) =>
    nodes.map((node) => (node as HTMLElement).dataset.nozzle),
  );
  assert.deepEqual(ids, [...NOZZLE_ORDER]);
  await page.locator('#polygon-exit').click();
}

async function calibrate(page: Page, touch: boolean) {
  const stage = (await page.locator('#garage-stage').boundingBox())!;
  // Exclude the readout: the rendered lane itself must change when the targets light up.
  const clip = { ...stage, height: stage.height * 0.75 };
  const idle = await page.screenshot({ clip });
  const trigger = touch ? 'tap' : 'click';
  for (const [id, count, liters] of [
    ['wide', 3, '13.0'],
    ['narrow', 1, '12.2'],
    ['triple', 3, '12.2'],
    ['rotary', 3, '12.3'],
    ['hammer', 1, '12.7'],
    ['conductor', 3, ''],
  ] as const) {
    if (id === 'narrow') await fire(page, 'rotary', trigger);
    await fire(page, id, trigger);
    const modifier = page.locator('#test-mutator');
    const available = await modifier.locator('option:enabled').allTextContents();
    const expected = Object.entries(MUTATORS).filter(([mod]) => compatible(id, mod) === mod);
    assert.deepEqual(
      available,
      expected.map(([, mod]) => mod.label),
    );
    if ((await modifier.inputValue()) !== 'standard') await modifier.selectOption('standard');
    const result = page.locator('#test-readout[aria-busy=false]');
    await result.waitFor();
    const report = await result.innerText();
    const raw = 7.6 * NOZZLES[id].reach;
    const reach = id === 'conductor' ? zapReach(raw) : raw;
    if (id === 'conductor') {
      assert.match(
        report,
        new RegExp(`^${count}/3 targets · ${reach.toFixed(1)} tiles · capacitor [0-9.]+%$`),
        id,
      );
    } else {
      assert.equal(report, `${count}/3 targets · ${reach.toFixed(1)} tiles · ${liters} L`, id);
    }
    if (id === 'wide') assert(!idle.equals(await page.screenshot({ clip })), 'empty live bay');

    await fire(page, id, touch ? 'tap' : id === 'rotary' ? 'Space' : 'Enter');
    await result.waitFor();
    assert.equal(await result.innerText(), report, `${id} must reset and repeat on activation`);
    console.log(id, report);
  }
  await previewCasts(page, trigger);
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
  if (touch) assert.equal(await page.locator('.mobile-wave').textContent(), '1/19');
  assert.equal(await page.locator('.objective').count(), 3);
  assert.equal(await page.locator('#civic-points').innerText(), '36');
  const meter = page.locator('#water-meter');
  assert.equal(await meter.evaluate((p: HTMLProgressElement) => p.value), 300);
  const equipped = page.locator('#swap-nozzle');
  assert.equal(await equipped.getAttribute('data-nozzle'), 'narrow');
  assert.equal(await equipped.getAttribute('data-mutator'), short ? 'M01' : 'standard');
  const pair = await page.evaluate((key) => localStorage.getItem(key), pairKey);
  assert.equal(pair, short ? savedPair : null);
  if (short) {
    await equipped.click();
    assert.equal(await equipped.getAttribute('data-nozzle'), 'W08');
    await equipped.click();
  }
  if (touch) await page.locator('#hud .touch-rig').waitFor();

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

async function checkLanguage(page: Page) {
  const garage = page.locator('#street[data-camera=attract]');
  const start = page.locator('#start-run strong');
  const selector = page.locator('#language');
  await page.goto(base);
  await garage.waitFor();
  assert.equal(await selector.inputValue(), 'ru');
  assert.equal(await start.innerText(), 'Начать игру');
  await page.getByRole('button', { name: 'Управление' }).click();
  await page.getByText('Взаимодействовать', { exact: true }).waitFor();
  await page.keyboard.press('Escape');

  await page.getByRole('combobox', { name: 'Язык' }).selectOption('en');
  await page.locator('html[lang=en] #street[data-camera=attract]').waitFor();
  assert.equal(await start.innerText(), 'Start game');
  await page.goto(`${base}?short=1&route=2`);
  await page.locator('#hud[data-phase=prep]').waitFor();
  assert.equal(await page.locator('#wave-number').innerText(), 'Wave 1');
  await page.locator('#pause-game').click();
  await page.locator('#pause-menu').click();

  await page.getByRole('combobox', { name: 'Language' }).selectOption('ru');
  await page.locator('html[lang=ru] #street[data-camera=attract]').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('route'), '2');
  await page.locator('#start-run').click();
  await page.locator('#hud[data-phase=prep]').waitFor();
  assert.equal(await page.locator('#wave-number').innerText(), 'Волна 1');
  await page.getByRole('button', { name: 'К бою' }).click();
  await page.locator('#hud[data-phase=combat]').waitFor();
  console.log(
    'PASS Russian browser locale, translated guide, saved override and garage after quick-start',
  );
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
  const russian = await browser.newPage({ locale: 'ru-RU', viewport: { width: 1080, height: 720 } });
  try {
    await checkLanguage(russian);
  } finally {
    await russian.close();
  }
  const layouts = [
    { name: 'desktop', width: 1220, height: 740, touch: false },
    { name: 'landscape', width: 740, height: 360, touch: true },
    { name: 'portrait', width: 360, height: 640, touch: true },
    { name: 'small landscape', width: 568, height: 320, touch: true },
  ];
  for (const { name, width, height, touch } of layouts) {
    const page = await browser.newPage({
      locale: 'en-US',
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
          localStorage.setItem('streetbusters.v1.best', '2345');
          localStorage.setItem('streetbusters.v1.best19', '1234');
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
        if (!short && name === 'desktop') await garageBench(page);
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
