import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, type Page } from 'playwright-core';
import { preview } from 'vite';

const server = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' });
const shots = process.env.QA_DASHBOARD_SCREENSHOTS;
if (shots) await mkdir(shots, { recursive: true });

async function screenshot(page: Page, name: string) {
  if (shots) await page.screenshot({ path: `${shots}/${name}.png` });
}

async function visibleText(page: Page, selector: string, value: string) {
  await page.waitForFunction(
    ([selector, value]) => document.querySelector(selector)?.textContent === value,
    [selector, value] as const,
  );
}

async function cluster(page: Page, width: number, height: number, wide: boolean) {
  const box = await page.locator('#dashboard-art').boundingBox();
  assert(box && box.width > 0 && box.height > 0);
  assert(Math.abs(box.x + box.width / 2 - width / 2) < 2, 'dashboard must be centered');
  if (wide) assert(box.width <= width * 0.64, 'the cockpit should leave the sides of play clear');
  assert(box.y >= height * 0.51, 'gauges stay in the lower half');
  assert(box.y + box.height <= height, 'no cutoff at the bottom');
  if (wide) assert(height - (box.y + box.height) <= 16, 'cockpit anchored to the bottom edge');
  assert.equal(await page.locator('#hud').getAttribute('data-dashboard'), wide ? 'wide' : 'compact');
  for (const id of ['#water-value', '#health-value', '#dash-pulse .dash-bolt']) {
    assert(await page.locator(id).isVisible());
    const face = await page.locator(id).boundingBox();
    assert(face && face.x >= box.x && face.x + face.width <= box.x + box.width);
  }
  assert.equal(await page.locator('#nozzle-1').isVisible(), wide);
  assert.equal(await page.locator('#gadget-1').isVisible(), wide);
  assert.equal(await page.locator('#dashboard [id^="dash-build-"]').count(), 0);
  assert.equal(await page.locator('#build-buttons .build-button:visible').count(), 4);
}

