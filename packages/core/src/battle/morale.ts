// Morale and luck in battle: what a stack has (heroes.thelazy.net/index.php/Morale, /Luck) and the rolls.
import { skillLevel } from "../skills.ts";
import { SPELL } from "../spells.ts";
import { ability, feelsMorale, hasAbility } from "../creatures.ts";
import { random } from "../rng.ts";
import { type BattleState, type MoraleLuckPart, type Unit } from "./state.ts";
import { cursedGround, groundLuck, groundMorale } from "./ground.ts";
import { alive, effectOf, stats } from "./units.ts";

// ---- morale --------------------------------------------------------------

// Trigger chance by |morale| (heroes.thelazy.net/index.php/Morale): bad morale is likelier than good.
const GOOD_MORALE_CHANCE = [0, 1 / 24, 1 / 12, 1 / 8];
const BAD_MORALE_CHANCE = [0, 1 / 12, 1 / 6, 1 / 4];
/**
 * HotA's unlucky strikes: "-1: 1/12, -2: 1/6, -3: 1/4", as bad morale (h3hota.com documentation, General gameplay;
 * heroes.thelazy.net Luck). The VCMI mod's gameBalance "badLuckChance" 2 / 4 / 6% is not HotA's.
 */
const BAD_LUCK_CHANCE = BAD_MORALE_CHANCE;


const EVIL = ["inferno", "necropolis", "dungeon"];

/**
 * Which "town" a stack counts as for the army's mix: its faction; a neutral creature its own; with the Angelic Alliance
 * every good and neutral town one ("the Good and Neutral factions' creatures ... are considered to be from one faction",
 * evil towns and neutral creatures still apart: heroes.thelazy.net Angelic Alliance; Castle, Tower and Inferno = two).
 */
export function townOfArmy(faction: string, creature: number | string, united?: "all" | "nonEvil"): string {
  if (faction === "neutral") return `n${creature}`;
  return united === "nonEvil" && !EVIL.includes(faction) ? "goodAndNeutral" : faction;
}

/** The hero's own sources by name, and whatever their sum leaves unexplained as one more line (an older save's hero). */
function ownParts(out: MoraleLuckPart[], total: number, parts: MoraleLuckPart[] | undefined, name: string) {
  let left = total;
  for (const p of parts ?? []) {
    out.push(p);
    left -= p.val;
  }
  if (left) out.push({ name, val: left });
}

/**
 * Army-derived morale: +1 single town, -1 per town beyond two, +1 for Angels,
 * -1 for living troops alongside undead, then the heroes', spells', grounds' and town's.
 * `out` gets the explanation's lines (the creature window's right click: ARRAYTXT's "Current Morale Modifiers").
 */
