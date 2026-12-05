// Which picture a tile of a made map (random maps, scenes) shows: the one the original map editor draws for the same
// neighbourhood. terrainTileTable.ts holds what the editor drew in the game's own maps (tools/terrain/learn.ts):
// for each terrain, the edge kind each neighbouring terrain gives it, and the pictures seen round every neighbourhood.
//
// A tile's neighbourhood is its 8 neighbours and the 4 cells two tiles straight out (NEIGHBOURS), as edge letters
// ("=" for none, so also the tile's own terrain; "#" off the map: the editor draws the border's tiles in its own way).
// It is looked up as it is and in its three mirror images; a mirror image found gives its pictures mirrored back. A neighbourhood the editor never drew is one the tile set has no picture for (a one-tile spit of land,
// say): `drawableTile` says so, so the generator can change the land, and `terrainView` then takes the pictures of the
// likest neighbourhood it knows.
import { TERRAIN_TILES } from "./terrainTileTable.ts";

export interface TerrainGrid {
  size: number;
  /** Terrain by tile index (level x size x size). */
  terrain: (i: number) => number;
}

interface Picture {
  view: number;
  flags: number;
  times: number;
}
interface Known {
  kinds: string;
  seen: Map<string, Picture[]>;
  /** The round of 8 alone of every neighbourhood seen: what the tile set can draw at all. */
  drawn: Set<string>;
  /** Each neighbourhood's pictures once found (its likest when not seen), with the mirroring to apply. */
  found: Map<string, { pictures: Picture[]; flip: number }>;
}

let known: Known[] | null = null;
function table(): Known[] {
  known ??= TERRAIN_TILES.map(({ kinds, seen }) => ({
    kinds,
    seen: new Map(
      Object.entries(seen).map(([key, list]) => [
        key,
        list.split(" ").map((p) => {
          const [pic, times] = p.split("*");
          const [view, flags = "0"] = pic.split(".");
          return { view: +view, flags: +flags, times: +times };
        }),
      ]),
    ),
    drawn: new Set(Object.keys(seen).map((key) => key.slice(0, 8))),
    found: new Map(),
  }));
  return known;
}

/**
 * The cells a neighbourhood is read from, as offsets: the 8 round the tile (row by row from the top left), then the 4
 * two tiles straight out (up, left, right, down). The editor draws a corner differently when the other terrain runs on
 * along those (a wide bay rather than a 2x2 nook).
 */
