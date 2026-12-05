// What each thing on the map brings a hero, in quantities (graph.ts prices them by the kingdom's goals): its descriptor.
// A pile gives its resources, a mine its daily output, a guard its experience less the troops the fight costs (played
// out, fight.ts) and what lies behind it (unlock.ts), a town of ours the troops waiting there, a rival's town itself.
// Kinds the older tables (aiPlaces.ts PLACES, the banks) already weigh give that worth as one number until they get a
// descriptor of their own.
import { allied, dwellingCreatures, dwellingGuards, dwellingPrice, mapHeroesOf, boatSpot, isAirshipYard } from "../rules.ts";
import { type AdvObject, type AdventureState, type ArmySlot, type Hero, Obj } from "../types.ts";
import type { World } from "../world.ts";
import { visitTile } from "../world.ts";
import { affordableCount } from "../town.ts";
import { objectWorth } from "../aiWorth.ts";
import { BANKS } from "../../bankData.ts";
import { bankKnown } from "../aiValues.ts";
import { asked } from "../aiAct.ts";
import { rewardOpen, rewardableDef } from "../rewardable.ts";
import { isAirship } from "../movement.ts";
import { B } from "../town.ts";
import { landRegions, locked } from "../ai.ts";
import { type Outcome, GUARD_BAR, armyGold, againstMonster, againstTown, bandedOutcomes, chances, joins, monsterOutcomes, fightOutcome, priceOf, siegeStacks, townOutcomes } from "./fight.ts";
import { bandLow, bandTop } from "../playerView.ts";
import { gateTiles, guardTiles, opens, roadAhead, routesOf, sails, townlessPrize, unknownWay, wayTiles } from "./unlock.ts";
import { perGame } from "./memo.ts";
import { DAY_MAIN, type Gives, type Look, MINE_DAYS, STAKE, expected, fightPart, price } from "./graph.ts";
import { bestSeven, fits, gainWith, mergeGain, swapOn } from "./army.ts";
import { env, mindOf, note, seatOn } from "./mind.ts";
import { describeThing } from "./things.ts";
import { heroPrize, townPrize } from "./rivals.ts";
import { exposes } from "./race.ts";
import { WIN, beatsDelta, fightWorth, heroStake, takeDelta, winOf } from "../kingdom/win.ts";
import { FRONT, frontGain, frontOf, frontsOf } from "./campaign.ts";
import { musterWorth, takes, upgradeWorth } from "../kingdom/strategy.ts";
import { spareGarrison, townTroops } from "./garrison.ts";
import { victoryOf } from "./victory.ts";
import { grailTown } from "./grail.ts";
import { arrivalDay, homeDefender } from "./defenders.ts";

/** A town taken: a neutral one, a rival's (the game is won by taking them). */
export const TOWN_NEUTRAL = Number(env("FR_TOWN") ?? 20000);
export const TOWN_RIVAL = Number(env("FR_RIVALTOWN") ?? 40000);
/** A rival hero beaten, on top of its army. */
export const KILL = Number(env("FR_KILL") ?? 3000);
export const OTHERS_FIGHT = env("FR_OTHERS_FIGHT") === "1";
/** The troops waiting in a town (share of the main army) another hero fetches for the main one. */
export const COURIER = Number(env("FR_COURIER") ?? 0.1);
/**
 * PL_FERRY=1 (off): a courier's errand counts the main hero's trip it saves, and the main hero leaves the troops to a
 * courier already on its way. Battle of the Sexes seed 1 went from one rival town to three in 60 days, but the Fly A/B on
 * Golems Aplenty + Chasing a Dream (16 games each): 0 wins against 1, eliminations 14 against 18, first rival town median
 * day 40 against 31, towns lost with the army elsewhere 16 against 10 (loop 39, 2026-11-07): on small maps the main army
 * waits on a courier that is slower than its own walk, and the helpers run errands instead of scouting.
 */
/** PL_CHESTASTAKEN=0: a chest is priced for the main hero as experience even on a day it takes the gold (before 2026-11-26). */
const CHEST_AS_TAKEN = env("PL_CHESTASTAKEN") !== "0";
/** PL_DWELLINGS=0: off (see case 17). */
const DWELLINGS = env("PL_DWELLINGS") !== "0";
/** Weeks of its growth a dwelling's flag is worth: the days a mine counts for, at the army's worth beside its gold (0.35). */
const FLAG_WEEKS = DWELLINGS ? (MINE_DAYS / 7) * 0.35 : 0.3;
const FERRY = env("PL_FERRY") === "1";
/**
 * PL_ONEWAY=1 (OFF): the main hero does not go through a one-way monolith whose exit nobody of ours has seen, while
 * the kingdom has another hero to send. Written for Carpe Diem, Blue, seed 1 (tools/ai/bench, 2026-11-26): the main
 * hero went in on day 6 with 3,000 of troops for a "reach" of 99,000, came out in a pocket shut by guards, and said
 * "nothing worth the walk" from day 6 to day 18; the scout that followed it the same. Measured on 16 maps, 28 days: the
 * same map's one-way monoliths are its only ways to the rivals, the main heroes that went through on days 2-5 took
 * five rival towns by day 28 and with the rule none did (seats with a rival town taken: 20 without it, 15 with it).
 * The pocket is the rarer case; what a way into the unknown is worth to a main army is the open question.
 */
const ONE_WAY = env("PL_ONEWAY") === "1";
/** Days a monolith or gate that carried nobody is left alone (PL_DEADWAY, 0: tried again at once). */
const DEAD_WAY = Number(env("PL_DEADWAY") ?? 7);
/** PL_FERRIED=1: the main hero leaves a town further than today's walk to a courier, and a courier leaves one within a day's flight of the main hero to it (as before 2026-11-06 night). */
const FERRIED = env("PL_FERRIED") === "1";
/**
 * Troops a town holds that the main army has no room for, as a second army for `h` (heroes.ts STRIKE): 0 when they
 * aren't worth one. (Sands of Blood, seed 1, 2026-11-04: Tan's Castle held 75,000 of Castle troops; its Necropolis main
 * hero, 7 slots full, couldn't take them, it was too near for a courier to fetch them, and they sat there while the
 * last rival held on.)
 */
