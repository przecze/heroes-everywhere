// A hero is hired where the troops wait (plan/hire.ts PL_HIREAT, built and off): of the towns that can hire, the one
// with the most troops to spare, and the hero hired there takes them. Without it: the first town in the map's order.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeRes } from "../../../tools/shots/fake.ts";

// (The switch is read as the plan loads: this file, a process of its own, sets it first. Seat 1 plays without it.)
process.env.PL_HIREAT = "1";
process.env.PL_OFF_HIREAT = "1";
const { B, TOWNS, buildGameData, createAdventure, generateRandomMap, parseRandomMapName } = await import("../src/index.ts");
const { hire } = await import("../src/adventure/plan/hire.ts");
const { armyGold } = await import("../src/adventure/plan/fight.ts");
const { visitTile } = await import("../src/adventure/world.ts");

const files = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits"] as const;
const data = buildGameData(Object.fromEntries(files.map((f) => [f, fakeRes(`${f}.txt`)!])) as Record<(typeof files)[number], Uint8Array>);

/** A seat with two towns and no hero on the map: `first` comes first in the map's order and stands empty, `far` holds
 * a pile. (Four seats: the second town is the third seat's, and a rival stays in the game.) */
function kingdom(owner: number) {
  const name = "random:36:4:1:1:5";
  const map = generateRandomMap(data, parseRandomMapName(name)!);
  const { state: s, world: w } = createAdventure(map, data, { seed: 3, mapFile: name, controllers: map.players.map((p) => (p.canHuman || p.canComputer ? "ai" : "none")) });
  s.current = owner;
  const towns = s.objects.filter((o) => o.town && !o.removed && o.owner >= 0);
  const [first, far] = [towns.find((o) => o.owner === owner)!, towns.find((o) => o.owner === 2)!].sort((a, b) => a.id - b.id);
  for (const o of [first, far]) {
    o.owner = owner;
    if (!o.town!.built.includes(B.TAVERN)) o.town!.built = [...o.town!.built, B.TAVERN].sort((a, b) => a - b);
    o.town!.garrison = [null, null, null, null, null, null, null];
  }
  for (const h of s.heroes) if (!h.removed && h.x !== undefined && (h.owner === owner || h.owner === 2)) h.removed = true;
  far.town!.garrison[0] = { creature: TOWNS[far.subid].creatures[6][0], count: 40 };
  s.players[owner].resources = [20, 20, 20, 20, 20, 20, 20000];
  w.refresh(s);
  return { s, w, first, far };
}

test("the hire goes to the town where the troops wait and takes them; without the switch, to the first town", () => {
  for (const owner of [0, 1]) {
    const { s, w, first, far } = kingdom(owner);
    const pile = armyGold(w, far.town!.garrison);
    assert.ok(pile >= 10000, `a pile worth hiring for: ${pile}`);
    hire(s, w, owner, 0);
    const came = s.heroes.filter((h) => !h.removed && h.owner === owner && h.x !== undefined);
    assert.ok(came.length >= 1, "a hero was hired");
    const at = (o: typeof far) => came.some((h) => w.index(h.x, h.y, h.z) === visitTile(w, o));
    if (owner === 0) {
      assert.ok(at(far), "with it: hired where the pile stands");
      assert.ok(armyGold(w, far.town!.garrison) < pile, "and the pile goes with the hero");
    } else {
      assert.ok(at(first), "without: hired at the first town of the map's order");
      assert.equal(armyGold(w, far.town!.garrison), pile);
    }
  }
});
