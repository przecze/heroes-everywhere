// The guards' search (battle/aiSearch.ts) on a synthetic creature table, so it runs without the game files.
import assert from "node:assert/strict";
import { test } from "node:test";
import { type BattleState, type CreatureStats, aiStep, alive, applyAction, createBattle, startBattle } from "../src/index.ts";
import { guardsSearch, searchAction } from "../src/battle/aiSearch.ts";
import { existsSync, readFileSync } from "node:fs";

function creature(id: number, over: Partial<CreatureStats> = {}): CreatureStats {
  return {
    id,
    key: `c${id}`,
    name: `C${id}`,
    plural: `C${id}s`,
    level: 1,
    faction: "castle",
    gold: 10,
    cost: [0, 0, 0, 0, 0, 0, 10],
    hordeGrowth: 0,
    fightValue: 100,
    aiValue: 100,
    growth: 5,
    hp: 10,
    speed: 5,
    attack: 5,
    defense: 5,
    minDamage: 2,
    maxDamage: 2,
    shots: 0,
    abilities: [],
    def: "",
    missile: "",
    sound: "",
    ...over,
  };
}
const TABLE = [
  creature(0, { speed: 4 }),
  creature(1, { abilities: [{ type: "SHOOTER" }], shots: 12, speed: 4, minDamage: 3, maxDamage: 3 }),
  creature(2, { speed: 7, hp: 25, attack: 8, minDamage: 4, maxDamage: 5, aiValue: 300 }),
];

/** A person's army (a shooter and a foot stack) against a monster's stacks; the guards' side has no hero and no owner. */
function guardBattle(controller: "human" | "ai", seed = 3): BattleState {
  const s = createBattle(
    {
      seed,
      sides: [
        { name: "Hero", controller, owner: 0, stacks: [{ creature: 1, count: 30 }, { creature: 0, count: 20 }] },
        { name: "Guards", controller: "ai", stacks: [{ creature: 2, count: 6 }, { creature: 2, count: 6 }, { creature: 2, count: 5 }] },
      ],
    },
    TABLE,
  );
  s.obstacles = [];
  s.blocked = [];
  delete s.terrain;
  startBattle(s);
  return s;
}

test("the guards search against a person's army and a computer's alike, never with a hero of their own", () => {
  assert.equal(guardsSearch(guardBattle("human"), 1), true);
  assert.equal(guardsSearch(guardBattle("ai"), 1), true, "one AI: a computer's hero meets the same guards as a person");
  assert.equal(guardsSearch(guardBattle("human"), 0), false, "a side with an owner never searches");
});

test("the search plays a whole guard battle with moves the rules accept", () => {
  const s = guardBattle("ai");
  for (let i = 0; i < 400 && s.winner === null; i++) {
    const a = searchAction(s);
    // (Each choice is a legal one: applyAction throws on a refused action.)
    applyAction(s, a);
  }
  assert.notEqual(s.winner, null, "the battle ends");
});

test("the search leaves the battle as it was", () => {
  const s = guardBattle("human");
  // The person's shooters act first (speed 4, side 0 first); let the guards come up.
  while (s.winner === null && s.units[s.active!].side === 0) applyAction(s, { type: "defend", unit: s.active! });
  const before = JSON.stringify(s);
  searchAction(s);
  assert.equal(JSON.stringify(s), before);
});

test("guards that search do better against a person's shooters than greedy ones", () => {
  // The person's side played by the AI's own greedy choices (aiStep), the guards' by the runner: searching or not.
  const outcome = (thinks: "search" | "greedy") => {
    let lost = 0;
    for (const seed of [1, 2, 3, 4, 5]) {
      const s = guardBattle("human", seed);
      // (aiStep plays only computer sides: the person's stacks are handed to it as auto combat.)
      s.sides[0].controller = "ai";
      s.sides[0].auto = true;
      s.sides[1].thinks = thinks;
      for (let i = 0; i < 2000 && s.winner === null; i++) if (!aiStep(s)) break;
      lost += s.units.filter((u) => u.side === 0 && !alive(u)).length + s.units.filter((u) => u.side === 0 && alive(u)).reduce((a, u) => a + 1 - u.count / u.initialCount, 0);
    }
    return lost;
  };
  const [searched, greedy] = [outcome("search"), outcome("greedy")];
  // (5.3 stacks' worth against 2.8 on 2026-11-06.)
  assert.ok(searched > 1.3 * greedy, `the searching guards take off more (${searched.toFixed(2)} vs ${greedy.toFixed(2)})`);
});

// (The battle carries the game's creature table, so it stays out of the open-source release: there the test is skipped.)
const guardsHide = new URL("fixtures/guardsHideBattle.json", import.meta.url);
test("the last guards don't hide in a corner while the person's Ballista picks them off", { skip: !existsSync(guardsHide) && "no saved battle" }, () => {
  // The owner, 2026-11-07 (Carpe Diem): three Water Elementals left, far off in a corner, his stacks defending and his Ballista
  // shooting; the guards defended round after round, counting on his stacks to come to them. (His battle, the
  // creatures' table in it; the guards' turn this round, the Ballista having shot.)
  const s = JSON.parse(readFileSync(guardsHide, "utf8")) as BattleState;
  s.units[9].acted = true;
  s.active = 8;
  const a = searchAction(s);
  assert.notEqual(a.type, "defend");
  assert.notEqual(a.type, "wait");
});
