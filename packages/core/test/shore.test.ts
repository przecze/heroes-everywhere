// A hero in a boat coming ashore, with someone on or beside the beach (VCMI's LayerTransitionRule, sail to land: "have to
// disembark first before visiting objects on land", "can disembark only on accessible tiles or tiles guarded by nearby
// monster"; heroes.thelazy.net Boat: "disembarking is possible to any clear square of land"). The owner 2026-11-20: a monster
// on the beach and one a tile inland are two cases. The beach is the tile next to the boat; "beyond" one further inland.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { parseH3m } from "@heroes/formats";
import { ResourceStore } from "@heroes/formats/node";
import { type AdvObject, GAME_LINE_FILES, Obj, applyAdventureAction, buildGameData, createAdventure } from "../src/index.ts";
const dataDirs = (process.env.HEROES_DATA_DIRS ?? "").split(":").filter((d) => d && existsSync(d));
const mapDir = (process.env.HEROES_MAP_DIRS ?? "").split(":").find((d) => d && existsSync(join(d, "Deluge.h3m")))!;
const skip = (!dataDirs.length || !mapDir) && "needs the game files (HEROES_DATA_DIRS, HEROES_MAP_DIRS)";
function setup() {
  const store = new ResourceStore(dataDirs, []);
  const files = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits", ...GAME_LINE_FILES] as const;
  const data = buildGameData(Object.fromEntries(files.map((f) => [f, store.get(`${f}.txt`)!])) as Record<(typeof files)[number], Uint8Array>);
  const map = parseH3m(gunzipSync(readFileSync(join(mapDir, "Deluge.h3m"))));
  const { state: s, world: w } = createAdventure(map, data, { seed: 7, mapFile: "Deluge.h3m", controllers: map.players.map((p) => (p.canHuman ? "human" : "none")) });
  return { s, w, h: s.heroes.find((x) => !x.removed)! };
}
const EXPECT: Record<string, string> = {
  "an enemy hero on the beach: no attack from the boat (ashore first)": "no path",
  "one's own hero on the beach: no meeting from the boat": "no path",
  "an ally's hero on the beach: nothing from the boat": "no path",
  "a monster a tile inland, its zone over the beach: the hero lands and is attacked": "landed, fight",
  "a monster on the beach: no attack from the boat (land beside it, into its zone)": "no path",
};
const KIND = ["enemy hero", "own hero", "ally hero", "monster zone", "monster on shore"];
for (const [k, [name, expect]] of Object.entries(EXPECT).entries()) test(name, { skip }, () => {
  const who = KIND[k];
  const { s, w, h } = setup();
  for (const o of s.objects) if (o.type === 54) o.removed = true;
  w.refresh(s);
  const t = w.data.templates.find((x) => x.id === 8)!;
  let shore = -1, sea = -1, beyond = -1;
  for (let i = 0; i < w.size * w.size && shore < 0; i++) {
    if (w.map.tiles[i].terrain !== 8 || w.blocked(i) || w.visitBy[i]) continue;
    const x = i % w.size, y = Math.floor(i / w.size);
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const j = w.index(x + dx, y + dy, 0), k = w.index(x + 2 * dx, y + 2 * dy, 0);
      const ok = (q: number) => q >= 0 && w.map.tiles[q].terrain !== 8 && !w.blocked(q) && !w.visitBy[q] && !w.heroAt[q] && !w.guardedBy[q];
      if (ok(j) && ok(k)) { [shore, sea, beyond] = [j, i, k]; break; }
    }
  }
  const boat = { id: s.objects.length, type: 8, subid: t.subid, def: t.def, x: 0, y: 0, z: 0, block: t.blockMask, visit: t.visitMask, flat: false, owner: -1, carriedBy: h.id } as AdvObject;
  s.objects.push(boat); h.boat = boat.id;
  [h.x, h.y, h.z] = [sea % w.size, Math.floor(sea / w.size), 0];
  h.movement = 1500;
  const other = s.heroes.find((x) => x !== h && !x.removed)!;
  const pt = (i: number) => [i % w.size, Math.floor(i / w.size), 0] as const;
  if (who.endsWith("hero")) {
    [other.x, other.y, other.z] = pt(shore);
    other.owner = who.startsWith("own") ? h.owner : h.owner === 0 ? 1 : 0;
    if (who.startsWith("ally")) s.players[other.owner].team = s.players[h.owner].team = 7;
  } else {
    const mt = w.data.templates.find((x) => x.id === Obj.MONSTER)!;
    const [mx, my] = pt(who === "monster on shore" ? shore : beyond);
    s.objects.push({ id: s.objects.length, type: Obj.MONSTER, subid: 0, def: mt.def, x: mx, y: my, z: 0, block: [0, 0, 0, 0, 0, 128], visit: [0, 0, 0, 0, 0, 128], flat: false, owner: -1, amount: 5 } as AdvObject);
  }
  w.refresh(s);
  let ev: unknown, err = "";
  try { ev = applyAdventureAction(s, w, { type: "move", hero: h.id, to: shore }, h.owner); } catch (e) { err = String(e); }
  const events = ((ev ?? []) as { e: string }[]).map((e) => e.e);
  const got = /no path/.test(err) ? "no path" : h.boat === undefined && w.index(h.x, h.y, 0) === shore && events.some((e) => e === "battle" || e === "offer") ? "landed, fight" : `${err} ${events}`;
  assert.equal(got, expect);
  assert.equal(h.boat !== undefined, expect === "no path", "still in the boat");
});
