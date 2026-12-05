// Every teleport with someone at its exit (heroes.thelazy.net Monolith, Whirlpool; VCMI's CGTeleport::isExitPassable):
// a free exit carries the hero; an enemy hero there is fought from the entrance; one's own hero closes a monolith's
// exit and is met at a Subterranean Gate; an ally's hero closes it; a monster's zone over the exit is arrived in, no
// fight yet (VCMI moves teleports with IGNORE_GUARDS). A player's note 2026-11-18 11:48: "a portal with an enemy at its
// end can't be entered; it should start a fight".
import assert from "node:assert/strict";
import { test } from "node:test";
import { type AdvObject, type AdventureEvent, Obj, applyAdventureAction, buildGameData, claimDwelling, createAdventure, findPaths, generateScene, reveal, rollPortal, teleportExits, visit, visitTile } from "../src/index.ts";
import { fakeRes } from "../../../tools/shots/fake.ts";

const files = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits"] as const;
const data = buildGameData(Object.fromEntries(files.map((f) => [f, fakeRes(`${f}.txt`)!])) as Record<(typeof files)[number], Uint8Array>);

type Who = "nobody" | "enemy" | "own" | "ally" | "monster";

function scene(id: number, who: Who) {
  const map = generateScene(data, { kind: "object", id, sub: 0 });
  const { state: s, world: w } = createAdventure(map, data, { seed: 1, mapFile: `scene:object-${id}-0`, controllers: ["human", "ai"] });
  const h = s.heroes.find((x) => x.owner === 0 && !x.removed)!;
  h.movement = h.maxMovement = 3000;
  const entrance = s.objects.find((o) => o.type === id && teleportExits(s, o).length)!;
  const exit = teleportExits(s, entrance)[0];
  const to = visitTile(w, exit);
  const [x, y, z] = [to % w.size, Math.floor(to / w.size) % w.size, Math.floor(to / (w.size * w.size))];
  if (who === "enemy" || who === "ally") {
    const other = s.heroes.find((x) => x.owner === 1 && !x.removed)!;
    [other.x, other.y, other.z] = [x, y, z];
    if (who === "ally") s.players[0].team = s.players[1].team = 0;
  }
  if (who === "own") {
    const other = s.heroes.find((x) => x.owner === 1 && !x.removed)!;
    [other.x, other.y, other.z] = [x, y, z];
    other.owner = 0;
  }
  if (who === "monster") {
    const free = [[1, 1], [-1, 1], [1, 0], [-1, 0], [0, 1], [1, -1], [-1, -1]].map(([dx, dy]) => w.index(x + dx, y + dy, z)).find((i) => i >= 0 && !w.blocked(i) && !w.visitBy[i] && !w.heroAt[i] && w.map.tiles[i].terrain !== 8)!;
    const t = s.objects.find((o) => o.type === Obj.MONSTER);
    s.objects.push({ id: s.objects.length, type: Obj.MONSTER, subid: 0, def: t?.def ?? "", x: (free % w.size), y: Math.floor(free / w.size) % w.size, z, block: [0, 0, 0, 0, 0, 128], visit: [0, 0, 0, 0, 0, 128], flat: false, owner: -1, amount: 5 } as AdvObject);
  }
  w.refresh(s);
  return { s, w, h, entrance, to };
}

const fought = (ev: AdventureEvent[]) => ev.some((e) => e.e === "battle" || e.e === "offer");

