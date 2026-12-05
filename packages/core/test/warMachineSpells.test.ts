// Spells on war machines (heroes.thelazy.net/index.php/War_machine): the buffs and debuffs on its list and the damage
// spells touch them; mind spells, Slow, Haste, Resurrection and the like don't.
import assert from "node:assert/strict";
import { test } from "node:test";
import { type BattleState, type CreatureStats, CREATURE_INFO, SPELL, type SpellInfo, affects, applyAction, createBattle, expectedDamage, spellTargets, startBattle } from "../src/index.ts";

function creature(id: number, over: Partial<CreatureStats> = {}): CreatureStats {
  return {
    id, key: `c${id}`, name: `C${id}`, plural: `C${id}s`, level: 1, faction: "castle", gold: 10, cost: [0, 0, 0, 0, 0, 0, 10],
    hordeGrowth: 0, fightValue: 100, aiValue: 100, growth: 5, hp: 100, speed: 5, attack: 5, defense: 5, minDamage: 2, maxDamage: 8,
    shots: 0, abilities: [], def: "", missile: "", sound: "", ...over,
  };
}

function spell(id: number, over: Partial<SpellInfo>): SpellInfo {
  return { id, key: `s${id}`, name: `S${id}`, level: 1, schools: ["water"], cost: [5, 4, 4, 4], power: 0, effect: [0, 0, 0, 0], chance: [], text: [], ...over };
}

const SPELLS: SpellInfo[] = [];
SPELLS[SPELL.BLESS] = spell(SPELL.BLESS, { key: "bless", effect: [0, 0, 1, 1] });
SPELLS[SPELL.MAGIC_ARROW] = spell(SPELL.MAGIC_ARROW, { key: "magicArrow", schools: ["air", "fire", "water", "earth"], power: 10, effect: [10, 10, 20, 30] });
SPELLS[SPELL.SLOW] = spell(SPELL.SLOW, { key: "slow", schools: ["earth"], effect: [25, 25, 50, 50] });
SPELLS[SPELL.BERSERK] = spell(SPELL.BERSERK, { key: "berserk", level: 4, schools: ["fire"], cost: [20, 20, 20, 20] });
SPELLS[SPELL.RESURRECTION] = spell(SPELL.RESURRECTION, { key: "resurrection", level: 4, schools: ["earth"], cost: [20, 16, 16, 16], power: 50, effect: [40, 40, 80, 160] });
SPELLS[SPELL.IMPLOSION] = spell(SPELL.IMPLOSION, { key: "implosion", level: 5, schools: ["earth"], cost: [30, 25, 25, 25], power: 75, effect: [100, 100, 200, 300] });
SPELLS[SPELL.DEATH_RIPPLE] = spell(SPELL.DEATH_RIPPLE, { key: "deathRipple", level: 2, schools: ["earth"], power: 5, effect: [10, 10, 20, 30] });

const BALLISTA = 146;
const table: CreatureStats[] = [creature(0), creature(1)];
table[BALLISTA] = creature(BALLISTA, { key: "ballista", level: 5, hp: 250, speed: 0, shots: 24, abilities: structuredClone(CREATURE_INFO[BALLISTA].abilities) });

const WATER = 16;
const spells = [SPELL.BLESS, SPELL.MAGIC_ARROW, SPELL.SLOW, SPELL.BERSERK, SPELL.RESURRECTION, SPELL.DEATH_RIPPLE, SPELL.IMPLOSION];

function battle(water = 1): BattleState {
  const hero = (owner: number) => ({ name: "H", heroClass: 1, female: false, owner, primary: [0, 0, 5, 5] as [number, number, number, number], skills: [[WATER, water]] as [number, number][], spells, mana: 100, machines: [4] });
  const s = createBattle(
    {
      seed: 7,
      field: "grass",
      sides: [
        { name: "A", controller: "human", hero: hero(0), stacks: [{ creature: 0, count: 10 }] },
        { name: "B", controller: "human", hero: hero(1), stacks: [{ creature: 1, count: 10 }] },
      ],
    },
    table,
    SPELLS,
  );
  s.obstacles = [];
  s.blocked = [];
  startBattle(s);
  s.active = s.units.find((u) => u.side === 0 && !u.machine)!.id;
  return s;
}

