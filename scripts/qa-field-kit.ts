import assert from 'node:assert/strict';
import { chromium, type Browser, type Page } from 'playwright-core';
import { createServer } from 'vite';
import type { Game } from '../src/game';
import type { Streets } from '../src/view';
import { assertModalFits } from './qa-modal';

// Inject only a reproducible drop, then exercise the production pickup, modal, reroll and resume path.
const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' });
await server.listen();

async function injectSalvage(page: Page) {
  await page.route('**/src/main.ts', async (route) => {
    const response = await route.fetch(),
      source = await response.text();
    // Reuse Vite's exact transformed module URL (including HMR cache busting).
    const gamePath = source.match(/from ["']([^"']*\/game\.ts(?:\?[^"']*)?)["']/)?.[1];
    assert(gamePath);
    const driver = `import {Game as FieldTestGame} from ${JSON.stringify(gamePath)};
      const original=FieldTestGame.prototype.step;
      const data=document.documentElement.dataset;
      let injected=false;
      let extra=0;
      let capstone=false;
      window.addEventListener('qa:abrasion-capstone',()=>{capstone=true;});
      window.addEventListener('qa:extra-salvage',(event)=>{extra=event.detail;});
      FieldTestGame.prototype.step=function(dt,input){
        window.qaGame=this;
        if(!injected && this.phase==='combat'){
          for(let i=0;i<5;i++)this.wreck(this.player,2);
          injected=true;
        }
        if(extra && this.phase==='combat'){
          for(let i=0;i<extra;i++)this.wreck(this.player,2);
          extra=0;
        }
        if(capstone && this.phase==='combat') this.timer=dt;
        if(capstone && this.phase==='prep'){
          capstone=false;
          while(this.wave<8) this.nextWave();
          const kit=this.survivors;
          kit.level=9;
          Object.assign(kit.rank,{abrasion:3,echo:3,rust:4,rotor:3,ring:3,gate:3,coil:3,magnet:3,kickturn:1,bumper:3});
          kit.surge=kit.wing=kit.grinding=kit.returnJet=kit.breakaway=kit.capacitor=true;
          this.levels.reserve=3;
          kit.xp=kit.goal;
        }
        const result=original.call(this,dt,input);
        data.qaTime=String(this.timer);
        data.qaCooldown=String(this.player.burstCooldown);
        return result;
      };`;
    await route.fulfill({ response, body: driver + '\n' + source });
  });
}

async function checkInventory(page: Page) {
  await page.keyboard.press('Escape');
  const equipment = page.locator('#pause-equipment');
  await equipment.locator('summary').click();
  await equipment.locator('[data-group="owned"][aria-pressed=true]').waitFor();
  const entry = (key: string) => equipment.locator(`[data-entry="${key}"]`);
  assert.match(await equipment.locator('.catalogue-level').innerText(), /Wave 8 · Kit 10/);
  assert.equal(await equipment.locator('[data-entry^="nozzle:"]').count(), 2);
  assert.match(await entry('nozzle:narrow').innerText(), /Active · Bank Shot/);
  assert.match(await entry('nozzle:wide').innerText(), /Standby · Flow Saver/);
  assert.equal(await entry('mutator:bank').locator('small').innerText(), 'Active');
  assert.equal(await entry('mutator:saver').locator('small').innerText(), 'Standby');

  for (const [id, label] of Object.entries({
    abrasion: 'Rank 4/4',
    rust: 'Rank 4/4',
    echo: 'Rank 3/3',
    kickturn: 'Rank 2/2',
    magnet: 'Rank 3/3',
    returnJet: 'Equipped',
    breakaway: 'Equipped',
    capacitor: 'Equipped · 0/3 charges',
    grinding: 'Evolved',
    surge: 'Evolved',
    wing: 'Evolved',
  })) {
    assert.equal(await entry(`field:${id}`).locator('small').innerText(), label, id);
  }
  assert.match(await entry('upgrade:reserve').innerText(), /Rank 3\/3/);
  assert.match(await entry('action:reserve').innerText(), /\/8 in reserve/);
  assert.equal(await entry('field:basin').count(), 0);

  await equipment.locator('[data-group="gear"]').click();
  await entry('field:basin').click();
  const detail = equipment.locator('.catalogue-detail');
  assert.match(await detail.innerText(), /Drain Bell III \+ Salvage Reel I/);
  assert.match(await detail.innerText(), /Locks out Gutter Surge/);
  assert.match(await detail.locator('.catalogue-state').innerText(), /Locked out/);
  await entry('field:grinding').click();
  assert.match(await detail.innerText(), /Rust Injector I \+ Abrasive Jet I/);
  assert.match(await detail.innerText(), /No exclusions/);
}

