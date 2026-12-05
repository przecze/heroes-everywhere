// The fresh AI's kingdom: what each town builds, what it buys and what the marketplace trades.
//
// One currency, gold. A building is worth the flow it adds to its town (the hall's gold, the silo's resources, the
// week's creatures as army worth, as much of them as the kingdom's gold can buy) for the days left of the planning
// horizon once it stands, plus what the owner measures the kingdom by (the Capitol, the upgraded 7th-level dwelling). Every
// building of the town is a goal; its chain is what it still needs (the base it upgrades, its requirements), its
// return the chain's worth over the chain's price. The best chain's next step is built (with the marketplace's help
// where that brings it today), and the rest of the gold buys troops, unless it would put the chain off.
import { TOWNS } from "../../townData.ts";
import { type AdventureState, type AdvObject, type ArmySlot, Obj } from "../types.ts";
import { BOAT_COST, allied, boatSpot, dailyIncome, mapHeroesOf } from "../rules.ts";
import { findPaths } from "../movement.ts";
import { sails } from "./unlock.ts";
import { walledIn } from "./island.ts";
import { priceOf } from "./fight.ts";
import { type World, visitTile } from "../world.ts";
import { FOE_TILES } from "./garrison.ts";
import { B, buildingCost, cannotBuild, dwellingId, garrisonHero, townIncome, townInfo, upperArmy, visitingHero, weeklyGrowth } from "../town.ts";
import { chainTo } from "../buildChain.ts";
export { chainTo };
import { marketCount, tradeRate } from "../market.ts";
import { RESERVE_GOLD, reserveGold } from "./reserve.ts"; import { needsHireGold } from "./hire.ts";
import { type Mind, act, env, grandOn, knows, note, seatOn } from "./mind.ts"; import { stranded, upgradeByWorth } from "../kingdom/strategy.ts"; import { leaderNear } from "./armies.ts";
import { raceOf } from "./race.ts";
import { power } from "../aiThreat.ts";
import { dangerOf, rivalsOf, townHolds } from "./danger.ts";
import { PARALLEL, type Purse, type Step, capitolElsewhere, forecast, forecastBase, growthPick, oneCapitol, priced } from "./forecast.ts";
import { HIRE_GOLD, IDLE_BUILD, IDLE_FLOOR, idleBuilds, idlePays } from "./idle.ts";
import { meetWeights } from "./meet.ts";
import { supplyOf } from "./supply.ts";
import { HOLD, holdTowns } from "./defend.ts";
import { townServices, upgradeAll } from "../aiTowns.ts";

/** Days the kingdom plans for: what a building brings after that doesn't count. */
const HORIZON = Number(env("FR_HORIZON") ?? 45);
/** Gold a point of army worth (aiValue) of the week's growth is counted at. */
const ARMY = Number(env("FR_ARMY") ?? 0.35);
/** Days of income the kingdom saves for the next step of its plan before troops get the gold. */
const SAVE_DAYS = Number(env("FR_SAVE") ?? 7);
/** The plan's steps whose resources the heroes go for (more: the Fort's wood fetched while the City Hall is saved for). */
const NEED_STEPS = Number(env("FR_NEEDSTEPS") ?? 3);
/** Gold's extra worth while the plan's next building lacks gold. */
const GOLD_PULL = Number(env("FR_GOLDPULL") ?? 0);
/** The same with a rival near (pressure 1): troops sooner (1v1 small maps 18-14 -> 20-11 against the current AI; 3 won 22-9 but put the Fort in the owner's first
 * Key to Victory game played again past day 18). */
const SAVE_DAYS_CONTESTED = Number(env("FR_SAVE2") ?? 4);

/** A resource's base worth in gold: the market's own reckoning with a few marketplaces. */
export const BASE_WORTH = [180, 400, 180, 400, 400, 400, 1];

/** A side with rivals still in the game: its army is what keeps it (and takes theirs). */
const ARMY_CONTESTED = Number(env("FR_ARMY2") ?? 1);
/** Gold's own worth (what it builds) beside the troops it buys, alone on the map and with rivals. */
const GOLD_SOLO = 1;
const GOLD_CONTESTED = Number(env("FR_GOLD2") ?? 0.35);
const TROOPS_FIRST = env("FR_TROOPS_FIRST") !== "0";
/** PL_TROOPSRACE=1: a town is threatened by the race's reading (race.ts), not the danger map's two days. */
const TROOPS_RACE = env("PL_TROOPSRACE") === "1";
export const contested = (s: AdventureState, player: number) => s.players.some((p) => p.alive && p.color !== player && p.controller !== "none" && (p.team === undefined || p.team !== s.players[player].team));
/** Days per tile of the map's width until rivals are expected (36 tiles: ~14 days, 72: ~29, 144: ~58). */
const CONTACT = Number(env("FR_CONTACT") ?? 0.4);

/**
 * How near the rivals are felt, 0 (alone: build) to 1 (in contact: troops). Once a rival hero or town has been seen,
 * 1; before, the share of the days the map's size gives until contact (the owner: "do they start rushing more if the map is
 * small or enemy contact is early? They should").
 */
export function pressure(s: AdventureState, w: World, player: number): number {
  if (!contested(s, player)) return 0;
  if (rivalsOf(s, player).length) return 1;
  if (s.objects.some((o) => o.town && !o.removed && o.owner >= 0 && o.owner !== player && !allied(s, o.owner, player) && knows(s, player, visitTile(w, o)))) return 1;
  return Math.min(1, s.day / (w.size * CONTACT));
}

/** A town's part of the kingdom's day: gold and resources, the army worth on offer and its price, its services. */
export interface Flow {
  gold: number;
  other: number;
  supply: number;
  price: number;
  services: number;
}

export function townFlow(s: AdventureState, w: World, o: AdvObject, worth: number[]): Flow {
  const t = o.town!;
  const info = townInfo(o)!;
  const income = townIncome(o);
  const f: Flow = { gold: income[6], other: income.reduce((a, n, r) => a + (r === 6 ? 0 : n * worth[r]), 0), supply: 0, price: 0, services: 0 };
  for (let l = 0; l < info.creatures.length; l++) {
    const g = weeklyGrowth(w, o, l, s);
    if (!g) continue;
    const up = info.creatures[l][1] !== undefined && t.built.includes(dwellingId(l, true));
    const c = w.creatures[info.creatures[l][up ? 1 : 0]];
    f.supply += (g * (c?.aiValue ?? 0)) / 7;
    f.price += (g * (c?.cost[6] ?? 0)) / 7;
  }
  const has = (id: number) => t.built.includes(id);
  if (has(B.MARKETPLACE)) f.services += 60;
  if (has(B.MAGE_GUILD_1)) f.services += 80;
  if (has(B.BLACKSMITH)) f.services += 30;
  if (has(B.TAVERN)) f.services += 60;
  if (has(B.FORT)) f.services += 40;
  return f;
}


