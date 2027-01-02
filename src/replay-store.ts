import type { NozzleId } from './nozzles';
import {
  makeReplayId,
  parseReplay,
  serializeReplay,
  validateReplayObject,
  type ReplayFile,
  type ReplayOutcome,
  type RunStart,
} from './replay';

const STORAGE_PREFIX = 'streetbusters.replays.v1';
const IDB_NAME = 'streetbusters.replays';
const IDB_VERSION = 1;
const META_STORE = 'meta';
const DATA_STORE = 'data';

export interface StoredReplayMeta {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  size: number;
  mode: 'normal' | 'short';
  short: boolean;
  route: number;
  start: RunStart;
  seed: number;
  variationSeed: number;
  wave: number;
  wavesCompleted: number;
  outcome: ReplayOutcome;
  complete: boolean;
  score: number;
  ticks: number;
  elapsed: number;
  kills: number;
  slots: [NozzleId, NozzleId];
  active: 0 | 1;
}

export class ReplayStoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReplayStoreError';
  }
}

export interface ReplayBackend {
  readonly kind: 'indexeddb' | 'localStorage' | 'memory';
  list(): Promise<StoredReplayMeta[]>;
  load(id: string): Promise<string | null>;
  put(meta: StoredReplayMeta, data: string): Promise<void>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const encoder = new TextEncoder();
const bytes = (text: string) => encoder.encode(text).length;
const copyMeta = (meta: StoredReplayMeta): StoredReplayMeta => structuredClone(meta);

/** In-memory backend used for tests and as the last-resort fallback. */
export class MemoryBackend implements ReplayBackend {
  readonly kind = 'memory' as const;
  private readonly metas = new Map<string, StoredReplayMeta>();
  private readonly data = new Map<string, string>();

  async list() {
    return [...this.metas.values()].map(copyMeta);
  }
  async load(id: string) {
    return this.data.get(id) ?? null;
  }
  async put(meta: StoredReplayMeta, value: string) {
    this.metas.set(meta.id, copyMeta(meta));
    this.data.set(meta.id, value);
  }
  async remove(id: string) {
    this.metas.delete(id);
    this.data.delete(id);
  }
  async clear() {
    this.metas.clear();
    this.data.clear();
  }
}

/** localStorage fallback with a compact metadata index and one payload key per replay. */
export class LocalBackend implements ReplayBackend {
  readonly kind = 'localStorage' as const;
  private readonly indexKey = `${STORAGE_PREFIX}.index`;

  constructor(private readonly storage: StorageLike) {}

  private itemKey(id: string) {
    return `${STORAGE_PREFIX}.item.${encodeURIComponent(id)}`;
  }

  private readIndex(): StoredReplayMeta[] {
    try {
      const raw = this.storage.getItem(this.indexKey);
      if (!raw) return [];
      const value = JSON.parse(raw) as unknown;
      if (!Array.isArray(value)) return [];
      return value.filter(
        (item): item is StoredReplayMeta =>
          !!item && typeof item === 'object' && typeof (item as StoredReplayMeta).id === 'string',
      );
    } catch {
      return [];
    }
  }

  private writeIndex(items: StoredReplayMeta[]) {
    this.storage.setItem(this.indexKey, JSON.stringify(items));
  }

  async list() {
    return this.readIndex().map(copyMeta);
  }
  async load(id: string) {
    return this.storage.getItem(this.itemKey(id));
  }
  async put(meta: StoredReplayMeta, data: string) {
    const key = this.itemKey(meta.id);
    this.storage.setItem(key, data);
    try {
      const next = this.readIndex().filter((item) => item.id !== meta.id);
      next.push(copyMeta(meta));
      this.writeIndex(next);
    } catch (error) {
      try {
        this.storage.removeItem(key);
      } catch {
        // The original quota error is more useful than a failed rollback.
      }
      throw error;
    }
  }
  async remove(id: string) {
    this.storage.removeItem(this.itemKey(id));
    this.writeIndex(this.readIndex().filter((item) => item.id !== id));
  }
  async clear() {
    for (const item of this.readIndex()) this.storage.removeItem(this.itemKey(item.id));
    this.storage.removeItem(this.indexKey);
  }
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

/** IndexedDB backend keeps metadata and payloads in separate stores for fast listing. */
export class IdbBackend implements ReplayBackend {
  readonly kind = 'indexeddb' as const;
  private dbPromise?: Promise<IDBDatabase>;

