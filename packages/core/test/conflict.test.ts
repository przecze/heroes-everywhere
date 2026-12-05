// Fights between players: hero vs hero, sieges, elimination and victory (Deluge, when the game files are present).
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { parseH3m } from "@heroes/formats";
import { ResourceStore } from "@heroes/formats/node";
import { assemble, SLOT, initEquipment, applyAction, applyAdventureAction, battleFor, buildGameData, checkGameEnd, createAdventure, finishBattle, garrisonHero, runAi, swapGarrisonHero, visitingHero, GAME_LINE_FILES } from "../src/index.ts";

const dataDirs = (process.env.HEROES_DATA_DIRS ?? "").split(":").filter((d) => d && existsSync(d));
const mapDir = (process.env.HEROES_MAP_DIRS ?? "").split(":").find((d) => d && existsSync(join(d, "Deluge.h3m")));
const skip = (!dataDirs.length || !mapDir) && "needs the game files (HEROES_DATA_DIRS, HEROES_MAP_DIRS)";

function setup() {
  const store = new ResourceStore(dataDirs, (process.env.HEROES_LOOSE_DIRS ?? "").split(":").filter(Boolean));
  const files = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits", ...GAME_LINE_FILES] as const;
  const data = buildGameData(Object.fromEntries(files.map((f) => [f, store.get(`${f}.txt`)!])) as Record<(typeof files)[number], Uint8Array>);
  const map = parseH3m(gunzipSync(readFileSync(join(mapDir!, "Deluge.h3m"))));
  let first = true;
  const controllers = map.players.map((p) => {
    if (!p.canHuman && !p.canComputer) return "none" as const;
    if (first) return (first = false), "human" as const;
    return "ai" as const;
  });
  const { state: s, world: w } = createAdventure(map, data, { seed: 3, mapFile: "Deluge.h3m", controllers, turnMode: "sequential" });
  const me = s.players.find((p) => p.controller === "human")!.color;
  const foe = s.players.find((p) => p.controller === "ai" && p.alive)!.color;
  s.current = me;
  return { s, w, me, foe };
}

const ARCHANGEL = 13;
const PEASANT = 139;

/** Puts `h` right of `x` on open ground. */
function standBeside(w: ReturnType<typeof setup>["w"], s: ReturnType<typeof setup>["s"], target: { x: number; y: number; z: number }, h: { x: number; y: number; z: number }) {
  w.refresh(s);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const i = w.index(target.x + dx, target.y + dy, target.z);
    if (i < 0 || w.blocked(i) || w.visitBy[i] || w.heroAt[i] || w.guardedBy[i] || w.map.tiles[i].terrain === 8) continue;
    [h.x, h.y, h.z] = [target.x + dx, target.y + dy, target.z];
    w.refresh(s);
    return;
  }
  throw new Error("no free tile");
}

test("hero vs hero: the loser is removed, the winner takes artifacts and 500 bonus xp", { skip }, () => {
  const { s, w, me, foe } = setup();
  const mine = s.heroes.find((h) => h.owner === me && !h.removed)!;
  const theirs = s.heroes.find((h) => h.owner === foe && !h.removed)!;
  standBeside(w, s, theirs, mine);
  mine.army = [{ creature: ARCHANGEL, count: 30 }, null, null, null, null, null, null];
  theirs.army = [{ creature: PEASANT, count: 5 }, null, null, null, null, null, null];
  // (And a Spell Scroll of Slow: it comes with its spell, named in the window.)
  theirs.backpack = [7, 1];
  theirs.scrolls = [54];
  // A Ballista in its slot: war machines go with the beaten hero (VCMI's commonWornSlots; The owner's note 2026-11-04 22:15).
  theirs.equipped ??= Array(19).fill(-1);
  theirs.equipped[14] = 4;
  mine.movement = mine.maxMovement = 2000;
  const xp = mine.experience;
  const events = applyAdventureAction(s, w, { type: "move", hero: mine.id, to: w.index(theirs.x, theirs.y, theirs.z) }, me);
  assert.ok(events.some((e) => e.e === "battle"));
  const found = battleFor(s, foe)!;
  assert.ok(found, "the defender takes part");
  assert.equal(found.pb.battle.sides[1].owner, foe);
  found.pb.battle.sides[0].controller = "ai";
  runAi(found.pb.battle);
  const after = finishBattle(s, w, found.key);
  assert.ok(theirs.removed);
  assert.ok(mine.equipped?.includes(7) || mine.backpack?.includes(7), "artifact looted");
  // Told in a window after the battle, as the original: GENRLTXT 30 with the artifact pictured.
  const told = after.find((e) => e.e === "visit" && e.text?.file === "genrltxt" && e.text.id === 30);
  assert.ok(told && told.e === "visit" && told.hero === mine.id && told.components?.some((c) => c.kind === "artifact" && c.id === 7), "the captured artifact told");
  assert.ok(told && told.e === "visit" && !told.components?.some((c) => c.kind === "artifact" && c.id === 4), "the Ballista not captured");
  assert.ok(told && told.e === "visit" && told.components?.some((c) => c.kind === "artifact" && c.id === 1 && c.spell === 54), "the scroll's spell told");
  assert.deepEqual(mine.scrolls, [54], "the scroll's spell came with it");
  assert.ok(mine.experience >= xp + 500 + 5);
});

