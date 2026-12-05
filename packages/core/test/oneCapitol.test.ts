// One Capitol a kingdom in the computer's build order (plan/forecast.ts ONE_CAPITOL, built and off): the forecast puts
// up no second Capitol and counts no 4,000 a day for it, and the order keeps no target that can never be built.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeRes } from "../../../tools/shots/fake.ts";

// (The switch is read as the plan loads: this file, a process of its own, sets it first. Seat 1 plays without it.)
process.env.PL_ONECAPITOL = "1";
process.env.PL_OFF_ONECAPITOL = "1";
const { B, buildGameData, createAdventure, generateRandomMap, parseRandomMapName } = await import("../src/index.ts");
const { forecast } = await import("../src/adventure/plan/forecast.ts");
const { plan } = await import("../src/adventure/plan/economy.ts");
const { mindOf } = await import("../src/adventure/plan/mind.ts");
const { chainTo } = await import("../src/adventure/buildChain.ts");
const { cannotBuild } = await import("../src/adventure/town.ts");

const files = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits"] as const;
const data = buildGameData(Object.fromEntries(files.map((f) => [f, fakeRes(`${f}.txt`)!])) as Record<(typeof files)[number], Uint8Array>);

/** A seat with two towns: `capital` with its Capitol, `second` with everything a Capitol asks for but the Capitol. */
function kingdom(owner: number) {
  const name = "random:36:2:1:1:5";
  const map = generateRandomMap(data, parseRandomMapName(name)!);
  const { state: s, world: w } = createAdventure(map, data, { seed: 3, mapFile: name, controllers: map.players.map((p) => (p.canHuman || p.canComputer ? "ai" : "none")) });
  s.current = owner;
  const towns = s.objects.filter((o) => o.town && !o.removed && o.owner >= 0);
  const [capital, second] = [towns.find((o) => o.owner === owner)!, towns.find((o) => o.owner !== owner)!];
  second.owner = owner;
  capital.town!.built = [...new Set([...capital.town!.built, ...chainTo(capital, B.CAPITOL)!])].sort((a, b) => a - b);
  second.town!.built = [...new Set([...second.town!.built, ...chainTo(second, B.CAPITOL)!.slice(0, -1)])].sort((a, b) => a - b);
  for (const o of [capital, second]) o.town!.builtToday = false;
  s.players[owner].resources = [200, 200, 200, 200, 200, 200, 200000];
  w.refresh(s);
  return { s, w, capital, second };
}

const week = { from: 0, w: [1, 1, 1, 1, 1, 1, 1] };

test("the forecast puts up no second Capitol: its step is passed over, as the game passes over it each morning", () => {
  for (const owner of [0, 1]) {
    const { s, w, second } = kingdom(owner);
    assert.equal(cannotBuild(s, w, second, B.CAPITOL), "You already have a Capitol.", "the game's own rule");
    const f = forecast(s, w, owner, [{ town: second.id, b: B.CAPITOL }], week, 0);
    const none = forecast(s, w, owner, [], week, 0);
    if (owner === 0) {
      assert.equal(f.done[0], Infinity, "with it: the step never stands");
      assert.deepEqual(f.army, none.army, "and the order is worth what the empty order is");
    } else assert.equal(f.done[0], 0, "without: the forecast builds it today and counts its gold");
  }
});

test("yesterday's order loses the Capitol that cannot be, and the day's search offers none", () => {
  const { s, w, second } = kingdom(0);
  const mind = mindOf(s, 0);
  mind.order = [[second.id, B.CAPITOL]];
  plan(s, w, 0, mind);
  assert.ok(!(mind.order ?? []).some(([t, b]) => t === second.id && b === B.CAPITOL), `the order still holds it: ${JSON.stringify(mind.order)}`);
});

test("with no Capitol yet, the order holds one town's Capitol at most", () => {
  const { s, w, capital, second } = kingdom(0);
  capital.town!.built = capital.town!.built.filter((b) => b !== B.CAPITOL);
  const mind = mindOf(s, 0);
  mind.order = [[capital.id, B.CAPITOL], [second.id, B.CAPITOL]];
  plan(s, w, 0, mind);
  assert.ok((mind.order ?? []).filter(([, b]) => b === B.CAPITOL).length <= 1, `two Capitols in the order: ${JSON.stringify(mind.order)}`);
});
