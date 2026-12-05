// The kingdom's forecast (docs/ai/charter.md section 3): the towns played forward day by day under a build order (its
// buildings put up in turn as the purse and the market allow, the gold and the week's creatures into troops around
// them), and the army it has in hand on each day. An order's worth is that army weighed over the days the decisive
// battles may come (meet.ts): a building pays exactly what its growth or its gold adds to the troops in hand on those
// days. This replaces the New AI's horizon, its army-and-gold exchange rates, its saving days and the milestone bonus
// (FR_HORIZON, FR_ARMY, FR_ARMY2, FR_GOLD2, FR_SAVE, FR_SAVE2, FR_MILESTONE): one simulation, no rates.
import { TOWNS } from "../../townData.ts";
import type { AdvObject, AdventureState } from "../types.ts";
import type { World } from "../world.ts";
import { B, buildingCost, dwellingId, dwellingLevel, fullRequirement, meets, townIncome, townInfo, weeklyGrowth } from "../town.ts";
import { dailyIncome } from "../rules.ts";
import { marketCount, tradeRate } from "../market.ts";
import type { Supply } from "./supply.ts";
import { aiEnv } from "../aiValues.ts";
import { grandOn, mindOf, seatOn } from "./mind.ts";
import { perGame } from "./memo.ts";

/** The days the battles may come, and how much each counts (meet.ts). */
export interface Weights {
  /** Days from today (0 = today's evening). */
  from: number;
  /** One weight per day from `from` on. */
  w: number[];
  /**
   * The strongest rival kingdom's army in hand each evening from today (its towns played forward on troops alone, meet.ts
   * rivalArmy). With it a day counts by our chance of winning a battle that day, P = σ(k ln(ours/theirs)) (charter section
   * 3), not by our army itself: an army far ahead or far behind gains little from more, and the days the race is close count.
   */
  rival?: number[];
}

/** k of the win model (PL_K): how sharply the odds turn with the armies' ratio. */
const K = Number(aiEnv("PL_K") ?? 2);
/** Our odds against an army `them` with an army `us`. */
/**
 * Our odds against an army `them` with an army `us`, `d` days ahead. The rival's army further off is a guess (meet.ts
 * rivalArmy: grown as ours, by its towns seen), its error growing as a walk's does, with the square root of the days
 * (PL_SURE days: as good as a sighting): the odds turn more gently further off. Without that, a rival guessed far ahead
 * made every late gain worth nothing: the owner's Key to Victory, first game, 2026-11-06, his towns two to our one, the
 * plan engine never put a City Hall in its order (built on day 23, the owner's day 9).
 */
const SURE = Number(aiEnv("PL_SURE") ?? 7);
export const winOdds = (us: number, them: number, d = 0) => (them <= 0 ? 1 : us <= 0 ? 0 : 1 / (1 + Math.pow(them / us, SURE > 0 ? K / Math.sqrt(1 + d / SURE) : K)));

/** One building of the order, in a town (by id). */
export interface Step {
  town: number;
  b: number;
}

/** What the forecast found: the worth (army weighed over the days), the day each step stands, today's reserve. */
export interface Forecast {
  worth: number;
  /** The day (from today) each step went up (Infinity: not within the forecast). */
  done: number[];
  /** The army in hand on each evening (aiValue). */
  army: number[];
}

/** Gold the market asks for `n` of resource `r` (Infinity without a market). */
const buyPrice = (markets: number, r: number, n: number) => (n <= 0 ? 0 : !markets ? Infinity : n * tradeRate(markets, 6, r).give);

/** What to keep back for `cost`: its resources as far as the purse has them, and the gold for the rest at the market. */
export function reserveFor(res: number[], cost: number[], markets: number): number[] {
  const keep = cost.map((n, r) => (r === 6 ? n : Math.min(n, res[r])));
  for (let r = 0; r < 6; r++) keep[6] += Math.min(1e9, buyPrice(markets, r, cost[r] - res[r]));
  return keep;
}

/** Can the purse pay `cost`, the market making up what's short in gold? Pays it if so. */
function pay(res: number[], cost: number[], markets: number): boolean {
  let gold = cost[6];
  for (let r = 0; r < 6; r++) gold += buyPrice(markets, r, cost[r] - res[r]);
  if (!(gold <= res[6])) return false;
  for (let r = 0; r < 6; r++) res[r] = Math.max(0, res[r] - cost[r]);
  res[6] -= gold;
  return true;
}