export function secondArmy(s: AdventureState, w: World, h: Hero, o: AdvObject, m: Hero | undefined): number {
  if (!SECOND || !m || h.id === m.id) return 0;
  const spare = spareGarrison(s, w, h.owner, o);
  // (The main hero where no courier walks (another island, a pocket beyond a guarded monolith): the town's spare troops
  // are a second army whole. The Five Rings seed 1, 2026-11-07: Teal's main hero stood trapped from day 1 while the
  // town's garrison grew to 10,700 under helpers of 60 and 1,950 that could not bring it.)
  if (!courierReaches(w, o, m, s)) return spare >= SECOND * armyGold(w, m.army) ? spare : 0;
  // (PL_SWAP: what the main army would not lead after a visit of its own, the best seven of its army and the town's
  // (army.ts), is nobody's: those stacks, as far as the town can spare them and this hero's best seven take them.
  // The rule below asks for a town that can spare all it has, and a town keeps its gate guard against an unseen scout
  // (garrison.ts): on every row of the Viking record the spare part was some 630 short of the whole, London 110,381
  // of 111,010, Taranto 169,980 of 170,615, so no second army ever formed where a courier could walk.)
  if (swapOn(h.owner)) {
    const troops = townTroops(s, o);
    const led = new Set(bestSeven(w, m.army, troops).map((x) => x.creature));
    const rest = Math.min(spare, gainWith(w, h.army, troops.filter((x) => x && !led.has(x.creature))));
    return rest > 0 && armyGold(w, h.army) + rest >= SECOND * armyGold(w, m.army) ? rest : 0;
  }
  if (spare < armyGold(w, o.town!.garrison)) return 0;
  let free = m.army.filter((x) => !x).length;
  const own = o.town!.garrison.filter((x) => x && h.army.some((y) => !y || y.creature === x.creature)).sort((a, b) => armyGold(w, [b]) - armyGold(w, [a]));
  let left = 0;
  for (const x of own) {
    if (m.army.some((y) => y?.creature === x!.creature)) continue;
    if (free > 0) free--;
    else left += armyGold(w, [x]);
  }
  return left > 0 && armyGold(w, h.army) + left >= SECOND * armyGold(w, m.army) ? left : 0;
}

/**
 * Whether a courier can bring town `o`'s troops to `m`: same landmass (fast path), or across sea/portals via
 * `routesOf` (cached per day/town/destination landmass) when `s` is supplied. Trapped islands with no boat/shipyard
 * still return false.
 */
export function courierReaches(w: World, o: AdvObject, m: Hero, s?: AdventureState): boolean {
  if (env("FR_COURIERLAND") === "0") return true;
  const r = landRegions(w);
  const gate = visitTile(w, o);
  const mTile = w.index(m.x, m.y, m.z);
  const a = r[gate];
  if (a >= 0 && a === r[mTile]) return true;
  if (!s || gate < 0 || mTile < 0 || o.owner !== m.owner) return false;
  const memo = perGame(w, "courierSea", () => ({ day: -1, by: new Map<string, boolean>() }));
  if (memo.day !== s.day) (memo.by.clear(), (memo.day = s.day));
  const key = `${o.owner}:${o.id}:${r[mTile]}:${m.z}`;
  const hit = memo.by.get(key);
  if (hit !== undefined) return hit;
  const N = w.size, A = N * N;
  const probe: Hero = { ...m, x: gate % N, y: Math.floor((gate % A) / N), z: Math.floor(gate / A), boat: undefined, movement: m.maxMovement };
  const ok = routesOf(s, w, probe).paths.has(mTile);
  memo.by.set(key, ok);
  return ok;
}
/** A second army's share of the main one (heroes.ts STRIKE, read here too to keep the import ring away). */
const SECOND = Number(env("FR_STRIKE") ?? 0.25);
const [HOME_TROOPS, FERRY_GAIN] = [env("PL_HOMETROOPS") === "1", env("PL_FERRYGAIN") === "1"];
/** The share of its army the main hero may lose in a fight with a guard (a bank: 0.1 less). */
export const MAIN_SHARE = Number(env("FR_SHARE") ?? 0.6);
/** FR_BREAKS=0: a guarded garrison is worth nothing (as before 2026-11-03: never attacked). */
const BREAKS = env("FR_BREAKS") !== "0";
/** FR_WAYNEAR=1: a monolith in reach with an unseen exit is worth the black land too (not only one behind a guard). */
const WAY_NEAR = env("FR_WAYNEAR") === "1";
/** A way into the unknown priced by the hero's price of the shroud (finding rivals included); PL_FIND=0 turns it off.
 * (On by default since 2026-11-07: every loop and batch since loop 1 ran with PL_FIND=1, the game in the browser without.) */
const FIND = env("PL_FIND") !== "0";

/** What lies beyond these tiles (unlock.ts), for the main hero once its routes are known. */
export function beyond(l: Look, opening: () => Set<number>, what: string, area = false): number {
  if (!l.routes || !l.through) return 0;
  return opens(l.s, l.w, l.h, l.routes, l.through, opening, what, area);
}


/** What beating this guard is worth to the hero (experience less the troops it costs), or undefined if it loses. */
/** The chance of beating a guard, over the band it is seen by, whether the fight would be taken or not. */
export function guardChance(l: Look, g: AdvObject): number {
  const outs = monsterOutcomes(l.s, l.w, l.h, g);
  return outs.reduce((a, o) => a + (o.p ?? (o.win ? 1 : 0)), 0) / Math.max(1, outs.length);
}
/** The share of the army the forecast gives a won fight with this guard, over its band (the diary's line). */
export function guardShare(l: Look, g: AdvObject): number {
  const outs = monsterOutcomes(l.s, l.w, l.h, g);
  return outs.reduce((a, o) => a + (o.clean ?? o.share), 0) / Math.max(1, outs.length);
}
/** The forecast for the fight at a bank the kingdom has looked at (the diary's line): its chance, a win's share of the army. */
export function bankChance(l: Look, o: AdvObject): { p: number; share: number } | undefined {
  const bank = BANKS[`${o.type}:${o.subid}`];
  const known = bankKnown(o, l.h.owner);
  if (!bank || !known || known.cleared) return undefined;
  const out = fightOutcome(l.s, l.w, l.h, known.guards, o.id, !bank.ordinary);
  return { p: out.p ?? (out.win ? 1 : 0), share: out.clean ?? out.share };
}

/** A hero as it is at dawn, its whole day's movement in hand: what a place that takes the day would give it (arrive.ts digsHere). */
export const atDawn = (h: Hero): Hero => (h.movement >= h.maxMovement ? h : ({ ...h, movement: h.maxMovement } as Hero));

/** The chance the plan gives a siege of a town that isn't ours, its keeper as the plan expects it (the diary's line beside the fight). */
export function siegeChance(l: Look, o: AdvObject): number {
  const { s, w, h } = l;
  const keeper = homeDefender(s, w, o, 1, h.owner);
  const stacks = siegeStacks(s, w, o, keeper);
  if (!stacks.length) return 1;
  const outs = townOutcomes(s, w, h, o, keeper);
  return outs.filter((x) => x.win).length / Math.max(1, outs.length);
}

