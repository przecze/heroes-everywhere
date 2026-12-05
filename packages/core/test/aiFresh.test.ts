// The fresh adventure AI (docs/fresh-ai.md): it plays a computer's days on its own, picked as the "New AI" personality.
import assert from "node:assert/strict";
import { test } from "node:test";
import { B, buildGameData, createAdventure, generateRandomMap, parseRandomMapName } from "../src/index.ts";
import { engineOf } from "../src/adventure/aiRoles.ts";
import { chainTo } from "../src/adventure/fresh/economy.ts";
import { townInfo } from "../src/adventure/buildings.ts";
import { fakeRes } from "../../../tools/shots/fake.ts";

const files = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits"] as const;
const data = buildGameData(Object.fromEntries(files.map((f) => [f, fakeRes(`${f}.txt`)!])) as Record<(typeof files)[number], Uint8Array>);

function solo(name: string) {
  const map = generateRandomMap(data, parseRandomMapName(name)!);
  const first = map.players.findIndex((p) => p.canHuman || p.canComputer);
  const { state: s, world: w } = createAdventure(map, data, { seed: 3, mapFile: name, controllers: map.players.map((_, c) => (c === first ? "ai" : "none")) });
  return { s, w, me: s.players[first] };
}

test("the New AI personality picks the plan engine, on a random map's name too", () => {
  const name = "random:36:2:1:1:4:ai-fresh";
  assert.equal(parseRandomMapName(name)?.ai, "fresh");
  const map = generateRandomMap(data, parseRandomMapName(name)!);
  const { state: s } = createAdventure(map, data, { seed: 1, mapFile: name, controllers: map.players.map((p) => (p.canHuman || p.canComputer ? "ai" : "none")) });
  for (const p of s.players.filter((p) => p.controller === "ai")) assert.equal(engineOf(s, p.color), process.env.AI_NEW ?? "plan");
});

test("a building's chain puts what it needs first", () => {
  const { s } = solo("random:36:2:1:1:5");
  const town = s.objects.find((o) => o.town && townInfo(o))!;
  const chain = chainTo(town, B.CAPITOL)!;
  assert.ok(chain.length > 0 && chain.at(-1) === B.CAPITOL);
  const have = new Set(town.town!.built);
  for (const id of chain) {
    const b = townInfo(town)!.buildings[id];
    if (b.upgrades !== null) assert.ok(have.has(b.upgrades), `${id} before its base ${b.upgrades}`);
    have.add(id);
  }
});
// (The two weeks alone on a map: aiFreshTwoWeeks.test.ts.)
