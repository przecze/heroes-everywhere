// What a skill is worth to a hero at a level-up (the computer's pick: combat.ts skillUse): Learning by the experience
// still to come, the army's skills by the army the hero leads.
import type { Hero } from "./types.ts";
import type { World } from "./world.ts";
import { AI_VALUE, ARCHERY, ARMORER, OFFENCE } from "../skills.ts";
import { MAX_LEVEL, experienceForLevel } from "./experience.ts";
import { withLearning } from "../specialty.ts";
/**
 * Learning's worth by what it brings (HotA: +20% experience a level of it): the levels the hero gains over the
 * experience still to come, at its rate so far for LEARN_DAYS more days, each level worth LEVEL_POINTS primary points
 * (its own point and the skill it brings), against the table's Offence: 10 for about 2.3 points (+10% to the melee
 * part of an army, a point being 3% of it). The owner's Province game, 2026-11-05: his Victoria had Expert Learning (+60%);
 * without it his 21,000 experience on day 28 was the computer's 12,500; the computer's table priced Learning 4 of 10
 * and its two best games of 24 were the two whose main hero had taken it.
 */
export function learningUse(h: Hero, day: number): number {
  const rate = h.experience / Math.max(1, day);
  const now = withLearning(h, 1000) / 1000;
  const toCome = (rate / now) * LEARN_DAYS;
  const levels = (xp: number) => {
    let l = h.level;
    while (l < MAX_LEVEL && experienceForLevel(l + 1) <= xp) l++;
    const lo = experienceForLevel(l), hi = experienceForLevel(l + 1);
    return l + (hi > lo ? (xp - lo) / (hi - lo) : 0);
  };
  const gained = levels(h.experience + toCome * (now + 0.2)) - levels(h.experience + toCome * now);
  return (gained * LEVEL_POINTS) / 0.23 / 4;
}
/** FR_LEARNBYGAME=0: Learning at the table's 4 like any other hero's (before 2026-11-05). */
export const LEARN_BY_GAME = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.FR_LEARNBYGAME !== "0";
const LEARN_DAYS = Number((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.FR_LEARNDAYS ?? 45);
const LEVEL_POINTS = 3;

/** The table's units for a share of the army's strength: Offence's 10 for +10% to the melee 70% of an army. */
const UNIT = 0.007;
/**
 * Offence, Archery and Armorer by the army the hero leads (one level more of each): Offence's damage on its melee part,
 * Archery's on its shooters, Armorer's on what all of it takes; on the table's scale (UNIT), as a share of the skill's
 * table value. An army of shooters had Offence at 10 and Archery at 8 (the owner's Province seat: Factory's Sharpshooters
 * and Enchanters are its best stacks); undefined for the other skills.
 */
export function armySkillUse(w: World, h: Hero, key: string, level: number): number | undefined {
  const table = key === "offence" ? OFFENCE : key === "archery" ? ARCHERY : key === "armorer" ? ARMORER : undefined;
  if (!table || !AI_VALUE[key]) return undefined;
  let all = 0;
  let shooters = 0;
  for (const x of h.army) {
    const c = x ? w.creatures[x.creature] : undefined;
    if (!c || !x) continue;
    const v = x.count * (c.aiValue ?? 0);
    all += v;
    if (c.abilities.some((a) => a.type === "SHOOTER")) shooters += v;
  }
  if (all <= 0) return undefined;
  const part = key === "offence" ? 1 - shooters / all : key === "archery" ? shooters / all : 1;
  const gain = (table[Math.min(3, level)] - table[Math.min(3, level) - 1]) * part;
  return gain / UNIT / AI_VALUE[key];
}
/** FR_ARMYSKILLS=0: Offence, Archery and Armorer at the table's worth (before 2026-11-05). */
export const ARMY_SKILLS = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.FR_ARMYSKILLS !== "0";
