// Regression tests for the AI review fixes: Resurrection on dead stacks, fair view/pathfinding/ranks,
// fog-aware isLastTown, cheap-unit swap + artifact handoff in handOver, and veteran tavern slot choice.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeRes } from "../../../tools/shots/fake.ts";
import {
  type CreatureStats,
  SPELL,
  type SpellInfo,
  buildGameData,
  createAdventure,
  createBattle,
  generateRandomMap,
  parseRandomMapName,
  startBattle,
} from "../src/index.ts";
import { chooseSpell } from "../src/battle/aiMagic.ts";
import { viewFor } from "../src/adventure/playerView.ts";
import { onView } from "../src/adventure/aiView.ts";
import { findPaths } from "../src/adventure/movement.ts";
import { isLastTown } from "../src/adventure/plan/rivals.ts";
import { handOver } from "../src/adventure/plan/arrive.ts";
import { hire } from "../src/adventure/plan/hire.ts";
import { takeTown } from "../src/adventure/plan/garrison.ts";
import { TOWNS } from "../src/index.ts";
import { scoutSearches } from "../src/adventure/plan/scout.ts";
import { towardSeen } from "../src/adventure/plan/toward.ts";
import { goalsFor } from "../src/adventure/plan/graph.ts";
import { dangerOf } from "../src/adventure/plan/danger.ts";
import { power } from "../src/adventure/aiThreat.ts";
import { thievesGuild } from "../src/adventure/thieves.ts";
import { visitTile } from "../src/adventure/world.ts";
import type { AdventureEvent } from "../src/adventure/rules.ts";

const files = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits"] as const;
const data = buildGameData(Object.fromEntries(files.map((f) => [f, fakeRes(`${f}.txt`)!])) as Record<(typeof files)[number], Uint8Array>);

function makeCreature(id: number, over: Partial<CreatureStats> = {}): CreatureStats {
  return {
    id, key: `c${id}`, name: `C${id}`, plural: `C${id}s`, level: 5, faction: "castle", gold: 500, cost: [0, 0, 0, 0, 0, 0, 500],
    hordeGrowth: 0, fightValue: 1000, aiValue: 1000, growth: 3, hp: 50, speed: 6, attack: 10, defense: 10, minDamage: 10, maxDamage: 15,
    shots: 0, abilities: [], def: "", missile: "", sound: "", ...over,
  };
}

function makeSpell(id: number, over: Partial<SpellInfo>): SpellInfo {
  return { id, key: `s${id}`, name: `S${id}`, level: 4, schools: ["earth"], cost: [20, 16, 16, 16], power: 50, effect: [40, 40, 80, 160], chance: [], text: [], ...over };
}

test("battle AI: Resurrection targets a completely fallen friendly stack", () => {
  const table = [makeCreature(0), makeCreature(1, { aiValue: 400, fightValue: 400, hp: 30, speed: 5 })];
  const spells: SpellInfo[] = [];
  spells[SPELL.RESURRECTION] = makeSpell(SPELL.RESURRECTION, { key: "resurrection", level: 4, schools: ["earth"], power: 50, effect: [40, 40, 80, 160] });
  const s = createBattle(
    {
      seed: 1,
      field: "grass",
      sides: [
        { name: "A", controller: "ai", stacks: [{ creature: 0, count: 10 }, { creature: 1, count: 10 }], hero: { name: "Hero", heroClass: 0, female: false, owner: 0, primary: [2, 2, 10, 5], skills: [[17, 3]], spells: [SPELL.RESURRECTION], mana: 50 } },
        { name: "B", controller: "ai", stacks: [{ creature: 1, count: 10 }] },
      ],
    },
    table,
    spells,
  );
  startBattle(s);
  const dead = s.units.find((u) => u.side === 0 && u.creature === 0)!;
  const live = s.units.find((u) => u.side === 0 && u.creature === 1)!;
  // Kill the stronger stack completely; its corpse stays at dead.pos.
  dead.count = 0;
  dead.firstHp = 0;
  const pick = chooseSpell(s, 0, live.id);
  assert.ok(pick && pick.type === "cast" && pick.spell === SPELL.RESURRECTION, `expected Resurrection cast, got ${JSON.stringify(pick)}`);
  assert.equal(pick.target, dead.pos, "Resurrection must aim at the fallen stack's corpse hex");
});