interface TownSim {
  o: AdvObject;
  built: Set<number>;
  available: number[];
  builtOn: number;
  /** The building beyond the order it puts up next (tail), and for what of the town and markets it was picked. */
  tailKey?: string;
  tailPick?: number;
}

const asBuilt = (o: AdvObject, built: Set<number>): AdvObject => ({ ...o, town: { ...o.town!, built: [...built] } });

/** PL_FIRSTWEEK=1: a dwelling put up in the forecast has its first week on offer at once (off: nothing until the week's
 * growth). Off by default: with PL_TAILTODAY=0 it fed Golems seed 1's idle gold into buildings, but the growth stamp's
 * raid seat lost towns (0.28 -> 0.47) and the owner's Key to Victory replay fell to 9,044 by day 26 (floor 18,000), 2026-11-07. */
const FIRST_WEEK = aiEnv("PL_FIRSTWEEK") === "1";
/**
 * A building goes up in the forecast as in the game (town.ts build): a new dwelling has its creature's own growth on
 * offer at once. (Before, nothing until the week turned: a dwelling built today and one built on the week's last day
 * forecast the same, so building it now never beat waiting.)
 */
function raise(w: World, t: TownSim, b: number) {
  t.built.add(b);
  const dw = FIRST_WEEK ? dwellingLevel(b) : null;
  if (!dw || dw.upgraded || t.available[dw.level]) return;
  const base = townInfo(t.o)?.creatures[dw.level]?.[0];
  t.available[dw.level] = (base !== undefined ? w.creatures[base]?.growth : undefined) ?? 0;
}

/** The share of the kingdom's base troops of a line reckoned to reach the town that upgrades them. */
const STOCK = Number(aiEnv("PL_UPSTOCK") ?? 0.7);
/** The kingdom's troops by creature: its heroes' and its garrisons' (the stock an upgraded dwelling upgrades). */
function stockOf(s: AdventureState, w: World, player: number): Map<number, number> {
  const out = new Map<number, number>();
  const add = (x: { creature: number; count: number } | null) => x && x.count > 0 && out.set(x.creature, (out.get(x.creature) ?? 0) + x.count);
  for (const h of s.heroes) if (!h.removed && h.owner === player) h.army.forEach(add);
  for (const o of s.objects) if (o.town && !o.removed && o.owner === player) o.town.garrison.forEach(add);
  return out;
}

/**
 * A day's cache of the dwellings' growth by what of the town stands that bears on it (weeklyGrowth reads the whole map),
 * kept with its game (memo.ts). It was the module's own, emptied when the day or the owner changed: a process that plays
 * many games (the server's rooms, the checks' cases) read one game's growth for another's town of the same number on the
 * same day, so every building dilemma, all of them a first day for the same seat, was judged on the growth of the first
 * town played, another faction's (2026-11-26).
 */
const GROWTH_BITS = [B.CITADEL, B.CASTLE, B.HORDE_1, B.HORDE_1_UPG, B.HORDE_2, B.HORDE_2_UPG, B.GRAIL];
function growth(s: AdventureState, w: World, t: TownSim, l: number): number {
  const cache = perGame(w, "forecastGrowth", () => ({ day: "", of: new Map<number, number>() }));
  const day = `${s.day}:${t.o.owner}`;
  if (day !== cache.day) (cache.day = day), cache.of.clear();
  if (!t.built.has(dwellingId(l))) return 0;
  let mask = 0;
  for (let i = 0; i < GROWTH_BITS.length; i++) if (t.built.has(GROWTH_BITS[i])) mask |= 1 << i;
  const key = ((t.o.id * 8 + l) << 7) | mask;
  let g = cache.of.get(key);
  if (g === undefined) cache.of.set(key, (g = weeklyGrowth(w, asBuilt(t.o, t.built), l, s)));
  return g;
}

/** PL_WALLS=1: a day counts holding our town behind its walls too. Off: 192 small 1v1 against the classic AI, 2026-11-06,
 * won 82 lost 83 with it, 98-70 without (the forecast put walls before troops). */
const WALLS = aiEnv("PL_WALLS") === "1";

