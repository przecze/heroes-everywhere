// What a fight looks like before it is fought (docs/ai/journal.md loop 82; The owner, 2026-11-11: the computer "never
// simulates the full fight, but uses some learned heuristics and includes all of the factors to predict the outcome of a
// fight before it goes in there. And then there is a fight. It actually has to fight it."): the numbers a player reads
// off the two armies at the battle's start (who deals how much to whom, who holds how long, who is faster, who shoots,
// what the hero's book and spell points can add), taken from the battle's own rules (expectedDamage, spellDamage:
// terrain, skills, specialties and artifacts count as they will in the fight). A fitted model (aiForeseeModel.ts) turns
// them into the chance to win and the losses of a win; nothing is played.
import { hasAbility } from "../creatures.ts";
import { skillLevel } from "../skills.ts";
import { COMBAT_SPELLS, SPELL, type SpellInfo } from "../spells.ts";
import { expectedDamage, totalHp } from "./damage.ts";
import { hexDistance } from "./hex.ts";
import { castable, mastery, spellCost, spellDamage } from "./magic.ts";
import { alive, canShoot, speedOf, stats } from "./rules.ts";
import type { BattleState, Side, Unit } from "./state.ts";

const mid = (r: { min: number; max: number }) => (r.min + r.max) / 2;
const ln = (x: number) => Math.log(Math.max(1e-6, x));

/** One side's half of the picture, against the other side's stacks. */
function half(s: BattleState, side: Side) {
  const mine = s.units.filter((u) => u.side === side && alive(u));
  const foes = s.units.filter((u) => u.side !== side && alive(u) && !u.machine);
  const troops = mine.filter((u) => !u.machine);
  const foeHp = foes.reduce((a, d) => a + totalHp(s, d), 0) || 1;
  // A blow lands on the other side's stacks in proportion to their health; no stack can lose more than it has.
  const blow = (a: Unit, ranged: boolean) => foes.reduce((sum, d) => sum + (Math.min(totalHp(s, d), mid(expectedDamage(s, a, d, ranged))) * totalHp(s, d)) / foeHp, 0);
  let hp = 0;
  let melee = 0;
  let shot = 0;
  let shooterHp = 0;
  let flyerHp = 0;
  let speed = 0;
  let fastest = 0;
  let slowest = 99;
  let worth = 0;
  let twice = 0;
  let unanswered = 0;
  let towers = 0;
  // Melee that can't strike at once: a blow that lands only once the stack has walked (or flown) over; against an army
  // that only shoots, nobody comes to meet it (the owner's 11-20 replay: 11 Stone Golems took five rounds to reach 33 Halfling
  // Grenadiers and arrived as two). The blow times the rounds it waits.
  const theyStay = foes.length > 0 && foes.every((d) => canShoot(s, d));
  let late = 0;
  for (const u of mine) {
    const c = stats(s, u);
    const shoots = u.machine ? u.machine === "ballista" || u.machine === "cannon" || u.machine === "tower" : canShoot(s, u);
    if (u.machine) {
      if (shoots) shot += blow(u, true);
      if (u.machine === "tower") towers += blow(u, true);
      continue;
    }
    const h = totalHp(s, u);
    const v = speedOf(s, u);
    hp += h;
    worth += u.count * c.aiValue;
    speed += v * h;
    fastest = Math.max(fastest, v);
    slowest = Math.min(slowest, v);
    if (shoots) (shot += blow(u, true)), (shooterHp += h);
    else {
      const b = blow(u, false);
      melee += b;
      const gap = Math.min(...foes.map((d) => hexDistance(u.pos, d.pos))) - 1;
      late += b * Math.max(0, Math.ceil(gap / Math.max(1, theyStay ? v : 2 * v)) - 1);
    }
    if (hasAbility(c, "FLYING")) flyerHp += h;
    if (hasAbility(c, "ADDITIONAL_ATTACK")) twice += h;
    if (hasAbility(c, "BLOCKS_RETALIATION")) unanswered += h;
  }
  const hero = s.sides[side].hero;
  const book = hero ? castable(s, side) : [];
  // The book's best damage on the other side: one cast of its strongest spell (every stack it could hit, capped at
  // their health), and how many casts the spell points pay for.
  let bolt = 0;
  let casts = 0;
  for (const sp of book) {
    if (!COMBAT_SPELLS[sp.id]?.damage) continue;
    const each = foes.map((d) => Math.min(totalHp(s, d), spellDamage(s, side, sp, d)));
    const one = single(sp) ? Math.max(0, ...each) : each.reduce((a, n) => a + n, 0) * 0.6;
    if (one > bolt) (bolt = one), (casts = Math.floor((hero!.mana ?? 0) / spellCost(s, side, sp)));
  }
  const has = (id: number) => (book.some((sp) => sp.id === id) ? 1 : 0);
  const mass = (id: number) => {
    const sp = book.find((x) => x.id === id);
    return sp ? (mastery(s, side, sp) >= 2 ? 2 : 1) : 0;
  };
  return {
    hp, melee, shot, worth, bolt, casts, late, towers,
    hero: hero ? 1 : 0,
    stacks: troops.length,
    speed: hp ? speed / hp : 0,
    fastest,
    slowest: troops.length ? slowest : 0,
    shooters: hp ? shooterHp / hp : 0,
    flyers: hp ? flyerHp / hp : 0,
    twice: hp ? twice / hp : 0,
    unanswered: hp ? unanswered / hp : 0,
    attack: hero?.primary[0] ?? 0,
    defense: hero?.primary[1] ?? 0,
    power: hero?.primary[2] ?? 0,
    mana: hero?.mana ?? 0,
    spells: book.length,
    slow: mass(SPELL.SLOW),
    haste: mass(SPELL.HASTE),
    blind: has(SPELL.BLIND),
    bless: mass(SPELL.BLESS),
    shield: Math.max(mass(SPELL.SHIELD), mass(SPELL.STONE_SKIN)),
    raise: Math.max(has(SPELL.RESURRECTION), has(SPELL.ANIMATE_DEAD)),
    tent: mine.some((u) => u.machine === "tent") ? 1 : 0,
    cart: mine.some((u) => u.machine === "cart") ? 1 : 0,
    tactics: skillLevel(hero?.skills, "tactics"),
    leadership: skillLevel(hero?.skills, "leadership"),
    luck: skillLevel(hero?.skills, "luck"),
  };
}
const single = (sp: SpellInfo) => sp.id === SPELL.MAGIC_ARROW || sp.id === SPELL.ICE_BOLT || sp.id === SPELL.LIGHTNING_BOLT || sp.id === SPELL.IMPLOSION || sp.id === SPELL.TITANS_BOLT;

