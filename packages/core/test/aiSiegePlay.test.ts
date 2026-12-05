// How the computer fights a siege (battle/ai.ts MOAT_WALK, battle/aiSearch.ts SIEGE and BRING), on a synthetic
// creature table: the moat in the walk, and the standoff the attacker has to end.
import assert from "node:assert/strict";
import { test } from "node:test";
import { type BattleState, type CreatureStats, createBattle } from "../src/index.ts";
import { chooseAction } from "../src/battle/ai.ts";
import { searchAction } from "../src/battle/aiSearch.ts";
import { inMoat } from "../src/battle/siege.ts";

function creature(id: number, over: Partial<CreatureStats> = {}): CreatureStats {
  return {
    id, key: `c${id}`, name: `C${id}`, plural: `C${id}s`, level: 1, faction: "castle", gold: 10, cost: [0, 0, 0, 0, 0, 0, 10], hordeGrowth: 0, fightValue: 100, aiValue: 100,
    growth: 5, hp: 10, speed: 4, attack: 5, defense: 5, minDamage: 2, maxDamage: 2, shots: 0, abilities: [], def: "", missile: "", sound: "", ...over,
  };
}
const TABLE: CreatureStats[] = [creature(0), creature(1, { speed: 9, abilities: [{ type: "FLYING" }] }), creature(2, { hp: 30, attack: 8, defense: 10, minDamage: 3, maxDamage: 7, speed: 5 }), creature(3, { hp: 30, attack: 7, defense: 10, minDamage: 4, maxDamage: 5, speed: 3 })];
TABLE[149] = creature(149, { key: "arrowTower", hp: 1000, speed: 0, abilities: [{ type: "SHOOTER" }], shots: 99 });

/** A citadel (a moat one hex wide, 70 a wade: hex 77 on the row of the wall's hex 78), its towers silent; one stack a side: ours at `at`, theirs inside at 79. */
function siege(mine: { creature: number; count: number }, at: number, open: { breach?: boolean; gate?: boolean } = {}): BattleState {
  const s = createBattle({ seed: 4, siege: { faction: "castle", level: 2, structures: 0 }, sides: [{ name: "A", controller: "ai", stacks: [mine] }, { name: "B", controller: "ai", stacks: [{ creature: 0, count: 30 }] }] }, TABLE);
  s.obstacles = [];
  for (const t of s.units) if (t.machine) t.count = 0;
  const [u, e] = [s.units.find((x) => x.side === 0 && !x.machine)!, s.units.find((x) => x.side === 1 && !x.machine)!];
  u.pos = at;
  e.pos = 79;
  if (open.breach) {
    s.siege!.walls.overGate = 0;
    s.blocked = s.blocked.filter((h) => h !== 78);
  }
  if (open.gate) s.siege!.walls.gate = 0;
  s.active = u.id;
  return s;
}

test("besieging: a flyer never lands in the moat (12 Sprites flew into a Dungeon's moat and died there, 2026-11-26)", () => {
  // (From the far end of the wall's row the hex nearest the garrison that it reaches is the moat's.)
  const s = siege({ creature: 1, count: 30 }, 68);
  assert.equal(inMoat(s, 77), true);
  const a = chooseAction(s);
  assert.equal(a.type, "move");
  assert.equal(a.type === "move" && inMoat(s, a.to), false, "it lands beside the moat");
});

test("besieging: a walker wades where that is the way in, never where the moat would be the end of it, and takes the dry way through a broken gate", () => {
  // The wall's hex behind the moat is down, the gate stands: the breach is the only way in.
  const big = siege({ creature: 0, count: 30 }, 76, { breach: true });
  assert.deepEqual(chooseAction(big), { type: "move", unit: big.active, to: 77 }, "300 hit points wade (70 of them the moat's)");
  const few = siege({ creature: 0, count: 5 }, 76, { breach: true });
  const stays = chooseAction(few);
  assert.equal(stays.type === "move" && inMoat(few, stays.to), false, "50 hit points don't walk into 70 of damage");
  // The gate down as well: from four steps off the breach and the gateway are as near, and the gateway is dry.
  const dry = siege({ creature: 0, count: 30 }, 91, { breach: true, gate: true });
  const way = chooseAction(dry);
  assert.equal(way.type, "move");
  assert.equal(way.type === "move" && inMoat(dry, way.to), false, "the walk ends in the gateway, not in the moat");
  assert.equal(way.type === "move" && Math.floor(way.to / 17), 5, "on the gate's row");
});

test("besieging: a stack left in the moat with no way on walks out of it (a Giant stood three rounds in a Fortress's moat before the shut gate, 2026-11-26)", () => {
  const s = siege({ creature: 0, count: 30 }, 77);
  const a = chooseAction(s);
  assert.equal(a.type, "move", "not defending where every turn ended is the moat's damage again");
  assert.equal(a.type === "move" && inMoat(s, a.to), false);
});

test("a standoff is the attacker's to end: after a round in which nobody was hurt it strikes (5 Water Elementals beside 6 Stone Golems waited 95 rounds, a lost battle, 2026-11-26)", () => {
  const s = createBattle({ seed: 2, sides: [{ name: "A", controller: "ai", owner: 0, stacks: [{ creature: 2, count: 5 }] }, { name: "B", controller: "ai", owner: 1, stacks: [{ creature: 3, count: 6 }] }] }, TABLE);
  s.obstacles = [];
  s.blocked = [];
  delete s.terrain;
  const [u, e] = [s.units.find((x) => x.side === 0)!, s.units.find((x) => x.side === 1)!];
  u.pos = 58;
  e.pos = 41;
  s.active = u.id;
  s.round = 9;
  const a = searchAction(s, { comes: true, line: true });
  assert.ok(a.type === "attack" || a.type === "move", `it comes on (${a.type})`);
  // (While somebody was hurt the round before it may still wait for a better blow.)
  s.hurt = 8;
  assert.doesNotThrow(() => searchAction(s, { comes: true, line: true }));
});