for (const [id, name] of [[45, "two-way monolith"], [43, "one-way monolith"], [103, "Subterranean Gate"]] as const) {
  test(`${name}: a free exit carries the hero`, () => {
    const { s, w, h, entrance, to } = scene(id, "nobody");
    const ev = applyAdventureAction(s, w, { type: "move", hero: h.id, to: visitTile(w, entrance) }, 0);
    assert.ok(ev.some((e) => e.e === "teleport"));
    assert.equal(w.index(h.x, h.y, h.z), to);
  });
  test(`${name}: an enemy hero at the exit is fought from the entrance`, () => {
    const { s, w, h, entrance } = scene(id, "enemy");
    const ev = applyAdventureAction(s, w, { type: "move", hero: h.id, to: visitTile(w, entrance) }, 0);
    assert.ok(fought(ev), `a battle: ${JSON.stringify(ev.map((e) => e.e))}`);
    assert.equal(w.index(h.x, h.y, h.z), visitTile(w, entrance), "still at the entrance");
  });
  test(`${name}: an ally's hero at the exit: ${id === 103 ? "the two meet" : "closed"}`, () => {
    const { s, w, h, entrance } = scene(id, "ally");
    const ev = applyAdventureAction(s, w, { type: "move", hero: h.id, to: visitTile(w, entrance) }, 0);
    assert.ok(!fought(ev) && !ev.some((e) => e.e === "teleport"));
    assert.equal(ev.some((e) => e.e === "meet"), id === 103);
  });
  test(`${name}: one's own hero at the exit: ${id === 103 ? "the two meet" : "closed"}`, () => {
    const { s, w, h, entrance } = scene(id, "own");
    const ev = applyAdventureAction(s, w, { type: "move", hero: h.id, to: visitTile(w, entrance) }, 0);
    assert.ok(!fought(ev) && !ev.some((e) => e.e === "teleport"));
    assert.equal(ev.some((e) => e.e === "meet"), id === 103);
  });
  test(`${name}: a route to the hero at the far side ends on it (the fight or the meeting known before the click), only over a seen exit`, () => {
    for (const who of ["enemy", "own", "ally"] as const) {
      const { s, w, h, to, entrance } = scene(id, who);
      reveal(s, w, 0, to % w.size, Math.floor(to / w.size) % w.size, Math.floor(to / (w.size * w.size)), 2);
      // (Through the entrance: the far side may be reachable on foot in the small scene too.)
      const reach = findPaths(w, s, h, true).get(to)?.prev === visitTile(w, entrance);
      // An enemy is fought, one's own or an ally's met at a gate; else the exit is closed and no route goes there.
      assert.equal(reach, who === "enemy" || id === 103, `${who}: route to the far side`);
      if (who === "enemy") {
        const ev = applyAdventureAction(s, w, { type: "move", hero: h.id, to }, 0);
        assert.ok(fought(ev), `walked: a battle ${JSON.stringify(ev.map((e) => e.e))}`);
      }
    }
    const { s, w, h, to, entrance } = scene(id, "enemy");
    const p = s.players[0];
    p.revealed = p.revealed.map(() => 0) as typeof p.revealed;
    reveal(s, w, 0, h.x, h.y, h.z, 1);
    assert.notEqual(findPaths(w, s, h, true).get(to)?.prev, visitTile(w, entrance), "an unseen exit: no route through");
  });
  test(`${name}: a monster's zone over the exit: arrived in, the fight on the next step`, () => {
    const { s, w, h, entrance, to } = scene(id, "monster");
    assert.ok(w.guardedBy[to], "the exit is watched");
    const ev = applyAdventureAction(s, w, { type: "move", hero: h.id, to: visitTile(w, entrance) }, 0);
    assert.ok(ev.some((e) => e.e === "teleport"));
    assert.equal(w.index(h.x, h.y, h.z), to);
  });
}

test("a whirlpool: an enemy's boat at the other whirlpool is fought; one's own closes it", () => {
  for (const who of ["enemy", "own"] as const) {
    const map = generateScene(data, { kind: "object", id: Obj.WHIRLPOOL, sub: 0 });
    const { state: s, world: w } = createAdventure(map, data, { seed: 1, mapFile: "scene:object-111-0", controllers: ["human", "ai"] });
    const h = s.heroes.find((x) => x.owner === 0 && !x.removed)!;
    const [a, b] = s.objects.filter((o) => o.type === Obj.WHIRLPOOL);
    const boat = { id: s.objects.length, type: Obj.BOAT, subid: 0, def: "", x: h.x, y: h.y, z: h.z, block: [0, 0, 0, 0, 0, 0], visit: [0, 0, 0, 0, 0, 0], flat: false, owner: -1, carriedBy: h.id } as AdvObject;
    s.objects.push(boat);
    h.boat = boat.id;
    const other = s.heroes.find((x) => x.owner === 1 && !x.removed)!;
    const to = visitTile(w, b);
    [other.x, other.y, other.z] = [to % w.size, Math.floor(to / w.size) % w.size, 0];
    if (who === "own") other.owner = 0;
    w.refresh(s);
    const [x, y] = [h.x, h.y];
    const ev = visit(s, w, h, a);
    assert.equal(fought(ev), who === "enemy", who);
    assert.deepEqual([h.x, h.y], [x, y], `${who}: not carried`);
  }
});

test("Portal of Summoning: a dwelling flagged by the map counts, and an empty portal fills when a dwelling is flagged mid-week", () => {
  const map = generateScene(data, { kind: "building", id: 22, sub: 5 });
  const { state: s, world: w } = createAdventure(map, data, { seed: 1, mapFile: "scene:building-22-5", controllers: ["human", "ai"] });
  const town = s.objects.find((o) => o.town && o.owner === 0)!;
  if (!town.town!.built.includes(22)) town.town!.built.push(22);
  const dwelling = s.objects.find((o) => o.type === 17 && o.owner === 0)!;
  assert.ok(dwelling, "the scene's own dwelling");
  // (As a map's own flag: its stock never made by a visit.)
  delete dwelling.dwelling;
  rollPortal(s, w, town);
  assert.ok((town.data?.portal as { available: number } | undefined)?.available, "the map's flagged dwelling lends its creatures");
  // No dwelling: dark; a dwelling flagged mid-week fills it at once.
  dwelling.owner = -1;
  rollPortal(s, w, town);
  assert.equal(town.data?.portal, undefined);
  const h = s.heroes.find((x) => x.owner === 0 && !x.removed)!;
  claimDwelling(s, w, h, dwelling);
  assert.ok((town.data?.portal as { available: number } | undefined)?.available, "filled on the flag");
});