/** The strongest walls of our towns as they stand (danger.ts wallsOf: Fort 1.3, Citadel 1.45, Castle 1.6). */
const wallsOf = (towns: TownSim[]) => Math.max(1, ...towns.map((t) => (t.built.has(B.CASTLE) ? 1.6 : t.built.has(B.CITADEL) ? 1.45 : t.built.has(B.FORT) ? 1.3 : 1)));

const hallOf = (built: Set<number>) => (built.has(B.CAPITOL) ? 4000 : built.has(B.CITY_HALL) ? 2000 : built.has(B.TOWN_HALL) ? 1000 : 500);

/**
 * For economy.ts purseFloor: the lowest the gold stands at on an evening of the first `days`, the order's steps and
 * every troop on offer paid for and nothing put up beyond the order (no tail): what the plan itself never touches.
 */
export interface Purse {
  days: number;
  floor: number;
}

/** Precomputed immutable morning snapshot shared across candidate evaluations in economy.ts `plan()`. */
export interface ForecastBase {
  towns: AdvObject[];
  income0: number[];
  markets0: number;
  hall0: number;
  stock?: Map<number, number>;
  leadPool?: Map<number, number>;
  supply?: Supply;
  /** A hero of ours stands on the map (or in a town): the army can be led. */
  led: boolean;
}

/** A hero's price at the Tavern. */
const HERO_GOLD = 2500;

/**
 * The buildings the forecast prices, so the only ones the build search tries as targets (economy.ts plan; their
 * requirements still come in through chainTo): troop growth (dwellings, hordes, Citadel, Castle, the Grail's growth is
 * the map's), gold (the halls), trade (the Marketplace), walls (Fort), and the Tavern, the hero who leads the army
 * (a day without a hero counts no army, below). Anything else is worth nothing here and is left to the rules that
 * price it themselves (the Shipyard: island.ts and economy.ts boats; idle gold: idle.ts).
 */
export function priced(id: number): boolean {
  return dwellingLevel(id) !== null || id === B.TOWN_HALL || id === B.CITY_HALL || id === B.CAPITOL || id === B.FORT || id === B.CITADEL || id === B.CASTLE || id === B.MARKETPLACE || id === B.HORDE_1 || id === B.HORDE_1_UPG || id === B.HORDE_2 || id === B.HORDE_2_UPG || id === B.TAVERN;
}

export function forecastBase(s: AdventureState, w: World, player: number, supply?: Supply): ForecastBase {
  const towns = s.objects.filter((o) => o.town && !o.removed && o.owner === player && townInfo(o));
  const lead = seatOn(SEVEN, player, "SEVEN") ? s.heroes.find((h) => !h.removed && h.owner === player && h.id === mindOf(s, player).main) : undefined;
  let leadPool: Map<number, number> | undefined;
  if (lead) {
    leadPool = new Map<number, number>();
    for (const x of lead.army) if (x && x.count > 0) leadPool.set(lineOf(w, x.creature), (leadPool.get(lineOf(w, x.creature)) ?? 0) + x.count * (w.creatures[x.creature]?.aiValue ?? 0));
  }
  return {
    towns,
    income0: dailyIncome(s, w, player),
    markets0: marketCount(s, player),
    hall0: towns.reduce((a, o) => a + townIncome(o)[6], 0),
    stock: grandOn(player) ? stockOf(s, w, player) : undefined,
    leadPool,
    supply,
    led: s.heroes.some((h) => !h.removed && h.owner === player),
  };
}

/**
 * Plays the kingdom forward under the build order `steps` (and `now`, a building put up first thing today): each day
 * the income comes in (the halls as they stand that day), on the week's first day the dwellings grow, the order's
 * next steps go up (one a town a day) when the purse and the market pay for them, and what's left beyond the next
 * step's cost buys the best creatures on offer (`buyFirst`: the troops first, the step after). Returns the army in hand each evening, weighed over `weights`.
 */
