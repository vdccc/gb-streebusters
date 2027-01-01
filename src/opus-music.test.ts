import { expect, test } from 'bun:test';
import { CROSSFADE_SECONDS, TRACK_START_SECONDS } from './music-mix';
import { OpusMusic, musicCue, type MusicFader, type MusicTracks } from './opus-music';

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
    this.paused = true;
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
    this.source = '';
  }
  load() {}
  broken() {
    this.error = { code: 4, message: 'unsupported' } as MediaError;
    this.dispatchEvent(new Event('error'));
  }
}

type FadeCall = {
  incoming: AudioStub;
  outgoing: AudioStub | null;
  seconds: number;
  released: () => void;
};

class FakeFader implements MusicFader {
  fades: FadeCall[] = [];
  outs: FadeCall[] = [];
  silent = 0;
  auto = true;
  fade(
    incoming: HTMLAudioElement,
    outgoing: HTMLAudioElement | null,
    seconds: number,
    released: () => void,
  ) {
    this.fades.push({
      incoming: incoming as unknown as AudioStub,
      outgoing: outgoing as unknown as AudioStub | null,
      seconds,
      released,
    });
    if (this.auto) released();
  }
  fadeOut(deck: HTMLAudioElement, seconds: number, released: () => void) {
    this.outs.push({ incoming: deck as unknown as AudioStub, outgoing: null, seconds, released });
    if (this.auto) released();
  }
  silence() {
    this.silent++;
  }
  releaseAll() {
    for (const fade of this.fades) fade.released();
    for (const fade of this.outs) fade.released();
  }
}

async function flush() {
  for (let i = 0; i < 4; i++) await Promise.resolve();
}

function setup(
  tracks: MusicTracks = { calm: ['/calm_a.opus', '/calm_b.opus'], game: ['/game_a.opus'] },
  random: () => number = () => 0,
  auto = true,
) {
  const first = new AudioStub();
  const second = new AudioStub();
  const fader = new FakeFader();
  fader.auto = auto;
  const decks = [first, second] as unknown as readonly [HTMLAudioElement, HTMLAudioElement];
  const deck = new OpusMusic(decks, tracks, random, fader);
  return { first, second, fader, deck };
}

function active(first: AudioStub, second: AudioStub) {
  const live = [first, second].filter((audio) => !audio.paused && audio.src);
  if (live.length !== 1) throw new Error(`Expected one live deck, got ${live.length}`);
  return live[0];
}

function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

test('plays one selected track at a time, crossfades cues, and keeps separate queues', async () => {
  const tracks = { calm: ['/calm_a.opus', '/calm_b.opus'], game: ['/game_a.opus'] };
  const { first, second, fader, deck } = setup(tracks, () => 0, false);
  expect(deck.select('calm', true)).toBe(true);
  expect(first.src).toBe('/calm_a.opus');
  expect(second.src).toBe('');
  expect(first.loop).toBe(false);
  await flush();
  expect(fader.fades).toHaveLength(1);
  expect(fader.fades[0].incoming).toBe(first);
  expect(fader.fades[0].outgoing).toBeNull();
  expect(fader.fades[0].seconds).toBe(TRACK_START_SECONDS);
  deck.select('calm', true);
  expect(first.plays).toEqual(['/calm_a.opus']);

  first.currentTime = 4;
  deck.select('game', true);
  expect(second.src).toBe('/game_a.opus');
  expect(second.loop).toBe(true);
  await flush();
  expect(fader.fades).toHaveLength(2);
  expect(fader.fades[1].incoming).toBe(second);
  expect(fader.fades[1].outgoing).toBe(first);
  expect(fader.fades[1].seconds).toBe(CROSSFADE_SECONDS);
  expect(first.paused).toBe(false);
  fader.fades[1].released();
  expect(first.paused).toBe(true);

  second.currentTime = 7;
  deck.select('calm', true);
  expect(first.src).toBe('/calm_a.opus');
  expect(first.preload).toBe('metadata');
  first.metadata();
  await flush();
  expect(first.currentTime).toBe(4);
  expect(first.paused).toBe(false);
  fader.fades[2].released();
  expect(second.paused).toBe(true);
});