test("hero vs hero: a beaten hero's assembled set is looted as its parts", { skip }, () => {
  const { s, w, me, foe } = setup();
  const mine = s.heroes.find((h) => h.owner === me && !h.removed)!;
  const theirs = s.heroes.find((h) => h.owner === foe && !h.removed)!;
  standBeside(w, s, theirs, mine);
  mine.army = [{ creature: ARCHANGEL, count: 30 }, null, null, null, null, null, null];
  theirs.army = [{ creature: PEASANT, count: 5 }, null, null, null, null, null, null];
  initEquipment(theirs);
  theirs.equipped![SLOT.RIGHT_RING] = 94;
  theirs.equipped![SLOT.LEFT_RING] = 95;
  theirs.equipped![SLOT.MISC1] = 96;
  assemble(w.data.artifacts, theirs, 131);
  mine.movement = mine.maxMovement = 2000;
  applyAdventureAction(s, w, { type: "move", hero: mine.id, to: w.index(theirs.x, theirs.y, theirs.z) }, me);
  const found = battleFor(s, foe)!;
  found.pb.battle.sides[0].controller = "ai";
  runAi(found.pb.battle);
  finishBattle(s, w, found.key);
  const mineAll = [...(mine.equipped ?? []), ...(mine.backpack ?? [])];
  assert.ok([94, 95, 96].every((a) => mineAll.includes(a)), "the parts arrive");
  assert.ok(!mineAll.includes(131), "the set does not arrive assembled");
  assert.ok(!mineAll.includes(-2), "no locked slot travels");
});

test("siege: beating the garrison captures the town; losing every town and hero ends the game", { skip }, () => {
  const { s, w, me, foe } = setup();
  const mine = s.heroes.find((h) => h.owner === me && !h.removed)!;
  const town = s.objects.find((o) => o.town && o.owner === foe)!;
  town.town!.garrison = [{ creature: PEASANT, count: 10 }, null, null, null, null, null, null];
  // March straight to the town gate.
  const gate = w.visitBy.findIndex((v) => v === town.id + 1);
  const g = { x: gate % w.size, y: Math.floor(gate / w.size) % w.size, z: Math.floor(gate / (w.size * w.size)) };
  for (const h of s.heroes) if (h.owner === foe) h.removed = true; // nobody home
  standBeside(w, s, g, mine);
  mine.army = [{ creature: ARCHANGEL, count: 30 }, null, null, null, null, null, null];
  mine.movement = 2000;
  const before = { x: mine.x, y: mine.y };
  const events = applyAdventureAction(s, w, { type: "move", hero: mine.id, to: gate }, me);
  assert.ok(events.some((e) => e.e === "battle"), "the garrison fights");
  // The original's rule (VCMI's blocking visit of a defended town): the step is paid, the hero stays before the gate.
  assert.deepEqual({ x: mine.x, y: mine.y }, before, "the attacker stays outside the town");
  assert.ok(mine.movement < 2000, "the step onto the gate is paid for");
  const found = battleFor(s, me)!;
  found.pb.battle.sides[0].controller = "ai";
  runAi(found.pb.battle);
  const after = finishBattle(s, w, found.key);
  assert.equal(town.owner, me);
  assert.ok(town.town!.garrison.every((x) => !x));
  assert.deepEqual({ x: mine.x, y: mine.y }, before, "and still stands outside after the siege");
  assert.ok(after.some((e) => e.e === "townTaken") && !after.some((e) => e.e === "town"), "the town is taken, not entered");
  assert.equal(visitingHero(s, w, town), undefined);
  // Walking in is a step of its own.
  const left = mine.movement;
  const inside = applyAdventureAction(s, w, { type: "move", hero: mine.id, to: gate }, me);
  assert.ok(inside.some((e) => e.e === "town"), "now the hero is in the town");
  assert.equal(visitingHero(s, w, town)?.id, mine.id);
  assert.ok(mine.movement < left);

  // Take every other enemy town too: with no towns and heroes left, they're out.
  for (const o of s.objects) if (o.town && o.owner >= 0 && o.owner !== me) o.owner = me;
  for (const h of s.heroes) if (h.owner !== me) h.removed = true;
  checkGameEnd(s, w);
  for (const p of s.players) if (p.color !== me && p.controller === "ai") assert.equal(p.alive, false);
  assert.equal(s.winner, me);
  assert.throws(() => applyAdventureAction(s, w, { type: "endTurn" }, me), /over/);
});

