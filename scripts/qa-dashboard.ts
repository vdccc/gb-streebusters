import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, type Browser, type Page } from 'playwright-core';
import { createServer, preview } from 'vite';
import type { Game } from '../src/game';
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

async function checkShelf(page: Page) {
  const tools = await page.locator('#build-buttons .build-button:visible').evaluateAll((buttons) =>
    buttons.map((button) => {
      const { x, y, width, height } = button.getBoundingClientRect();
      const target = document.elementFromPoint(x + width / 2, y + height / 2);
      return { x, y, width, height, reachable: button.contains(target) };
    }),
  );
  const { height, width } = page.viewportSize()!;
  const columns = height <= 395 ? 3 : height <= 520 || (height <= 680 && height > width) ? 2 : 1;
  assert.equal(tools.length, 5);
  assert.equal(new Set(tools.map((tool) => tool.x)).size, columns);
  assert.equal(new Set(tools.map((tool) => tool.y)).size, Math.ceil(5 / columns));
  for (const tool of tools) {
    assert(tool.reachable && tool.width >= 44 && tool.height >= 44);
    assert(Math.abs(tool.width - tools[0].width) < 1, 'equal tool widths');
  }
}

async function checkSwitchbox(page: Page, touch: boolean) {
  const control = page.getByRole('button', { name: 'Switchbox, 14 civic points' });
  assert.equal(await control.getAttribute('aria-keyshortcuts'), '5');
  if (!touch) {
    await control.hover();
    await control.locator('.build-help .item-demo').waitFor();
    await page.mouse.move(400, 200);
  }
  if (touch) {
    await page.locator('#mobile-build-tab').tap();
    await control.tap();
  } else await page.keyboard.press('5');
  await page
    .locator('#build-buttons [data-kind=cabinet][aria-pressed=true]')
    .waitFor({ state: 'attached' });
  await visibleText(page, '#build-price', '14 CP');
  const tools = await page.locator('#build-buttons').boundingBox();
  const ids = touch ? ['#build-hint'] : ['#build-price', '#build-hint'];
  for (const id of ids) {
    const box = await page.locator(id).boundingBox();
    assert(box && box.height > 0 && (touch || (tools && box.y + box.height <= tools.y)));
  }

  if (touch) {
    // Two tiles east of the mech in the 568 × 320 follow view.
    await page.touchscreen.tap(327, 160);
    await page.locator('#build-tools[data-placement=confirm][data-preview=valid]').waitFor();
    await visibleText(page, '#civic-points', '36');
    await page.touchscreen.tap(327, 160);
  } else {
    // East of the crossroads in the 1366 × 768 field view.
    await page.mouse.click(764, 398);
  }
  await visibleText(page, '#civic-points', '22');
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
  const mount = wide ? '#dash-nozzle-mount' : '#dashboard-switch-home';
  assert(await page.locator(`${mount} #swap-nozzle`).isVisible());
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
  await checkShelf(page);
  const bench = await page.locator('#open-bench').boundingBox();
  const pulse = await page.locator('#dash-pulse-readout').boundingBox();
  assert(bench && pulse && bench.y >= 0 && bench.y + bench.height < pulse.y);
  assert(Math.abs(bench.x + bench.width / 2 - width / 2) < 2);
}

