// The order of turns in a walk toward an enemy who outshoots (battle/ai.ts TEMPO, built and off), on a synthetic creature table.
// The owner's note 2026-11-22T12-41-39: the fastest stack on the field waited, then defended at the round's end, where "it
// waits and then has more or less two moves in a row".
import assert from "node:assert/strict";
import { test } from "node:test";
import type { BattleState, CreatureStats } from "../src/index.ts";
import { hexAt, hexDistance } from "../src/battle/hex.ts";

// (Built, off: the switch is read as the battle's AI loads, so this file, a process of its own, sets it before any of
// the rules are loaded.)
process.env.BA_TEMPO = "1";
const { applyAction, createBattle, startBattle } = await import("../src/index.ts");
const { chooseAction, safeAdvance } = await import("../src/battle/ai.ts");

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
    speed: 4,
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
// 0: a foot stack. 1: a shooter. 2: the guards' walker, faster than the foot. 3: a rider, faster than the walker.
const TABLE = [creature(0), creature(1, { abilities: [{ type: "SHOOTER" }], shots: 12, minDamage: 3, maxDamage: 3 }), creature(2, { speed: 6, hp: 25, attack: 8, minDamage: 4, maxDamage: 5, aiValue: 300 }), creature(3, { speed: 8, hp: 20 })];

/** A person's shooters and one melee stack on the left, one stack of guards on the right, an open field. */
function field(melee: number): BattleState {
  const s = createBattle(
    {
      seed: 3,
      sides: [
        { name: "Hero", controller: "human", owner: 0, stacks: [{ creature: 1, count: 30 }, { creature: melee, count: 20 }] },
        { name: "Guards", controller: "ai", stacks: [{ creature: 2, count: 8 }] },
      ],
    },
    TABLE,
  );
  s.obstacles = [];
  s.blocked = [];
  delete s.terrain;
  startBattle(s);
  const [shooter, mate, guard] = s.units;
  shooter.pos = hexAt(1, 1);
  mate.pos = hexAt(3, 5);
  guard.pos = hexAt(13, 5);
  return s;
}
const up = (s: BattleState) => s.units[s.active!];

test("outshot, a walker waits for the stacks that would reach it first, walks in at the round's end and strikes first in the next", () => {
  const s = field(0);
  const [, foot, guard] = s.units;
  assert.equal(up(s), guard, "the faster guards are up first");
  // A walk of six hexes ends four from the foot stack, which is still to act this round and walks four.
  assert.deepEqual(chooseAction(s), { type: "wait", unit: guard.id });
  applyAction(s, { type: "wait", unit: guard.id });
  while (up(s) !== guard) applyAction(s, { type: "defend", unit: s.active! });
  assert.equal(s.round, 1, "the round's end: the guards again, everyone else has acted");
  const walk = chooseAction(s);
  assert.equal(walk.type, "move", "nobody is up before them in the next round: they walk in");
  applyAction(s, walk);
  assert.ok(hexDistance(guard.pos, foot.pos) <= 5, "into the foot stack's reach");
  assert.equal(up(s), guard, "and are up again before anyone");
  assert.equal(chooseAction(s).type, "attack", "two turns running: the walk, then the blow");
});

test("the search is offered the walk that stops out of the reach of a stack up before it again", () => {
  const s = field(3);
  const [, rider, guard] = s.units;
  rider.pos = hexAt(1, 5);
  guard.pos = hexAt(15, 5);
  assert.equal(up(s), rider, "the rider is faster than the guards");
  applyAction(s, { type: "defend", unit: rider.id });
  while (up(s) !== guard) applyAction(s, { type: "defend", unit: s.active! });
  // The rider has acted, and is up before the guards in the next round: nine hexes from it a blow is its first.
  const to = safeAdvance(s, guard);
  assert.notEqual(to, undefined);
  assert.ok(hexDistance(to!, rider.pos) > 9, "out of the rider's reach");
  assert.ok(hexDistance(to!, rider.pos) < hexDistance(guard.pos, rider.pos), "and nearer than they stood");
  // With every hex they would walk to out of everyone's reach there is no such walk to offer: the walks toward each enemy are it.
  const far = field(0);
  far.units[1].pos = hexAt(1, 9);
  assert.equal(safeAdvance(far, far.units[2]), undefined);
});