export function moraleOf(s: BattleState, u: Unit, out?: MoraleLuckPart[]): number {
  const c = stats(s, u);
  if (!feelsMorale(c)) return void out?.push({ id: 113, val: 0 }), 0;
  // War machines and towers aren't troops: they never count as a town of the army.
  const army = s.units.filter((x) => x.side === u.side && x.initialCount > 0 && !x.machine);
  // Neutral creatures each count as their own town; under the Angelic Alliance the good and neutral towns count as one.
  const united = s.sides[u.side].hero?.unitedArmy;
  const towns = new Set(army.map((x) => townOfArmy(stats(s, x).faction, x.creature, united)));
  let m = towns.size === 1 ? 1 : towns.size >= 3 ? -(towns.size - 2) : 0;
  // Temple of Loyalty: no penalty for mixing.
  if (m < 0 && united === "all") m = 0;
  if (out && m > 0) out.push({ id: 115, val: m });
  if (out && m < 0) out.push({ id: 114, args: [towns.size, m], val: m });
  // Battle-wide morale auras: Angels +1 for their side, Bone/Ghost Dragons -1 for the enemy.
  // (Minotaurs' MORALE is their own floor, no aura.)
  const aura = (x: Unit) => stats(s, x).abilities.find((a) => a.type === "MORALE" && a.subtype !== "minimum")?.val ?? 0;
  // (The Angels' +1 lasts the whole battle, even once they have all fallen: heroes.thelazy.net Angel.)
  const angels = army.find((x) => aura(x) > 0 && !x.summoned && !x.clone);
  if (angels) {
    m += 1;
    out?.push({ id: 117, args: [stats(s, angels).plural], val: 1 });
  }
  // (So does the dragons' -1: heroes.thelazy.net Bone Dragon.)
  const dragons = s.units.find((x) => x.side !== u.side && x.initialCount > 0 && !x.machine && !x.summoned && !x.clone && aura(x) < 0);
  if (dragons) {
    m -= 1;
    out?.push({ id: 118, args: [stats(s, dragons).plural], val: -1 });
  }
  if (army.some((x) => alive(x) && hasAbility(stats(s, x), "UNDEAD"))) {
    m -= 1;
    out?.push({ id: 116, val: -1 });
  }
  const lead = skillLevel(s.sides[u.side].hero?.skills, "leadership");
  m += lead;
  if (out && lead) out.push({ id: 104 + lead, val: lead });
  const spells = (effectOf(u, SPELL.MIRTH)?.value ?? 0) - (effectOf(u, SPELL.SORROW)?.value ?? 0);
  m += spells;
  if (out && spells) out.push({ id: 121, args: [spells], val: spells });
  const own = s.sides[u.side].hero;
  const enemy = s.sides[1 - u.side].hero;
  m += (own?.morale ?? 0) + (enemy?.enemyMorale ?? 0) + (s.sides[u.side].morale ?? 0);
  if (out) {
    ownParts(out, own?.morale ?? 0, own?.moraleParts, own?.name ?? "");
    ownParts(out, enemy?.enemyMorale ?? 0, enemy?.enemyMoraleParts, enemy?.name ?? "");
    ownParts(out, s.sides[u.side].morale ?? 0, s.sides[u.side].moraleParts, "");
  }
  // Holy Ground and Evil Fog by alignment; Cursed Ground: no good morale.
  const ground = groundMorale(s, c.faction);
  m += ground;
  if (out && ground) out.push({ id: s.field === "holy_ground" ? (ground > 0 ? 123 : 124) : ground > 0 ? 125 : 126, val: ground });
  // The Spirit of Oppression on either side: nobody's morale above 0, the whole sum capped (VCMI's spiritOfOppression:
  // MORALE at most 0, battle-wide; heroes.thelazy.net Morale: "negates all positive Morale"): what lowers morale
  // (Sorrow, mixed towns, the battlefield) still counts. (The cap stood before the battlefield's, so Holy Ground's and
  // Evil Fog's +1 got through it.)
  const oppressed = s.sides.find((x) => x.hero?.noMorale);
  if (oppressed) {
    if (out && m > 0) out.push({ id: 119, artifact: oppressed.hero?.noMoraleArtifact, val: -m });
    m = Math.min(m, 0);
  }
  // Minotaurs: never below +1 (heroes.thelazy.net Minotaur), though the Spirit of Oppression and Cursed Ground still hold it at 0.
  if (c.abilities.some((a) => a.type === "MORALE" && a.subtype === "minimum") && !oppressed) {
    if (out && m < 1) out.push({ id: 120, args: [c.plural], val: 1 - m });
    m = Math.max(m, 1);
  }
  if (cursedGround(s)) {
    if (out && m > 0) out.push({ id: 112, val: -m });
    m = Math.min(m, 0);
  }
  return Math.max(-3, Math.min(3, m));
}

/** Bad morale strikes: the stack freezes in panic and loses its turn. */
export function panics(s: BattleState, u: Unit): boolean {
  const morale = moraleOf(s, u);
  return morale < 0 && random(s) < BAD_MORALE_CHANCE[-morale];
}

/** Good morale strikes: the stack acts again. */
export function cheers(s: BattleState, u: Unit): boolean {
  const morale = moraleOf(s, u);
  return morale > 0 && random(s) < GOOD_MORALE_CHANCE[morale];
}

// ---- luck ----------------------------------------------------------------

/**
 * Luck (heroes.thelazy.net/index.php/Luck): same odds as morale; a lucky
 * strike deals double damage and (HotA) an unlucky one half. Sources so far:
 * Devils (-1) and Arch Devils (-2) on the enemy, Halflings at least +1.
 */