export function guardValue(l: Look, g: AdvObject): number | undefined {
  const known = l.guards.get(g.id);
  if (known !== undefined) return Number.isNaN(known) ? undefined : known;
  // The main hero: its expected worth over the band (graph.ts expected), weighed against the kingdom's worth.
  if (l.main) {
    const outs = monsterOutcomes(l.s, l.w, l.h, g);
    const passed = !!l.through?.(visitTile(l.w, g));
    // (The map's monster to beat is the prize itself: victory.ts.)
    // (And a road it stands on that runs on into the black land, to a kingdom looking for a town: unlock.ts roadAhead.)
    let road = 0;
    if (townlessPrize(l.s, l.w, l.h.owner)) for (const k of guardTiles(l.w, g)) road = Math.max(road, roadAhead(l.s, l.w, l.h.owner, k));
    const far = road + (passed ? 0 : beyond(l, () => guardTiles(l.w, g), `g${g.id}`)) + victoryOf(l.s, l.h, g) + (joins(l.w, l.h, g) ? bandLow(bandTop(g.amount ?? 1)) * priceOf(l.w, g.subid) : 0);
    // (Less what beating it opens for the rivals: a way to a town of ours, race.ts exposes.)
    const open = exposes(l.s, l.w, l.h, g, l.routes?.get(visitTile(l.w, g))?.cost ?? 0);
    const each = chances(l.w, l.h, outs);
    const v = fightValue(l, each, far, waited(l, outs)) - open;
    // (A guard the routes pass anyway is a price on the way, whatever its sign; one to be gone for must pay.)
    const bar = seatOn(GUARD_BAR > 0, l.h.owner, "GUARDBAR") ? GUARD_BAR : 0;
    const ok = (passed || v > 0) && (!bar || each.filter((o) => o.win).length >= bar * each.length);
    if (env("FR_DEBUG")) note(l.s, l.h.owner, `  guard ${g.id} ${l.w.creatures[g.subid]?.name} x${g.amount}: won ${outs.filter((o) => o.win).length}/${outs.length} lost ${Math.round(outs.reduce((a, o) => a + o.lost, 0) / outs.length)} xp ${Math.round(outs.reduce((a, o) => a + o.xp, 0) / outs.length)} opens ${Math.round(far)}${open ? ` exposes ${Math.round(open)}` : ""} -> ${ok ? Math.round(v) : "no"} (p ${(each.filter((o) => o.win).length / Math.max(1, each.length)).toFixed(2)}${ok ? "" : `, v ${Math.round(v)}`})`);
    l.guards.set(g.id, ok ? v : NaN);
    return ok ? v : undefined;
  }
  // (Another hero: the band's top, fought only when it costs next to nothing and FR_OTHERS_FIGHT says so.)
  const out = againstMonster(l.s, l.w, l.h, g);
  const v = out.win ? fightPart(l.goals, out) : NaN;
  const ok = out.win && OTHERS_FIGHT && out.share < 0.08;
  l.guards.set(g.id, ok ? v : NaN);
  return ok ? v : undefined;
}

/**
 * What a fight of the main hero's over its outcomes is worth: with the objective (PL_WIN, PL_GUARDWIN=0 off), by the
 * chance of winning the game it moves, the prize as army (its unit) with each win and the whole army gone with each
 * loss, as a rival's fight is priced (heroes.ts); else in gold with the stake. Ascension seed 1 day 26, 2026-11-06:
 * the main army of 18,500, won on 3 of 4 counts against nine Champions at a mean loss of 11,700, took the fight for
 * a prize of 9,000 and lost; a quarter's chance of the whole army on day 26 is most of the game, not 4,600 of gold.
 */
export function fightValue(l: Look, outs: { win: boolean; xp: number; lost: number; dealt?: number }[], prize: number, later?: { win: boolean; xp: number; lost: number; dealt?: number }[]): number {
  // (PL_MAINSURE=1: a fight the main army loses on any count is not taken, whatever the prize. Chasing a Dream seed 1
  // day 39, 2026-11-07: the main army of 8,400 fought 35 Steel Elves "won 2/4, opens 27,750 -> +7,800" and was gone;
  // four such fights before it took 10,000 to 980; replayed with the rule it waited, grew to 24,000 and won at 4/4 on
  // day 44. Yet the Fly A/B (16 games each): 0 wins against 3, eliminations 12 against 18, first rival town median
  // day 44 against 35, army crashes 17 against 32. The careful main dies less and conquers less; the gambles priced
  // by the chance of winning stay (as the horizon model's test did, kingdom/win.ts PL_WINGROWTH). OFF.)
  if (MAIN_SURE && l.main && outs.some((o) => !o.win)) return -armyGold(l.w, l.h.army);
  if (WIN && GUARD_WIN) {
    const win = winOf(l.s, l.w, l.h.owner);
    const worth = (o: typeof outs) => fightWorth(win, o, { army: prize }, armyGold(l.w, l.h.army), 0, l.goals.xp, heroStake(win, l.h.experience, l.goals.xp), !!l.s.players[l.h.owner].noTown) - tempo(l, o);
    const now = worth(outs);
    if (!later) return now;
    // (PL_WAIT: less what the same fight gains by being fought a week on.)
    const then = worth(later);
    return then > now ? now - (then - now) : now;
  }
  return expected(l.goals, outs, prize, armyGold(l.w, l.h.army) * l.goals.loss + STAKE, l.wealth);
}
const GUARD_WIN = env("PL_GUARDWIN") !== "0";
/**
 * PL_WAIT (days; 0: off, as before 2026-11-26): a guard and what it guards are still there next week, and the army
 * that comes back is larger: so a fight today is worth what it has over the same fight then. Its outcomes are priced
 * a second time at the chances the army would have with the kingdom's other troops joined and what its towns make in
 * those days (the forecast's chance is about logistic in the armies' ratio: WAIT_K to the ratio's logarithm), and what
 * that fight is better by comes off today's. With the chance nearly sure a week on, a loss today counts twice and the
 * prize by twice the chance less one: a fight worth its stake is taken from three chances in four, one worth a third
 * of it from seven in eight; a kingdom that cannot grow (no town, or all it has in this army) fights at its plain
 * odds. Before, a prize large beside the army (the land a guard opens, a monolith's far side) bought a long shot:
 * tools/ai/bench, 2026-11-26, 16 maps: 24 main armies lost to guards in 28 days, most in the first two weeks, when an
 * army is a few thousand and next week's is twice that.
 */
const WAIT = Number(env("PL_WAIT") ?? 7);
const WAIT_K = Number(env("PL_WAITK") ?? 4);
function waited(l: Look, outs: Outcome[]): Outcome[] | undefined {
  if (!l.main || !WIN || !seatOn(WAIT > 0, l.h.owner, "WAIT")) return undefined;
  const army = armyGold(l.w, l.h.army);
  if (army <= 0) return undefined;
  const me = winOf(l.s, l.w, l.h.owner).me;
  const g = (Math.max(army, me.army) + Math.max(0, me.income) * WAIT) / army;
  if (!(g > 1.01)) return undefined;
  const up = WAIT_K * Math.log(g);
  return chances(l.w, l.h, outs, (p) => {
    const q = Math.min(0.999, Math.max(0.001, p));
    return 1 / (1 + Math.exp(-(Math.log(q / (1 - q)) + up)));
  });
}
/**
 * PL_TEMPO (days; 0: off): what the main army's losses cost beyond the troops' price, the days until the kingdom has
 * such an army in the field again, at the price of the main hero's day (graph.ts DAY_MAIN): the whole of them with a
 * lost fight, and by the square of the share lost with a won one (a tenth lost is next week's growth, half the army is
 * most of the wait). The kingdom's chance (kingdom/win.ts) counts an army at its price in gold, a small part of a
 * kingdom's strength early on, so a long shot at a large prize was cheap: but while the main army is gone nothing is
 * taken, and a prize behind a guard is still there next week.
 */