test("garrison hero: takes the garrison's troops, leaves the map, defends the town and loses it with the battle", { skip }, () => {
  const { s, w, me, foe } = setup();
  const mine = s.heroes.find((h) => h.owner === me && !h.removed)!;
  const town = s.objects.find((o) => o.town && o.owner === foe)!;
  const gate = w.visitBy.findIndex((v) => v === town.id + 1);
  const g = { x: gate % w.size, y: Math.floor(gate / w.size) % w.size, z: Math.floor(gate / (w.size * w.size)) };
  for (const h of s.heroes) if (h.owner === foe) h.removed = true;
  const keeper = s.heroes.find((h) => h.owner === foe)!;
  Object.assign(keeper, { removed: false, ...g, army: [{ creature: PEASANT, count: 5 }, null, null, null, null, null, null] });
  town.town!.garrison = [{ creature: PEASANT, count: 10 }, null, null, null, null, null, null];
  w.refresh(s);
  assert.equal(visitingHero(s, w, town)?.id, keeper.id);

  // Up into the garrison: the town's troops join the hero; the gate is free.
  const swap = () => (swapGarrisonHero(s, w, town), w.refresh(s));
  swap();
  assert.equal(garrisonHero(s, town)?.id, keeper.id);
  assert.equal(visitingHero(s, w, town), undefined);
  assert.equal(keeper.army[0]?.count, 15);
  assert.ok(town.town!.garrison.every((x) => !x));
  assert.equal(w.heroAt[gate], 0, "off the map");
  // And back down to the gate, then up again.
  swap();
  assert.equal(visitingHero(s, w, town)?.id, keeper.id);
  swap();

  // A siege fights the garrison hero; beating them takes the town.
  standBeside(w, s, g, mine);
  mine.army = [{ creature: ARCHANGEL, count: 30 }, null, null, null, null, null, null];
  mine.movement = 2000;
  const events = applyAdventureAction(s, w, { type: "move", hero: mine.id, to: gate }, me);
  assert.ok(events.some((e) => e.e === "battle"), "the garrison hero fights");
  const found = battleFor(s, me)!;
  assert.equal(found.pb.battle.sides[1].hero?.name, keeper.name);
  found.pb.battle.sides[0].controller = "ai";
  runAi(found.pb.battle);
  finishBattle(s, w, found.key);
  assert.equal(town.owner, me);
  assert.ok(keeper.removed);
  assert.equal(garrisonHero(s, town), undefined);
});

