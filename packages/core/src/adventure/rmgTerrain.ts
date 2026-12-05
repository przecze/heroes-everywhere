// The random map's roads and terrain pictures (rmg.ts, after everything is placed): the roads and their pieces (the look
// learnt from the player's maps, learnTerrainLook); land tiles the tile set can't draw changed until it can, one-tile
// spits grown into the water, then each tile's picture as the original editor draws its neighbourhood
// (terrainTiles.ts). Split from rmg.ts (2026-11-04).
import type { H3Map } from "@heroes/formats";
import { random, randInt } from "../rng.ts";
import { Terrain, maskTiles } from "./world.ts";
import { drawableTile, terrainView } from "./terrainTiles.ts";
import type { Grid, Zone } from "./rmgGrid.ts";
import { Obj } from "./types.ts";
import type { Layout } from "./rmgLayout.ts";
import type { Board } from "./rmgBoard.ts";
import type { TerrainLook } from "./rmg.ts";

/**
 * Roads: through each passage too, into the towns' gates, side by side where a walk steps diagonally; then each road
 * tile's piece (the look learnt from real maps). `road` holds each tile's road kind as laid (0: none).
 */
export function drawRoads(g: Grid, lay: Layout, board: Board, road: Uint8Array, roadless: Set<[Zone, Zone, number]>, links: [Zone, Zone, number][], roadKind: (k: number) => number, look?: TerrainLook) {
  const { rng, T, idx, inside, step } = g;
  const { tiles } = lay;
  const { placed, blocked, front } = board;
  // ---- roads: through each passage too, then their pieces.
  for (const link of links)
    for (const [dx, dy] of roadless.has(link) ? [] : [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const m = link[2];
      const j = step(m, dx, dy);
      if (j >= 0 && !blocked[j] && !road[j]) road[j] = 2;
    }
  // Into the towns' gates, as the original's roads go.
  for (const p of placed) {
    if (p.id !== Obj.TOWN) continue;
    const f = front(p);
    const v = maskTiles(p.template.visitMask, 1)[0];
    if (road[f] && v && inside(p.x + v.dx, p.y + v.dy)) road[idx(p.x + v.dx, p.y + v.dy, p.z)] = road[f];
  }
  // Roads join side by side, as the original's pieces are drawn: a diagonal step gets a corner tile
  // (else each tile shows as a road's end).
  for (let i = 0; i < T; i++) {
    if (!road[i]) continue;
    for (const dx of [-1, 1]) {
      const j = step(i, dx, 1);
      if (j < 0 || !road[j]) continue;
      const a = step(i, dx, 0);
      const b = step(i, 0, 1);
      if (road[a] || road[b]) continue;
      const free = (k: number) => k >= 0 && !blocked[k] && tiles[k].terrain !== Terrain.ROCK && tiles[k].terrain !== Terrain.WATER;
      const c = free(b) ? b : free(a) ? a : -1;
      if (c >= 0) road[c] = Math.min(road[i], road[j]);
    }
  }
  for (let i = 0; i < T; i++) {
    if (!road[i] || tiles[i].terrain === Terrain.ROCK) continue;
    let around = 0;
    let bit = 0;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const j = step(i, dx, dy);
        if (j >= 0 && road[j]) around |= 1 << bit;
        bit++;
      }
    // (Side by side only: a diagonal beside a corner would draw a loop.)
    const kind = roadKind(road[i]);
    if (!kind) continue;
    const piece = look?.road?.(kind, around & 0b01011010, random(rng)) ?? { dir: 0, flags: 0 };
    tiles[i].road = kind;
    tiles[i].roadDir = piece.dir;
    tiles[i].flags |= piece.flags << 4;
  }
}