/**
 * The kingdom's day in one number: gold (what it builds), the other resources, and the army it buys: the creatures on
 * offer as far as the gold pays for them (dwellings without the gold to buy are worth little; gold without dwellings to
 * spend it on buys nothing), the services. With rivals the army counts most; alone, what the gold builds.
 */
export function kingdomValue(p: number, f: Flow, extraGold: number, armyWorth?: number, extra?: number): number {
  const gold = f.gold + extraGold;
  const bought = f.price > 0 ? f.supply * Math.min(1, gold / f.price) : 0;
  // (The army's worth: FR_ARMY alone, more with rivals near, or what the guards it would open say (needs.ts).)
  const base = ARMY + (ARMY_CONTESTED - ARMY) * p;
  const a = Math.max(base, armyWorth ?? 0);
  const kingdom = (GOLD_SOLO + (GOLD_CONTESTED - GOLD_SOLO) * p) * gold + f.other + f.services;
  if (!BOUND || !extra || a <= base) return kingdom + a * bought;
  // The guards' prizes are worth so much once, to the first `extra` points of army, and the sooner the more: a
  // day's growth of `bought` brings them in extra / bought days, a prize over the horizon losing its worth evenly.
  // (Counted at the guards' price for every point grown over the horizon, a dwelling's troops were worth far more than
  // the prizes they bring: the owner's Key to Victory replayed with HotA's Pathfinding on grass, one guard more came in reach
  // on day 6, the price hit its cap, and two dwellings came before the City Hall, due by day 9, built on day 13.)
  const prize = (a - base) * extra;
  return kingdom + base * bought + (prize / HORIZON) * Math.max(0, 1 - extra / Math.max(1e-9, bought * HORIZON));
}
/** FR_ARMYBOUND=0: the guards' price counts for every point of army grown over the horizon (before 2026-11-05). */
const BOUND = env("FR_ARMYBOUND") !== "0";

/** The kingdom's flow: every town's, summed. */

/** What each resource is worth to the kingdom now: more when the plan is short of it and no mine brings it. */
export function resourceWorth(s: AdventureState, w: World, player: number, mind: Mind): number[] {
  const res = s.players[player].resources;
  const income = dailyIncome(s, w, player);
  const need = mind.need ?? [0, 0, 0, 0, 0, 0, 0];
  return BASE_WORTH.map((b, r) => {
    // Gold the plan waits for brings its building that much sooner (the owner: "gold from treasure; it should all be
    // connected goals"): worth more while the next building lacks it, the more the closer it is to the Capitol.
    if (r === 6) return mind.goldShort ? 1 + GOLD_PULL : 1;
    const short = need[r] - res[r] - income[r] * 7;
    return short > 0 ? b * (1.5 + Math.min(2, short / 10)) : res[r] > need[r] + 20 ? b * 0.5 : b;
  });
}

/** The gold a cost comes to. */
const goldOf = (cost: number[], worth: number[]) => cost.reduce((a, n, r) => a + n * worth[r], 0);

/** Days until the purse and the income pay for `cost` (Infinity when a resource never comes). */
export function daysToAfford(res: number[], income: number[], cost: number[]): number {
  let d = 0;
  for (let r = 0; r < 7; r++) {
    const short = cost[r] - res[r];
    if (short <= 0) continue;
    if (income[r] <= 0) return Infinity;
    d = Math.max(d, Math.ceil(short / income[r]));
  }
  return d;
}

interface Plan {
  town: AdvObject;
  chain: number[];
  cost: number[];
  score: number;
  /** Days until it stands. */
  days: number;
}

/** The kingdom's army in hand now (aiValue): the heroes' and the garrisons'. */
function armyNow(s: AdventureState, w: World, player: number): number {
  const val = (slots: readonly ({ creature: number; count: number } | null)[]) => slots.reduce((a, x) => a + (x ? x.count * (w.creatures[x.creature]?.aiValue ?? 0) : 0), 0);
  return mapHeroesOf(s, player).reduce((a, h) => a + val(h.army), 0) + s.objects.filter((o) => o.town && !o.removed && o.owner === player).reduce((a, o) => a + val(o.town!.garrison), 0);
}

/** The heroes' pickups a day so far (index.ts). */
const intakeOf = (mind: Mind) => (mind.intake && mind.intakeDays ? mind.intake.map((n) => n / mind.intakeDays!) : undefined);

/** Targets in the kept build order at most; rounds of improvement a morning. */
const ORDER_LEN = Number(env("PL_ORDER") ?? 6);
const ROUNDS = Number(env("PL_ROUNDS") ?? 8);

/** An order of targets (town id, building) as the steps that put them up, each chain's bases and requirements first. */
function expand(s: AdventureState, order: [number, number][]): Step[] | undefined {
  const have = new Map<number, Set<number>>();
  const steps: Step[] = [];
  // (One Capitol a kingdom, ONE_CAPITOL: an order with a Capitol where one can't be, or with two, is no order.)
  let capitol: number | undefined;
  for (const [town, b] of order) {
    const o = s.objects[town];
    if (!o?.town || o.removed) return undefined;
    if (b === B.CAPITOL && oneCapitol(o.owner)) {
      if (capitolElsewhere(s, o) || (capitol !== undefined && capitol !== town)) return undefined;
      capitol = town;
    }
    const h = have.get(town) ?? new Set(o.town.built);
    have.set(town, h);
    const chain = chainTo(o, b, h);
    if (!chain) return undefined;
    for (const x of chain) steps.push({ town, b: x });
  }
  return steps;
}

/**
 * The kingdom's build order (forecast.ts): kept from day to day in mind.order, and each morning improved by trying
 * every building of every town at the front, in the next places and at the end, taking one out, and swapping two
 * neighbours; the order whose army weighed over the battle days (meet.ts) is largest is kept (troops only included:
 * an empty order). The first target's chain is the plan; its resources go into mind.need.
 */