  private open() {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB is unavailable'));
        return;
      }
      let req: IDBOpenDBRequest;
      try {
        req = indexedDB.open(IDB_NAME, IDB_VERSION);
      } catch (error) {
        reject(error);
        return;
      }
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(META_STORE))
          db.createObjectStore(META_STORE, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(DATA_STORE))
          db.createObjectStore(DATA_STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('Could not open replay database'));
      req.onblocked = () => reject(new Error('Replay database is blocked'));
    });
    return this.dbPromise;
  }

  async ready() {
    await this.open();
  }

  private async tx(stores: string[], mode: IDBTransactionMode) {
    const db = await this.open();
    return db.transaction(stores, mode);
  }

  async list() {
    const tx = await this.tx([META_STORE], 'readonly');
    const items = await request(tx.objectStore(META_STORE).getAll() as IDBRequest<StoredReplayMeta[]>);
    return items.map(copyMeta);
  }
  async load(id: string) {
    const tx = await this.tx([DATA_STORE], 'readonly');
    const item = await request(
      tx.objectStore(DATA_STORE).get(id) as IDBRequest<{ data?: string } | undefined>,
    );
    return item && typeof item.data === 'string' ? item.data : null;
  }
  async put(meta: StoredReplayMeta, data: string) {
    const tx = await this.tx([META_STORE, DATA_STORE], 'readwrite');
    const finished = done(tx);
    tx.objectStore(META_STORE).put(copyMeta(meta));
    tx.objectStore(DATA_STORE).put({ id: meta.id, data });
    await finished;
  }
  async remove(id: string) {
    const tx = await this.tx([META_STORE, DATA_STORE], 'readwrite');
    const finished = done(tx);
    tx.objectStore(META_STORE).delete(id);
    tx.objectStore(DATA_STORE).delete(id);
    await finished;
  }
  async clear() {
    const tx = await this.tx([META_STORE, DATA_STORE], 'readwrite');
    const finished = done(tx);
    tx.objectStore(META_STORE).clear();
    tx.objectStore(DATA_STORE).clear();
    await finished;
  }
}

export interface ReplayStoreLimits {
  count: number;
  totalBytes: number;
}
export const DEFAULT_REPLAY_LIMITS: ReplayStoreLimits = {
  count: 12,
  totalBytes: 8 * 1024 * 1024,
};
export const LOCAL_REPLAY_LIMITS: ReplayStoreLimits = {
  count: 12,
  totalBytes: 3 * 1024 * 1024,
};
export const IDB_REPLAY_LIMITS: ReplayStoreLimits = {
  count: 12,
  totalBytes: 32 * 1024 * 1024,
};

function storedMeta(file: ReplayFile, id: string, updatedAt: string, size: number): StoredReplayMeta {
  return {
    id,
    name: file.meta.name,
    createdAt: file.meta.createdAt,
    updatedAt,
    size,
    mode: file.setup.short ? 'short' : 'normal',
    short: file.setup.short,
    route: file.setup.route,
    start: file.setup.start,
    seed: file.setup.seed,
    variationSeed: file.setup.variationSeed,
    wave: file.summary.wave,
    wavesCompleted: file.summary.wavesCompleted,
    outcome: file.summary.outcome,
    complete: file.summary.complete,
    score: file.summary.score.total,
    ticks: file.summary.tick,
    elapsed: file.summary.elapsed,
    kills: file.summary.kills,
    slots: [file.setup.pair.slots[0], file.setup.pair.slots[1]],
    active: file.setup.pair.active,
  };
}

const oldestFirst = (a: StoredReplayMeta, b: StoredReplayMeta) =>
  a.updatedAt.localeCompare(b.updatedAt) ||
  a.createdAt.localeCompare(b.createdAt) ||
  a.id.localeCompare(b.id);

export interface SaveReplayOptions {
  id?: string;
  keepId?: string;
  updatedAt?: string;
}

/** Bounded replay library with oldest-first eviction and quota retries. */
export class ReplayStore {
  constructor(
    readonly backend: ReplayBackend,
    readonly limits: ReplayStoreLimits = DEFAULT_REPLAY_LIMITS,
  ) {}

