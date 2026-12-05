// The New AI plays for the map's special victory when the scenario lets the computer win by it too (fresh/victory.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { Obj, buildGameData, createAdventure, findPaths, generateRandomMap, nextAiPlayer, playAiTurn, randomMapName } from "../src/index.ts";
import { fakeRes } from "../../../tools/shots/fake.ts";

const files = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits"] as const;
const data = buildGameData(Object.fromEntries(files.map((f) => [f, fakeRes(`${f}.txt`)!])) as Record<(typeof files)[number], Uint8Array>);

function game(seed: number) {
  const o = { size: 36, players: 2, humans: 0, monsters: 1, seed };
  const { state: s, world: w } = createAdventure(generateRandomMap(data, o), data, { seed, mapFile: randomMapName(o), controllers: ["ai", "ai"] });
  for (const p of s.players) if (p.controller === "ai") p.personality = "fresh";
  return { s, w };
}

/** The weakest monster furthest from Red's hero made the map's monster to beat; the day it falls (99: not in 3 weeks). */
function race(seed: number, goal: boolean) {
  const { s, w } = game(seed);
  const h = s.heroes.find((x) => x.owner === 0 && !x.removed)!;
  const paths = findPaths(w, s, { ...h, movement: 1e6 });
  const at = (o: { x: number; y: number; z: number }) => paths.get(w.index(o.x, o.y, o.z))?.cost ?? -1;
  const weak = s.objects.filter((o) => o.type === Obj.MONSTER && !o.removed && at(o) >= 0 && (w.creatures[o.subid]?.level ?? 9) <= 2);
  const art = weak.sort((a, b) => at(b) - at(a))[0];
  if (!art) return undefined;
  s.conditions = { victory: { type: 7, allowNormal: true, appliesToAI: goal, object: art.id }, loss: { type: -1 }, contested: true };
  while (s.day <= 21 && !art.removed && s.winner === undefined) {
    const p = nextAiPlayer(s);
    if (p < 0) break;
    playAiTurn(s, w, p);
  }
  return art.removed ? s.day : 99;
}

test("with a monster to beat as the map's victory, the computer goes for it", () => {
  let tried = 0;
  for (const seed of [1, 2, 3]) {
    const free = race(seed, false);
    const goal = race(seed, true);
    if (free === undefined || goal === undefined) continue;
    tried++;
    assert.ok(goal <= free && goal < 99, `seed ${seed}: beaten on day ${goal} with the goal, ${free} without`);
  }
  assert.ok(tried > 0, "a map with a monster to walk to");
});