export function plan(s: AdventureState, w: World, player: number, mind: Mind): Plan | undefined {
  const towns = s.objects.filter((o) => o.town && !o.removed && o.owner === player && townInfo(o));
  if (!towns.length) return undefined;
  const weights = meetWeights(s, w, player);
  const army0 = armyNow(s, w, player);
  const base = forecastBase(s, w, player, supplyOf(s, w, player, mind.main));
  const worthOf = (order: [number, number][], first = false) => {
    const steps = expand(s, order);
    return steps ? forecast(s, w, player, steps, weights, army0, undefined, undefined, undefined, first, undefined, undefined, base).worth : -Infinity;
  };
  // Yesterday's order, its built and lost targets taken out.
  let order = (mind.order ?? []).filter(([t, b]) => s.objects[t]?.owner === player && !s.objects[t].removed && !s.objects[t].town?.built.includes(b));
  // (And the Capitols that can't be: another town has ours, or an earlier place of the order has it. ONE_CAPITOL.)
  if (oneCapitol(player)) {
    const first = order.find(([, b]) => b === B.CAPITOL)?.[0];
    order = order.filter(([t, b]) => b !== B.CAPITOL || (t === first && !capitolElsewhere(s, s.objects[t])));
  }
  if (!expand(s, order)) order = [];
  // (The search weighs every order troops first, the found one both ways at the end: the plan engine's turn was twice
  // the New AI's with every order weighed both ways. 192 small 1v1 vs fresh, 2026-11-06: both ways 102-49, troops
  // first 102-48 in 56 s against 69 s, saving first 89-51. PL_SEARCH=both: both ways.)
  const first = BUY_FIRST && (env("PL_SEARCH") === "both" ? worthOf(order, true) > worthOf(order) : true);
  let best = worthOf(order, first);
  const targets: [number, number][] = [];
  for (const o of towns) for (const key of Object.keys(TOWNS[o.subid].buildings)) {
    const id = Number(key);
    if (priced(id) && !o.town!.built.includes(id) && chainTo(o, id)?.length) targets.push([o.id, id]);
  }
  for (let round = 0; round < ROUNDS; round++) {
    let found: [number, number][] | undefined;
    const tryOrder = (x: [number, number][]) => { const v = worthOf(x, first); if (v > best) [best, found] = [v, x]; return v; };
    let dropSlot = order.length - 1, dropBest = -Infinity;
    for (let k = 0; k < order.length; k++) { const v = tryOrder([...order.slice(0, k), ...order.slice(k + 1)]); if (v > dropBest) [dropBest, dropSlot] = [v, k]; }
    for (const t of targets) {
      if (order.some(([a, b]) => a === t[0] && b === t[1])) continue;
      if (order.length < ORDER_LEN) for (const at of new Set([0, 1, 2, order.length].filter((k) => k <= order.length))) tryOrder([...order.slice(0, at), t, ...order.slice(at)]);
      else if (dropSlot >= 0) {
        const rest = [...order.slice(0, dropSlot), ...order.slice(dropSlot + 1)];
        tryOrder([t, ...rest]);
        if (dropSlot > 0) tryOrder([...order.slice(0, dropSlot), t, ...order.slice(dropSlot + 1)]);
      }
    }
    for (let k = 0; k + 1 < order.length; k++) tryOrder([...order.slice(0, k), order[k + 1], order[k], ...order.slice(k + 2)]);
    if (!found) break;
    order = found;
  }
  mind.order = order;
  mind.forecast = best;
  mind.buyFirst = BUY_FIRST && order.length > 0 && worthOf(order, true) > worthOf(order);
  best = Math.max(best, worthOf(order, mind.buyFirst));
  if (env("PL_DEBUG")) note(s, player, `  window ${weights.from}+${weights.w.length} intake ${(intakeOf(mind) ?? []).map(Math.round).join("/")} order ${order.map(([t, b]) => `${t}:${TOWNS[s.objects[t].subid].buildings[b]?.key ?? b}`).join(" > ")} worth ${best.toFixed(2)} rival ${(weights.rival ?? []).filter((_, d) => d % 7 === 0).map(Math.round).join("/")} ours ${armyNow(s, w, player)}`);
  if (!order.length) return undefined;
  const o = s.objects[order[0][0]];
  const chain = chainTo(o, order[0][1])!;
  const cost = [0, 0, 0, 0, 0, 0, 0];
  for (const b of chain) buildingCost(w, o, b).forEach((n, r) => (cost[r] += n));
  return { town: o, chain, cost, score: best, days: 0 };
}

/** PL_ORDERSTEPS=0: each morning only the order's first step is built (as before 2026-11-12). */
const ORDER_STEPS = env("PL_ORDERSTEPS") !== "0";

/** PL_BUYFIRST=0: the forecast always saves for the next step before troops (before 2026-11-06). */
const BUY_FIRST = env("PL_BUYFIRST") !== "0";

/** The plan's next step is kept back in full (the forecast weighed the plan that way); PL_RESERVE=0: the New AI's saving days. */
const FORECAST_RESERVE = env("PL_RESERVE") !== "0";

