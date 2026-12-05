// The towns that call the main hero home, and whether a hero holds a town against a rival (from heroes.ts).
import type { AdventureState, AdvObject, Hero } from "../types.ts";
import { type World, visitTile } from "../world.ts";
import { power } from "../aiThreat.ts";
import { armyGold, rivalOutcomes, siegeStacks } from "./fight.ts";
import { dangerOf, townHolds, wallsOf } from "./danger.ts";
import { rivalsIn, townPrize } from "./rivals.ts";
import { WIN, loseDelta, winOf } from "../kingdom/win.ts";
import { TOWN_RIVAL } from "./describe.ts";
import { env, note, seatOn } from "./mind.ts";
import { RACE, raceOf } from "./race.ts";
import { HOLD_CALL, heroHolds } from "./defend.ts";
import { findPaths } from "../movement.ts";
import { allied } from "../rules.ts";

/**
 * The towns of ours that call the main hero home: a rival who can get there by tomorrow (or in two days) and would take
 * it from what holds it now, when the main hero and the garrison together would hold. Worth the town (twice tomorrow's).
 */
export function townCalls(s: AdventureState, w: World, player: number, main: Hero, over?: number): Map<number, number> {
  const out = new Map<number, number>();
  // (PL_HOLDCALL: a town calls the main hero by what its standing there adds to the town's defence, played out: defend.ts.)
  if (HOLD_CALL) {
    for (const id of raceOf(s, w, player).at.keys()) {
      const v = heroHolds(s, w, player, s.objects[id], main);
      if (v > 0) out.set(id, v);
    }
    return out;
  }
  // (With RACE: each rival that may come (race.ts), by its odds of coming, when the main hero gets there in time and the
  // town wouldn't hold without it but holds with it; worth the town to us, by those odds. No fixed share of a second day
  // or of the rivals beyond the first: the odds say both.)
  if (RACE) {
    const r = raceOf(s, w, player);
    for (const [id, list] of r.at) {
      const o = s.objects[id];
      const turn = r.home.get(main.id)?.get(id);
      if (turn === undefined) continue;
      const holds = townHolds(s, w, o, true);
      // (PL_CALLUNION=0: the rivals' odds summed. The chance the town is taken is that of any of them coming, never above 1:
      // Warlords seed 1 at Hard, 2026-11-08, Blue's only town called at odds 0.60 + 0.51 = 1.11 of its whole worth.)
      const coming = list.filter((t) => t.turn >= turn && power(w, t.hero) > holds && stands(s, w, o, main, power(w, t.hero)));
      // (Over a campaign of `over` days (mainCalls): each rival picks again every day, a chance at the town for each of its
      // walks there that fits the absence; the call is that loss spread over the absence, a rate like the front's.)
      const tries = (t: { turn: number }) => (over === undefined ? 1 : Math.max(1, (over + 1) / (t.turn + 1)));
      const odds = CALL_UNION ? 1 - coming.reduce((a, t) => a * (1 - Math.min(1, t.odds)) ** tries(t), 1) : coming.reduce((a, t) => a + t.odds, 0);
      if (env("FR_DEBUG") && list.length) note(s, player, `  calls ${id}: ${list.map((t) => `${t.hero.name} turn ${t.turn} odds ${t.odds.toFixed(2)} ${Math.round(power(w, t.hero))}`).join(", ")}; holds ${Math.round(holds)}, main there turn ${turn}`);
      // (PL_CALLLOSS=1: the stake is what losing the town moves our chance of winning by (kingdom/win.ts), when that is
      // more than its prize: a town's income to the taker and its garrison gone. ai:growth's raider, 2026-11-09: with
      // the calls spread over the campaign's days (CALL_DAYS) the raider's end army fell by 31%, the prize's 40,000 a
      // flag against a town making the kingdom's every week.)
      const stake = Math.max(townPrize(s, w, -1, o, TOWN_RIVAL), CALL_LOSS && WIN && coming.length ? -winOf(s, w, player).value(loseDelta(s, w, o, coming[0].hero.owner)) : 0);
      if (odds > 0) out.set(id, (odds * stake) / (over === undefined ? 1 : over + 1));
    }
    return out;
  }
  const d = dangerOf(s, w, player);
  for (const o of s.objects) {
    if (!o.town || o.removed || o.owner !== player) continue;
    const gate = visitTile(w, o);
    const one = d.one.get(gate) ?? 0;
    const two = d.two.get(gate) ?? 0;
    // (What holds it without a hero at the gate: standing there the main hero counted itself, the town looked safe and
    // it walked on. Province, seed 4, 2026-11-04: Red's main army of 160,000 took Green's town on day 64, stepped a tile
    // off to a Learning Stone, Green's of 135,000 took it back the next day; eight times to day 84. Strategy case
    // vs-human-keep-the-garrison: our hero passed through a town an army was walking at and went on.)
    const holds = townHolds(s, w, o, true);
    const withMain = holds + power(w, main) * wallsOf(o);
    // (Worth what the rival would take: the town, what it makes, and for our last town everything: rivals.ts.)
    // What holding it is worth: the flag, and what the town makes (and for our last town everything: rivals.ts) by the
    // share of rivals beyond the first. With one rival, its army is the only taker and can't be everywhere: the town's
    // whole making there kept main heroes home on S maps (1v1, 96 games: 47-42 against 55-37). With many, a town left
    // empty is taken by whoever passes: in 8-player games two main armies took each other's empty towns in turn (town
    // changes in 120 days: 140 flat, 83 at the full worth).
    const share = Math.min(1, Math.max(0, (rivalsIn(s, player) - 1) / 3));
    // (PL_WIN: what losing the town moves the chance of winning by (its income to the taker, its garrison gone), kingdom/win.ts.)
    const worth = WIN ? Math.max(0, -winOf(s, w, player).value(loseDelta(s, w, o, (d.by.get(gate) ?? d.by2.get(gate))?.owner ?? -1))) : TOWN_RIVAL + share * (townPrize(s, w, -1, o, TOWN_RIVAL) - TOWN_RIVAL);
    if (env("FR_DEBUG") && (one > 0 || two > 0)) note(s, player, `  calls ${o.id}: one ${Math.round(one)} two ${Math.round(two)} holds ${Math.round(holds)} withMain ${Math.round(withMain)} main ${Math.round(power(w, main))}`);
    if (one > holds && stands(s, w, o, main, one, d.by.get(gate))) out.set(o.id, worth);
    else if (two > holds && stands(s, w, o, main, two, d.by.get(gate))) out.set(o.id, worth * 0.3);
    else if (FAR_CALL > 0) {
      // (A rival within FAR days (danger.ts far) that the garrison alone can't hold off: the town calls at the far odds
      // (FR_FARODDS, garrison.ts), so a main army whose campaign isn't worth that stays within reach of home. Darwin's
      // Prize seed 2, days 141-146, 2026-11-06: Green's main army of 625,000 went looking for a rival's unseen towns
      // while Red's Tyraxor, 184,000, walked five days to its home, held by 87,000, and took it; the calls looked two
      // days out. PL_FARCALL=0: off.)
      const far = d.rivals.filter((e) => d.far.get(e.id)?.has(gate)).sort((a, b) => power(w, b) - power(w, a))[0];
      if (far && power(w, far) > holds && stands(s, w, o, main, power(w, far), far)) out.set(o.id, worth * FAR_CALL);
    }
  }
  return out;
}
const CALL_UNION = env("PL_CALLUNION") !== "0";
/** PL_CALLLOSS=1: a town's call staked at the win model's loss when that is more than its prize (townCalls). */
const CALL_LOSS = env("PL_CALLLOSS") === "1";
/** PL_CALLDAYS=1: the main hero's calls home spread over the campaign's days (mainCalls); off: a call as it is, against the
 * campaign's rate a day. Off by default: loop 52, 2026-11-08, Warlords seeds 1-3 at Hard first rival town 44/43/48 against
 * 49/44/50, but ai:growth at 24 seeds towns lost 0.19 -> 0.28 a player-week, against the raider 0.40 -> 0.46. */
