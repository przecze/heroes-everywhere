// The stops a computer hero's route runs on past (plan/pass.ts): a mine of its own, as a garrison of its own.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildGameData, createAdventure, generateRandomMap, parseRandomMapName } from "../src/index.ts";
import { findPaths } from "../src/adventure/movement.ts";
import { stopPass } from "../src/adventure/plan/pass.ts";
import { Obj } from "../src/adventure/types.ts";
import { visitTile } from "../src/adventure/world.ts";
import { fakeRes } from "../../../tools/shots/fake.ts";
import { firstLeg, wayStops } from "../src/adventure/plan/toward.ts";
import { bandWeights } from "../src/adventure/plan/fight.ts";
import { applyAdventureAction, generateScene } from "../src/index.ts";
import type { Look } from "../src/adventure/plan/graph.ts";
import type { PathNode } from "../src/adventure/movement.ts";

const files = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits"] as const;
const data = buildGameData(Object.fromEntries(files.map((f) => [f, fakeRes(`${f}.txt`)!])) as Record<(typeof files)[number], Uint8Array>);

test("a route runs on past a mine of the hero's own, and ends at anyone else's (the owner's Sawmill in a pass, 2026-11-20)", () => {
  const name = "random:36:2:1:1:5";
  const map = generateRandomMap(data, parseRandomMapName(name)!);
  const { state: s, world: w } = createAdventure(map, data, { seed: 3, mapFile: name, controllers: map.players.map((p) => (p.canHuman || p.canComputer ? "ai" : "none")) });
  const h = s.heroes.find((x) => !x.removed && x.owner >= 0)!;
  // (A mine on the hero's level its routes reach with no guard on its entrance.)
  const paths = findPaths(w, s, { ...h, movement: 1e6 });
  const mine = s.objects.find((o) => !o.removed && o.type === Obj.MINE && o.z === h.z && paths.has(visitTile(w, o)) && !w.guardedBy[visitTile(w, o)]);
  assert.ok(mine, "the map has a mine in the hero's reach");
  const gate = visitTile(w, mine);
  mine.owner = -1;
  assert.equal(stopPass(w, s, h, gate), false, "nobody's mine is a stop like any other");
  mine.owner = s.players.find((p) => p.color !== h.owner)!.color;
  assert.equal(stopPass(w, s, h, gate), false, "a rival's mine too");
  mine.owner = h.owner;
  assert.equal(stopPass(w, s, h, gate), true, "its own mine is walked onto and on past");
  // (The search goes on from the entrance when told it may: every tile it reached before is still reached, none dearer.)
  const through = findPaths(w, s, { ...h, movement: 1e6 }, false, (i) => stopPass(w, s, h, i));
  for (const [i, n] of paths) assert.ok((through.get(i)?.cost ?? Infinity) <= n.cost, `tile ${i} is no further with the mine passable`);
  assert.ok(through.size >= paths.size);
});

test("the walk toward a far town fights the guard on its way as any route does (a main army stood six days before 175 Master Gremlins it beat at every count, 2026-11-26)", () => {
  // The way's tiles from the edge of the known ground (50) back to the first step (10); one guard holds 30 and 40.
  const way = [50, 40, 30, 20, 10];
  const guard = { id: 7 };
  const guardAt = (k: number) => (k === 30 || k === 40 ? guard : undefined);
  const on = process.env.PL_TOWARDFIGHTS !== "0";
  assert.deepEqual(wayStops(way, 0, () => false, guardAt, () => 907, on), { step: 30, toll: 907 }, "onto the first guarded tile, the guard paid for once");
  assert.equal(wayStops(way, 0, () => false, guardAt, () => undefined, on).toll, -Infinity, "a guard it would not fight: the way is not walked");
  // (Standing on the tile before the guard already: the walk has a step, the fight. Before, it had none, and the hero went elsewhere.)
  assert.deepEqual(wayStops([40, 30], 20, () => false, guardAt, () => -1893, on), { step: 30, toll: -1893 });
  assert.deepEqual(wayStops(way, 0, (k) => k === 20, () => undefined, () => 0, on), { step: 20, toll: 0 }, "no guard: where any walk stops (a gate's entrance)");
  assert.deepEqual(wayStops(way, 0, () => false, guardAt, () => 907, false), { step: 20, toll: 0 }, "the walk as it was: the tile before the guard, nothing paid");
});