export function forecast(s: AdventureState, w: World, player: number, steps: Step[], weights: Weights, army0: number, now?: Step, intake?: number[], supply?: Supply, buyFirst = false, rest?: number, purse?: Purse, base?: ForecastBase): Forecast {
  const b0 = base ?? forecastBase(s, w, player, supply);
  const sup = supply ?? b0.supply;
  const towns: TownSim[] = b0.towns.map((o) => ({ o, built: new Set(o.town!.built), available: [...(o.town!.available ?? [])], builtOn: o.town!.builtToday ? 0 : -1 }));
  const byId = new Map(towns.map((t) => [t.o.id, t]));
  const res = [...s.players[player].resources];
  const markets0 = b0.markets0;
  // (The heroes' pickups as income too: what they brought in a day so far, index.ts.)
  const income0 = b0.income0.map((n, r) => n + (intake?.[r] ?? 0));
  const hall0 = b0.hall0;
  const days = weights.from + weights.w.length;
  const one = oneCapitol(player);
  // (SEVEN: the main army by kind, in the forecast's own measure; a purchase counts what it adds to its best seven.)
  const pool = b0.leadPool ? new Map(b0.leadPool) : undefined;
  const army: number[] = [];
  const done = steps.map(() => Infinity);
  let have = army0;
  const stock = b0.stock ? new Map(b0.stock) : undefined;
  const lift = (t: TownSim, b: number) => {
    const dw = stock ? dwellingLevel(b) : null;
    const [base, up] = (dw?.upgraded ? townInfo(t.o)?.creatures[dw.level] : undefined) ?? [];
    const n = base !== undefined ? stock!.get(base) : undefined;
    if (!n || up === undefined) return;
    stock!.delete(base!);
    const [was, now] = [w.creatures[base!], w.creatures[up]];
    have += STOCK * Math.max(0, n * ((now?.aiValue ?? 0) - (was?.aiValue ?? 0)) - n * Math.max(0, (now?.cost[6] ?? 0) - (was?.cost[6] ?? 0)));
  };
  let worth = 0;
  let k = 0;
  // (A kingdom without a hero has an army nobody leads: it can't take the field, take a town or pick anything up, and
  // the forecast counts it for nothing (with a rival only the loss, below) until a Tavern stands and a hero is hired
  // there, as the morning does (hire.ts, after the buildings, before the troops). Before, a hero had no price: the
  // Tavern raised no order's worth and only a rule of its own put it first (PL_NOHERO, 2026-11-14), which broke when
  // the targets were cut to what the forecast prices (1a23508): Heritage of the Ancients' kingdoms sat heroless on
  // 13,000-37,000 gold to day 28, census of 2026-12-02.)
  let led = b0.led;
  let markets = markets0;
  if (now) {
    const t = byId.get(now.town);
    if (!t || t.builtOn === 0 || (one && now.b === B.CAPITOL && towns.some((x) => x !== t && x.built.has(B.CAPITOL))) || !pay(res, buildingCost(w, t.o, now.b), markets)) return { worth: -Infinity, done, army };
    raise(w, t, now.b);
    lift(t, now.b);
    t.builtOn = 0;
  }
  for (let d = 0; d < days; d++) {
    const day = s.day + d;
    if (d > 0) {
      // The income: the halls as they stand now, the mines' and the rest as today.
      const hall = towns.reduce((a, t) => a + hallOf(t.built), 0);
      for (let r = 0; r < 7; r++) res[r] += income0[r] + (r === 6 ? hall - hall0 : 0);
      // (What the heroes bring in from the map that day: supply.ts.)
      const once = sup?.once.get(d - 1);
      if (once) for (let r = 0; r < 7; r++) res[r] += once[r];
      const mine = sup?.daily.get(d - 1);
      if (mine) for (let r = 0; r < 7; r++) income0[r] += mine[r];
      if (day % 7 === 1) for (const t of towns) for (let l = 0; l < t.available.length; l++) t.available[l] += growth(s, w, t, l);
    }
    // The order's next steps (one building a town a day; a step whose town built today waits).
    while (k < steps.length) {
      const t = byId.get(steps[k].town);
      if (!t || t.built.has(steps[k].b)) {
        if (done[k] === Infinity) done[k] = d;
        k++;
        continue;
      }
      // (A second Capitol never goes up: the game refuses it each morning and goes on to the next step, ONE_CAPITOL.)
      if (one && steps[k].b === B.CAPITOL && towns.some((x) => x !== t && x.built.has(B.CAPITOL))) {
        k++;
        continue;
      }
      if (t.builtOn === d || !pay(res, buildingCost(w, t.o, steps[k].b), markets)) break;
      raise(w, t, steps[k].b);
      lift(t, steps[k].b);
      t.builtOn = d;
      if (steps[k].b === B.MARKETPLACE) markets++;
      if (done[k] === Infinity) done[k] = d;
      k++;
    }
    if (!led && res[6] >= HERO_GOLD && towns.some((t) => t.built.has(B.TAVERN))) {
      res[6] -= HERO_GOLD;
      led = true;
    }
    // (PARALLEL: the step that waits only for its town's next morning doesn't hold up the towns after it in the order.
    // Their steps go up today where the purse pays them outright with the waiting steps' cost left in it.)
    const waits = k < steps.length ? byId.get(steps[k].town) : undefined;
    if (waits && waits.builtOn === d && seatOn(PARALLEL, player, "PARALLEL")) {
      const kept = [...buildingCost(w, waits.o, steps[k].b)];
      for (let j = k + 1; j < steps.length; j++) {
        const t = byId.get(steps[j].town);
        if (!t || t.built.has(steps[j].b)) continue;
        if (one && steps[j].b === B.CAPITOL && towns.some((x) => x !== t && x.built.has(B.CAPITOL))) continue;
        const cost = buildingCost(w, t.o, steps[j].b);
        if (t.builtOn === d) {
          for (let r = 0; r < 7; r++) kept[r] += cost[r];
          continue;
        }
        if (cost.some((n, r) => res[r] - n < kept[r])) break;
        for (let r = 0; r < 7; r++) res[r] -= cost[r];
        raise(w, t, steps[j].b);
        lift(t, steps[j].b);
        t.builtOn = d;
        if (steps[j].b === B.MARKETPLACE) markets++;
        done[j] = d;
      }
    }
    // The troops: what leaves the next step's cost (its gold and its resources) in the purse; `buyFirst`: all that's on
    // offer first, the step going up when the purse has its cost again.
    const next = k < steps.length ? byId.get(steps[k].town) : undefined;
    const weeksLeft = Math.floor(Math.max(0, days - 1 - d) / 7);
    const keep = next && !buyFirst ? reserveFor(res, buildingCost(w, next.o, steps[k].b), markets) : [0, 0, 0, 0, 0, 0, 0];
    for (const t of towns) have += buy(s, w, t, towns, res, keep, pool, weeksLeft);
    if (purse && d < purse.days) purse.floor = Math.min(purse.floor, res[6]);
    // (The order done, what's left goes on: the purse's gold into the next growth the towns can put up, the best weekly
    // troops for its price first. Without it, gold beyond the week's creatures was worth nothing, and a hall a loss.)
    // (PL_TAILTODAY=0: from tomorrow only. Today's buildings are the game's to choose (the order, the other
    // towns' best, economy.ts cheapest), each weighed against this forecast; a tail that put up today's best for free
    // made building it today worth no more than not, and nothing went up. Golems Aplenty seed 1 at Hard, days 66-77,
    // 2026-11-07: Tan's purse grew from 60,000 to 187,000 with the order empty and a captured town without its
    // level 5-7 dwellings.)
    // (`rest`: the town that builds nothing today, the measure a building of its today is weighed against (economy.ts
    // cheapest, tradedBuild). Without it the measure itself put up the tail's pick today, the pick built in earnest
    // came out no better than the measure, and the town stood idle: the owner's Province seat, seed 1, 2026-11-12, days 2,
    // 3, 11, 12 and 17 without a building, 11,900 gold in the purse and six buildings to choose from; Capitol on
    // day 21 against the owner's day 8. PL_TAILREST=1, off: six seeds there, Capitol day 16 against 21 but a second town by day 35 in 2 against 5, the gold gone into buildings in week 1 and the main army at 20,000 on day 12 against 9.)
    if (TAIL && !purse && k >= steps.length && (d > 0 || TAIL_TODAY)) for (const t of towns) if (t.builtOn !== d && !(d === 0 && TAIL_REST && t.o.id === rest) && tail(s, w, t, res, markets)) t.builtOn = d;
    army.push(have);
    // (A sliver of the army itself: two orders the odds can't tell apart, a hopeless or a won race, still differ.)
    // (With a rival: a day's worth is how the war goes on it, a win +1, a loss -1: the field battle ours when we are the
    // stronger, a town of ours lost when we can't hold it behind its walls. So walls count as a stronger army at home:
    // the drop test, 2026-11-06, lost the town to an army twice ours 43% of the time against fresh's 73% after the walls'
    // flat bonus (FR_WALLS) went with the forecast.)
    if (d >= weights.from) {
      const them = weights.rival?.[Math.min(d, weights.rival.length - 1)];
      worth += weights.w[d - weights.from] * (!led ? (them !== undefined ? Math.min(0, winOdds(have * wallsOf(towns), them, d)) : 0) : them !== undefined ? winOdds(have, them, d) + (WALLS ? winOdds(have * wallsOf(towns), them, d) : 0) + have * 1e-9 : have);
    }
  }
  return { worth, done, army };
}

