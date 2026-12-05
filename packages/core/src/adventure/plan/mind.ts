// The fresh AI's memory between turns (kept on the player as `aiFresh`, so it lives in the save and crosses the
// computer's view: aiView.ts copies a player's ai* fields back), its switches, and the diary it writes.
import type { AdventureState, ArmySlot } from "../types.ts";
import { diary } from "../aiDiary.ts";
import { aiEnv } from "../aiValues.ts";

export { act } from "../ai.ts";

export interface Mind {
  /** The hero that carries the kingdom's army (its id). */
  main?: number;
  /** Each hero's target tile, kept across days (a hero keeps to its errand). */
  targets?: Record<number, number>;
  /** A monolith or gate visited that carried nobody (its exit held by a hero, or none): the day, by object id. */
  ways?: Record<number, number>;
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
  /** The forecast's worth of the plan, and of troops only (forecast.ts). */
  forecast?: number;
  forecastNone?: number;
  /** The purse after the morning's spending; what the heroes brought in over the days (summed) and on how many days. */
  resAfter?: number[];
  intake?: number[];
  intakeDays?: number;
  intakeDay?: number;
  /** The kept order is paid for troops first, its next step when the purse has it again (economy.ts plan). */
  buyFirst?: boolean;
  /** The kingdom's build order: targets (town id, building), kept from day to day (economy.ts plan). */
  order?: [number, number][];
  /** The day the towns had their morning (a turn resumes after each battle). */
  townsDay?: number;
  /** Where each rival was last seen (a hero of its, a town it held), by colour: the campaign's search goes there
   * when none of its towns is in sight (campaign.ts). */
  seen?: Record<number, { x: number; y: number; z: number; day: number }>;
  /** The black area the search for each rival set out for: a tile of it (campaign.ts SEARCH_KEEP). */
  search?: Record<number, number>;
  /** The rivals' heroes seen, by hero id: where, when, and how strong (power): a raider out of sight is still a
   * taker of the towns near where it was (garrison.ts), and the measure of what a search would find (campaign.ts). */
  foes?: Record<number, { owner: number; x: number; y: number; z: number; day: number; power: number }>;
  /** A town a hero took in a siege with its last step, by hero id: it walks in first thing the next day (heroes.ts). */
  walkIn?: Record<number, number>;
  /** The day a hero last set out on a route that sails from a shipyard: the boat's price is kept back for it (economy.ts). */
  boatDay?: number;
  /** The town the main hero settled today (`day:town`): done once, on the morning or the day the town is taken. */
  settled?: string;
  /** The rival the campaign is on, and since when: kept until another front is clearly better (campaign.ts). `last`,
   * `rate` (WAR_DAYS): the day its front last had a rate, and that rate. */
  war?: { rival: number; day: number; last?: number; rate?: number };
  /** PL_ARMIES (armies.ts): the leaders beside the main hero (hero ids), the day and main they were reckoned for, each one's
   * rival (as `war`) and the town it settled today (as `settled`). */
  armies?: number[];
  armiesDay?: number;
  armiesMain?: number;
  wars?: Record<number, { rival: number; day: number; last?: number; rate?: number }>;
  settledBy?: Record<number, string>;
  /** PL_GRAND (kingdom/strategy.ts): the stance as of the last morning: at war on a rival since a day (its towns then, and the last day it lost one), or holding. */
  stance?: { mode: "war" | "hold"; rival?: number; since?: number; towns?: number; last?: number };
  /** Every tile the kingdom has ever seen (the revealed mask's layout): what a Cover of Darkness hides again stays
   * known, so the explorers don't go back for it every day (2026-11-06). */
  known?: number[];
  /** The rivals' towns seen, by town id: where, when, what held it and what it was worth. A town hidden since (a
   * Necropolis's Cover of Darkness takes the land around it out of the view every morning) is a front still (campaign.ts). */
  towns?: Record<number, { owner: number; x: number; y: number; z: number; day: number; worth: number; stacks: ArmySlot[] }>;
  /** Our own towns as of the last morning (campaign.ts noteSeen): one a rival takes is remembered as that rival's. */
  held?: Record<number, { x: number; y: number; z: number; worth: number }>;
}

export const mindOf = (s: AdventureState, player: number): Mind => (s.players[player].aiFresh ??= {});

/** The morning's look: today's revealed tiles join the ones remembered. */
export function remember(s: AdventureState, player: number, mind: Mind): void {
  const r = s.players[player]?.revealed;
  if (!r?.length) return;
  const k = (mind.known ??= []);
  for (let i = 0; i < r.length; i++) k[i] = (k[i] ?? 0) | r[i];
}

/** Whether the kingdom knows a tile: revealed now, or seen once and hidden since (a Cover of Darkness, a Necropolis's
 * building; the view drops the objects there, the mind keeps the ground: the plan's "unknown" is this, not isRevealed). */
export function knows(s: AdventureState, player: number, i: number): boolean {
  if (i < 0) return false;
  const r = s.players[player]?.revealed;
  if (r && ((r[i >> 5] >>> (i & 31)) & 1) === 1) return true;
  const k = (s.players[player]?.aiFresh as Mind | undefined)?.known;
  return !!k && ((k[i >> 5] >>> (i & 31)) & 1) === 1;
}
export const env = aiEnv;
/**
 * PL_OLD_SEATS="0,2" (colours): these seats play with every switch read through `seatOn` off, the others with the
 * switches as they are set: the new play against the old in one world (tools/ai/bench duel.py reads such games). Games
 * of careful kingdoms only, or of careless ones only, don't say which wins when the two meet: the careful main of
 * 2026-11-07 "conquered less" among its own kind, where no neighbour had thrown its army away. PL_OFF_<NAME>="1,3":
 * the one switch of that name off for those seats (PL_OFF_WAIT: the wait alone against the rest).
 */
const seatList = (k: string) => new Set((aiEnv(k) ?? "").split(",").filter((x) => x !== "").map(Number));
const OLD_SEATS = seatList("PL_OLD_SEATS");
const OFF_SEATS: Record<string, Set<number>> = {};
export const seatOn = (on: boolean, player: number, name: string): boolean => on && !OLD_SEATS.has(player) && !(OFF_SEATS[name] ??= seatList(`PL_OFF_${name}`)).has(player);
/** The grand strategy (kingdom/strategy.ts), on since 2026-11-28 (the owner: "I don't care about fixed off features",
 * "Fix the ai"). A Viking We Shall Go, six computers at Hard, whole games to day 121, seeds 1 to 4, with PL_ONECAPITOL
 * and PL_SEVEN in both arms: 8 kingdoms out with it against 6 without (seed 2: France day 43 and Russia day 65 against
 * nobody), the leading kingdom's heroes lead twice the troops (Spain, seed 1: 1,514,000 against 762,000), 230 towns
 * change hands against 337. Judged on that map alone, at his word. PL_GRAND=0: off. By the seat: PL_OFF_GRAND. */
const GRAND = aiEnv("PL_GRAND") !== "0";
export const grandOn = (player: number) => seatOn(GRAND, player, "GRAND");
export const note = (s: AdventureState, player: number, line: string) => diary(s, player, line);