test("visiting hero: defends the town with the garrison's troops in one battle; with a garrison hero too, outside the walls", { skip }, () => {
  const { s, w, me, foe } = setup();
  const mine = s.heroes.find((h) => h.owner === me && !h.removed)!;
  const town = s.objects.find((o) => o.town && o.owner === foe)!;
  const gate = w.visitBy.findIndex((v) => v === town.id + 1);
  const g = { x: gate % w.size, y: Math.floor(gate / w.size) % w.size, z: Math.floor(gate / (w.size * w.size)) };
  for (const h of s.heroes) if (h.owner === foe) h.removed = true;
  const keeper = s.heroes.find((h) => h.owner === foe)!;
  Object.assign(keeper, { removed: false, ...g, army: [{ creature: PEASANT, count: 5 }, null, null, null, null, null, null] });
  town.town!.garrison = [{ creature: PEASANT, count: 10 }, { creature: ARCHANGEL, count: 1 }, null, null, null, null, null];
  standBeside(w, s, g, mine);
  mine.army = [{ creature: ARCHANGEL, count: 30 }, null, null, null, null, null, null];
  mine.movement = 2000;
  const events = applyAdventureAction(s, w, { type: "move", hero: mine.id, to: gate }, me);
  assert.ok(events.some((e) => e.e === "battle"));
  const found = battleFor(s, me)!;
  assert.equal(found.pb.object, town.id, "the battle is for the town");
  const theirs = found.pb.battle.units.filter((u) => u.side === 1 && !u.machine);
  assert.equal(theirs.find((u) => u.creature === PEASANT)?.count, 15, "the garrison's peasants joined the hero's");
  assert.ok(theirs.some((u) => u.creature === ARCHANGEL), "and its archangel");
  assert.ok(town.town!.garrison.every((x) => !x));
  found.pb.battle.sides[0].controller = "ai";
  runAi(found.pb.battle);
  finishBattle(s, w, found.key);
  assert.equal(town.owner, me, "one battle takes the town");
  assert.ok(keeper.removed);
});

test("visiting hero with a full army: the garrison's strongest swap in, the rest stay behind and fall with the town (one siege)", { skip }, () => {
  const { s, w, me, foe } = setup();
  const mine = s.heroes.find((h) => h.owner === me && !h.removed)!;
  const town = s.objects.find((o) => o.town && o.owner === foe)!;
  const gate = w.visitBy.findIndex((v) => v === town.id + 1);
  const g = { x: gate % w.size, y: Math.floor(gate / w.size) % w.size, z: Math.floor(gate / (w.size * w.size)) };
  for (const h of s.heroes) if (h.owner === foe) h.removed = true;
  const keeper = s.heroes.find((h) => h.owner === foe)!;
  // Seven stacks of seven kinds: no room for anything new.
  Object.assign(keeper, { removed: false, ...g, army: [0, 2, 4, 6, 8, 10, 12].map((c) => ({ creature: c, count: 1 })) });
  town.town!.garrison = [{ creature: 1, count: 1 }, { creature: ARCHANGEL, count: 1 }, null, null, null, null, null];
  standBeside(w, s, g, mine);
  mine.army = [{ creature: ARCHANGEL, count: 30 }, null, null, null, null, null, null];
  mine.movement = 2000;
  applyAdventureAction(s, w, { type: "move", hero: mine.id, to: gate }, me);
  const found = battleFor(s, me)!;
  assert.equal(found.pb.object, town.id, "the battle is for the town");
  const theirs = found.pb.battle.units.filter((u) => u.side === 1 && !u.machine);
  assert.ok(theirs.some((u) => u.creature === ARCHANGEL), "the archangel took a weaker stack's place");
  assert.ok(town.town!.garrison.some((x) => x), "the weaker stacks wait in the garrison");
  found.pb.battle.sides[0].controller = "ai";
  runAi(found.pb.battle);
  finishBattle(s, w, found.key);
  assert.equal(town.owner, me, "one battle takes the town");
  assert.ok(town.town!.garrison.every((x) => !x), "what stayed behind is lost with it");
});

