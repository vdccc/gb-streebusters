import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, type Page } from 'playwright-core';
import { preview } from 'vite';
import { GADGET_SLOTS } from '../src/gadgets';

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

async function reserveState(page: Page, count: number) {
  await visibleText(page, '#dash-reserve-value', `${count}/5`);
  const states = await page.locator('#dash-reserve-segments > use').evaluateAll((segments) =>
    segments.map((segment) => ({
      filled: segment.getAttribute('data-filled'),
      color: getComputedStyle(segment).fill,
    })),
  );
  assert.deepEqual(
    states,
    Array.from({ length: 5 }, (_, i) => ({
      filled: String(i < count),
      color: i < count ? 'rgb(191, 136, 208)' : 'rgb(75, 54, 95)',
    })),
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
  const shown = (selector: string) =>
    page
      .locator(selector)
      .evaluateAll(
        (elements) => elements.filter((element) => getComputedStyle(element).display !== 'none').length,
      );
  assert.equal(await shown('#dashboard .dash-gadget[data-empty=true]'), 0);
  assert.equal(
    await shown('#dashboard-art [id^="dash-gadget-"].dash-wing'),
    0,
    'an empty gadget dock should not paint backing',
  );
  assert.equal(await page.locator('#dashboard [id^="dash-build-"]').count(), 0);
  assert.equal(await page.locator('#build-buttons .build-button:visible').count(), 4);
  const bench = await page.locator('#open-bench').boundingBox();
  const pulse = await page.locator('#dash-pulse-readout').boundingBox();
  assert(bench && pulse && bench.y >= 0 && bench.y + bench.height < pulse.y);
  assert(Math.abs(bench.x + bench.width / 2 - width / 2) < 2);
}

async function checkConnections(page: Page, wide: boolean) {
  const { gaps, tilted } = await page.evaluate((wide) => {
    const svg = document.querySelector<SVGSVGElement>('#dashboard-art')!;
    const element = <T extends SVGGraphicsElement>(id: string) =>
      document.getElementById(id) as unknown as T;
    const joints: [number, number, ...string[]][] = [
      [450, 140, 'dash-structure'],
      [526, 220, 'dash-structure'],
      [569, 246, 'dash-structure'],
      [720, 258, 'dash-structure'],
      [871, 246, 'dash-structure'],
      [914, 220, 'dash-structure'],
      [990, 140, 'dash-structure'],
    ];
    if (wide) {
      joints.push(
        [369, 205, 'dash-nozzle-dock', 'dash-structure'],
        [420, 302, 'dash-reserve-back', 'dash-structure'],
        [364, 313, 'dash-reserve-back'],
        [1020, 302, 'dash-points-back', 'dash-structure'],
      );
    }
    const gaps = joints.filter(([x, y, ...ids]) => {
      const point = svg.createSVGPoint();
      point.x = x;
      point.y = y;
      const probe = point.matrixTransform(svg.getScreenCTM()!);
      return ids.some((id) => {
        const node = element<SVGGeometryElement>(id);
        return !node.isPointInFill(probe.matrixTransform(node.getScreenCTM()!.inverse()));
      });
    });
    const tilted = wide
      ? ['nozzle-1', 'nozzle-2', 'gadget-row-1', 'gadget-row-2', 'gadget-row-3', 'gadget-row-4'].filter(
          (id) => {
            const m = element(id).getCTM()!;
            return Math.abs(m.b) > 0.0001 || Math.abs(m.c) > 0.0001;
          },
        )
      : [];
    return { gaps, tilted };
  }, wide);
  assert.deepEqual(gaps, [], 'gauges, Pulse, and the outer joins share a continuous frame');
  assert.deepEqual(tilted, [], 'side instruments should sit level');
  const pulseOffset = await page.evaluate(() => {
    const recess = document.querySelector<SVGPathElement>('#dash-pulse-recess')!;
    const readout = document.querySelector<SVGGElement>('#dash-pulse-readout')!;
    const midline = [];
    // The recess has sloped ends; measure the vertical center of its straight run.
    const point = recess.ownerSVGElement!.createSVGPoint();
    point.x = 720;
    for (let y = 225; y <= 285; y += 0.5) {
      point.y = y;
      if (recess.isPointInFill(point)) midline.push(y);
    }
    const mid = (midline[0] + midline[midline.length - 1]) / 2;
    const target = new DOMPoint(720, mid).matrixTransform(recess.getScreenCTM()!);
    const box = readout.getBoundingClientRect();
    return Math.abs(box.y + box.height / 2 - target.y);
  });
  assert(pulseOffset < 0.5, 'the segments and bolt should center in the recess');
  if (wide) {
    const rack = await page.locator('.tank-rack').boundingBox();
    const tab = await page.locator('#dash-reserve-back').boundingBox();
    assert(rack && tab && rack.x + rack.width < tab.x, 'reserve controls clear the shaped wing');
    const slots = await page
      .locator('#dash-reserve-segments > use')
      .evaluateAll((bottles) => bottles.map((bottle) => bottle.getBoundingClientRect().toJSON()));
    assert.equal(slots.length, 5);
    const gap = slots[1].x - slots[0].right;
    assert(gap >= 4, 'bottle silhouettes must not touch');
    for (const [i, slot] of slots.entries()) {
      assert(slot.width >= 9 && slot.height >= 14, 'bottles should read at gameplay size');
      assert(Math.abs(slot.y - slots[0].y) < 0.1, 'bottles sit on one level shelf');
      if (i > 0) assert(Math.abs(slot.x - slots[i - 1].right - gap) < 0.1);
    }
    const count = await page.locator('#dash-reserve-value').boundingBox();
    assert(count && count.x - slots[4].right >= 4, 'count clears the fifth bottle');
  }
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
            colorAt('dashboard-art', 600, 280),
            colorAt('dashboard-art', 242, 255),
            colorAt('dashboard-art', 438, 326),
            colorAt('dashboard-art', 1002, 326),
          ],
          gaps: [
            colorAt('dashboard-art', 560, 210),
            colorAt('dashboard-art', 881, 210),
            colorAt('dashboard-art', 720, 298),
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
        assert.deepEqual(top, [17, 34, 50], `${side} has the inset blue-black face`);
        const expected = side === 'water' ? [42, 84, 117] : [110, 15, 41];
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
    await desktop.locator('#start-prep').click();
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
    assert.equal(
      await desktop.locator('#civil-points [fill="#ff8201"]').count(),
      1,
      'only the coin icon uses orange',
    );
    await reserveState(desktop, 0);
    await visibleText(desktop, '#dash-nozzle-0', 'NEEDLE');
    await screenshot(desktop, 'desktop-prep');
    await checkBacking(desktop);

    await desktop.locator('#buy-tank').click();
    await visibleText(desktop, '#dash-points-value', '24');
    await reserveState(desktop, 1);
    await screenshot(desktop, 'desktop-reserve');
    await desktop.locator('#build-buttons [data-kind=sprinkler]').click();
    assert.equal(
      await desktop.locator('#build-buttons [data-kind=sprinkler]').getAttribute('aria-pressed'),
      'true',
    );
    assert.equal(
      await desktop.locator('#dashboard [data-empty=true][id^=gadget-]').count(),
      GADGET_SLOTS,
    );
    await desktop.locator('#swap-nozzle').click();
    await desktop.locator('#nozzle-2[data-active=true] .dash-nozzle-active').waitFor();
    assert(await desktop.locator('#nozzle-1 .dash-nozzle-active').isHidden());
    await desktop.keyboard.press('q');
    await desktop.locator('#nozzle-1[data-active=true]').waitFor();
    await desktop.locator('#open-bench').click();
    await desktop.locator('#nozzle-a').selectOption('hammer');
    await visibleText(desktop, '#dash-nozzle-0', 'WATER HAMMER');
    await desktop.locator('#close-bench').click();
    await desktop.locator('#skip-prep').click();

    const fullTank = await desktop.locator('#water-liquid').getAttribute('d');
    const pulseWidth = Number(await desktop.locator('#dash-pulse-level').getAttribute('width'));
    await desktop.locator('#dash-fire-pulse').click();
    await visibleText(desktop, '#water-value', '292');
    assert.notEqual(await desktop.locator('#water-liquid').getAttribute('d'), fullTank);
    assert(Number(await desktop.locator('#water-sweep').getAttribute('stroke-dashoffset')) > 0);
    assert(Number(await desktop.locator('#dash-pulse-level').getAttribute('width')) < pulseWidth);
    assert.match((await desktop.locator('#pulse-status').textContent()) ?? '', /^[1-5]s$/);
    assert(await desktop.locator('#build-buttons [data-kind=sprinkler]').isDisabled());
    await desktop.locator('#use-tank').click();
    await visibleText(desktop, '#water-value', '300');
    await reserveState(desktop, 0);
    await desktop.keyboard.press('Escape');
    await desktop.locator('#resume-game').waitFor();
    assert(await desktop.locator('#nozzle-loadout').isHidden());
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
    await touch.locator('#start-prep').tap();
    await cluster(touch, 390, 740, false);
    await checkConnections(touch, false);
    await visibleText(touch, '#water-value', '300');
    assert.equal(await touch.locator('.tank-rack > span').textContent(), 'Reserve 0/5');
    await touch.locator('#open-bench').tap();
    await touch.locator('#mutator-b').selectOption('saver');
    await touch.locator('#close-bench').tap();
    await touch.locator('#swap-nozzle').tap();
    await touch.locator('#swap-nozzle[data-mutator=saver]').waitFor();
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
