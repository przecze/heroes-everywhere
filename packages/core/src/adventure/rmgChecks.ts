// The random map's last checks (rmg.ts): no walk round a guard out of its zone, and a template's map in one piece.
// Each answers the flaws it found (another attempt does better); what's walled in after all is taken away.
// Split from rmg.ts (2026-11-04).
import type { RandomMapOptions } from "./rmg.ts";
import { Obj } from "./types.ts";
import { Terrain, maskTiles } from "./world.ts";
import { visitableFromTop } from "./movement.ts";
import type { Grid, Placed } from "./rmgGrid.ts";
import type { Layout } from "./rmgLayout.ts";
import type { Board } from "./rmgBoard.ts";
import { BORDER_GUARD, OBSTACLE_IDS } from "./rmgShared.ts";

/** Sealed: a walk from any zone's middle that goes round every monster stays in that zone (10 flaws a leak). */
export function sealedFlaws(g: Grid, lay: Layout, board: Board, openWays: [number, number][]): number {
  const { T, idx, X, Y, inside, step } = g;
  const { tiles, zones, zoneOf, wet } = lay;
  const { placed } = board;
  let flaws = 0;
  // Sealed: a walk from any zone's middle that goes round every monster stays in that zone (a
  // gap in a wall, or a wall opened beside a passage's guard, would let heroes walk past it).
  {
    const open = new Uint8Array(T);
    const guarded = new Uint8Array(T);
    for (let i = 0; i < T; i++) open[i] = tiles[i].terrain !== Terrain.ROCK && tiles[i].terrain !== Terrain.WATER ? 1 : 0;
    for (const p of placed) for (const { dx, dy } of maskTiles(p.template.blockMask, 0)) if (inside(p.x + dx, p.y + dy)) open[idx(p.x + dx, p.y + dy, p.z)] = 0;
    for (const p of placed) {
      // (Not a boat: boarding isn't walking.)
      for (const { dx, dy } of maskTiles(p.template.visitMask, 1)) if (inside(p.x + dx, p.y + dy) && tiles[idx(p.x + dx, p.y + dy, p.z)].terrain !== Terrain.WATER) open[idx(p.x + dx, p.y + dy, p.z)] = 1;
      const monster = p.id === Obj.MONSTER || (p.id >= Obj.RANDOM_MONSTER && p.id <= Obj.RANDOM_MONSTER_L4) || (p.id >= Obj.RANDOM_MONSTER_L5 && p.id <= Obj.RANDOM_MONSTER_L7);
      // (A border guard closes its own tile: the way on is its key.)
      if (p.id === BORDER_GUARD) for (const { dx, dy } of maskTiles(p.template.visitMask, 1)) if (inside(p.x + dx, p.y + dy)) guarded[idx(p.x + dx, p.y + dy, p.z)] = 1;
      // (Round the tile it's fought from: HotA's creatures stand one tile right of their origin.)
      const v = monster ? maskTiles(p.template.visitMask, 1)[0] ?? { dx: 0, dy: 0 } : null;
      const f = v ? idx(p.x + v.dx, p.y + v.dy, p.z) : -1;
      if (monster) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (inside(X(f) + dx, Y(f) + dy)) guarded[idx(X(f) + dx, Y(f) + dy, p.z)] = 1;
    }
    for (const zn of zones) {
      if (zn.tier === 3 || !open[zn.hub] || guarded[zn.hub]) continue;
      const seen = new Uint8Array(T);
      seen[zn.hub] = 1;
      const queue = [zn.hub];
      let leak = -1;
      // (Zones joined by open passages are one walk.)
      const home = new Set([zn.id]);
      for (let grew = true; grew; ) {
        grew = false;
        for (const [a, b] of openWays) if (home.has(a) !== home.has(b)) (home.add(a).add(b), (grew = true));
      }
      for (let q = 0; q < queue.length && leak < 0; q++)
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
          const j = step(queue[q], dx, dy);
          if (j < 0 || seen[j] || !open[j] || guarded[j]) continue;
          seen[j] = 1;
          if (!home.has(zoneOf[j]) && !wet(zoneOf[j])) {
            leak = j;
            break;
          }
          queue.push(j);
        }
      if (leak >= 0) flaws += 10;
    }
  }
  return flaws;
}