test("retreat: the army is lost, the hero comes back from the tavern with skills and artifacts", { skip }, () => {
  const { s, w, me, foe } = setup();
  const mine = s.heroes.find((h) => h.owner === me && !h.removed)!;
  const theirs = s.heroes.find((h) => h.owner === foe && !h.removed)!;
  standBeside(w, s, theirs, mine);
  mine.army = [{ creature: 139, count: 5 }, null, null, null, null, null, null];
  mine.backpack = [7];
  mine.movement = 2000;
  applyAdventureAction(s, w, { type: "move", hero: mine.id, to: w.index(theirs.x, theirs.y, theirs.z) }, me);
  const found = battleFor(s, me)!;
  const b = found.pb.battle;
  // Whoever is up on our side retreats.
  b.active = b.units.find((u) => u.side === 0)!.id;
  applyAction(b, { type: "retreat", unit: b.active, surrender: false });
  finishBattle(s, w, found.key);
  assert.ok(mine.removed && mine.retired);
  assert.ok(!theirs.removed);
  const slot = s.players[me].tavern!.indexOf(mine.type);
  assert.ok(slot >= 0, "back in the tavern");
  assert.deepEqual(s.players[me].tavernRoles![slot], { role: "retreated" });
  const town = s.objects.find((o) => o.town && o.owner === me)!;
  s.players[me].resources[6] = 10000;
  for (const h of s.heroes) if (h.owner === me && !h.removed && w.visitBy[w.index(h.x, h.y, h.z)] === town.id + 1) h.x += 100;
  w.refresh(s);
  applyAdventureAction(s, w, { type: "hireHero", town: town.id, slot }, me);
  assert.ok(!mine.removed, "rehired");
  assert.ok(mine.equipped?.includes(7) || mine.backpack?.includes(7), "kept the artifact");
  assert.deepEqual(mine.army.filter(Boolean).length, 1, "with one creature of the hero's own stack");
});

test("surrender: the enemy player gets the gold, the hero keeps the army (back from the tavern), the winner no 500", { skip }, () => {
  const { s, w, me, foe } = setup();
  const mine = s.heroes.find((h) => h.owner === me && !h.removed)!;
  const theirs = s.heroes.find((h) => h.owner === foe && !h.removed)!;
  standBeside(w, s, theirs, mine);
  mine.army = [{ creature: PEASANT, count: 40 }, null, null, null, null, null, null];
  mine.movement = 2000;
  s.players[me].resources[6] = 5000;
  const theirGold = s.players[foe].resources[6];
  const theirXp = theirs.experience;
  applyAdventureAction(s, w, { type: "move", hero: mine.id, to: w.index(theirs.x, theirs.y, theirs.z) }, me);
  const found = battleFor(s, me)!;
  const b = found.pb.battle;
  b.active = b.units.find((u) => u.side === 0 && !u.machine)!.id;
  applyAction(b, { type: "retreat", unit: b.active, surrender: true });
  const cost = b.fled!.cost!;
  assert.equal(cost, Math.floor((40 * w.creatures[PEASANT].cost[6]) / 2), "half the peasants' price");
  finishBattle(s, w, found.key);
  assert.equal(s.players[me].resources[6], 5000 - cost);
  assert.equal(s.players[foe].resources[6], theirGold + cost, "paid to the enemy");
  assert.equal(theirs.experience, theirXp, "nothing killed, no 500 for a hero who surrendered");
  assert.ok(mine.removed && mine.retired);
  assert.deepEqual(mine.army[0], { creature: PEASANT, count: 40 }, "the army stays with the hero");
});

test("a hero defending a town without walls can't retreat either", { skip }, () => {
  const { s, w, me, foe } = setup();
  const town = s.objects.find((o) => o.town && o.owner === foe)!;
  town.town!.built = town.town!.built.filter((x) => x < 7 || x > 9);
  const keeper = s.heroes.find((h) => h.owner === foe && !h.removed)!;
  const mine = s.heroes.find((h) => h.owner === me && !h.removed)!;
  const gate = w.visitBy.findIndex((v) => v === town.id + 1);
  [keeper.x, keeper.y, keeper.z] = [gate % w.size, Math.floor(gate / w.size) % w.size, Math.floor(gate / (w.size * w.size))];
  w.refresh(s);
  standBeside(w, s, keeper, mine);
  mine.movement = 2000;
  applyAdventureAction(s, w, { type: "move", hero: mine.id, to: gate }, me);
  const b = battleFor(s, me)!.pb.battle;
  assert.equal(b.siege, undefined, "no fort, no walls");
  assert.ok(b.town, "but still a town's defence");
  b.active = b.units.find((u) => u.side === 1 && !u.machine)!.id;
  assert.throws(() => applyAction(b, { type: "retreat", unit: b.active!, surrender: false }), /defending a town/);
});

