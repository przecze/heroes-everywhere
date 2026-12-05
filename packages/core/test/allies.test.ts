// Allies (teams), as the original has them (heroes.thelazy.net Allies; VCMI where it is silent): an ally's town is
// entered as a guest, allied heroes meet and give but never take, an ally's shipyard builds, nothing of an ally's is
// fought for or flagged, the team wins together, and the computer leaves its allies alone. On stand-in game files.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeRes } from "../../../tools/shots/fake.ts";
import {
  type AdventureAction, type AdventureState, type AdvObject, type Hero, Obj, type World,
  adventureAiTurn, allied, allyRefusal, applyAdventureAction, buildGameData, cannotBuildBoat, checkGameEnd, createAdventure, exitPassable, findPaths, generateRandomMap,
  parseRandomMapName, swapGarrisonRefusal, visitTile, visitingHero,
} from "../src/index.ts";

const FILES = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits"] as const;
const data = buildGameData(Object.fromEntries(FILES.map((f) => [f, fakeRes(`${f}.txt`)!])) as Record<(typeof FILES)[number], Uint8Array>);

/** Three colours: red (0) and blue (1) allied, tan (2) their enemy; all played by people unless said. */
function game(controllers: ("human" | "ai")[] = ["human", "human", "human"]) {
  const map = generateRandomMap(data, parseRandomMapName("random:36:3:3:0:5")!);
  const { state: s, world: w } = createAdventure(map, data, { seed: 3, mapFile: "random", controllers, choices: [{ team: 0 }, { team: 0 }, { team: 1 }] });
  const hero = (p: number) => s.heroes.find((h) => !h.removed && h.owner === p && h.garrison === undefined)!;
  /** The player's town, its gate cleared of whoever started in it. */
  const town = (p: number) => {
    const o = s.objects.find((x) => x.town && !x.removed && x.owner === p)!;
    const v = visitingHero(s, w, o);
    if (v) v.removed = true;
    w.refresh(s);
    return o;
  };
  // Everyone's turn at once, so each test acts for whom it likes.
  s.turnMode = "simultaneous";
  for (const p of s.players) p.resources = [50, 50, 50, 50, 50, 50, 50000];
  return { s, w, hero, town };
}
const tile = (w: World, i: number) => ({ x: i % w.size, y: Math.floor(i / w.size) % w.size, z: Math.floor(i / (w.size * w.size)) });
/** Puts the hero on a tile from which `target` is one step away, and walks it there. */
function stepTo(s: AdventureState, w: World, h: Hero, target: number) {
  const t = tile(w, target);
  for (const [dx, dy] of [[0, 1], [-1, 1], [1, 1], [-1, 0], [1, 0], [0, -1], [-1, -1], [1, -1]]) {
    const from = w.index(t.x + dx, t.y + dy, t.z);
    if (from < 0 || w.heroAt[from] || w.visitBy[from] || w.guardedBy[from]) continue;
    const was = [h.x, h.y, h.z];
    [h.x, h.y, h.z] = [t.x + dx, t.y + dy, t.z];
    h.movement = h.maxMovement = 5000;
    w.refresh(s);
    if (findPaths(w, s, h).get(target)?.prev === from) return applyAdventureAction(s, w, { type: "move", hero: h.id, to: target }, h.owner);
    [h.x, h.y, h.z] = was;
    w.refresh(s);
  }
  throw new Error("no free tile beside the target");
}
const act = (s: AdventureState, w: World, a: AdventureAction, player: number) => applyAdventureAction(s, w, a, player);
const count = (army: (null | { count: number })[]) => army.reduce((n, x) => n + (x?.count ?? 0), 0);

test("the teams are the ones asked for: red and blue allied, tan apart", () => {
  const { s } = game();
  assert.ok(allied(s, 0, 1) && allied(s, 1, 0));
  assert.ok(!allied(s, 0, 2) && !allied(s, 1, 2) && !allied(s, 0, 0));
});

test("an ally's town is entered as a guest: no fight, no flag, the town screen opens", () => {
  const { s, w, hero, town } = game();
  const [h, theirs] = [hero(0), town(1)];
  const events = stepTo(s, w, h, visitTile(w, theirs));
  assert.equal(theirs.owner, 1, "the town stays the ally's");
  assert.equal(visitingHero(s, w, theirs), h, "the hero stands in its gate");
  assert.ok(events.some((e) => e.e === "town" && e.object === theirs.id), "the town screen opens");
  assert.ok(!events.some((e) => e.e === "battle"), "no fight");
  assert.equal(Object.keys(s.battles).length, 0);
});