  async list(): Promise<StoredReplayMeta[]> {
    const items = await this.backend.list();
    return items
      .map(copyMeta)
      .sort(
        (a, b) =>
          b.updatedAt.localeCompare(a.updatedAt) ||
          b.createdAt.localeCompare(a.createdAt) ||
          a.id.localeCompare(b.id),
      );
  }

  async save(file: ReplayFile, options: SaveReplayOptions = {}): Promise<StoredReplayMeta> {
    const id = options.id ?? file.meta.id ?? makeReplayId();
    const normalized: ReplayFile = {
      ...file,
      meta: { ...file.meta, id, source: 'streetbusters' },
    };
    validateReplayObject(normalized);
    const data = serializeReplay(normalized);
    const meta = storedMeta(normalized, id, options.updatedAt ?? new Date().toISOString(), bytes(data));
    const keepId = options.keepId ?? id;
    const records = (await this.list()).filter((item) => item.id !== id);
    records.push(meta);
    const removed = new Set<string>();
    const evict = (keep: string) => {
      let active = records.filter((item) => !removed.has(item.id));
      let total = active.reduce((sum, item) => sum + item.size, 0);
      const candidates = active.filter((item) => item.id !== keep).sort(oldestFirst);
      for (const candidate of candidates) {
        if (active.length <= this.limits.count && total <= this.limits.totalBytes) break;
        removed.add(candidate.id);
        active = active.filter((item) => item.id !== candidate.id);
        total -= candidate.size;
      }
    };
    evict(keepId);
    for (const victim of removed) {
      try {
        await this.backend.remove(victim);
      } catch {
        // A failed cleanup should not prevent saving the current run.
      }
    }

    let attempts = 0;
    for (;;) {
      try {
        await this.backend.put(meta, data);
        return meta;
      } catch (error) {
        const candidates = records
          .filter((item) => item.id !== keepId && item.id !== id && !removed.has(item.id))
          .sort(oldestFirst);
        const victim = candidates[0];
        if (!victim || attempts >= this.limits.count + 2) {
          const reason = error instanceof Error ? error.message : String(error);
          throw new ReplayStoreError(`Could not save replay: ${reason}`);
        }
        attempts++;
        removed.add(victim.id);
        try {
          await this.backend.remove(victim.id);
        } catch {
          // Keep trying to make room; the put error below reports the real failure.
        }
      }
    }
  }

  async load(id: string): Promise<ReplayFile | null> {
    const text = await this.backend.load(id);
    if (text === null) return null;
    return parseReplay(text);
  }

  async delete(id: string) {
    await this.backend.remove(id);
  }

  async clear() {
    await this.backend.clear();
  }
}

function localStorageAvailable() {
  try {
    return typeof globalThis.localStorage !== 'undefined' && !!globalThis.localStorage;
  } catch {
    return false;
  }
}

export async function openReplayStore(): Promise<ReplayStore> {
  if (typeof indexedDB !== 'undefined') {
    try {
      const backend = new IdbBackend();
      await backend.ready();
      return new ReplayStore(backend, IDB_REPLAY_LIMITS);
    } catch {
      // Fall through to localStorage or memory when IndexedDB is blocked.
    }
  }
  if (localStorageAvailable()) {
    try {
      return new ReplayStore(new LocalBackend(globalThis.localStorage), LOCAL_REPLAY_LIMITS);
    } catch {
      // Fall through to memory when storage access throws.
    }
  }
  return new ReplayStore(new MemoryBackend(), DEFAULT_REPLAY_LIMITS);
}

/** Sequential operations share one store instance; writes never race each other. */
export class ReplayVault {
  private storePromise?: Promise<ReplayStore>;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(private readonly factory: () => Promise<ReplayStore> = openReplayStore) {}

  private store() {
    return (this.storePromise ??= this.factory());
  }

  private run<T>(task: (store: ReplayStore) => Promise<T>): Promise<T> {
    const next = this.chain.then(async () => task(await this.store()));
    this.chain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  list() {
    return this.run((store) => store.list());
  }
  save(file: ReplayFile, options?: SaveReplayOptions) {
    return this.run((store) => store.save(file, options));
  }
  load(id: string) {
    return this.run((store) => store.load(id));
  }
  delete(id: string) {
    return this.run((store) => store.delete(id));
  }
  clear() {
    return this.run((store) => store.clear());
  }
}
