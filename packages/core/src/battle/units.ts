// What a unit is right now, asked by every part of the battle rules (the blows, the reach, morale, the spells): its
// creature, the spells on it, whether it lives and can act, its speed, its Rune Levels, its native ground, the side it
// fights for, what its hero's artifacts give. A leaf: it knows the state and the data, none of the rules that change them.
import { type CreatureStats, ability, hasAbility } from "../creatures.ts";
import { skillLevel } from "../skills.ts";
import { speedBonus } from "../specialty.ts";
import { SPELL } from "../spells.ts";
import { cursedGround } from "./ground.ts";
import type { BattleState, Side, Unit, UnitEffect } from "./state.ts";

export const stats = (s: BattleState, u: Unit): CreatureStats => s.creatures[u.creature];
/** A stack's name as the original writes it (VCMI's CStack::getName): singular for one creature, else plural. */
export const stackName = (s: BattleState, u: Unit): string => (u.count === 1 ? stats(s, u).name : stats(s, u).plural);

/** A spell currently on the unit. */
export const effectOf = (u: Unit, spell: number): UnitEffect | undefined => {
  if (u.effects) for (const e of u.effects) if (e.spell === spell) return e;
  return undefined;
};

// ---- Runes (HotA) ---------------------------------------------------------
// heroes.thelazy.net/index.php/Runes: each Rune Level gives, in turn, +2 Attack, +2 Defense,
// +1 Speed; Basic/Advanced/Expert allow 3/6/9 levels. Yeti Runemasters have Expert Runes of
// their own, added to the hero's.

const heroRuneCap = (s: BattleState, u: Unit) => 3 * skillLevel(s.sides[u.side].hero?.skills, "runes");
const ownRunes = (s: BattleState, u: Unit) => stats(s, u).abilities.some((a) => a.type === "YETI_RUNE_LEVEL_COUNTER");

/** How many Rune Levels the unit can hold. */
function runeCap(s: BattleState, u: Unit): number {
  return u.machine ? 0 : Math.max(heroRuneCap(s, u), ownRunes(s, u) ? 9 : 0);
}

/** Rune Levels (HotA, Yeti Runemasters' "ON_COMBAT_EVENT"): after attacking, being hit and defending. */
export function gainRunes(s: BattleState, u: Unit, n: number) {
  const cap = runeCap(s, u);
  if (cap && alive(u)) u.runes = Math.min(cap, (u.runes ?? 0) + n);
}

/** Attack, Defense and Speed from Rune Levels. */
const NO_RUNES = Object.freeze({ attack: 0, defense: 0, speed: 0 });
export function runeBonus(s: BattleState, u: Unit): Readonly<{ attack: number; defense: number; speed: number }> {
  const n = u.runes ?? 0;
  // (No Rune Levels, nothing to add: most stacks, asked for on every blow weighed.)
  if (n <= 0) return NO_RUNES;
  const of = (levels: number) => ({ attack: 2 * Math.ceil(levels / 3), defense: 2 * Math.ceil((levels - 1) / 3), speed: Math.floor(levels / 3) });
  const a = of(Math.min(n, heroRuneCap(s, u)));
  const b = ownRunes(s, u) ? of(Math.min(n, 9)) : { attack: 0, defense: 0, speed: 0 };
  return { attack: a.attack + b.attack, defense: Math.max(0, a.defense) + Math.max(0, b.defense), speed: a.speed + b.speed };
}

/** The terrain each town's creatures call home (HotA: Conflux on highlands); neutrals have none. */
export const NATIVE_TERRAIN: Record<string, string> = {
  castle: "grass", rampart: "grass", tower: "snow", inferno: "lava", necropolis: "dirt", dungeon: "subterra",
  stronghold: "rough", fortress: "swamp", conflux: "highlands", cove: "swamp", factory: "wasteland", bulwark: "snow",
};

/** On its native terrain a creature fights with +1 Attack, Defense and Speed. */
export const onNativeTerrain = (s: BattleState, u: Unit): boolean =>
  !u.machine && !cursedGround(s) && ((!!s.terrain && NATIVE_TERRAIN[stats(s, u).faction] === s.terrain) || (!!s.lodestar && stats(s, u).faction === "cove"));

/** Speed with Haste, Slow and Prayer. */
export function speedOf(s: BattleState, u: Unit): number {
  let v = stats(s, u).speed + runeBonus(s, u).speed + (u.machine ? 0 : speedBonus(s.sides[u.side]?.hero, u.creature)) + (onNativeTerrain(s, u) ? 1 : 0);
  // Ring of the Wayfarer, Necklace of Swiftness, Cape of Velocity.
  if (!u.machine) v += heroBonus(s, u.side, "STACKS_SPEED");
  v += effectOf(u, SPELL.HASTE)?.value ?? 0;
  v += effectOf(u, SPELL.PRAYER)?.value ?? 0;
  const slow = effectOf(u, SPELL.SLOW);
  // HotA's SPTRAITS: speed x 0.75 (basic), speed x 0.5 + 1 (advanced, expert).
  if (slow) v = Math.floor((v * slow.value) / 100) + (slow.value <= 50 ? 1 : 0);
  v -= flierSlowdown(s, u);
  return Math.max(disabled(u) ? 0 : 1, v);
}