type ChainWindow = typeof window & {
  chainGame: Game;
  chainView: Streets;
};

type FitWindow = typeof window & { qaGame: Game };

async function checkMobileModals(browser: Browser, url: string) {
  const page = await browser.newPage({
    viewport: { width: 784, height: 356 },
    hasTouch: true,
    isMobile: true,
  });
  page.setDefaultTimeout(9000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await injectSalvage(page);
    await page.goto(new URL('?short=1', url).href);
    await page.locator('#hud[data-phase="prep"]').waitFor();
    for (const viewport of [
      { width: 784, height: 356 },
      { width: 320, height: 600 },
    ]) {
      await page.setViewportSize(viewport);
      await page.waitForTimeout(80);
      const label = `${viewport.width}x${viewport.height}`;
      await page.evaluate(() => {
        const game = (window as FitWindow).qaGame;
        const kit = game.survivors as unknown as { level: number; unspent: number };
        kit.level = 2;
        kit.unspent = 1;
      });
      await page.locator('#field-upgrades').waitFor({ state: 'visible' });
      await page.locator('#field-upgrades').tap();
      await page.locator('.kit-draft[open]').waitFor();
      await assertModalFits(page, '.kit-draft', `field kit draft ${label}`);
      const before = await page.locator('.kit-options > button').allTextContents();
      await page.locator('.kit-reroll').tap();
      assert.notDeepEqual(await page.locator('.kit-options > button').allTextContents(), before);
      await page.locator('#field-later').tap();
      await page.locator('.kit-draft').waitFor({ state: 'hidden' });
      await page.locator('#pause-game').tap();
      await page.getByRole('heading', { name: 'Shift paused' }).waitFor();
      await assertModalFits(page, '#settings', `pause menu ${label}`);
      await page.locator('#pause-equipment summary').tap();
      await assertModalFits(page, '#settings', `pause equipment ${label}`);
      await page.locator('#resume-game').tap();
      await page.locator('#settings').waitFor({ state: 'hidden' });
      await page.evaluate(() => {
        const game = (window as FitWindow).qaGame;
        game.phase = 'upgrade';
        game.choices = ['width', 'reach', 'force'];
      });
      await page.locator('#upgrade').waitFor({ state: 'visible' });
      await assertModalFits(page, '#upgrade', `upgrade draft ${label}`);
      await page.locator('#upgrade-choices > button').first().click();
      await page.locator('#upgrade').waitFor({ state: 'hidden' });
    }
    assert.deepEqual(errors, []);
    console.log(
      'PASS mobile: field kit, pause, equipment and upgrade modals centered inside 784x356 and 320x600',
    );
  } finally {
    await page.close();
  }
}

async function chainFixture(page: Page, bank: boolean) {
  await page.route('**/src/main.ts', async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    const gamePath = source.match(/from ["']([^"']*\/game\.ts(?:\?[^"']*)?)["']/)?.[1];
    assert(gamePath);
    const driver = `
      import { Game as ChainGame } from ${JSON.stringify(gamePath)};
      import { threatPattern as volley } from '/src/threats.ts';
      const step = ChainGame.prototype.step;
      ChainGame.prototype.step = function(dt, input) {
        if (!window.chainGame) {
          window.chainGame = this;
          this.nextWave();
          Object.assign(this.player, { x: 0.5, z: -0.5 });
          this.survivors.capacitor = ${bank};
          this.survivors.xp = this.survivors.goal;
        }
        step.call(this, dt, input);
      };
      const skipPrep = ChainGame.prototype.skip;
      ChainGame.prototype.skip = function() {
        skipPrep.call(this);
        const fight = this.fight;
        for (const [x, z] of [[4.5,-0.5], [4.4,-1.5], [4.8,0.66], [3.8,1.6]]) {
          fight.spawn('clerk', { x, z });
          Object.assign(this.enemies.at(-1), { stun: 5, hp: 100, capacity: 100 });
        }
        fight.spawn('dozer', { x: 0.5, z: 3.5 });
        const shooter = this.enemies.at(-1);
        const pattern = volley(shooter.kind, this.wave);
        const rack = fight.threats;
        const fan = rack.arm(shooter.id, shooter, this.player, pattern, this.blocked);
        rack.fire(shooter.id, fan, pattern, shooter);
      };`;
    const capture = source.replace(
      /function startStreet\([^)]*\)\s*\{/,
      '$&window.chainView = streets;',
    );
    assert.notEqual(capture, source);
    await route.fulfill({ response, body: driver + '\n' + capture });
  });
}

