// The forecast's army is the army that fights (plan/forecast.ts PL_SEVEN, built and off): a creature a town sells
// counts what it adds to the best seven stacks of the main army, and one that adds nothing is not bought in thought.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeRes } from "../../../tools/shots/fake.ts";

// (The switch is read as the plan loads: this file, a process of its own, sets it first. Seat 1 plays without it.)
process.env.PL_SEVEN = "1";
process.env.PL_OFF_SEVEN = "1";
const { TOWNS, buildGameData, createAdventure, generateRandomMap, parseRandomMapName } = await import("../src/index.ts");
const { forecast } = await import("../src/adventure/plan/forecast.ts");
const { mindOf } = await import("../src/adventure/plan/mind.ts");
const { dwellingId } = await import("../src/adventure/town.ts");

const files = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits"] as const;
const data = buildGameData(Object.fromEntries(files.map((f) => [f, fakeRes(`${f}.txt`)!])) as Record<(typeof files)[number], Uint8Array>);

/** A seat's town with its first dwelling and twenty of its creatures on offer, gold to buy them, and its main hero. */
function kingdom(owner: number) {
  const name = "random:36:2:1:1:5";
  const map = generateRandomMap(data, parseRandomMapName(name)!);
  const { state: s, world: w } = createAdventure(map, data, { seed: 3, mapFile: name, controllers: map.players.map((p) => (p.canHuman || p.canComputer ? "ai" : "none")) });
  s.current = owner;
  const town = s.objects.find((o) => o.town && !o.removed && o.owner === owner)!;
  const main = s.heroes.find((h) => !h.removed && h.owner === owner)!;
  mindOf(s, owner).main = main.id;
  town.town!.built = [...new Set([...town.town!.built, dwellingId(0)])].sort((a, b) => a - b);
  town.town!.available = town.town!.available.map((_, l) => (l === 0 ? 20 : 0));
  s.players[owner].resources = [0, 0, 0, 0, 0, 0, 100000];
  w.refresh(s);
  return { s, w, town, main };
}

const today = { from: 0, w: [1] };

test("seven better kinds in the main army: the town's first-level creatures add nothing and are not counted; without the switch they are", () => {
  for (const owner of [0, 1]) {
    const { s, w, town, main } = kingdom(owner);
    // (Seven kinds of other towns' seventh level, a hundred each: nothing this town sells stands among them.)
    const others = Object.entries(TOWNS).filter(([k]) => Number(k) !== town.subid).slice(0, 7).map(([, info]) => info.creatures[6][0]);
    assert.equal(others.length, 7);
    main.army = others.map((creature) => ({ creature, count: 100 }));
    const f = forecast(s, w, owner, [], today, 0);
    if (owner === 0) assert.equal(f.army[0], 0, "with it: nothing that fights was bought");
    else assert.ok(f.army[0] > 0, "without: every creature on offer counts");
  }
});

test("a main army of the town's own kinds: what the town sells joins it and counts in full, as without the switch", () => {
  const got: number[] = [];
  for (const owner of [0, 1]) {
    const { s, w, town, main } = kingdom(owner);
    main.army = [{ creature: TOWNS[town.subid].creatures[0][1] ?? TOWNS[town.subid].creatures[0][0], count: 5 }, null, null, null, null, null, null];
    got.push(forecast(s, w, owner, [], today, 0).army[0] / (w.creatures[TOWNS[town.subid].creatures[0][0]]?.aiValue ?? 1));
  }
  assert.ok(got[0] > 0);
  assert.equal(got[0], got[1], "twenty creatures bought either way");
});
