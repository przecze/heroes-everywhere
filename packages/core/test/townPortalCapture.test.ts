// Town Portal and taking a town, against the HoMM3 / HotA wiki (heroes.thelazy.net): runs on the stand-in data,
// so it guards the rules without the game files.
import assert from "node:assert/strict";
import { test } from "node:test";
import { B, Obj, SPELL, buildGameData, cannotCastAdventure, castAdventure, createAdventure, generateRandomMap, parseRandomMapName, portalTowns, randomMapName, visit, visitTile } from "../src/index.ts";
import { fakeRes } from "../../../tools/shots/fake.ts";

const files = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits"] as const;
const data = buildGameData(Object.fromEntries(files.map((f) => [f, fakeRes(`${f}.txt`)!])) as Record<(typeof files)[number], Uint8Array>);

function game(seed = 4) {
  const name = randomMapName({ size: 72, players: 4, humans: 4, monsters: 1, seed });
  const map = generateRandomMap(data, parseRandomMapName(name)!);
  const { state: s, world: w } = createAdventure(map, data, { seed: 1, mapFile: name, controllers: map.players.map((p) => (p.canHuman || p.canComputer ? "human" : "none")) });
  const h = s.heroes.find((x) => !x.removed && x.owner === 0)!;
  // Only this hero on the map, a step out of its town's gate, so every gate is free.
  for (const x of s.heroes) if (x !== h) x.removed = true;
  const towns = s.objects.filter((o) => o.town && !o.removed && visitTile(w, o) >= 0);
  for (let i = 0; i < w.size * w.size; i++) {
    const p = { x: i % w.size, y: Math.floor(i / w.size) };
    const at = w.index(p.x, p.y, h.z);
    if (Math.abs(p.x - h.x) + Math.abs(p.y - h.y) === 2 && !w.blocked(at) && !w.visitBy[at]) { [h.x, h.y] = [p.x, p.y]; break; }
  }
  w.refresh(s);
  return { s, w, h, towns };
}
// (The stand-in spell table has made-up schools: Town Portal is Earth Magic, level 4.)
const portal = () => ({ ...data.spells!.find((x) => x.id === SPELL.TOWN_PORTAL)!, schools: ["earth" as const], level: 4 });
/** A hero who knows Town Portal at `level` Earth Magic (skill 17), with mana and movement to spare. */
function caster(h: ReturnType<typeof game>["h"], level: number) {
  h.spells = [SPELL.TOWN_PORTAL];
  h.skills = level ? [[17, level]] : [];
  h.mana = 999;
  h.movement = 2000;
  h.boat = undefined;
}

test("Town Portal: below Advanced only the nearest own town, Advanced or Expert any; an enemy's town never", () => {
  const { s, w, h, towns } = game();
  for (const o of towns) o.owner = 0;
  const enemy = towns.at(-1)!;
  enemy.owner = 1;
  const mine = towns.filter((o) => o.owner === 0);
  assert.ok(mine.length >= 2, `two own towns to choose from (${mine.length})`);
  for (const m of [0, 1]) assert.equal(portalTowns(s, w, h, m).length, 1, `mastery ${m}: the nearest only`);
  for (const m of [2, 3]) {
    const ids = portalTowns(s, w, h, m).map((o) => o.id).sort();
    assert.deepEqual(ids, mine.map((o) => o.id).sort(), `mastery ${m}: every own town`);
    assert.ok(!ids.includes(enemy.id), "never the enemy's");
  }
});

test("Town Portal: 300 movement points, 200 at Expert; the hero lands at the town's gate", () => {
  for (const [m, cost] of [[1, 300], [3, 200]] as const) {
    const { s, w, h, towns } = game();
    for (const o of towns) o.owner = 0;
    caster(h, m);
    const target = portalTowns(s, w, h, m)[0];
    const before = h.movement;
    castAdventure(s, w, h, portal(), target.id);
    const gate = visitTile(w, target);
    assert.equal(w.index(h.x, h.y, h.z), gate, "at the gate");
    assert.equal(before - h.movement, cost, `mastery ${m} costs ${cost}`);
  }
});

test("Town Portal can't be cast: in a boat, without the movement, with no own town", () => {
  const { s, w, h, towns } = game();
  for (const o of towns) o.owner = 0;
  caster(h, 3);
  h.movement = 199;
  assert.ok(cannotCastAdventure(s, w, h, portal()), "199 points: not enough at Expert");
  h.movement = 200;
  assert.equal(cannotCastAdventure(s, w, h, portal()), null, "200 will do at Expert");
  caster(h, 1);
  h.movement = 299;
  assert.ok(cannotCastAdventure(s, w, h, portal()), "299 points: not enough at Basic");
  caster(h, 3);
  h.boat = 0;
  assert.ok(cannotCastAdventure(s, w, h, portal()), "not from a boat");
  caster(h, 3);
  for (const o of towns) o.owner = 1;
  assert.ok(cannotCastAdventure(s, w, h, portal()), "no own town: nowhere to go");
  assert.throws(() => castAdventure(s, w, h, portal()), "the cast is refused");
});

test("taking a town: an empty enemy town changes hands on a visit and the hero goes in", () => {
  const { s, w, h, towns } = game();
  const t = towns.find((o) => o.owner !== h.owner)!;
  t.owner = 1;
  t.town!.garrison = t.town!.garrison.map(() => null);
  for (const x of s.heroes) if (x.owner === 1 && x !== h) x.removed = true;
  w.refresh(s);
  // (Walked in: the hero stands in the gate, as the move puts it there before the visit.)
  const gate = w.visitBy.findIndex((v) => v === t.id + 1);
  [h.x, h.y, h.z] = [gate % w.size, Math.floor(gate / w.size) % w.size, Math.floor(gate / (w.size * w.size))];
  const ev = visit(s, w, h, t);
  assert.equal(t.owner, h.owner, "the town is the visitor's now");
  assert.ok(ev.some((e) => e.e === "flag" && e.object === t.id), "its flag changes");
  assert.ok(ev.some((e) => e.e === "town" && e.object === t.id), "the town screen opens");
});

test("taking a town: a garrison defends it, a siege, and the town stays its owner's until won", () => {
  const { s, w, h, towns } = game();
  const t = towns.find((o) => o.owner !== h.owner)!;
  t.owner = 1;
  t.town!.garrison = [{ creature: 0, count: 50 }, null, null, null, null, null, null];
  const ev = visit(s, w, h, t);
  assert.equal(t.owner, 1, "not taken by walking in");
  assert.ok(!ev.some((e) => e.e === "flag"), "no flag change");
});

test("taking a town: one Capitol to a kingdom, the second falls to a City Hall", () => {
  const { s, w, h, towns } = game();
  const [own, other] = towns.filter((o) => o.town);
  own.owner = h.owner;
  own.town!.built.push(B.CAPITOL);
  other.owner = 1;
  other.town!.garrison = other.town!.garrison.map(() => null);
  other.town!.built.push(B.CAPITOL);
  for (const x of s.heroes) if (x.owner === 1) x.removed = true;
  visit(s, w, h, other);
  assert.equal(other.owner, h.owner);
  assert.ok(!other.town!.built.includes(B.CAPITOL), "the taken Capitol is gone");
  assert.ok(other.town!.built.includes(B.CITY_HALL), "a City Hall in its place");
  assert.ok(own.town!.built.includes(B.CAPITOL), "the old Capitol stays");
  assert.equal(Obj.TOWN, other.type);
});
