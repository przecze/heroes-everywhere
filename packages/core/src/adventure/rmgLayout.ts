// The random map's layout (rmg.ts, its first phase): the zones (players on a ring, treasure zones between them, a
// centre; or a template's zones where its plan puts them), each tile dealt to a zone, the sea of an island map, the
// ground's terrain and the walls between the zones. Split from rmg.ts (2026-11-04); the draws in the same order.
import type { MapTile } from "@heroes/formats";
import { random } from "../rng.ts";
import type { GameData } from "./create.ts";
import { Terrain } from "./world.ts";
import { type RmgTemplate, rmgFor, rmgIndex } from "./rmgTemplates.ts";
import { layoutZones } from "./rmgZones.ts";
import type { RandomMapOptions } from "./rmg.ts";
import { randomMapFactions } from "./rmgShared.ts";
import { type Grid, type Zone, dist, smoothNoise } from "./rmgGrid.ts";

export const NATIVE = [Terrain.GRASS, Terrain.GRASS, Terrain.SNOW, Terrain.LAVA, Terrain.DIRT, Terrain.SUBTERRANEAN, Terrain.ROUGH, Terrain.SWAMP, Terrain.GRASS];
export const LAND = [Terrain.DIRT, Terrain.SAND, Terrain.GRASS, Terrain.SNOW, Terrain.SWAMP, Terrain.ROUGH, Terrain.LAVA];
/** Decorations and barriers: never entered. */
// (206 to 211: the hills, swamp foliage and subterranean rocks.)

export interface Layout {
  zones: Zone[];
  /** Each tile's zone. */
  zoneOf: Int16Array;
  /** The template followed (none: the generator's own layout), and its plan for these players. */
  tpl?: RmgTemplate;
  plan?: ReturnType<typeof rmgFor>;
  /** A template zone's id to its zone. */
  tplZone: Map<number, Zone>;
  /** A template's player numbers (its start zones' Ownership) to the players holding them. */
  ownerPlayer: Map<number, number>;
  /** A zone that is water (the lake, the sea). */
  wet(z: number): boolean;
  tiles: MapTile[];
  /** The walls: blocked but for the passages. */
  border: Uint8Array;
  /** A zone's ground its own walls cut off: wall now, and no passage leads into it. */
  pocket: Uint8Array;
  /** What came out wrong (too few start zones in the template for these players). */
  flaws: number;
}

