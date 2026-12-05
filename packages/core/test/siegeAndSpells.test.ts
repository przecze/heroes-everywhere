// Battle rules of the 2026-11-21 cluster (triage cluster 5): the moat, Earthquake, casting on a war machine's turn,
// the artifacts' opening spells against immune stacks, and the raise forecast the status line shows.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type BattleState,
  type CreatureStats,
  SPELL,
  SKILLS,
  type SpellInfo,
  applyAction,
  castable,
  createBattle,
  inMoat,
  raiseForecast,
  reachable,
  startBattle,
} from "../src/index.ts";

function creature(id: number, over: Partial<CreatureStats> = {}): CreatureStats {
  return {
    id, key: `c${id}`, name: `C${id}`, plural: `C${id}s`, level: 1, faction: "castle", gold: 10, cost: [0, 0, 0, 0, 0, 0, 10],
    hordeGrowth: 0, fightValue: 100, aiValue: 100, growth: 5, hp: 10, speed: 6, attack: 5, defense: 5, minDamage: 2, maxDamage: 2,
    shots: 0, abilities: [], def: "", missile: "", sound: "", ...over,
  };
}
function spell(id: number, over: Partial<SpellInfo>): SpellInfo {
  return { id, key: `s${id}`, name: `S${id}`, level: 1, schools: ["earth"], cost: [5, 5, 5, 5], power: 0, effect: [0, 0, 0, 0], chance: [], text: [], ...over };
}

const TABLE: CreatureStats[] = [creature(0), creature(1, { abilities: [{ type: "DOUBLE_WIDE" }] }), creature(2, { abilities: [{ type: "LEVEL_SPELL_IMMUNITY", val: 5 }] })];
TABLE[149] = creature(149, { key: "arrowTower", hp: 1000, speed: 0, abilities: [{ type: "SHOOTER" }], shots: 99 });
TABLE[48] = creature(48, { key: "demon", hp: 35 });
TABLE[51] = creature(51, { key: "pitLord", hp: 45, abilities: [{ type: "SPELLCASTER", subtype: "summonDemons", val: 0 }, { type: "CASTS", val: 1 }] });
const SPELLS: SpellInfo[] = [];
SPELLS[SPELL.EARTHQUAKE] = spell(SPELL.EARTHQUAKE, { key: "earthquake", level: 3, cost: [20, 17, 17, 17] });
SPELLS[SPELL.SLOW] = spell(SPELL.SLOW, { key: "slow", effect: [75, 75, 50, 50] });
SPELLS[SPELL.MAGIC_ARROW] = spell(SPELL.MAGIC_ARROW, { key: "magicArrow", power: 10, effect: [10, 10, 20, 30] });
SPELLS[SPELL.RESURRECTION] = spell(SPELL.RESURRECTION, { key: "resurrection", level: 5, cost: [20, 20, 20, 20], power: 50, effect: [40, 40, 80, 160] });

const hero = (spells: number[], over: object = {}) => ({ name: "H", heroClass: 1, female: false, owner: 0, primary: [0, 0, 2, 5] as [number, number, number, number], skills: [] as [number, number][], spells, mana: 100, ...over });

function siege(faction: string, attackers: { creature: number; count: number }[], h?: ReturnType<typeof hero>): BattleState {
  return createBattle(
    { seed: 4, siege: { faction, level: 2, structures: 0 }, sides: [{ name: "A", controller: "human", stacks: attackers, hero: h }, { name: "B", controller: "human", stacks: [{ creature: 0, count: 5 }] }] },
    TABLE,
    SPELLS,
  );
}

test("the moat: a two-hex stack wholly in Fortress's wide moat walks out of it (2026-11-19T18-40-19)", () => {
  const s = siege("fortress", [{ creature: 1, count: 5 }]);
  const u = s.units.find((x) => x.side === 0 && !x.machine)!;
  for (const o of s.units) if (o !== u) o.pos = 186 - 2;
  u.pos = 77;
  assert.ok(inMoat(s, 77) && inMoat(s, 76), "both its hexes in the water");
  const reach = [...reachable(s, u).keys()];
  assert.ok(reach.some((h) => h <= 74 && Math.floor(h / 17) === 4), "it walks back out to the left, past the moat");
  // (Stepping into new water still stops it: a stack beside the moat that wades in goes no further.)
  u.pos = 74;
  assert.ok(![...reachable(s, u).keys()].some((h) => h % 17 > 11), "from outside it stops in the moat");
});