test("a guest in an ally's town leaves troops but takes none, and neither builds nor recruits", () => {
  const { s, w, hero, town } = game();
  const [h, theirs] = [hero(0), town(1)];
  stepTo(s, w, h, visitTile(w, theirs));
  h.army = [{ creature: 0, count: 10 }, { creature: 2, count: 5 }, null, null, null, null, null];
  theirs.town!.garrison = [{ creature: 4, count: 7 }, null, null, null, null, null, null];
  // Dropped off: a whole stack into a free slot, part of one onto another.
  act(s, w, { type: "moveStack", town: theirs.id, from: { who: "hero", slot: 1 }, to: { who: "garrison", slot: 1 } }, 0);
  assert.deepEqual(theirs.town!.garrison[1], { creature: 2, count: 5 });
  act(s, w, { type: "moveStack", town: theirs.id, from: { who: "hero", slot: 0 }, to: { who: "garrison", slot: 2 }, count: 4 }, 0);
  assert.equal(h.army[0]?.count, 6);
  // Never back, by a move or by a swap; nor the ally's troops shuffled.
  assert.throws(() => act(s, w, { type: "moveStack", town: theirs.id, from: { who: "garrison", slot: 0 }, to: { who: "hero", slot: 3 } }, 0), /not take/);
  assert.throws(() => act(s, w, { type: "moveStack", town: theirs.id, from: { who: "hero", slot: 0 }, to: { who: "garrison", slot: 0 } }, 0), /not take/);
  assert.throws(() => act(s, w, { type: "moveStack", town: theirs.id, from: { who: "garrison", slot: 0 }, to: { who: "garrison", slot: 5 } }, 0), /not take/);
  assert.throws(() => act(s, w, { type: "takeGarrison", town: theirs.id }, 0), /ally's town/);
  assert.throws(() => act(s, w, { type: "swapGarrison", town: theirs.id }, 0), /ally's town/);
  assert.throws(() => act(s, w, { type: "recruit", town: theirs.id, level: 0, upgraded: false, count: 1 }, 0), /ally's town/);
  assert.throws(() => act(s, w, { type: "build", town: theirs.id, building: 5 }, 0), /ally's town/);
  assert.throws(() => act(s, w, { type: "hireHero", town: theirs.id, slot: 0 }, 0), /standing in the town gate/);
  assert.match(allyRefusal(s, w, { type: "hireHero", town: theirs.id, slot: 0 }, 0) ?? "", /standing in the town gate/);
  // What the page asks before sending: the same answers, nothing changed.
  assert.match(allyRefusal(s, w, { type: "moveStack", town: theirs.id, from: { who: "garrison", slot: 0 }, to: { who: "hero", slot: 3 } }, 0) ?? "", /not take/);
  assert.match(allyRefusal(s, w, { type: "recruit", town: theirs.id, level: 0, upgraded: false, count: 1 }, 0) ?? "", /ally's town/);
  assert.equal(allyRefusal(s, w, { type: "moveStack", town: theirs.id, from: { who: "hero", slot: 0 }, to: { who: "garrison", slot: 3 } }, 0), undefined);
  assert.equal(allyRefusal(s, w, { type: "upgradeInTown", town: theirs.id, who: "hero", slot: 0 }, 0), undefined);
  assert.equal(allyRefusal(s, w, { type: "recruit", town: theirs.id, level: 0, upgraded: false, count: 1 }, 1), undefined, "the owner's own business");
});

test("the town's owner can't reach its guest: no troops taken from it, no change of places, recruits stay in the garrison", () => {
  const { s, w, hero, town } = game();
  const [h, theirs] = [hero(0), town(1)];
  stepTo(s, w, h, visitTile(w, theirs));
  h.army = [{ creature: 0, count: 10 }, null, null, null, null, null, null];
  theirs.town!.garrison = [{ creature: 4, count: 7 }, { creature: 6, count: 2 }, null, null, null, null, null];
  assert.throws(() => act(s, w, { type: "moveStack", town: theirs.id, from: { who: "hero", slot: 0 }, to: { who: "garrison", slot: 3 } }, 1), /not take/);
  assert.throws(() => act(s, w, { type: "moveStack", town: theirs.id, from: { who: "garrison", slot: 0 }, to: { who: "hero", slot: 0 } }, 1), /not take/);
  // (The owner too may give: a stack of the garrison to the ally's hero.)
  act(s, w, { type: "moveStack", town: theirs.id, from: { who: "garrison", slot: 1 }, to: { who: "hero", slot: 1 } }, 1);
  assert.deepEqual(h.army[1], { creature: 6, count: 2 });
  // The guest is not the owner's hero to station, fill or equip.
  assert.throws(() => act(s, w, { type: "swapGarrison", town: theirs.id }, 1), /ally's hero/);
  assert.equal(swapGarrisonRefusal(s, w, theirs), "An ally's hero is standing in the town gate.");
  assert.throws(() => act(s, w, { type: "takeGarrison", town: theirs.id }, 1), /no hero in town/);
  assert.equal(h.garrison, undefined);
  assert.equal(count(h.army), 12);
});

test("a guest buys a spellbook in an ally's guild and learns its spells; a stranger's town sells none", () => {
  const { s, w, hero, town } = game();
  const theirs = town(1);
  const h = hero(0);
  theirs.town!.built = [...new Set([...theirs.town!.built, 0])];
  delete h.spells;
  const gold = s.players[0].resources[6];
  const allyGold = s.players[1].resources[6];
  stepTo(s, w, h, visitTile(w, theirs));
  act(s, w, { type: "buySpellbook", hero: h.id }, 0);
  assert.ok(h.spells, "a spellbook");
  assert.ok(s.players[0].resources[6] < gold, "paid by the guest");
  assert.equal(s.players[1].resources[6], allyGold, "not by the ally");
  assert.ok((theirs.town!.guild?.[0] ?? []).every((sp) => h.spells!.includes(sp)), "the guild's first level learnt");
});

test("allied heroes meet: troops and artifacts are given, never taken, never swapped", () => {
  const { s, w, hero } = game();
  const [a, b] = [hero(0), hero(1)];
  const events = stepTo(s, w, a, w.index(b.x, b.y, b.z));
  assert.ok(events.some((e) => e.e === "meet" && e.hero === a.id && e.other === b.id), "the exchange opens");
  assert.equal(Object.keys(s.battles).length, 0, "no fight");
  a.army = [{ creature: 0, count: 10 }, { creature: 2, count: 5 }, null, null, null, null, null];
  b.army = [{ creature: 4, count: 7 }, null, null, null, null, null, null];
  const heroes: [number, number] = [a.id, b.id];
  act(s, w, { type: "transfer", heroes, kind: "army", from: { who: 0, slot: 1 }, to: { who: 1, slot: 1 } }, 0);
  assert.deepEqual(b.army[1], { creature: 2, count: 5 });
  assert.throws(() => act(s, w, { type: "transfer", heroes, kind: "army", from: { who: 1, slot: 0 }, to: { who: 0, slot: 3 } }, 0), /not take/);
  assert.throws(() => act(s, w, { type: "transfer", heroes, kind: "army", from: { who: 0, slot: 0 }, to: { who: 1, slot: 0 } }, 0), /not take/, "a swap takes");
  assert.throws(() => act(s, w, { type: "transfer", heroes, kind: "army", from: { who: 1, slot: 0 }, to: { who: 1, slot: 4 } }, 0), /not take/, "the ally's own order");
  assert.throws(() => act(s, w, { type: "exchangeAll", heroes, kind: "army", from: "swap" }, 0), /not take/);
  assert.throws(() => act(s, w, { type: "exchangeAll", heroes, kind: "army", from: 1 }, 0), /not take/);
  assert.throws(() => act(s, w, { type: "exchangeAll", heroes, kind: "artifact", from: "swap" }, 0), /not take/);
  // Artifacts: ours into their pack; theirs stay theirs.
  a.backpack = [10];
  b.backpack = [11];
  act(s, w, { type: "transfer", heroes, kind: "artifact", from: { who: 0, backpack: 0 }, to: { who: 1 } }, 0);
  assert.deepEqual(a.backpack, []);
  assert.ok(b.backpack!.includes(10) && b.backpack!.includes(11));
  assert.throws(() => act(s, w, { type: "transfer", heroes, kind: "artifact", from: { who: 1, backpack: 0 }, to: { who: 0 } }, 0), /not take/);
  // The whole army at once, one staying behind.
  act(s, w, { type: "exchangeAll", heroes, kind: "army", from: 0 }, 0);
  assert.equal(count(a.army), 1);
  // And the ally, on their side, gives back as they please.
  act(s, w, { type: "transfer", heroes, kind: "army", from: { who: 1, slot: 0 }, to: { who: 0, slot: 5 } }, 1);
  assert.deepEqual(a.army[5], { creature: 4, count: 7 });
  // An enemy's hero is nobody to trade with.
  const c = hero(2);
  assert.match(allyRefusal(s, w, { type: "exchangeAll", heroes, kind: "army", from: "swap" }, 0) ?? "", /not take/);
  assert.equal(allyRefusal(s, w, { type: "exchangeAll", heroes, kind: "artifact", from: 0 }, 0), undefined);
  assert.throws(() => act(s, w, { type: "transfer", heroes: [a.id, c.id], kind: "army", from: { who: 0, slot: 5 }, to: { who: 1, slot: 6 } }, 0), /not your heroes/);
});

test("an ally's hero at a Subterranean Gate's exit is met, at a monolith's it is in the way", () => {
  const { s, w, hero } = game();
  const [a, b] = [hero(0), hero(1)];
  const at = w.index(b.x, b.y, b.z);
  assert.equal(exitPassable(s, w, a, { type: 103 } as AdvObject, at), true);
  assert.equal(exitPassable(s, w, a, { type: 45 } as AdvObject, at), false);
  const c = hero(2);
  assert.equal(exitPassable(s, w, a, { type: 45 } as AdvObject, w.index(c.x, c.y, c.z)), true, "an enemy there is fought");
});

test("a shipyard on the map builds for its owner's allies, not for strangers; mines and dwellings of an ally aren't flagged", () => {
  const { s, w, hero } = game();
  const yard = { id: s.objects.length, type: Obj.SHIPYARD, subid: 0, x: 1, y: 1, z: 0, owner: 1 } as AdvObject;
  // (The stand-in yard has no place on the map: past the question of whose it is, the rules look for water and fail.)
  const whose = (p: number) => {
    try {
      return cannotBuildBoat(s, w, yard, p);
    } catch {
      return "theirs to use";
    }
  };
  assert.equal(whose(0), "theirs to use");
  assert.equal(whose(1), "theirs to use");
  assert.equal(whose(2), "Not your shipyard.");
  const mine = s.objects.find((o) => o.type === Obj.MINE && !o.removed && visitTile(w, o) >= 0 && !w.guardedBy[visitTile(w, o)]);
  if (mine) {
    mine.owner = 1;
    w.refresh(s);
    stepTo(s, w, hero(0), visitTile(w, mine));
    assert.equal(mine.owner, 1, "the ally's mine stays theirs");
  }
});

test("the team wins together, and an ally's fall alone ends nothing", () => {
  const { s, w } = game();
  for (const h of s.heroes) if (h.owner === 1) h.removed = true;
  for (const o of s.objects) if (o.owner === 1) o.owner = -1;
  checkGameEnd(s, w);
  assert.equal(s.players[1].alive, false);
  assert.equal(s.winner, undefined, "red plays on against tan");
  for (const h of s.heroes) if (h.owner === 2) h.removed = true;
  for (const o of s.objects) if (o.owner === 2) o.owner = -1;
  checkGameEnd(s, w);
  assert.equal(s.winner, 0);
});

test("the computer never fights or flags its ally: a week beside a human ally's bare town", () => {
  const { s, w, hero, town } = game(["human", "ai", "human"]);
  const mine = town(0);
  mine.town!.garrison = mine.town!.garrison.map(() => null);
  const a = hero(1);
  // The ally's hero put right beside our empty town, with an army no enemy town would stop.
  const gate = tile(w, visitTile(w, mine));
  for (const [dx, dy] of [[0, 1], [-1, 1], [1, 1]]) {
    const i = w.index(gate.x + dx, gate.y + dy, gate.z);
    if (i >= 0 && !w.heroAt[i] && !w.visitBy[i]) {
      [a.x, a.y, a.z] = [gate.x + dx, gate.y + dy, gate.z];
      break;
    }
  }
  a.army = [{ creature: 12, count: 300 }, null, null, null, null, null, null];
  s.turnMode = "sequential";
  w.refresh(s);
  const owned = s.objects.filter((o) => o.owner === 0).map((o) => o.id);
  for (let day = 0; day < 7; day++) {
    for (const p of [0, 2]) if (s.winner === undefined && s.players[p].alive && s.current === p) act(s, w, { type: "endTurn" }, p);
    if (s.winner === undefined && s.current === 1) adventureAiTurn(s, w, 1);
    for (const pb of Object.values(s.battles)) assert.ok(!pb.battle.sides.every((side) => side.owner === 0 || side.owner === 1), "no battle between allies");
  }
  for (const id of owned) assert.equal(s.objects[id].owner, 0, `object ${id} is still red's`);
  assert.ok(s.players[0].alive);
});

test("a hero is hired in an ally's tavern with its gate free: the buyer's hero, the buyer's gold; never in an enemy's", () => {
  const { s, w, town } = game();
  const theirs = town(1);
  theirs.town!.built = [...new Set([...theirs.town!.built, 5])];
  const [gold, allyGold] = [s.players[0].resources[6], s.players[1].resources[6]];
  const before = s.heroes.filter((h) => !h.removed && h.owner === 0).length;
  act(s, w, { type: "hireHero", town: theirs.id, slot: 0 }, 0);
  const v = visitingHero(s, w, theirs);
  assert.equal(v?.owner, 0, "the new hero is the buyer's, in the ally's gate");
  assert.equal(s.heroes.filter((h) => !h.removed && h.owner === 0).length, before + 1);
  assert.ok(s.players[0].resources[6] < gold);
  assert.equal(s.players[1].resources[6], allyGold);
  assert.equal(theirs.owner, 1);
  const enemys = town(2);
  enemys.town!.built = [...new Set([...enemys.town!.built, 5])];
  assert.throws(() => act(s, w, { type: "hireHero", town: enemys.id, slot: 0 }, 0), /not your town/);
});

test("an ally's garrison on the map lets the hero in and opens its window: troops are left there, none taken, no flag", () => {
  const { s, w, hero } = game();
  const h = hero(0);
  // Our own start made a garrison of an ally's: a mine's place on the map, its object turned into one.
  const o = s.objects.find((x) => x.type === Obj.MINE && !x.removed && visitTile(w, x) >= 0 && !w.guardedBy[visitTile(w, x)])!;
  o.type = Obj.GARRISON;
  o.owner = 1;
  o.army = [{ creature: 4, count: 7 }, null, null, null, null, null, null];
  w.refresh(s);
  const events = stepTo(s, w, h, visitTile(w, o));
  assert.ok(events.some((e) => e.e === "garrison" && e.object === o.id), "its window opens");
  assert.ok(!events.some((e) => e.e === "battle" || e.e === "flag"));
  assert.equal(o.owner, 1);
  h.army = [{ creature: 0, count: 10 }, { creature: 2, count: 5 }, null, null, null, null, null];
  act(s, w, { type: "moveStack", town: o.id, from: { who: "hero", slot: 1 }, to: { who: "garrison", slot: 1 } }, 0);
  assert.deepEqual(o.army?.[1], { creature: 2, count: 5 });
  assert.throws(() => act(s, w, { type: "moveStack", town: o.id, from: { who: "garrison", slot: 0 }, to: { who: "hero", slot: 3 } }, 0), /not take/);
  assert.throws(() => act(s, w, { type: "moveStack", town: o.id, from: { who: "hero", slot: 0 }, to: { who: "garrison", slot: 0 } }, 0), /not take/);
  assert.match(allyRefusal(s, w, { type: "moveStack", town: o.id, from: { who: "garrison", slot: 0 }, to: { who: "hero", slot: 3 } }, 0) ?? "", /not take/);
  assert.equal(allyRefusal(s, w, { type: "moveStack", town: o.id, from: { who: "hero", slot: 0 }, to: { who: "garrison", slot: 4 } }, 0), undefined);
});
