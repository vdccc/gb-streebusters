import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { chromium, type Page } from 'playwright-core';
import { build, preview } from 'vite';
import { MIX_MENU, MIX_NORMAL, type MusicMix } from '../src/music-mix';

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
      await finishCurrent(page, '/assets/calm_02-');
      await expectTrack(page, '/assets/calm_01-');
      await expectTrack(page, '/assets/calm_02-'); // Short clip ends, then a different song starts.
      await page.locator('#settings-back').click();
      await page.locator('#start-short').click();
      await page.locator('#hud[data-phase="prep"]').waitFor();
      await expectTrack(page, '/assets/calm_02-');
      await page.locator('#skip-prep').click();
      await expectTrack(page, '/assets/game_02-'); // Combat has its own random game queue.
      await page.waitForFunction(() => {
        const notes = (window as unknown as { notes: HTMLAudioElement[] }).notes;
        return notes.some(
          (audio) =>
            !audio.paused &&
            audio.currentSrc.includes('/playtest/assets/game_02-') &&
            audio.currentTime > 1,
        );
      });
      const beforePause = await playhead(page, '/assets/game_02-');
      await page.locator('#pause-game').click();
      await expectTrack(page, '/assets/game_02-');
      await expectMix(page, MIX_MENU);
      const pauseMix = await mixValues(page);
      const duringPause = await playhead(page, '/assets/game_02-');
      assert(duringPause >= beforePause - 0.05, 'pause must not rewind the combat track');
      assert.equal(await playingCalm(page), 0, 'combat pause must not start the calm playlist');
      // The shuffled game bag puts the corrupt track next, so Next attempts
      // it once and falls through to the remaining playable track.
      await page.evaluate(() => {
        (window as unknown as { musicRandom: number }).musicRandom = 0.1;
      });
      await page.locator('#music-next').click();
      await expectTrack(page, '/assets/game_01_stage_1-');
      await page.evaluate(() => {
        (window as unknown as { musicRandom: number }).musicRandom = 0.99;
      });
      await expectMix(page, MIX_MENU);
      const skipMix = await mixValues(page);
      assert.equal(await playingCalm(page), 0, 'next track during combat pause must stay on game');
      await expectStopped(page, '/assets/game_02-');
      await page.locator('#resume-game').click();
      await expectTrack(page, '/assets/game_01_stage_1-');
      await expectMix(page, MIX_NORMAL);
      const resumeMix = await mixValues(page);
      const resumed = await playhead(page, '/assets/game_01_stage_1-');
      await page.locator('#upgrade').waitFor();
      await expectTrack(page, '/assets/game_01_stage_1-');
      await expectMix(page, MIX_MENU);
      const upgradeMix = await mixValues(page);
      assert.equal(await playingCalm(page), 0, 'upgrade menu must not start the calm playlist');
      const upgradePlayhead = await playhead(page, '/assets/game_01_stage_1-');
      assert(upgradePlayhead >= resumed, 'upgrade menu must continue the combat track');
      await page.keyboard.press('Escape'); // Pause stacked over the upgrade menu.
      await expectTrack(page, '/assets/game_01_stage_1-');
      await expectMix(page, MIX_MENU);
      const upgradePauseMix = await mixValues(page);
      assert.equal(await playingCalm(page), 0, 'paused upgrade must not start the calm playlist');
      await page.locator('#music-next').click();
      await expectTrack(page, '/assets/game_02-');
      await expectMix(page, MIX_MENU);
      assert.equal(await playingCalm(page), 0, 'next track in paused upgrade must stay on game');
      await expectStopped(page, '/assets/game_01_stage_1-');
      await page.locator('#resume-game').click();
      await expectTrack(page, '/assets/game_02-');
      await expectMix(page, MIX_MENU);
      const upgradeNextMix = await mixValues(page);
      const upgradeNextBefore = await playhead(page, '/assets/game_02-');
      await page.locator('#upgrade-choices button').first().click();
      await expectTrack(page, '/assets/calm_02-');
      await expectMix(page, MIX_NORMAL);
      const prepMix = await mixValues(page);
      await expectStopped(page, '/assets/game_');
      const prepPauseBefore = await playhead(page, '/assets/calm_02-');
      await page.locator('#pause-game').click();
      await expectTrack(page, '/assets/calm_02-');
      await expectMix(page, MIX_MENU);
      const prepPauseMix = await mixValues(page);
      const prepPauseAfter = await playhead(page, '/assets/calm_02-');
      assert(prepPauseAfter >= prepPauseBefore - 0.05, 'prep pause must keep the calm track');
      await page.locator('#resume-game').click();
      await expectTrack(page, '/assets/calm_02-');
      await expectMix(page, MIX_NORMAL);
      const prepResumeMix = await mixValues(page);
      await page.locator('#skip-prep').click();
      await expectTrack(page, '/assets/game_02-');
      const nextWave = await playhead(page, '/assets/game_02-');
      assert(
        nextWave >= upgradeNextBefore - 0.05,
        'next wave must resume the game track where it left off',
      );
      await finishCurrent(page, '/assets/game_02-');
      await expectTrack(page, '/assets/game_01_stage_1-');
      assert(
        await page.evaluate(() =>
          (window as unknown as { brokenTracks: string[] }).brokenTracks.some((src) =>
            src.includes('/assets/game_00_corrupt-'),
          ),
        ),
        'the corrupt game track chosen at random must be attempted and skipped',
      );
      console.log(
        JSON.stringify({
          beforePause,
          duringPause,
          resumed,
          upgradePlayhead,
          upgradeNextBefore,
          prepPauseBefore,
          prepPauseAfter,
          nextWave,
          mixes: {
            pause: pauseMix,
            skip: skipMix,
            resume: resumeMix,
            upgrade: upgradeMix,
            upgradePause: upgradePauseMix,
            upgradeNext: upgradeNextMix,
            prep: prepMix,
            prepPause: prepPauseMix,
            prepResume: prepResumeMix,
          },
        }),
      );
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
  'PASS production Opus assets are byte-identical; random playback survives pause and upgrades, and skips corrupt tracks.',
);