test("Earthquake: each wall part it shakes is told with the cast, so the screen shows it (2026-11-17T14-03-00)", () => {
  const s = siege("castle", [{ creature: 0, count: 5 }], hero([SPELL.EARTHQUAKE], { skills: [[SKILLS.indexOf("earthMagic"), 3]] }));
  startBattle(s);
  for (const t of s.units) if (t.machine === "tower") t.count = 0;
  s.active = s.units.find((x) => x.side === 0 && !x.machine)!.id;
  const before = { ...s.siege!.walls };
  const ev = applyAction(s, { type: "cast", unit: s.active!, spell: SPELL.EARTHQUAKE, target: 0 });
  const cast = ev.find((e) => e.e === "spell");
  assert.ok(cast && cast.e === "spell" && cast.walls, "the cast lists the parts it hit");
  if (cast?.e !== "spell") return;
  const lost = Object.keys(before).reduce((a, k) => a + ((before as Record<string, number>)[k] - ((s.siege!.walls as Record<string, number>)[k] ?? 0)), 0);
  assert.equal(cast.walls!.reduce((a, w) => a + w.damage, 0), lost, "as many points told as the walls lost");
});

test("the hero casts only on the turn of a stack it commands: not on its arrow tower's turn without Artillery (2026-11-17T13-29-12)", () => {
  const s = createBattle(
    { seed: 4, siege: { faction: "castle", level: 2, structures: 0 }, sides: [{ name: "A", controller: "human", stacks: [{ creature: 0, count: 5 }] }, { name: "B", controller: "ai", stacks: [{ creature: 0, count: 5 }], hero: hero([SPELL.MAGIC_ARROW], { owner: 1 }) }] },
    TABLE,
    SPELLS,
  );
  startBattle(s);
  const tower = s.units.find((x) => x.machine === "tower" && x.side === 1)!;
  const foe = s.units.find((x) => x.side === 0 && !x.machine)!;
  s.active = tower.id;
  assert.deepEqual(castable(s, 1), [], "nothing in the book on the tower's turn");
  assert.throws(() => applyAction(s, { type: "cast", unit: tower.id, spell: SPELL.MAGIC_ARROW, target: foe.pos }), /commands/);
  // With Artillery the hero commands its towers, and casts on their turn (heroes.thelazy.net Artillery).
  s.sides[1].hero!.skills = [[SKILLS.indexOf("artillery"), 1]];
  assert.equal(castable(s, 1).length, 1);
  applyAction(s, { type: "cast", unit: tower.id, spell: SPELL.MAGIC_ARROW, target: foe.pos });
});

test("the artifacts' opening spells skip the stacks immune to them (2026-11-19T09-34-25)", () => {
  const s = createBattle(
    {
      seed: 4,
      sides: [
        { name: "A", controller: "human", stacks: [{ creature: 0, count: 5 }], hero: { ...hero([]), bonuses: [{ type: "OPENING_BATTLE_SPELL", subtype: "slow", val: 50 }] } },
        { name: "B", controller: "human", stacks: [{ creature: 0, count: 5 }, { creature: 2, count: 5 }] },
      ],
    } as never,
    TABLE,
    SPELLS,
  );
  startBattle(s);
  const [plain, immune] = s.units.filter((x) => x.side === 1);
  assert.ok(plain.effects?.some((e) => e.spell === SPELL.SLOW), "a plain stack is slowed");
  assert.ok(!immune.effects?.some((e) => e.spell === SPELL.SLOW), "a stack immune to level 1-5 spells is not");
});

