// Every way creatures come to a hero goes through one step (adventure/offer.ts; The owner 2026-11-20: "ensuring stack management
// is ALWAYS there on gifted creatures"): with a full army a player's hero gets the garrison window to make room, never a
// silent loss, and the computer keeps its strongest stacks at once. Each source is walked here with a full army; the
// last test fails when new code adds creatures to an army by itself instead of through the step.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { type AdvObject, type AdventureEvent, type AdventureState, type Hero, BANKS, Obj, applyAdventureAction, applyCampaignBonus, bankReward, buildGameData, createAdventure, finishBattle, generateScene, joinerEvents, mapData, runAi, visitTile } from "../src/index.ts";
import type { World } from "../src/adventure/world.ts";
import { fakeRes } from "../../../tools/shots/fake.ts";

const files = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits"] as const;
const data = buildGameData(Object.fromEntries(files.map((f) => [f, fakeRes(`${f}.txt`)!])) as Record<(typeof files)[number], Uint8Array>);

/** A scene with the object, the player's hero beside it with seven stacks none of which is `not`. */
function scene(id: number, sub = 0, controller: "human" | "ai" = "human") {
  const map = generateScene(data, { kind: "object", id, sub });
  const { state: s, world: w } = createAdventure(map, data, { seed: 1, mapFile: `scene:object-${id}-${sub}`, controllers: [controller, "ai"] });
  const h = s.heroes.find((x) => x.owner === 0 && !x.removed)!;
  h.movement = h.maxMovement = 3000;
  const o = s.objects.find((x) => x.type === id && !x.removed)!;
  assert.ok(o, `the scene has object ${id}:${sub}`);
  return { s, w, h, o };
}

/** Seven stacks of strong creatures other than `not` (each a different kind): a full army that wins small fights. */
function fullArmy(w: World, h: Hero, not: number[]) {
  const strong = w.creatures.filter((c) => c && c.level >= 6 && !not.includes(c.id) && c.id < 145).slice(0, 7);
  h.army = strong.map((c) => ({ creature: c.id, count: 200 }));
  assert.equal(h.army.filter((x) => x).length, 7);
}

const windowFor = (ev: AdventureEvent[], h: Hero) => ev.some((e) => e.e === "joiners" && e.hero === h.id);

/** The player's hero: the window opened, the creatures wait in it, the army is untouched. */
function waits(ev: AdventureEvent[], h: Hero, creature: number, count: number, before: unknown) {
  assert.ok(windowFor(ev, h), `the garrison window opens: ${JSON.stringify(ev.map((e) => e.e))}`);
  assert.deepEqual(h.joiners?.find((x) => x?.creature === creature), { creature, count });
  assert.deepEqual(h.army, before, "the army as it was, for the player to rearrange");
}

/** Visits; a question (a bank's "attack?", a box's "open?") is answered yes; a battle is fought by the computer and settled. */
function visitAll(s: AdventureState, w: World, h: Hero, o: AdvObject): AdventureEvent[] {
  const gate = visitTile(w, o);
  const ev = applyAdventureAction(s, w, { type: "move", hero: h.id, to: gate }, h.owner);
  if (h.offer) ev.push(...applyAdventureAction(s, w, { type: "answerOffer", hero: h.id, accept: true }, h.owner));
  const b = s.battles[h.owner]?.battle;
  if (b) {
    b.sides[0].controller = "ai";
    runAi(b);
    assert.equal(b.winner, 0, "the full army wins");
    ev.push(...finishBattle(s, w, h.owner));
  }
  return ev;
}

test("Griffin Conservatory won with a full army: the Angels wait in the garrison window (2026-11-18 07:54)", () => {
  const { s, w, h, o } = scene(16, 2);
  const [angel, n] = BANKS["16:2"].levels[0].creatures![0];
  o.bank = { level: 0, guards: o.bank?.guards ?? [], ...(o.bank ?? {}) } as typeof o.bank;
  fullArmy(w, h, [angel]);
  const ev = visitAll(s, w, h, o);
  assert.ok(h.joiners?.some((x) => x?.creature === angel), `the Angels wait: ${JSON.stringify(h.joiners)} ${JSON.stringify(ev.map((e) => e.e))}`);
  assert.ok(windowFor(ev, h));
  // Room made: the last stack goes up and the Angels come down; OK leaves the stack behind.
  const angels = h.joiners!.findIndex((x) => x?.creature === angel);
  applyAdventureAction(s, w, { type: "moveJoiners", hero: h.id, from: { who: "joiners", slot: angels }, to: { who: "hero", slot: 6 } }, 0);
  assert.equal(h.army[6]?.creature, angel);
  assert.ok((h.army[6]?.count ?? 0) >= n);
  applyAdventureAction(s, w, { type: "closeJoiners", hero: h.id }, 0);
  assert.equal(h.joiners, undefined);
});

