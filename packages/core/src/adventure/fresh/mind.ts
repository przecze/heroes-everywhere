// The fresh AI's memory between turns (kept on the player as `aiFresh`, so it lives in the save and crosses the
// computer's view: aiView.ts copies a player's ai* fields back), its switches, and the diary it writes.
import type { AdventureState } from "../types.ts";
import { diary } from "../aiDiary.ts";
import { aiEnv } from "../aiValues.ts";

export { act } from "../ai.ts";

export interface Mind {
  /** Every tile the computer has ever seen (plan/mind.ts keeps it; movement.ts lets its routes cross them as a player's
   * cross explored ground: a Cover of Darkness hides the land again, not the memory of it). */
  known?: number[];
  /** The hero that carries the kingdom's army (its id). */
  main?: number;
  /** Each hero's target tile, kept across days (a hero keeps to its errand). */
  targets?: Record<number, number>;
  /** What the towns' plan asks for, by resource (the heroes value these more). */
  need?: number[];
  /** The building the plan is headed for (its key: the reason given for the resources the heroes fetch). */
  planFor?: string;
  /** What a point of the main army is worth today, from the guards it would open (needs.ts; undefined: FR_ARMY). */
  armyPrice?: number;
  /** The army the main hero's guards ask for on top of its own (needs.ts: the points the price's prizes need). */
  armyExtra?: number;
  /** The army's price kept over the days (index.ts). */
  armyEma?: number;
  /** The gold kept back today for the plan's next building. */
  saving?: number;
  /** The gold the plan's next building still lacks (gold then worth more: a chest's, a pile's). */
  goldShort?: number;
  /** What the gathering heroes (all but the main one) reached today, at their targets' worth. */
  gain?: number;
  /** Gathering heroes yesterday (the gain's divisor). */
  gatherers?: number;
  /** A gathering hero's worth a day, smoothed over the days (the price a new hire is weighed by). */
  rate?: number;
  /** Open work at the end of yesterday: what a new hero from our towns would reach in OPEN_DAYS that no hero of ours
   * is near (gold-equivalent, the days' walk discounted). */
  open?: number;
  /** The day the towns had their morning (a turn resumes after each battle). */
  townsDay?: number;
}

export const mindOf = (s: AdventureState, player: number): Mind => (s.players[player].aiFresh ??= {});
export const env = aiEnv;
export const note = (s: AdventureState, player: number, line: string) => diary(s, player, line);