test("a walk along the routes is ordered a stop at a time: into a garrison on its way, ours or a rival's, and on from there (a main hero called home stood still behind its own garrison, 2026-11-27)", () => {
  const map = generateScene(data, { kind: "object", id: Obj.GARRISON, sub: 0 });
  const { state: s, world: w } = createAdventure(map, data, { seed: 1, mapFile: "scene:object-33-0", controllers: ["ai", "ai"] });
  const h = s.heroes.find((x) => x.owner === 0 && !x.removed)!;
  const g = s.objects.find((o) => o.type === Obj.GARRISON)!;
  g.army = [null, null, null, null, null, null, null];
  const gate = visitTile(w, g);
  const start = w.index(h.x, h.y, h.z);
  // The routes' way from the hero into the garrison, as the game's own search finds it, and two tiles on behind it:
  // what the routes (heroes.ts `through`) add and the game's move does not.
  const plain = findPaths(w, s, { ...h, movement: 1e6 });
  assert.ok(plain.has(gate), "the garrison's entrance is in the hero's reach");
  const routes = new Map<number, PathNode>(plain);
  const [far, home] = [...plain.keys()].filter((i) => i !== start && i !== gate && !w.visitBy[i] && !w.guardedBy[i] && !w.heroAt[i]).slice(-2);
  routes.set(far, { ...plain.get(gate)!, cost: plain.get(gate)!.cost + 100, prev: gate });
  routes.set(home, { ...plain.get(gate)!, cost: plain.get(gate)!.cost + 200, prev: far });
  const l = { s, w, h, guards: new Map() } as unknown as Look;
  g.owner = 0;
  assert.equal(firstLeg(l, routes, start, home), gate, "a garrison of ours: walked into, the way on is the next order");
  g.owner = 1;
  assert.equal(firstLeg(l, routes, start, home), gate, "a rival's garrison the routes go through: the walk stops in it");
  assert.equal(firstLeg(l, routes, gate, home), home, "from inside it, straight on");
  // The game takes the order to the stop; a garrison standing empty changes hands.
  h.movement = 1e6;
  assert.ok(applyAdventureAction(s, w, { type: "move", hero: h.id, to: firstLeg(l, routes, start, home) }, 0));
  assert.equal(w.index(h.x, h.y, h.z), gate);
  assert.equal(g.owner, 0);
  // A rival's garrison is a guard of the walk toward a far town, at its toll (wayStops), and of a scout's search.
  const on = process.env.PL_TOWARDFIGHTS !== "0";
  assert.deepEqual(wayStops([50, 40, 30, 20, 10], 0, () => false, (k) => (k === 30 ? g : undefined), () => 0, on), { step: on ? 30 : 20, toll: 0 });
});

test("a pack is as many as its creature comes in: the band's counts weigh by the creature's own range, grown by the weeks (26,457 guards on the bundled maps, 2026-11-26)", () => {
  const pack = [20, 30, 39, 49];
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  // Wolf Riders come 16 to 30: a pack of them in the first week is 20 to 30. The two upper counts are left what a
  // count set by the map's maker would give them.
  const riders = bandWeights(pack, [16, 30], 0);
  assert.ok(Math.abs(sum(riders) - 1) < 1e-9, "the weights are a whole");
  assert.ok(riders[0] > 0.4 && riders[1] > 0.4, `mostly the two lower counts (${riders.map((x) => x.toFixed(2))})`);
  assert.ok(riders[2] < 0.05 && riders[3] < 0.03 && riders[3] > 0, "the top is unlikely, and never out of sight");
  // Five weeks on they have grown by a tenth a week, 25 to 48: the upper counts weigh again.
  const later = bandWeights(pack, [16, 30], 5);
  assert.ok(later[2] > 0.25 && later[3] > 0.1, `grown (${later.map((x) => x.toFixed(2))})`);
  // Peasants come 20 to 50: the whole band, each count by the counts it stands for.
  const peasants = bandWeights(pack, [20, 50], 0);
  assert.ok(Math.abs(peasants[0] - peasants[3]) < 0.01 && Math.abs(peasants[1] - peasants[2]) < 0.01);
  // "Lots" of Iron Golems (12 to 20) are never 10.
  const golems = bandWeights([10, 13, 16, 19], [12, 20], 0);
  assert.ok(golems[0] < 0.03 && golems[3] > 0.2, `${golems.map((x) => x.toFixed(2))}`);
  // A pack of Sea Witches (8 to 16) is no stack left random: the band evenly.
  const witches = bandWeights(pack, [8, 16], 0);
  assert.deepEqual(witches.map((x) => +x.toFixed(3)), peasants.map((x) => +x.toFixed(3)));
  // In their fourth week (10 to 21) the range just reaches the band: more likely a set count than before, the band's bottom weighing more.
  const grown = bandWeights(pack, [8, 16], 3);
  assert.ok(grown[0] > witches[0] && grown[3] > 0.04, `${grown.map((x) => x.toFixed(2))}`);
});