async function checkContrast(page: Page) {
  // Check real pixels: the black ink should separate the marks from the world
  // without pale keylines or a frosted layer inside either dial.
  const railNames = [
    'water-rail',
    'health-rail',
    'dash-pulse-rail',
    'nozzle-1-rail',
    'nozzle-2-rail',
    'gadget-row-1-rail',
    'gadget-row-2-rail',
  ];
  assert.equal(
    await page.locator('#dashboard-art linearGradient, #dashboard-art radialGradient').count(),
    0,
  );
  for (const id of railNames)
    assert.equal(
      await page.locator('#' + id).evaluate((el) => getComputedStyle(el).stroke),
      'rgb(0, 0, 0)',
    );
  assert.equal(
    await page
      .locator(
        '#dashboard-art [stroke="#fff"], #dashboard-art [stroke="#ffffff"], #dashboard-art [filter]',
      )
      .count(),
    0,
  );
  for (const [name, hex, ground] of [
    ['asphalt', '#606862', [96, 104, 98]],
    ['paving', '#f4d893', [244, 216, 147]],
  ] as const) {
    const backdrop = await page.addStyleTag({
      content: `html,body { background:${hex} } #street, .hud-top, .hud-bottom { visibility:hidden }`,
    });
    try {
      const shot = await page.screenshot(shots ? { path: `${shots}/${name}-backdrop.png` } : {});
      const samples = await page.evaluate(
        async ({ data, ground, railNames }) => {
          const image = new Image();
          image.src = 'data:image/png;base64,' + data;
          await image.decode();
          const canvas = document.createElement('canvas');
          canvas.width = image.width;
          canvas.height = image.height;
          const ctx = canvas.getContext('2d')!;
          ctx.drawImage(image, 0, 0);
          const light = (rgb: readonly number[]) =>
            rgb.slice(0, 3).reduce((sum, component, i) => {
              const c = component / 255;
              return (
                sum +
                [0.2126, 0.7152, 0.0722][i] * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
              );
            }, 0);
          const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
          const backdropLight = light(ground);
          const results: Record<string, number> = {};
          for (const id of railNames) {
            const path = document.getElementById(id) as unknown as SVGPathElement;
            const ratios = [0.36, 0.58, 0.72].map((at) => {
              const offset = path.getTotalLength() * at;
              const p = path.getPointAtLength(offset).matrixTransform(path.getScreenCTM()!);
              const rgba = ctx.getImageData(Math.round(p.x) - 2, Math.round(p.y) - 2, 5, 5).data;
              let max = 0;
              for (let i = 0; i < rgba.length; i += 4)
                max = Math.max(max, contrast(light(Array.from(rgba.slice(i, i + 3))), backdropLight));
              return max;
            });
            results[id] = Math.min(...ratios);
          }
          const dials = [
            ['water-value', 450, [87, 176, 242]],
            ['health-value', 990, [181, 0, 35]],
          ] as const;
          const fills: { id: string; top: number[]; bottom: number[]; expected: number[] }[] = [];
          for (const [id, x, tint] of dials) {
            const text = document.getElementById(id) as unknown as SVGTextElement;
            const m = text.getScreenCTM()!;
            const reading = text.getBoundingClientRect();
            const rgba = ctx.getImageData(
              Math.floor(reading.left),
              Math.floor(reading.top),
              Math.ceil(reading.width),
              Math.ceil(reading.height),
            ).data;
            let dark = 1;
            let bright = 0;
            for (let i = 0; i < rgba.length; i += 4) {
              const pixel = light(Array.from(rgba.slice(i, i + 3)));
              dark = Math.min(dark, pixel);
              bright = Math.max(bright, pixel);
            }
            results[id] = contrast(dark, bright);
            const rgbAt = (y: number) => {
              const p = new DOMPoint(x - 37, y).matrixTransform(m);
              return Array.from(ctx.getImageData(Math.round(p.x), Math.round(p.y), 1, 1).data).slice(
                0,
                3,
              );
            };
            fills.push({
              id,
              top: rgbAt(156),
              bottom: rgbAt(270),
              expected: tint.map((c, i) => Math.round(c * 0.24 + ground[i] * 0.76)),
            });
          }
          return { results, fills };
        },
        { data: shot.toString('base64'), ground: [...ground], railNames },
      );
      for (const [id, value] of Object.entries(samples.results)) {
        const threshold = id.endsWith('-value') ? 4.5 : 3;
        assert(
          value >= threshold,
          `${id} is hard to distinguish from ${name} (contrast ${value.toFixed(2)})`,
        );
      }
      for (const { id, top, bottom, expected } of samples.fills) {
        assert.deepEqual(top, bottom, `${id} should have the same tint across the whole full dial`);
        assert(
          top.every((v, i) => Math.abs(v - expected[i]) <= 2),
          `${id} should be flat sketch color over the world at 24% opacity: ${top} vs ${expected}`,
        );
      }
      console.log(
        `PASS cockpit contrast over ${name}`,
        Object.fromEntries(Object.entries(samples.results).map(([id, value]) => [id, value.toFixed(2)])),
      );
    } finally {
      await backdrop.evaluate((node) => node.parentNode?.removeChild(node));
    }
  }
}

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
    const desktop = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    desktop.on('pageerror', (error) => errors.push(error.message));
    await desktop.goto(url);
    await desktop.locator('#start-run').click();
    await cluster(desktop, 1366, 768, true);
    await visibleText(desktop, '#water-value', '300');
    await visibleText(desktop, '#health-value', '100');
    await visibleText(desktop, '#dash-points-value', '36');
    await visibleText(desktop, '#dash-reserve-value', '0/4');
    await visibleText(desktop, '#dash-nozzle-0', 'NEEDLE');
    await screenshot(desktop, 'desktop-prep');
    await checkContrast(desktop);

    await desktop.locator('#buy-tank').click();
    await visibleText(desktop, '#dash-points-value', '24');
    await visibleText(desktop, '#dash-reserve-value', '1/4');
    await desktop.locator('#build-buttons [data-kind=sprinkler]').click();
    assert.equal(
      await desktop.locator('#build-buttons [data-kind=sprinkler]').getAttribute('aria-pressed'),
      'true',
    );
    assert.equal(await desktop.locator('#dashboard [data-empty=true][id^=gadget-]').count(), 4);
    await desktop.locator('#swap-nozzle').click();
    await desktop.locator('#nozzle-2[data-active=true]').waitFor();
    await desktop.keyboard.press('q');
    await desktop.locator('#nozzle-1[data-active=true]').waitFor();
    await desktop.locator('#skip-prep').click();

    await desktop.locator('#dash-fire-pulse').click();
    await visibleText(desktop, '#water-value', '292');
    assert.match((await desktop.locator('#pulse-status').textContent()) ?? '', /^[1-5]s$/);
    assert(await desktop.locator('#build-buttons [data-kind=sprinkler]').isDisabled());
    await desktop.locator('#use-tank').click();
    await visibleText(desktop, '#water-value', '300');
    await visibleText(desktop, '#dash-reserve-value', '0/4');
    await desktop.keyboard.press('Escape');
    await desktop.locator('#nozzle-a').selectOption('hammer');
    await visibleText(desktop, '#dash-nozzle-0', 'WATER HAMMER');
    await desktop.locator('#resume-game').click();
    await screenshot(desktop, 'desktop-defense');
    await desktop.close();

    const touch = await browser.newPage({
      viewport: { width: 390, height: 740 },
      hasTouch: true,
      isMobile: true,
    });
    touch.on('pageerror', (error) => errors.push(error.message));
    await touch.goto(url);
    await touch.locator('#start-run').tap();
    await cluster(touch, 390, 740, false);
    await visibleText(touch, '#water-value', '300');
    await touch.locator('#swap-nozzle').tap();
    await touch.locator('#swap-nozzle[data-nozzle=wide]').waitFor();
    await screenshot(touch, 'touch-portrait');
    await touch.setViewportSize({ width: 740, height: 390 });
    await cluster(touch, 740, 390, false);
    await screenshot(touch, 'touch-landscape');
    await touch.locator('#skip-prep').tap();
    await touch.locator('#dash-fire-pulse').tap();
    await visibleText(touch, '#water-value', '292');
    await touch.close();
    assert.deepEqual(errors, []);
    console.log(
      'PASS cockpit: live instruments, prep actions, both nozzle slots, Pulse, desktop and touch',
    );
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
