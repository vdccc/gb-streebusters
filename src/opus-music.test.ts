import { expect, test } from 'bun:test';
import { OpusMusic } from './opus-music';

class AudioStub extends EventTarget {
  preload = '';
  paused = true;
  loop = false;
  error: MediaError | null = null;
  private source = '';
  plays: string[] = [];
  reject?: DOMException;
  get src() {
    return this.source;
  }
  set src(value: string) {
    this.source = value;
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
  audio.dispatchEvent(new Event('ended'));
  expect(audio.src).toBe('/calm_b.opus');
  deck.select('game', true);
  expect(audio.src).toBe('/game_a.opus');
  expect(audio.loop).toBe(true);
  deck.select('calm', true);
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
