// The map editor's patrol on a placed hero: while the computer plays it, the hero keeps within its radius of where it
// was placed (Manhattan, as VCMI's CPathfinderHelper), and with 0 stands still; a person's hero is never bound.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Obj, buildGameData, createAdventure, findPaths, generateRandomMap, nextAiPlayer, playAiTurn, randomMapName } from "../src/index.ts";
import { fakeRes } from "../../../tools/shots/fake.ts";

const files = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits"] as const;
const data = buildGameData(Object.fromEntries(files.map((f) => [f, fakeRes(`${f}.txt`)!])) as Record<(typeof files)[number], Uint8Array>);
const o = { size: 36, players: 2, humans: 1, monsters: 1, seed: 1 };

/** Blue (the computer) gets a hero placed on a free tile near its town, with this patrol. */
function placed(patrol: number, controllers: ("human" | "ai")[] = ["ai", "ai"]) {
  const probe = createAdventure(generateRandomMap(data, o), data, { seed: 1, mapFile: randomMapName(o), controllers });
  const town = probe.state.objects.find((x) => x.town && x.owner === 1)!;
  const w0 = probe.world;
  let spot = -1;
  for (let r = 3; r < 8 && spot < 0; r++)
    for (let dy = -r; dy <= r && spot < 0; dy++)
      for (let dx = -r; dx <= r && spot < 0; dx++) {
        const i = w0.index(town.x + dx, town.y + dy, town.z);
        if (i >= 0 && !w0.blocked(i) && !w0.guardedBy[i] && !w0.heroAt[i] && !w0.visitBy[i] && !probe.state.objects.some((x) => !x.removed && w0.index(x.x, x.y, x.z) === i)) spot = i;
      }
  const x = spot % w0.size;
  const y = Math.floor(spot / w0.size) % w0.size;
  const map = generateRandomMap(data, o);
  const like = map.objects.find((k) => k.id === Obj.TOWN && k.data.owner === 1)!;
  map.objects.push({ ...like, id: Obj.HERO, subid: 0, x: x + 1, y, z: town.z, data: { owner: 1, hero: -1, patrol } });
  const { state: s, world: w } = createAdventure(map, data, { seed: 1, mapFile: randomMapName(o), controllers });
  const h = s.heroes.find((k) => k.owner === 1 && k.x === x && k.y === y)!;
  // (The New AI, as the server seats every computer player: newAiChoices.)
  for (const p of s.players) if (p.controller === "ai") p.personality = "fresh";
  return { s, w, h, x, y };
}

test("a placed hero's patrol is read from the map (255: none)", () => {
  assert.deepEqual(placed(3).h.patrol, { x: placed(3).x, y: placed(3).y, z: placed(3).h.z, r: 3 });
  assert.equal(placed(255).h.patrol, undefined);
});

test("the computer's patrolling hero keeps within its radius for a week; with 0 it stands still", () => {
  for (const r of [0, 2]) {
    const { s, w, h, x, y } = placed(r);
    const paths = findPaths(w, s, h);
    for (const i of paths.keys()) assert.ok(Math.abs((i % w.size) - x) + Math.abs((Math.floor(i / w.size) % w.size) - y) <= r, `route tile within ${r}`);
    while (s.day <= 7 && s.winner === undefined) {
      const p = nextAiPlayer(s);
      if (p < 0) break;
      playAiTurn(s, w, p);
      if (h.removed) break;
      assert.ok(Math.abs(h.x - x) + Math.abs(h.y - y) <= r, `day ${s.day}: (${h.x},${h.y}) within ${r} of (${x},${y})`);
    }
  }
});

test("without a patrol the same hero leaves its spot", () => {
  const { s, w, h, x, y } = placed(255);
  let moved = false;
  while (s.day <= 7 && s.winner === undefined && !moved) {
    const p = nextAiPlayer(s);
    if (p < 0) break;
    playAiTurn(s, w, p);
    moved = h.removed || h.x !== x || h.y !== y;
  }
  assert.ok(moved, "a free hero walks");
});

test("a person's hero with a patrol goes where it likes", () => {
  const { s, w, h } = placed(0, ["human", "human"]);
  assert.ok(findPaths(w, s, h).size > 1);
});
