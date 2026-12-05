// Idle gold into buildings (economy.ts runTowns): which building a town puts up with gold nothing else asks for.
import { TOWNS } from "../../townData.ts";
import { chainTo } from "../buildChain.ts";
import { marketCount, tradeRate } from "../market.ts";
import { B, buildingCost, cannotBuild, dwellingLevel } from "../town.ts";
import type { AdventureState, AdvObject } from "../types.ts";
import type { World } from "../world.ts";
import { env } from "./mind.ts";
import { capitolElsewhere, oneCapitol } from "./forecast.ts";

/**
 * PL_IDLEBUILD=1 (built, off: one seed not worse, nothing shown): gold nothing else asks for goes into a building in every town
 * that put up none today. Idle is what lies beyond the plan's reserve and next week's fighting troops (hoardOf) and
 * beyond everything the plan pays for in the next two weeks (economy.ts purseFloor: the lowest the purse stands at as
 * the forecast plays the order's steps and buys every troop on offer; PL_IDLEFLOOR=0: without that second bound), a
 * hero's hire kept besides. First the growth building the forecast itself takes the town to put up next (forecast.ts
 * growthPick, its tail), its missing resources bought at the market; a town whose pick is not paid for yet is saving
 * for it, and that gold counts as asked for. Then, with what is left, the most lasting building the town can put up
 * (idleBuilds).
 * Why towns stand idle beside a full purse: once the order is done the forecast's measure puts up each town's next
 * growth building in thought, a town a day, through the market too (its tail), and spends the purse on them; but the
 * order is filled again every morning, so that day never comes: the tail's buildings stay five days off for weeks, the
 * same building put up in earnest is weighed against a measure that has it anyway, and anything else is weighed against
 * a purse the measure has already spent. ([HotA] Strife in the Woods, run g6, Teal: every troop on offer bought on
 * days 8, 15 and 22, and 26,815, 49,045 and 54,965 gold left the mornings after, 127,657 on day 28; six towns putting
 * up one building a day between them; its forecast on day 14 took a seventh-level dwelling put up at once for 1.4%
 * worse than the same dwelling "in five days". Sixteen maps to day 28: of 2,033 town-days the computers built on
 * 1,032; on 887 more a building was both allowed and paid for that morning, on 236 of those with over 10,000 gold in
 * the purse. With little gold a kingdom is saving for its plan's next steps, and that stays as it is: the plain form
 * without the floor, on two maps, built into the order's gold and had armies 16% smaller on day 28; seats with it
 * against seats without, 16 maps to day 42: towns -0.25 [90%: -0.45 .. -0.06], fights against rival heroes won -0.97
 * [-1.46 .. -0.46]. With the floor, the same games: 61 buildings in 32 games, power +5,877 [-3,264 .. +15,734], halls
 * +0.17 [-0.05 .. +0.43], towns +0.08 [-0.17 .. +0.36]: a second seed and the growth check are owed. PL_TAILREST,
 * 2026-11-12, had made the tail's pick real out of the whole purse, with the army later for it.)
 */
export const IDLE_BUILD = env("PL_IDLEBUILD") === "1";
export const IDLE_FLOOR = env("PL_IDLEFLOOR") !== "0";
/** A hero's price, kept out of the idle gold: the hires come after the towns' morning. */
export const HIRE_GOLD = 2500;
/** A special building dearer than this is not put up with idle gold (the Artifact Merchants at 10,000: nothing the computer uses). */
const IDLE_SPECIAL = 5000;
/** How lasting a building is, for idle gold: troops, then growth, income, better troops, spells, the rest (0: never). */
function lasting(o: AdvObject, id: number): number {
  const d = dwellingLevel(id);
  if (d) return d.upgraded ? 500 + d.level : 700 + d.level;
  if (id === B.CASTLE) return 650;
  if (id === B.CITADEL) return 640;
  if (id === B.FORT) return 630;
  if (id === B.CAPITOL) return 620;
  if (id === B.CITY_HALL) return 610;
  if (id === B.TOWN_HALL) return 600;
  if (id === B.HORDE_1 || id === B.HORDE_1_UPG || id === B.HORDE_2 || id === B.HORDE_2_UPG) return 590;
  if (id >= B.MAGE_GUILD_1 && id < B.TAVERN) return 400 - id;
  if (id === B.MARKETPLACE) return 300;
  if (id === B.BLACKSMITH) return 290;
  if (id === B.TAVERN) return 280;
  if (id === B.RESOURCE_SILO) return 270;
  if (id === B.SHIPYARD || id === B.GRAIL || id === B.VILLAGE_HALL) return 0;
  return TOWNS[o.subid].buildings[id] ? 200 : 0;
}
/** Whether the idle gold pays for `id` in this town, a hire to spare: outright, or its missing resources bought at the market (`plan`: economy.ts marketPlan for its cost); the plan's reserve stays as it is. */
export function idlePays(s: AdventureState, w: World, o: AdvObject, id: number, reserve: number[], hoard: number, plan: { trades: { from: number; to: number; lots: number }[]; gold: number } | undefined): boolean {
  const res = s.players[o.owner].resources;
  const cost = buildingCost(w, o, id);
  const why = cannotBuild(s, w, o, id);
  if (why !== null && why !== "Not enough resources.") return false;
  // (What the reserve keeps of each resource is not built with, nor sold.)
  if (cost.some((n, r) => r < 6 && n > 0 && Math.max(res[r], n) - n < reserve[r])) return false;
  if (why === null) return cost[6] <= hoard - HIRE_GOLD && res[6] - cost[6] >= reserve[6];
  if (!plan || res[6] - plan.gold > hoard - HIRE_GOLD || plan.gold < reserve[6]) return false;
  return !plan.trades.some((t) => t.from !== 6 && res[t.from] - t.lots * tradeRate(marketCount(s, o.owner), t.from, t.to).give < reserve[t.from]);
}
/** The buildings a town may put up with idle gold, the most lasting first (as itself, or as the next step toward a more lasting one): of all it can put up today, what the `hoard` pays for with a hire to spare. */
export function idleBuilds(s: AdventureState, w: World, o: AdvObject, reserve: number[], hoard: number): number[] {
  const res = s.players[o.owner].resources;
  const info = TOWNS[o.subid];
  // (What each building is the first step toward: a Mage Guild a dwelling asks for ranks just under the dwelling.)
  const toward = new Map<number, number>();
  for (const key of Object.keys(info.buildings)) {
    const t = Number(key);
    if (o.town!.built.includes(t) || !lasting(o, t) || (t === B.CAPITOL && oneCapitol(o.owner) && capitolElsewhere(s, o))) continue;
    const chain = chainTo(o, t);
    if (!chain?.length) continue;
    const rank = lasting(o, t) - (chain.length - 1);
    if (rank > (toward.get(chain[0]) ?? 0)) toward.set(chain[0], rank);
  }
  const out: [number, number][] = [];
  for (const [id, rank] of toward) {
    const cost = buildingCost(w, o, id);
    if (cost[6] > hoard - HIRE_GOLD || cost.some((n, r) => res[r] - n < reserve[r]) || cannotBuild(s, w, o, id) !== null) continue;
    if (!dwellingLevel(id) && lasting(o, id) === 200 && rank === 200 && cost[6] > IDLE_SPECIAL) continue;
    out.push([id, rank]);
  }
  return out.sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([id]) => id);
}
