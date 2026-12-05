// The random map's walks inside a zone (rmg.ts): the nearest free tile, every walk from a tile, the way to another,
// a road's way along roads already laid, a shortest path. Split from rmg.ts (2026-11-04).
import type { Grid } from "./rmgGrid.ts";
import type { Layout } from "./rmgLayout.ts";
import type { Board } from "./rmgBoard.ts";

export type Ways = ReturnType<typeof makeWays>;

export function makeWays(g: Grid, lay: Layout, board: Board) {
  const { T, step, shuffle } = g;
  const { zoneOf, border } = lay;
  const { blocked, keep } = board;
  function nearestOfZone(i: number, zoneId: number): number {
    let best = i;
    let bestD = Infinity;
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const j = step(i, dx, dy);
        if (j >= 0 && zoneOf[j] === zoneId && !blocked[j] && (!border[j] || keep[j]) && Math.abs(dx) + Math.abs(dy) < bestD) (bestD = Math.abs(dx) + Math.abs(dy)), (best = j);
      }
    return best;
  }
  /** Every walk from a on free tiles of the zone (and the opened passages): each tile's step back towards a, -1 where none goes. */
  function walkTree(a: number, zoneId: number): Int32Array {
    const prev = new Int32Array(T).fill(-1);
    prev[a] = a;
    const queue = [a];
    for (let q = 0; q < queue.length; q++)
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const j = step(queue[q], dx, dy);
        if (j < 0 || prev[j] >= 0 || blocked[j] || (border[j] && !keep[j]) || (zoneOf[j] !== zoneId && !keep[j])) continue;
        prev[j] = queue[q];
        queue.push(j);
      }
    return prev;
  }
  /** The walk from a to b in a walkTree (b itself may be blocked: the walk ends beside it), [] when there's none. */
  function wayIn(prev: Int32Array, a: number, b: number): number[] {
    let end = b;
    if (prev[b] < 0) {
      if (!blocked[b]) return [];
      end = -1;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const j = step(b, dx, dy);
        if (j >= 0 && prev[j] >= 0) {
          end = j;
          break;
        }
      }
      if (end < 0) return [];
    }
    const out: number[] = end === b ? [] : [b];
    for (let i = end; i !== a; i = prev[i]) out.push(i);
    out.push(a);
    return out;
  }
  /**
   * A walk for a road from a to b, as path() goes, but along roads already laid where it can and
   * straight rather than diagonal: the ways out of a zone share their road as the original's do,
   * instead of running side by side.
   */
  function roadWay(a: number, b: number, zoneId: number, laid: Uint8Array): number[] {
    const cost = new Float64Array(T).fill(Infinity);
    const prev = new Int32Array(T).fill(-1);
    cost[a] = 0;
    prev[a] = a;
    const heap: number[] = [a];
    const less = (p: number, q: number) => cost[heap[p]] < cost[heap[q]];
    const swap = (p: number, q: number) => ([heap[p], heap[q]] = [heap[q], heap[p]]);
    while (heap.length) {
      const i = heap[0];
      const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        for (let k = 0; ; ) {
          const l = 2 * k + 1;
          const m = l + 1 < heap.length && less(l + 1, l) ? l + 1 : l;
          if (l >= heap.length || !less(m, k)) break;
          swap(k, m);
          k = m;
        }
      }
      if (i === b) break;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const j = step(i, dx, dy);
        if (j < 0 || (blocked[j] && j !== b) || (border[j] && !keep[j]) || (zoneOf[j] !== zoneId && !keep[j])) continue;
        const c = cost[i] + (laid[j] ? 0.3 : 1) * (dx && dy ? 1.5 : 1);
        if (c >= cost[j]) continue;
        cost[j] = c;
        prev[j] = i;
        heap.push(j);
        for (let k = heap.length - 1; k > 0 && less(k, (k - 1) >> 1); k = (k - 1) >> 1) swap(k, (k - 1) >> 1);
      }
    }
    if (prev[b] < 0) return [];
    const out: number[] = [];
    for (let i = b; i !== a; i = prev[i]) out.push(i);
    out.push(a);
    return out;
  }
  /** Shortest walk from a to b on free tiles of the zone (and the opened passages), as tiles. */
  function path(a: number, b: number, zoneId: number): number[] {
    const prev = new Int32Array(T).fill(-1);
    prev[a] = a;
    const queue = [a];
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q];
      if (i === b) break;
      for (const [dx, dy] of shuffle([[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]])) {
        const j = step(i, dx, dy);
        if (j < 0 || prev[j] >= 0 || (blocked[j] && j !== b) || (border[j] && !keep[j]) || (zoneOf[j] !== zoneId && !keep[j])) continue;
        prev[j] = i;
        queue.push(j);
      }
    }
    if (prev[b] < 0) return [];
    const out: number[] = [];
    for (let i = b; i !== a; i = prev[i]) out.push(i);
    out.push(a);
    return out;
  }
  return { nearestOfZone, walkTree, wayIn, roadWay, path };
}