async function instrument(page: Page) {
  await page.addInitScript(() => {
    const notes: HTMLAudioElement[] = [];
    const brokenTracks: string[] = [];
    const gains: GainNode[] = [];
    const filters: BiquadFilterNode[] = [];
    const mix: { dry?: GainNode; wet?: GainNode; tone?: BiquadFilterNode } = {};
    Object.assign(window, { notes, brokenTracks, musicMix: mix });
    // Default high draw: picks the last playable track for each cue unless a
    // test temporarily changes musicRandom before clicking next.
    Object.assign(window, { musicRandom: 0.99 });
    Math.random = () => (window as unknown as { musicRandom: number }).musicRandom;
    window.Audio = new Proxy(window.Audio, {
      construct(target, args: [string?]) {
        const element = new target(...args);
        notes.push(element);
        element.addEventListener('error', () => brokenTracks.push(element.currentSrc || element.src));
        return element;
      },
    });
    const proto = AudioContext.prototype;
    const createGain = proto.createGain;
    proto.createGain = function () {
      const node = createGain.call(this);
      gains.push(node);
      return node;
    };
    const createFilter = proto.createBiquadFilter;
    proto.createBiquadFilter = function () {
      const node = createFilter.call(this);
      filters.push(node);
      return node;
    };
    const createConvolver = proto.createConvolver;
    proto.createConvolver = function () {
      const node = createConvolver.call(this);
      // setupWebAudio creates tone, dry, wet and the convolver in that order.
      mix.dry = gains[gains.length - 2];
      mix.wet = gains[gains.length - 1];
      mix.tone = filters[filters.length - 1];
      return node;
    };
    const ramp = AudioParam.prototype.linearRampToValueAtTime;
    AudioParam.prototype.linearRampToValueAtTime = function (value, endTime) {
      Object.assign(this, { targetValue: value });
      return ramp.call(this, value, endTime);
    };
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

async function playingCalm(page: Page) {
  return page.evaluate(() => {
    const notes = (window as unknown as { notes: HTMLAudioElement[] }).notes;
    return notes.filter((audio) => !audio.paused && audio.currentSrc.includes('/playtest/assets/calm_'))
      .length;
  });
}

async function expectStopped(page: Page, thumb: string) {
  await page.waitForFunction((part) => {
    const notes = (window as unknown as { notes: HTMLAudioElement[] }).notes;
    return notes.every((audio) => audio.paused || !audio.currentSrc.includes('/playtest' + part));
  }, thumb);
}

type MixReadout = { target: MusicMix; current: MusicMix };

async function mixValues(page: Page): Promise<MixReadout> {
  return page.evaluate(() => {
    const globals = window as unknown as {
      musicMix: { dry: GainNode; wet: GainNode; tone: BiquadFilterNode };
    };
    const mix = globals.musicMix;
    const target = (param: AudioParam) =>
      (param as unknown as { targetValue?: number }).targetValue ?? param.value;
    return {
      target: {
        dry: target(mix.dry.gain),
        wet: target(mix.wet.gain),
        tone: target(mix.tone.frequency),
      },
      current: {
        dry: mix.dry.gain.value,
        wet: mix.wet.gain.value,
        tone: mix.tone.frequency.value,
      },
    };
  });
}

async function expectMix(page: Page, expected: MusicMix) {
  await page.waitForFunction((target: MusicMix) => {
    const globals = window as unknown as {
      musicMix?: { dry?: GainNode; wet?: GainNode; tone?: BiquadFilterNode };
    };
    const mix = globals.musicMix;
    if (!mix?.dry || !mix.wet || !mix.tone) return false;
    const read = (param: AudioParam) =>
      (param as unknown as { targetValue?: number }).targetValue ?? param.value;
    return (
      Math.abs(read(mix.dry.gain) - target.dry) < 1e-6 &&
      Math.abs(read(mix.wet.gain) - target.wet) < 1e-6 &&
      Math.abs(read(mix.tone.frequency) - target.tone) < 1e-6
    );
  }, expected);
  await page.waitForFunction((target: MusicMix) => {
    const globals = window as unknown as {
      musicMix?: { dry?: GainNode; wet?: GainNode; tone?: BiquadFilterNode };
    };
    const mix = globals.musicMix;
    if (!mix?.dry || !mix.wet || !mix.tone) return false;
    return (
      Math.abs(mix.dry.gain.value - target.dry) < 0.01 &&
      Math.abs(mix.wet.gain.value - target.wet) < 0.01 &&
      Math.abs(mix.tone.frequency.value - target.tone) < 10
    );
  }, expected);
}

async function playhead(page: Page, thumb: string) {
  return page.evaluate((part) => {
    const notes = (window as unknown as { notes: HTMLAudioElement[] }).notes;
    const playing = notes.filter(
      (audio) => !audio.paused && audio.currentSrc.includes('/playtest' + part),
    );
    if (playing.length !== 1) throw new Error(`Expected one playing ${part} track`);
    return playing[0].currentTime;
  }, thumb);
}

async function finishCurrent(page: Page, thumb: string) {
  await page.evaluate((part) => {
    const notes = (window as unknown as { notes: HTMLAudioElement[] }).notes;
    const playing = notes.find(
      (audio) => !audio.paused && audio.currentSrc.includes('/playtest' + part),
    );
    if (!playing) throw new Error(`No playing ${part} track to finish`);
    playing.currentTime = Math.max(0, playing.duration - 0.05);
  }, thumb);
}