test("every creature bank's reward: a full army gets the window, the computer keeps its strongest", () => {
  for (const [key, bank] of Object.entries(BANKS)) {
    const lvl = bank.levels.findIndex((l) => l.creatures?.length);
    if (lvl < 0) continue;
    for (const controller of ["human", "ai"] as const) {
      const { s, w, h } = scene(16, 2, controller);
      const o = { ...s.objects.find((x) => x.type === 16)!, subid: Number(key.split(":")[1]), type: Number(key.split(":")[0]) };
      o.bank = { level: lvl, guards: [] } as unknown as typeof o.bank;
      const given = bank.levels[lvl].creatures!;
      fullArmy(w, h, given.map(([c]) => c));
      const before = structuredClone(h.army);
      bankReward(s, w, h, o);
      const ev = joinerEvents(s);
      if (controller === "human") for (const [c, n] of given) waits(ev, h, c, n, before);
      else {
        assert.equal(ev.length, 0, "no window for the computer");
        assert.equal(h.joiners, undefined);
        assert.equal(h.army.filter((x) => x).length, 7);
      }
    }
  }
});

for (const [id, name] of [[Obj.PANDORAS_BOX, "Pandora's box"], [Obj.EVENT, "map event"]] as const) {
  test(`${name} giving creatures to a full army: the garrison window`, () => {
    const { s, w, h, o } = scene(id);
    const d = mapData(w, o);
    const c = w.creatures.find((x) => x && x.level === 1)!.id;
    d.creatures = [{ creature: c, count: 9 }];
    d.guards = undefined;
    d.army = undefined;
    fullArmy(w, h, [c]);
    const before = structuredClone(h.army);
    const ev = visitAll(s, w, h, o);
    waits(ev, h, c, 9, before);
  });
}

test("a wandering stack that joins a full army: the garrison window", () => {
  const { s, w, h, o } = scene(Obj.MONSTER);
  fullArmy(w, h, [o.subid]);
  const before = structuredClone(h.army);
  o.data = { ...(o.data ?? {}), aggression: -4 };
  mapData(w, o).joiningPercentage = 100;
  h.skills = [[4, 3]];
  const ev = visitAll(s, w, h, o);
  waits(ev, h, o.subid, o.amount ?? 1, before);
});

test("a map dwelling's recruits with a full army: the garrison window, the price paid only for those taken", () => {
  const { s, w, h, o } = scene(17);
  visitAll(s, w, h, o);
  const d = o.dwelling!;
  s.players[0].resources.fill(100000);
  d.available[0] = 5;
  fullArmy(w, h, []);
  const before = structuredClone(h.army);
  const ev = applyAdventureAction(s, w, { type: "recruitDwelling", hero: h.id, object: o.id, slot: 0, count: 3 }, 0);
  assert.ok(windowFor(ev, h));
  assert.equal(h.joiners?.find((x) => x)?.count, 3);
  assert.deepEqual(h.army, before);
});

test("a campaign's creature bonus for a full army: the window as the map opens", () => {
  const { s, w, h } = scene(Obj.MONSTER);
  const c = w.creatures.find((x) => x && x.level === 2)!.id;
  fullArmy(w, h, [c]);
  const before = structuredClone(h.army);
  applyCampaignBonus(s, w, 0, { type: "creatures", hero: h.type, creature: c, amount: 12 } as Parameters<typeof applyCampaignBonus>[3]);
  waits(joinerEvents(s), h, c, 12, before);
  assert.deepEqual(joinerEvents(s), [], "told once");
});

