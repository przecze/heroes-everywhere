// A deep copy of the game's plain data (what a save holds: objects, arrays, numbers, strings), several times faster
// than structuredClone, which the computer's turns spent a third of their time in (the fair view made afresh after
// every move, playerView.ts viewFor). The state is JSON (saves, the wire), so it shares no object between two places
// and a copy may make two of each. Anything not plain (a typed array, a Map) is left to structuredClone.

/** A deep copy of plain data. */
export function plainCopy<T>(v: T): T {
  return copy(v) as T;
}

function copy(v: unknown): unknown {
  if (typeof v !== "object" || v === null) return v;
  if (Array.isArray(v)) {
    const a = new Array(v.length);
    for (let i = 0; i < v.length; i++) if (i in v) a[i] = copy(v[i]);
    return a;
  }
  if (Object.getPrototypeOf(v) !== Object.prototype) return structuredClone(v);
  const o: Record<string, unknown> = {};
  for (const k in v) o[k] = copy((v as Record<string, unknown>)[k]);
  return o;
}