const TEMPO = Number(env("PL_TEMPO") ?? 0);
function tempo(l: Look, outs: { win: boolean; lost: number }[]): number {
  if (!l.main || !seatOn(TEMPO > 0, l.h.owner, "TEMPO") || !outs.length) return 0;
  const army = armyGold(l.w, l.h.army);
  if (army <= 0) return 0;
  let share = 0;
  for (const o of outs) share += o.win ? Math.min(1, o.lost / army) ** 2 : 1;
  return (share / outs.length) * TEMPO * DAY_MAIN;
}
const BREAK_FRONT = env("PL_BREAKFRONT") !== "0";
/** PL_MAINSURE=1: the main army takes no guard fight it loses on any count (tried 2026-11-07, conquers less; off). */
const MAIN_SURE = env("PL_MAINSURE") === "1";

/** FR_PASS: the share of the hero's army a fight on the way may cost for the routes to go on past it. */
export const PASS_SHARE = Number(env("FR_PASS") ?? 0.3);
/**
 * Whether the main hero's routes go on past a guard, by the fight's outcomes over the band the guard is seen by: won
 * at every count, at a cost within PASS_SHARE of the army. PL_PASSODDS (0: that alone): or, the fights foreseen, by
 * their chances: the counts are equally likely, so the chance to win is the mean of theirs and the cost the mean of
 * theirs (a win's losses, a loss's all); the routes go on when that chance is at the bar the fights themselves are
 * held to and the cost within the share. The owner's Province seat, seed 1, 2026-11-12: 20-49 Mages by the gate home, won
 * for sure at three counts and at 0.68 at the fourth, a fifth of the army their price: the routes stopped there, and
 * the main army of 23,000 stood a week on the far side of 25,000 waiting troops.
 */
const PASS_ODDS = env("PL_PASSODDS") !== "0";
const PASS_WIN = Number(env("FR_FORESEEWIN") ?? 0.7);
export function passes(outs: Outcome[], army: number): boolean {
  if (outs.every((o) => o.win)) return outs.reduce((a, o) => a + o.lost, 0) / outs.length <= PASS_SHARE * army;
  if (!PASS_ODDS || outs.some((o) => o.p === undefined)) return false;
  return outs.reduce((a, o) => a + o.p!, 0) / outs.length >= PASS_WIN && outs.reduce((a, o) => a + (o.win ? o.share : (o.risk ?? 1)), 0) / outs.length <= PASS_SHARE;
}
/**
 * A rival's garrison on the way: what going through costs the hero (nothing when it stands empty, the troops the fight
 * takes when it is held and won cheaply), or undefined when the routes stop there. A hero of ours walks into a rival's
 * garrison as into a guard: empty, it changes hands; held, the fight is on its tile. (Darwin's Prize: each corner's way
 * out is a garrison, a rival's once the rival took it.)
 */
export function garrisonToll(l: Look, o: AdvObject): number | undefined {
  const known = l.guards.get(o.id);
  if (known !== undefined) return Number.isNaN(known) ? undefined : known;
  const stacks = (o.army ?? []).filter((x): x is ArmySlot => !!x && x.count > 0);
  let v: number | undefined = 0;
  if (stacks.length) {
    const outs = bandedOutcomes(l.s, l.w, l.h, stacks, o.id);
    const lost = outs.reduce((a, x) => a + x.lost, 0) / outs.length;
    v = outs.every((x) => x.win) && lost <= PASS_SHARE * armyGold(l.w, l.h.army) * (l.main ? 1 : 0.1) ? -lost : undefined;
  }
  l.guards.set(o.id, v ?? NaN);
  return v;
}
/** A rival's garrison (not ours, not an ally's) on this tile, if one stands there. */
export function rivalGarrisonAt(l: Look, i: number): AdvObject | undefined {
  const o = l.w.visitBy[i] ? l.s.objects[l.w.visitBy[i] - 1] : undefined;
  return o && (o.type === Obj.GARRISON || o.type === Obj.GARRISON2) && o.owner !== l.h.owner && !allied(l.s, o.owner, l.h.owner) && !l.w.heroAt[i] ? o : undefined;
}

/** Whether the walk from `start` to `to` along `paths` meets a guard or monster guardValue turns down. */
export function refusedOnWay(l: Look, paths: Map<number, { prev: number }>, start: number, to: number): boolean {
  for (let k = to, n = 0; k >= 0 && k !== start && n < 512; k = paths.get(k)?.prev ?? -1, n++) {
    const at = l.w.visitable(l.s, k);
    const g = l.w.guardedBy[k] ? l.s.objects[l.w.guardedBy[k] - 1] : at?.type === Obj.MONSTER ? at : undefined;
    if (g && guardValue(l, g) === undefined) return true;
    const r = rivalGarrisonAt(l, k);
    if (r && garrisonToll(l, r) === undefined) return true;
  }
  return false;
}

/** A descriptor's answer: what the thing gives, and whether a worth below nothing counts as nothing. */
export interface Described {
  gives: Gives;
  /** The visit is worth nothing rather than less (its parts are weighed together). */
  floor?: boolean;
}

/** What reaching this object is worth to the hero, in gold (0: nothing). */
export function objectValue(l: Look, o: AdvObject): number {
  const d = describe(l, o);
  if (!d) return 0;
  const v = price(l.goals, d.gives);
  return d.floor ? Math.max(0, v) : v;
}

/** What reaching this object brings the hero (undefined: nothing, or not to be gone to), the map's victory too. */
export function describe(l: Look, o: AdvObject): Described | undefined {
  const d = describeOwn(l, o);
  const victory = victoryOf(l.s, l.h, o);
  if (!victory) return d;
  // (Nothing else there: worth going to only when it's ours, the town the artifact is brought to; a rival's thing
  // undescribed is one the hero can't take.)
  if (!d) return o.owner === l.h.owner ? { gives: { victory } } : undefined;
  return { ...d, gives: { ...d.gives, victory } };
}

