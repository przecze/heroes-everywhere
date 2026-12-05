// The random map's boats (rmg.ts): one at every zone's shore of the open water, moored next to a tile the zone's
// paths reach, the walk down to it kept. Split from rmg.ts (2026-11-04).
import { Obj } from "./types.ts";
import { Terrain, maskTiles } from "./world.ts";
import { type Grid, type Placed, dist } from "./rmgGrid.ts";
import type { Layout } from "./rmgLayout.ts";
import type { Board } from "./rmgBoard.ts";
import type { Ways } from "./rmgWays.ts";

export function placeBoats(g: Grid, lay: Layout, board: Board, ways: Ways) {
  const { N, NN, T, X, Y, Z, step } = g;
  const { zones, zoneOf, border, wet } = lay;
  const { blocked, keep, homeWay, findTemplate, put } = board;
  const { path } = ways;
  // ---- boats: one at every shore of the lake, moored next to a tile the zone's paths reach.
  const shore = new Map<number, number>();
  const boatOf = new Map<number, Placed>();
  const boat = findTemplate(Obj.BOAT, undefined, Terrain.WATER);
  // Only on the open water: the largest body of water, not a pond the lake's edge cut off.
  const sea = new Set<number>();
  {
    const seen = new Uint8Array(T);
    for (let i = 0; i < NN; i++) {
      if (seen[i] || !wet(zoneOf[i])) continue;
      const body = [i];
      seen[i] = 1;
      for (let q = 0; q < body.length; q++)
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const j = step(body[q], dx, dy);
          if (j >= 0 && !seen[j] && wet(zoneOf[j])) (seen[j] = 1), body.push(j);
        }
      if (body.length > sea.size) (sea.clear(), body.forEach((j) => sea.add(j)));
    }
  }
  for (const zn of zones) {
    if (zn.tier === 3 || !boat) continue;
    const hx = X(zn.hub);
    const hy = Y(zn.hub);
    const coast = zn.tiles
      .filter((i) => !blocked[i] && !border[i])
      .map((i) => ({ i, w: [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => step(i, dx, dy)).find((j) => j >= 0 && sea.has(j) && !blocked[j] && X(j) > 0 && Y(j) > 0 && X(j) < N - 1 && Y(j) < N - 1) }))
      .filter((c): c is { i: number; w: number } => c.w !== undefined)
      .sort((a, b) => dist(X(a.i) - hx, Y(a.i) - hy) - dist(X(b.i) - hx, Y(b.i) - hy));
    const c = coast[0];
    if (!c) continue;
    // (Anchored so the boat itself is on that water: the real boat's anchor is a tile right of it.)
    const v = maskTiles(boat.visitMask, 1)[0] ?? { dx: 0, dy: 0 };
    boatOf.set(zn.id, put(boat, X(c.w) - v.dx, Y(c.w) - v.dy, Z(c.w), {}, 1));
    keep[c.i] = 1;
    shore.set(zn.id, c.i);
    // The walk down to it kept now, with no guard next to it.
    for (const i of path(zn.hub, c.i, zn.id)) (keep[i] = 1), (homeWay[i] = 1);
  }
  return { shore, boatOf, boat, sea };
}