test('hiding the page pauses the active track and resumes without changing songs', async () => {
  const { first, second, fader, deck } = setup({ calm: [], game: ['/game_a.opus'] });
  deck.select('game', true);
  await flush();
  const live = active(first, second);
  expect(live).toBe(first);
  expect(live.src).toBe('/game_a.opus');
  fader.releaseAll();
  deck.select('game', false);
  expect(live.paused).toBe(true);
  expect(fader.silent).toBe(1);
  deck.select('game', true);
  expect(live.src).toBe('/game_a.opus');
  expect(live.paused).toBe(false);
  await flush();
  expect(live.plays).toEqual(['/game_a.opus', '/game_a.opus']);
});

test('skips corrupt audio and lets the built-in score cover an exhausted playlist', async () => {
  const { first, second, deck } = setup({
    calm: ['/calm_a.opus', '/calm_b.opus'],
    game: ['/game_a.opus'],
  });
  deck.select('calm', true);
  await flush();
  expect(first.src).toBe('/calm_a.opus');
  first.broken();
  expect(first.src).toBe('/calm_b.opus');
  expect(first.loop).toBe(true);
  await flush();
  first.broken();
  expect(deck.select('calm', true)).toBe(false);
  expect(first.src).toBe('');
  expect(deck.select('game', true)).toBe(true);
  expect(active(first, second).src).toBe('/game_a.opus');
});

test('autoplay rejection retains the track for a later gesture', async () => {
  const { first, deck } = setup();
  first.reject = new DOMException('User interaction required', 'NotAllowedError');
  deck.select('calm', true);
  await flush();
  expect(deck.select('calm', true)).toBe(true);
  expect(first.plays).toEqual(['/calm_a.opus']);
  first.reject = undefined;
  deck.retry();
  expect(first.plays).toEqual(['/calm_a.opus', '/calm_a.opus']);
  await flush();
  expect(first.paused).toBe(false);
});

test('pause, field draft and wave upgrades preserve both songs and playheads', async () => {
  const { first, second, deck } = setup({
    calm: ['menu', 'prep'],
    game: ['first', 'second'],
  });
  deck.select('calm', true);
  await flush();
  expect(first.src).toBe('menu');
  for (let n = 1; n <= 3; n++) {
    first.currentTime = n * 1.5;
    deck.select('game', true);
    expect(second.src).toBe('first');
    expect(second.preload).toBe(n === 1 ? 'none' : 'metadata');
    second.metadata();
    await flush();
    expect(second.currentTime).toBe((n - 1) * 5);
    second.currentTime = n * 5;
    deck.select('calm', true);
    expect(first.src).toBe('menu');
    expect(first.preload).toBe('metadata');
    first.metadata();
    await flush();
    expect(first.currentTime).toBe(n * 1.5);
    expect(first.paused).toBe(false);
  }
  deck.select('game', true);
  expect(second.src).toBe('first');
  second.metadata();
  await flush();
  expect(second.currentTime).toBe(15);
  second.finish();
  await flush();
  expect(second.src).toBe('second');
  expect(second.currentTime).toBe(0);
  expect(second.paused).toBe(false);
});

test('rapid cue changes do not replace saved time with zero or seek the wrong source', async () => {
  const { first, second, fader, deck } = setup();
  deck.select('game', true);
  await flush();
  expect(first.src).toBe('/game_a.opus');
  first.currentTime = 11;
  deck.select('calm', true);
  await flush();
  expect(second.src).toBe('/calm_a.opus');
  second.currentTime = 3;

  deck.select('game', true);
  expect(first.src).toBe('/game_a.opus');
  expect(first.preload).toBe('metadata');
  expect(first.paused).toBe(true);
  expect(fader.fades).toHaveLength(2);
  deck.retry();
  expect(first.paused).toBe(true);
  expect(fader.fades).toHaveLength(2);

  deck.select('calm', true);
  expect(first.src).toBe('/calm_a.opus');
  expect(first.preload).toBe('metadata');
  first.metadata();
  await flush();
  expect(first.currentTime).toBe(3);
  expect(first.paused).toBe(false);
  expect(second.paused).toBe(true);

  deck.select('game', true);
  expect(second.src).toBe('/game_a.opus');
  expect(second.preload).toBe('metadata');
  second.metadata();
  await flush();
  expect(second.currentTime).toBe(11);
  expect(second.paused).toBe(false);

  second.seeking = true;
  second.currentTime = 0;
  deck.select('calm', true);
  first.metadata();
  await flush();
  expect(first.currentTime).toBe(3);
  deck.select('game', true);
  second.metadata();
  await flush();
  expect(second.currentTime).toBe(11);
  expect(second.paused).toBe(false);
});