function describeOwn(l: Look, o: AdvObject): Described | undefined {
  const { s, w, h } = l;
  if (o.owner >= 0 && allied(s, o.owner, h.owner) && o.type !== Obj.TOWN) return undefined;
  // (A way visited that carried nobody (a hero on its exit, which the view may not show): not again for a week. Race for
  // Ardintinny seed 1, 2026-11-07: Red's main army of 110,000 walked to a one-way monolith priced at the whole shroud
  // beyond, days 42-46, and nothing happened each time; Orange's scout stood on its exit.)
  if ((o.type === 43 || o.type === 45 || o.type === 103) && s.day - (mindOf(s, h.owner).ways?.[o.id] ?? -99) < DEAD_WAY) return undefined;
  // (A monolith or gate to somewhere nobody has seen: unlock.ts.)
  // (PL_FIND: the black land it leads into priced as sight is, by the hero's price of a tile, which carries the towns
  // of rivals nobody has seen (unlock.ts hiddenTowns): the way to a rival is worth what finding it is. Arrogance, seed 1,
  // 2026-11-06: Red held the whole surface from day 72 with 127,000, Teal the underground with 107,000; neither went
  // through a Subterranean Gate in 84 days, its far side priced as plain shroud and only with FR_WAYNEAR.)
  const tiles = FIND ? wayTiles(s, w, h, o) : 0;
  // (PL_ONEWAY: a one-way monolith nobody has seen the far end of is a scout's to try, not the main army's: what
  // comes out the other side cannot come back, be joined by the week's troops or stand by its towns.)
  if ((tiles || WAY_NEAR) && o.type === 43 && l.main && seatOn(ONE_WAY, h.owner, "ONEWAY") && mapHeroesOf(s, h.owner).length > 1) return undefined;
  if (tiles) return { gives: { sight: tiles } };
  const way = WAY_NEAR ? unknownWay(s, w, h, o) : 0;
  if (way) return { gives: { opens: way } };
  // (A configurable place with nothing for this hero now: had already, or a shrine's spell it can't learn. Province,
  // 2026-11-04: two heroes went back to a Shrine of Magic Mystery every day for a spell they couldn't learn.)
  if (rewardOpen(s, w, atDawn(h), o) === false) return undefined;
  // (The things with handlers of their own: things.ts.)
  const thing = describeThing(l, o);
  if (thing) return { gives: thing, floor: true };
  const share = (n: number) => (l.main ? n : n * 0.6);
  switch (o.type) {
    case Obj.RESOURCE: {
      const res = [0, 0, 0, 0, 0, 0, 0];
      res[o.subid] = o.amount ?? (o.subid === 6 ? 750 : 5);
      return { gives: { res } };
    }
    case Obj.MINE: {
      if (o.owner === h.owner) return undefined;
      const r = o.subid >= 7 ? -1 : o.subid;
      if (r < 0) return undefined;
      const daily = [0, 0, 0, 0, 0, 0, 0];
      daily[r] = r === 6 ? 1000 : r === 0 || r === 2 ? 2 : 1;
      const guards = (o.army ?? []).filter((x): x is ArmySlot => !!x);
      if (!guards.length) return { gives: { daily } };
      const out = fightOutcome(s, w, h, guards, o.id);
      if (!out.win || out.share > (l.main ? 0.5 : 0.08)) return undefined;
      return { gives: { xp: out.xp, lost: out.lost, daily } };
    }
    case Obj.MONSTER:
      return undefined;
    case Obj.TOWN: {
      // (The Grail carried home: the monument built as the hero walks in, plan/grail.ts.)
      const monument = grailTown(h, o);
      if (monument) return { gives: monument };
      if (o.owner === h.owner) {
        // Home: the main hero takes the troops waiting there and buys the week's; another one hasn't much to do.
        // (PL_SWAP: what the town's troops add to the best seven stacks of the two, as the hero takes them, garrison.ts takeTown.)
        const g = swapOn(h.owner) ? gainWith(w, h.army, townTroops(s, o)) : armyGold(w, townTroops(s, o).filter((x) => x && h.army.some((y) => !y || y.creature === x.creature)));
        // (With another hero of ours to bring them, the main hero's days are its fights', not the road
        // home: the troops are the courier's errand, and the main hero takes them only on today's walk. The owner's Province
        // game: Victoria never went home, Bertram, level 1, brought the troops.)
        // (Unless the main hero has nothing else to do: the owner's Province seat, seed 1, 2026-11-05, Melchior, 16,800 strong,
        // stood nine days in its emptied corner while 25,000 of the town's troops waited.)
        // (Not when a hero of ours already stands there: it holds the town and carries nothing; plan engine, PL_MERGE.)
        const held = env("PL_MERGE") !== "0" && !!w.heroAt[visitTile(w, o)];
        // (The main hero counts only what it may take: not what holds the town, garrison.ts.)
        const mine = Math.min(g, spareGarrison(s, w, h.owner, o));
        // (The troops are worth the walk whoever makes it: the main hero's rate (troops over its days there) competes
        // with its fights, and a courier's walk is priced below. Before, the main hero left any town further than
        // today's walk to a courier, and the courier left any town within a day's flight of the main hero to it: Darwin's
        // Prize seed 1, days 120-134, 2026-11-06, Green's three garrisons held 525,000 while its main hero led 60 and
        // Red, 95,000, took no town either; PL_FERRIED=1 restores it.)
        // (Or a courier is already bound for the town (its target from a day before): the main hero's walk home would
        // waste both. Battle of the Sexes seed 1, 2026-11-07: Blue's main army walked five days home for 38,000 of
        // troops and five back, twice, while three helpers scouted; a courier had set out for them on day 35 and
        // dropped the errand for a search the next day.)
        const ferried = (FERRIED || (FERRY && l.ferry?.has(visitTile(w, o)))) && !l.idle && !held && mapHeroesOf(s, h.owner).length > 1 && courierReaches(w, o, h, s) && (l.routes?.get(visitTile(w, o))?.cost ?? Infinity) > h.movement;
        // (PL_HOMETROOPS: and what they add to the campaign, the odds the best seven of the army and the town's troops add
        // against the front by its worth, as a helper's troops brought to the main hero are priced (heroes.ts). Viking
        // seed 1 from day 62, 2026-11-28: Spain's towns held 1,971k on day 122, 431k of it free to take, the main army
        // 169k; troops alone are priced by the guards they open, and late in a game there are none left.)
        const take = mine > 0.1 * armyGold(w, h.army) && !ferried ? mine : 0;
        const lift = take > 0 && FRONT && seatOn(HOME_TROOPS, h.owner, "HOMETROOPS") ? frontGain(s, w, h.owner, h, bestSeven(w, h.army, townTroops(s, o))) : 0;
        // (The grand strategy's muster, kingdom/strategy.ts: while the main hero gathers, a town's troops are worth their
        // share of the war to walk to, whoever else is bound for them. Upgrades are priced separately so an upgradeable
        // stack does not override the garrison's `take` threshold or pull the main hero back for unaffordable stacks.)
        const muster = l.main ? musterWorth(s, w, h.owner, Math.min(mine, gainWith(w, h.army, townTroops(s, o))), true) : 0;
        const up = l.main ? upgradeWorth(s, w, h.owner, h, o) : 0;
        if (l.main) return { gives: { troops: muster > 0 ? mine : take, town: l.leashed === o.id ? 0 : (l.calls.get(o.id) ?? 0), opens: yardValue(l, o), ...(lift + muster + up > 0 ? { worth: lift + muster + up } : {}) } };
        // Another hero fetches them for the main one when they are worth it and the main hero is more than a day away.
        const m = l.mainHero;
        // Troops the main army has no room for are a second army's (heroes.ts STRIKE): the hero that takes them fights
        // with them. (Sands of Blood, seed 1, 2026-11-04: Tan's Castle held 75,000 of Castle troops; its Necropolis main
        // hero, 7 slots full, couldn't take them, it was too near for a courier to fetch them, and they sat there while the
        // last rival held on.)
        const left = secondArmy(s, w, h, o, m);
        if (left > 0) return { gives: { troops: left } };
        // (A courier is priced by the spare part, as it takes it (heroes.ts arrive, garrison.ts takeTown). All-or-nothing here,
        // with every town held against an unseen scout (garrison.ts PL_SCOUT), sent no courier anywhere: the owner's Key to
        // Victory replay, 2026-11-06, the main army 15,100 by day 26 (30,000 before) and his second game's main hero lost.)
        // (PL_SWAP: a courier's load is worth what it adds to the main army when the two meet, the best seven of both
        // again (army.ts merged): troops the main army has no use for are no errand, those it has are one whatever
        // the courier itself walked in with, its own weak stacks left in the garrison for them.)
        const swap = swapOn(h.owner) && !!m;
        const load = swap ? Math.min(spareGarrison(s, w, h.owner, o), Math.max(0, gainWith(w, m!.army, bestSeven(w, h.army, townTroops(s, o))) - gainWith(w, m!.army, h.army))) : mine;
        const mainGold = m ? armyGold(w, m.army) : 0;
        if (!m || load < COURIER * mainGold) return { gives: { opens: yardValue(l, o) } };
        // Loaded courier: once already carrying a full shipment for the main hero, do not turn away from it to vacuum smaller garrisons.
        const carrying = mergeGain(w, m, h);
        const closerToMain = h.z === m.z && o.z === m.z && Math.max(Math.abs(o.x - m.x), Math.abs(o.y - m.y)) < Math.max(Math.abs(h.x - m.x), Math.abs(h.y - m.y));
        if (carrying >= COURIER * mainGold && !closerToMain && load <= carrying) return { gives: { opens: yardValue(l, o) } };
        // (Away: not standing in the town itself (with PL_FERRIED, further than a day's flight as the crow flies).)
        const away = FERRIED ? Math.max(Math.abs(m.x - o.x), Math.abs(m.y - o.y)) * 100 > m.maxMovement || m.z !== o.z : w.heroAt[visitTile(w, o)] !== m.id + 1;
        if (!away || !courierReaches(w, o, m, s)) return undefined;
        // (And what the walk saves: the main army would fetch them itself, its campaign's rate over the round trip
        // as the crow flies (PL_FERRY=1; off: the troops alone). Battle of the Sexes seed 1, above: the errand at 15,700
        // lost to a scout's search at 30,000 while the main army's own trip cost ten days of a 7,000-a-day campaign.)
        const trip = FERRY ? 2 * Math.max(1, (Math.max(Math.abs(m.x - o.x), Math.abs(m.y - o.y)) * 100) / Math.max(1, m.maxMovement)) : 0;
        const saved = trip ? Math.max(0, frontOf(s, w, h.owner, m)?.rate ?? 0) * trip : 0;
        // (PL_FERRYGAIN: and the odds the load adds to that leader's campaign, as the leg that brings it is priced (heroes.ts
        // "brings troops"): the fetching leg was priced by the troops' guard price alone, none late in a game. Viking seed 4,
        // day 121 (2026-11-28): Norway and Spain each held 1.6M in towns against under 300k led.)
        const fetchLift = seatOn(FERRY_GAIN, h.owner, "FERRYGAIN") && FRONT ? frontGain(s, w, h.owner, m, bestSeven(w, m.army, townTroops(s, o))) : 0;
        // (And the load's share of the war, the muster: kingdom/strategy.ts.)
        return { gives: { troops: 0.8 * (swap ? load : g), worth: saved + fetchLift + musterWorth(s, w, h.owner, load) } };
      }
      // Someone else's: taken if the siege, played out, is won (a rival's towns are the game: they count double).
      // (Held by its garrison's hero, else a rival army that walks home before ours gets there: defenders.ts.)
      const keeper = homeDefender(s, w, o, arrivalDay(h, l.routes?.get(visitTile(w, o))?.cost ?? 0), h.owner);
      const out = againstTown(s, w, h, o, keeper);
      if (!out.win || out.share > (l.main ? 0.6 : 0.05)) return undefined;
      const rival = o.owner >= 0 && !allied(s, o.owner, h.owner);
      // (The grand strategy, kingdom/strategy.ts: the main army goes for the towns of the war it is on, and for what is cheap.)
      if (l.main && rival && !takes(s, w, h.owner, h, o, armyGold(w, siegeStacks(s, w, o, keeper)))) return undefined;
      // (PL_WIN: the town by the chance it moves (its income ours, the rival's no more; the rival gone with its last), kingdom/win.ts.)
      if (WIN) {
        const win = winOf(s, w, h.owner);
        return { gives: { xp: out.xp, lost: out.lost, town: win.value(takeDelta(s, w, h.owner, o)), rival: keeper ? win.value(beatsDelta(s, w, h.owner, keeper)) : 0 } };
      }
      return { gives: { xp: out.xp, lost: out.lost, town: townPrize(s, w, h.owner, o, rival ? TOWN_RIVAL : TOWN_NEUTRAL), rival: keeper ? heroPrize(s, w, h.owner, keeper, 0) : 0 } };
    }
    case 10: {
      // A Keymaster's Tent: the key, worth what the gates of its colour open.
      if (s.players[h.owner].keys?.includes(o.subid)) return undefined;
      const gates = gateTiles(s, w, o.subid);
      const d = { gives: { worth: 300 + (gates.size ? 1200 : 0), opens: gates.size ? beyond(l, () => gates, `k${o.subid}`) : 0 } };
      if (env("FR_DEBUG")) note(s, h.owner, `  tent ${o.subid} for ${h.name}: ${Math.round(price(l.goals, d.gives))}`);
      return d;
    }
    case 9:
    case 212:
      // A border guard or gate with its key in hand: the way through, worth what it opens.
      if (o.subid === 1001 || o.subid === 1000) return { gives: { worth: share(Math.max(0, objectWorth(s, w, h, o, []))) } };
      // (A gate with its key in hand is no place to go to: the routes run through it, movement.ts garrisonPass. A Border
      // Guard is: the visit takes it off the map.)
      if (o.type === 212) return undefined;
      return locked(s, w, h, o) ? undefined : { gives: { worth: 800, opens: beyond(l, () => new Set([visitTile(w, o)]), `b${o.id}`) } };
    case Obj.TREASURE_CHEST:
      // (The main hero takes the experience, 500-1500, when it does: heroes.ts aiChestXp, the day's choice.)
      return l.main && (h.aiChestXp || !CHEST_AS_TAKEN) ? { gives: { xp: 1000 } } : { gives: { res: [0, 0, 0, 0, 0, 0, 1500] } };
    case 8:
      // A free boat: worth the coasts it reaches (a scout on a ship, the owner).
      if (h.boat !== undefined || isAirship(o) || o.carriedBy !== undefined || !l.routes) return undefined;
      // (Not for the main hero while its campaign goes by land: the plan picks the theatre. Darwin's Prize, seed 1,
      // 2026-11-06: Blue's main army boarded a boat every other day for its coasts, saw nothing to do at sea, came
      // ashore for the town's troops, and boarded again: forty days, and Blue's 930,000 never went to war.)
      // (And not at all while the war is fought on land: aboard with nothing to do at sea, the campaign saw no front from
      // the water and the boat was the day's best again; the main army stayed at sea for weeks.)
      if (l.mainHero?.id === h.id && FRONT) return undefined;
      // (Nor for any hero while boats are a step of the road map not yet taken (PL_BOATS=1 turns them on): the coasts a
      // boat reaches were priced in one sum, the walk aboard found each of them worth less than the land and came ashore
      // the next day; Darwin's Prize seed 3 days 90-97, 2026-11-06 (sim records): Orange's helpers boarded every boat
      // they passed and lost two days each time.)
      if (env("PL_BOATS") !== "1") return undefined;
      return { gives: { opens: sails(s, w, h, l.routes, visitTile(w, o)) } };
    case Obj.SHIPYARD:
      // A shipyard: flagged, and a boat built there worth the coasts it reaches (the guard at the yard gets that too).
      return { gives: { worth: share(Math.max(0, objectWorth(s, w, h, o, []))), opens: yardValue(l, o) } };
    case Obj.CAMPFIRE:
      return { gives: { res: [0, 0, 0, 0, 0, 0, 500], worth: 5 * 300 } };
    case Obj.GARRISON:
    case Obj.GARRISON2: {
      // A guarded garrison: a break (2026-11-03). Its guards, seen by their bands, fought when 3 of 4 counts in
      // them are won; worth what it opens, the black land behind it counted tile by tile (a new area to explore).
      const guards = (o.army ?? []).filter((x): x is ArmySlot => !!x && x.count > 0);
      if (o.owner === h.owner || !guards.length) return { gives: { worth: Math.max(0, objectWorth(s, w, h, o, [])) } };
      if (!BREAKS || !l.main) return undefined;
      // (Priced as a guard is: its expected worth over the band's outcomes, the army staked on each loss. Darwin's
      // Prize seed 2 day 49, 2026-11-06 (sim records): won on 3 of 4 counts, a main army of 67,000 broke at a garrison
      // of Halberdiers, Marksmen and Griffins and came out with 39,000.)
      const outs = bandedOutcomes(s, w, h, guards, o.id);
      // (And the campaign's stake behind it: the rivals whose way goes through this garrison first (campaign.ts gate),
      // each by its odds once the garrison is passed. PL_BREAKFRONT=0: the map's things behind it alone. The owner's Province
      // seat, seed 1, 2026-11-12, day 42: the main army of 57,000 at the garrison between it and the last two rivals,
      // "won 3/4, opens 5,215 -> no"; the campaign's search through it stood first on the hero's list at 5,962 a day,
      // the walk was refused at the garrison every morning, and the army went for a 4,000 chest; no third town by
      // day 42 in eight seeds, where the owner had won the map on day 37.)
      const won = outs.filter((x) => x.win).length / outs.length;
      const stake = BREAK_FRONT && won > 0 ? frontsOf(s, w, h.owner, h).filter((f) => f.gate === visitTile(w, o)).reduce((a, f) => a + Math.max(0, f.worth) * Math.min(1, f.odds / won), 0) : 0;
      const far = beyond(l, () => new Set([visitTile(w, o)]), `b${o.id}`, true) + stake;
      const v = fightValue(l, chances(l.w, l.h, outs), far, waited(l, outs));
      if (env("FR_DEBUG")) note(s, h.owner, `  garrison ${o.id}: ${guards.map((x) => `${x.count} ${w.creatures[x.creature]?.name}`).join(", ")}: won ${outs.filter((x) => x.win).length}/${outs.length} lost ${Math.round(outs.reduce((a, x) => a + x.lost, 0) / outs.length)} opens ${Math.round(far)} -> ${v > 0 ? Math.round(v) : "no"}`);
      return v > 0 ? { gives: { worth: v }, floor: true } : undefined;
    }
    case 17:
    case 20: {
      // A creature dwelling (a Golem Factory, an Elemental Conflux: several): flagged (its creatures join the town's
      // growth) and what's for sale that the army has room for and the purse allows.
      // (Golems Aplenty, 2026-11-04: an owned Golem Factory was worth 1,500 whenever it had golems, room or not; four
      // heroes with full armies walked to two of them every day for sixty days and never left their tunnel.)
      const creatures = dwellingCreatures(o) ?? [];
      const c = w.creatures[creatures[0]];
      if (!c) return undefined;
      // Its guards (a level 5-7 dwelling's three weeks of growth, a special one's), played out like any fight: on
      // [HotA] Long Road the main hero walked into a Labyrinth's eight guards for its Minotaurs and died on day 4.
      const guards = o.owner === h.owner ? [] : dwellingGuards(s, w, o, h);
      const gives: Gives = {};
      if (guards.length) {
        if (!l.main && !OTHERS_FIGHT) return undefined;
        const out = fightOutcome(s, w, h, guards, o.id);
        if (!out.win || out.share > (l.main ? 0.5 : 0.08)) return undefined;
        gives.xp = out.xp;
        gives.lost = out.lost;
      }
      let free = h.army.filter((x) => !x).length;
      const purse = [...s.players[h.owner].resources];
      let bought = 0;
      const stacks: ArmySlot[] = [];
      creatures.forEach((creature, slot) => {
        const x = w.creatures[creature];
        if (!x) return;
        const has = h.army.some((y) => y?.creature === creature);
        if (!has && free <= 0) return;
        const price = dwellingPrice(w, o, creature);
        const n = affordableCount(price, purse, o.dwelling?.available[slot] ?? 0);
        if (n <= 0) return;
        if (!has) free--;
        price.forEach((p, r) => (purse[r] -= p * n));
        bought += n * x.cost[6];
        stacks.push({ creature, count: n });
      });
      // (PL_DWELLINGS=0: a flag worth a third of a week's growth, and troops bought there only by the main hero, as
      // before 2026-11-22. The flag is a mine of creatures: its growth for the days a mine counts, at the army's worth
      // beside the gold that buys it (economy.ts FR_ARMY). And a helper buys there what the main army has room for and
      // carries it over, as it carries a town's. The atlas of 228 census games, 2026-11-22: 29% of the dwellings on the
      // maps flagged by day 28, 566 left unflagged within two days of a hero for a week and more on 135 maps; Golems
      // Aplenty 3 of 14 Golem Factories, A Warm and Familiar Place 4 of 12 dwellings (the owner: "a lot of dwellings of
      // certain type, so you can build very powerful stack of this unit").)
      gives.worth = o.owner === h.owner ? 0 : creatures.reduce((a, k) => a + 400 + (w.creatures[k]?.growth ?? 0) * (w.creatures[k]?.cost[6] ?? 0) * FLAG_WEEKS, 0);
      gives.troops = l.main ? bought * 0.4 : DWELLINGS && l.mainHero ? fits(w, l.mainHero, stacks) * 0.4 : 0;
      if (!gives.worth && !gives.troops) return undefined;
      return { gives, floor: true };
    }
    // Experience and primary skills: the main hero's (another hero's are worth little: it doesn't fight).
    case 100: // Learning Stone
    case 102: // Tree of Knowledge
    case 4: // Arena
    case 23: // Marletto Tower
    case 32: // Garden of Revelation
    case 51: // Mercenary Camp
    case 61: // Star Axis
      if (o.visitors?.includes(h.id)) return undefined;
      return { gives: { worth: l.main ? 3000 : 300 } };
    default: {
      const bank = BANKS[`${o.type}:${o.subid}`];
      if (bank && !(rewardableDef(o) && !rewardableDef(o)!.bank)) return describeBank(l, o);
      const v = objectWorth(s, w, h, o, []);
      return v > 0 ? { gives: { worth: share(v) } } : undefined;
    }
  }
}

