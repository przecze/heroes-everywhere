// The grand strategy (kingdom/strategy.ts, PL_GRAND, built and off): a kingdom is measured by the army it can put into
// one battle, all its troops gathered under its best leader. Ahead of a rival by that measure it is at war with it;
// behind every rival it holds. While its main hero leads less than its muster's share, the troops elsewhere are worth
// their share of the war to bring; its towns keep troops against raiders only; and a rival's town well held is gone for
// only when it is the war's.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeRes } from "../../../tools/shots/fake.ts";

// (The switch is read as the plan loads: this file, a process of its own, sets it first. Seat 1 plays without it.)
process.env.PL_GRAND = "1";
process.env.PL_OFF_GRAND = "1";
const { TOWNS, buildGameData, createAdventure, dwellingId, generateRandomMap, parseRandomMapName, townUpgradeCost, visitTile } = await import("../src/index.ts");
const { musterWorth, mustering, raiderCap, stanceOf, stranded, takes, upgradeWorth } = await import("../src/adventure/kingdom/strategy.ts");
const { arrive } = await import("../src/adventure/plan/arrive.ts");
const { swapOn } = await import("../src/adventure/plan/army.ts");
const { mindOf } = await import("../src/adventure/plan/mind.ts");

const files = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits"] as const;
const data = buildGameData(Object.fromEntries(files.map((f) => [f, fakeRes(`${f}.txt`)!])) as Record<(typeof files)[number], Uint8Array>);

/** Four kingdoms, each one hero and its towns; seat `owner`'s hero leads `led` of its town's seventh-level creatures and
 * its first town holds `home` of them; every rival's hero leads `theirs` of its own. */
function world(owner: number, led: number, home: number, theirs: number) {
  const name = "random:36:4:1:1:5";
  const map = generateRandomMap(data, parseRandomMapName(name)!);
  const { state: s, world: w } = createAdventure(map, data, { seed: 3, mapFile: name, controllers: map.players.map((p) => (p.canHuman || p.canComputer ? "ai" : "none")) });
  s.current = owner;
  const townOf = (p: number) => s.objects.find((o) => o.town && !o.removed && o.owner === p)!;
  const top = (p: number) => TOWNS[townOf(p).subid].creatures[6][0];
  for (const h of s.heroes) {
    if (h.removed || h.owner < 0 || h.x === undefined) continue;
    h.primary = [5, 5, h.primary[2], h.primary[3]];
    h.army = [{ creature: top(h.owner), count: h.owner === owner ? led : theirs }, null, null, null, null, null, null];
  }
  for (const o of s.objects) if (o.town && !o.removed) o.town.garrison = [null, null, null, null, null, null, null];
  townOf(owner).town!.garrison[0] = { creature: top(owner), count: home };
  const main = s.heroes.find((h) => !h.removed && h.owner === owner && h.x !== undefined)!;
  mindOf(s, owner).main = main.id;
  w.refresh(s);
  return { s, w, main, townOf };
}

test("ahead of its rivals with its troops gathered, a kingdom is at war with one of them; without the switch it has no stance", () => {
  const { s, w } = world(0, 100, 100, 100);
  const st = stanceOf(s, w, 0);
  assert.equal(st?.mode, "war", "200 gathered against 100 each");
  assert.ok(st!.rival !== undefined && st!.lead[st!.rival] >= 1.25, "on a rival it leads");
  assert.ok(Math.abs(st!.mustered - 0.5) < 0.05, "its main hero leads half of what can come to it");
  assert.equal(mindOf(s, 0).stance?.rival, st!.rival, "kept in its memory");
  assert.ok(swapOn(0) && !swapOn(1), "and its heroes take the best seven kinds");
  const off = world(1, 100, 100, 100);
  assert.equal(stanceOf(off.s, off.w, 1), undefined);
  assert.equal(raiderCap(off.s, off.w, 1), undefined);
  assert.equal(musterWorth(off.s, off.w, 1, 1000), 0);
});

