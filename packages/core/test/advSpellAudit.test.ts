// Every adventure spell against its heroes.thelazy.net page (read 2026-11-20): the numbers each mastery gives, where
// it may be aimed, what it costs and what refuses it. advMagic.test.ts has the deeper cases (boats, Town Portal's
// allies, Dimension Door onto water); teleports.test.ts the map's own teleports.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { parseH3m } from "@heroes/formats";
import { ResourceStore } from "@heroes/formats/node";
import { GAME_LINE_FILES, type Hero, Obj, SPELL, aimRange, battleGround, heroMastery, heroSchoolLevel, castRefusal, buildGameData, cannotCastAdventure, castAdventure, createAdventure, inAim, portalChoices, seesNumbers, viewSights, visitTile } from "../src/index.ts";

const dataDirs = (process.env.HEROES_DATA_DIRS ?? "").split(":").filter((d) => d && existsSync(d));
const mapDir = (process.env.HEROES_MAP_DIRS ?? "").split(":").find((d) => d && existsSync(join(d, "Deluge.h3m")));
const skip = (!dataDirs.length || !mapDir) && "needs the game files (HEROES_DATA_DIRS, HEROES_MAP_DIRS)";
const files = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits", ...GAME_LINE_FILES] as const;

function setup() {
  const store = new ResourceStore(dataDirs, (process.env.HEROES_LOOSE_DIRS ?? "").split(":").filter(Boolean));
  const data = buildGameData(Object.fromEntries(files.map((f) => [f, store.get(`${f}.txt`)!])) as Record<(typeof files)[number], Uint8Array>);
  const map = parseH3m(gunzipSync(readFileSync(join(mapDir!, "Deluge.h3m"))));
  const { state: s, world: w } = createAdventure(map, data, { seed: 7, mapFile: "Deluge.h3m", controllers: map.players.map((p) => (p.canHuman ? "human" : "none")) });
  const h = s.heroes.find((x) => !x.removed)!;
  return { s, w, h };
}
/** The hero knows the spell at mastery m (0 none .. 3 expert) of its school, with points and movement to spare. */
function knows(h: Hero, spell: number, skill: number, m: number) {
  h.spells = [spell];
  h.skills = m ? [[skill, m]] : [];
  h.mana = 500;
  h.movement = 2000;
}
const AIR = 15, WATER = 16, EARTH = 17;

test("the spells' numbers by mastery, as the wiki gives them", { skip }, () => {
  const { w } = setup();
  const sp = (id: number) => w.data.spells![id];
  // Summon / Scuttle Boat: 50% / 75% / 100% (none and Basic alike).
  assert.deepEqual(sp(SPELL.SUMMON_BOAT).effect.slice(1), [50, 75, 100]);
  assert.deepEqual(sp(SPELL.SCUTTLE_BOAT).effect.slice(1), [50, 75, 100]);
  // Fly and Water Walk: a 40% / 20% / no penalty, i.e. 60 / 80 / 100 efficiency.
  assert.deepEqual(sp(SPELL.FLY).effect.slice(1), [60, 80, 100]);
  assert.deepEqual(sp(SPELL.WATER_WALK).effect.slice(1), [60, 80, 100]);
  // Dimension Door: twice a day at Basic, three times at Advanced, four at Expert.
  assert.deepEqual(sp(SPELL.DIMENSION_DOOR).effect.slice(1), [2, 3, 4]);
  // The costs: Summon Boat 8/7, Scuttle 8/6, Fly 20/15, Water Walk 12/8, Dimension Door 25/20, Town Portal 16/12,
  // Visions and Disguise 4/2, View Air and Earth 2/1 (without / with the school's skill).
  const cost = (id: number) => [sp(id).cost[0], sp(id).cost[1]];
  assert.deepEqual([SPELL.SUMMON_BOAT, SPELL.SCUTTLE_BOAT, SPELL.FLY, SPELL.WATER_WALK, SPELL.DIMENSION_DOOR, SPELL.TOWN_PORTAL, SPELL.VISIONS, SPELL.DISGUISE, SPELL.VIEW_AIR, SPELL.VIEW_EARTH].map(cost),
    [[8, 7], [8, 6], [20, 15], [12, 8], [25, 20], [16, 12], [4, 2], [4, 2], [2, 1], [2, 1]]);
});