async function mobileCluster(page: Page) {
  const viewport = page.viewportSize()!;
  const vitals = await page.locator('.mobile-vitals').boundingBox();
  assert(vitals && vitals.width >= 200 && vitals.y === 0, 'slim vitals bar at the top edge');
  const bars = await page.locator('.mobile-vitals .mv-item').evaluateAll((items) =>
    items.map((item) => {
      const box = item.getBoundingClientRect();
      const track = item.querySelector('.mv-track')!.getBoundingClientRect();
      const fill = item.querySelector('i')!.getBoundingClientRect();
      const readout = item.querySelector('.mv-readout')!.getBoundingClientRect();
      return {
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
        trackY: track.y,
        trackHeight: track.height,
        trackWidth: track.width,
        fillY: fill.y,
        fillWidth: fill.width,
        readoutWidth: readout.width,
        readoutHeight: readout.height,
        readoutY: readout.y,
        itemBackground: getComputedStyle(item).backgroundColor,
        trackShadow: getComputedStyle(item.querySelector('.mv-track')!).boxShadow,
      };
    }),
  );
  assert.equal(bars.length, 2);
  for (const bar of bars) {
    assert(
      bar.y === 0 && bar.trackY === 0 && bar.fillY === 0 && bar.trackHeight <= 5,
      'fill touches the top edge',
    );
    assert(
      bar.width > 100 && bar.height > 10 && bar.height <= 30 && bar.fillWidth > 0,
      'slim top-edge bar',
    );
    assert(
      bar.readoutY === 0 &&
        bar.readoutWidth <= 48 &&
        bar.readoutHeight <= 22 &&
        bar.itemBackground === 'rgba(0, 0, 0, 0)',
      'compact melted readout carries the number instead of a full-height panel',
    );
    assert(bar.trackShadow.includes('inset'), 'vitals carry a dark contrast rim');
  }
  assert(
    Math.abs(bars[0].x + (bars[1].x + bars[1].width) - viewport.width) < 2,
    'health and water bars sit symmetrically around the top center',
  );
  assert(
    bars[1].x - (bars[0].x + bars[0].width) >= 4 && bars[1].x - (bars[0].x + bars[0].width) <= 16,
    'centered vitals keep a compact center gap',
  );
  assert.equal(await page.locator('.mobile-wave').textContent(), '1/19');
  assert.equal(
    await page.locator('#mobile-status-sheet .shift-clock').count(),
    1,
    'wave and timer move into the Status sheet',
  );
  assert.equal(
    await page.locator('#hud .hud-top .shift-clock').count(),
    0,
    'wave tab is hidden from the mobile HUD',
  );
  assert.equal(
    await page.locator('#scrap-chain').evaluate((node) => {
      const chain = node as HTMLElement;
      const wasHidden = chain.hidden;
      chain.hidden = false;
      const display = getComputedStyle(chain).display;
      chain.hidden = wasHidden;
      return display;
    }),
    'none',
    'killstreak badge is hidden on mobile',
  );
  assert.deepEqual(
    await page.locator('#hud .bearing').evaluateAll((marks) =>
      marks.map((mark) => {
        const node = mark as HTMLElement;
        const wasHidden = node.hidden;
        node.hidden = false;
        const display = getComputedStyle(node).display;
        node.hidden = wasHidden;
        return display;
      }),
    ),
    Array.from({ length: await page.locator('#hud .bearing').count() }, () => 'none'),
    'landing bearing marks are hidden on mobile',
  );
  const pause = await page.locator('#pause-game').boundingBox();
  assert(
    pause &&
      pause.x + pause.width === viewport.width &&
      pause.y === 0 &&
      pause.width >= 44 &&
      pause.height >= 44,
    'pause melts into the top-right corner',
  );
  assert(bars[1].x + bars[1].width <= pause.x, 'centered vitals clear the pause corner');
  const points = await page.locator('#civic-points').evaluate((node) => ({
    text: node.textContent,
    color: getComputedStyle(node).color,
    box: node.getBoundingClientRect().toJSON(),
  }));
  assert.equal(points.text, '36');
  assert.equal(points.color, 'rgb(255, 218, 132)', 'civic points are gold');
  assert(points.box.right <= viewport.width && points.box.right > viewport.width - 60);
  assert(await page.locator('#map-view').isHidden(), 'no Map button on mobile');
  assert(await page.locator('.hud-right .fullscreen-button').isHidden(), 'no HUD fullscreen button');
  const nozzle = await page.locator('#swap-nozzle').evaluate((node) => {
    const box = node.getBoundingClientRect();
    return {
      text: (node as HTMLElement).innerText.trim(),
      bottom: box.bottom,
      height: box.height,
      width: box.width,
      symbols: node.querySelectorAll('.swap-symbol').length,
      active: node.querySelectorAll('.swap-symbol.is-active').length,
    };
  });
  assert.equal(nozzle.text, '', 'nozzle pill has no text labels');
  assert.equal(nozzle.symbols, 2);
  assert.equal(nozzle.active, 1);
  assert(nozzle.bottom === viewport.height && nozzle.height >= 44 && nozzle.width >= 44);
  assert(await page.locator('#hud .touch-rig').isVisible(), 'floating touch rig');
  assert.equal(await page.locator('#hud .touch-rest-move').textContent(), 'Move');
  assert.equal(await page.locator('#hud .touch-rest-aim').textContent(), 'Aim + Spray');
  assert(await page.locator('#hud .touch-rest-move').isVisible(), 'left move label');
  assert(await page.locator('#hud .touch-rest-aim').isVisible(), 'right aim label');
  const center = await page.evaluate(
    () => document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.id,
  );
  assert.equal(center, 'street', 'center of the playfield is uncovered');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const bench = await page.locator('#open-bench').boundingBox();
  assert(bench && bench.width >= 44 && bench.height >= 44, 'Bench button reachable in prep');
  await page.locator('#mobile-build-tab').tap();
  const tools = await page.locator('#build-buttons .build-button:visible').evaluateAll((buttons) =>
    buttons.map((button) => {
      const { x, y, width, height } = button.getBoundingClientRect();
      const target = document.elementFromPoint(x + width / 2, y + height / 2);
      return { x, y, width, height, reachable: button.contains(target) };
    }),
  );
  assert.equal(tools.length, 5);
  assert.equal(new Set(tools.map((tool) => tool.x)).size, 5);
  for (const tool of tools) {
    assert(tool.reachable && tool.width >= 44 && tool.height >= 44);
    assert(Math.abs(tool.width - tools[0].width) < 1, 'equal tool widths');
  }
  const close = await page.locator('#build-tools .mobile-sheet-close').boundingBox();
  assert(close && close.width >= 44 && close.height >= 44, 'build sheet close target');
  await page.locator('#build-tools .mobile-sheet-close').tap();
  await page.locator('#build-buttons').waitFor({ state: 'hidden' });
  await page.locator('#mobile-status-tab').tap();
  await page.locator('#mobile-status-sheet .shift-clock').waitFor({ state: 'visible' });
  await page.locator('#mobile-status-sheet .mobile-sheet-close').tap();
  await page.locator('#mobile-status-sheet').waitFor({ state: 'hidden' });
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

type GaugeWindow = typeof window & { gaugeGame: Game };

async function checkEquipment(page: Page) {
  await page.keyboard.press('Escape');
  const panel = page.locator('#pause-equipment');
  await panel.locator('summary').click();
  await panel.getByRole('button', { name: 'Owned', pressed: true }).waitFor();
  const owned = await panel
    .locator('.catalogue-list button')
    .evaluateAll((buttons) =>
      Object.fromEntries(
        buttons.map((b) => [b.getAttribute('data-entry'), b.querySelector('small')?.textContent]),
      ),
    );
  const expected = {
    'nozzle:narrow': 'Active · Standard',
    'nozzle:wide': 'Standby · Flow Saver',
    'mutator:standard': 'Active',
    'mutator:saver': 'Standby',
    'field:rotor': 'Rank 3/3',
    'field:ring': 'Rank 3/3',
    'field:wing': 'Evolved',
    'field:surge': 'Evolved',
    'field:echo': 'Rank 1/3',
    'field:rust': 'Rank 4/4',
    'field:abrasion': 'Rank 4/4',
    'field:kickturn': 'Rank 2/2',
    'field:gate': 'Rank 1/3',
    'field:coil': 'Rank 2/3',
    'field:magnet': 'Rank 2/3',
    'upgrade:reach': 'Rank 1/3',
    'action:reserve': '0/5 in reserve',
  };
  for (const [key, status] of Object.entries(expected)) assert.equal(owned[key], status, key);

  await panel.locator('[data-entry="upgrade:reach"]').click();
  assert.equal(await panel.locator('h3').textContent(), 'Extended Jurisdiction');
  await panel.getByRole('button', { name: 'Gear', exact: true }).click();
  await panel.locator('[data-entry="field:basin"]').click();
  assert.match(await panel.locator('.catalogue-spec').innerText(), /Drain Bell III \+ Salvage Reel I/);
  assert.match(await panel.locator('.catalogue-state').innerText(), /Locked out/);
  await panel.locator('summary').click();
  await page.locator('#resume-game').click();
}

async function checkRack(page: Page, wide: boolean) {
  const slots = page.locator('.dash-gadget:visible');
  const more = page.locator('#dash-more');
  assert.equal(await slots.count(), 0);
  assert(await more.isHidden());
  await page.evaluate(() => {
    (window as GaugeWindow).gaugeGame.survivors.rank.rotor = 1;
  });
  await page.locator('#gadget-1[data-kind=rotor]').waitFor();
  assert.equal(await slots.count(), 1);
  assert(await more.isHidden());

  await page.evaluate(() => {
    Object.assign((window as GaugeWindow).gaugeGame.survivors.rank, {
      rotor: 3,
      ring: 3,
      echo: 1,
      rust: 4,
      abrasion: 4,
      kickturn: 1,
      gate: 1,
      coil: 2,
    });
  });
  await page.locator('#gadget-8[data-kind=coil]').waitFor();
  await visibleText(page, '#dash-gadget-rank-1', '3');
  assert.equal(await slots.count(), 8);
  assert(await more.isHidden());

  await page.evaluate(() => {
    const { survivors, levels } = (window as GaugeWindow).gaugeGame;
    survivors.wing = true;
    survivors.surge = true;
    survivors.rank.magnet = 2;
    levels.reach = 1;
  });
  await visibleText(page, '#dash-more', '+2');
  assert.equal(await slots.count(), 8);
  assert.equal(await slots.locator('.dash-gadget-sign:visible').count(), 8);
  assert(await page.locator('#gadget-1[data-kind=wing][data-evolved=true]').isVisible());
  const titles = [
    'Wasp Fleet, rank 3, evolved',
    'Gutter Surge, rank 3, evolved',
    'Pressure Echo, rank 1',
    'Rust Injector, rank 4',
    'Abrasive Jet, rank 4',
    'Kickturn, rank 2',
    'Pressure Gate, rank 1',
    'Return Coil, rank 2',
  ];
  assert.deepEqual(await slots.locator('title').allTextContents(), titles);
  assert.deepEqual(
    await slots.evaluateAll((nodes) => nodes.map((n) => n.getAttribute('aria-label'))),
    titles,
  );
  const label = await page.locator('#dash-gadgets').getAttribute('aria-label');
  assert.match(
    label ?? '',
    /Wasp Fleet, rank 3, evolved.*Salvage Reel, rank 2.*Extended Jurisdiction, rank 1/,
  );

  const eighth = await page.locator('#gadget-8').boundingBox();
  const overflow = await more.boundingBox();
  assert(eighth && overflow && overflow.x > eighth.x + eighth.width);
  assert(Math.abs(overflow.y + overflow.height / 2 - eighth.y - eighth.height / 2) < 3);
  assert(overflow.x + overflow.width <= page.viewportSize()!.width);
  assert(overflow.y + overflow.height <= page.viewportSize()!.height);
  await screenshot(page, wide ? 'wide-full-rack' : 'compact-full-rack');
  await checkEquipment(page);
}

async function checkAlerts(page: Page) {
  const status = '#dashboard > [role=status]';
  assert(await page.locator('#repair-all').isHidden());
  const property = '#objective-list .objective:first-child';
  const bar = page.getByRole('progressbar', { name: 'Marina Flats integrity' });
  await page.evaluate(() => {
    const game = (window as GaugeWindow).gaugeGame;
    game.player.water = 60.1;
    game.player.hp = 28.1;
    game.damageObjective(0, 112.375);
  });
  await visibleText(page, '#water-value', '61');
  await visibleText(page, '#health-value', '29');
  assert.equal(await page.locator('.dash-warning:visible').count(), 0);
  assert.equal(await page.locator(property).getAttribute('data-state'), 'intact');
  assert.equal(await bar.getAttribute('aria-valuetext'), '38 of 150');
  await visibleText(page, `${property} [role=status]`, '');

  // Cross the threshold with a paid Pulse. Sample the flash in the frame it appears.
  await page.evaluate(() => {
    (window as GaugeWindow).gaugeGame.player.water = 68;
  });
  await visibleText(page, '#water-value', '68');
  const track = page.locator('#dash-pulse-track');
  const resting = await track.evaluate((node) => getComputedStyle(node).stroke);
  await Promise.all([
    page.waitForFunction((base) => {
      const lit = document.querySelector('#dash-pulse[data-flash=true] #dash-pulse-track');
      return lit && getComputedStyle(lit).stroke !== base;
    }, resting),
    page.locator('#dash-fire-pulse').click(),
  ]);
  await visibleText(page, '#water-value', '60');
  await visibleText(page, status, 'Low water.');
  assert(await page.locator('#water .dash-warning').isVisible());
  assert(await page.locator('#health .dash-warning').isHidden());

  // Both readings of the property round up to 38; only the second is at 25%.
  await page.evaluate(() => {
    const game = (window as GaugeWindow).gaugeGame;
    game.player.hp = 28;
    game.damageObjective(0, 0.125);
  });
  await visibleText(page, status, 'Low water. Low health.');
  assert.equal(await page.locator('.dash-warning:visible').count(), 2);
  await visibleText(page, `${property} [role=status]`, 'Marina Flats: integrity low');
  assert.equal(await bar.getAttribute('aria-valuetext'), '38 of 150');
  const row = page.locator(`${property}[data-state=low]`);
  assert.notEqual(await row.evaluate((el) => getComputedStyle(el, '::after').maskImage), 'none');
  await screenshot(page, `low-instruments-${page.viewportSize()?.width}`);
  await page.locator('#dash-pulse[data-flash=false]').waitFor();
  assert.equal(await track.evaluate((node) => getComputedStyle(node).stroke), resting);

  await page.locator('#street').click({ button: 'right' });
  await visibleText(page, '#water-value', '41');
  await page.evaluate(() => {
    (window as GaugeWindow).gaugeGame.damageObjective(0, 37.5);
  });
  await visibleText(page, `${property} [role=status]`, 'Marina Flats: lost');
  const lost = page.locator(`${property}[data-state=lost]`);
  assert.equal(await lost.locator('strong').innerText(), 'Lost');
  assert.match(await lost.evaluate((el) => getComputedStyle(el, '::after').clipPath), /^polygon/);
  assert(await page.locator('#notice').isHidden());
  await page.waitForFunction(() =>
    (window as GaugeWindow).gaugeGame.enemies.some((enemy) => enemy.kind === 'permit'),
  );
  assert.equal(await page.locator('#notice:visible, #policy-notice:visible').count(), 0);
}

async function checkLiveRack(browser: Browser, errors: string[]) {
  const dev = await createServer({
    server: { host: '127.0.0.1', port: 0, hmr: false },
    logLevel: 'silent',
  });
  const page = await browser.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await dev.listen();
    const url = dev.resolvedUrls?.local[0];
    assert(url);
    await page.route('**/src/main.ts', async (route) => {
      const response = await route.fetch();
      const source = await response.text();
      // Start on the first boss wave with ample prep; combat and restart use the live loop.
      // Keep software rendering and test round-trips from running through a whole
      // short shift during the threshold sequence. Never change the fixed step.
      const capture = `let tick = 0;
        const step = Game.prototype.step;
        Game.prototype.step = function (dt, input) {
          if (window.gaugeGame !== this) {
            window.gaugeGame = this;
            this.wave = 3;
            this.timer = 60;
          }
          if (this.phase !== 'combat' || input.pulse || input.burst || ++tick % 4 === 0)
            return step.call(this, dt, input);
        };`;
      await route.fulfill({ response, body: `${capture}\n${source}` });
    });
    await page.goto(url);
    await page.locator('#start-short').click();
    await page.locator('#hud[data-phase=prep]').waitFor();
    await page.locator('#open-bench').click();
    await page.locator('#mutator-b').selectOption('saver');
    await page.locator('#close-bench').click();

    for (const width of [1030, 1029]) {
      await page.setViewportSize({ width, height: 610 });
      await page.locator(`#hud[data-dashboard=${width === 1030 ? 'wide' : 'compact'}]`).waitFor();
      await page.waitForFunction(() => (window as GaugeWindow).gaugeGame?.phase === 'prep');
      await checkRack(page, width === 1030);
      await page.locator('#skip-prep').click();
      await page.locator('#hud[data-phase=combat]').waitFor();
      await checkAlerts(page);
      await page.keyboard.press('Escape');
      await page.locator('#pause-restart').click();
      await page.locator('#hud[data-phase=prep]').waitFor();
      await visibleText(page, '#water-value', '300');
      assert.equal(await page.locator('.dash-warning:visible, .dash-gadget:visible').count(), 0);
      assert(await page.locator('#dash-more').isHidden());
      await visibleText(page, '#dashboard > [role=status]', '');
      assert.equal(await page.locator('.objective[data-state=intact]').count(), 3);
    }
  } finally {
    await page.close();
    await dev.close();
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
    await desktop.locator('#hud[data-phase="prep"]').waitFor();
    await cluster(desktop, 1366, 768, true);
    const repairs = desktop.locator('#repairs summary');
    assert(await repairs.isHidden());
    assert(await desktop.locator('#repair-all').isVisible());
    const rects = await desktop
      .locator('.objective, #repairs button')
      .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()));
    assert.equal(rects.length, 7);
    for (let i = 0; i < 3; i++) {
      assert.equal(rects[i].x, rects[i + 3].x);
      assert.equal(rects[i].width, rects[i + 3].width);
      assert(rects[i + 3].y >= rects[i].bottom);
    }
    assert.equal(rects[6].x, rects[0].x);
    assert.equal(rects[6].right, rects[2].right);
    assert(rects[6].y >= rects[5].bottom);
    assert(rects[6].height > rects[5].height);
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
    const gold = await desktop
      .locator('#dash-points-value')
      .evaluate((node) => getComputedStyle(node).fill);
    assert.equal(
      await desktop.locator('#repair-all').evaluate((node) => getComputedStyle(node).color),
      gold,
    );
    await reserveState(desktop, 0);
    await visibleText(desktop, '#dash-nozzle-0', 'NEEDLE');
    await screenshot(desktop, 'desktop-prep');
    await checkSwitchbox(desktop, false);
    await checkBacking(desktop);

    // Software pixel readbacks can consume a full prep period.
    await desktop.keyboard.press('Escape');
    await desktop.locator('#pause-restart').click();
    await desktop.locator('#hud[data-phase=prep]').waitFor();
    await desktop.setViewportSize({ width: 1030, height: 609 });
    await desktop.locator('#hud[data-dashboard=compact]').waitFor();
    await cluster(desktop, 1030, 609, false);
    assert(await desktop.locator('#repair-all').isHidden());
    await repairs.click();
    await desktop.locator('#repair-all').waitFor();
    await repairs.click();
    await desktop.setViewportSize({ width: 1030, height: 610 });
    await desktop.locator('#hud[data-dashboard=wide]').waitFor();
    await cluster(desktop, 1030, 610, true);
    const swap = await desktop.locator('#swap-nozzle').boundingBox();
    const buy = await desktop.locator('#buy-tank').boundingBox();
    assert(
      swap &&
        buy &&
        (swap.y + swap.height <= buy.y || buy.y + buy.height <= swap.y || buy.x + buy.width <= swap.x),
      'reserve purchase clears the swap target',
    );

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
    await desktop.setViewportSize({ width: 1366, height: 768 });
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
    assert(await desktop.locator('#build-buttons [data-kind=cabinet]').isDisabled());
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
    await touch.locator('#hud[data-phase="prep"]').waitFor();
    await mobileCluster(touch);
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
    await mobileCluster(touch);
    await screenshot(touch, 'touch-landscape');
    await touch.setViewportSize({ width: 568, height: 320 });
    await mobileCluster(touch);
    await checkSwitchbox(touch, true);
    await screenshot(touch, 'touch-small-switchbox');
    await touch.setViewportSize({ width: 740, height: 390 });
    await touch.locator('#skip-prep').tap();
    await touch.locator('.touch-action[data-action="pulse"]').tap();
    await visibleText(touch, '#water-value', '292');
    await touch.close();
    await checkLiveRack(browser, errors);
    assert.deepEqual(errors, []);
    console.log(
      'PASS cockpit: live instruments, prep actions, both nozzle slots, Pulse, rack overflow, equipment and quiet combat',
    );
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