/**
 * PL_SEVEN=1 (trial of 2026-11-27, off): the forecast's army is the army that fights. A hero leads seven stacks, and
 * the game's own purchases follow that (economy.ts fights, FR_USEFUL: only what would stand among the main army's best
 * seven is bought); the forecast bought every creature of every town and counted it all, so a dwelling was worth its
 * growth wherever it stood, the cheapest growth for its price came first in every town taken, and the dearest, the
 * seventh level, last: with every new town there was cheaper growth to put up. A Viking We Shall Go, six computers
 * at Hard, seed 1 (2026-11-27): no seventh-level dwelling anywhere before day 62 (Spain 62, Norway 69, Britain 74,
 * Italy 83, whose Rome had none on day 120 with 21 towns), and with one Capitol a kingdom (ONE_CAPITOL) still none on
 * day 39: Norway's order held Tallinn's fifth-level dwelling and three upgrades in its other towns while Oslo's
 * seventh stood one step away for 10,000 gold and 10 crystal; on day 119 of a replay Spain's four home towns held
 * 757,000 of troops its main army's seven kinds had no place for.
 * With it the forecast keeps the main army by kind (a creature and its upgrade one kind) and a purchase counts what
 * it adds to the best seven of them; what adds nothing is not bought in thought either. No main hero: as before.
 * On since 2026-11-28 with PL_ONECAPITOL (the Viking games of the night before: the seventh-level dwelling stands on
 * day 36 in Norway and Britain against days 70 and 75; every later Viking game was played with both). PL_SEVEN=0: off.
 * By the seat: PL_OFF_SEVEN.
 */
