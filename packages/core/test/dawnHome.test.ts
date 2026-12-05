// A hero whose day begins in a town of ours has arrived there (plan/arrive.ts atHome, PL_DAWNHOME, built and off):
// it takes what a hero walking in would take.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeRes } from "../../../tools/shots/fake.ts";

// (The switch is read as the plan loads: this file, a process of its own, sets it first. Seat 1 plays without it.)
process.env.PL_DAWNHOME = "1";
process.env.PL_OFF_DAWNHOME = "1";
const { buildGameData, createAdventure, generateRandomMap, parseRandomMapName } = await import("../src/index.ts");
const { atHome } = await import("../src/adventure/plan/arrive.ts");
const { armyGold } = await import("../src/adventure/plan/fight.ts");
const { visitTile } = await import("../src/adventure/world.ts");

const files = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits"] as const;
const data = buildGameData(Object.fromEntries(files.map((f) => [f, fakeRes(`${f}.txt`)!])) as Record<(typeof files)[number], Uint8Array>);

/** A seat's hero standing in its town, the town's garrison holding a pile, the main army a second hero's out on the map. */
function morning(owner: number) {
  const name = "random:36:2:1:1:5";
  const map = generateRandomMap(data, parseRandomMapName(name)!);
  const { state: s, world: w } = createAdventure(map, data, { seed: 3, mapFile: name, controllers: map.players.map((p) => (p.canHuman || p.canComputer ? "ai" : "none")) });
  s.current = owner;
  const town = s.objects.find((o) => o.town && !o.removed && o.owner === owner)!;
  const [helper, main] = [s.heroes.find((h) => !h.removed && h.owner === owner)!, s.heroes.find((h) => !h.removed && h.owner !== owner && h.owner >= 0)!];
  // (The other seat's hero as this seat's main army, where it stands; the helper on the town's gate.)
  main.owner = owner;
  const gate = visitTile(w, town);
  [helper.x, helper.y, helper.z] = [gate % w.size, Math.floor(gate / w.size) % w.size, Math.floor(gate / (w.size * w.size))];
  const creature = helper.army.find((x) => x)!.creature;
  helper.army = [{ creature, count: 1 }, null, null, null, null, null, null];
  town.town!.garrison = [{ creature, count: 200 }, null, null, null, null, null, null];
  w.refresh(s);
  return { s, w, town, helper, main };
}

test("a helper whose day begins in a town of ours takes what the town can spare, and without the switch it takes nothing", () => {
  for (const owner of [0, 1]) {
    const { s, w, town, helper, main } = morning(owner);
    assert.equal(w.visitBy[w.index(helper.x, helper.y, helper.z)], town.id + 1, "the helper stands in the town");
    const before = armyGold(w, helper.army);
    const stood = armyGold(w, town.town!.garrison);
    assert.ok(stood > 10 * armyGold(w, main.army) || stood > 0);
    atHome(s, w, owner, helper, main);
    if (owner === 0) {
      assert.ok(armyGold(w, helper.army) > before, "with it: the pile goes with the helper");
      assert.ok(armyGold(w, town.town!.garrison) < stood);
    } else {
      assert.equal(armyGold(w, helper.army), before, "without: the garrison stays as it stood");
      assert.equal(armyGold(w, town.town!.garrison), stood);
    }
  }
});

test("the main hero's own morning is not this rule's, nor a hero's up in the garrison", () => {
  const { s, w, town, helper } = morning(0);
  const stood = armyGold(w, town.town!.garrison);
  atHome(s, w, 0, helper, helper);
  assert.equal(armyGold(w, town.town!.garrison), stood, "the main hero: plan/index.ts settle takes for it");
  helper.garrison = town.id;
  atHome(s, w, 0, helper, undefined);
  assert.equal(armyGold(w, town.town!.garrison), stood);
});
