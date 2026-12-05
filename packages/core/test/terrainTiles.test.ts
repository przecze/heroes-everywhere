// Terrain pictures of made maps (core terrainTiles.ts): as the original editor draws them in the game's own maps.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { parseH3m } from "@heroes/formats";
import { buildGameData, generateRandomMap } from "../src/index.ts";
import { drawableTile, mirrored, terrainChoices, terrainView } from "../src/adventure/terrainTiles.ts";
import { Terrain } from "../src/adventure/world.ts";
import { fakeRes } from "../../../tools/shots/fake.ts";

/** A small level of grass with the given tiles of other terrain. */
function grid(other: [number, number, number][], n = 7) {
  const t = new Array(n * n).fill(Terrain.GRASS);
  for (const [x, y, u] of other) t[y * n + x] = u;
  return { size: n, terrain: (i: number) => t[i] };
}

test("terrain pictures: mirror images get the same picture mirrored", () => {
  for (let f = 0; f < 4; f++) assert.equal(mirrored(mirrored("abcdefghijkl", f), f), "abcdefghijkl");
  const left = grid([[2, 2, Terrain.DIRT], [2, 3, Terrain.DIRT], [2, 4, Terrain.DIRT]]);
  const right = grid([[4, 2, Terrain.DIRT], [4, 3, Terrain.DIRT], [4, 4, Terrain.DIRT]]);
  const a = terrainChoices(left, 3, 3, 0);
  const b = terrainChoices(right, 3, 3, 0);
  assert.deepEqual(new Set(a.map((p) => p.view)), new Set(b.map((p) => p.view)), "the same edge pictures");
  assert.deepEqual(a.map((p) => p.flags ^ 1).sort(), b.map((p) => p.flags).sort(), "mirrored left-right");
  // Plain grass: its plain pictures; beside the dirt: an edge, not a plain one.
  const plain = new Set(terrainChoices(grid([]), 3, 3, 0).map((p) => p.view));
  assert.ok(a.every((p) => !plain.has(p.view)));
});

test("terrain pictures: a one-tile spit has none, a straight edge has", () => {
  // Grass with dirt both left and right: the tile set has no picture for it.
  assert.equal(drawableTile(grid([[2, 2, Terrain.DIRT], [2, 3, Terrain.DIRT], [2, 4, Terrain.DIRT], [4, 2, Terrain.DIRT], [4, 3, Terrain.DIRT], [4, 4, Terrain.DIRT]]), 3, 3, 0), false);
  assert.equal(drawableTile(grid([[2, 2, Terrain.DIRT], [2, 3, Terrain.DIRT], [2, 4, Terrain.DIRT]]), 3, 3, 0), true);
  // Still a picture to show (the likest the editor drew), drawn as often as the editor did.
  const g = grid([[2, 3, Terrain.DIRT], [4, 3, Terrain.DIRT]]);
  assert.ok(terrainChoices(g, 3, 3, 0).length > 0);
  const v = terrainView(g, 3, 3, 0, (lo) => lo);
  assert.equal(typeof v.view, "number");
});

test("terrain pictures: random maps leave hardly any tile the tile set can't draw", () => {
  const files = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits"] as const;
  const data = buildGameData({ ...(Object.fromEntries(files.map((f) => [f, fakeRes(`${f}.txt`)!])) as Record<(typeof files)[number], Uint8Array>), rmg: fakeRes("rmgtemplates.txt")! });
  let tiles = 0;
  let undrawn = 0;
  for (const o of [
    { size: 36, players: 2, humans: 1, monsters: 1, seed: 3 },
    { size: 72, players: 3, humans: 1, monsters: 1, seed: 11, underground: true },
    { size: 72, players: 4, humans: 1, monsters: 1, seed: 4, water: true },
  ]) {
    const m = generateRandomMap(data, o);
    const n = m.size;
    const g = { size: n, terrain: (i: number) => m.tiles[i].terrain };
    for (let z = 0; z < m.levels; z++)
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          tiles++;
          if (!drawableTile(g, x, y, z)) undrawn++;
          const t = m.tiles[z * n * n + y * n + x];
          assert.ok(terrainChoices(g, x, y, z).some((p) => p.view === t.view && p.flags === (t.flags & 3)), `${x},${y},${z}: a picture the editor would draw there`);
        }
  }
  assert.ok(undrawn < tiles * 0.01, `${undrawn} of ${tiles} tiles without a picture`);
});

// With the game's maps (HEROES_MAP_DIRS): the pictures their editor drew are the ones we would.
const mapDirs = (process.env.HEROES_MAP_DIRS ?? "").split(":").filter(Boolean);
test("terrain pictures: the game's own maps", { skip: !mapDirs.length && "no game maps (HEROES_MAP_DIRS)" }, () => {
  let tiles = 0;
  let same = 0;
  for (const d of mapDirs)
    for (const f of readdirSync(d).filter((f) => /\.h3m$/i.test(f)).slice(0, 40)) {
      let m;
      try {
        let b = readFileSync(`${d}/${f}`);
        if (b[0] === 0x1f) b = gunzipSync(b);
        m = parseH3m(new Uint8Array(b));
      } catch {
        continue;
      }
      const n = m.size;
      const g = { size: n, terrain: (i: number) => m.tiles[i].terrain };
      for (let z = 0; z < m.levels; z++)
        for (let y = 0; y < n; y++)
          for (let x = 0; x < n; x++) {
            const t = m.tiles[z * n * n + y * n + x];
            tiles++;
            if (terrainChoices(g, x, y, z).some((p) => p.view === t.view && p.flags === (t.flags & 3))) same++;
          }
    }
  assert.ok(tiles > 0);
  assert.ok(same >= tiles * 0.98, `${same} of ${tiles} tiles as the editor drew them`);
});