/**
 * A template's map in one piece: every zone reached from a start (10 flaws a zone not), and a thing walled in after
 * all taken away (counted in `cutOff`).
 */
export function reachFlaws(o: RandomMapOptions, g: Grid, lay: Layout, board: Board, portals: [Placed, Placed][]): { flaws: number; cutOff: number } {
  const { T, idx, inside, step } = g;
  const { tiles, zones, zoneOf, plan } = lay;
  const { placed, unplace } = board;
  let flaws = 0;
  let cutOff = 0;
  // A template's map in one piece: from a start, past monsters (fighting) and through monoliths and
  // gates, every zone is reached.
  if (plan && zones.length) {
    const open = new Uint8Array(T);
    for (let i = 0; i < T; i++) open[i] = tiles[i].terrain !== Terrain.ROCK && tiles[i].terrain !== Terrain.WATER ? 1 : 0;
    for (const p of placed) for (const { dx, dy } of maskTiles(p.template.blockMask, 0)) if (inside(p.x + dx, p.y + dy)) open[idx(p.x + dx, p.y + dy, p.z)] = 0;
    const jump = new Map<number, number>();
    const entrance = (p: Placed) => {
      const v = maskTiles(p.template.visitMask, 1)[0] ?? { dx: 0, dy: 0 };
      return idx(p.x + v.dx, p.y + v.dy, p.z);
    };
    for (const p of placed) for (const { dx, dy } of maskTiles(p.template.visitMask, 1)) if (inside(p.x + dx, p.y + dy)) open[idx(p.x + dx, p.y + dy, p.z)] = 1;
    for (const [a, b] of portals) if (placed.includes(a) && placed.includes(b)) (jump.set(entrance(a), entrance(b)), jump.set(entrance(b), entrance(a)));
    const start = zones.find((z) => z.player >= 0) ?? zones[0];
    const seen = new Uint8Array(T);
    // (Islands: from every island's middle, each reached by its boat.)
    const queue = o.islands ? zones.filter((z) => z.tier !== 3 && z.hub >= 0).map((z) => z.hub) : [start.hub];
    for (const i of queue) seen[i] = 1;
    // (Most things are entered from the side or below, never stepping down onto them, as the game walks.)
    const noTop = new Uint8Array(T);
    for (const p of placed) if (!visitableFromTop({ type: p.id })) for (const { dx, dy } of maskTiles(p.template.visitMask, 1)) if (inside(p.x + dx, p.y + dy)) noTop[idx(p.x + dx, p.y + dy, p.z)] = 1;
    for (let q = 0; q < queue.length; q++) {
      const there = jump.get(queue[q]);
      if (there !== undefined && !seen[there]) (seen[there] = 1), queue.push(there);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const j = step(queue[q], dx, dy);
        // (A boat on the water is boarded, not walked through.)
        if (j >= 0 && !seen[j] && open[j] && !(dy === 1 && noTop[j])) ((seen[j] = 1), tiles[j].terrain !== Terrain.WATER && queue.push(j));
      }
    }
    // (Islands are reached by boat: the walk is what each island's own boat and shore are for.)
    if (!o.islands) for (const zn of zones) if (zn.tier !== 3 && !zn.tiles.some((i) => seen[i])) flaws += 10;
    // A thing walled in after all (in a zone the walk reaches, no tile of its entrance reached): it goes.
    for (const p of placed.slice()) {
        if (OBSTACLE_IDS.has(p.id) || p.id === Obj.BOAT) continue;
        const visits = maskTiles(p.template.visitMask, 1).filter(({ dx, dy }) => inside(p.x + dx, p.y + dy)).map(({ dx, dy }) => idx(p.x + dx, p.y + dy, p.z));
        const zn = zones[zoneOf[idx(p.x, p.y, p.z)]];
        if (visits.length && !visits.some((i) => seen[i]) && zn && zn.tiles.some((i) => seen[i])) (unplace(p), cutOff++);
      }
  }
  return { flaws, cutOff };
}
