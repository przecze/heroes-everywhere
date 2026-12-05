// Regression tests for the Land Mines fix of 2026-11-14 (75cc8aa, the owner 2026-11-13 23:41: "mine damage and animation
// applied at end of creature move should stop on mine instead and mines don't disappear"): rules/walk meets what lies
// on the way hex by hex. A synthetic creature table, mines laid by hand, so no game files are needed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createBattle, startBattle, applyAction, hexAt, totalHp, type BattleState, type BattleEvent, type CreatureStats } from "../src/index.ts";

function creature(id: number, over: Partial<CreatureStats> = {}): CreatureStats {
  return {
    id, key: `c${id}`, name: `C${id}`, plural: `C${id}s`, level: 1, faction: "castle", gold: 10, cost: [0, 0, 0, 0, 0, 0, 10],
    hordeGrowth: 0, fightValue: 100, aiValue: 100, growth: 5, hp: 10, speed: 5, attack: 5, defense: 5, minDamage: 2,
    maxDamage: 2, shots: 0, abilities: [], def: "", missile: "", sound: "", ...over,
  };
}

const TABLE = [creature(0), creature(1, { abilities: [{ type: "FLYING" }] })];

/** Side B's stack (the walker) on row 5 at column 10, side A far away; on dirt, where Castle's troops aren't at home. */
function field(walker = 0, count = 100, ground = "dirt_hills"): { s: BattleState; u: BattleState["units"][number] } {
  const s = createBattle({ seed: 1, field: ground, sides: [
    { name: "A", controller: "human", stacks: [{ creature: 0, count: 1 }] },
    { name: "B", controller: "human", stacks: [{ creature: walker, count }] },
  ] }, TABLE);
  s.obstacles = [];
  s.blocked = [];
  startBattle(s);
  const u = s.units.find((x) => x.side === 1)!;
  s.units.find((x) => x.side === 0)!.pos = hexAt(2, 0);
  u.pos = hexAt(10, 5);
  s.active = u.id;
  return { s, u };
}

const mine = (hex: number, side: 0 | 1 = 0, damage = 30) => ({ kind: "mine" as const, hexes: [hex], side, damage, rounds: 0 });
const moves = (ev: BattleEvent[]) => ev.filter((e) => e.e === "move") as Extract<BattleEvent, { e: "move" }>[];

test("Land Mine on the way: the walker stops on it, hurt there, and the mine is gone", () => {
  const { s, u } = field();
  const z = mine(hexAt(8, 5));
  s.hazards = [z];
  const hp = totalHp(s, u);
  applyAction(s, { type: "move", unit: u.id, to: hexAt(6, 5) });
  assert.equal(u.pos, hexAt(8, 5), "stopped on the mine");
  assert.equal(hp - totalHp(s, u), 30, "the mine's damage");
  assert.ok(!s.hazards!.includes(z), "spent");
});

test("Land Mine: the walk is told up to the mine, the blast right after it, on the mine's own hex", () => {
  const { s, u } = field();
  s.hazards = [mine(hexAt(8, 5))];
  const ev = applyAction(s, { type: "move", unit: u.id, to: hexAt(6, 5) });
  const i = ev.findIndex((e) => e.e === "move");
  assert.deepEqual((ev[i] as { path: number[] }).path, [hexAt(10, 5), hexAt(9, 5), hexAt(8, 5)]);
  const blast = ev[i + 1] as Extract<BattleEvent, { e: "spell" }>;
  assert.equal(blast.e, "spell");
  assert.equal(blast.hex, hexAt(8, 5));
  assert.equal(moves(ev).length, 1, "no walk on after the blast");
});

test("Land Mine: the side's own mine is walked over and stays", () => {
  const { s, u } = field();
  const z = mine(hexAt(8, 5), 1);
  s.hazards = [z];
  const hp = totalHp(s, u);
  applyAction(s, { type: "move", unit: u.id, to: hexAt(6, 5) });
  assert.equal(u.pos, hexAt(6, 5));
  assert.equal(totalHp(s, u), hp);
  assert.ok(s.hazards!.includes(z));
});

test("Land Mine: two on the way, the first stops the stack and the second waits", () => {
  const { s, u } = field();
  const [a, b] = [mine(hexAt(9, 5)), mine(hexAt(7, 5))];
  s.hazards = [a, b];
  applyAction(s, { type: "move", unit: u.id, to: hexAt(6, 5) });
  assert.equal(u.pos, hexAt(9, 5));
  assert.ok(!s.hazards!.includes(a) && s.hazards!.includes(b));
});

test("Land Mine: a flier passes over a mine it doesn't land on, and is hit by one it lands on", () => {
  for (const land of [false, true]) {
    const { s, u } = field(1);
    const z = mine(land ? hexAt(6, 5) : hexAt(8, 5));
    s.hazards = [z];
    const hp = totalHp(s, u);
    const ev = applyAction(s, { type: "move", unit: u.id, to: hexAt(6, 5) });
    assert.equal(u.pos, hexAt(6, 5), "lands where sent");
    assert.equal(moves(ev).length, 1, "one flight");
    assert.equal(totalHp(s, u) < hp, land, land ? "hit where it lands" : "unhurt over it");
    assert.equal(s.hazards!.includes(z), !land);
  }
});

test("Land Mine: a stack killed by the mine ends its walk there", () => {
  const { s, u } = field(0, 1);
  s.hazards = [mine(hexAt(8, 5), 0, 500)];
  const ev = applyAction(s, { type: "move", unit: u.id, to: hexAt(6, 5) });
  assert.equal(u.count, 0, "dead");
  assert.equal(moves(ev).length, 1);
  assert.equal(u.pos, hexAt(8, 5));
});

test("Fire Wall on the way burns the walker but doesn't stop it", () => {
  const { s, u } = field();
  const z = { kind: "fireWall" as const, hexes: [hexAt(8, 5)], side: 0 as const, rounds: 2, damage: 20 };
  s.hazards = [z];
  const hp = totalHp(s, u);
  const ev = applyAction(s, { type: "move", unit: u.id, to: hexAt(6, 5) });
  assert.equal(u.pos, hexAt(6, 5), "walks on");
  assert.equal(hp - totalHp(s, u), 20, "burnt once");
  assert.ok(s.hazards!.includes(z), "the fire stays");
  assert.ok(ev.findIndex((e) => e.e === "spell") < ev.findLastIndex((e) => e.e === "move"), "burnt on the way, not at the end");
});

test("Land Mine: a side at home on the ground crosses the enemy's mines safely", () => {
  const { s, u } = field(0, 100, "grass_hills");
  const z = mine(hexAt(8, 5));
  s.hazards = [z];
  const hp = totalHp(s, u);
  applyAction(s, { type: "move", unit: u.id, to: hexAt(6, 5) });
  assert.equal(u.pos, hexAt(6, 5));
  assert.equal(totalHp(s, u), hp);
});