test('a failed restore skips the broken song without seeking its replacement', async () => {
  const { first, second, deck } = setup({
    calm: ['menu', 'prep'],
    game: ['first'],
  });
  deck.select('calm', true);
  await flush();
  first.currentTime = 7;
  deck.select('game', true);
  await flush();
  deck.select('calm', true);
  expect(first.src).toBe('menu');
  first.broken();
  await flush();
  expect(first.src).toBe('prep');
  expect(first.currentTime).toBe(0);
  expect(first.paused).toBe(false);
  expect(second.paused).toBe(true);
  first.metadata();
  await flush();
  expect(first.src).toBe('prep');
  expect(first.currentTime).toBe(0);
});

test('random draws pick different tracks and can reach every track', async () => {
  const tracks = { calm: ['a', 'b', 'c'], game: [] };
  const picked = async (value: number) => {
    const { first, second, deck } = setup(tracks, () => value);
    deck.select('calm', true);
    await flush();
    return active(first, second).src;
  };
  expect(await picked(0)).toBe('a');
  expect(await picked(0.5)).toBe('b');
  expect(await picked(0.99)).toBe('c');
});

test('a shuffle bag plays every track once per cycle and never repeats at the seam', async () => {
  const names = ['a', 'b', 'c', 'd', 'e'];
  const { first, second, deck } = setup({ calm: names, game: [] }, seeded(123));
  const current = () => active(first, second).src;
  deck.select('calm', true);
  await flush();
  const cycle = [current()];
  for (let i = 1; i < names.length; i++) {
    active(first, second).finish();
    await flush();
    cycle.push(current());
  }
  expect([...cycle].sort()).toEqual(names);
  expect(new Set(cycle).size).toBe(names.length);

  const nextCycle = [];
  for (let i = 0; i < names.length; i++) {
    const previous = current();
    if (i === 0) {
      active(first, second).finish();
      await flush();
    } else {
      expect(deck.next()).toBe(true);
      await flush();
    }
    expect(current()).not.toBe(previous);
    nextCycle.push(current());
  }
  expect([...nextCycle].sort()).toEqual(names);
  expect(new Set(nextCycle).size).toBe(names.length);
  expect(nextCycle[0]).not.toBe(cycle.at(-1));
});

test('different random seeds shuffle different first cycles', async () => {
  const names = ['a', 'b', 'c', 'd', 'e'];
  const orders: string[] = [];
  for (const seed of [1, 2, 3, 4, 5]) {
    const { first, second, deck } = setup({ calm: names, game: [] }, seeded(seed));
    deck.select('calm', true);
    await flush();
    const order = [active(first, second).src];
    for (let i = 1; i < names.length; i++) {
      active(first, second).finish();
      await flush();
      order.push(active(first, second).src);
    }
    expect([...order].sort()).toEqual(names);
    orders.push(order.join(','));
  }
  expect(new Set(orders).size).toBeGreaterThan(1);
});

test('a failed first track is skipped while the remaining bag still completes its cycle', async () => {
  const { first, second, deck } = setup({ calm: ['bad', 'a', 'b', 'c'], game: [] }, () => 0);
  const current = () => active(first, second).src;
  deck.select('calm', true);
  await flush();
  expect(current()).toBe('bad');
  active(first, second).broken();
  await flush();
  const played = [current()];
  for (let i = 0; i < 3; i++) {
    active(first, second).finish();
    await flush();
    played.push(current());
  }
  expect(played).toEqual(['a', 'b', 'c', 'a']);
  expect([first, second].flatMap((audio) => audio.plays).filter((src) => src === 'bad')).toHaveLength(1);
});

test('manual next advances only the game bag and cue switching preserves the calm bag and playhead', async () => {
  const { first, second, fader, deck } = setup(
    { calm: ['c1', 'c2', 'c3'], game: ['g1', 'g2', 'g3'] },
    seeded(11),
  );
  const current = () => active(first, second).src;
  deck.select('calm', true);
  await flush();
  const c1 = current();
  expect(deck.next()).toBe(true);
  await flush();
  const c2 = current();
  expect(c2).not.toBe(c1);
  active(first, second).currentTime = 5;

  deck.select('game', true);
  await flush();
  const g1 = current();
  expect(g1.startsWith('g')).toBe(true);
  expect(deck.next()).toBe(true);
  await flush();
  const g2 = current();
  expect(g2).not.toBe(g1);
  expect(g2.startsWith('g')).toBe(true);
  fader.releaseAll();

  deck.select('calm', true);
  const calmDeck = [first, second].find((audio) => audio.src === c2);
  expect(calmDeck).toBeDefined();
  expect(calmDeck?.preload).toBe('metadata');
  calmDeck?.metadata();
  await flush();
  expect(calmDeck?.currentTime).toBe(5);
  expect(calmDeck?.paused).toBe(false);
  expect(deck.next()).toBe(true);
  await flush();
  const c3 = current();
  expect(c3).not.toBe(c1);
  expect(c3).not.toBe(c2);
});