test("the window's own actions keep the creatures waiting; OK or moving on lets them go (2026-11-22: Griffins bought, a stack dismissed, Griffins gone)", () => {
  const { s, w, h, o } = scene(17);
  visitAll(s, w, h, o);
  const d = o.dwelling!;
  s.players[0].resources.fill(100000);
  d.available[0] = 7;
  fullArmy(w, h, []);
  applyAdventureAction(s, w, { type: "recruitDwelling", hero: h.id, object: o.id, slot: 0, count: 7 }, 0);
  const bought = h.joiners?.find((x) => x)?.creature;
  assert.ok(bought !== undefined, "they wait");
  const gold = s.players[0].resources[6];
  // Dismiss in the window (the creature window's button), the hero screen's own moves, a level-up answered beside it.
  applyAdventureAction(s, w, { type: "dismissStack", hero: h.id, slot: 3 }, 0);
  applyAdventureAction(s, w, { type: "transfer", heroes: [h.id, h.id], kind: "army", from: { who: 0, slot: 4 }, to: { who: 0, slot: 3 } }, 0);
  applyAdventureAction(s, w, { type: "sleep", hero: h.id, asleep: false }, 0);
  assert.deepEqual(h.joiners?.find((x) => x), { creature: bought, count: 7 }, "still waiting");
  const free = h.army.findIndex((x) => !x);
  applyAdventureAction(s, w, { type: "moveJoiners", hero: h.id, from: { who: "joiners", slot: 0 }, to: { who: "hero", slot: free }, count: 5 }, 0);
  applyAdventureAction(s, w, { type: "closeJoiners", hero: h.id }, 0);
  assert.equal(h.joiners, undefined);
  assert.equal(h.army[free]?.count, 5);
  assert.equal(d.available[0], 2, "the two left above go back to the dwelling");
  assert.ok(s.players[0].resources[6] > gold, "and their price comes back");
  // Moving on without the window (no screen does: it is modal) is its OK.
  d.available[0] = 3;
  fullArmy(w, h, []);
  applyAdventureAction(s, w, { type: "recruitDwelling", hero: h.id, object: o.id, slot: 0, count: 3 }, 0);
  assert.ok(h.joiners);
  applyAdventureAction(s, w, { type: "visit", hero: h.id }, 0);
  assert.equal(d.available[0], 3, "back in the dwelling");
});

test("a level-up won with the creatures: choosing the skill keeps them waiting", () => {
  const { s, w, h } = scene(Obj.MONSTER);
  const c = w.creatures.find((x) => x && x.level === 2)!.id;
  fullArmy(w, h, [c]);
  applyCampaignBonus(s, w, 0, { type: "creatures", hero: h.type, creature: c, amount: 4 } as Parameters<typeof applyCampaignBonus>[3]);
  joinerEvents(s);
  try {
    applyAdventureAction(s, w, { type: "chooseSkill", hero: h.id, option: 0 }, 0);
  } catch {
    // (No level-up waiting here: refused, and a refusal must not cost them either.)
  }
  assert.deepEqual(h.joiners?.find((x) => x), { creature: c, count: 4 });
});

test("creatures given outside the player's turn (a day's event) can still be arranged", () => {
  const { s, w, h } = scene(Obj.MONSTER);
  const c = w.creatures.find((x) => x && x.level === 2)!.id;
  fullArmy(w, h, [c]);
  applyCampaignBonus(s, w, 0, { type: "creatures", hero: h.type, creature: c, amount: 4 } as Parameters<typeof applyCampaignBonus>[3]);
  joinerEvents(s);
  s.current = 1;
  applyAdventureAction(s, w, { type: "moveJoiners", hero: h.id, from: { who: "joiners", slot: 0 }, to: { who: "hero", slot: 0 } }, 0);
  assert.equal(h.army[0]?.creature, c);
});

/**
 * Only offer.ts puts creatures into a hero's army (placeStack): a new source must call `offerCreatures`. The places
 * below place creatures themselves on purpose, each for its reason; anything else that does fails here.
 */
const ALLOWED: Record<string, string> = {
  "offer.ts": "the step itself",
  "combat.ts": "Necromancy raises nothing with no room (the original); a siege merges the garrison into the defender",
  "town.ts": "recruits (asked before buying) and the garrison swap (refused with the original's reason when they don't fit)",
  "armies.ts": "the player's own moves between armies (garrison, exchange, joiners window)",
  "trades.ts": "the Skeleton Transformer turns stacks into one kind",
  "scripts.ts": "a town's event fills the town's own garrison first (a hero there gets the offer)",
  "rules.ts": "a hired hero takes the town's garrison where it fits (the rest stays in the garrison)",
};
test("no source of creatures skips the offer step", () => {
  const dir = join(import.meta.dirname, "../src/adventure");
  const bad: string[] = [];
  for (const f of readdirSync(dir)) {
    if (!f.endsWith(".ts") || ALLOWED[f] || /^ai|^plan|^fresh|cases|cheats|scenes|starts|heroFactory|create|occasions/.test(f)) continue;
    const text = readFileSync(join(dir, f), "utf8");
    text.split("\n").forEach((line, i) => {
      if (/placeStack\(|addToStacks\(|\.army\[[^\]]+\]!?\s*=\s*\{|\.army\[[^\]]+\]!?\.count\s*\+=/.test(line) && !line.trim().startsWith("//")) bad.push(`${f}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(bad, [], "creatures added to an army without offerCreatures (adventure/offer.ts)");
});