const machines = (s: BattleState) => [s.units.find((u) => u.machine === "ballista" && u.side === 0)!, s.units.find((u) => u.machine === "ballista" && u.side === 1)!];

test("War machines take Bless and the damage spells (heroes.thelazy.net War machine)", () => {
  const s = battle();
  const [ours, theirs] = machines(s);
  assert.ok(affects(s, s.spells![SPELL.BLESS], ours), "Bless on our Ballista");
  assert.deepEqual(spellTargets(s, 0, s.spells![SPELL.BLESS], ours.pos).map((u) => u.id), [ours.id]);
  assert.ok(affects(s, s.spells![SPELL.MAGIC_ARROW], theirs), "Magic Arrow on theirs");
  const hp = theirs.firstHp;
  applyAction(s, { type: "cast", unit: s.active!, spell: SPELL.MAGIC_ARROW, target: theirs.pos });
  assert.ok(theirs.firstHp < hp, "the arrow hurt the Ballista");
});

test("War machines shrug off Slow, Berserk, Resurrection and Death Ripple", () => {
  const s = battle();
  const [ours, theirs] = machines(s);
  ours.firstHp = 100;
  for (const [id, u] of [[SPELL.SLOW, theirs], [SPELL.BERSERK, theirs], [SPELL.RESURRECTION, ours], [SPELL.DEATH_RIPPLE, theirs]] as const) assert.ok(!affects(s, s.spells![id], u), SPELLS[id].key);
  assert.deepEqual(spellTargets(s, 0, s.spells![SPELL.SLOW], theirs.pos), []);
});

test("Expert Bless blesses the Ballista with the army", () => {
  const s = battle(3);
  const [ours] = machines(s);
  const hit = spellTargets(s, 0, s.spells![SPELL.BLESS], 0).map((u) => u.id);
  assert.ok(hit.includes(ours.id), "the Ballista is among the mass Bless's targets");
  applyAction(s, { type: "cast", unit: s.active!, spell: SPELL.BLESS, target: 0 });
  assert.ok(ours.effects?.some((e) => e.spell === SPELL.BLESS), "blessed");
});

test("Bless and Curse change the Ballista's dice: 3 x (Attack + 5), 2 x at basic Curse (heroes.thelazy.net War Machine)", () => {
  const s = battle();
  const [ours, theirs] = machines(s);
  const range = () => expectedDamage(s, ours, theirs, true);
  const plain = range();
  ours.effects = [{ spell: SPELL.BLESS, rounds: 3, mastery: 1, value: 0 }];
  const blessed = range();
  assert.equal(blessed.min, blessed.max);
  assert.equal(blessed.max, plain.max);
  // Advanced Bless: one more than the most.
  ours.effects = [{ spell: SPELL.BLESS, rounds: 3, mastery: 2, value: 1 }];
  assert.ok(range().min > plain.max);
  ours.effects = [{ spell: SPELL.CURSE, rounds: 3, mastery: 1, value: 0 }];
  assert.deepEqual(range(), { min: plain.min, max: plain.min });
});

test("Implosion doesn't touch a war machine (heroes.thelazy.net Implosion, War machine: immune)", () => {
  const s = battle();
  const [, theirs] = machines(s);
  assert.ok(!affects(s, s.spells![SPELL.IMPLOSION], theirs), "Implosion on their Ballista");
  assert.deepEqual(spellTargets(s, 0, s.spells![SPELL.IMPLOSION], theirs.pos), []);
  assert.ok(affects(s, s.spells![SPELL.IMPLOSION], s.units.find((u) => u.side === 1 && !u.machine)!), "but on their creatures");
});