const CALL_DAYS = env("PL_CALLDAYS") === "1";

/**
 * The calls home as the main hero weighs them against the campaign (heroes.ts): a call is the town's worth by the odds
 * it is taken, once; the front's rate is its gain a day. Leaving for the campaign risks the town over all the front's days,
 * each rival trying again as often as its walk there fits in them; that loss over those days is the call a day. Warlords seed 1 at Hard, 2026-11-08:
 * Blue's main army (61,000) held its only town against rivals two and three days off at a call of 270,000 against a
 * front of 52,000 a day (331,000 in all: Purple's last town four days off, odds 1), walked out and back on alternate
 * days from day 12 to 45 and took the town on day 49; no rival town on the map before day 49.
 */
export function mainCalls(s: AdventureState, w: World, player: number, main: Hero, front?: { days: number }): Map<number, number> {
  if (!CALL_DAYS || !front || !RACE || HOLD_CALL) return townCalls(s, w, player, main);
  return townCalls(s, w, player, main, front.days);
}

/**
 * PL_CALLER=1 (built, off): what beating rival hero `e` today keeps of ours, in gold of army.
 * Each town of ours the race lists it for (it may come and would take the town from what holds it, race.ts) that hero
 * `h` could not stand in by then: the town's worth as its call weighs it (townCalls), by the rival's odds of coming.
 * A town's danger called the main hero home when it could be home in time; the hero that is the danger was worth its
 * army and no more, also when it stood in reach and the town did not. Arrogance, Red, day 23 (2026-11-27,
 * tools/ai/bench): Blue's Sorsha, 7,600, would stand at town 1 on her next turn (odds 0.54, held by 1,800), the main
 * hero Arlach, 30,750, a turn too far to hold it and half a day from her: the battle, foreseen at 1.00 for a
 * twentieth of its troops, was worth 6,381 and ranked fifth of the day's targets.
 * Only for a battle fought today (the caller asks): a rival moves on its own turn, and one out of today's reach is at
 * the gate before our hero is at its side. Nothing for a town `h` can stand in in time: there the call decides, and
 * a battle lost in the open would cost the town as well.
 * Seats with it (and callerAt, below) against seats without, 16 maps to day 56, 60 seats each (2026-11-27), the
 * first seed: power +21,904 [90%: +479 .. +45,580], towns +0.28 [-0.02 .. +0.62], fights against rival heroes won
 * +0.43 [+0.04 .. +0.85] and lost +0.05 [-0.03 .. +0.14], hero-less towns taken +0.30 [+0.07 .. +0.52]; attacks on
 * players 300 (won 269) against 253 (won 225), towns taken from rivals 105 against 89. The second seed and both
 * together: docs/ai/journal.md, the rows of the date.
 * Off for the growth check's raider (sim growth.ts): the seat's median army at the end 19,596 against 23,229, its
 * towns kept as before (lost a seat-week 0.34 against 0.37; its only town on the Quick game's map in 1 of 16 games
 * either way). Read from the games played again (sim _probe/raidloss.ts, the rule on for the marked seat alone):
 * random:72 1006, seed 11, day 25: Ivor, 15,164, forty tiles from home, "attacks Aenain", 19,420, for a prize of
 * 110,913 and loses all, and without the rule the town was never taken; 1007, seed 13, day 25: Sanya's 22,335 beats
 * Rissa's 15,192 for half its troops and ends the month weaker beside the raider's next army. Two things it takes:
 * the battle lost makes the town's fall certain where the rival's odds were less (the prize is paid by those odds,
 * the loss is not charged the rest), and the share of the forecast's outcomes won is trusted at odds below even,
 * where the forecast is at its weakest (ROADMAP, battle skill at even odds). By the seat: PL_OFF_CALLER.
 */