/** The kingdom's morning: build, trade for the building, buy troops with what's left. */
export function runTowns(s: AdventureState, w: World, player: number, mind: Mind) {
  mind.saving = 0;
  const towns = s.objects.filter((o) => o.town && !o.removed && o.owner === player && townInfo(o));
  // With rivals in the game the week's troops come first (an army a week late is a town lost), the buildings after.
  // (Else only on the week's first day, when the dwellings refill: bought a few a day as the gold came in, the troops
  // took every coin and the halls never came, the City Hall on day 40 against the classic AI's day 20.)
  // Rivals in sight (or remembered): every day, the army first (the owner: rush more when contact comes early).
  // (Seen is not threatened: the owner's 2026-11-02 Key to Victory game, the New AI saw his scout, bought troops every day
  // with every coin and never built a Fort. Daily only when a rival could take a town of ours within two days.)
  // (PL_HOLD: each threatened town's buildings and recruits as its defence prices them, before the plan's gold.)
  if (HOLD) holdTowns(s, w, player, resourceWorth(s, w, player, mind));
  const dz = dangerOf(s, w, player);
  // (Not the race's four days (PL_TROOPSRACE=1): tried 2026-11-06 night on Darwin's Prize, six games, 0 wins against
  // 3 with the two-day reach; every coin went to troops that sat in garrisons, and the towns of 30,000 that fell to
  // 400,000 with 16,000 unbought were right not to buy.)
  const threatened = TROOPS_RACE
    ? towns.some((o) => (raceOf(s, w, player).at.get(o.id) ?? []).some((x) => power(w, x.hero) > townHolds(s, w, o)))
    : towns.some((o) => (dz.two.get(visitTile(w, o)) ?? 0) > townHolds(s, w, o));
  // (The week's troops otherwise come after the plan's step, its gold kept back: Capitol on day 28 against the owner's 14.)
  const pressed = pressure(s, w, player) >= 1 && threatened;
  if (TROOPS_FIRST && pressed) for (const o of towns) recruit(s, w, player, o, [0, 0, 0, 0, 0, 0, 0]);
  const p = plan(s, w, player, mind);
  // What the plan still asks for (the next three steps' worth): the heroes value these resources more.
  const need = [0, 0, 0, 0, 0, 0, 0];
  if (p) for (const b of p.chain.slice(0, NEED_STEPS)) buildingCost(w, p.town, b).forEach((n, r) => (need[r] += n));
  mind.need = need;
  // (The plan's goal by name: the reason the heroes give for the resources they fetch.)
  mind.planFor = p ? (TOWNS[p.town.subid].buildings[p.chain.at(-1)!]?.key ?? String(p.chain.at(-1))) : undefined;
  let reserve = [0, 0, 0, 0, 0, 0, 0];
  mind.goldShort = 0;
  // (The order's steps as the forecast builds them, forecast.ts: each next step goes up when the purse and the market
  // pay for it, one a town a day, until one can't be paid: that one is saved for. Before, only the first chain's first
  // step, and the other towns put up what paid at once on its own (cheapest): a Tavern for a Town Hall, a Mage Guild
  // for a dwelling never came. Shadow Valleys seed 4 at Hard, 2026-11-12: Red, days 31-45, gold 50,000 -> 170,000,
  // 12 buildings in 56 town-days; its Tower towns 275 and 282 stood at 10 and 7 buildings on day 43, a Town Hall
  // at 2,500 unbuilt, three marketplaces selling ore at 833. PL_ORDERSTEPS=0: the first step only.)
  // (An island walked out: the Shipyard is the way on, before the order's next step. island.ts.)
  let yardFirst = false;
  if (SHIPYARDS && !s.objects.some((x) => !x.removed && x.owner === player && (x.type === Obj.SHIPYARD || x.town?.built.includes(B.SHIPYARD)))) {
    const o = towns.find((x) => !x.town!.builtToday && boatSpot(s, w, x) >= 0 && [null, "Not enough resources."].includes(cannotBuild(s, w, x, B.SHIPYARD)));
    if (o && walledIn(s, w, player)) {
      const cost = buildingCost(w, o, B.SHIPYARD);
      if (cannotBuild(s, w, o, B.SHIPYARD) !== null) tradeFor(s, w, player, cost, need);
      if (cannotBuild(s, w, o, B.SHIPYARD) === null) {
        act(s, w, player, { type: "build", town: o.id, building: B.SHIPYARD });
        note(s, player, `builds a Shipyard: its land is walked out, the sea is the way on`);
      } else {
        // (Saved for only when a week's income pays it: a seat the map gives no income builds on. [HotA] Ice Assault, Tan.)
        if (daysToAfford(s.players[player].resources, dailyIncome(s, w, player), cost) <= 7) {
          [reserve, yardFirst] = [cost, true];
          mind.saving = reserve[6];
          note(s, player, `saves for a Shipyard: its land is walked out`);
        }
      }
    }
  }
  // (Or troops stand where no walk joins them with the main army: the Shipyard there is their way to it, strategy.ts stranded.)
  for (const x of grandOn(player) && SHIPYARDS ? stranded(s, w, player) : []) {
    const cost = buildingCost(w, x.town, B.SHIPYARD).map((n, r) => n + BOAT_COST[r]);
    if (x.town.town!.builtToday || x.town.town!.built.includes(B.SHIPYARD) || boatSpot(s, w, x.town) < 0 || x.worth <= goldOf(cost, resourceWorth(s, w, player, mind))) continue;
    if (cannotBuild(s, w, x.town, B.SHIPYARD) === "Not enough resources.") tradeFor(s, w, player, cost, need);
    if (cannotBuild(s, w, x.town, B.SHIPYARD) === null && act(s, w, player, { type: "build", town: x.town.id, building: B.SHIPYARD })) note(s, player, `builds a Shipyard at ${x.town.name ?? x.town.id}: ${Math.round(x.troops)} of troops there cannot come to the main army`);
  }
  const queue: [AdvObject, number, number][] = p ? p.chain.map((b) => [p.town, b, p.chain.at(-1)!]) : [];
  if (p && ORDER_STEPS) for (const x of (expand(s, mind.order ?? []) ?? []).slice(p.chain.length)) queue.push([s.objects[x.town], x.b, x.b]);
  // (PARALLEL, forecast.ts: a step waiting for its town's next morning doesn't hold up the towns after it; `held` is
  // what the waiting steps cost, left in the purse by the steps that go up meanwhile.)
  const parallel = seatOn(PARALLEL, player, "PARALLEL");
  let held: number[] | undefined;
  for (let k = 0; p && !yardFirst && k < queue.length; k++) {
    const [town, step, toward] = queue[k];
    const why = cannotBuild(s, w, town, step);
    if (town.town!.built.includes(step) || (why !== null && why !== "Not enough resources.")) {
      if (town.town!.builtToday && !town.town!.built.includes(step)) {
        if (!parallel) break;
        const cost = buildingCost(w, town, step);
        held = (held ?? [0, 0, 0, 0, 0, 0, 0]).map((n, r) => n + cost[r]);
      }
      continue;
    }
    if (held) {
      // (Beside a waiting step: outright only, the waiting steps' cost left in the purse; else the day's building ends.)
      const cost = buildingCost(w, town, step);
      const res = s.players[player].resources;
      if (why !== null || cost.some((n, r) => res[r] - n < held![r]) || !act(s, w, player, { type: "build", town: town.id, building: step })) break;
      note(s, player, `builds ${TOWNS[town.subid].buildings[step]?.name ?? TOWNS[town.subid].buildings[step]?.key ?? step} toward ${toward}, beside a step that waits for its town's morning`);
      continue;
    }
    {
      const cost = buildingCost(w, town, step);
      if (cannotBuild(s, w, town, step) !== null) tradeFor(s, w, player, cost, need);
      if (cannotBuild(s, w, town, step) === null) {
        act(s, w, player, { type: "build", town: town.id, building: step });
        note(s, player, `builds ${TOWNS[town.subid].buildings[step]?.name ?? TOWNS[town.subid].buildings[step]?.key ?? step} toward ${toward} (${p.score.toFixed(1)})`);
        if (!ORDER_STEPS) break;
      } else {
        const res = s.players[player].resources;
        mind.goldShort = Math.max(0, cost[6] - res[6]);
        const income = dailyIncome(s, w, player);
        const save = SAVE_DAYS + (SAVE_DAYS_CONTESTED - SAVE_DAYS) * pressure(s, w, player);
        if ((FORECAST_RESERVE && !mind.buyFirst) || (!FORECAST_RESERVE && daysToAfford(res, income, cost) <= save)) reserve = cost;
        // (The heroes hired today wait too: a 2,500 hire put the City Hall off by three days in the owner's game.)
        mind.saving = reserve[6];
        note(s, player, `saves for ${TOWNS[town.subid].buildings[step]?.key ?? step}`);
        if (env("FR_DEBUG")) note(s, player, `  ${cannotBuild(s, w, town, step)} cost ${cost.join("/")} have ${res.join("/")} markets ${marketCount(s, player)}`);
        break;
      }
    }
  }
  // (No hero on the map: the next 2,500 is a hero's, before any building or recruit; the morning hires it. Darwin's
  // Prize, seed 2, 2026-11-06: Red lost its only hero on day 44 and bought troops with every coin for a month, its
  // gold at 1,000 each morning, no one to lead them.)
  if (!mapHeroesOf(s, player).length) {
    reserve = [...reserve];
    reserve[6] = Math.max(reserve[6], 2500);
    mind.saving = Math.max(mind.saving ?? 0, 2500);
  }
  // (A hero is on its way to a shipyard for a boat (heroes.ts): the boat's price waits for it. [HotA] Strait of Storms
  // seed 1, 2026-11-08 and 11-21: the towns spent every coin each morning and the wood went into buildings, so no boat
  // was ever paid for at the yard the main army stood beside.)
  if (mind.boatDay !== undefined && s.day - mind.boatDay <= BOAT_HOLD) {
    reserve = reserve.map((n, r) => n + BOAT_COST[r]);
    mind.saving = Math.max(mind.saving ?? 0, reserve[6]);
  }
  // (The gold the market takes for what the reserve lacks is kept back too: reserve.ts.)
  if (seatOn(RESERVE_GOLD, player, "RESERVEGOLD")) mind.saving = Math.max(mind.saving ?? 0, (reserve = [...reserve.slice(0, 6), reserveGold(s, player, reserve)])[6]);
  // The other towns build what pays best of what they can afford, keeping the plan's reserve.
  for (const o of towns) {
    if (o.town!.builtToday) continue;
    if (SHIPYARDS && shipyardPays(s, w, player, o, mind, reserve)) {
      act(s, w, player, { type: "build", town: o.id, building: B.SHIPYARD });
      note(s, player, `builds a Shipyard: the sea opens more than it costs`);
      continue;
    }
    const q = cheapest(s, w, player, o, mind, reserve, p ? p.cost[6] : 0);
    if (q !== undefined) act(s, w, player, { type: "build", town: o.id, building: q });
  }
  // A town a rival can take tomorrow spends everything on troops first.
  const d = dangerOf(s, w, player);
  const endangered = (o: AdvObject) => (d.one.get(visitTile(w, o)) ?? 0) > townHolds(s, w, o);
  for (const o of towns.filter(endangered)) {
    if (env("FR_DEBUG")) note(s, player, `  town ${o.id} endangered: ${Math.round(d.one.get(visitTile(w, o)) ?? 0)} by ${d.by.get(visitTile(w, o))?.name ?? "-"} against ${Math.round(townHolds(s, w, o))}: troops first`);
    recruit(s, w, player, o, [0, 0, 0, 0, 0, 0, 0]);
  }
  // (A town left bare with a rival hero remembered near it, however small: a creature to stand in the gate, so that no
  // scout walks in. Darwin's Prize, seed 3, 2026-11-06: Orange's town fell to a hero leading 96 while its main army of
  // 9,000 searched for a rival; towns taken by 84, 647 and 1,368 on other seeds. The owner: no leaving towns empty.)
  for (const o of towns) {
    if (townHolds(s, w, o) > 0 || !Object.values(mind.foes ?? {}).some((m) => m.z === o.z && Math.max(Math.abs(m.x - o.x), Math.abs(m.y - o.y)) <= FOE_TILES)) continue;
    const t = o.town!;
    for (let l = 0; l < TOWNS[o.subid].creatures.length; l++) {
      if (!t.available[l] || !t.built.includes(dwellingId(l))) continue;
      const c = w.creatures[TOWNS[o.subid].creatures[l][0]];
      if (!c || c.cost.some((n, r) => n > s.players[player].resources[r])) continue;
      if (act(s, w, player, { type: "recruit", town: o.id, level: l, upgraded: false, count: 1 })) note(s, player, `town ${o.id}: one ${c.name} to stand in the gate`);
      break;
    }
  }
  // Keep 2,500g from post-building spending when `hire` still needs a hero (primary buildings and emergency defense already ran).
  const hireKeep = needsHireGold(s, w, player, mind);
  if (hireKeep > 0 && s.players[player].resources[6] >= reserve[6] + hireKeep) reserve = [...reserve.slice(0, 6), reserve[6] + hireKeep];
  for (const o of towns) recruit(s, w, player, o, reserve, USEFUL && !d.two.has(visitTile(w, o)) ? mind : undefined);
  // (Gold nothing else asks for goes into a building in each town that put up none today: IDLE_BUILD.)
  if (seatOn(IDLE_BUILD, player, "IDLEBUILD")) {
    const name = (o: AdvObject, b: number) => TOWNS[o.subid].buildings[b]?.name ?? TOWNS[o.subid].buildings[b]?.key ?? b;
    const idle = () => Math.min(hoardOf(s, w, player, towns, mind, reserve), IDLE_FLOOR ? purseFloor(s, w, player, mind) : Infinity);
    // First the growth the forecast itself takes each town to put up next, its resources from the market where the
    // purse lacks them. A town whose pick the idle gold doesn't pay for yet is saving for it: that gold is asked for.
    let waits = 0;
    const rest: AdvObject[] = [];
    for (const o of towns) {
      if (o.town!.builtToday) continue;
      const pick = growthPick(s, w, o, marketCount(s, player));
      if (pick !== undefined) {
        const cost = buildingCost(w, o, pick);
        if (idlePays(s, w, o, pick, reserve, idle(), marketPlan(s, player, cost, mind.need))) {
          if (cannotBuild(s, w, o, pick) !== null) tradeFor(s, w, player, cost, mind.need);
          if (cannotBuild(s, w, o, pick) === null && act(s, w, player, { type: "build", town: o.id, building: pick })) {
            note(s, player, `town ${o.id}: builds ${name(o, pick)} with gold nothing else asks for`);
            continue;
          }
        }
        waits += cost[6];
      }
      rest.push(o);
    }
    // Then, with what is left, whatever lasts.
    for (const o of rest) {
      const hoard = idle() - waits;
      if (hoard <= HIRE_GOLD) break;
      const b = idleBuilds(s, w, o, reserve, hoard)[0];
      if (b !== undefined && act(s, w, player, { type: "build", town: o.id, building: b })) note(s, player, `town ${o.id}: builds ${name(o, b)} with gold nothing else asks for`);
    }
  }
  // (Gold kept beyond the reserve and next week's fighting troops (less the week's income) buys the troops left on
  // offer, garrisons too: it buys nothing later that the week's income couldn't. Golems Aplenty seed 8, 2026-11-07: Green sat on 178,000 by day 58, every
  // building up, its main army's seven stacks full, and 14 Orcs, 39 Goblins, 8 Medusas and 35 Troglodytes unbought in
  // its three towns each morning while a rival's 144,000 stood against its 96,000. PL_HOARD=0: off.)
  if (HOARD) {
    const purse = s.players[player].resources[6];
    const hoard = hoardOf(s, w, player, towns, mind, reserve);
    if (hoard > 0) {
      if (env("FR_DEBUG")) note(s, player, `  hoard ${Math.round(hoard)} beyond the reserve and next week's troops: buys the rest`);
      const keep = reserve.map((n, r) => (r === 6 ? purse - hoard : n));
      for (const o of towns) if (!(seatOn(BUY_NEAR > 0, player, "BUYNEAR") && !d.two.has(visitTile(w, o)) && !leaderNear(s, w, player, o, BUY_NEAR))) recruit(s, w, player, o, keep); // (PL_BUYNEAR, below)
    }
  }
  // (PL_TRADEBUILD: the gold still idle after the day's troops and next week's, a town that built nothing today buys at the
  // market what its best building lacks: tradedBuild.)
  if (TRADE_BUILD)
    for (const o of towns) {
      if (o.town!.builtToday) continue;
      const t = tradedBuild(s, w, player, o, mind, reserve, hoardOf(s, w, player, towns, mind, reserve));
      if (t === undefined || !tradeFor(s, w, player, buildingCost(w, o, t), mind.need) || cannotBuild(s, w, o, t) !== null) continue;
      act(s, w, player, { type: "build", town: o.id, building: t });
      note(s, player, `town ${o.id}: builds ${TOWNS[o.subid].buildings[t]?.key ?? t}, its resources bought with gold beyond the reserve and next week's troops`);
    }
  const res = s.players[player].resources;
  const kept = reserve.map((n, r) => Math.max(0, Math.min(n, res[r])));
  kept.forEach((n, r) => (res[r] -= n));
  try {
    for (const o of towns) townServices(s, w, player, o);
    if (UPGRADE && (!UPGRADE_ONLY || UPGRADE_ONLY.includes(player))) for (const o of towns) upgradeStacks(s, w, player, o);
  } finally {
    kept.forEach((n, r) => (res[r] += n));
  }
}

