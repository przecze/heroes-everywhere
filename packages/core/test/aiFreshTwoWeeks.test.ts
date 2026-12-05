// The fresh adventure AI plays two weeks alone on a random map (docs/fresh-ai.md). (Out of `npm test` on 2026-11-21 for
// four minutes: the guards searched their moves inside the AI's own fight estimates. Estimates are played plainly,
// aiSearch.ts guardsSearch, and it takes seconds again.)
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildGameData, createAdventure, generateRandomMap, nextAiPlayer, parseRandomMapName, playAiTurn } from "../src/index.ts";
import { fakeRes } from "../../../tools/shots/fake.ts";

const files = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits"] as const;
const data = buildGameData(Object.fromEntries(files.map((f) => [f, fakeRes(`${f}.txt`)!])) as Record<(typeof files)[number], Uint8Array>);

function solo(name: string) {
  const map = generateRandomMap(data, parseRandomMapName(name)!);
  const first = map.players.findIndex((p) => p.canHuman || p.canComputer);
  const { state: s, world: w } = createAdventure(map, data, { seed: 3, mapFile: name, controllers: map.players.map((_, c) => (c === first ? "ai" : "none")) });
  return { s, w, me: s.players[first] };
}

test("alone on a map for two weeks, the fresh engine builds, hires and its main hero grows", () => {
  const { s, w, me } = solo("random:36:2:1:1:6");
  me.aiEngine = "fresh";
  const town = s.objects.find((o) => o.town && o.owner === me.color)!;
  const built = town.town!.built.length;
  while (s.day <= 14 && s.winner === undefined) {
    const player = nextAiPlayer(s);
    if (player < 0) break;
    playAiTurn(s, w, player);
  }
  assert.ok(s.day > 14, `stuck on day ${s.day}`);
  // (It saves up to a week for the next hall, so fewer, bigger buildings.)
  assert.ok(town.town!.built.length >= built + 3, `only ${town.town!.built.length - built} buildings in two weeks`);
  const heroes = s.heroes.filter((h) => !h.removed && h.owner === me.color);
  assert.ok(heroes.length >= 2, "a second hero hired");
  assert.ok(Math.max(...heroes.map((h) => h.experience)) > 0, "the main hero fought");
});