/**
 * A creature bank: its loot and the experience, less the troops the battle with its guards costs (the predictor's
 * word): the rolled level's once the bank has been looked at, before that every level by its chance (PL_BANKLOOK).
 * The main hero's only.
 */
function describeBank(l: Look, o: AdvObject): Described | undefined {
  const { s, w, h } = l;
  const bank = BANKS[`${o.type}:${o.subid}`]!;
  const known = bankKnown(o, h.owner);
  if (known?.cleared || !l.main) return undefined;
  const stacksOf = (lv: (typeof bank.levels)[number]) => lv.guards.map(([creature, count]) => ({ creature, count }));
  const judged = (guards: ArmySlot[]) => {
    const out = fightOutcome(s, w, h, guards, o.id, !bank.ordinary);
    return out.win && out.share <= MAIN_SHARE - 0.1 ? out : undefined;
  };
  const lootOf = (lv: (typeof bank.levels)[number]) => bankLoot(w, l.worth, lv);
  const total = bank.levels.reduce((a, lv) => a + lv.chance, 0) || 1;
  // (PL_BANKODDS: the fight and its loot in one worth, as a guard's and what it guards, bankFight. The day's look kept for the door.)
  const odds = seatOn(BANK_ODDS, h.owner, "BANKODDS");
  if (odds) lookAt(l);
  const fought = (guards: ArmySlot[], loot: number) => bankFight(l, fightOutcome(s, w, h, guards, o.id, !bank.ordinary), loot);
  if (known || !BANK_LOOK) {
    const levels = known ? [bank.levels[known.level]] : bank.levels;
    const strongest = [...levels].sort((a, b) => armyGold(w, stacksOf(b)) - armyGold(w, stacksOf(a)))[0];
    const sum = levels.reduce((a, lv) => a + lv.chance, 0) || 1;
    const loot = levels.reduce((a, lv) => a + (lv.chance * lootOf(lv)) / sum, 0);
    if (odds) {
      const v = fought(known?.guards ?? stacksOf(strongest), loot);
      return v > 0 ? { gives: { worth: v } } : undefined;
    }
    const out = judged(known?.guards ?? stacksOf(strongest));
    if (!out) return undefined;
    return { gives: { xp: out.xp, lost: out.lost, worth: loot } };
  }
  // Not looked at yet: each level by its chance, fought where its guards can be beaten and left where not (bankFights).
  const gives = { xp: 0, lost: 0, worth: 0 };
  let some = false;
  for (const lv of bank.levels) {
    const c = lv.chance / total;
    if (odds) {
      const v = fought(stacksOf(lv), lootOf(lv));
      if (v > 0) (gives.worth += c * v), (some = true);
      continue;
    }
    const out = judged(stacksOf(lv));
    if (!out) continue;
    (gives.xp += c * out.xp), (gives.lost += c * out.lost), (gives.worth += c * lootOf(lv)), (some = true);
  }
  return some ? { gives } : undefined;
}
/** What a bank's level holds, at the plan's prices. */
const bankLoot = (w: World, worth: number[], lv: { resources?: number[]; artifacts?: unknown[]; creatures?: number[][]; spells?: number }) =>
  (lv.resources ?? []).reduce((a, n, r) => a + n * worth[r], 0) + (lv.artifacts?.length ?? 0) * 2500 + (lv.creatures ?? []).reduce((a, [c, n]) => a + n * priceOf(w, c), 0) + (lv.spells ? 500 * lv.spells : 0);
