// The build order across towns (plan/forecast.ts PARALLEL, built and off) and the purse's floor (economy.ts purseFloor,
// for idle gold): a step that waits only for its town's next morning doesn't hold up the towns after it, and the gold
// the plan itself pays out within two weeks is not idle.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Purse } from "../src/adventure/plan/forecast.ts";
import { fakeRes } from "../../../tools/shots/fake.ts";

// (The switch is read as the plan loads and by the seat on first use: this file, a process of its own, sets both first.
// Seat 1 plays without it.)
process.env.PL_PARALLEL = "1";
process.env.PL_OFF_PARALLEL = "1";
const { buildGameData, createAdventure, generateRandomMap, parseRandomMapName } = await import("../src/index.ts");
const { forecast } = await import("../src/adventure/plan/forecast.ts");
const { B, buildingCost } = await import("../src/adventure/town.ts");

const files = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits"] as const;
const data = buildGameData(Object.fromEntries(files.map((f) => [f, fakeRes(`${f}.txt`)!])) as Record<(typeof files)[number], Uint8Array>);

function kingdom(owner: number) {
  const name = "random:36:2:1:1:5";
  const map = generateRandomMap(data, parseRandomMapName(name)!);
  const { state: s, world: w } = createAdventure(map, data, { seed: 3, mapFile: name, controllers: map.players.map((p) => (p.canHuman || p.canComputer ? "ai" : "none")) });
  // Both towns of the map are this seat's, as the map starts them; a full purse.
  const towns = s.objects.filter((x) => x.town && !x.removed).slice(0, 2);
  assert.equal(towns.length, 2);
  for (const o of towns) o.owner = owner;
  s.players[owner].resources = [99, 99, 99, 99, 99, 99, 100000];
  return { s, w, towns };
}
const weights = { from: 0, w: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] };

test("a step waiting for its town's next morning doesn't hold up the next town's step, and without the switch it does", () => {
  for (const [owner, days] of [
    [0, [0, 1, 0]],
    [1, [0, 1, 1]],
  ] as const) {
    const { s, w, towns } = kingdom(owner);
    const [a, b] = towns;
    const steps = [
      { town: a.id, b: B.TOWN_HALL },
      { town: a.id, b: B.MARKETPLACE },
      { town: b.id, b: B.TOWN_HALL },
    ];
    assert.deepEqual(forecast(s, w, owner, steps, weights, 1000).done, days, owner === 0 ? "with it: the second town builds on the first day too" : "without: the second town waits for the first town's second step");
  }
});

test("beside a waiting step a town builds only what leaves that step's cost in the purse", () => {
  const { s, w, towns } = kingdom(0);
  const [a, b] = towns;
  const steps = [
    { town: a.id, b: B.TOWN_HALL },
    { town: a.id, b: B.FORT },
    { town: b.id, b: B.TOWN_HALL },
  ];
  // The Town Hall today, the Fort tomorrow: with gold for the hall and the fort but not a second hall beside them, the
  // other town waits for the fort.
  const [hall, fort] = [buildingCost(w, a, B.TOWN_HALL)[6], buildingCost(w, a, B.FORT)[6]];
  s.players[0].resources[6] = hall + fort + buildingCost(w, b, B.TOWN_HALL)[6] - 1;
  for (const o of towns) o.town!.available = o.town!.available?.map(() => 0);
  const done = forecast(s, w, 0, steps, weights, 1000).done;
  assert.equal(done[0], 0);
  assert.equal(done[1], 1);
  assert.ok(done[2] >= 1, `the second town's hall not on the first day (day ${done[2]})`);
});

test("the purse's floor: what the order and the troops take within two weeks is not idle gold", () => {
  const { s, w, towns } = kingdom(0);
  const [a] = towns;
  const floor = (steps: { town: number; b: number }[]) => {
    const purse: Purse = { days: 14, floor: Infinity };
    forecast(s, w, 0, steps, weights, 1000, undefined, undefined, undefined, false, undefined, purse);
    return purse.floor;
  };
  const none = floor([]);
  assert.ok(none < 100000, "the troops on offer are bought out of it");
  assert.ok(none > 0);
  const withFort = floor([{ town: a.id, b: B.FORT }]);
  assert.ok(withFort <= none - buildingCost(w, a, B.FORT)[6] + 1, `a Fort in the order lowers it by the Fort's gold (${none} -> ${withFort})`);
});
