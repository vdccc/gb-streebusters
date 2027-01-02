import { describe, expect, test } from 'bun:test';
import { Game, STEP } from './game';
import { ReplayRecorder, type ReplayFile } from './replay';
import {
  LocalBackend,
  MemoryBackend,
  ReplayStore,
  ReplayStoreError,
  ReplayVault,
  type StorageLike,
  type StoredReplayMeta,
} from './replay-store';
import type { NozzlePair } from './nozzle-pair';

const pair: NozzlePair = { slots: ['narrow', 'wide'], mutators: ['standard', 'standard'], active: 0 };
const idle = {
  x: 0,
  z: 0,
  aim: { x: 0.5, z: -6 },
  spray: false,
  refill: false,
  burst: false,
  pulse: false,
  glide: false,
  dash: false,
};

function fileFor(name: string, steps = 2, seed = 0x12345678, route = 2, id = name): ReplayFile {
  const game = new Game(true, seed, false, route, 'campaign', { variationSeed: 77 });
  game.equip(pair);
  const recorder = new ReplayRecorder(game, pair, {
    id,
    name,
    createdAt: '2027-01-02T12:00:00.000Z',
  });
  for (let i = 0; i < steps; i++) {
    recorder.beforeStep(idle);
    game.step(STEP, idle);
    recorder.afterStep(game);
  }
  return recorder.toFile(game);
}

class FakeStorage implements StorageLike {
  map = new Map<string, string>();
  failSet?: (key: string, value: string) => Error | undefined;
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    const error = this.failSet?.(key, value);
    if (error) throw error;
    this.map.set(key, value);
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
}

class QuotaBackend extends MemoryBackend {
  constructor(private readonly cap: number) {
    super();
  }
  override async put(meta: StoredReplayMeta, data: string) {
    const current = await this.list();
    const used = current.filter((item) => item.id !== meta.id).reduce((sum, item) => sum + item.size, 0);
    const nextBytes = new TextEncoder().encode(data).length;
    if (used + nextBytes > this.cap) throw new Error('QuotaExceededError');
    return super.put(meta, data);
  }
}