/**
 * PL_BANKODDS (0: as before 2026-11-26): a bank's fight is priced as a guard's is (fightValue): over the outcomes its
 * foreseen chance gives, by the kingdom's chance of winning the game, the loot its prize, less what the same fight
 * gains a week on (PL_WAIT). Before, a bank was fought whenever the forecast said "won, at half the army or less" and
 * priced at the mean loss, whatever the army was to the kingdom: on 16 maps to day 28 (tools/ai/bench, 2026-11-26) the
 * 40 bank fights cost 23% of the armies that went in against the guards' 12%, ten of them over 30% and three over
 * half; [HotA] Province seed 1 day 10, Red's main army of 10,160 came out of a bank with 2,710 for 5,000 of loot.
 */
const BANK_ODDS = env("PL_BANKODDS") !== "0";
function bankFight(l: Look, out: Outcome, loot: number): number {
  return fightValue(l, chances(l.w, l.h, [out]), loot, waited(l, [out]));
}
/** The hero's look of the day, by its game: the answer at a bank's door has only the state (asked.attack). */
const looks = new WeakMap<AdventureState, Map<number, Look>>();
function lookAt(l: Look) {
  let m = looks.get(l.s);
  if (!m) looks.set(l.s, (m = new Map()));
  m.set(l.h.id, l);
}
/**
 * PL_BANKLOOK (0: off): a creature bank is priced by what the hero would do at its door. Standing before a bank for the
 * first time the hero sees its guards and may leave (visit.ts asks, as it asks a player), so a bank whose weaker levels
 * it can beat is worth the walk. Before, a bank not looked at was reckoned at its strongest level's guards, and the
 * recorded census (228 maps, 28 days, 2026-11-22) had 529 of 3,640 banks cleared, 486 left a week or more within two
 * days' walk, no Dragon Utopia of 143 touched, and 13 of 827 bank fights lost: far too careful.
 */