test("Eagle Eye (HotA): learns from the enemy's spellbook at 50% (expert), cancelled by the enemy's own", { skip }, () => {
  const run = (enemyEye: number) => {
    const { s, w, me, foe } = setup();
    const mine = s.heroes.find((h) => h.owner === me && !h.removed)!;
    const theirs = s.heroes.find((h) => h.owner === foe && !h.removed)!;
    standBeside(w, s, theirs, mine);
    mine.army = [{ creature: ARCHANGEL, count: 30 }, null, null, null, null, null, null];
    theirs.army = [{ creature: PEASANT, count: 5 }, null, null, null, null, null, null];
    mine.skills = [[11, 3]];
    mine.spells = [];
    theirs.skills = enemyEye ? [[11, enemyEye]] : [];
    // Ten level 1-3 spells in the enemy's book (no mana: it casts none of them).
    const book = (w.data.spells ?? []).filter((sp) => sp && sp.level >= 1 && sp.level <= 3).slice(0, 10).map((sp) => sp.id);
    theirs.spells = book;
    theirs.mana = 0;
    mine.movement = mine.maxMovement = 2000;
    applyAdventureAction(s, w, { type: "move", hero: mine.id, to: w.index(theirs.x, theirs.y, theirs.z) }, me);
    const found = battleFor(s, foe)!;
    found.pb.battle.sides[0].controller = "ai";
    runAi(found.pb.battle);
    const events = finishBattle(s, w, found.key);
    const learned = mine.spells.filter((id) => book.includes(id));
    // Told after the battle in the original's window (GENRLTXT 221) with the spells pictured.
    const told = events.find((e) => e.e === "visit" && e.text?.file === "genrltxt" && e.text.id === 221);
    assert.deepEqual(told && "components" in told ? told.components?.map((c) => ("id" in c ? c.id : -1)) : [], learned.length ? learned : []);
    return learned.length;
  };
  const learned = run(0);
  assert.ok(learned > 0 && learned < 10, `learned ${learned} of 10`);
  assert.equal(run(3), 0, "the enemy's expert Eagle Eye cancels ours");
});

test("Turn order: the humans by colour, then the computer players by colour (heroes.thelazy.net Time)", async () => {
  const { turnSeats } = await import("../src/adventure/rules.ts");
  const p = (color: number, controller: "human" | "ai" | "none", alive = true) => ({ color, controller, alive });
  const s = { players: [p(0, "ai"), p(1, "human"), p(2, "ai"), p(3, "human"), p(4, "ai", false)] } as unknown as Parameters<typeof turnSeats>[0];
  assert.deepEqual(turnSeats(s), [1, 3, 0, 2]);
});

test("attacking a hero costs the step onto its tile; the attacker stays where it stood", { skip }, () => {
  const { s, w, me, foe } = setup();
  const mine = s.heroes.find((h) => h.owner === me && !h.removed)!;
  const other = s.heroes.find((h) => h.owner === foe && !h.removed && h.garrison === undefined)!;
  // (Out on open ground, away from its town's gate.)
  standBeside(w, s, mine, other);
  mine.movement = 2000;
  const before = { x: mine.x, y: mine.y };
  const events = applyAdventureAction(s, w, { type: "move", hero: mine.id, to: w.index(other.x, other.y, other.z) }, me);
  assert.ok(events.some((e) => e.e === "battle"));
  assert.deepEqual({ x: mine.x, y: mine.y }, before);
  assert.ok(mine.movement < 2000, `the step is paid (left ${mine.movement})`);
});