export const NEIGHBOURS: readonly (readonly [number, number])[] = [
  [-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1],
  [0, -2], [-2, 0], [2, 0], [0, 2],
];
const MIRROR = [0, 1, 2, 3].map((f) => NEIGHBOURS.map(([dx, dy]) => NEIGHBOURS.findIndex(([ex, ey]) => ex === (f & 1 ? -dx : dx) && ey === (f & 2 ? -dy : dy))));
/** The neighbourhood seen in mirror `f` (bit 1 left-right, bit 2 top-bottom). */
export function mirrored(key: string, f: number): string {
  let out = "";
  for (let i = 0; i < key.length; i++) out += key[MIRROR[f][i]];
  return out;
}
/** A neighbourhood's key from its 12 letters: the outer 4 count only beside an edge (they pick between its pictures). */
export function neighbourhoodKey(letters: string): string {
  return /^[=#]{8}/.test(letters) ? letters.slice(0, 8) + "====" : letters;
}
/** How much a difference weighs when finding the likest neighbourhood: sides decide a picture's shape, the corners its
 * ends, the outer cells only which of two corners. */
const WEIGHT = [2, 6, 2, 6, 6, 2, 6, 2, 1, 1, 1, 1];

/**
 * The tile's neighbourhood, as keys to try in turn: off the map "#"; then, by the map's border, the same with the map
 * seen as going on in a mirror at its border (a cell 1 out reads the border tile, 2 out the one inside it), for the
 * borders the editor's maps don't show.
 */
function neighbourhood(g: TerrainGrid, x: number, y: number, z: number): { known: Known; keys: string[] } | null {
  const n = g.size;
  const t = g.terrain(z * n * n + y * n + x);
  const k = table()[t];
  if (!k) return null;
  const reflect = (c: number) => (c < 0 ? -c - 1 : c >= n ? 2 * n - c - 1 : c);
  let key = "";
  let inside = "";
  for (const [dx, dy] of NEIGHBOURS) {
    const cx = x + dx;
    const cy = y + dy;
    const off = cx < 0 || cy < 0 || cx >= n || cy >= n;
    const letter = k.kinds[g.terrain(z * n * n + reflect(cy) * n + reflect(cx))] ?? "=";
    key += off ? "#" : letter;
    inside += letter;
  }
  return { known: k, keys: key === inside ? [neighbourhoodKey(key)] : [neighbourhoodKey(key), neighbourhoodKey(inside)] };
}

function find(k: Known, keys: string[]): { pictures: Picture[]; flip: number } {
  const id = keys.join("|");
  let hit = k.found.get(id);
  if (hit) return hit;
  for (const key of keys)
    for (let f = 0; f < 4 && !hit; f++) {
      const pictures = k.seen.get(mirrored(key, f));
      if (pictures) hit = { pictures, flip: f };
    }
  if (!hit) {
    // Never drawn by the editor: the likest neighbourhood it drew (fewest and lightest differences, then the commonest).
    // (A tile with an edge never takes a plain picture: that would draw a square.)
    const key = keys[keys.length - 1];
    const edged = !/^[=#]{8}/.test(key);
    let best = Infinity;
    let bestTimes = 0;
    for (const [seenKey, pictures] of k.seen)
      for (let f = 0; f < 4; f++) {
        if (edged && /^[=#]{8}/.test(seenKey)) break;
        const m = mirrored(seenKey, f);
        let d = 0;
        for (let i = 0; i < m.length; i++) if (m[i] !== key[i]) d += (m[i] === "#" || (m[i] !== "=" && key[i] !== "=") ? 1 : 2) * WEIGHT[i];
        const times = pictures.reduce((a, p) => a + p.times, 0);
        if (d < best || (d === best && times > bestTimes)) (best = d), (bestTimes = times), (hit = { pictures, flip: f });
      }
  }
  hit ??= { pictures: [{ view: 0, flags: 0, times: 1 }], flip: 0 };
  k.found.set(id, hit);
  return hit;
}

/** Whether the original's tile set has a picture for this tile among its neighbours (the editor drew one like it). */
export function drawableTile(g: TerrainGrid, x: number, y: number, z: number): boolean {
  const here = neighbourhood(g, x, y, z);
  if (!here) return false;
  for (const key of here.keys) for (let f = 0; f < 4; f++) if (here.known.drawn.has(mirrored(key.slice(0, 8), f))) return true;
  return false;
}

/** Every picture (and mirroring) the tile may get, the commonest first. */
export function terrainChoices(g: TerrainGrid, x: number, y: number, z: number): { view: number; flags: number }[] {
  const here = neighbourhood(g, x, y, z);
  if (!here) return [{ view: 0, flags: 0 }];
  const { pictures, flip } = find(here.known, here.keys);
  return pictures.map((p) => ({ view: p.view, flags: p.flags ^ flip }));
}

/** The tile's picture and its mirroring (map flags bits 1, 2); `random(lo, hi)` draws among the editor's choices as often as it did. */
export function terrainView(g: TerrainGrid, x: number, y: number, z: number, random: (lo: number, hi: number) => number): { view: number; flags: number } {
  const here = neighbourhood(g, x, y, z);
  if (!here) return { view: 0, flags: 0 };
  const { pictures, flip } = find(here.known, here.keys);
  const total = pictures.reduce((a, p) => a + p.times, 0);
  let r = random(0, total - 1);
  for (const p of pictures) {
    if (r < p.times) return { view: p.view, flags: p.flags ^ flip };
    r -= p.times;
  }
  return { view: pictures[0].view, flags: pictures[0].flags ^ flip };
}