test('natural endings and manual next avoid the track just left when another is playable', async () => {
  const draws = [0.99, 0, 0.99, 0.5, 0, 0.99];
  const { first, second, deck } = setup({ calm: ['a', 'b', 'c'], game: [] }, () => draws.shift() ?? 0);
  const current = () => active(first, second).src;
  deck.select('calm', true);
  await flush();
  expect(current()).toBe('c');
  const seen = new Set([current()]);
  for (let i = 0; i < 12; i++) {
    const previous = current();
    active(first, second).finish();
    await flush();
    expect(current()).not.toBe(previous);
    seen.add(current());
  }
  expect([...seen].sort()).toEqual(['a', 'b', 'c']);

  for (let i = 0; i < 12; i++) {
    const previous = current();
    expect(deck.next()).toBe(true);
    await flush();
    expect(current()).not.toBe(previous);
  }
});

test('a failed track is skipped permanently and never selected again', async () => {
  const draws = [0, 0, 0.99, 0, 0.99, 0];
  const { first, second, deck } = setup(
    { calm: ['bad', 'one', 'two'], game: [] },
    () => draws.shift() ?? 0,
  );
  const current = () => active(first, second).src;
  deck.select('calm', true);
  await flush();
  expect(current()).toBe('bad');
  active(first, second).broken();
  await flush();
  expect(current()).toBe('one');
  for (let i = 0; i < 8; i++) {
    active(first, second).finish();
    await flush();
    expect(current()).not.toBe('bad');
  }
  deck.next();
  await flush();
  expect(current()).not.toBe('bad');
  const plays = [first, second].flatMap((audio) => audio.plays);
  expect(plays.filter((src) => src === 'bad')).toHaveLength(1);
});

test('a two-track calm playlist alternates on natural endings and next', async () => {
  const { first, second, deck } = setup({ calm: ['a', 'b'], game: [] }, () => 0.99);
  const current = () => active(first, second).src;
  deck.select('calm', true);
  await flush();
  expect(current()).toBe('b');
  for (const expected of ['a', 'b', 'a', 'b', 'a']) {
    active(first, second).finish();
    await flush();
    expect(current()).toBe(expected);
  }
  expect(deck.next()).toBe(true);
  await flush();
  expect(current()).toBe('b');
  expect(first.loop).toBe(false);
  expect(second.loop).toBe(false);
});

test('single playable track loops and manual next restarts it', async () => {
  const single = setup({ calm: ['only'], game: [] });
  expect(single.deck.select('calm', true)).toBe(true);
  await flush();
  expect(single.first.src).toBe('only');
  expect(single.first.loop).toBe(true);
  expect(single.deck.next()).toBe(true);
  await flush();
  expect(active(single.first, single.second).src).toBe('only');
  expect(active(single.first, single.second).loop).toBe(true);

  const draws = [0];
  const fallback = setup({ calm: ['bad', 'good'], game: [] }, () => draws.shift() ?? 0);
  fallback.deck.select('calm', true);
  await flush();
  expect(fallback.first.src).toBe('bad');
  fallback.first.broken();
  await flush();
  expect(fallback.first.src).toBe('good');
  expect(fallback.first.loop).toBe(true);
});

test('keeps the game cue through combat pause and the upgrade menu, calm elsewhere', () => {
  expect(musicCue('combat')).toBe('game');
  expect(musicCue('upgrade')).toBe('game');
  expect(musicCue('prep')).toBe('calm');
  expect(musicCue('eviction')).toBe('calm');
  expect(musicCue('defeat')).toBe('calm');
  expect(musicCue('summary')).toBe('calm');
  expect(musicCue(null)).toBe('calm');
});