/**
 * PL_UPGRADE=0 old. (One seat upgrading against rivals that do not, 24 games, sim-data jobs/RP60: hero battles 121 won
 * and 79 lost against 91 and 90, places better in 5 games and worse in 1. With every seat upgrading, 16 pairs, RP56,
 * 6 games ended against 10: every kingdom is stronger and holds out longer.) The stacks standing in a town (the hero's at the gate, the garrison's) are upgraded where
 * its upgraded dwelling stands, the best creatures first, with the gold beyond the reserve; like stacks then join.
 * (Before 2026-11-13 the plan engine never upgraded a stack: troops bought before the upgraded dwelling stood, or in a
 * town without it, stayed as they were. Shadow Valleys seed 2, day 57: Red, five Tower towns, held Gremlins beside
 * Master Gremlins, Stone beside Obsidian Gargoyles, Stone beside Iron Golems and Nagas beside Naga Queens, eight kinds
 * for seven slots; its main hero led 96,000 in four stacks, two other heroes 83,000 and 51,000 in six and seven.)
 */
const UPGRADE = env("PL_UPGRADE") !== "0";
/** PL_UPGRADEONLY=0,2: only these colours upgrade (a test's switch: what the change is worth to the seat that has it, the
 * others playing as before. With every seat upgrading, sim-data jobs/RP56, the rivals hold out longer and fewer games end.) */