const CALLER = env("PL_CALLER") === "1";
export function callerBeaten(s: AdventureState, w: World, player: number, h: Hero, e: Hero): number {
  if (!RACE || HOLD_CALL || !seatOn(CALLER, player, "CALLER")) return 0;
  const r = raceOf(s, w, player);
  let v = 0;
  for (const [id, list] of r.at) {
    const t = list.find((x) => x.hero.id === e.id);
    const o = s.objects[id];
    if (!t || !o?.town || o.removed || o.owner !== player) continue;
    const home = r.home.get(h.id)?.get(id);
    if (home !== undefined && home <= t.turn && stands(s, w, o, h, power(w, e), e)) continue;
    v += Math.min(1, t.odds) * townPrize(s, w, -1, o, TOWN_RIVAL);
  }
  return v;
}

/**
 * Whether the rival's hero on tile `i` is the one town `held` is held against, alone (PL_CALLER; `held`: the town
 * of the leash, or the object under the hero that holds from the gate): the race lists it for the town and no other
 * rival before the turn after next. A battle with it fought today is within the leash however
 * far the tile (heroes.ts bestTarget): the leash is how far the hero goes and is back before that rival stands at the
 * gate, and beaten it does not come. Arrogance, Purple, day 25 (2026-11-27): Moandor, 34,600, on the leash of its town
 * (750 points) with the one rival it held it against, Arlach's 15,800, 1,146 points off and beaten at a foreseen 0.99:
 * it went for a Learning Stone within the leash and back to the gate, as on the days before.
 */