test("behind every rival it holds, and a town well held is no target; a cheap one, a last one and the war's are", () => {
  const { s, w, main, townOf } = world(0, 50, 0, 100);
  const st = stanceOf(s, w, 0);
  assert.equal(st?.mode, "hold", "50 against 100 each");
  const theirs = townOf(1);
  const mine = main.army[0]!.count * (w.creatures[main.army[0]!.creature]?.aiValue ?? 0);
  // (A second town for the rival, so that this one is not its last.)
  const spare = s.objects.find((o) => o.town && !o.removed && o.owner < 0);
  if (spare) spare.owner = 1;
  assert.equal(takes(s, w, 0, main, theirs, 0.5 * mine), !spare, "held by half our army: not gone for (unless it is the rival's last)");
  assert.equal(takes(s, w, 0, main, theirs, 0.1 * mine), true, "held by a tenth: taken");
  const war = world(0, 300, 0, 100);
  const at = stanceOf(war.s, war.w, 0)!;
  assert.equal(at.mode, "war");
  const foe = war.townOf(at.rival!);
  const more = war.s.objects.find((o) => o.town && !o.removed && o.owner < 0);
  if (more) more.owner = at.rival!;
  const army = 300 * (war.w.creatures[war.main.army[0]!.creature]?.aiValue ?? 0);
  assert.equal(takes(war.s, war.w, 0, war.main, foe, 0.5 * army), true, "the war's town, the muster done");
});

test("the muster: troops away from the main hero are worth their share of the war, and the towns keep them only against raiders", () => {
  const { s, w, main } = world(0, 100, 300, 100);
  const st = stanceOf(s, w, 0)!;
  assert.ok(mustering(st), "the main hero leads a quarter");
  // (The gathered army is 400 of one creature, at the plan's price for it.)
  const each = st.gathered / 400;
  assert.ok(main.army[0]!.count === 100 && each > 0);
  const half = musterWorth(s, w, 0, 200 * each, true);
  assert.ok(half > 0 && Math.abs(half - st.worth / 2) < 0.01 * st.worth, "half the gathered army: half the war's worth");
  assert.ok((raiderCap(s, w, 0) ?? Infinity) < 0.1 * st.gathered, "a force of a tenth of our army is no raider");
  assert.deepEqual(stranded(s, w, 0), [], "its town is a walk from the main hero: no troops stand cut off from it");
  const done = world(0, 300, 50, 100);
  assert.equal(musterWorth(done.s, done.w, 0, 50 * each, true), 0, "the muster done, the main hero walks for no more");
  assert.ok(musterWorth(done.s, done.w, 0, 50 * each) > 0, "a courier still brings them");
});

test("upgradeWorth requires full-stack affordability beyond reserve, and arrive upgrades immediately", () => {
  const { s, w, main, townOf } = world(0, 10, 0, 10);
  const town = townOf(0);
  const [base, up] = TOWNS[town.subid].creatures[0];
  assert.ok(up !== undefined, "level-0 creature has an upgrade");
  town.town!.built = [...new Set([...town.town!.built, dwellingId(0, true)])];
  town.town!.available = town.town!.available.map(() => 0);
  main.army[1] = { creature: base, count: 10 };
  const fullCost = townUpgradeCost(w, base, up!, 10);
  assert.ok(fullCost[6] > 0);
  // Less gold than the whole stack needs: cannot upgrade a partial stack, so upgradeWorth must be 0.
  s.players[0].resources = [99, 99, 99, 99, 99, 99, Math.max(0, fullCost[6] - 1)];
  mindOf(s, 0).saving = 0;
  assert.equal(upgradeWorth(s, w, 0, main, town), 0, "partial-stack gold must not score an impossible upgrade");
  // Enough total gold, but reserve (mind.saving) locks it: still 0.
  s.players[0].resources[6] = fullCost[6] + 500;
  mindOf(s, 0).saving = 600;
  assert.equal(upgradeWorth(s, w, 0, main, town), 0, "reserved gold must not be counted toward upgradeWorth");
  // Enough unreserved gold: positive worth, and arrive upgrades the stack immediately while preserving reserve.
  mindOf(s, 0).saving = 500;
  assert.ok(upgradeWorth(s, w, 0, main, town) > 0, "affordable full stack beyond reserve has positive upgradeWorth");
  const gate = visitTile(w, town);
  main.x = gate % w.size;
  main.y = Math.floor(gate / w.size) % w.size;
  main.z = town.z;
  w.refresh(s);
  arrive(s, w, 0, main, { e: "town", hero: main.id, object: town.id }, main);
  assert.equal(main.army[1]?.creature, up, "main hero upgrades affordable stack on arrival");
  assert.ok(s.players[0].resources[6] >= 500, "gold reserve is preserved on arrival upgrade");
});