const BANK_LOOK = env("PL_BANKLOOK") !== "0";
/** At a bank's door, asked: fight its guards, now seen? As a bank looked at is priced (describeBank): won, at a loss the main army may take. */
asked.attack = (s, w, _player, hero, object) => {
  const h = s.heroes[hero];
  const o = s.objects[object];
  const bank = o && BANKS[`${o.type}:${o.subid}`];
  const guards = o?.bank?.guards;
  if (!BANK_LOOK || !h || !bank || !guards) return true;
  const out = fightOutcome(s, w, h, guards, o.id, !bank.ordinary);
  const l = seatOn(BANK_ODDS, h.owner, "BANKODDS") ? looks.get(s)?.get(h.id) : undefined;
  const lv = bank.levels[o.bank!.level];
  const yes = l && lv ? bankFight({ ...l, h }, out, bankLoot(w, l.worth, lv)) > 0 : out.win && out.share <= MAIN_SHARE - 0.1;
  // (The forecast in the diary, as a guard's is: tools/ai/bench reads both against the fight that followed.)
  if (yes) note(s, h.owner, `  ${h.name}'s fight with ${o.id}: foreseen ${(out.p ?? (out.win ? 1 : 0)).toFixed(2)}, army ${Math.round(armyGold(w, h.army))}, share ${(out.clean ?? out.share).toFixed(2)}`);
  return yes;
};

/** What a boat from this shipyard (a map one, a town's) is worth to the hero: the sea's coasts less its price. */
export function yardValue(l: Look, o: AdvObject): number {
  const { s, w, h } = l;
  if (h.boat !== undefined || !l.routes || isAirshipYard(o) || (o.type !== Obj.SHIPYARD && !o.town?.built.includes(B.SHIPYARD))) return 0;
  if (s.players[h.owner].resources[6] < 3000 || (o.owner >= 0 && o.owner !== h.owner)) return 0;
  // (One at sea at a time.)
  if (mapHeroesOf(s, h.owner).some((x) => x.boat !== undefined && !x.airship)) return 0;
  const spot = boatSpot(s, w, o);
  if (spot < 0) return 0;
  return Math.max(0, sails(s, w, h, l.routes, spot) - 1500);
}