/** The numbers the model reads, by name (the order is the model's: fightfit.ts writes it into the model). */
export function fightPicture(s: BattleState): Record<string, number> {
  const a = half(s, 0);
  const b = half(s, 1);
  const ourBlow = a.melee + a.shot;
  const theirBlow = b.melee + b.shot;
  // Rounds to fell them, rounds they need for us, and the share of us gone by the time they are felled (the plain
  // reckoning the model corrects).
  const fell = b.hp / Math.max(1, ourBlow);
  const hold = a.hp / Math.max(1, theirBlow);
  // The same with the rounds each side's melee spends getting there (blow-weighted).
  const ourLate = a.late / Math.max(1, ourBlow);
  const theirLate = b.late / Math.max(1, theirBlow);
  return {
    lnWorth: ln(a.worth / Math.max(1, b.worth)),
    lnHold: ln(hold / Math.max(1e-3, fell)),
    lnFell: ln(fell),
    lnHoldRounds: ln(hold),
    plainShare: Math.min(3, fell / Math.max(1e-3, hold)),
    lnOurHp: ln(a.hp),
    lnTheirHp: ln(b.hp),
    ourShotShare: a.shot / Math.max(1, ourBlow),
    theirShotShare: b.shot / Math.max(1, theirBlow),
    ourShooters: a.shooters,
    ourFlyers: a.flyers,
    theirShooters: b.shooters,
    theirFlyers: b.flyers,
    ourSpeed: a.speed,
    ourFastest: a.fastest,
    ourSlowest: a.slowest,
    theirSpeed: b.speed,
    theirFastest: b.fastest,
    speedEdge: a.speed - b.speed,
    ourStacks: a.stacks,
    theirStacks: b.stacks,
    ourTwice: a.twice,
    ourUnanswered: a.unanswered,
    theirTwice: b.twice,
    theirUnanswered: b.unanswered,
    attack: a.attack,
    defense: a.defense,
    power: a.power,
    mana: a.mana,
    spells: a.spells,
    boltShare: Math.min(3, (a.bolt * Math.max(1, a.casts)) / Math.max(1, b.hp)),
    boltOnce: Math.min(1, a.bolt / Math.max(1, b.hp)),
    casts: Math.min(10, a.casts),
    slow: a.slow,
    haste: a.haste,
    blind: a.blind,
    bless: a.bless,
    shield: a.shield,
    raise: a.raise,
    tent: a.tent,
    cart: a.cart,
    tactics: a.tactics,
    leadership: a.leadership,
    luck: a.luck,
    theirAttack: b.attack,
    theirDefense: b.defense,
    theirPower: b.power,
    theirMana: b.mana,
    theirBolt: Math.min(3, (b.bolt * Math.max(1, b.casts)) / Math.max(1, a.hp)),
    ourLate,
    theirLate,
    lnHoldLate: ln((hold + theirLate) / Math.max(1e-3, fell + ourLate)),
    // The other side as a rival's: its hero and book (a monster's or a bank's guards have none), the town it holds
    // (no walls, a fort, a citadel, a castle; what the towers shoot of us a round; our walkers before a wall), and a
    // creature bank's ring around us.
    theirHero: b.hero,
    theirSpells: b.spells,
    theirCasts: Math.min(10, b.casts),
    theirSlow: b.slow,
    theirHaste: b.haste,
    theirBlind: b.blind,
    theirBless: b.bless,
    theirShield: b.shield,
    theirRaise: b.raise,
    theirTent: b.tent,
    theirCart: b.cart,
    theirTactics: b.tactics,
    theirLeadership: b.leadership,
    theirLuck: b.luck,
    walls: s.siege ? s.siege.level : 0,
    town: s.town ? 1 : 0,
    towerShare: Math.min(1, b.towers / Math.max(1, a.hp)),
    walkersAtWall: s.siege ? 1 - a.flyers - a.shooters * (1 - a.flyers) : 0,
    bank: s.sides[0].hero?.machinesAway !== undefined ? 1 : 0,
  };
}