const UPGRADE_ONLY = env("PL_UPGRADEONLY")?.split(",").map(Number);
function upgradeStacks(s: AdventureState, w: World, player: number, o: AdvObject) {
  if (grandOn(player)) upgradeByWorth(s, w, player, o, (a) => act(s, w, player, a)); // (the most worth for its price first: kingdom/strategy.ts)
  else upgradeAll(s, w, player, o);
  for (const who of ["hero", "garrison"] as const) {
    const army = who === "hero" ? visitingHero(s, w, o)?.army : upperArmy(s, o);
    if (!army || (who === "hero" && visitingHero(s, w, o)?.owner !== player)) continue;
    for (let i = 0; i < army.length; i++)
      for (let j = i + 1; j < army.length; j++)
        if (army[i] && army[j] && army[i]!.creature === army[j]!.creature) act(s, w, player, { type: "moveStack", town: o.id, from: { who, slot: j }, to: { who, slot: i } });
  }
}

/**
 * FR_USEFUL (on by default; 0: off): would `count` of `creature` bought in town `o` reach a fighting army, the main hero's
 * best seven stacks of its own and this town's garrison? (Province, seed 2, 2026-11-04: Tan held three towns of other
 * factions and bought their every creature for 60 days; none could join its main hero's seven full slots, which stood at
 * 189k while Blue's grew from 144k to 241k out of one town and beat it.)
 */
const USEFUL = env("FR_USEFUL") !== "0";
/** PL_HOARD=0: gold beyond the reserve and a week's income stays in the purse rather than buy the troops left. */
const HOARD = env("PL_HOARD") !== "0";
/**
 * PL_BUYNEAR=d (off): nor where no leader of ours (the main hero, PL_ARMIES's others) stands within d days of walking:
 * unbought creatures wait in their dwelling, and the gold buys at the front. Viking seed 1 from day 62, day 115
 * (2026-11-28): Spain's four home towns in Iberia held 400k bought a day at a time, four days from its two armies in
 * Germany (398k, 364k), and no hero carried them.
 */
const BUY_NEAR = Number(env("PL_BUYNEAR") ?? 0);
function fights(s: AdventureState, w: World, player: number, o: AdvObject, mind: Mind, creature: number, count: number): boolean {
  const main = mapHeroesOf(s, player).find((h) => h.id === mind.main);
  if (!main) return true;
  if (seatOn(BUY_NEAR > 0, player, "BUYNEAR") && !leaderNear(s, w, player, o, BUY_NEAR)) return false;
  const by = new Map<number, number>();
  for (const x of main.army) if (x && x.count > 0) by.set(x.creature, (by.get(x.creature) ?? 0) + x.count);
  for (const t of s.objects) if (t.town && !t.removed && t.owner === player) for (const x of upperArmy(s, t)) if (x && x.count > 0) by.set(x.creature, (by.get(x.creature) ?? 0) + x.count);
  const info = TOWNS[o.subid];
  const lvl = info?.creatures.findIndex(([base, up]) => base === creature || up === creature) ?? -1;
  const proj = lvl >= 0 ? s.objects.filter((t) => t.town && !t.removed && t.owner === player && t.subid === o.subid && t.town.built.includes(dwellingId(lvl))).reduce((a, t) => a + 3 * weeklyGrowth(w, t, lvl, s), 0) : 0;
  by.set(creature, (by.get(creature) ?? 0) + count + proj);
  const worth = (c: number) => (by.get(c) ?? 0) * priceOf(w, c);
  return [...by.keys()].sort((a, b) => worth(b) - worth(a)).slice(0, 7).includes(creature);
}