export function callerAt(s: AdventureState, w: World, player: number, held: number, i: number): boolean {
  const e = w.heroAt[i] ? s.heroes[w.heroAt[i] - 1] : undefined;
  if (!e || e.removed || e.owner === player || !RACE || !seatOn(CALLER, player, "CALLER")) return false;
  const list = raceOf(s, w, player).at.get(held) ?? [];
  return list.some((t) => t.hero.id === e.id) && !list.some((t) => t.hero.id !== e.id && t.turn < 2);
}

/**
 * PL_SORTIETODAY=0: off, as before 2026-11-27. A hero that holds a town leaves its leash for a rival's hero
 * only when it can fight it today (heroes.ts heroDay). The attack on a rival's hero that is the day's best target went
 * without a leash however far. Sands of Blood, Tan, day 14 (2026-11-27, with PL_PAIRLEAD): Clavius, 18,260, held town
 * 92 against Christian (the race: at the gate on his next turn, odds 0.54 against the 4,270 that hold it without the
 * hero), Christian a day and a third off: it walked the day toward him and stood in the open with 52 points left, the
 * town behind it at odds of 0.10. A rival moves on its own turn: one out of today's reach is at the gate first.
 * (core/test/aiStandoff.test.ts plays that morning.) Measured with PL_PAIRLEAD, the two together against neither:
 * kingdom/win.ts has the numbers. It is that rule's guard and no rule of its own: alone by seat (16 maps to day 56,
 * one seed, 2026-11-27) power -18,811 [90%: -34,429 .. -4,877] and towns -0.20 [-0.44 .. -0.03]; the pair lead
 * without it loses +0.19 [+0.05 .. +0.32] more fights against rival heroes a seat. In a game for two the pair lead
 * changes nothing, so there this rule plays alone (ROADMAP). By the seat: PL_OFF_SORTIETODAY.
 */
const SORTIE_TODAY = env("PL_SORTIETODAY") !== "0";
export const sortieToday = (player: number) => seatOn(SORTIE_TODAY, player, "SORTIETODAY");

/** PL_FARCALL: a town's call to the main hero against a rival within FAR days, as a share of the call against one a day out. */
const FAR_CALL = Number(env("PL_FARCALL") ?? 0.3);

const STAND_K = Number(env("FR_STANDK") ?? 4);
/** PL_STANDPLAYED=0: the stand's odds by the strength curve alone, even with the rival known. */
const PLAYED = env("PL_STANDPLAYED") !== "0";