export const SEVEN = aiEnv("PL_SEVEN") !== "0";
/** A creature's kind: its town's unupgraded creature of that level (itself for the rest). (The table, made once a game: plan/memo.ts.) */
function lineOf(w: World, c: number): number {
  const lines = perGame(w, "forecastLines", () => {
    const m = new Map<number, number>();
    for (const info of Object.values(TOWNS)) for (const [base, up] of info.creatures) if (up !== undefined) m.set(up, base);
    return m;
  });
  return lines.get(c) ?? c;
}

/**
 * PL_ONECAPITOL=1 (trial of 2026-11-27, off): the forecast and the order know the rule of one Capitol a kingdom
 * (town.ts cannotBuild). Before, a Capitol went up in thought in every town of the order and each paid its 4,000 a
 * day, so the search put a Capitol's chain first in every town; in the game the second town's Capitol is refused
 * every morning (runTowns skips the step), and the target stays in the order for good: it is never built, and taking
 * it out loses the 4,000 a day the forecast still counts. A Viking We Shall Go, six computers at Hard, seed 1 (the
 * record of 2026-11-27, sim/_probe/_order.ts): on day 22 Britain's order began with Glasgow's Capitol ("You already
 * have a Capitol."), on day 29 Norway's with Bodin's and Stockholm's and Italy's with Genoa's and Venice's; on day 42
 * all six places of Spain's order were Capitols (towns 10, 17, 5, 3, 2 and 16), so the order asked for nothing, the
 * market was asked for nothing, and Spain held 125,407 gold with Madrid's seventh-level dwelling two steps and nine
 * mercury away. No kingdom had a seventh-level dwelling before day 62. On since 2026-11-28 (see PL_SEVEN). PL_ONECAPITOL=0: off. By the seat: PL_OFF_ONECAPITOL.
 */
