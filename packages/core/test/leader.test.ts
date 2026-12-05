// The kingdom's main hero is its best leader while the troops can come to it (plan/army.ts PL_LEADER, built and off):
// a candidate is reckoned to lead the best seven stacks of its own army and the kingdom's others, so a veteran with
// seven worn stacks keeps the title against a hero hired at a pile. Without it: only what fits its kinds and slots.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeRes } from "../../../tools/shots/fake.ts";

// (The switch is read as the plan loads: this file, a process of its own, sets it first. Seat 1 plays without it.)
process.env.PL_LEADER = "1";
process.env.PL_OFF_LEADER = "1";
process.env.PL_OFF_GRAND = "1"; // (the grand strategy, on by default, leads so too: the seat without the switch plays without both)
const { TOWNS, buildGameData, createAdventure, generateRandomMap, parseRandomMapName } = await import("../src/index.ts");
const { mainHero } = await import("../src/adventure/plan/heroes.ts");
const { restOf } = await import("../src/adventure/plan/army.ts");
const { mindOf } = await import("../src/adventure/plan/mind.ts");
const { visitTile } = await import("../src/adventure/world.ts");

const files = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits"] as const;
const data = buildGameData(Object.fromEntries(files.map((f) => [f, fakeRes(`${f}.txt`)!])) as Record<(typeof files)[number], Uint8Array>);

/** A seat's veteran (attack and defence 12 each) in its town's gate with one creature of each of the town's seven kinds,
 * the main hero so far; beside it a newcomer of level 1 with three hundred seventh-level creatures of three other towns. */
function kingdom(owner: number) {
  const name = "random:36:4:1:1:5";
  const map = generateRandomMap(data, parseRandomMapName(name)!);
  const { state: s, world: w } = createAdventure(map, data, { seed: 3, mapFile: name, controllers: map.players.map((p) => (p.canHuman || p.canComputer ? "ai" : "none")) });
  s.current = owner;
  const town = s.objects.find((o) => o.town && !o.removed && o.owner === owner)!;
  const veteran = s.heroes.find((h) => !h.removed && h.owner === owner && h.x !== undefined)!;
  const newcomer = s.heroes.find((h) => !h.removed && h.owner === (owner + 2) % 4 && h.x !== undefined)!;
  const gate = visitTile(w, town);
  const [x, y, z] = [gate % w.size, Math.floor(gate / w.size) % w.size, Math.floor(gate / (w.size * w.size))];
  [veteran.x, veteran.y, veteran.z] = [x, y, z];
  [newcomer.x, newcomer.y, newcomer.z, newcomer.owner] = [x, y + 1, z, owner];
  veteran.primary = [12, 12, veteran.primary[2], veteran.primary[3]];
  newcomer.primary = [1, 1, newcomer.primary[2], newcomer.primary[3]];
  veteran.army = TOWNS[town.subid].creatures.slice(0, 7).map(([base]) => ({ creature: base, count: 1 }));
  const others = Object.entries(TOWNS).filter(([k]) => Number(k) !== town.subid).slice(0, 3).map(([, info]) => info.creatures[6][0]);
  newcomer.army = [...others.map((creature) => ({ creature, count: 100 })), null, null, null, null];
  for (const o of s.objects) if (o.town && !o.removed && o.owner === owner) o.town.garrison = [null, null, null, null, null, null, null];
  mindOf(s, owner).main = veteran.id;
  w.refresh(s);
  return { s, w, veteran, newcomer };
}

test("a veteran with seven worn stacks and a newcomer with the kingdom's army: the veteran stays the main hero, and without the switch the newcomer takes over", () => {
  for (const owner of [0, 1]) {
    const { s, w, veteran, newcomer } = kingdom(owner);
    const rest = restOf(w, veteran, newcomer.army);
    const main = mainHero(s, w, owner, mindOf(s, owner));
    if (owner === 0) {
      assert.ok(rest > 0, "with it: the newcomer's stacks would be the veteran's");
      assert.equal(main?.id, veteran.id, "and the best leader keeps the title");
    } else {
      assert.equal(rest, 0, "without: seven full slots of other kinds fit nothing");
      assert.equal(main?.id, newcomer.id, "and the title goes to the army");
    }
  }
});