export function paintTerrain(g: Grid, lay: Layout, board: Board, look?: TerrainLook) {
  const { rng, N, T, idx, X, Y, Z, inside, step } = g;
  const { tiles, zoneOf } = lay;
  const { placed, blocked, keep } = board;
  // ---- terrain pictures: as the original editor draws each neighbourhood (terrainTiles.ts)
  const grid = { size: N, terrain: (i: number) => tiles[i].terrain };
  const frame = (lo: number, hi: number) => randInt(rng, lo, hi);
  // (A land tile the tile set has no picture for, such as a one-tile spit, or one beside a one-tile nub of other land:
  // it takes a neighbour's land, or a neighbour takes its, whichever leaves the fewest such tiles round it.)
  {
    const land = (u: number) => u !== Terrain.ROCK && u !== Terrain.WATER;
    const undrawnNear = (i: number) => {
      let bad = 0;
      for (let dy = -3; dy <= 3; dy++)
        for (let dx = -3; dx <= 3; dx++) {
          const k = step(i, dx, dy);
          if (k >= 0 && !drawableTile(grid, X(k), Y(k), Z(k))) bad++;
        }
      return bad;
    };
    for (let pass = 0; pass < 12; pass++) {
      let changed = false;
      for (let i = 0; i < T; i++) {
        const t = tiles[i].terrain;
        if (!land(t) || drawableTile(grid, X(i), Y(i), Z(i))) continue;
        let bad = undrawnNear(i);
        let best = null as [number, number] | null;
        const tryOut = (j: number, u: number) => {
          const was = tiles[j].terrain;
          tiles[j].terrain = u;
          const now = undrawnNear(i);
          tiles[j].terrain = was;
          if (now < bad) (bad = now), (best = [j, u]);
        };
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const j = step(i, dx, dy);
            if (j < 0 || j === i) continue;
            const u = tiles[j].terrain;
            if (u === t || !land(u)) continue;
            tryOut(i, u);
            tryOut(j, t);
          }
        if (best) {
          const [j, u] = best;
          tiles[j].terrain = u;
          changed = true;
        }
      }
      if (!changed) break;
    }
  }
  // (A spit of land one tile thin into the water: the land grows into a free water tile beside it,
  // one with no object and no other zone's land next to it, so no new way round a guard opens.)
  {
    const taken = new Uint8Array(T);
    for (const p of placed)
      for (const { dx, dy } of [...maskTiles(p.template.blockMask, 0), ...maskTiles(p.template.visitMask, 1)])
        if (inside(p.x + dx, p.y + dy)) taken[idx(p.x + dx, p.y + dy, p.z)] = 1;
    const ownShore = (j: number, zone: number) => {
      for (let ey = -1; ey <= 1; ey++)
        for (let ex = -1; ex <= 1; ex++) {
          const k = step(j, ex, ey);
          if (k >= 0 && tiles[k].terrain !== Terrain.WATER && tiles[k].terrain !== Terrain.ROCK && zoneOf[k] !== zone) return false;
        }
      return true;
    };
    for (let i = 0; i < T; i++) {
      const t = tiles[i].terrain;
      if (t === Terrain.ROCK || t === Terrain.WATER || drawableTile(grid, X(i), Y(i), Z(i))) continue;
      let best = -1;
      let bestBad = Infinity;
      for (const [dx, dy] of [[0, -1], [-1, 0], [0, 1], [1, 0], [-1, -1], [-1, 1], [1, 1], [1, -1]]) {
        const j = step(i, dx, dy);
        if (j < 0 || tiles[j].terrain !== Terrain.WATER || taken[j] || blocked[j] || keep[j] || !ownShore(j, zoneOf[i])) continue;
        tiles[j].terrain = t;
        let bad = drawableTile(grid, X(i), Y(i), Z(i)) ? 0 : 10;
        for (let ey = -1; ey <= 1; ey++)
          for (let ex = -1; ex <= 1; ex++) {
            const k = step(j, ex, ey);
            if (k >= 0 && k !== i && !drawableTile(grid, X(k), Y(k), Z(k))) bad++;
          }
        tiles[j].terrain = Terrain.WATER;
        if (bad < bestBad) (bestBad = bad), (best = j);
      }
      if (best >= 0 && bestBad < 10) tiles[best].terrain = t;
    }
  }
  for (let i = 0; i < T; i++) {
    const drawn = terrainView(grid, X(i), Y(i), Z(i), frame);
    tiles[i].view = drawn.view;
    tiles[i].flags = (tiles[i].flags & ~3) | drawn.flags;
  }
}

/** Learns which road piece real maps use for each road and the road round it (and which mirroring). */
export function learnTerrainLook(maps: H3Map[]): TerrainLook {
  const roads = new Map<string, { dir: number; flags: number }[]>();
  const roadsLoose = new Map<string, { dir: number; flags: number }[]>();
  for (const map of maps) {
    const n = map.size;
    for (let z = 0; z < map.levels; z++)
      for (let y = 1; y < n - 1; y++)
        for (let x = 1; x < n - 1; x++) {
          const t = map.tiles[z * n * n + y * n + x];
          if (t.road) {
            let bits = 0;
            let bit = 0;
            for (let dy = -1; dy <= 1; dy++)
              for (let dx = -1; dx <= 1; dx++) {
                if (!dx && !dy) continue;
                if (map.tiles[z * n * n + (y + dy) * n + x + dx].road) bits |= 1 << bit;
                bit++;
              }
            const piece = { dir: t.roadDir, flags: (t.flags >> 4) & 3 };
            const add = (m: Map<string, { dir: number; flags: number }[]>, k: string) => {
              const list = m.get(k) ?? m.set(k, []).get(k)!;
              if (list.length < 32) list.push(piece);
            };
            add(roads, `${t.road}:${bits}`);
            // Any road type: the pieces are laid out the same in each road's sprites.
            add(roadsLoose, `${bits}`);
            // The straight neighbours alone, for patterns the maps never show.
            add(roadsLoose, `+${bits & 0b01011010}`);
          }
        }
  }
  return {
    road(type, around, r) {
      const list = roads.get(`${type}:${around}`) ?? roadsLoose.get(`${around}`) ?? roadsLoose.get(`+${around & 0b01011010}`);
      return list?.length ? list[Math.floor(r * list.length)] : { dir: 0, flags: 0 };
    },
  };
}
