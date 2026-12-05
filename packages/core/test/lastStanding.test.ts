// The last player (or team) standing wins, even on a map whose own victory has normal victory off
// (2026-11-14: "we count eliminating other player as win"; A Warm and Familiar Place never ended before).
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildGameData, checkGameEnd, createAdventure, generateRandomMap, randomMapName } from "../src/index.ts";
import { fakeRes } from "../../../tools/shots/fake.ts";

const files = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits"] as const;
const data = buildGameData(Object.fromEntries(files.map((f) => [f, fakeRes(`${f}.txt`)!])) as Record<(typeof files)[number], Uint8Array>);

test("eliminating the last rival wins even when the map's victory has normal victory off", () => {
  const o = { size: 36, players: 2, humans: 0, monsters: 1, seed: 1 };
  const { state: s, world: w } = createAdventure(generateRandomMap(data, o), data, { seed: 1, mapFile: randomMapName(o), controllers: ["ai", "ai"] });
  // A Warm and Familiar Place's condition: 500 of one creature, normal victory off, not open to the computer.
  s.conditions = { victory: { type: 1, allowNormal: false, appliesToAI: false, creature: 43, amount: 500 }, loss: { type: -1 }, contested: true };
  const blue = s.players.find((p) => p.color !== 0)!.color;
  for (const x of s.objects) if (x.town && x.owner === blue) x.owner = 0;
  for (const h of s.heroes) if (h.owner === blue) h.removed = true;
  checkGameEnd(s, w);
  assert.equal(s.winner, 0);
});

test("a player without a town has a week to take one, from the first day too", () => {
  const o = { size: 36, players: 2, humans: 0, monsters: 1, seed: 1 };
  const map = generateRandomMap(data, o);
  const { state: s, world: w } = createAdventure(map, data, { seed: 1, mapFile: randomMapName(o), controllers: ["ai", "ai"] });
  const blue = s.players.find((p) => p.color !== 0)!;
  for (const x of s.objects.filter((x) => x.town && x.owner === blue.color)) x.owner = -1;
  checkGameEnd(s, w);
  assert.equal(blue.alive, true);
  assert.equal(blue.townlessSince, 1);
  assert.equal(blue.noTown, true);
  s.day = 8;
  checkGameEnd(s, w);
  assert.equal(blue.alive, false);
});

test("a campaign scenario with an objective of its own doesn't end with nobody left to fight (2026-11-25, To Strive, To Seek)", () => {
  const o = { size: 36, players: 2, humans: 0, monsters: 1, seed: 1 };
  const { state: s, world: w } = createAdventure(generateRandomMap(data, o), data, { seed: 1, mapFile: randomMapName(o), controllers: ["ai", "ai"] });
  s.mapFile = "campaign:final#8";
  // To Strive, To Seek's file: acquire the Helm (36), normal victory allowed beside it; the Helm lies on the map.
  s.conditions = { victory: { type: 0, allowNormal: true, appliesToAI: false, artifact: 36 }, loss: { type: -1 }, contested: true };
  const helm = { ...s.objects.find((x) => !x.town)!, id: s.objects.length, type: 5, subid: 36, removed: false };
  s.objects.push(helm);
  const blue = s.players.find((p) => p.color !== 0)!.color;
  for (const x of s.objects) if (x.town && x.owner === blue) x.owner = 0;
  for (const h of s.heroes) if (h.owner === blue) h.removed = true;
  checkGameEnd(s, w);
  assert.equal(s.winner, undefined, "the Helm is still to find");
  // The Helm gone for good (no hero has it, it lies nowhere): the last one standing wins after all.
  helm.removed = true;
  checkGameEnd(s, w);
  assert.equal(s.winner, 0);
});
