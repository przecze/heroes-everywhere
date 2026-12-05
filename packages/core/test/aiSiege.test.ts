// What the computer reckons holds a rival's town (plan/defenders.ts, plan/fight.ts, playerView.ts): the hero in its
// gate, the hero up in its garrison seen with the town, the two of them as two battles, the attack bar, and the day's
// campaign reckoned again for the army a battle left (plan/campaign.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildGameData, createAdventure, generateRandomMap, parseRandomMapName } from "../src/index.ts";
import { bandCount, bandGuess, bandLow, bandTop, viewFor } from "../src/adventure/playerView.ts";
import { frontsOf } from "../src/adventure/plan/campaign.ts";
import { homeDefender } from "../src/adventure/plan/defenders.ts";
import { ATTACK_BAR, gateAndUp, rivalOutcomes, siegeStacks, townOutcomes } from "../src/adventure/plan/fight.ts";
import { type AdventureState, type AdvObject, type ArmySlot, type Hero, Obj } from "../src/adventure/types.ts";
import { type World, isRevealed, reveal, visitTile } from "../src/adventure/world.ts";
import { fakeRes } from "../../../tools/shots/fake.ts";

const files = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits"] as const;
const data = buildGameData(Object.fromEntries(files.map((f) => [f, fakeRes(`${f}.txt`)!])) as Record<(typeof files)[number], Uint8Array>);

/** A two-player map: our hero, the rival's town, the rival's hero put in its gate, and a second one to put up. */
function start(): { s: AdventureState; w: World; h: Hero; o: AdvObject; guest: Hero; second: Hero } {
  const name = "random:36:2:1:1:5";
  const map = generateRandomMap(data, parseRandomMapName(name)!);
  const { state: s, world: w } = createAdventure(map, data, { seed: 3, mapFile: name, controllers: map.players.map((p) => (p.canHuman || p.canComputer ? "ai" : "none")) });
  const h = s.heroes.find((x) => !x.removed && x.owner >= 0)!;
  const o = s.objects.find((x) => !x.removed && x.town && x.owner >= 0 && x.owner !== h.owner)!;
  const guest = s.heroes.find((x) => !x.removed && x.owner === o.owner)!;
  const gate = visitTile(w, o);
  const n = w.size;
  [guest.x, guest.y, guest.z] = [gate % n, Math.floor(gate / n) % n, Math.floor(gate / (n * n))];
  delete guest.garrison;
  // (A second hero of the rival's, a copy with an id of its own, off the map until a test puts it somewhere.)
  const second = { ...(structuredClone(guest) as Hero), id: s.heroes.length, name: "Second", removed: true };
  s.heroes.push(second);
  o.town!.garrison = o.town!.garrison.map(() => null);
  w.refresh(s);
  return { s, w, h, o, guest, second };
}
const stacks = (creature: number, count: number): (ArmySlot | null)[] => [{ creature, count }, null, null, null, null, null, null];
const share = (outs: { win: boolean }[]) => outs.filter((x) => x.win).length / Math.max(1, outs.length);

test("the hero standing in a town's gate is what holds it today (a main army attacked 'at 1.00' past the army in the gate, 2026-11-26)", () => {
  const { s, w, h, o, guest } = start();
  assert.equal(homeDefender(s, w, o, 1, h.owner)?.id, guest.id, "the hero in the gate, two tiles from the town's corner");
  assert.deepEqual(siegeStacks(s, w, o, homeDefender(s, w, o, 1, h.owner)).map((x) => x.creature).sort(), guest.army.filter((x) => x && x.count > 0).map((x) => x!.creature).sort());
});

test("a hero up in a garrison is seen with its town, by the gate alone too (a scout attacked two Genies behind walls 'at 1.00', 2026-11-26)", () => {
  const { s, w, h, o, guest } = start();
  guest.garrison = o.id;
  w.refresh(s);
  // (Our side has seen the tile of the gate and its near side, not the town's own corner two tiles on.)
  const gate = visitTile(w, o);
  const n = w.size;
  const me = s.players[h.owner];
  me.revealed = me.revealed.map(() => 0);
  reveal(s, w, h.owner, (gate % n) - 1, Math.floor(gate / n) % n, o.z, 1);
  assert.equal(isRevealed(s, h.owner, gate), true);
  assert.equal(isRevealed(s, h.owner, w.index(o.x, o.y, o.z)), false);
  const view = viewFor(s, w, h.owner, [], { shroud: true, bands: true }).state;
  assert.equal(view.objects[o.id].removed ?? false, false, "the town is in the view");
  assert.equal(view.heroes[guest.id].removed ?? false, false, "and so is the hero up in it");
  assert.equal(view.heroes[guest.id].garrison, o.id);
  assert.ok(view.heroes[guest.id].army.some((x) => x && x.count > 0), "with its army (in bands)");
  // (And a town none of whose tiles is seen keeps its hero hidden.)
  me.revealed = me.revealed.map(() => 0);
  assert.equal(viewFor(s, w, h.owner, [], { shroud: true, bands: true }).state.heroes[guest.id].removed, true);
});

