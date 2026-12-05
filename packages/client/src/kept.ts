// What the page keeps in the browser between visits (localStorage), read and written one way. Storage can be missing
// or full (a private window, the quota): a read then gives the fallback and a write is dropped, and nothing throws.
// Before this some fifty files each wrapped localStorage in their own try / catch, each a little differently.
// (The running game's own save reports its failures to feedback notes: map/storage.ts. A thing told once: once.ts.)

/** The text kept under `key`; null when there is none or no storage. */
export function keptText(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Keeps a text; false when it couldn't be kept. */
export function keepText(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/** The value kept under `key` (as `keep` wrote it); `otherwise` when there is none, it doesn't read, or no storage. */
export function kept<T>(key: string, otherwise: T): T {
  try {
    const text = localStorage.getItem(key);
    return text === null ? otherwise : ((JSON.parse(text) as T | null) ?? otherwise);
  } catch {
    return otherwise;
  }
}

/** Keeps a value (JSON); false when it couldn't be kept. */
export function keep(key: string, value: unknown): boolean {
  return keepText(key, JSON.stringify(value));
}

/** Takes what is kept under `key` away. */
export function forget(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    // (Nothing kept.)
  }
}

/**
 * Whether the browser's storage answers at all (not a private window that refuses it). For the few questions whose
 * answer without storage is not "nothing kept": "was this asked before?" is then yes, so nothing is asked every visit.
 */
export function canKeep(): boolean {
  try {
    localStorage.getItem("heroes.settings");
    return true;
  } catch {
    return false;
  }
}