/** Boosted trees, each a full tree of `depth` questions: per tree 2^depth - 1 (feature, cut) pairs, then 2^depth leaves. */
export interface Trees {
  depth: number;
  base: number;
  feature: number[];
  cut: number[];
  leaf: number[];
}
export interface FightModel {
  names: string[];
  /** Log-odds of a win. */
  win: Trees;
  /** Square root of the army's share lost in a win. */
  share: Trees;
  /** Share of the spell points spent in a win. */
  mana: Trees;
  /** Square root of the share of the other side's worth felled in a lost fight. */
  dealt?: Trees;
}
export function runTrees(t: Trees, x: number[]): number {
  const inner = (1 << t.depth) - 1;
  const leaves = 1 << t.depth;
  let sum = t.base;
  for (let k = 0, at = 0; at < t.feature.length; k++, at += inner) {
    let n = 0;
    for (let d = 0; d < t.depth; d++) n = 2 * n + 1 + (x[t.feature[at + n]] > t.cut[at + n] ? 1 : 0);
    sum += t.leaf[k * leaves + n - inner];
  }
  return sum;
}

export interface Foreseen {
  /** Chance to win, 0..1. */
  win: number;
  /** Share of the army's worth lost in a win, 0..1. */
  share: number;
  /** Share of the spell points spent in a win, 0..1. */
  mana: number;
  /** Share of the other side's worth felled in a lost fight, 0..1. */
  dealt: number;
}
export function foresee(m: FightModel, s: BattleState): Foreseen {
  const p = fightPicture(s);
  const x = m.names.map((n) => p[n] ?? 0);
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  return { win: 1 / (1 + Math.exp(-runTrees(m.win, x))), share: clamp(runTrees(m.share, x)) ** 2, mana: clamp(runTrees(m.mana, x)), dealt: m.dealt ? clamp(runTrees(m.dealt, x)) ** 2 : 0 };
}
