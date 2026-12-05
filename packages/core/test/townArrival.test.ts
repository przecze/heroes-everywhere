// Regression tests for the town-arrival fix of 2026-11-14 (86365bb, a 2026-11-13 note: "Wall of wisdom doesn't trigger
// on new hero"): every way a hero comes into its own town (walking, hiring, capture, Castle Gate, Town Portal) goes
// through adventure/visit.ts enterTown. The hire is tested in heroes.test.ts; here the Castle Gate and enterTown itself.
import assert from "node:assert/strict";
import { test } from "node:test";
import { B, TOWNS, enterTown, applyAdventureAction, buildGameData, createAdventure, generateRandomMap, parseRandomMapName, randomMapName } from "../src/index.ts";
import { fakeRes } from "../../../tools/shots/fake.ts";

const files = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits"] as const;
const data = buildGameData(Object.fromEntries(files.map((f) => [f, fakeRes(`${f}.txt`)!])) as Record<(typeof files)[number], Uint8Array>);

function game() {
  const name = randomMapName({ size: 36, players: 2, humans: 1, monsters: 1, seed: 4 });
  const map = generateRandomMap(data, parseRandomMapName(name)!);
  const g = createAdventure(map, data, { seed: 1, mapFile: name, controllers: map.players.map((p, i) => (!p.canHuman && !p.canComputer ? "none" : i === 0 ? "human" : "ai")) });
  const ours = g.state.objects.find((o) => o.town && o.owner === 0)!;
  const theirs = g.state.objects.find((o) => o.town && o.owner !== 0 && o !== ours)!;
  return { ...g, ours, theirs };
}

const faction = (f: string) => TOWNS.findIndex((x) => x.faction === f);

test("Wall of Knowledge: a hero entering its own town gets +1 Knowledge once, with the building's line", () => {
  const { state: s, world: w, ours } = game();
  ours.subid = faction("tower");
  ours.town!.built.push(23);
  const h = s.heroes.find((x) => x.owner === 0 && !x.removed)!;
  const k = h.primary[3];
  const ev = enterTown(s, w, h, ours);
  assert.equal(h.primary[3], k + 1);
  assert.ok(ev.some((e) => e.e === "visit" && e.components?.some((c) => c.kind === "primary" && c.id === 3)));
  assert.deepEqual(enterTown(s, w, h, ours).filter((e) => e.e === "visit" && e.components?.length), [], "no gift the second time");
  assert.equal(h.primary[3], k + 1);
});

test("Castle Gate: the hero that comes through is in the town it reaches (learns its guild's spells)", () => {
  const { state: s, world: w, ours, theirs } = game();
  theirs.owner = 0;
  for (const t of [ours, theirs]) {
    t.subid = faction("inferno");
    if (!t.town!.built.includes(22)) t.town!.built.push(22);
  }
  const h = s.heroes.find((x) => x.owner === 0 && !x.removed)!;
  for (const x of s.heroes) if (x !== h && !x.removed) x.x = (x.x + 7) % w.size;
  const visit = w.visitBy.findIndex((v) => v === ours.id + 1);
  [h.x, h.y, h.z] = [visit % w.size, Math.floor(visit / w.size) % w.size, Math.floor(visit / (w.size * w.size))];
  w.refresh(s);
  h.spells = [];
  theirs.town!.built.push(B.MAGE_GUILD_1);
  const ev = applyAdventureAction(s, w, { type: "castleGate", hero: h.id, town: ours.id, to: theirs.id }, 0);
  assert.ok(ev.some((e) => e.e === "teleport"), "went through");
  assert.ok(h.spells.length > 0, "learnt the far town's guild spells on arrival");
});