test("a rival's army is read where its stacks lie in their bands, not at the bands' middles; a monster keeps the middle, its band's name (Carpe Diem, 2026-11-27: 32,830 stood beside 14,680 read as 17,500)", () => {
  const { s, w, h, o, guest } = start();
  const counts = [24, 63, 17, 2, 8, 120];
  guest.army = [...counts.map((count, creature) => ({ creature, count })), null];
  o.town!.garrison = [{ creature: 0, count: 24 }, { creature: 1, count: 63 }, null, null, null, null, null];
  const monster = s.objects.find((x) => !x.removed && x.type === Obj.MONSTER && x.amount !== undefined)!;
  monster.amount = 24;
  const gate = visitTile(w, o);
  const n = w.size;
  reveal(s, w, h.owner, gate % n, Math.floor(gate / n) % n, o.z, 3);
  const read = (guess: boolean) => viewFor(s, w, h.owner, [], { bands: true, guess }).state;
  assert.deepEqual(read(false).heroes[guest.id].army.map((x) => x?.count ?? 0), [35, 75, 15, 3, 7, 175, 0], "at the middles, as before");
  const view = read(true);
  assert.deepEqual(view.heroes[guest.id].army.map((x) => x?.count ?? 0), [30, 65, 14, 3, 7, 140, 0], "where such stacks lie");
  assert.deepEqual(view.objects[o.id].town!.garrison.map((x) => x?.count ?? 0), [30, 65, 0, 0, 0, 0, 0], "a town's garrison the same");
  assert.equal(view.objects[monster.id].amount, 35, "a monster's count stays its band's middle: the plan prices its fight over the band");
  assert.equal(s.heroes[guest.id].army[0]!.count, 24, "the game's own army is untouched");
  // (Every reading lies in its band, and never above the middle.)
  for (let k = 1; k < 1000; k++) {
    const top = bandTop(bandCount(k));
    assert.ok(bandGuess(k) >= bandLow(top) && bandGuess(k) <= bandCount(k), `${k} read as ${bandGuess(k)}`);
  }
});

test("a town with a hero in the gate and one up is two battles: the one in the gate before the walls, then the one up", () => {
  const { s, w, h, o, guest, second } = start();
  const kind = h.army.find((x) => x && x.count > 0)!.creature;
  second.removed = false;
  second.garrison = o.id;
  [second.x, second.y, second.z] = [guest.x, guest.y, guest.z];
  guest.army = stacks(kind, 30);
  second.army = stacks(kind, 30);
  w.refresh(s);
  const keeper = homeDefender(s, w, o, 1, h.owner);
  const two = gateAndUp(s, w, o, keeper, h.owner);
  assert.deepEqual(two?.map((x) => x.id), [guest.id, second.id], "the gate first, then the garrison");
  // An army that beats either alone by a little does not beat both in turn as surely.
  h.army = stacks(kind, 45);
  const first = share(rivalOutcomes(s, w, h, siegeStacks(s, w, o, guest), -1, { hero: guest, owner: guest.owner }));
  const both = share(townOutcomes(s, w, h, o, keeper));
  assert.ok(both <= first, `both fights (${both}) are no likelier won than the first (${first})`);
  // A huge army wins both; a tiny one neither, and under the attack bar nothing is reckoned dealt.
  h.army = stacks(kind, 3000);
  assert.equal(share(townOutcomes(s, w, h, o, keeper, ATTACK_BAR)), 1);
  h.army = stacks(kind, 2);
  const lost = townOutcomes(s, w, h, o, keeper, ATTACK_BAR);
  assert.equal(share(lost), 0);
  assert.ok(lost.every((x) => !x.dealt), "no damage counted for a battle the plan does not start");
  // With nobody in the gate it is the one siege of the hero up.
  guest.removed = true;
  w.refresh(s);
  assert.equal(gateAndUp(s, w, o, homeDefender(s, w, o, 1, h.owner), h.owner), undefined);
  assert.equal(homeDefender(s, w, o, 1, h.owner)?.id, second.id);
});

test("the day's campaign is reckoned again for the army a battle left (after the fight in the gate an army walked on into the walls on the morning's odds, 2026-11-26)", () => {
  const { s, w, h } = start();
  const morning = frontsOf(s, w, h.owner, h);
  assert.equal(frontsOf(s, w, h.owner, h), morning, "the same army, the same day: the morning's campaign stands");
  h.army = stacks(h.army.find((x) => x && x.count > 0)!.creature, 2);
  assert.notEqual(frontsOf(s, w, h.owner, h), morning, "an army a battle has cut down has its campaign reckoned afresh");
});