/**
 * Whether hero h holds town o against an army of the given threat: not whether it surely wins, but whether the fight's
 * odds are worth what is at stake. Standing, it keeps the town and its army with the odds and loses both without;
 * leaving, it keeps its army and gives up the town (and with our last town, everything: rivals.ts townPrize). The odds
 * from the strength ratio, even at 1:1. Strategy case vs-human-join-forces, seed 2, 2026-11-04: the main hero of 15,107
 * in our only town, no fort, against a human of 15,386, fled; the town fell on day 3. With the same armies (seeds 1, 3)
 * it had stood and won.
 */
export function stands(s: AdventureState, w: World, o: AdvObject, h: Hero, threat: number, by?: Hero): boolean {
  const mine = townHolds(s, w, o, true) + (h.garrison === o.id ? 0 : power(w, h) * wallsOf(o));
  if (mine <= 0) return false;
  if (!STAND_K) return mine > threat;
  // (The rival that threatens it known: the siege played out, it attacking the town with our hero inside, as the plan
  // plays its own fights. The owner's Key to Victory replay, day 24, 2026-11-06: the main hero of 54,000 stood in its town
  // against his Gundula, 66,800, at odds 0.66 by the strength curve, and lost itself and the town on his turn.)
  const played = PLAYED && by ? rivalOutcomes(s, w, by, siegeStacks(s, w, o, h), o.id, { hero: h, owner: h.owner, town: o }) : undefined;
  const odds = played?.length ? played.filter((x) => !x.win).length / played.length : 1 / (1 + (threat / mine) ** STAND_K);
  if (env("FR_DEBUG")) note(s, h.owner, `  stands ${o.id}: by ${by?.name ?? "-"} played ${played?.map((x) => (x.win ? "L" : "W")).join("") ?? "-"} odds ${odds.toFixed(2)}`);
  // (Our last town: the stake isn't everything, as a hero who leaves it has a week to take a town back, this one or
  // another. Both ways end alive with the army and a town, or out of the game: the odds of each decide. Drop test,
  // Arrogance, seed 1, four times our army, 2026-11-05: the main army stood at 7% for its last town and the game was
  // lost with it, where a rival's town four days off stood empty behind the rival's army.)
  if (LAST && o.owner === h.owner && !s.objects.some((x) => x !== o && x.town && !x.removed && x.owner === h.owner)) return odds > fleeOdds(s, w, o, h);
  const army = armyGold(w, h.army);
  return odds * (townPrize(s, w, -1, o, TOWN_RIVAL) + army) > army;
}

// (Off: drop test, 200 drops, 2026-11-06: 66% against 69%, "town and army lost" at four times our army 24 against 14.
// Where no town is in a week's reach the flee odds are 0 and any odds stand; the hero that left kept its army in the
// bench and in the game has its own town to take back once the rival walks on, which this leaves out.)
const LAST = env("PL_LAST") === "1";
/** Days a player without a town has before it is out (the HotA rule: the seventh day). */
const GRACE = 6;
const fled = new WeakMap<AdventureState, Map<string, number>>();

/**
 * Hero h's odds of taking some town (not o) in the week a player without towns has: over every rival's or neutral town
 * it can reach by then, its odds against what holds that town now, by the same strength curve as standing.
 */
export function fleeOdds(s: AdventureState, w: World, o: AdvObject, h: Hero): number {
  const key = `${s.day}:${h.id}@${h.x},${h.y},${h.z}:${o.id}`;
  const memo = fled.get(s) ?? fled.set(s, new Map()).get(s)!;
  const known = memo.get(key);
  if (known !== undefined) return known;
  const mine = power(w, h);
  const day = Math.max(1, h.maxMovement);
  const paths = findPaths(w, s, h, false, undefined, true, (_i, cost) => cost > h.movement + GRACE * day);
  let best = 0;
  for (const x of s.objects) {
    if (x === o || !x.town || x.removed || x.owner === h.owner || (x.owner >= 0 && allied(s, x.owner, h.owner))) continue;
    if (paths.get(visitTile(w, x)) === undefined) continue;
    const holds = townHolds(s, w, x);
    best = Math.max(best, holds <= 0 ? 1 : 1 / (1 + (holds / mine) ** STAND_K));
  }
  memo.set(key, best);
  return best;
}

