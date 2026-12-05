// Map objects whose contents the original rolls per object (VCMI's rewardable configs and CGScholar, CBank): the
// Tree of Knowledge's price, the Scholar's three kinds, the Fountain of Fortune's weekly luck, the Pyramid's spell.
// On stand-in game files.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeRes } from "../../../tools/shots/fake.ts";
import { type AdvObject, applyAdventureAction, buildGameData, createAdventure, generateRandomMap, parseRandomMapName, visit } from "../src/index.ts";
import { treeKind, treeKindRoll } from "../src/adventure/rewardable.ts";

const FILES = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits"] as const;
const data = buildGameData(Object.fromEntries(FILES.map((f) => [f, fakeRes(`${f}.txt`)!])) as Record<(typeof FILES)[number], Uint8Array>);

function game(extraTrees = 0) {
  const map = generateRandomMap(data, parseRandomMapName("random:36:2:2:0:5")!);
  const like = map.objects.find((m) => m.id === 101) ?? map.objects.find((m) => m.id !== 34 && m.id !== 70)!;
  for (let i = 0; i < extraTrees; i++) map.objects.push({ ...like, id: 102, subid: 0, data: {} });
  const { state: s, world: w } = createAdventure(map, data, { seed: 5, mapFile: "random", controllers: ["human", "human"] });
  const h = s.heroes.find((x) => !x.removed && x.garrison === undefined)!;
  const make = (type: number, subid = 0, extra: Partial<AdvObject> = {}) => {
    const o: AdvObject = { id: s.objects.length, type, subid, def: "", x: 0, y: 0, z: 0, block: [255, 255, 255, 255, 255, 255], visit: [0, 0, 0, 0, 0, 0], flat: false, owner: -1, ...extra };
    s.objects.push(o);
    return o;
  };
  return { s, w, h, make };
}

test("a Tree of Knowledge is free, 2,000 gold or 10 gems, a third each, decided per tree when the map starts", () => {
  assert.deepEqual([0, 33, 34, 66, 67, 99].map(treeKindRoll), [0, 0, 1, 1, 2, 2]);
  const { s, w } = game(60);
  const trees = s.objects.filter((o) => o.type === 102);
  assert.ok(trees.length >= 60);
  const kinds = [0, 1, 2].map((k) => trees.filter((o) => treeKind(w, o) === k).length);
  for (const n of kinds) assert.ok(n >= 8, `every kind on the map: ${kinds}`);
  // The same game again: the same trees (no roll at the visit, none taken from the game's own dice).
  const again = game(60);
  assert.deepEqual(again.s.objects.filter((o) => o.type === 102).map((o) => treeKind(again.w, o)), trees.map((o) => treeKind(w, o)));
  assert.equal(again.s.rng, s.rng, "the game's dice untouched by the trees");
});

test("a paying tree asks for its price and takes it; one the hero can't pay for says so", () => {
  const { s, w, h, make } = game();
  const gold = make(102, 0, { data: { treeKind: 1 } });
  s.players[h.owner].resources[6] = 2500;
  h.levelUps = [];
  const lvl = h.level;
  const asked = visit(s, w, h, gold);
  assert.ok(asked.some((e) => e.e === "offer"), "asks first");
  applyAdventureAction(s, w, { type: "answerOffer", hero: h.id, accept: true }, h.owner);
  assert.equal(h.level, lvl + 1);
  assert.equal(s.players[h.owner].resources[6], 500);
  const gems = make(102, 0, { data: { treeKind: 2 } });
  s.players[h.owner].resources[5] = 3;
  visit(s, w, h, gems);
  assert.equal(h.level, lvl + 1, "no gems, no level");
  assert.ok(gems.scouted?.includes(h.owner), "its player knows it now");
});

test("the Scholar teaches a primary skill, a secondary skill or a spell, a third each", () => {
  const kinds = [0, 0, 0];
  for (let i = 0; i < 60; i++) {
    const { s, w, h, make } = game();
    s.rng = (s.rng + i * 7919) | 0;
    h.spells = [];
    h.skills = [[7, 3]]; // Expert Wisdom: any spell can be learned
    const o = make(81);
    const asked = visit(s, w, h, o).some((e) => e.e === "offer");
    assert.equal(asked, o.data!.kind === 1, "only a secondary skill is asked (HotA: it may be turned down)");
    if (asked) applyAdventureAction(s, w, { type: "answerOffer", hero: h.id, accept: true }, h.owner);
    kinds[Number(o.data!.kind)]++;
    if (o.data!.kind === 2) assert.ok(h.spells.includes(Number(o.data!.value)), "learned the spell");
    if (i > 20 && kinds.every((n) => n > 0)) break;
  }
  assert.ok(kinds.every((n) => n > 0), `all three kinds: ${kinds}`);
});