test("aiView & playerView: ranks populated, rival AI scratch stripped, rival pathfinding respects viewer fog", () => {
  const name = "random:36:2:1:1:5";
  const map = generateRandomMap(data, parseRandomMapName(name)!);
  const { state: s, world: w } = createAdventure(map, data, { seed: 2, mapFile: name, controllers: map.players.map((p) => (p.canHuman || p.canComputer ? "ai" : "none")) });
  s.players[1].aiFresh = { secret: 1 } as never;
  s.players[1].aiPlaces = { secret: 2 } as never;
  s.players[1].aiHonest = { 0: { day: 1, counts: [10], kinds: [0] } } as never;

  const pv = viewFor(s, w, 0, []).state;
  assert.equal(pv.players[1].aiFresh, undefined);
  assert.equal(pv.players[1].aiPlaces, undefined);
  assert.equal(pv.players[1].aiHonest, undefined);

  onView(s, w, 0, (view, vw): AdventureEvent[] => {
    assert.ok(view.ranks && view.ranks.rows.length > 0, "aiView should populate Thieves' Guild rankings on turn start");
    // Rival hero in viewer's view has empty revealed[]; findPaths must respect viewer's fog, not path across hidden tiles.
    const foe = view.heroes.find((h) => !h.removed && h.owner === 1);
    if (foe) {
      assert.equal(view.players[1].revealed.length, 0);
      const paths = findPaths(vw, view, foe, false);
      const viewerRev = view.players[0].revealed;
      for (const tile of paths.keys()) {
        const revealedForViewer = ((viewerRev[tile >> 5] ?? 0) & (1 << (tile & 31))) !== 0;
        const start = vw.index(foe.x, foe.y, foe.z);
        assert.ok(tile === start || revealedForViewer, `rival path leaked into unrevealed tile ${tile}`);
      }
    }
    return [];
  });
});

test("isLastTown: does not claim last town under heavy fog when Thieves' Guild shows rival holds more towns", () => {
  const name = "random:36:4:1:1:5";
  const map = generateRandomMap(data, parseRandomMapName(name)!);
  const { state: s, world: w } = createAdventure(map, data, { seed: 3, mapFile: name, controllers: map.players.map((p) => (p.canHuman || p.canComputer ? "ai" : "none")) });
  const townOf = (owner: number) => s.objects.find((o) => o.town && !o.removed && o.owner === owner)!;
  const rivalA = townOf(2);
  const rivalB = townOf(3);
  rivalB.owner = 2; // Player 2 owns 2 towns; players 0 and 1 own 1 town each.
  w.refresh(s);

  // Build player 0's fogged view where ONLY rivalA is revealed, while rivalB stays under fog.
  const view = viewFor(s, w, 0, [], { ranks: true, shroud: true }).state;
  // Reveal rivalA's gate to player 0 and hide rivalB from the view object list (as fog does).
  const gateA = visitTile(w, rivalA);
  view.players[0].revealed[gateA >> 5] |= 1 << (gateA & 31);
  view.objects[rivalA.id] = structuredClone(rivalA);
  view.objects[rivalB.id] = { ...view.objects[rivalB.id], removed: true };
  // Thieves' Guild ranks[0] ranks player 2 strictly ahead of player 0 (2 towns > 1 town).
  view.ranks = thievesGuild(s, w, 0);
  assert.equal(isLastTown(view, 0, 2), false, "rival 2 ranks above our 1 town so 1 visible town is not its last");
  // Player 1 owns 1 town (same rank as player 0, who owns 1 town): ranks[0] proves player 1 has exactly 1 town.
  const rival1 = townOf(1);
  const gate1 = visitTile(w, rival1);
  view.players[0].revealed[gate1 >> 5] |= 1 << (gate1 & 31);
  view.objects[rival1.id] = structuredClone(rival1);
  assert.equal(isLastTown(view, 0, 1), true, "rival 1 tied with our 1 town means 1 visible town is its last");
});