/**
 * A Shipyard in a town by the sea when what a boat there opens (unlock.ts sails, for the strongest hero) is worth more
 * than the Shipyard and a boat, no shipyard of ours stands yet, and it leaves the plan's reserve (FR_SHIPYARDS=0: never).
 */
const SHIPYARDS = env("FR_SHIPYARDS") !== "0";
/** Days the boat's price is kept back after a hero last set out for a shipyard. */
const BOAT_HOLD = 2;
function shipyardPays(s: AdventureState, w: World, player: number, o: AdvObject, mind: Mind, reserve: number[]): boolean {
  if (cannotBuild(s, w, o, B.SHIPYARD) !== null) return false;
  if (s.objects.some((x) => !x.removed && x.owner === player && (x.type === Obj.SHIPYARD || x.town?.built.includes(B.SHIPYARD)))) return false;
  const res = s.players[player].resources;
  const cost = buildingCost(w, o, B.SHIPYARD);
  if (cost.some((n, r) => res[r] - n < reserve[r])) return false;
  const h = mapHeroesOf(s, player).sort((a, b) => b.level - a.level)[0];
  const spot = boatSpot(s, w, o);
  if (!h || h.boat !== undefined || spot < 0) return false;
  const worth = resourceWorth(s, w, player, mind);
  const opened = sails(s, w, h, findPaths(w, s, h), spot);
  if (env("FR_DEBUG")) note(s, player, `  a Shipyard at ${o.name ?? o.id}: the sea opens ${Math.round(opened)}, costs ${Math.round(goldOf(cost, worth))}`);
  return opened - 1500 > goldOf(cost, worth) + 1000;
}

/** A building this town can put up today without touching the reserve, the best return first. */
/** FR_IDLE: spare gold beyond which the other towns' bar for a building falls (0: always twice its price). */
/** Gold beyond the plan's reserve and next week's troops that fight (less the week's income to come): it buys nothing later
 * that the week's income couldn't (PL_HOARD, loop 27). */
function hoardOf(s: AdventureState, w: World, player: number, towns: AdvObject[], mind: Mind, reserve: number[]): number {
  let week = 0;
  for (const o of towns) {
    const info = TOWNS[o.subid];
    for (let l = 0; l < info.creatures.length; l++) {
      if (!o.town!.built.includes(dwellingId(l))) continue;
      const up = info.creatures[l][1] !== undefined && o.town!.built.includes(dwellingId(l, true));
      const c = w.creatures[up ? info.creatures[l][1]! : info.creatures[l][0]];
      const n = weeklyGrowth(w, o, l, s);
      if (c && n > 0 && (!USEFUL || fights(s, w, player, o, mind, c.id, n))) week += n * c.cost[6];
    }
  }
  return s.players[player].resources[6] - reserve[6] - Math.max(0, week - 7 * dailyIncome(s, w, player)[6]);
}

/** PL_TRADEBUILD=1: a town that builds nothing it can afford buys the resources its best building lacks at the market.
 * Off: Shadow Valleys seeds 1-4 at Hard, 2026-11-08, wins 2 -> 0 (before or after the day's troops), players out 12 -> 8-9. */
const TRADE_BUILD = env("PL_TRADEBUILD") === "1";

/**
 * The building a town would put up if the market sold it the resources it lacks, paid with gold beyond the plan's reserve
 * and next week's troops (`surplus`, hoardOf): the one that adds most to the forecast, as `cheapest` picks. Shadow Valleys
 * seed 1 at Hard, 2026-11-08: Red held five towns and 124,000 gold on day 40, 328,000 on day 64, every creature on offer
 * bought, one or two buildings a day put up; the other towns' buildings wanted wood, ore and crystal it had none of.
 */
function tradedBuild(s: AdventureState, w: World, player: number, o: AdvObject, mind: Mind, reserve: number[], surplus: number): number | undefined {
  if (surplus <= 0 || !marketCount(s, player)) return undefined;
  const weights = meetWeights(s, w, player);
  const army0 = armyNow(s, w, player);
  const steps = expand(s, mind.order ?? []) ?? [];
  const base = forecastBase(s, w, player, supplyOf(s, w, player, mind.main));
  let bestWorth = forecast(s, w, player, steps, weights, army0, undefined, undefined, undefined, mind.buyFirst, o.id, undefined, base).worth;
  const res = s.players[player].resources;
  let best: number | undefined;
  for (const key of Object.keys(TOWNS[o.subid].buildings)) {
    const id = Number(key);
    if (id === B.SHIPYARD || cannotBuild(s, w, o, id) !== "Not enough resources.") continue;
    const cost = buildingCost(w, o, id);
    const plan = marketPlan(s, player, cost, mind.need);
    if (!plan || res[6] - plan.gold > Math.min(surplus, res[6] - reserve[6]) || plan.trades.some((t) => t.from !== 6 && res[t.from] - t.lots * tradeRate(marketCount(s, player), t.from, t.to).give < reserve[t.from])) continue;
    const f = forecast(s, w, player, steps, weights, army0, { town: o.id, b: id }, undefined, undefined, mind.buyFirst, undefined, undefined, base).worth;
    if (f > bestWorth) [best, bestWorth] = [id, f];
  }
  return best;
}

/**
 * The gold the plan itself leaves untouched for two weeks (IDLE_FLOOR): the lowest the purse stands at on any evening
 * of them as the forecast plays the kingdom, the order's steps and every troop on offer paid for on their days, the
 * forecast's tail of further buildings left out.
 */
function purseFloor(s: AdventureState, w: World, player: number, mind: Mind): number {
  const purse: Purse = { days: 14, floor: Infinity };
  forecast(s, w, player, expand(s, mind.order ?? []) ?? [], meetWeights(s, w, player), armyNow(s, w, player), undefined, undefined, supplyOf(s, w, player, mind.main), mind.buyFirst, undefined, purse);
  return purse.floor;
}

function cheapest(s: AdventureState, w: World, player: number, o: AdvObject, mind: Mind, reserve: number[], _planGold: number): number | undefined {
  const weights = meetWeights(s, w, player);
  const army0 = armyNow(s, w, player);
  const steps = expand(s, mind.order ?? []) ?? [];
  const fBase = forecastBase(s, w, player, supplyOf(s, w, player, mind.main));
  const base = forecast(s, w, player, steps, weights, army0, undefined, undefined, undefined, mind.buyFirst, o.id, undefined, fBase).worth;
  let bestWorth = base;
  const res = s.players[player].resources;
  let best: number | undefined;
  for (const key of Object.keys(TOWNS[o.subid].buildings)) {
    const id = Number(key);
    if (id === B.SHIPYARD || cannotBuild(s, w, o, id) !== null) continue;
    const cost = buildingCost(w, o, id);
    if (cost.some((n, r) => res[r] - n < reserve[r])) continue;
    const f = forecast(s, w, player, steps, weights, army0, { town: o.id, b: id }, undefined, undefined, mind.buyFirst, undefined, undefined, fBase).worth;
    if (env("FR_DEBUG") === "3") note(s, player, `    town ${o.id} could build ${TOWNS[o.subid].buildings[id]?.key ?? id}: forecast ${f - base >= 0 ? "+" : ""}${(f - base).toExponential(2)} (base ${base.toFixed(4)})`);
    if (f > bestWorth) [best, bestWorth] = [id, f];
  }
  return best;
}