/**
 * HotA Jotunns slow the enemy's fliers (-1, Warlords -2) for the whole battle, even once they've fallen;
 * the strongest one counts, they don't add up.
 */
export function flierSlowdown(s: BattleState, u: Unit): number {
  // (Fliers only: not the Olgoi-Khorkhoi's burrowing, which the data files as teleporting.)
  if (u.machine || !stats(s, u).abilities.some((a) => a.type === "FLYING" && (!a.subtype || a.subtype === "movementFlying"))) return 0;
  let most = 0;
  for (const x of s.units) {
    if (x.side === u.side || x.summoned || x.clone) continue;
    const v = -(ability(stats(s, x), "STACKS_SPEED")?.val ?? 0);
    if (v > most) most = v;
  }
  return most;
}
export const alive = (u: Unit) => u.count > 0;

/**
 * Before a dispel takes Counterstrike away: its extra strikes back stay until the round ends (heroes.thelazy.net
 * Counterstrike: "remain available until the end of the round, even if the spell is dispelled").
 */
export function keepCounterstrike(s: BattleState, u: Unit) {
  const e = effectOf(u, SPELL.COUNTERSTRIKE);
  if (e) u.counterKept = { round: s.round, extra: e.value };
}

/** Total of an artifact bonus on a side's hero (subtype optional). */
export function heroBonus(s: BattleState, side: number, type: string, subtype?: string): number {
  let v = 0;
  for (const b of s.sides[side]?.hero?.bonuses ?? []) if (b.type === type && (subtype === undefined || b.subtype === subtype)) v += b.val ?? 0;
  return v;
}

/** Artifact skill bonuses for some creatures only (the Vial of Dragon Blood: +5 / +5 to dragons). */
export function creaturesBonus(s: BattleState, u: Unit, skill: "attack" | "defence"): number {
  let v = 0;
  for (const b of s.sides[u.side]?.hero?.bonuses ?? []) if (b.creatures && b.type === "PRIMARY_SKILL" && b.subtype === skill && hasAbility(stats(s, u), b.creatures)) v += b.val ?? 0;
  return v;
}

/** Does the side's hero have this artifact bonus at all? */
export const hasHeroBonus = (s: BattleState, side: number, type: string, subtype?: string) =>
  (s.sides[side]?.hero?.bonuses ?? []).some((b) => b.type === type && (subtype === undefined || b.subtype === subtype));

/** Ring of Oblivion (HotA), on either hero: the dead are gone for good, on both sides. */
export const oblivion = (s: BattleState) => hasHeroBonus(s, 0, "DISINTEGRATE") || hasHeroBonus(s, 1, "DISINTEGRATE");

/** The side a stack fights for right now: Hypnotize turns it against its own. */
export const controlSide = (u: Unit): Side => (effectOf(u, SPELL.HYPNOTIZE) ? ((1 - u.side) as Side) : u.side);

/** Out of action: blinded, turned to stone or paralysed. */
export const disabled = (u: Unit) => HOLDS.some((sp) => effectOf(u, sp));
/** The spells that take a stack's turns away. */
const HOLDS = [SPELL.BLIND, SPELL.STONE_GAZE, SPELL.PARALYZE, SPELL.FROZEN];
/**
 * Will what holds this stack (Blind, stone, paralysis, ice) still hold it when the next round begins? A spell's rounds
 * count down as a round begins (rules.ts `advance`), so one round left means free again; Yetis shake everything bad off.
 */
export function heldNextRound(s: BattleState, u: Unit): boolean {
  const held = HOLDS.map((sp) => effectOf(u, sp)).filter((e) => !!e);
  if (!held.length) return false;
  if (stats(s, u).abilities.some((a) => a.type === "ENCHANTED" && a.subtype === "yetiCure")) return false;
  return held.some((e) => e.rounds > 1);
}

/**
 * Units that act by themselves even on a player's side: the ballista and the towers without
 * Artillery (HotA's cannon too), the catapult without Ballistics, a berserk stack.
 */
export function actsByItself(s: BattleState, u: Unit): boolean {
  const skills = s.sides[u.side].hero?.skills;
  const autoMachine =
    ((u.machine === "ballista" || u.machine === "cannon" || u.machine === "tower") && !skillLevel(skills, "artillery")) || (u.machine === "catapult" && !skillLevel(skills, "ballistics"));
  return autoMachine || !!u.effects?.some((e) => e.spell === SPELL.BERSERK);
}