export function layOut(data: GameData, o: RandomMapOptions, g: Grid): Layout {
  const { rng, N, NN, L, T, idx, X, Y, step, pick } = g;
  let flaws = 0;
  // ---- zones: players on a ring, treasure zones between them, a centre zone for 3+ players;
  // underground, treasure zones of subterranean ground under the borders above.
  const zones: Zone[] = [];
  const mid = (N - 1) / 2;
  const turn = random(rng) * Math.PI * 2;
  const factions = randomMapFactions(o);
  // (Centres rounded: Math.cos and Math.sin may differ in the last digits between browsers, and
  // every place the map is made must make the same one.)
  const zone = (level: number, player: number, tier: number, cx: number, cy: number, terrain: number, faction: number) =>
    zones.push({ id: zones.length, level, player, tier, cx: Math.round(cx * 64) / 64, cy: Math.round(cy * 64) / 64, terrain, faction, tiles: [], hub: -1 });
  // A template's (rmgTemplates.ts): its zones and connections for these players. (Not with
  // cases: those keep the generator's own layout.)
  const tpl = o.template && !o.case && data.rmgTemplates ? rmgIndex(data.rmgTemplates).get(o.template) : undefined;
  const planned = tpl ? rmgFor(tpl, o.humans, o.players) : undefined;
  // (Underground, a template needs a zone that isn't a start to put there.)
  // (Nor one with too few start zones for these players: then the generator's own layout.)
  const plan =
    planned && planned.zones.filter((z) => z.type === "human" || z.type === "computer").length >= o.players && (L === 1 || planned.zones.some((z) => z.type === "treasure" || z.type === "junction")) ? planned : undefined;
  /** A template zone's id to its zone. */
  const tplZone = new Map<number, Zone>();
  /** A template's player numbers (its start zones' Ownership) to the players holding them. */
  const ownerPlayer = new Map<number, number>();
  if (plan) {
    const places = layoutZones(rng, plan.zones, plan.connections, L);
    // Players to start zones, in the template's order: the humans to zones a human may hold, the
    // others to the computers' zones first. Start zones nobody takes are neutral land.
    const free = plan.zones.filter((z) => z.type === "human" || z.type === "computer").sort((a, b) => a.owner - b.owner || a.id - b.id);
    const holder = new Map<number, number>();
    for (let p = 0; p < o.players; p++) {
      const k = p < o.humans ? free.findIndex((z) => z.type === "human") : Math.max(0, free.findIndex((z) => z.type === "computer"));
      if (k < 0 || !free[k]) {
        flaws += 100;
        break;
      }
      holder.set(free[k].id, p);
      ownerPlayer.set(free[k].owner, p);
      free.splice(k, 1);
    }
    for (const z of plan.zones) {
      const at = places.get(z.id)!;
      const player = holder.get(z.id) ?? -1;
      const towns = z.playerTowns.towns + z.playerTowns.castles + z.neutralTowns.towns + z.neutralTowns.castles;
      const allowed = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((f) => z.townTypes & (1 << f));
      const faction = player >= 0 ? factions[player] : towns ? pick(allowed.length ? allowed : [0, 1, 2, 3, 4, 5, 6, 7, 8]) : -1;
      const grounds = [0, 1, 2, 3, 4, 5, 6, 7].filter((g) => z.terrains & (1 << g));
      const terrain =
        z.matchTerrain && faction >= 0 ? (NATIVE[faction] ?? Terrain.GRASS) : at.level === 1 && (!grounds.length || (grounds.includes(Terrain.SUBTERRANEAN) && random(rng) < 0.6)) ? Terrain.SUBTERRANEAN : grounds.length ? pick(grounds) : pick(LAND);
      zone(at.level, player, player >= 0 ? 0 : 1, at.x * (N - 1), at.y * (N - 1), terrain, faction);
      const zn = zones[zones.length - 1];
      zn.spec = z;
      // (Its share of the level: the tiles are dealt out to match it.)
      zn.share = at.area;
      tplZone.set(z.id, zn);
    }
  } else
  for (let p = 0; p < o.players; p++) {
    const a = turn + (Math.PI * 2 * p) / o.players;
    zone(0, p, 0, mid + Math.cos(a) * N * 0.34, mid + Math.sin(a) * N * 0.34, NATIVE[factions[p]] ?? Terrain.GRASS, factions[p]);
  }
  // About one zone per 250 tiles in all: small maps with many players get fewer treasure zones.
  const treasures = plan ? 0 : Math.max(1, Math.min(o.players === 2 ? 2 : o.players, Math.floor((N * N) / 250) - o.players - (o.players >= 3 ? 1 : 0)));
  for (let t = 0; t < treasures; t++) {
    // In the gaps between the players (spread over the gaps when there are fewer of them).
    const gap = Math.floor((t * o.players) / treasures);
    const a = turn + (Math.PI * 2 * (gap + 0.5)) / o.players;
    const r = o.players === 2 ? 0.3 : 0.27;
    zone(0, -1, 1, mid + Math.cos(a) * N * r, mid + Math.sin(a) * N * r, pick(LAND), -1);
  }
  // The centre: treasure, or with water a lake.
  if (o.players >= 3 && !plan) zone(0, -1, o.water ? 3 : 2, mid, mid, o.water ? Terrain.WATER : pick(LAND), -1);
  const wet = (z: number) => zones[z].tier === 3;
  if (L > 1 && !plan) {
    const below = Math.max(2, o.players);
    for (let t = 0; t < below; t++) {
      const a = turn + (Math.PI * 2 * t) / below + Math.PI / below;
      zone(1, -1, 1, mid + Math.cos(a) * N * 0.3, mid + Math.sin(a) * N * 0.3, random(rng) < 0.8 ? Terrain.SUBTERRANEAN : pick([Terrain.LAVA, Terrain.DIRT]), -1);
    }
    zone(1, -1, 2, mid, mid, Terrain.SUBTERRANEAN, -1);
  }

  // Each tile to the nearest zone centre of its level, with smooth noise for natural borders.
  const zoneOf = new Int16Array(T);
  for (let z = 0; z < L; z++) {
    // One noise field twice the map's size, read at a different place for each zone: every zone's
    // border is irregular in its own way (no zone gains on another). The lake stays round.
    const noise = smoothNoise(rng, 2 * N, Math.max(4, Math.round(N / 8)));
    const here = zones.filter((zn) => zn.level === z);
    // A template's zones get their share of the level: each zone's reach grows or shrinks until its
    // tiles match its size (nearest centre alone lets a small zone between big ones be swallowed).
    const reach = new Float64Array(zones.length);
    const shared = here.every((zn) => zn.share !== undefined);
    const deal = () => {
      const count = new Int32Array(zones.length);
      for (let y = 0; y < N; y++)
        for (let x = 0; x < N; x++) {
          let best = -1;
          let bestD = Infinity;
          for (const zn of here) {
            const ox = (zn.id * 37) % N;
            const oy = (zn.id * 61) % N;
            const d = shared
              ? dist(x - zn.cx, y - zn.cy) - reach[zn.id] + noise[(y + oy) * 2 * N + x + ox] * N * 0.08
              : dist(x - zn.cx, y - zn.cy) * (zn.tier === 2 ? 1.25 : zn.player >= 0 ? 0.92 : 1) + (zn.tier === 3 ? 0 : noise[(y + oy) * 2 * N + x + ox] * N * 0.12);
            if (d < bestD) (bestD = d), (best = zn.id);
          }
          zoneOf[idx(x, y, z)] = best;
          count[best]++;
        }
      return count;
    };
    if (shared)
      for (let round = 0; round < 16; round++) {
        const count = deal();
        for (const zn of here) reach[zn.id] += 0.6 * (Math.sqrt((zn.share! * N * N) / Math.PI) - Math.sqrt(count[zn.id] / Math.PI));
      }
    deal();
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) zones[zoneOf[idx(x, y, z)]].tiles.push(idx(x, y, z));
  }

  // Islands: the sea fills the gaps between the zones (and the map's rim) on the surface. A
  // template's map with water: a sea along the rim.
  if (o.islands || (plan && o.water)) {
    const sea = zones.push({ id: zones.length, level: 0, player: -1, tier: 3, cx: -1, cy: -1, terrain: Terrain.WATER, faction: -1, tiles: [], hub: -1 }) - 1;
    const reach = o.islands ? (N >= 108 ? 3 : N >= 72 ? 2 : 1) : N >= 108 ? 5 : N >= 72 ? 4 : 2;
    const dist = new Int16Array(NN).fill(-1);
    const queue: number[] = [];
    for (let i = 0; i < NN; i++) {
      const rim = X(i) < 2 || Y(i) < 2 || X(i) > N - 3 || Y(i) > N - 3;
      const contact = !!o.islands && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
        const j = step(i, dx, dy);
        return j >= 0 && zoneOf[j] !== zoneOf[i];
      });
      if (rim || contact) (dist[i] = 0), queue.push(i);
    }
    // (The rim sea's coast wanders: from one tile to twice the reach.)
    const coast = o.islands ? null : smoothNoise(rng, N, Math.max(4, Math.round(N / 6)));
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q];
      if (dist[i] >= (coast ? Math.max(1, Math.round(reach * (1 + coast[Y(i) * N + X(i)]))) : reach) - 1) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const j = step(i, dx, dy);
        if (j >= 0 && dist[j] < 0) (dist[j] = dist[i] + 1), queue.push(j);
      }
    }
    for (const zn of zones) if (zn.level === 0 && zn.id !== sea) zn.tiles = zn.tiles.filter((i) => dist[i] < 0);
    for (let i = 0; i < NN; i++) if (dist[i] >= 0) (zoneOf[i] = sea), zones[sea].tiles.push(i);
  }

  // ---- terrain
  const tiles: MapTile[] = Array.from({ length: T }, (_, i) => ({ terrain: zones[zoneOf[i]].terrain, view: 0, river: 0, riverDir: 0, road: 0, roadDir: 0, flags: 0 }));

  // ---- borders: walls between zones, and the map's own edge. Blocked but for the passages.
  const border = new Uint8Array(T);
  const wallSide = (a: number, b: number) => zones[a].tiles.length > zones[b].tiles.length || (zones[a].tiles.length === zones[b].tiles.length && a < b);
  for (let i = 0; i < T; i++) {
    // The sea and its shores stay open; land zones are walled off from each other.
    let edge = !wet(zoneOf[i]) && (X(i) === 0 || Y(i) === 0 || X(i) === N - 1 || Y(i) === N - 1);
    for (let dy = -1; dy <= 1 && !edge && !wet(zoneOf[i]); dy++)
      for (let dx = -1; dx <= 1 && !edge; dx++) {
        const j = step(i, dx, dy);
        // One side of each boundary is wall, the larger zone's (a small zone isn't eaten by walls):
        // any step from one zone into the other, diagonal ones too, lands on a tile that touches
        // the other zone, so on wall.
        if (j >= 0 && zoneOf[j] !== zoneOf[i] && !wet(zoneOf[j]) && wallSide(zoneOf[i], zoneOf[j])) edge = true;
      }
    if (edge) border[i] = 1;
  }

  const pocket = new Uint8Array(T);
  // Pockets of a zone its own walls cut off (the borders are noisy) get nothing: a zone is its
  // largest open area, with the walls along it. Worked out before anything is placed, and the
  // zone's hub (where its paths start) is the tile of that area nearest its middle.
  for (const zn of zones) {
    if (zn.tier === 3) continue;
    const seen = new Uint8Array(T);
    let best: number[] = [];
    for (const start of zn.tiles) {
      if (seen[start] || border[start]) continue;
      const area = [start];
      seen[start] = 1;
      for (let q = 0; q < area.length; q++)
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
          const j = step(area[q], dx, dy);
          if (j >= 0 && !seen[j] && zoneOf[j] === zn.id && !border[j]) (seen[j] = 1), area.push(j);
        }
      if (area.length > best.length) best = area;
    }
    const keepIt = new Uint8Array(T);
    for (const i of best) keepIt[i] = 1;
    // The zone's walls along that ground belong to it too (two tiles deep at most).
    for (let pass = 0; pass < 2; pass++) {
      const add: number[] = [];
      for (const i of zn.tiles) {
        if (keepIt[i] || !border[i]) continue;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
          const j = step(i, dx, dy);
          if (j >= 0 && keepIt[j] && zoneOf[j] === zn.id) {
            add.push(i);
            break;
          }
        }
      }
      for (const i of add) keepIt[i] = 1;
    }
    // The rest becomes wall, and no passage leads into it.
    for (const i of zn.tiles) if (!keepIt[i]) (border[i] = 1), (pocket[i] = 1);
    zn.tiles = zn.tiles.filter((i) => keepIt[i]);
    zn.hub = best.sort((a, b) => dist(X(a) - zn.cx, Y(a) - zn.cy) - dist(X(b) - zn.cx, Y(b) - zn.cy))[0] ?? idx(Math.round(zn.cx), Math.round(zn.cy), zn.level);
  }
  return { zones, zoneOf, tpl, plan, tplZone, ownerPlayer, wet, tiles, border, pocket, flaws };
}