test("a monster behind a mine doesn't watch its door; one in front does, and the mine is flagged once it is beaten", { skip }, () => {
  const { s, w, me } = setup();
  w.refresh(s);
  const hero = s.heroes.find((h) => h.owner === me && !h.removed)!;
  const monster = s.objects.find((o) => o.type === 54 && !o.removed)!;
  const free = (i: number) => i >= 0 && !w.blocked(i) && !w.visitBy[i] && !w.heroAt[i] && w.map.tiles[i].terrain !== 8;
  // A mine with open ground below its door.
  let door = -1;
  let mineObj = s.objects[0];
  let up = -1;
  for (const o of s.objects) {
    if (o.type !== 53 || o.removed || o.owner === me) continue;
    const i = w.visitBy.findIndex((v) => v === o.id + 1);
    if (i < 0) continue;
    const [x, y, z] = [i % w.size, Math.floor(i / w.size) % w.size, Math.floor(i / (w.size * w.size))];
    // (Behind it: any tile of the row above, the mine's own rock too; the watch goes by the side, not by the ground.)
    const above = [w.index(x - 1, y - 1, z), w.index(x + 1, y - 1, z), w.index(x, y - 1, z)].find((t) => t >= 0 && !w.visitBy[t] && !w.heroAt[t]);
    if (above === undefined || !free(w.index(x, y + 1, z)) || !free(w.index(x - 1, y + 1, z))) continue;
    // (Nobody else watching it.)
    if (w.guardedBy[i] || w.guardedBy[w.index(x - 1, y + 1, z)]) continue;
    [door, mineObj, up] = [i, o, above];
    break;
  }
  assert.ok(door >= 0, "a mine with room around its door");
  const [dx, dy, dz] = [door % w.size, Math.floor(door / w.size) % w.size, Math.floor(door / (w.size * w.size))];
  // Where the monster stands is its visit tile: moved by the difference to its anchor.
  const stand = (tile: number) => {
    const at = w.visitBy.findIndex((v) => v === monster.id + 1);
    monster.x += (tile % w.size) - (at % w.size);
    monster.y += (Math.floor(tile / w.size) % w.size) - (Math.floor(at / w.size) % w.size);
    monster.z = dz;
    w.refresh(s);
    assert.equal(w.visitBy[tile], monster.id + 1);
  };
  stand(up);
  assert.equal(w.guardedBy[door], 0, "behind the mine: the door is closed to the tiles above it, the monster can't come in by it");
  stand(w.index(dx, dy + 1, dz));
  assert.equal(w.guardedBy[door], monster.id + 1, "in front of it: watched");
  // The hero walks in at the door: the monster first, then the mine.
  [hero.x, hero.y, hero.z] = [dx - 1, dy + 1, dz];
  hero.army = [{ creature: ARCHANGEL, count: 300 }, null, null, null, null, null, null];
  hero.movement = 2000;
  monster.amount = 5;
  mineObj.army = undefined;
  w.refresh(s);
  let events = applyAdventureAction(s, w, { type: "move", hero: hero.id, to: door }, me);
  // (They may ask to join or run first: whatever the answer, the monster is out of the way after it.)
  if (hero.offer) events = applyAdventureAction(s, w, { type: "answerOffer", hero: hero.id, accept: true }, me);
  const found = battleFor(s, me);
  if (found) {
    found.pb.battle.sides[0].controller = "ai";
    runAi(found.pb.battle);
    events = finishBattle(s, w, found.key);
  }
  assert.ok(monster.removed, "the monster is gone");
  assert.equal(mineObj.owner, me, "and the mine it stood before is flagged, without another step");
  assert.ok(events.some((e) => e.e === "flag" && e.object === mineObj.id));
});

test("a hero standing in its town's gate is attacked from the tile beside it and from the tile below", { skip }, () => {
  for (const [dx, dy] of [[1, 0], [0, 1]]) {
    const { s, w, me, foe } = setup();
    const mine = s.heroes.find((h) => h.owner === me && !h.removed)!;
    const town = s.objects.find((o) => o.town && o.owner === foe)!;
    const other = s.heroes.find((h) => h.owner === foe && !h.removed)!;
    w.refresh(s);
    const gate = w.visitBy.findIndex((v) => v === town.id + 1);
    [other.x, other.y, other.z] = [gate % w.size, Math.floor(gate / w.size) % w.size, Math.floor(gate / (w.size * w.size))];
    delete other.garrison;
    [mine.x, mine.y, mine.z] = [other.x + dx, other.y + dy, other.z];
    mine.movement = 2000;
    w.refresh(s);
    const events = applyAdventureAction(s, w, { type: "move", hero: mine.id, to: gate }, me);
    assert.ok(events.some((e) => e.e === "battle"), `from ${dx},${dy}: ${JSON.stringify(events).slice(0, 200)}`);
  }
});