test("Dimension Door: 8 tiles up, 9 every other way; movement that would end at zero refuses it; 300 / 200 points a door", { skip }, () => {
  const { s, w, h } = setup();
  const dd = w.data.spells![SPELL.DIMENSION_DOOR];
  const r = aimRange(h, SPELL.DIMENSION_DOOR)!;
  assert.deepEqual([h.x - r.x0, r.x1 - h.x, h.y - r.y0, r.y1 - h.y], [9, 9, 8, 9]);
  assert.ok(inAim(r, h.x - 9, h.y + 9, h.z) && !inAim(r, h.x, h.y - 9, h.z) && !inAim(r, h.x + 10, h.y, h.z) && !inAim(r, h.x, h.y, h.z + 1));
  knows(h, SPELL.DIMENSION_DOOR, AIR, 2);
  const far = w.index(Math.min(w.size - 1, h.x + 10), h.y, h.z);
  if (far >= 0 && Math.abs(far % w.size - h.x) === 10) assert.match(cannotCastAdventure(s, w, h, dd, far) ?? "", /Too far/);
  h.movement = 300;
  assert.ok(cannotCastAdventure(s, w, h, dd), "300 points left at Advanced: the door would leave none");
  h.movement = 301;
  assert.equal(cannotCastAdventure(s, w, h, dd), null);
  h.skills = [[AIR, 3]];
  h.movement = 201;
  assert.equal(cannotCastAdventure(s, w, h, dd), null, "Expert: 200 a door");
  // Every casting of the day counts.
  h.movement = 2000;
  h.doors = { day: s.day, n: 4 };
  assert.ok(cannotCastAdventure(s, w, h, dd), "four at Expert, then no more today");
  h.doors = { day: s.day - 1, n: 4 };
  assert.equal(cannotCastAdventure(s, w, h, dd), null, "yesterday's don't count");
});

test("Fly and Water Walk: a day's flight at the mastery's efficiency; not from a boat", { skip }, () => {
  const { s, w, h } = setup();
  for (const [id, skill, key] of [[SPELL.FLY, AIR, "fly"], [SPELL.WATER_WALK, WATER, "waterWalk"]] as const) {
    for (const [m, eff] of [[1, 60], [2, 80], [3, 100]]) {
      knows(h, id, skill, m);
      castAdventure(s, w, h, w.data.spells![id]);
      assert.deepEqual(h[key], { day: s.day, efficiency: eff }, `${key} at mastery ${m}`);
    }
    h.boat = 0;
    assert.ok(cannotCastAdventure(s, w, h, w.data.spells![id]), `${key}: not from a boat`);
    delete h.boat;
  }
});

test("Scuttle Boat: only an empty boat; Summon Boat: not from a boat", { skip }, () => {
  const { s, w, h } = setup();
  knows(h, SPELL.SCUTTLE_BOAT, WATER, 3);
  const scuttle = w.data.spells![SPELL.SCUTTLE_BOAT];
  const land = w.index(h.x, h.y, h.z);
  assert.ok(cannotCastAdventure(s, w, h, scuttle, land), "no boat there");
  knows(h, SPELL.SUMMON_BOAT, WATER, 3);
  h.boat = 0;
  assert.ok(cannotCastAdventure(s, w, h, w.data.spells![SPELL.SUMMON_BOAT]), "already in a boat");
});

test("Visions: as far as the power (x2 Advanced, x3 Expert), at least 3 tiles; heroes from Advanced, towns at Expert", { skip }, () => {
  const { s, w, h } = setup();
  const sp = w.data.spells![SPELL.VISIONS];
  knows(h, SPELL.VISIONS, AIR, 2);
  h.primary = [0, 0, 1, 1];
  h.army = h.army.map(() => null);
  castAdventure(s, w, h, sp);
  assert.deepEqual(h.visionsReach, { range: 3, mastery: 2 }, "power 1 x 2 = 2: still 3 tiles");
  assert.ok(seesNumbers(s, w, h.owner, h.x + 3, h.y, h.z, "hero") && !seesNumbers(s, w, h.owner, h.x + 4, h.y, h.z) && !seesNumbers(s, w, h.owner, h.x + 1, h.y, h.z, "town"));
  h.primary = [0, 0, 5, 1];
  h.skills = [[AIR, 3]];
  castAdventure(s, w, h, sp);
  assert.deepEqual(h.visionsReach, { range: 15, mastery: 3 }, "power 5 x 3");
});