test("handOver: swaps 1 cheap creature down before taking an expensive last stack, and transfers useful artifacts", () => {
  const name = "random:36:2:1:1:5";
  const map = generateRandomMap(data, parseRandomMapName(name)!);
  const { state: s, world: w } = createAdventure(map, data, { seed: 4, mapFile: name, controllers: map.players.map((p) => (p.canHuman || p.canComputer ? "ai" : "none")) });
  const main = s.heroes.find((h) => !h.removed && h.owner === 0)!;
  // Create a helper right next to main.
  const helper = structuredClone(main);
  helper.id = s.heroes.length;
  helper.name = "Courier";
  helper.x = main.x + 1;
  // Pick a cheap tier-1 creature and an expensive high-tier creature from w.creatures.
  const sorted = w.creatures.filter((c): c is CreatureStats => !!c && c.aiValue > 0).sort((a, b) => a.aiValue - b.aiValue);
  const cheap = sorted[0];
  const elite = sorted[sorted.length - 1];
  assert.ok(elite.aiValue > cheap.aiValue * 5);
  main.army = [{ creature: cheap.id, count: 10 }, null, null, null, null, null, null];
  helper.army = [{ creature: elite.id, count: 2 }, null, null, null, null, null, null];
  // Give helper a useful +Attack/Defense artifact (e.g. Centaur's Axe = id 7).
  helper.backpack = [7];
  main.backpack = [];
  s.heroes.push(helper);
  w.refresh(s);

  handOver(s, w, 0, main, helper);
  const mainElite = main.army.find((st) => st?.creature === elite.id)?.count ?? 0;
  const helperCheap = helper.army.find((st) => st?.creature === cheap.id)?.count ?? 0;
  assert.equal(mainElite, 2, "all expensive units should transfer to main");
  assert.equal(helperCheap, 1, "helper should receive 1 cheap creature instead of keeping 1 expensive unit");
  assert.ok((main.equipped ?? []).includes(7) || (main.backpack ?? []).includes(7), "useful artifact should transfer to main");
});

test("hire: pickTavernSlot prefers a veteran hero in tavern slot 1 over a level-1 hero in slot 0", () => {
  const name = "random:36:2:1:1:5";
  const map = generateRandomMap(data, parseRandomMapName(name)!);
  const { state: s, world: w } = createAdventure(map, data, { seed: 5, mapFile: name, controllers: map.players.map((p) => (p.canHuman || p.canComputer ? "ai" : "none")) });
  const main = s.heroes.find((h) => !h.removed && h.owner === 0)!;
  // Clear town gate so hire can recruit there.
  main.x = Math.max(0, main.x - 1);
  s.players[0].resources[6] = 10000;
  const tav = s.players[0].tavern;
  assert.ok(tav && tav.length >= 2);
  const slot1Type = tav[1];
  // Put a retired level-8 veteran matching slot 1's hero type into s.heroes.
  s.heroes.push({ ...structuredClone(main), id: s.heroes.length, type: slot1Type, owner: 0, level: 8, experience: 15000, primary: [7, 7, 4, 4], removed: true, retired: true });
  const before = new Set(s.heroes.filter((h) => !h.removed && h.owner === 0).map((h) => h.id));
  w.refresh(s);

  hire(s, w, 0, 0, undefined, main);
  const hired = s.heroes.find((h) => !h.removed && h.owner === 0 && !before.has(h.id));
  assert.ok(hired, "should hire a hero");
  assert.equal(hired!.type, slot1Type, "should prefer the veteran in slot 1 over the level-1 rookie in slot 0");
});

