// The random map's obstacles (rmg.ts): the walls between the zones covered first (sealed; rock where nothing fits,
// grown to two tiles where one can't be drawn), then clumps inside the zones. Split from rmg.ts (2026-11-04).
import type { ObjectTemplate } from "@heroes/formats";
import { random } from "../rng.ts";
import type { GameData } from "./create.ts";
import { Terrain, maskTiles } from "./world.ts";
import { drawableTile } from "./terrainTiles.ts";
import type { Grid } from "./rmgGrid.ts";
import type { Layout } from "./rmgLayout.ts";
import type { Board } from "./rmgBoard.ts";
import { OBSTACLE_IDS } from "./rmgShared.ts";

export function placeObstacles(data: GameData, g: Grid, lay: Layout, board: Board) {
  const { rng, N, T, idx, X, Y, Z, inside, step, shuffle } = g;
  const { tiles, zones, border } = lay;
  const { blocked, keep, entry, put } = board;
  // ---- obstacles: the borders first (sealed), then clumps inside the zones. Underground, the
  // walls are rock, as in the original's caves.
  const obstacles = data.templates.filter((t) => OBSTACLE_IDS.has(t.id) && t.visitMask.every((b) => !b) && maskTiles(t.blockMask, 0).length > 0);
  // (Each terrain's own, as its editor menu lists them; the ones allowed anywhere only where a terrain has none.)
  const obstacleFor = (terrain: number) => {
    const own = obstacles.filter((t) => (t.menuMask ?? t.terrainMask) & (1 << terrain));
    return own.length ? own : obstacles.filter((t) => t.terrainMask & (1 << terrain));
  };
  const fitsObstacle = (t: ObjectTemplate, x: number, y: number, z: number, onBorder: boolean) => {
    for (const { dx, dy } of maskTiles(t.blockMask, 0)) {
      if (!inside(x + dx, y + dy)) return false;
      const i = idx(x + dx, y + dy, z);
      if (blocked[i] || keep[i] || (onBorder ? !border[i] : border[i] || entry[i])) return false;
    }
    return true;
  };
  const size = new Map(obstacles.map((t) => [t, maskTiles(t.blockMask, 0).length]));
  const cover = (i: number, onBorder: boolean, big = false, least = 0) => {
    // (Inside the zones the big ones first, as the original fills its land: mountains and woods, few pebbles.)
    const pool = shuffle(obstacleFor(tiles[i].terrain).filter((t) => size.get(t)! >= least));
    if (big) {
      const key = new Map(pool.map((t) => [t, size.get(t)! * (0.5 + random(rng))]));
      pool.sort((p, q) => key.get(q)! - key.get(p)!);
    }
    for (const t of pool) {
      // Try anchors so that one of its blocked tiles lands on i.
      for (const { dx, dy } of shuffle(maskTiles(t.blockMask, 0))) {
        if (fitsObstacle(t, X(i) - dx, Y(i) - dy, Z(i), onBorder)) return put(t, X(i) - dx, Y(i) - dy, Z(i), {}, 0);
      }
    }
    return null;
  };
  for (const i of shuffle(Array.from({ length: T }, (_, i) => i).filter((i) => border[i] && Z(i) === 0))) if (!blocked[i] && !keep[i]) cover(i, true);
  // What no obstacle could fill (and every wall underground): rock, so the borders stay closed.
  for (let i = 0; i < T; i++) if (border[i] && !blocked[i] && !keep[i]) tiles[i].terrain = Terrain.ROCK;
  // A wall of rock one tile thin can't be drawn (the original's rock pictures need two): it grows into a
  // free neighbour (the original's editor never draws one either).
  {
    const grid = { size: N, terrain: (i: number) => tiles[i].terrain };
    const free = (j: number) => j >= 0 && !blocked[j] && !keep[j] && !entry[j] && tiles[j].terrain !== Terrain.ROCK && tiles[j].terrain !== Terrain.WATER;
    for (let pass = 0; pass < 6; pass++) {
      let grown = false;
      for (let i = 0; i < T; i++) {
        if (tiles[i].terrain !== Terrain.ROCK || drawableTile(grid, X(i), Y(i), Z(i))) continue;
        let best = -1;
        let bestBad = Infinity;
        for (const [dx, dy] of [[0, -1], [-1, 0], [0, 1], [1, 0], [-1, -1], [-1, 1], [1, 1], [1, -1]]) {
          const j = step(i, dx, dy);
          if (!free(j)) continue;
          const was = tiles[j].terrain;
          tiles[j].terrain = Terrain.ROCK;
          let bad = drawableTile(grid, X(i), Y(i), Z(i)) ? 0 : 10;
          for (let ey = -1; ey <= 1; ey++)
            for (let ex = -1; ex <= 1; ex++) {
              const k = step(j, ex, ey);
              if (k >= 0 && k !== i && !drawableTile(grid, X(k), Y(k), Z(k))) bad++;
            }
          tiles[j].terrain = was;
          if (bad < bestBad) (bestBad = bad), (best = j);
        }
        if (best < 0) continue;
        tiles[best].terrain = Terrain.ROCK;
        border[best] = 1;
        grown = true;
      }
      if (!grown) break;
    }
  }
  // (A template's zone filled as the original's: every tile not on a walk or by an object, half the land as in its maps.)
  // (A template's zone: the mountains and woods over all of it first, then the smaller ones between, as VCMI fills its zones.)
  for (const zn of zones)
    if (zn.tier !== 3)
      for (const least of zn.spec ? [8, 4, 0] : [0])
        for (const i of shuffle(zn.tiles.slice())) if (!blocked[i] && !keep[i] && !entry[i] && !border[i] && (zn.spec || random(rng) < 0.18)) cover(i, false, !!zn.spec, least);
}