test("View Air shows artifacts (heroes from Advanced, towns at Expert) but never scrolls or Pandora's Boxes; View Earth resources, mines from Advanced", { skip }, () => {
  const { s, h } = setup();
  const kinds = (v: object) => new Set(viewSights(s, h.owner, v).objects.map((id) => s.objects[id].type));
  const air = kinds({ air: 1 });
  assert.ok(!air.has(Obj.TOWN) && !air.has(93) && !air.has(6), "Basic: no towns, scrolls or boxes");
  assert.ok(kinds({ air: 3 }).has(Obj.TOWN), "Expert: towns");
  assert.equal(viewSights(s, h.owner, { air: 1 }).heroes.length, 0, "Basic: no heroes");
  const earth = kinds({ earth: 1 });
  assert.ok(!earth.has(53) && !earth.has(Obj.TOWN), "Basic View Earth: no mines");
  assert.ok(viewSights(s, h.owner, { earth: 3 }).terrain && !viewSights(s, h.owner, { earth: 2 }).terrain, "the whole terrain only at Expert");
});

test("Town Portal: 300 points (200 at Expert); the nearest town only below Advanced, the rest listed but closed", { skip }, () => {
  const { s, w, h } = setup();
  const towns = s.objects.filter((o) => o.town && !o.removed);
  for (const o of towns) o.owner = h.owner;
  w.refresh(s);
  const tp = w.data.spells![SPELL.TOWN_PORTAL];
  knows(h, SPELL.TOWN_PORTAL, EARTH, 1);
  const basic = portalChoices(s, w, h, 1);
  assert.equal(basic.length, towns.length, "all listed");
  assert.equal(basic[0].open, !w.heroAt[visitTile(w, basic[0].town)], "the nearest open unless a hero stands in its gate");
  assert.ok(basic.slice(1).every((c) => !c.open), "the rest closed below Advanced");
  assert.ok(portalChoices(s, w, h, 2).some((c, i) => i > 0 && c.open), "Advanced opens the rest");
  h.movement = 299;
  assert.ok(cannotCastAdventure(s, w, h, tp), "300 needed");
  h.skills = [[EARTH, 3]];
  h.movement = 200;
  assert.equal(cannotCastAdventure(s, w, h, tp), null, "200 at Expert");
});

test("Dimension Door from a boat: to sea only, never ashore (it fails there and costs nothing, HotA); never from an airship", { skip }, () => {
  const { s, w, h } = setup();
  const dd = w.data.spells![SPELL.DIMENSION_DOOR];
  // Two free sea tiles a few apart, and a free land tile within reach of the first.
  const free = (i: number) => i >= 0 && !w.blocked(i) && !w.visitBy[i] && !w.heroAt[i];
  const sea = [...Array(w.size * w.size).keys()].filter((i) => w.map.tiles[i].terrain === 8 && free(i));
  const from = sea.find((i) => sea.some((j) => j !== i && Math.abs((j % w.size) - (i % w.size)) <= 5 && Math.abs(Math.floor(j / w.size) - Math.floor(i / w.size)) <= 5 && Math.abs(j - i) > 2))!;
  const [fx, fy] = [from % w.size, Math.floor(from / w.size)];
  const to = sea.find((j) => j !== from && Math.abs((j % w.size) - fx) <= 5 && Math.abs(Math.floor(j / w.size) - fy) <= 5 && Math.abs(j - from) > 2)!;
  [h.x, h.y, h.z] = [fx, fy, 0];
  h.boat = s.objects.find((o) => o.type === Obj.BOAT)?.id ?? 0;
  w.refresh(s);
  knows(h, SPELL.DIMENSION_DOOR, AIR, 3);
  const land = [...Array(19 * 18).keys()].map((k) => w.index(fx - 9 + (k % 19), fy - 8 + Math.floor(k / 19), 0)).find((i) => i >= 0 && w.map.tiles[i].terrain !== 8 && w.map.tiles[i].terrain !== 9 && free(i));
  assert.equal(cannotCastAdventure(s, w, h, dd), null, "a boat doesn't stop it");
  if (land !== undefined) {
    assert.equal(cannotCastAdventure(s, w, h, dd, land), null, "land can be picked");
    const before = [h.x, h.y, h.mana, h.movement];
    castAdventure(s, w, h, dd, land);
    assert.deepEqual([h.x, h.y, h.mana, h.movement], before, "ashore it fails and takes nothing");
  }
  castAdventure(s, w, h, dd, to);
  assert.deepEqual([h.x, h.y], [to % w.size, Math.floor(to / w.size)], "across the sea, boat and all");
  assert.ok(h.boat !== undefined);
  h.airship = true;
  assert.ok(cannotCastAdventure(s, w, h, dd), "not from an airship");
});