describe('replay store', () => {
  test('saves metadata and payload, lists newest first and loads validated replays', async () => {
    const backend = new MemoryBackend();
    const store = new ReplayStore(backend);
    const a = fileFor('Alpha', 3, 1, 2, 'a');
    const b = fileFor('Beta', 6, 2, 4, 'b');
    const metaA = await store.save(a, { updatedAt: '2027-01-02T12:01:00.000Z' });
    const metaB = await store.save(b, { updatedAt: '2027-01-02T12:02:00.000Z' });
    const list = await store.list();
    expect(list.map((item) => item.id)).toEqual(['b', 'a']);
    expect(metaA).toMatchObject({
      id: 'a',
      name: 'Alpha',
      mode: 'short',
      short: true,
      route: 2,
      seed: 1,
      wave: 1,
      outcome: 'incomplete',
      complete: false,
      ticks: 3,
      slots: ['narrow', 'wide'],
      active: 0,
    });
    expect(metaA.size).toBeGreaterThan(200);
    expect(metaA.size).toBe(
      new TextEncoder().encode(JSON.stringify({ ...a, meta: { ...a.meta, id: 'a' } })).length,
    );
    const loaded = await store.load('b');
    expect(loaded).not.toBeNull();
    expect(loaded!.summary).toEqual({ ...b.summary, digest: loaded!.summary.digest });
    expect(loaded!.inputs).toHaveLength(6);
    expect((await backend.list()).map((item) => item.id).sort()).toEqual(['a', 'b']);
    expect(metaB.ticks).toBe(6);
  });

  test('delete and clear remove payloads and metadata', async () => {
    const backend = new MemoryBackend();
    const store = new ReplayStore(backend);
    await store.save(fileFor('A', 2, 1, 1, 'a'));
    await store.save(fileFor('B', 2, 2, 2, 'b'));
    await store.delete('a');
    expect((await store.list()).map((item) => item.id)).toEqual(['b']);
    expect(await store.load('a')).toBeNull();
    await store.clear();
    expect(await store.list()).toEqual([]);
    expect(await store.load('b')).toBeNull();
  });

  test('evicts the oldest replays past the count limit while protecting the current save', async () => {
    const backend = new MemoryBackend();
    const store = new ReplayStore(backend, { count: 2, totalBytes: 1024 * 1024 });
    await store.save(fileFor('A', 2, 1, 1, 'a'), { updatedAt: '2027-01-02T12:00:01.000Z' });
    await store.save(fileFor('B', 2, 2, 2, 'b'), { updatedAt: '2027-01-02T12:00:02.000Z' });
    await store.save(fileFor('C', 2, 3, 3, 'c'), { updatedAt: '2027-01-02T12:00:03.000Z' });
    expect((await store.list()).map((item) => item.id)).toEqual(['c', 'b']);
    expect(await backend.load('a')).toBeNull();
    // Keeping an older replay forces eviction of a newer one instead.
    await store.save(fileFor('A', 2, 1, 1, 'a'), {
      updatedAt: '2027-01-02T12:00:04.000Z',
      keepId: 'a',
    });
    expect((await store.list()).map((item) => item.id)).toEqual(['a', 'c']);
    expect(await backend.load('b')).toBeNull();
  });

  test('evicts by total bytes but always retains the current replay', async () => {
    const backend = new MemoryBackend();
    const probe = new ReplayStore(backend);
    const small = fileFor('Small', 2, 1, 1, 'small');
    const meta = await probe.save(small, { updatedAt: '2027-01-01T00:00:00.000Z' });
    await probe.delete('small');
    const store = new ReplayStore(backend, { count: 12, totalBytes: meta.size + 10 });
    await store.save(small, { updatedAt: '2027-01-02T00:00:00.000Z' });
    const larger = fileFor('Larger', 30, 2, 2, 'larger');
    const saved = await store.save(larger, { updatedAt: '2027-01-02T00:00:01.000Z' });
    expect(saved.size).toBeGreaterThan(meta.size + 10);
    expect((await store.list()).map((item) => item.id)).toEqual(['larger']);
    expect(await backend.load('small')).toBeNull();
    expect(await backend.load('larger')).not.toBeNull();
  });

  test('retries after quota errors by evicting older non-current replays', async () => {
    const first = fileFor('First', 3, 1, 1, 'first');
    const probe = new ReplayStore(new MemoryBackend());
    const size = (await probe.save(first)).size;
    const backend = new QuotaBackend(size + 50);
    const store = new ReplayStore(backend, { count: 12, totalBytes: 1024 * 1024 });
    await store.save(first, { updatedAt: '2027-01-02T00:00:00.000Z' });
    const second = fileFor('Second', 3, 2, 2, 'second');
    const meta = await store.save(second, { updatedAt: '2027-01-02T00:00:01.000Z' });
    expect(meta.id).toBe('second');
    expect((await store.list()).map((item) => item.id)).toEqual(['second']);
    expect(await backend.load('first')).toBeNull();
  });

  test('reports a storage error when quota cannot be satisfied even after eviction', async () => {
    const backend = new QuotaBackend(10);
    const store = new ReplayStore(backend, { count: 12, totalBytes: 1024 * 1024 });
    await expect(store.save(fileFor('Too big', 2, 1, 1, 'big'))).rejects.toBeInstanceOf(
      ReplayStoreError,
    );
    expect(await store.list()).toEqual([]);
  });

  test('rejects corrupt files before writing to the backend', async () => {
    const backend = new MemoryBackend();
    const store = new ReplayStore(backend);
    const bad = structuredClone(fileFor('Bad', 2, 1, 1, 'bad'));
    (bad as { version: number }).version = 99;
    await expect(store.save(bad)).rejects.toThrow();
    expect(await backend.list()).toEqual([]);
  });

  test('localStorage fallback persists, rolls back partial writes and clear empties everything', async () => {
    const storage = new FakeStorage();
    const backend = new LocalBackend(storage);
    const store = new ReplayStore(backend, { count: 12, totalBytes: 1024 * 1024 });
    const file = fileFor('Local one', 4, 5, 6, 'local-1');
    const meta = await store.save(file, { updatedAt: '2027-01-02T00:00:00.000Z' });
    const reloaded = new ReplayStore(new LocalBackend(storage), { count: 12, totalBytes: 1024 * 1024 });
    expect(await reloaded.list()).toEqual([meta]);
    expect((await reloaded.load('local-1'))?.inputs).toHaveLength(4);

    storage.failSet = (key) => (key.endsWith('.index') ? new Error('QuotaExceededError') : undefined);
    await expect(reloaded.save(fileFor('Local two', 4, 6, 5, 'local-2'))).rejects.toThrow(
      ReplayStoreError,
    );
    expect([...storage.map.keys()].some((key) => key.includes('local-2'))).toBe(false);
    expect((await reloaded.list()).map((item) => item.id)).toEqual(['local-1']);
    storage.failSet = undefined;

    await reloaded.clear();
    expect(await reloaded.list()).toEqual([]);
    expect(storage.map.size).toBe(0);
  });

  test('ReplayVault serializes concurrent save and list operations', async () => {
    const backend = new MemoryBackend();
    const vault = new ReplayVault(
      async () => new ReplayStore(backend, { count: 12, totalBytes: 1024 * 1024 }),
    );
    const a = fileFor('Vault A', 2, 1, 1, 'va');
    const b = fileFor('Vault B', 2, 2, 2, 'vb');
    await Promise.all([
      vault.save(a, { updatedAt: '2027-01-02T00:00:00.000Z' }),
      vault.save(b, { updatedAt: '2027-01-02T00:00:01.000Z' }),
    ]);
    const list = await vault.list();
    expect(list.map((item) => item.id).sort()).toEqual(['va', 'vb']);
    expect((await vault.load('va'))?.meta.name).toBe('Vault A');
    await vault.delete('va');
    expect((await vault.list()).map((item) => item.id)).toEqual(['vb']);
    await vault.clear();
    expect(await vault.list()).toEqual([]);
  });
});
