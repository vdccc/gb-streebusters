import { expect, test } from 'bun:test';
import { OpusMusic } from './opus-music';

class AudioStub extends EventTarget {
  preload = '';
  paused = true;
  loop = false;
  currentTime = 0;
  readyState = 0;
  ended = false;
  seeking = false;
  metadata() {
    this.readyState = 1;
    this.dispatchEvent(new Event('loadedmetadata'));
  }
  finish() {
    this.ended = true;
    this.dispatchEvent(new Event('ended'));
  }
  error: MediaError | null = null;
  private source = '';
  plays: string[] = [];
  reject?: DOMException;
  get src() {
    return this.source;
  }
  set src(value: string) {
    this.source = value;
    this.ended = false;
    this.readyState = 0;
    this.currentTime = 0;
    this.seeking = false;
    this.error = null;
  }
  play() {
    this.plays.push(this.src);
    if (this.reject) return Promise.reject(this.reject);
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
  getAttribute() {
    return this.src;
  }
  removeAttribute() {
    this.src = '';
  }
  load() {}
  broken() {
    this.error = { code: 4, message: 'unsupported' } as MediaError;
    this.dispatchEvent(new Event('error'));
  }
}

function sample() {
  const audio = new AudioStub();
  const deck = new OpusMusic(audio as unknown as HTMLAudioElement, {
    calm: ['/calm_a.opus', '/calm_b.opus'],
    game: ['/game_a.opus'],
  });
  return { audio, deck };
}

test('plays one selected track at a time; phases pick their own playlist in order', () => {
  const { audio, deck } = sample();
  expect(deck.select('calm', true)).toBe(true);
  expect(audio.src).toBe('/calm_a.opus');
  expect(audio.loop).toBe(false);
  deck.select('calm', true);
  expect(audio.plays).toEqual(['/calm_a.opus']);
  audio.finish();
  expect(audio.src).toBe('/calm_b.opus');
  deck.select('game', true);
  expect(audio.src).toBe('/game_a.opus');
  expect(audio.loop).toBe(true);
  deck.select('calm', true);
  expect(audio.src).toBe('/calm_b.opus');
  audio.finish();
  expect(audio.src).toBe('/calm_a.opus');
});

test('hiding the page pauses the active track and resumes without changing songs', () => {
  const { audio, deck } = sample();
  deck.select('game', true);
  deck.select('game', false);
  expect(audio.paused).toBe(true);
  deck.select('game', true);
  expect(audio.src).toBe('/game_a.opus');
  expect(audio.paused).toBe(false);
  expect(audio.plays).toEqual(['/game_a.opus', '/game_a.opus']);
});

test('skips corrupt audio and lets the built-in score cover an exhausted playlist', () => {
  const { audio, deck } = sample();
  deck.select('calm', true);
  audio.broken();
  expect(audio.src).toBe('/calm_b.opus');
  expect(audio.loop).toBe(true);
  audio.broken();
  expect(deck.select('calm', true)).toBe(false);
  expect(audio.src).toBe('');
  expect(deck.select('game', true)).toBe(true);
  expect(audio.src).toBe('/game_a.opus');
});

test('autoplay rejection retains the track for a later gesture', async () => {
  const { audio, deck } = sample();
  audio.reject = new DOMException('User interaction required', 'NotAllowedError');
  deck.select('calm', true);
  await Promise.resolve();
  await Promise.resolve();
  expect(deck.select('calm', true)).toBe(true);
  expect(audio.plays).toEqual(['/calm_a.opus']);
  audio.reject = undefined;
  deck.retry();
  expect(audio.plays).toEqual(['/calm_a.opus', '/calm_a.opus']);
});

test('pause, field draft and wave upgrades preserve both songs and playheads', () => {
  const audio = new AudioStub();
  const deck = new OpusMusic(audio as unknown as HTMLAudioElement, {
    calm: ['menu', 'prep'],
    game: ['first', 'second'],
  });
  deck.select('calm', true);
  for (let n = 1; n <= 3; n++) {
    audio.currentTime = n * 1.5;
    deck.select('game', true);
    audio.metadata();
    expect(audio.src).toBe('first');
    expect(audio.currentTime).toBe((n - 1) * 5);
    audio.currentTime = n * 5;
    deck.select('calm', true);
    expect(audio.paused).toBe(true);
    audio.metadata();
    expect(audio.paused).toBe(false);
    expect(audio.src).toBe('menu');
    expect(audio.currentTime).toBe(n * 1.5);
  }
  deck.select('game', true);
  audio.metadata();
  audio.finish();
  expect(audio.src).toBe('second');
  expect(audio.currentTime).toBe(0);
});

test('rapid cue changes do not replace saved time with zero or seek the wrong source', () => {
  const { audio, deck } = sample();
  deck.select('game', true);
  audio.currentTime = 11;
  deck.select('calm', true);
  audio.currentTime = 3;
  deck.select('game', true);
  deck.retry();
  expect(audio.paused).toBe(true);
  deck.select('calm', true);
  audio.metadata();
  expect(audio.currentTime).toBe(3);
  deck.select('game', true);
  audio.metadata();
  expect(audio.currentTime).toBe(11);
  audio.seeking = true;
  audio.currentTime = 0;
  deck.select('calm', true);
  deck.select('game', false);
  audio.metadata();
  expect(audio.paused).toBe(true);
  deck.select('game', true);
  expect(audio.currentTime).toBe(11);
  expect(audio.paused).toBe(false);
});

test('a failed restore skips the broken song without seeking its replacement', () => {
  const { audio, deck } = sample();
  deck.select('calm', true);
  audio.currentTime = 7;
  deck.select('game', true);
  deck.select('calm', true);
  audio.broken();
  audio.metadata();
  expect(audio.src).toBe('/calm_b.opus');
  expect(audio.currentTime).toBe(0);
  expect(audio.paused).toBe(false);
});