export const ONE_CAPITOL = aiEnv("PL_ONECAPITOL") !== "0";
export const oneCapitol = (player: number) => seatOn(ONE_CAPITOL, player, "ONECAPITOL");
/** Does the town's owner have a Capitol in another town? (The rule's own question: town.ts cannotBuild.) */
export const capitolElsewhere = (s: AdventureState, o: AdvObject): boolean => s.objects.some((x) => x !== o && !x.removed && x.owner === o.owner && !!x.town?.built.includes(B.CAPITOL));

/**
 * PL_PARALLEL=1 (built, off: it lost its games): a step of the order that waits only because its town has built
 * today no longer stops the steps after it. The order is a row of chains, each a town's, and the row stopped at the
 * first step it could not put up: with one chain of ten steps in one town at its head, a kingdom of six towns put up
 * one building a day, however full the purse ([HotA] Strife in the Woods, Teal, day 14, 2026-11-27: ten steps toward
 * a seventh-level dwelling in a town just taken, five towns waiting behind them; economy.ts runTowns does the same
 * in earnest). The steps after it go up the same day in towns that have not built, paid outright (no market) and with
 * the waiting steps' cost left in the purse, so what comes first in the order is not put off by what comes after.
 * Seats with it against seats without, 16 maps, 42 days, 60 seats each (2026-11-27): power -23,708 [90%: -41,406 ..
 * -6,923], the best army -9,479 [-17,260 .. -3,115], level -1.13 [-2.11 .. -0.05], fights against rival heroes won
 * -0.37 [-0.73 .. 0.00]. The gold the steps after take the same day is the army's.
 */
export const PARALLEL = aiEnv("PL_PARALLEL") === "1";

/** PL_TAIL=0: once the order is done the forecast builds nothing more (before 2026-11-06). */
const TAIL = aiEnv("PL_TAIL") !== "0";
/** PL_TAILTODAY=0: the tail builds from tomorrow only (see the forecast loop); on by default, as before 2026-11-07. */
const TAIL_TODAY = aiEnv("PL_TAILTODAY") !== "0";

const TAIL_REST = aiEnv("PL_TAILREST") === "1";

/** The troops a town grows a week, by their worth (aiValue): each dwelling's growth, upgraded where its upgrade stands. */
function weekly(s: AdventureState, w: World, t: TownSim): number {
  const info = TOWNS[t.o.subid];
  let v = 0;
  for (let l = 0; l < info.creatures.length; l++) {
    if (!t.built.has(dwellingId(l))) continue;
    const up = info.creatures[l][1] !== undefined && t.built.has(dwellingId(l, true));
    v += growth(s, w, t, l) * (w.creatures[info.creatures[l][up ? 1 : 0]]?.aiValue ?? 0);
  }
  return v;
}

/**
 * The building beyond the order the purse pays for today: of those whose needs stand, the one that adds most weekly
 * troops for its price (its gold, the market's price of its resources). Built and paid if there is one.
 */
function tail(s: AdventureState, w: World, t: TownSim, res: number[], markets: number): boolean {
  // (What to put up next changes only with what stands and the markets: picked once for those.)
  const key = `${t.built.size}:${markets}`;
  if (t.tailKey !== key) [t.tailKey, t.tailPick] = [key, tailPick(s, w, t, markets)];
  const b = t.tailPick;
  if (b === undefined || !pay(res, buildingCost(w, t.o, b), markets)) return false;
  t.built.add(b);
  return true;
}

/** The tail's pick for a town as it stands today: what the forecast takes the town to put up next once the order is done (economy.ts IDLE_BUILD builds it in earnest). */
export function growthPick(s: AdventureState, w: World, o: AdvObject, markets: number): number | undefined {
  return tailPick(s, w, { o, built: new Set(o.town!.built), available: [], builtOn: -1 }, markets);
}