test("aiView rememberPlaces never resurrects a lost friendly town under shroud", () => {
  const name = "random:36:2:1:1:5";
  const map = generateRandomMap(data, parseRandomMapName(name)!);
  const { state: s, world: w } = createAdventure(map, data, { seed: 3, mapFile: name, controllers: map.players.map((p) => (p.canHuman || p.canComputer ? "ai" : "none")) });
  const town = s.objects.find((o) => o.town && !o.removed && o.owner === 0)!;
  // Seed a stale aiPlaces memory of our own town, then simulate losing it under Cover of Darkness.
  s.players[0].aiPlaces = { [town.id]: structuredClone(town) };
  town.owner = 1;
  s.players[0].revealed.fill(0);
  w.refresh(s);
  onView(s, w, 0, (view) => {
    assert.notEqual(view.objects[town.id].owner, 0, "lost friendly town must not reappear as owner 0");
    return [];
  });
  assert.equal(s.players[0].aiPlaces?.[town.id], undefined, "stale friendly memory is cleared");
});

test("hire counts garrisoned heroes against want so makeWay defenders do not trigger endless extra hires", () => {
  const name = "random:36:2:1:1:5";
  const map = generateRandomMap(data, parseRandomMapName(name)!);
  const { state: s, world: w } = createAdventure(map, data, { seed: 5, mapFile: name, controllers: map.players.map((p) => (p.canHuman || p.canComputer ? "ai" : "none")) });
  const main = s.heroes.find((h) => !h.removed && h.owner === 0)!;
  const town = s.objects.find((o) => o.town && !o.removed && o.owner === 0)!;
  const gate = visitTile(w, town);
  main.x = Math.max(0, (gate % w.size) - 2);
  // Day 1 wants 2 heroes: 1 on map + 1 garrisoned defender with empty gate already meets want.
  const def = { ...structuredClone(main), id: s.heroes.length, x: town.x, y: town.y, z: town.z, garrison: town.id };
  s.heroes.push(def);
  s.players[0].resources[6] = 20000;
  w.refresh(s);
  const before = s.heroes.filter((h) => !h.removed && h.owner === 0).length;
  hire(s, w, 0, 0, undefined, main);
  const after = s.heroes.filter((h) => !h.removed && h.owner === 0).length;
  assert.equal(after, before, "should not hire a 3rd hero on day 1 when 2nd hero is garrisoned");
});

test("scoutSearches skips loaded couriers that can reach mainHero", () => {
  const name = "random:36:2:1:1:5";
  const map = generateRandomMap(data, parseRandomMapName(name)!);
  const { state: s, world: w } = createAdventure(map, data, { seed: 6, mapFile: name, controllers: map.players.map((p) => (p.canHuman || p.canComputer ? "ai" : "none")) });
  const main = s.heroes.find((h) => !h.removed && h.owner === 0)!;
  const courier = { ...structuredClone(main), id: s.heroes.length, x: main.x, y: main.y, z: main.z };
  s.heroes.push(courier);
  w.refresh(s);
  const paths = findPaths(w, s, courier, false);
  const look = { s, w, h: courier, main: false, mainHero: main, worth: [1, 1, 1, 1, 1, 1, 1], goals: goalsFor(false, [1, 1, 1, 1, 1, 1, 1]), claimed: new Set<number>(), guards: new Map(), danger: dangerOf(s, w, 0), mine: power(w, courier), attacks: new Set<number>(), calls: new Map() };
  const res = scoutSearches(look, paths, () => ({ threat: 0, chance: 0 }), 0.1);
  assert.equal(res.length, 0, "loaded courier with path to mainHero must not be hijacked by scoutSearches");
});