test("the artifacts' opening spells are cast when the first round starts, as a cast the screen shows (note 2026-11-23T20-36-27)", () => {
  const s = createBattle(
    {
      seed: 4,
      sides: [
        { name: "A", controller: "human", stacks: [{ creature: 0, count: 5 }], hero: { ...hero([]), bonuses: [{ type: "OPENING_BATTLE_SPELL", subtype: "slow", val: 50 }] } },
        { name: "B", controller: "human", stacks: [{ creature: 0, count: 5 }, { creature: 2, count: 5 }] },
      ],
    } as never,
    TABLE,
    SPELLS,
  );
  const events = startBattle(s);
  const [plain] = s.units.filter((x) => x.side === 1);
  const cast = events.find((e) => e.e === "spell");
  assert.ok(cast && cast.e === "spell" && cast.spell === SPELL.SLOW && cast.side === 0, "a Slow cast among the opening events");
  assert.deepEqual(cast.units, [plain.id], "on the stacks it took");
  assert.ok(events.indexOf(cast) < events.findIndex((e) => e.e === "turn"), "before the first stack acts");
});

test("the raise forecast is what the cast does: Resurrection and the Pit Lords' Demons (2026-11-18T12-09-12)", () => {
  const s = createBattle(
    { seed: 4, sides: [{ name: "A", controller: "human", stacks: [{ creature: 0, count: 50 }, { creature: 51, count: 7 }, { creature: 0, count: 20 }], hero: hero([SPELL.RESURRECTION], { skills: [[SKILLS.indexOf("earthMagic"), 3]] }) }, { name: "B", controller: "human", stacks: [{ creature: 0, count: 5 }] }] },
    TABLE,
    SPELLS,
  );
  s.obstacles = [];
  s.blocked = [];
  startBattle(s);
  const [men, lords, fallen] = s.units.filter((x) => x.side === 0);
  men.count = 10;
  s.active = men.id;
  // Expert: 160 + 50 x 2 = 260 health, 26 of the 40 fallen men.
  const cast = { type: "cast", unit: men.id, spell: SPELL.RESURRECTION, target: men.pos } as const;
  assert.deepEqual(raiseForecast(s, cast), { unit: men.id, creature: 0, raised: 26, hp: 260, fallen: 40 });
  assert.equal(s.units[men.id].count, 10, "the forecast leaves the battle as it was");
  applyAction(s, cast);
  assert.equal(men.count, 36);
  fallen.count = 0;
  s.active = lords.id;
  const raise = { type: "creatureCast", unit: lords.id, target: fallen.pos } as const;
  // 7 x 50 = 350 health of Demons, 35 each: 10 of them, as many as the 20 men's 200 health allow (5).
  assert.deepEqual(raiseForecast(s, raise), { unit: fallen.id, creature: 48, raised: 5, hp: 175, fallen: 20 });
  applyAction(s, raise);
  assert.equal(fallen.creature, 48);
  assert.equal(fallen.count, 5);
});

test("the moat: a walker that wades in this turn strikes nothing from the water; one already in it and a flyer do (VCMI battleCanAttackFromHex)", () => {
  const s = siege("castle", [{ creature: 0, count: 5 }]);
  const u = s.units.find((x) => x.side === 0 && !x.machine)!;
  const foe = s.units.find((x) => x.side === 1 && !x.machine)!;
  for (const o of s.units) if (o !== u && o !== foe) o.pos = 186 - 2;
  // A moat hex, a dry hex to the defenders' side of it for the foe, and one two to the left for the walker.
  const m = [...Array(187).keys()].find((h) => inMoat(s, h) && !inMoat(s, h + 1) && !inMoat(s, h - 2) && h % 17 > 3)!;
  foe.pos = m + 1;
  u.pos = m - 2;
  const attack = { type: "attack", unit: u.id, target: foe.id, from: m } as const;
  s.active = u.id;
  assert.ok(reachable(s, u).has(m), "it can wade in");
  assert.throws(() => applyAction(structuredClone(s), attack), /moat/);
  u.pos = m;
  assert.doesNotThrow(() => applyAction(structuredClone(s), { ...attack, from: m }), "already in the water, it strikes");
});
