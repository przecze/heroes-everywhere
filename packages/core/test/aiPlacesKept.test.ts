// What the computer remembers of the map (aiView.ts rememberPlaces): a monster seen once and under the shroud again
// (a Necropolis's Cover of Darkness covers the land around it every morning) stands in its view on the days after,
// through every look of a turn, not only on the first morning.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeRes } from "../../../tools/shots/fake.ts";
import { buildGameData, createAdventure, generateRandomMap, parseRandomMapName } from "../src/index.ts";
import { bridged, onView } from "../src/adventure/aiView.ts";
import { findPaths } from "../src/adventure/movement.ts";
import { Obj } from "../src/adventure/types.ts";

const files = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits"] as const;
const data = buildGameData(Object.fromEntries(files.map((f) => [f, fakeRes(`${f}.txt`)!])) as Record<(typeof files)[number], Uint8Array>);

test("a monster seen once stays in the computer's view under the shroud, after a move of the turn and the day after", () => {
  const name = "random:36:2:1:1:5";
  const map = generateRandomMap(data, parseRandomMapName(name)!);
  const { state: s, world: w } = createAdventure(map, data, { seed: 3, mapFile: name, controllers: map.players.map((p) => (p.canHuman || p.canComputer ? "ai" : "none")) });
  const hero = s.heroes.find((h) => !h.removed && h.owner === 0)!;
  // (A monster far from the hero: what a move changes near the hero is made again from the game, the rest of the view is kept.)
  const monster = s.objects.find((o) => o.type === Obj.MONSTER && !o.removed && (o.z !== hero.z || Math.abs(o.x - hero.x) > 12 || Math.abs(o.y - hero.y) > 10))!;
  assert.ok(monster, "a monster far from the hero");
  const ground = (on: boolean) => {
    const r = s.players[0].revealed;
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        const i = w.index(monster.x + dx, monster.y + dy, monster.z);
        if (i < 0) continue;
        if (on) r[i >> 5] |= 1 << (i & 31);
        else r[i >> 5] &= ~(1 << (i & 31));
      }
  };
  const inView = (view: typeof s) => !view.objects[monster.id].removed;
  ground(false);
  onView(s, w, 0, (view) => (assert.equal(inView(view), false, "not seen yet: not in the view"), []));
  // The day it is seen.
  ground(true);
  onView(s, w, 0, (view) => (assert.equal(inView(view), true, "seen"), []));
  assert.ok(s.players[0].aiPlaces?.[monster.id], "and remembered");
  // The morning after, the shroud covers its ground again.
  ground(false);
  onView(s, w, 0, (view, vw) => {
    assert.equal(inView(view), true, "under the shroud it stands in the view as last seen");
    const h = view.heroes[hero.id];
    const at = vw.index(h.x, h.y, h.z);
    const to = [...findPaths(vw, view, h)].filter(([k, n]) => k !== at && n.cost <= h.movement && !vw.visitBy[k] && !vw.guardedBy[k]).sort((a, b) => a[1].cost - b[1].cost)[0]?.[0];
    assert.notEqual(to, undefined, "a free tile for the hero to step on");
    const moved = bridged(view, { type: "move", hero: h.id, to: to! }, 0);
    assert.ok(moved?.length, "the hero steps aside");
    assert.equal(inView(view), true, "after a move of the turn it stands there still");
    return moved ?? [];
  });
  assert.ok(s.players[0].aiPlaces?.[monster.id], "the memory outlasts the turn");
  // The day after that.
  onView(s, w, 0, (view) => (assert.equal(inView(view), true, "and the next morning it is in the view"), []));
  // Its ground in sight again and nothing there: gone.
  monster.removed = true;
  w.refresh(s);
  ground(true);
  onView(s, w, 0, (view) => (assert.equal(inView(view), false, "seen gone"), []));
  assert.equal(s.players[0].aiPlaces?.[monster.id], undefined, "and forgotten");
});