function chainState(page: Page) {
  return page.evaluate(() => {
    const { chainGame: game, chainView: view } = window as ChainWindow;
    const links = view['scene'].getObjectByName('electrical-links') as
      | { visible?: boolean; count?: number }
      | undefined;
    const targets = game.enemies.slice(0, 4);
    return {
      time: game.timer,
      position: [game.player.x, game.player.z],
      aim: game.player.aim,
      lanes: game.player.streamLanes.map((lane) => lane.at),
      hulls: targets.map(({ x, z }) => [x, z]),
      cooldown: game['fight']['zapCooldown'],
      water: game.player.water,
      capacitor: game.player.capacitor,
      charge: game.survivors.capacitorCharge,
      incoming: game.threats.length,
      hp: targets.map((unit) => unit.hp),
      wet: targets.map((unit) => unit.wet),
      links: links?.visible ? (links.count ?? 0) : 0,
    };
  });
}

async function tapButton(page: Page, selector: string) {
  const box = await page.locator(selector).boundingBox();
  assert(box, selector);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}

async function pips(page: Page, count: number, active: boolean) {
  const meter = page.locator('#dash-capacitor');
  assert(await meter.isVisible());
  assert.equal(await meter.getAttribute('data-bank'), String(count));
  assert.equal(await meter.getAttribute('data-slot'), '1');
  assert.equal(await meter.getAttribute('data-active'), String(active));
  assert.equal(await meter.locator('.capacitor-bank i[data-filled=true]').count(), count);
  const energy = Number(await meter.getAttribute('aria-valuenow'));
  assert(Number.isFinite(energy) && energy >= 0 && energy <= 100, 'capacitor meter reads 0..100');
  return energy;
}

async function checkChainFreeze(page: Page, touch: boolean) {
  let checkedCooldown = false;
  for (const [key, open, close] of [
    ['f', '#field-upgrades', '#field-later'],
    ['Escape', '#pause-game', '#resume-game'],
  ]) {
    if (touch) await tapButton(page, open);
    else await page.keyboard.press(key);
    await page.clock.fastForward(50);
    assert(
      await page.locator(close).isVisible(),
      `${touch ? 'touch' : 'desktop'} ${key}: ${open} did not open ${close}`,
    );
    if (touch)
      await assertModalFits(
        page,
        open === '#field-upgrades' ? '.kit-draft' : '#settings',
        open === '#field-upgrades' ? 'field kit draft' : 'pause menu',
      );
    const frozen = await chainState(page);
    await page.clock.fastForward(1000);
    const held = await chainState(page);
    assert.equal(held.time, frozen.time);
    assert.equal(held.capacitor, frozen.capacitor);
    assert.equal(held.charge, 1);
    if (frozen.cooldown > 0) {
      assert.equal(held.cooldown, frozen.cooldown);
      checkedCooldown = true;
    }
    if (touch) await tapButton(page, close);
    else await page.keyboard.press('Escape');
    await page.clock.fastForward(50);
    const resumed = await chainState(page);
    assert(resumed.time < held.time);
    if (frozen.cooldown > 0) assert.notEqual(resumed.cooldown, held.cooldown);
  }
  assert(checkedCooldown, 'the first frozen cooldown window must be observed');
}

