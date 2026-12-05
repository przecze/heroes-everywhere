// Several armies (plan/armies.ts PL_ARMIES, built and off): a hero beside the main army with troops the main hero's
// seven slots cannot take (another faction's) leads an army of its own; one with troops the main hero takes stays a
// helper; leaders never hand each other their armies. Seat 1 plays without the switch: one main hero, as before.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeRes } from "../../../tools/shots/fake.ts";

// (The switch is read as the plan loads: this file, a process of its own, sets it first.)
process.env.PL_ARMIES = "2";
process.env.PL_OFF_ARMIES = "1";
const { TOWNS, buildGameData, createAdventure, generateRandomMap, parseRandomMapName } = await import("../src/index.ts");
const { leaderFor, leadersOf, leads } = await import("../src/adventure/plan/armies.ts");
const { mindOf } = await import("../src/adventure/plan/mind.ts");
const { visitTile } = await import("../src/adventure/world.ts");

const files = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits"] as const;
const data = buildGameData(Object.fromEntries(files.map((f) => [f, fakeRes(`${f}.txt`)!])) as Record<(typeof files)[number], Uint8Array>);

/** A seat's main hero in its town's gate with seven stacks of its town's kinds, each worth 100,000; beside it a second
 * hero with six stacks of other towns' seventh level, each worth 60,000 (`foreign`: none would be among the main army's
 * best seven), or the same of the main hero's own seventh level (it would join the main army's stack). */
function kingdom(owner: number, foreign: boolean) {
  const name = "random:36:4:1:1:5";
  const map = generateRandomMap(data, parseRandomMapName(name)!);
  const { state: s, world: w } = createAdventure(map, data, { seed: 3, mapFile: name, controllers: map.players.map((p) => (p.canHuman || p.canComputer ? "ai" : "none")) });
  s.current = owner;
  const town = s.objects.find((o) => o.town && !o.removed && o.owner === owner)!;
  const main = s.heroes.find((h) => !h.removed && h.owner === owner && h.x !== undefined)!;
  const second = s.heroes.find((h) => !h.removed && h.owner === (owner + 2) % 4 && h.x !== undefined)!;
  const gate = visitTile(w, town);
  const [x, y, z] = [gate % w.size, Math.floor(gate / w.size) % w.size, Math.floor(gate / (w.size * w.size))];
  [main.x, main.y, main.z] = [x, y, z];
  [second.x, second.y, second.z, second.owner] = [x, y + 1, z, owner];
  const worth = (creature: number, gold: number) => ({ creature, count: Math.ceil(gold / Math.max(1, data.creatures[creature].aiValue)) });
  main.army = TOWNS[town.subid].creatures.slice(0, 7).map(([base]) => worth(base, 100_000));
  const kinds = foreign ? Object.entries(TOWNS).filter(([k]) => Number(k) !== town.subid).slice(0, 6).map(([, info]) => info.creatures[6][0]) : [TOWNS[town.subid].creatures[6][0]];
  second.army = [...kinds.map((creature) => worth(creature, foreign ? 60_000 : 360_000)), null, null, null, null, null, null, null].slice(0, 7);
  for (const o of s.objects) if (o.town && !o.removed && o.owner === owner) o.town.garrison = [null, null, null, null, null, null, null];
  mindOf(s, owner).main = main.id;
  w.refresh(s);
  return { s, w, main, second };
}

test("another faction's army beside the main hero leads on its own; the main hero's own kinds stay a helper; off: one main hero", () => {
  for (const owner of [0, 1]) {
    const { s, w, main, second } = kingdom(owner, true);
    const leaders = leadersOf(s, w, owner, mindOf(s, owner), main).map((h) => h.id);
    if (owner === 0) {
      assert.deepEqual(leaders, [main.id, second.id], "with it: the second hero leads the troops the main cannot take");
      assert.ok(leads(s, owner, second.id) && leads(s, owner, main.id), "and neither hands its army to the other");
      assert.equal(leaderFor(s, w, second, leadersOf(s, w, owner, mindOf(s, owner), main))?.id, second.id, "a leader's day is a main hero's");
    } else {
      assert.deepEqual(leaders, [main.id], "without: the main hero alone");
      assert.ok(!leads(s, owner, second.id));
    }
  }
  const { s, w, main } = kingdom(0, false);
  assert.deepEqual(leadersOf(s, w, 0, mindOf(s, 0), main).map((h) => h.id), [main.id], "troops the main hero takes raise no leader");
});
