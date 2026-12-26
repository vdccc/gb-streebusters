import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { chromium, type Page } from 'playwright-core';
import { build, preview } from 'vite';

const project = resolve(import.meta.dir, '..');
const root = await mkdtemp(resolve(tmpdir(), 'streetbusters-music-'));
const base = '/playtest/';
try {
  for (const name of ['src', 'index.html', 'streetbusters.svg', 'streetbusters-logo.svg'])
    await cp(resolve(project, name), resolve(root, name), { recursive: true });
  await symlink(resolve(project, 'node_modules'), resolve(root, 'node_modules'), 'dir');
  const folder = resolve(root, 'music');
  await mkdir(folder);
  await writeFile(resolve(folder, '.gitkeep'), '');
  const config = { root, base, configFile: false as const, logLevel: 'silent' as const };
  const assets = resolve(root, 'dist', 'assets');
  await build(config);
  assert(!(await readdir(assets)).some((name) => name.endsWith('.opus')), 'empty folder builds');
  const track = (name: string, frequency: number, duration: number) =>
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=${frequency}:duration=${duration}`,
      '-c:a',
      'libopus',
      '-b:a',
      '24k',
      resolve(folder, name),
    ]);
  track('calm_01.opus', 220, 0.6); // Below Vite’s usual inline threshold.
  track('calm_02.opus', 261, 90);
  track('game_01_stage_1.opus', 392, 90);
  track('game_02.opus', 523, 90);
  track('ignored_01.opus', 450, 0.4);
  await writeFile(resolve(folder, 'game_00_corrupt.opus'), 'not Opus');
  await writeFile(resolve(folder, 'game_wrong.wav'), 'not Opus');
  await build(config);

  const expected = ['calm_01', 'calm_02', 'game_00_corrupt', 'game_01_stage_1', 'game_02'];
  const emitted = (await readdir(assets)).filter((name) => name.endsWith('.opus'));
  assert.equal(emitted.length, expected.length, 'only named Opus tracks are emitted');
  for (const name of expected) {
    const asset = emitted.find((file) => file.startsWith(`${name}-`));
    assert(asset, `${name} must be a fingerprinted file in assets, not an inline data URL`);
    assert.deepEqual(
      await readFile(resolve(assets, asset)),
      await readFile(resolve(folder, name + '.opus')),
    );
  }

  const server = await preview({
    ...config,
    preview: { host: '127.0.0.1', port: 0 },
  });
  try {
    const address = server.httpServer.address();
    assert(address && typeof address !== 'string');
    const url = `http://127.0.0.1:${address.port}${base}`;
    const browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
      args: ['--enable-unsafe-swiftshader'],
    });

    try {
      const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
      page.setDefaultTimeout(40_000);
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await instrument(page);
      await page.goto(url);
      await page.locator('#open-settings').click(); // A real user gesture, still in a menu.
      await expectTrack(page, '/assets/calm_02-'); // Shuffle starts on the second filename.
      await finishCurrent(page);
      await expectTrack(page, '/assets/calm_01-');
      await expectTrack(page, '/assets/calm_02-'); // Short clip ends, then a different song starts.
      await page.locator('#settings-back').click();
      await page.locator('#start-short').click();
      await page.locator('#hud[data-phase="prep"]').waitFor();
      await expectTrack(page, '/assets/calm_02-');
      await page.locator('#skip-prep').click();
      await expectTrack(page, '/assets/game_02-'); // Combat has an independently shuffled queue.
      await page.waitForFunction(
        () => (window as unknown as { notes: HTMLAudioElement[] }).notes[0].currentTime > 1,
      );
      const beforePause = await playhead(page);
      await page.locator('#pause-game').click();
      await expectTrack(page, '/assets/calm_02-');
      await page.locator('#resume-game').click();
      await expectTrack(page, '/assets/game_02-');
      const resumed = await playhead(page);
      assert(resumed >= beforePause - 0.05, 'pause must not rewind the combat track');
      await page.locator('#upgrade').waitFor();
      await expectTrack(page, '/assets/calm_02-');
      await page.locator('#upgrade-choices button').first().click();
      await page.locator('#skip-prep').click();
      await expectTrack(page, '/assets/game_02-');
      const nextWave = await playhead(page);
      assert(nextWave > resumed + 1, 'next wave must continue beyond the earlier pause point');
      await finishCurrent(page);
      await expectTrack(page, '/assets/game_01_stage_1-');
      assert(
        await page.evaluate(() =>
          (window as unknown as { brokenTracks: string[] }).brokenTracks.some((src) =>
            src.includes('/assets/game_00_corrupt-'),
          ),
        ),
        'the corrupt entry in the shuffled queue must be attempted and skipped',
      );
      console.log({ beforePause, resumed, nextWave });
      assert.deepEqual(errors, []);
      await page.close();
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
} finally {
  await rm(root, { recursive: true, force: true });
}
console.log(
  'PASS production Opus assets are byte-identical; shuffled playback survives pause and upgrades, and skips corrupt tracks.',
);

async function instrument(page: Page) {
  await page.addInitScript(() => {
    const notes: HTMLAudioElement[] = [];
    const brokenTracks: string[] = [];
    Object.assign(window, { notes, brokenTracks });
    // These draws produce a known non-alphabetical order for both cues.
    Math.random = () => 0.41;
    window.Audio = new Proxy(window.Audio, {
      construct(target, args: [string?]) {
        const element = new target(...args);
        notes.push(element);
        element.addEventListener('error', () => brokenTracks.push(element.currentSrc || element.src));
        return element;
      },
    });
  });
}

async function expectTrack(page: Page, thumb: string) {
  await page.waitForFunction((part) => {
    const notes = (window as unknown as { notes: HTMLAudioElement[] }).notes;
    return notes.some(
      (audio) => !audio.paused && audio.currentTime > 0 && audio.currentSrc.includes('/playtest' + part),
    );
  }, thumb);
}

async function playhead(page: Page) {
  return page.evaluate(() => {
    const notes = (window as unknown as { notes: HTMLAudioElement[] }).notes;
    if (notes.length !== 1) throw new Error('Expected a single music player');
    return notes[0].currentTime;
  });
}

async function finishCurrent(page: Page) {
  await page.evaluate(() => {
    const [audio] = (window as unknown as { notes: HTMLAudioElement[] }).notes;
    audio.currentTime = Math.max(0, audio.duration - 0.05);
  });
}