test("a Scholar's spell a hero can't learn is +1 to a primary skill instead", () => {
  const { s, w, h, make } = game();
  delete h.spells;
  const prim = h.primary.reduce((a, b) => a + b, 0);
  const o = make(81, 0, { data: { kind: 2, value: 15, fallback: 1 } });
  visit(s, w, h, o);
  assert.equal(h.primary.reduce((a, b) => a + b, 0), prim + 1);
  assert.ok(o.removed);
});

test("a Scholar's secondary skill may be turned down (HotA): the Scholar goes all the same", () => {
  const { s, w, h, make } = game();
  const skills = JSON.stringify(h.skills);
  const o = make(81, 0, { data: { kind: 1, value: 2 } });
  assert.ok(visit(s, w, h, o).some((e) => e.e === "offer"));
  applyAdventureAction(s, w, { type: "answerOffer", hero: h.id, accept: false }, h.owner);
  assert.equal(JSON.stringify(h.skills), skills, "nothing learned");
  assert.ok(o.removed, "gone");
});

test("Learning from a map object gives a level at once (HotA), worth the step to the next level", () => {
  const { s, w, h, make } = game();
  h.skills = [];
  h.levelUps = [];
  h.level = 3;
  h.experience = 2500; // level 3 is 2,000, level 4 3,200: the step is 1,200, whatever the hero had
  const o = make(81, 0, { data: { kind: 1, value: 21 } }); // Learning
  visit(s, w, h, o);
  applyAdventureAction(s, w, { type: "answerOffer", hero: h.id, accept: true }, h.owner);
  assert.deepEqual(h.skills, [[21, 1]]);
  assert.equal(h.level, 4);
  assert.equal(h.experience, 3700);
});

test("the Fountain of Fortune gives every visitor the same luck all week, rolled again the next", () => {
  const { s, w, make } = game();
  const o = make(30);
  const lucks = new Set<number>();
  const heroes = s.heroes.filter((x) => !x.removed).slice(0, 2);
  for (let week = 0; week < 12; week++) {
    s.day = week * 7 + 1;
    const seen = heroes.map((h) => {
      h.temp = undefined;
      h.timed = [];
      visit(s, w, h, o);
      return (o.data!.fortune as { luck: number }).luck;
    });
    assert.equal(seen[0], seen[1], "one luck for the week");
    lucks.add(seen[0]);
  }
  assert.ok(lucks.size > 1, "a new roll each week");
});

test("Favorable Winds: a boat pays two thirds between two such tiles, and no magic ground counts under them (HotA)", async () => {
  const { moveCost } = await import("../src/adventure/movement.ts");
  const { groundPatch } = await import("../src/adventure/grounds.ts");
  const { s, w, h } = game();
  const at = (x: number) => ({ x, y: 1, z: 0 });
  for (const x of [1, 2, 3]) Object.assign(w.tile(at(x))!, { terrain: 8, road: 0 });
  h.boat = 0;
  h.airship = undefined;
  const plain = moveCost(w, s, h, at(1), at(2));
  w.tile(at(1))!.flags |= 128;
  w.tile(at(2))!.flags |= 128;
  assert.equal(moveCost(w, s, h, at(1), at(2)), Math.floor((plain * 2) / 3));
  assert.equal(moveCost(w, s, h, at(2), at(3)), plain, "only from one windy tile to another");
  // Two grounds stacked: the topmost (drawn last) counts; under the winds, none.
  w.map.objects.push({ ...at(3), template: -1, id: 21, subid: 0 } as (typeof w.map.objects)[number]);
  w.map.objects.push({ ...at(3), template: -1, id: 46, subid: 0 } as (typeof w.map.objects)[number]);
  assert.equal(groundPatch(w, at(3))?.field, "magic_plains");
  assert.equal(groundPatch(w, at(2)), undefined);
});