/** PL_LEASH=0: a hero holding a town goes only as far as it comes back from today (before 2026-11-09). On: as far as it
 * can come back from before the first rival the race lists can stand at the gate. Paired replays from day 15 at Hard,
 * 2026-11-09: Chasing a Dream 9 pairs, players out 5 against 2, two games won (days 53, 56) against none; Golems 12
 * pairs, first rival town median day 35 against 45; Shadow Valleys 24 pairs even (32 out each). Whole games of 4 seeds
 * (18 games, 2026-11-08) had read it the other way: within their dice. */
const LEASH = env("PL_LEASH") !== "0";

/**
 * How far out (movement points) a hero holding town o may go from where it stands, homeCost from the gate: there and back
 * by the end of our turn on which the first rival that would take the town can stand at it (race.ts: our turn k comes
 * before the rival's turn k). Today's walk alone when no such rival is listed, or without PL_LEASH. Shadow Valleys seed 2
 * at Hard, 2026-11-08: Green's only hero held its only town from day 15 to 43 against rivals two and three turns off,
 * level 4 throughout, every guard it beat 4 of 4 a day's walk away; none came.
 */
export function leash(s: AdventureState, w: World, player: number, h: Hero, o: AdvObject, homeCost: number): number {
  const today = Math.max(0, (h.movement - homeCost) / 2);
  if (!LEASH || !RACE) return today;
  const r = raceOf(s, w, player);
  const holds = townHolds(s, w, o, true);
  const coming = (r.at.get(o.id) ?? []).filter((t) => power(w, t.hero) > holds);
  if (!coming.length) return today;
  const first = Math.min(...coming.map((t) => t.turn));
  return Math.max(0, (h.movement - homeCost + first * Math.max(1, h.maxMovement)) / 2);
}

/** A town's call is a leash for a main hero in the field, not its errand home (PL_ROAM=0 off; loop 86, Mac RP30). */
const ROAM = env("PL_ROAM") !== "0";

/**
 * Out in the field with a town calling: the call is a leash, not an errand. While the hero can still be back at the gate
 * before the first rival that would take the town (leash), it does whatever is worth doing within that reach, as it
 * would on a sortie from the gate, and the walk home is no prize of its own (Look.leashed: describe.ts); it goes home
 * when nothing in reach is left or the leash runs out. Before, the call was the town step's worth (tens of thousands
 * against a guard's few thousand), so each morning out the hero turned home, set out again from the gate and turned
 * home after one fight. Shadow Valleys seed 11 at Hard, 2026-11-11, days 15-17: Green's main hero, a rival three turns
 * off, walked home and out at the same dwelling two days off three days running, 28 guards it beats within four days.
 * Returns the town the hero's day is held to (`held`: the one it already holds).
 */
export function roamHome(s: AdventureState, w: World, player: number, h: Hero, l: { calls: Map<number, number>; leashed?: number }, paths: Map<number, { cost: number }>, held: AdvObject | undefined, may: boolean, frontRate: () => number | undefined, free: () => number | undefined): AdvObject | undefined {
  if (!ROAM) return held;
  if (!held && may && l.calls.size) {
    const [id, call] = [...l.calls].sort((a, b) => b[1] - a[1])[0];
    const o = s.objects[id];
    const cost = paths.get(visitTile(w, o))?.cost;
    const rate = frontRate();
    // (Only when home is where it would go anyway: a rival's town or anything else it weighs above the call it goes for
    // as before. Mac RP25, 2026-11-11: leashed whenever a town called, experience +5-13% but the first rival town 2-8
    // days later, 66 captures against 82: the campaign beyond the leash was never looked at.)
    if (cost !== undefined && !(rate !== undefined && rate > call) && leash(s, w, player, h, o, cost) > 0 && free() === visitTile(w, o)) {
      held = o;
      note(s, player, `${h.name} keeps within reach of ${o.name ?? id} (home at ${Math.round(cost)}, leash ${Math.round(leash(s, w, player, h, o, cost))})`);
    }
  }
  if (held) l.leashed = held.id;
  return held;
}