async function checkChain(page: Page, url: string, touch: boolean, bank: boolean) {
  const mode = touch ? 'touch' : bank ? 'desktop' : 'unboosted';
  const capture = async (stage: string) => {
    const dir = process.env.QA_CHAIN_DIR;
    if (dir) await page.screenshot({ path: `${dir}/${mode}-${stage}.png` });
  };
  await chainFixture(page, bank);
  await page.clock.install();
  await page.goto(new URL('?short=1&route=2', url).href);
  await page.locator('#field-upgrades').waitFor();
  await page.locator('#open-bench').click();
  await page.locator('#nozzle-a').selectOption('wide');
  await page.locator('#nozzle-b').selectOption('conductor');
  await page.locator('#close-bench').click();
  await page.locator('#hud[data-phase=prep]:not([inert])').waitFor();
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  assert(await page.locator('#dash-capacitor').isVisible(), 'conductor capacitor meter visible');
  if (bank) await pips(page, 0, false);

  const project = (x: number, z: number) =>
    page.evaluate(
      (point) => {
        const screen = { x: 0, z: 0 };
        (window as ChainWindow).chainView.project(point, screen);
        return { x: screen.x, y: screen.z };
      },
      { x, z },
    );
  // Keep the guard off the fourth hull even as the prep camera settles.
  const guard = await project(0, 2.5);
  if (touch) {
    await page.touchscreen.tap(guard.x, guard.y);
    await tapButton(page, '#skip-prep');
  } else await page.keyboard.press('Enter');
  await page.clock.fastForward(50);
  const start = await chainState(page);
  assert.equal(start.incoming, 3);
  assert.equal(start.charge, 0);
  if (touch) await tapButton(page, '[data-action=burst]');
  else await page.mouse.click(guard.x, guard.y, { button: 'right' });
  await page.clock.fastForward(100);
  const caught = await chainState(page);
  assert.equal(caught.water, start.water - 19);
  assert.equal(caught.incoming, 0);
  assert.equal(caught.charge, bank ? 3 : 0);
  assert.deepEqual(caught.wet, [0, 0, 0, 0]);
  if (bank) await pips(page, 3, false);
  await capture('guard');

  const cdp = await page.context().newCDPSession(page);
  async function spray(duration = 200, settle = 0) {
    const state = await chainState(page);
    const [x, z] = state.hulls[0];
    const aim = await project(x, z);
    if (touch) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [aim] });
      // A fixed direct-touch anchor drifts as the follow camera tracks the aim;
      // a short drag locks aim to the hull's world direction instead.
      const origin = await project(state.position[0], state.position[1]);
      const dx = aim.x - origin.x;
      const dz = aim.y - origin.y;
      const length = Math.hypot(dx, dz);
      if (length > 0) {
        const dragged = { x: aim.x + (dx / length) * 16, y: aim.y + (dz / length) * 16 };
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [dragged] });
      }
    } else {
      await page.mouse.move(aim.x, aim.y);
      await page.mouse.down();
    }
    // Fan needs sustained contact to soak; a 200 ms Conductor hold covers two
    // 0.125 s discharges (~12 ticks) and stays beneath the third pulse.
    // The game clamps a frame to 100 ms, so advance in whole frames.
    for (let elapsed = 0; elapsed < duration; elapsed += 100) {
      await page.clock.fastForward(Math.min(100, duration - elapsed));
    }
    if (touch) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    else await page.mouse.up();
    for (let elapsed = 0; elapsed < settle; elapsed += 100) {
      await page.clock.fastForward(Math.min(100, settle - elapsed));
    }
    return chainState(page);
  }
  const soaked = await spray(800, 300);
  assert(soaked.water < caught.water);
  assert.equal(soaked.capacitor, caught.capacitor);
  assert(
    soaked.wet.every((wet) => wet > 0),
    JSON.stringify(soaked),
  );
  assert(soaked.hp.every((hp, i) => hp < caught.hp[i]));
  assert.equal(soaked.charge, caught.charge);
  assert.equal(soaked.links, 0);
  await capture('fan');
  if (touch) await tapButton(page, '#swap-nozzle');
  else await page.keyboard.press('q');
  const hit = await spray();
  assert.equal(await page.locator('#swap-nozzle').getAttribute('data-nozzle'), 'conductor');
  assert(
    hit.water === soaked.water && hit.capacitor < soaked.capacitor && hit.hp[0] < soaked.hp[0],
    JSON.stringify({ soaked, hit }),
  );
  const damage = hit.hp.slice(1).map((hp, i) => soaked.hp[i + 1] - hp);
  assert.deepEqual(damage, bank ? [18, 18, 18] : [12, 12, 12], JSON.stringify({ soaked, hit }));
  assert.equal(hit.charge, bank ? 1 : 0);
  assert(hit.links >= 4, JSON.stringify(hit));
  const meter = page.locator('#dash-capacitor');
  assert(await meter.isVisible());
  assert.equal(await meter.getAttribute('aria-valuenow'), String(Math.round(hit.capacitor)));
  await capture('chain');
  if (bank) {
    await pips(page, 1, true);
    await checkChainFreeze(page, touch);
  }
  console.log(
    `PASS ${mode}: paid guard, Fan → Conductor, ${damage.join('/')} damage, ${hit.links} links`,
  );
}

