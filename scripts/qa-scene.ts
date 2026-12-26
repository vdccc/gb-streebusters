import assert from 'node:assert/strict';
import { chromium, type Browser } from 'playwright-core';
import { createServer } from 'vite';

export async function warmedScene(browser: Browser) {
  const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' });
  await server.listen();
  const page = await browser.newPage({ viewport: { width: 800, height: 500 } });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (msg) => {
    if (/GL_INVALID|WebGL: .*error/i.test(msg.text())) errors.push(msg.text());
  });
  try {
    await page.route('**/src/main.ts', async (route) => {
      const response = await route.fetch();
      const source = await response.text();
      const game = source.match(/from ["']([^"']*\/game\.ts(?:\?[^"']*)?)["']/)?.[1];
      const view = source.match(/from ["']([^"']*\/view\.ts(?:\?[^"']*)?)["']/)?.[1];
      assert(game && view);
      const setup = `
        import { Game as SceneGame } from '${game}';
        import { Streets as SceneView } from '${view}';
        const drawScene = SceneView.prototype.draw;
        SceneView.prototype.draw = function(...args) {
          window.sceneView = this;
          return drawScene.apply(this,args);
        };
        window.sceneRun = async () => {
          const streets = window.sceneView;
          streets.setGraphics('performance');
          const run = new SceneGame(false, 19, false, 1);
          while (run.wave < 9) run.nextWave();
          run.advance();
          for (let i=0; i<96; i++) run.fight.spawn('clerk', { x:i%12-5.5, z:Math.floor(i/12)-3.5 });
          const times = [];
          let prior;
          for (let i=0; i<=30; i++) {
            const now = await new Promise(requestAnimationFrame);
            if (document.hidden) throw Error('background sample');
            if (i>10) times.push(now-prior);
            prior = now;
            streets.draw(run, 1/60, false, 'field');
          }
          times.sort((a,b)=>a-b);
          return { median:(times[9]+times[10])/2, p95:times[18], ...streets.renderer.info.memory,
            district:run.map.district, enemies:run.enemies.length, error:streets.renderer.getContext().getError() };
        };
      `;
      await route.fulfill({
        response,
        body:
          setup +
          source.replaceAll(
            'requestAnimationFrame(update)',
            'if (!window.sceneFrozen) requestAnimationFrame(update)',
          ),
      });
    });
    await page.goto(new URL('?route=1', server.resolvedUrls!.local[0]).href);
    await page.locator('#street[data-camera=attract]').waitFor();
    if (process.env.QA_SCREENSHOTS)
      await page.screenshot({ path: process.env.QA_SCREENSHOTS + '/garage.png' });
    await page.evaluate('window.sceneFrozen=true');
    type Sample = {
      error: number;
      enemies: number;
      district: string;
      geometries: number;
      textures: number;
      median: number;
      p95: number;
    };
    const runs: Sample[] = [];
    for (let i = 0; i < 5; i++) {
      const row = await page.evaluate<Sample>('window.sceneRun()');
      console.log(JSON.stringify(row));
      assert.equal(row.error, 0);
      assert.equal(row.enemies, 96);
      assert.equal(row.district, 'canada');
      if (runs.length) {
        assert.equal(row.geometries, runs[0].geometries, 'geometry count changed across restarts');
        assert.equal(row.textures, runs[0].textures, 'texture count changed across restarts');
      }
      runs.push(row);
    }
    assert.deepEqual(errors, []);
    return runs;
  } finally {
    await page.close();
    await server.close();
  }
}
if (import.meta.main) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader'],
  });
  try {
    await warmedScene(browser);
  } finally {
    await browser.close();
  }
}
