// Gold nothing else asks for goes into buildings (plan/idle.ts idleBuilds): which one a town puts up first, and what the
// idle gold never touches. (Sixteen maps to day 28, 2026-11-27: the computers' towns built on 1,032 of 2,033 town-days
// and on 887 more had a building allowed and paid for; a seat with 95,000 gold left dwellings unbuilt.)
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildGameData, createAdventure, generateRandomMap, parseRandomMapName } from "../src/index.ts";
import { idleBuilds } from "../src/adventure/plan/idle.ts";
import { B, buildingCost, cannotBuild, dwellingLevel } from "../src/adventure/town.ts";
import { TOWNS } from "../src/townData.ts";
import { fakeRes } from "../../../tools/shots/fake.ts";

const files = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits"] as const;
const data = buildGameData(Object.fromEntries(files.map((f) => [f, fakeRes(`${f}.txt`)!])) as Record<(typeof files)[number], Uint8Array>);

const idleBuild = (...a: Parameters<typeof idleBuilds>) => idleBuilds(...a)[0];

test("idle gold builds the most lasting thing a town can put up, and leaves a hero's hire and the plan's reserve alone", () => {
  const name = "random:36:2:1:1:5";
  const map = generateRandomMap(data, parseRandomMapName(name)!);
  const { state: s, world: w } = createAdventure(map, data, { seed: 3, mapFile: name, controllers: map.players.map((p) => (p.canHuman || p.canComputer ? "ai" : "none")) });
  const o = s.objects.find((x) => x.town && x.owner >= 0)!;
  s.players[o.owner].resources = [99, 99, 99, 99, 99, 99, 100000];
  const can = Object.keys(TOWNS[o.subid].buildings).map(Number).filter((id) => cannotBuild(s, w, o, id) === null);
  // (A town as a map starts it: Tavern, Village Hall and its first dwellings; the Fort, the Town Hall, the first Mage
  // Guild, the Marketplace and the Blacksmith can go up.)
  for (const id of [B.FORT, B.TOWN_HALL, B.MAGE_GUILD_1, B.MARKETPLACE]) assert.ok(can.includes(id), `the town can build ${id}`);
  const none = [0, 0, 0, 0, 0, 0, 0];
  assert.equal(idleBuild(s, w, o, none, 100000), B.FORT, "the Fort first: the next step toward more dwellings");
  // A hero's hire stays in the purse: 7,499 of idle gold pays for no Fort at 5,000.
  assert.equal(buildingCost(w, o, B.FORT)[6], 5000);
  assert.equal(idleBuild(s, w, o, none, 7499), B.TOWN_HALL, "a hire's 2,500 is kept: the Town Hall at 2,500, not the Fort; income before spells and the rest");
  assert.equal(idleBuild(s, w, o, none, 2500), undefined, "nothing with only a hire's gold idle");
  // The plan's reserve is not touched, whatever the idle gold: 99,300 kept of 100,000 leaves the Marketplace's 500.
  assert.equal(idleBuild(s, w, o, [0, 0, 0, 0, 0, 0, 99300], 100000), B.MARKETPLACE);
  // And nothing the rules refuse today.
  o.town!.builtToday = true;
  assert.equal(idleBuild(s, w, o, none, 100000), undefined, "one building a town a day");
  // Day after day, with gold enough, the town is built out: every step one the rules allow, every dwelling the town
  // can have, its Capitol or the hall under it, its Mage Guild, and the dear specials nobody uses left out.
  const order: number[] = [];
  for (let day = 0; day < 80; day++) {
    o.town!.builtToday = false;
    s.players[o.owner].resources = [99, 99, 99, 99, 99, 99, 100000];
    const b = idleBuild(s, w, o, none, 100000);
    if (b === undefined) break;
    assert.equal(cannotBuild(s, w, o, b), null, `day ${day}: ${b} can be built`);
    o.town!.built.push(b);
    order.push(b);
  }
  assert.ok(order.length < 80, "and then it ends");
  const left = Object.keys(TOWNS[o.subid].buildings).map(Number).filter((id) => !o.town!.built.includes(id) && cannotBuild(s, w, o, id) === null);
  assert.deepEqual(left.filter((id) => dwellingLevel(id)), [], "no dwelling left that could go up");
  assert.ok(o.town!.built.includes(B.MAGE_GUILD_1) && o.town!.built.includes(B.CITY_HALL), "spells and income are in");
  assert.ok(order.indexOf(B.FORT) < order.indexOf(B.MARKETPLACE), "the most lasting first");
});