try {
  const url = server.resolvedUrls?.local[0];
  assert(url);
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
    args: ['--enable-unsafe-swiftshader'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 640 } });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await injectSalvage(page);
    await page.goto(new URL('?short=1', url).href);
    await page.locator('#hud[data-phase="prep"]').waitFor();
    await page.getByRole('button', { name: 'End prep' }).click();
    const sheet = page.getByRole('dialog', { name: 'Choose your field kit' });
    await page.locator('.kit-meter').filter({ hasText: '5/8 XP' }).waitFor();
    assert(!(await sheet.isVisible()), 'the old five-salvage threshold must not open the first draft');
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('qa:extra-salvage', { detail: 3 })));
    const ready = page.getByRole('button', { name: '1 upgrade ready' });
    await ready.waitFor();
    assert(await sheet.isHidden(), 'earning a choice does not interrupt combat');
    assert(await page.locator('#street').evaluate((e) => e === document.activeElement));
    const clock = () => page.evaluate(() => Number(document.documentElement.dataset.qaTime));
    await page.waitForFunction(
      (start) => Number(document.documentElement.dataset.qaTime) < start - 0.1,
      await clock(),
    );
    await page.keyboard.press('u');
    assert(await sheet.isHidden(), 'the former U binding is inactive');
    assert.equal(await ready.getAttribute('aria-keyshortcuts'), 'F');
    await page.mouse.click(400, 270, { button: 'right' });
    const cooldown = page.locator('#counterjet-cooldown');
    await cooldown.waitFor();
    await page.keyboard.press('f');
    await sheet.waitFor();
    assert.equal(await sheet.locator('[data-field-card]').count(), 3);
    const frozenTime = await clock();
    const cooldownValue = page.locator('html');
    const frozenRecovery = await cooldownValue.getAttribute('data-qa-cooldown');
    assert(Number(frozenRecovery) > 0, 'draft opened during Counterjet recovery');
    const before = await sheet.locator('[data-field-card]').allTextContents();
    await sheet.getByRole('button', { name: /Redraw requisition/ }).click();
    assert.notDeepEqual(await sheet.locator('[data-field-card]').allTextContents(), before);
    assert(await sheet.getByRole('button', { name: 'Redraw spent this wave' }).isDisabled());
    const held = await sheet.locator('[data-field-card]').allTextContents();
    assert.equal(await clock(), frozenTime);
    assert.equal(
      await cooldownValue.getAttribute('data-qa-cooldown'),
      frozenRecovery,
      'redrawing consumes no cooldown',
    );
    await page.keyboard.press('Escape');
    await ready.waitFor();
    assert(await sheet.isHidden());
    await cooldown.waitFor();
    await ready.click();
    await sheet.waitFor();
    assert.deepEqual(await sheet.locator('[data-field-card]').allTextContents(), held);
    assert(await sheet.getByRole('button', { name: 'Redraw spent this wave' }).isDisabled());
    await sheet.getByRole('button', { name: 'Later' }).click();
    await ready.waitFor();
    await page.keyboard.press('f');
    await sheet.waitFor();
    assert.deepEqual(await sheet.locator('[data-field-card]').allTextContents(), held);
    await page.keyboard.press('2');
    await sheet.waitFor({ state: 'hidden' });
    assert(await ready.isHidden());
    assert.match(await page.locator('.kit-meter').innerText(), /KIT 2/);
    assert(await page.locator('#street').evaluate((e) => e === document.activeElement));
    console.log(
      'PASS browser: eight salvage banks a choice without pausing. F, click, Escape, Later, redraw and pick verified.',
    );
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('qa:abrasion-capstone')));
    await page.locator('#upgrade-choices button').first().click();
    await page.locator('#hud[data-phase="prep"]').waitFor();
    await ready.waitFor();
    await page.locator('#open-bench').click();
    await page.locator('#nozzle-a').selectOption('narrow');
    await page.locator('#nozzle-b').selectOption('wide');
    await page.locator('#mutator-a').selectOption('bank');
    await page.locator('#mutator-b').selectOption('saver');
    await page.locator('#close-bench').click();
    await page.locator('#skip-prep').click();
    await page.locator('#hud[data-phase="combat"]').waitFor();
    await page.keyboard.press('f');
    await sheet.waitFor();
    const abrasion = sheet.locator('[data-field-card="abrasion"]');
    assert.match(await abrasion.innerText(), /RANK 4\/4.*Abrasive Jet.*\+40%/s);
    await abrasion.click();
    await sheet.waitFor({ state: 'hidden' });
    await page.locator('[data-kind="capacitor"]').waitFor();
    await page.locator('#dash-more').waitFor();
    await checkInventory(page);
    console.log('PASS browser: Abrasive Jet IV, complete owned equipment, recipe gates and exclusions.');
    await page.close();
    await checkMobileModals(browser, url);
    for (const [touch, bank] of [
      [false, false],
      [false, true],
      [true, true],
    ]) {
      const trial = await browser.newPage({
        viewport: touch ? { width: 390, height: 844 } : { width: 1280, height: 760 },
        hasTouch: touch,
        isMobile: touch,
        reducedMotion: touch ? 'reduce' : 'no-preference',
      });
      trial.on('pageerror', (e) => errors.push(e.message));
      try {
        await checkChain(trial, url, touch, bank);
      } finally {
        await trial.close();
      }
    }

    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