export function luckOf(s: BattleState, u: Unit, out?: MoraleLuckPart[]): number {
  let l = 0;
  let curse = 0;
  let devils: Unit | undefined;
  for (const e of s.units) {
    if (!alive(e) || e.side === u.side) continue;
    const c = stats(s, e);
    // Devils -1, HotA's Arch Devils -2.
    const luck = ability(c, "LUCK")?.val ?? 0;
    if (luck < 0 && -luck > curse) (curse = -luck), (devils = e);
  }
  l -= curse;
  if (out && devils) out.push({ name: stats(s, devils).plural, val: -curse });
  const skill = skillLevel(s.sides[u.side].hero?.skills, "luck");
  l += skill;
  if (out && skill) out.push({ id: 73 + skill, val: skill });
  const spells = (effectOf(u, SPELL.FORTUNE)?.value ?? 0) - (effectOf(u, SPELL.MISFORTUNE)?.value ?? 0);
  l += spells;
  // (ARRAYTXT's luck lines have no spells' line: the morale list's "Spells %+d" says it.)
  if (out && spells) out.push({ id: 121, args: [spells], val: spells });
  const own = s.sides[u.side].hero;
  const enemy = s.sides[1 - u.side].hero;
  l += (own?.luck ?? 0) + (enemy?.enemyLuck ?? 0) + (s.sides[u.side].luck ?? 0);
  if (out) {
    ownParts(out, own?.luck ?? 0, own?.luckParts, own?.name ?? "");
    ownParts(out, enemy?.enemyLuck ?? 0, enemy?.enemyLuckParts, enemy?.name ?? "");
    ownParts(out, s.sides[u.side].luck ?? 0, s.sides[u.side].luckParts, "");
  }
  // Clover Field (neutral towns +2), Fields of Glory (-2).
  const ground = groundLuck(s, stats(s, u).faction);
  l += ground;
  if (out && ground) out.push(ground > 0 ? { id: 83, val: ground } : { field: s.field, val: ground });
  // Halflings: at least +1, whatever lowers it but the Hourglass and Cursed Ground (heroes.thelazy.net Halfling).
  // (A Leprechaun's LUCK is its doubling of the army's luck chance, rollLuck.)
  if ((ability(stats(s, u), "LUCK")?.val ?? 0) === 1) {
    if (out && l < 1) out.push({ name: stats(s, u).plural, val: 1 - l });
    l = Math.max(l, 1);
  }
  // The Hourglass of the Evil Hour on either side: nobody's luck above 0.
  const hourglass = s.sides.find((x) => x.hero?.noLuck);
  if (hourglass) {
    if (out && l > 0) out.push({ id: 82, artifact: hourglass.hero?.noLuckArtifact, val: -l });
    l = Math.min(l, 0);
  }
  // Cursed Ground: no luck at all (HotA: bad luck neither).
  if (cursedGround(s)) {
    if (out && l) out.push({ id: 81, val: -l });
    l = 0;
  }
  return Math.max(-3, Math.min(3, l));
}

export function rollLuck(s: BattleState, u: Unit): "good" | "bad" | undefined {
  // Arrow towers (NO_LUCK) and the other war machines are never lucky or unlucky; the Ballista is
  // (heroes.thelazy.net War Machine: "Ballistas and Cannons are affected by Luck").
  if ((u.machine && u.machine !== "ballista" && u.machine !== "cannon") || hasAbility(stats(s, u), "NO_LUCK")) return undefined;
  const l = luckOf(s, u);
  // Leprechauns (HotA) double their army's chance of a lucky strike, while they stand (the mod's PERCENT_TO_ALL 100).
  const lucky = s.units.some((x) => alive(x) && x.side === u.side && (ability(stats(s, x), "LUCK")?.val ?? 0) >= 100) ? 2 : 1;
  if (l > 0 && random(s) < GOOD_MORALE_CHANCE[l] * lucky) return "good";
  if (l < 0 && random(s) < BAD_LUCK_CHANCE[-l]) return "bad";
  return undefined;
}