test('manual skip crossfades to the next track in the shuffled cycle', async () => {
  const { first, second, fader, deck } = setup({ calm: ['a', 'b', 'c'], game: ['g'] }, () => 0, false);
  deck.select('calm', true);
  await flush();
  expect(first.src).toBe('a');
  expect(deck.next()).toBe(true);
  expect(second.src).toBe('b');
  await flush();
  expect(fader.fades).toHaveLength(2);
  expect(fader.fades[1].incoming).toBe(second);
  expect(fader.fades[1].outgoing).toBe(first);
  expect(fader.fades[1].seconds).toBe(CROSSFADE_SECONDS);
  expect(first.paused).toBe(false);
  fader.fades[1].released();
  expect(first.paused).toBe(true);
  expect(deck.next()).toBe(true);
  expect(first.src).toBe('c');
  await flush();
  expect(fader.fades[2].incoming).toBe(first);
  expect(fader.fades[2].outgoing).toBe(second);
  fader.fades[2].released();
  expect(deck.next()).toBe(true);
  expect(second.src).toBe('a');
  await flush();
  expect(fader.fades).toHaveLength(4);
  expect(fader.fades[3].incoming).toBe(second);
  expect(fader.fades[3].outgoing).toBe(first);
  expect(fader.fades[3].seconds).toBe(CROSSFADE_SECONDS);
  fader.fades[3].released();
  expect(active(first, second).src).toBe('a');
  expect(deck.canSkip()).toBe(true);
});

test('manual skip in the game cue picks another game track and leaves calm untouched', async () => {
  const { first, second, fader, deck } = setup(
    { calm: ['calm_a', 'calm_b', 'calm_c'], game: ['game_a', 'game_b', 'game_c'] },
    () => 0,
  );
  const current = () => active(first, second).src;
  deck.select('calm', true);
  await flush();
  expect(current()).toBe('calm_a');
  active(first, second).currentTime = 4;

  deck.select('game', true);
  await flush();
  expect(second.src).toBe('game_a');
  second.currentTime = 3;
  expect(deck.next()).toBe(true);
  await flush();
  expect(current()).toBe('game_b');
  expect(current()).not.toBe('game_a');
  expect(current().startsWith('game_')).toBe(true);
  expect(fader.fades.at(-1)?.seconds).toBe(CROSSFADE_SECONDS);

  fader.releaseAll();
  deck.select('calm', true);
  expect(second.src).toBe('calm_a');
  expect(second.preload).toBe('metadata');
  second.metadata();
  await flush();
  expect(second.currentTime).toBe(4);
  expect(current()).toBe('calm_a');
});

test('skip while the game cue plays advances game tracks without touching the calm queue', async () => {
  const { first, second, fader, deck } = setup(
    { calm: ['menu', 'prep'], game: ['battle', 'boss'] },
    () => 0,
    false,
  );
  deck.select('game', true);
  await flush();
  expect(first.src).toBe('battle');
  expect(deck.next()).toBe(true);
  expect(second.src).toBe('boss');
  await flush();
  fader.fades.at(-1)?.released();
  deck.select('calm', true);
  expect(first.src).toBe('menu');
  await flush();
  fader.fades.at(-1)?.released();
  expect(second.paused).toBe(true);
});

test('next is unavailable with no playlist or only corrupt tracks, and natural endings reuse one deck', async () => {
  const empty = setup({ calm: [], game: [] });
  expect(empty.deck.select('calm', true)).toBe(false);
  expect(empty.deck.hasTracks()).toBe(false);
  expect(empty.deck.canSkip()).toBe(false);
  expect(empty.deck.next()).toBe(false);

  const broken = setup({ calm: ['bad'], game: [] });
  expect(broken.deck.select('calm', true)).toBe(true);
  await flush();
  expect(broken.deck.canSkip()).toBe(true);
  broken.first.broken();
  await flush();
  expect(broken.deck.select('calm', true)).toBe(false);
  expect(broken.deck.canSkip()).toBe(false);
  expect(broken.deck.hasTracks()).toBe(true);
  expect(broken.deck.next()).toBe(false);

  const natural = setup({ calm: ['a', 'b'], game: [] }, () => 0, false);
  natural.deck.select('calm', true);
  await flush();
  expect(natural.first.src).toBe('a');
  expect(natural.second.src).toBe('');
  natural.first.finish();
  await flush();
  expect(natural.first.src).toBe('b');
  expect(natural.second.src).toBe('');
  expect(natural.fader.fades).toHaveLength(2);
  expect(natural.fader.fades[1].incoming).toBe(natural.first);
  expect(natural.fader.fades[1].outgoing).toBeNull();
});
