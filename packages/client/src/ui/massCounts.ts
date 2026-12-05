// Recruit all's counts (ui/massRecruit.ts draws the window): the most the treasury buys, column by column, and none of a
// creature the army has no room for. No drawing here, so the rules of the counts are tested on their own.
import { type CreatureStats, affordableCount } from "@heroes/core";

export interface MassChoice {
  creature: CreatureStats;
  available: number;
  cost: number[];
  /** The dwelling's creatures, the best first (the first is `creature`): a tap on the card goes to the next. */
  alts?: CreatureStats[];
}

/** Whether the army takes these creatures, bought in this order (none given: always; town.ts's `townTakes`). */
export type Fits = (creatures: number[]) => boolean;

/** The creatures bought (the columns with a count, and column `also`), in column order: what `fits` is asked about. */
export const buying = (choices: MassChoice[], counts: number[], also = -1) => choices.flatMap((ch, j) => (j === also || counts[j] > 0 ? [ch.creature.id] : []));

/** The most of each creature the resources buy, strongest (last) first; one with no room left in the army none. */
export function presetCounts(choices: MassChoice[], resources: number[], fits?: Fits): number[] {
  const left = [...resources];
  const counts = choices.map(() => 0);
  for (let i = choices.length - 1; i >= 0; i--) {
    const ch = choices[i];
    const n = fits && !fits(buying(choices, counts, i)) ? 0 : affordableCount(ch.cost, left, ch.available);
    counts[i] = n;
    ch.cost.forEach((c, r) => (left[r] -= c * n));
  }
  return counts;
}

/** What's left after everyone else's counts: the most of choice `i` it buys (none when the army has no room for it besides theirs). */
export function maxBesides(choices: MassChoice[], counts: number[], resources: number[], i: number, fits?: Fits): number {
  if (fits && !fits(buying(choices, counts, i))) return 0;
  const left = resources.map((r, k) => r - choices.reduce((a, ch, j) => a + (j === i ? 0 : ch.cost[k] * counts[j]), 0));
  return affordableCount(choices[i].cost, left, choices[i].available);
}