test("towardSeen skips back-edge fog away from target town and skips loaded couriers", () => {
  const name = "random:36:2:1:1:5";
  const map = generateRandomMap(data, parseRandomMapName(name)!);
  const { state: s, world: w } = createAdventure(map, data, { seed: 7, mapFile: name, controllers: map.players.map((p) => (p.canHuman || p.canComputer ? "ai" : "none")) });
  const main = s.heroes.find((h) => !h.removed && h.owner === 0)!;
  const enemyTown = s.objects.find((o) => o.town && !o.removed && o.owner !== 0)!;
  const gate = visitTile(w, enemyTown);
  const N = w.size;
  const gx = gate % N, gy = Math.floor((gate % (N * N)) / N);
  // Reveal all tiles on the town's side, leave fog only strictly farther from enemyTown than main's reachable tiles.
  s.players[0].revealed.fill(0xffffffff);
  const paths = findPaths(w, s, main, false);
  paths.delete(gate);
  for (const [k] of paths) {
    const x = k % N, y = Math.floor((k % (N * N)) / N);
    if ((x - gx) ** 2 + (y - gy) ** 2 > (main.x - gx) ** 2 + (main.y - gy) ** 2 + 25) {
      s.players[0].revealed[k >> 5] &= ~(1 << (k & 31));
    }
  }
  s.viewer = 0;
  const lookMain = { s, w, h: main, main: true, mainHero: main, worth: [1, 1, 1, 1, 1, 1, 1], goals: goalsFor(true, [1, 1, 1, 1, 1, 1, 1]), claimed: new Set<number>(), guards: new Map(), danger: dangerOf(s, w, 0), mine: power(w, main), attacks: new Set<number>(), calls: new Map() };
  // Back-edge fog only: no frontier tile has an adjacent unexplored tile closer to enemyTown.
  const backRes = towardSeen(lookMain, paths, () => ({ threat: 0, chance: 0 }), 0.1);
  assert.equal(backRes.length, 0, "towardSeen must not walk into fog strictly farther from the target town");
  // Loaded courier with path to mainHero is skipped even when fog exists toward enemyTown.
  s.players[0].revealed[gate >> 5] &= ~(1 << (gate & 31));
  const courier = { ...structuredClone(main), id: s.heroes.length };
  s.heroes.push(courier);
  w.refresh(s);
  const cPaths = findPaths(w, s, courier, false);
  cPaths.delete(gate);
  const lookCourier = { ...lookMain, h: courier, main: false, goals: goalsFor(false, [1, 1, 1, 1, 1, 1, 1]) };
  assert.equal(towardSeen(lookCourier, cPaths, () => ({ threat: 0, chance: 0 }), 0.1).length, 0, "loaded courier must deliver troops instead of chasing fog-blocked towns");
});

test("takeTown swaps a full-slot visiting hero's weakest stack with a stronger garrison hero stack", () => {
  const name = "random:36:2:1:1:5";
  const map = generateRandomMap(data, parseRandomMapName(name)!);
  const { state: s, world: w } = createAdventure(map, data, { seed: 8, mapFile: name, controllers: map.players.map((p) => (p.canHuman || p.canComputer ? "ai" : "none")) });
  const town = s.objects.find((o) => o.town && !o.removed && o.owner === 0)!;
  const h = s.heroes.find((x) => !x.removed && x.owner === 0)!;
  const gate = visitTile(w, town);
  [h.x, h.y, h.z] = [gate % w.size, Math.floor(gate / w.size) % w.size, Math.floor(gate / (w.size * w.size))];
  const kinds = TOWNS[town.subid].creatures;
  h.army = kinds.slice(0, 7).map(([base]) => ({ creature: base, count: 1 }));
  const better = kinds[6][1]!;
  const up = { ...structuredClone(h), id: s.heroes.length, x: h.x, y: h.y, z: h.z, garrison: town.id, army: [{ creature: better, count: 10 }, null, null, null, null, null, null] };
  s.heroes.push(up);
  town.town!.garrison = [null, null, null, null, null, null, null];
  w.refresh(s);
  takeTown(s, w, 0, h, town, true);
  assert.ok(h.army.some((x) => x?.creature === better && x.count === 10), "visiting hero swaps in the stronger garrison hero stack");
  assert.ok(up.army.some((x) => x?.creature === kinds[0][0] && x.count === 1), "garrison hero receives the swapped-out weakest stack");
});
