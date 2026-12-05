// The reserve's gold: what a kept-back step (a building the plan saves for, a boat's price) lacks of wood, ore and the
// rest is bought at the market when the step comes (economy.ts tradeFor, boats.ts orderBoat), so the gold those trades
// take is kept back with the step's own. Viking seed 1, 2026-12-01: Britain's scout stood at its Shipyard from day 30
// to day 56 "waiting for a boat's price", 8,000 in the purse each morning and 2 wood: the 1,000 kept back paid the boat
// but not the 8 wood, the morning's troops spent the rest, and its three towns never saw the sea beyond their island.
import type { AdventureState } from "../types.ts";
import { marketCount, tradeRate } from "../market.ts";
import { marketPlan } from "./economy.ts";
import { env } from "./mind.ts";

/** PL_RESERVEGOLD=0: the reserve keeps only its own gold, not the gold its missing resources cost at the market. */
export const RESERVE_GOLD = env("PL_RESERVEGOLD") !== "0";

/**
 * The gold a reserve keeps back once what it lacks of the other resources is bought at the market (marketPlan): its own
 * gold and the gold the trades take. Without a market, or nothing lacking, its own gold; the market unable to cover it,
 * its own gold and the lacking lots at the market's gold price.
 */
export function reserveGold(s: AdventureState, player: number, reserve: number[]): number {
  const res = s.players[player].resources;
  const markets = marketCount(s, player);
  if (!markets || !reserve.some((n, r) => r < 6 && n > res[r])) return reserve[6];
  const plan = marketPlan(s, player, reserve);
  if (plan) return Math.max(reserve[6], res[6] - plan.gold);
  let gold = reserve[6];
  for (let r = 0; r < 6; r++) if (reserve[r] > res[r]) gold += (reserve[r] - res[r]) * tradeRate(markets, 6, r).give;
  return gold;
}