/** Buys the resources a cost is short of: from those the plan doesn't need first, then with gold. */
export function tradeFor(s: AdventureState, w: World, player: number, cost: number[], need: number[] = []): boolean {
  const trades = marketTrades(s, player, cost, need);
  if (!trades) return false;
  for (const t of trades) act(s, w, player, { type: "trade", ...t });
  return true;
}

interface Trade {
  from: number;
  to: number;
  lots: number;
}

/** The purse after these trades (a copy). */

/** The trades that bring a cost within the purse (tradeFor), or undefined when the market can't (or none is needed). */
function marketTrades(s: AdventureState, player: number, cost: number[], need: number[] = []): Trade[] | undefined {
  return marketPlan(s, player, cost, need)?.trades;
}

/** The trades that bring a cost within the purse and the gold left after them and the cost (marketTrades). */
export function marketPlan(s: AdventureState, player: number, cost: number[], need: number[] = []): { trades: Trade[]; gold: number } | undefined {
  const markets = marketCount(s, player);
  if (!markets) return undefined;
  const res = s.players[player].resources;
  // Will it all come together? (Gold first counted for what it pays outright.)
  let gold = res[6] - cost[6];
  const spare = res.map((n, r) => (r === 6 ? 0 : Math.max(0, n - cost[r])));
  const trades: Trade[] = [];
  for (let r = 0; r < 6; r++) {
    let missing = cost[r] - res[r];
    for (let f = 0; f < 6 && missing > 0; f++) {
      if (f === r || spare[f] <= 0) continue;
      const { give } = tradeRate(markets, f, r);
      const lots = Math.min(missing, Math.floor(spare[f] / give));
      if (lots <= 0) continue;
      spare[f] -= lots * give;
      missing -= lots;
      trades.push({ from: f, to: r, lots });
    }
    if (missing > 0) {
      gold -= missing * tradeRate(markets, 6, r).give;
      trades.push({ from: 6, to: r, lots: missing });
    }
  }
  // Short of gold: the resources piled up beyond what the plan asks for are sold (the owner's game: 50 wood, 40 ore and
  // 30 of each rare one in store while it waited a week for the City Hall's gold). Precious ones first.
  if (gold < 0)
    for (const f of [3, 4, 5, 1, 0, 2]) {
      const keep = (f === 0 || f === 2 ? 10 : 5) + (need[f] ?? 0);
      const { get } = tradeRate(markets, f, 6);
      const lots = Math.min(Math.max(0, spare[f] - keep), Math.ceil(-gold / get));
      if (lots <= 0) continue;
      spare[f] -= lots;
      gold += lots * get;
      trades.unshift({ from: f, to: 6, lots });
      if (gold >= 0) break;
    }
  if (gold < 0 || !trades.length) return undefined;
  return { trades, gold };
}

/**
 * Seven stacks and no slot for a better creature on offer (Golems s2 d54: a garrison hero of seven weak Tower stacks,
 * a lone Pikeman among them, left 80k of creatures unbought and the town fell): the weakest stack of the garrison (or
 * the hero at the gate) goes when it is worth less than the purchase. True when a slot was freed.
 */
function makeRoom(s: AdventureState, w: World, player: number, o: AdvObject, worth: number): boolean {
  if (worth <= 0) return false;
  const up = garrisonHero(s, o);
  const hero = visitingHero(s, w, o);
  const armies: { army: (ArmySlot | null)[]; at: { hero?: number; town?: number } }[] = [{ army: upperArmy(s, o), at: up ? { hero: up.id } : { town: o.id } }];
  if (hero?.owner === player) armies.push({ army: hero.army, at: { hero: hero.id } });
  let best: { at: { hero?: number; town?: number }; slot: number; value: number } | undefined;
  for (const { army, at } of armies)
    army.forEach((x, slot) => {
      if (at.hero !== undefined && army.filter(Boolean).length <= 1) return; // a hero keeps a stack
      if (!x) return;
      const value = x.count * (w.creatures[x.creature]?.aiValue ?? 0);
      if (!best || value < best.value) best = { at, slot, value };
    });
  if (!best || best.value >= worth) return false;
  const gone = (best.at.hero !== undefined ? s.heroes[best.at.hero].army : o.town!.garrison)[best.slot]!;
  note(s, player, `  town ${o.id}: dismisses ${gone.count} ${w.creatures[gone.creature]?.name} (${Math.round(best.value)}) for room worth ${Math.round(worth)}`);
  act(s, w, player, { type: "dismissStack", ...best.at, slot: best.slot });
  return true;
}

/** The town's creatures, the best first, into the garrison (or the hero at the gate), keeping the reserve. */
export function recruit(s: AdventureState, w: World, player: number, o: AdvObject, reserve: number[], only?: Mind) {
  const t = o.town!;
  const info = TOWNS[o.subid];
  const res = s.players[player].resources;
  const hero = visitingHero(s, w, o);
  for (let l = info.creatures.length - 1; l >= 0; l--) {
    const offers: { up: boolean; creature: number }[] = [];
    if (info.creatures[l][1] !== undefined && t.built.includes(dwellingId(l, true))) offers.push({ up: true, creature: info.creatures[l][1] });
    if (t.built.includes(dwellingId(l))) offers.push({ up: false, creature: info.creatures[l][0] });
    for (const { up, creature } of offers) {
      const c = w.creatures[creature];
      if (!c || !t.available[l]) continue;
      let n = t.available[l];
      for (let r = 0; r < 7; r++) if (c.cost[r] > 0) n = Math.min(n, Math.floor((res[r] - reserve[r]) / c.cost[r]));
      if (n <= 0) continue;
      const room = upperArmy(s, o).some((x) => !x || x.creature === creature) || (hero?.owner === player && hero.army.some((x) => !x || x.creature === creature));
      if (!room && !makeRoom(s, w, player, o, n * (c.aiValue ?? 0))) continue;
      if (only && !fights(s, w, player, o, only, creature, n)) {
        if (env("FR_DEBUG")) note(s, player, `  town ${o.id}: ${n} ${c.name} wouldn't fight`);
        continue;
      }
      act(s, w, player, { type: "recruit", town: o.id, level: l, upgraded: up, count: n });
      break;
    }
  }
}