/** Lays a magic ground (its map object's type: 231 Rocklands, 229 Magic Clouds, 46 Magic Plains, 21 Cursed Ground) under the
 * hero, before anything reads the map's grounds (they are decorations, indexed once). */
function groundUnder(w: ReturnType<typeof setup>["w"], h: Hero, type: number) {
  w.map.objects.push({ x: h.x, y: h.y, z: h.z, template: -1, id: type, subid: 0 } as (typeof w.map.objects)[number]);
}

test("a hero on a magic ground casts its school's spells at expert on the map too, as in battle there (VCMI's updateSpecialTerrain; The owner's note 2026-11-24 12:33)", { skip }, () => {
  const on = (type?: number) => {
    const { s, w, h } = setup();
    if (type !== undefined) groundUnder(w, h, type);
    for (const o of s.objects) if (o.town && !o.removed) o.owner = h.owner;
    w.refresh(s);
    knows(h, SPELL.TOWN_PORTAL, EARTH, 0);
    const tp = w.data.spells![SPELL.TOWN_PORTAL], dd = w.data.spells![SPELL.DIMENSION_DOOR];
    return { s, w, h, earth: heroMastery(w, h, tp), air: heroMastery(w, h, dd), tp };
  };
  const bare = on();
  assert.deepEqual([bare.earth, bare.air], [0, 0]);
  // Rocklands: Earth's spells at expert without the skill (Town Portal for 12 points, not 16); not Air's.
  const rock = on(231);
  assert.equal(battleGround(rock.s, rock.w, rock.h, 1).field, "rocklands");
  assert.deepEqual([rock.earth, rock.air, heroSchoolLevel(rock.w, rock.h, "earth")], [3, 0, 3]);
  const mana = rock.h.mana!;
  // Expert's list: more than the nearest town open (below Advanced only that one).
  const open = portalChoices(rock.s, rock.w, rock.h, rock.earth).filter((c) => c.open);
  assert.ok(open.length > 1);
  const town = open[open.length - 1].town.id;
  castAdventure(rock.s, rock.w, rock.h, rock.tp, town);
  assert.equal(mana - rock.h.mana!, rock.tp.cost[3]);
  assert.ok(rock.tp.cost[3] < rock.tp.cost[0]);
  // Magic Clouds: Air's (Dimension Door) at expert, not Earth's; Magic Plains: every school.
  const clouds = on(229), plains = on(46);
  assert.deepEqual([clouds.earth, clouds.air], [0, 3]);
  assert.deepEqual([plains.earth, plains.air], [3, 3]);
});

test("Cursed Ground: no adventure spell above the first level from it (VCMI's BLOCK_MAGIC_ABOVE 1 on the hero; GENRLTXT 537)", { skip }, () => {
  const on = (cursed: boolean) => {
    const { s, w, h } = setup();
    if (cursed) groundUnder(w, h, 21);
    knows(h, SPELL.TOWN_PORTAL, EARTH, 3);
    h.spells = [SPELL.TOWN_PORTAL, SPELL.VIEW_EARTH];
    return { view: castRefusal(s, w, h, w.data.spells![SPELL.VIEW_EARTH]), tp: castRefusal(s, w, h, w.data.spells![SPELL.TOWN_PORTAL]) };
  };
  const free = on(false), cursed = on(true);
  assert.equal(free.view, null);
  assert.notEqual(free.tp?.ref?.id, 537);
  assert.equal(cursed.view, null);
  assert.equal(cursed.tp?.ref?.id, 537);
});
