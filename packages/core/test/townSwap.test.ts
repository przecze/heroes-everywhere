// A hero in a town of ours leads the best seven stacks of its army and the town's troops (plan/army.ts PL_SWAP, built
// and off): with seven kinds of its own it took nothing, and now its weakest stack changes places with a better one.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeRes } from "../../../tools/shots/fake.ts";

// (The switch is read as the plan loads: this file, a process of its own, sets it first. Seat 1 plays without it.)
process.env.PL_SWAP = "1";
process.env.PL_OFF_SWAP = "1";
process.env.PL_OFF_GRAND = "1"; // (the grand strategy, on by default, swaps so too: the seat without the switch plays without both)
const { TOWNS, buildGameData, createAdventure, generateRandomMap, parseRandomMapName } = await import("../src/index.ts");
const { takeTown } = await import("../src/adventure/plan/garrison.ts");
const { bestSeven, gainWith } = await import("../src/adventure/plan/army.ts");
const { armyGold } = await import("../src/adventure/plan/fight.ts");
const { visitTile } = await import("../src/adventure/world.ts");

const files = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits"] as const;
const data = buildGameData(Object.fromEntries(files.map((f) => [f, fakeRes(`${f}.txt`)!])) as Record<(typeof files)[number], Uint8Array>);

/** A seat's hero in its town's gate with one creature of each of the town's seven kinds; the garrison holds ten of an eighth, better kind. */
function atTheGate(owner: number) {
  const name = "random:36:2:1:1:5";
  const map = generateRandomMap(data, parseRandomMapName(name)!);
  const { state: s, world: w } = createAdventure(map, data, { seed: 3, mapFile: name, controllers: map.players.map((p) => (p.canHuman || p.canComputer ? "ai" : "none")) });
  s.current = owner;
  const town = s.objects.find((o) => o.town && !o.removed && o.owner === owner)!;
  const h = s.heroes.find((x) => !x.removed && x.owner === owner)!;
  const gate = visitTile(w, town);
  [h.x, h.y, h.z] = [gate % w.size, Math.floor(gate / w.size) % w.size, Math.floor(gate / (w.size * w.size))];
  const kinds = TOWNS[town.subid].creatures;
  h.army = kinds.slice(0, 7).map(([base]) => ({ creature: base, count: 1 }));
  const better = kinds[6][1]!;
  town.town!.garrison = [{ creature: better, count: 10 }, null, null, null, null, null, null];
  w.refresh(s);
  return { s, w, town, h, better, weakest: kinds[0][0] };
}

test("seven kinds of its own and a better stack in the garrison: the weakest changes places with it, and without the switch nothing moves", () => {
  for (const owner of [0, 1]) {
    const { s, w, town, h, better, weakest } = atTheGate(owner);
    const before = armyGold(w, h.army);
    const pile = armyGold(w, town.town!.garrison);
    assert.ok(gainWith(w, h.army, town.town!.garrison) > 0, "the best seven of both are worth more than the army");
    assert.ok(bestSeven(w, h.army, town.town!.garrison).some((x) => x.creature === better));
    takeTown(s, w, owner, h, town);
    if (owner === 0) {
      assert.ok(h.army.some((x) => x?.creature === better && x.count === 10), "with it: the hero leads the garrison's stack");
      assert.ok(town.town!.garrison.some((x) => x?.creature === weakest && x.count === 1), "and its weakest stands in the garrison");
      assert.ok(armyGold(w, h.army) > before);
      assert.equal(h.army.filter((x) => x).length, 7);
    } else {
      assert.equal(armyGold(w, h.army), before, "without: seven full slots take nothing");
      assert.equal(armyGold(w, town.town!.garrison), pile);
    }
  }
});

test("a stack no better in the field stays where it is", () => {
  const { s, w, town, h, weakest } = atTheGate(0);
  // (The garrison's pile is now two of the hero's weakest kind's upgrade: a few gold more, no trade for a seventh-level creature.)
  const kinds = TOWNS[town.subid].creatures;
  h.army = [...kinds.slice(1, 7).map(([base]) => ({ creature: base, count: 5 })), { creature: kinds[6][1]!, count: 5 }];
  town.town!.garrison = [{ creature: weakest, count: 1 }, null, null, null, null, null, null];
  const before = JSON.stringify(h.army);
  takeTown(s, w, 0, h, town);
  assert.equal(JSON.stringify(h.army), before);
});