function tailPick(s: AdventureState, w: World, t: TownSim, markets: number): number | undefined {
  const info = TOWNS[t.o.subid];
  const base = weekly(s, w, t);
  const forbid = t.o.town!.forbidden;
  let best: { b: number; per: number } | undefined;
  for (const key of Object.keys(info.buildings)) {
    const b = Number(key);
    if (t.built.has(b) || b === B.SHIPYARD || b === B.GRAIL) continue;
    // Only buildings that can increase weekly troop growth (dwellings, Citadel/Castle, Horde buildings).
    if (!(b >= B.DWELLING && b < B.DWELLING + 14) && b !== B.CITADEL && b !== B.CASTLE && b !== B.HORDE_1 && b !== B.HORDE_1_UPG && b !== B.HORDE_2 && b !== B.HORDE_2_UPG) continue;
    const def = info.buildings[b];
    if (!def || forbid?.includes(b) || def.key.startsWith("extra") || def.key === "ship") continue;
    if ((def.upgrades !== null && !t.built.has(def.upgrades)) || !meets(fullRequirement(info, b), t.built)) continue;
    t.built.add(b);
    const gain = weekly(s, w, t) - base;
    t.built.delete(b);
    if (gain <= 0) continue;
    const cost = buildingCost(w, t.o, b);
    let price = cost[6];
    for (let r = 0; r < 6; r++) price += cost[r] * tradeRate(Math.max(1, markets), 6, r).give;
    const per = gain / Math.max(1, price);
    if (!best || per > best.per) best = { b, per };
  }
  return best?.b;
}

/** Seventh-largest value in `pool` (0 if fewer than 7 lines), zero heap allocations. */
function seventhOf(pool: Map<number, number>): number {
  if (pool.size < 7) return 0;
  let t0 = -Infinity, t1 = -Infinity, t2 = -Infinity, t3 = -Infinity, t4 = -Infinity, t5 = -Infinity, t6 = -Infinity;
  for (const v of pool.values()) {
    if (v <= t6) continue;
    if (v > t0) { t6 = t5; t5 = t4; t4 = t3; t3 = t2; t2 = t1; t1 = t0; t0 = v; }
    else if (v > t1) { t6 = t5; t5 = t4; t4 = t3; t3 = t2; t2 = t1; t1 = v; }
    else if (v > t2) { t6 = t5; t5 = t4; t4 = t3; t3 = t2; t2 = v; }
    else if (v > t3) { t6 = t5; t5 = t4; t4 = t3; t3 = v; }
    else if (v > t4) { t6 = t5; t5 = t4; t4 = v; }
    else if (v > t5) { t6 = t5; t5 = v; }
    else t6 = v;
  }
  return t6;
}

/** Buys the town's best creatures on offer (the highest level first, upgraded when its dwelling stands), keeping `keep`.
 * `pool` (SEVEN): the main army by kind; buys any line whose current + projected multi-town growth enters the best seven. */
function buy(s: AdventureState, w: World, t: TownSim, towns: TownSim[], res: number[], keep: number[], pool?: Map<number, number>, weeksLeft = 0): number {
  const info = TOWNS[t.o.subid];
  let got = 0;
  for (let l = info.creatures.length - 1; l >= 0; l--) {
    if (!t.available[l] || !t.built.has(dwellingId(l))) continue;
    const up = info.creatures[l][1] !== undefined && t.built.has(dwellingId(l, true));
    const c = w.creatures[info.creatures[l][up ? 1 : 0]];
    if (!c) continue;
    let n = t.available[l];
    for (let r = 0; r < 7; r++) if (c.cost[r] > 0) n = Math.min(n, Math.floor(Math.max(0, res[r] - keep[r]) / c.cost[r]));
    if (n <= 0) continue;
    const raw = n * (c.aiValue ?? 0);
    let adds = raw;
    if (pool) {
      const line = info.creatures[l][0];
      const old = pool.get(line) ?? 0;
      if (pool.size >= 7) {
        const cut = seventhOf(pool);
        adds = old >= cut ? raw : Math.max(0, old + raw - cut);
        if (adds <= 0) {
          // Check whether this line's pooled available + remaining multi-town growth will crack the 7th stack.
          let pot = old + raw;
          if (weeksLeft > 0) {
            for (const o of towns) {
              if (o.o.subid !== t.o.subid || !o.built.has(dwellingId(l))) continue;
              const oUp = info.creatures[l][1] !== undefined && o.built.has(dwellingId(l, true));
              const oc = w.creatures[info.creatures[l][oUp ? 1 : 0]];
              pot += (o === t ? 0 : (o.available[l] ?? 0)) * (oc?.aiValue ?? 0) + weeksLeft * growth(s, w, o, l) * (oc?.aiValue ?? 0);
            }
          }
          if (pot <= cut) continue;
        }
      }
      pool.set(line, old + raw);
    }
    for (let r = 0; r < 7; r++) res[r] -= n * c.cost[r];
    t.available[l] -= n;
    got += adds;
  }
  return got;
}
