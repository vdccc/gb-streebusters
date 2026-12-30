const STORAGE = 'streetbusters.v1';

export function load<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(`${STORAGE}.${key}`);
    return value === null ? fallback : (JSON.parse(value) as T);
  } catch {
    return fallback;
  }
}

export function save(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(`${STORAGE}.${key}`, JSON.stringify(value));
    return true;
  } catch {
    // The shift remains playable when browser storage is disabled.
    return false;
  }
}
