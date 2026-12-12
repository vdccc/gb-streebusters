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
  assert.equal(await page.locator('#dashboard .dash-gadget[data-empty=true]:visible').count(), 0);
  assert.equal(await page.locator('#dashboard [id^="dash-build-"]').count(), 0);
  assert.equal(await page.locator('#build-buttons .build-button:visible').count(), 4);
}

async function checkConnections(page: Page, wide: boolean) {
  const { gaps, tilted } = await page.evaluate((wide) => {
    const svg = document.querySelector<SVGSVGElement>('#dashboard-art')!;
    const element = <T extends SVGGraphicsElement>(id: string) =>
      document.getElementById(id) as unknown as T;
    const joints: [string, string, number, number][] = [
      ['dash-pulse-back', 'water-back', 526, 243],
      ['dash-pulse-back', 'health-back', 914, 243],
    ];
    if (wide) {
      joints.push(
        ['nozzle-1-back', 'water-back', 374, 183],
        ['nozzle-2-back', 'water-back', 369, 227],
        ['dash-reserve-back', 'water-back', 450, 297],
        ['dash-points-back', 'health-back', 990, 297],
      );
    }
    const gaps = joints.filter(([a, b, x, y]) => {
      const probe = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM()!);
      return [a, b].some((id) => {
        const node = element<SVGGeometryElement>(id);
        return !node.isPointInFill(probe.matrixTransform(node.getScreenCTM()!.inverse()));
      });
    });
    const tilted = wide
      ? ['nozzle-1', 'nozzle-2', 'gadget-row-1', 'gadget-row-2'].filter((id) => {
          const m = element(id).getCTM()!;
          return Math.abs(m.b) > 0.0001 || Math.abs(m.c) > 0.0001;
        })
      : [];
    return { gaps, tilted };
  }, wide);
  assert.deepEqual(gaps, [], 'each tab should overlap the face rather than leave a visible seam');
  assert.deepEqual(tilted, [], 'side capsules should sit level');
}
async function checkBacking(page: Page) {
  // Read rendered pixels to make sure the backing stays local, opaque, and flat
  // on both a road and a bright plaza. The actual gauge values stay unoutlined.
  assert.equal(
    await page
      .locator('#dashboard-art linearGradient, #dashboard-art radialGradient, #dashboard-art [filter]')
      .count(),
    0,
  );
  for (const id of ['water-value', 'health-value', 'dash-reserve-value', 'dash-points-value'])
    assert.equal(await page.locator('#' + id).evaluate((el) => getComputedStyle(el).stroke), 'none');
  for (const id of ['buy-tank', 'use-tank'])
    assert.equal(
      await page.locator('#' + id).evaluate((el) => getComputedStyle(el).backgroundColor),
      'rgb(12, 25, 40)',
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
      const samples = await page.evaluate(async (data) => {
        const image = new Image();
        image.src = 'data:image/png;base64,' + data;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(image, 0, 0);
        const colorAt = (id: string, x: number, y: number) => {
          const el = document.getElementById(id) as unknown as SVGGraphicsElement;
          const p = new DOMPoint(x, y).matrixTransform(el.getScreenCTM()!);
          return Array.from(ctx.getImageData(Math.round(p.x), Math.round(p.y), 1, 1).data).slice(0, 3);
        };
        const luminance = (rgb: number[]) =>
          rgb.reduce((sum, component, i) => {
            const c = component / 255;
            return (
              sum +
              [0.2126, 0.7152, 0.0722][i] * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
            );
          }, 0);
        const dials = [
          [450, 'water'],
          [990, 'health'],
        ] as const;
        return {
          backing: [
            colorAt('dash-pulse-back', 684, 230),
            colorAt('nozzle-1-back', 105, 20),
            colorAt('nozzle-2-back', 105, 20),
            colorAt('dash-reserve-back', 486, 319),
            colorAt('dash-points-back', 1026, 319),
          ],
          gaps: [
            colorAt('dashboard-art', 560, 210),
            colorAt('dashboard-art', 881, 210),
            colorAt('dashboard-art', 720, 278),
            colorAt('dashboard-art', 1160, 195),
          ],
          dials: dials.map(([x, side]) => {
            const top = colorAt(`${side}-back`, x - 37, 156);
            const bottom = colorAt(`${side}-back`, x - 37, 267);
            return { side, top, bottom, contrast: 1.05 / (luminance(bottom) + 0.05) };
          }),
        };
      }, shot.toString('base64'));
      for (const rgb of samples.backing) assert.deepEqual(rgb, [12, 25, 40]);
      for (const rgb of samples.gaps)
        assert.deepEqual(rgb, [...ground], 'behind gaps the world is unobscured');
      for (const { side, top, bottom, contrast } of samples.dials) {
        assert.deepEqual(top, [12, 25, 40], `${side} icon sits on a blue-black backing`);
        const expected = side === 'water' ? [57, 116, 161] : [161, 3, 36];
        assert(
          bottom.every((v, i) => Math.abs(v - expected[i]) <= 1),
          `${side} fill has the expected flat color: ${bottom}`,
        );
        assert(contrast >= 4.5, `${side} white reading is legible on its fill (${contrast.toFixed(2)})`);
      }
      console.log(`PASS localized backing and dial contrast over ${name}`);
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
    await checkConnections(desktop, true);
    assert.equal(await desktop.locator('#dash-pulse-segments > path').count(), 14);
    assert.equal(
      await desktop.locator('#dashboard-art use[href="#dash-dial-ticks"]:visible').count(),
      2,
    );
    assert(await desktop.locator('#nozzle-1 .dash-nozzle-active').isVisible());
    assert(await desktop.locator('#nozzle-2 .dash-nozzle-active').isHidden());
    await visibleText(desktop, '#water-value', '300');
    await visibleText(desktop, '#health-value', '100');
    await visibleText(desktop, '#dash-points-value', '36');
    await visibleText(desktop, '#dash-reserve-value', '0/4');
    await visibleText(desktop, '#dash-nozzle-0', 'NEEDLE');
    await screenshot(desktop, 'desktop-prep');
    await checkBacking(desktop);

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
    await desktop.locator('#nozzle-2[data-active=true] .dash-nozzle-active').waitFor();
    assert(await desktop.locator('#nozzle-1 .dash-nozzle-active').isHidden());
    await desktop.keyboard.press('q');
    await desktop.locator('#nozzle-1[data-active=true]').waitFor();
    await desktop.locator('#skip-prep').click();

    const fullTank = await desktop.locator('#water-liquid').getAttribute('d');
    const pulseWidth = Number(await desktop.locator('#dash-pulse-level').getAttribute('width'));
    await desktop.locator('#dash-fire-pulse').click();
    await visibleText(desktop, '#water-value', '292');
    assert.notEqual(await desktop.locator('#water-liquid').getAttribute('d'), fullTank);
    assert(Number(await desktop.locator('#dash-pulse-level').getAttribute('width')) < pulseWidth);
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
    await checkConnections(touch, false);
    await visibleText(touch, '#water-value', '300');
    await touch.locator('#swap-nozzle').tap();
    await touch.locator('#swap-nozzle[data-nozzle=wide]').waitFor();
    await screenshot(touch, 'touch-portrait');
    await touch.setViewportSize({ width: 740, height: 390 });
    await cluster(touch, 740, 390, false);
    await checkConnections(touch, false);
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
