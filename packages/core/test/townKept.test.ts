// A rival's town taken counts for the days towns taken are kept (kingdom/win.ts PL_KEPT, built and off): its income
// ours, and no longer the rival's, for that share of the horizon. A rival's last town and a neutral town count whole.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeRes } from "../../../tools/shots/fake.ts";

// (The switch is read as the plan loads: this file, a process of its own, sets it first. Seat 1 plays without it.)
process.env.PL_KEPT = "14";
process.env.PL_OFF_KEPT = "1";
const { buildGameData, createAdventure, generateRandomMap, parseRandomMapName } = await import("../src/index.ts");
const { takeDelta, townDaily } = await import("../src/adventure/kingdom/win.ts");

const files = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits"] as const;
const data = buildGameData(Object.fromEntries(files.map((f) => [f, fakeRes(`${f}.txt`)!])) as Record<(typeof files)[number], Uint8Array>);

/** Four seats, one town each; the fourth seat's town given to the third, which then holds two. */
function game() {
  const name = "random:36:4:1:1:5";
  const map = generateRandomMap(data, parseRandomMapName(name)!);
  const { state: s, world: w } = createAdventure(map, data, { seed: 3, mapFile: name, controllers: map.players.map((p) => (p.canHuman || p.canComputer ? "ai" : "none")) });
  const town = (owner: number) => s.objects.find((o) => o.town && !o.removed && o.owner === owner)!;
  const [second, given] = [town(2), town(3)];
  given.owner = 2;
  w.refresh(s);
  return { s, w, town, second, given };
}

test("a town of a rival that has another: a third of the horizon's income changes hands; without the switch, all of it", () => {
  const { s, w, second } = game();
  const inc = townDaily(s, w, second);
  assert.ok(inc > 0);
  const d = takeDelta(s, w, 0, second);
  assert.ok(Math.abs(d.income! - inc / 3) < 1e-6 && Math.abs(d.rivalIncome! + inc / 3) < 1e-6, `with it: ${d.income} and ${d.rivalIncome} of ${inc}`);
  assert.ok(!d.gone);
  const off = takeDelta(s, w, 1, second);
  assert.equal(off.income, inc, "without: the whole horizon");
  assert.equal(off.rivalIncome, -inc);
});

test("a rival's last town counts whole: the rival is gone, and gone stays", () => {
  const { s, w, town } = game();
  const last = town(1);
  const d = takeDelta(s, w, 0, last);
  assert.equal(d.gone, true);
  assert.equal(d.income, townDaily(s, w, last));
  assert.equal(d.rivalIncome, -townDaily(s, w, last));
});

test("a town nobody holds counts whole", () => {
  const { s, w, given } = game();
  given.owner = -1;
  w.refresh(s);
  const d = takeDelta(s, w, 0, given);
  assert.equal(d.income, townDaily(s, w, given));
  assert.equal(d.rival, undefined);
});
