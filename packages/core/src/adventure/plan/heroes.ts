// The fresh AI's heroes. One main hero carries the kingdom's army and grows: it fights every guard whose battle, played
// out (fight.ts), pays in experience more than it costs in troops, the guards in passages too (the owner's "break": what lies
// behind counts). The others gather (piles, mines, the week's gold), flag what they can take without a fight, and bring
// the towns' troops to the main hero. Every hero walks to the tile with the best worth per day of walking, and keeps to
// its errand unless something clearly better comes up.
import { type AdventureEvent, allied, dailyIncome, mapHeroesOf } from "../rules.ts";
import { boatAt, findPaths, mapPathTo, type PathNode, carriedOver } from "../movement.ts";
import { searchMeets, stopPass } from "./pass.ts";
import { type AdventureState, type AdvObject, type ArmySlot, type Hero, Obj } from "../types.ts";
import { type World, visitTile } from "../world.ts";
import { townInfo, upperArmy } from "../town.ts";

import { ATTACK_BAR, ODDS, QUICK, armyGold, againstHero, againstMonster, againstTown, gateAndUp, monsterOutcomes, quickGuard, rivalOutcomes, siegeStacks } from "./fight.ts";
import { dangerOf, townHolds, wallsOf } from "./danger.ts";
import { power } from "../aiThreat.ts";
import { resourceWorth,} from "./economy.ts";
import { type Mind, act, env, note } from "./mind.ts";
import { backOut, clearWay, onWay, safeGround, shelter, stepOff } from "./shelter.ts";
import { chooseTarget, heroUpkeep, knownGrail } from "../ai.ts";
import { grailDay, grailSpot, waitsAtGrail } from "./grail.ts";
import { FOG_STEP, fogAt, sightStop } from "./fog.ts";
import { castForKnowledge, castToGetOut, castToReach, doorOver, doorToward, scuttleBoat, summonAboard, tryCast } from "../aiSpells.ts";
import { cannotCastAdventure, heroMastery, portalTowns } from "../advSpells.ts";
import { SPELL } from "../../spells.ts";
import { damageWorth, heroPrize, kingdomArmies, pricedArmy, townPrize } from "./rivals.ts";
import { helperHolds, takeTown,} from "./garrison.ts";
export { takeTown };
import { HIDDEN_WIN, hiddenTowns, roadAhead, routesOf } from "./unlock.ts";
import { callerAt, callerBeaten, leash, mainCalls, roamHome, sortieToday, stands, townCalls } from "./hold.ts"; import { comingTo, cutOff } from "./pocket.ts"; import { callsFor, leads } from "./armies.ts";
export { stands, townCalls };

import { type Gives, type Goals, type Look, STAKE, XP_MAIN, expected, goalsFor, price, reasons } from "./graph.ts";
import { victoryOf } from "./victory.ts";
import { FRONT, finishHold, frontGain, frontOf, takenWalls } from "./campaign.ts"; import { FIELD_FETCH, fieldGain } from "./war.ts"; import { decisive, ferryWorth, musterWorth } from "../kingdom/strategy.ts";
import { aheadOf, detourCost } from "./detour.ts";
import { type Ranked, type Stop, stopOnWay } from "./stops.ts";
import { firstLeg, towardSeen, wayStopsOn } from "./toward.ts";
import { scoutSearches } from "./scout.ts";

import { carryCost, ownArmy, restOf, joinable, merged, mergeGain } from "./army.ts";
import { WIN, beatsDelta, both, leadsStrongest, fightWorth, heroStake, takeDelta, winOf } from "../kingdom/win.ts";
import { TOWNLESS_DAYS, daysToTakeTown } from "../conditions.ts";
import { orderBoat, sailsFromYard } from "./boats.ts";
import { makeWay, settleTown } from "./townDuty.ts";
import { arrive, atHome, digAtDawn, digsHere, handOver } from "./arrive.ts";
import { arrivalDay, homeDefender } from "./defenders.ts";
import { COURIER, KILL, passes, OTHERS_FIGHT, TOWN_RIVAL, describe, bankChance, guardChance, guardShare, siegeChance, guardValue, refusedOnWay, yardValue, PASS_SHARE, garrisonToll, rivalGarrisonAt } from "./describe.ts";

/** FR_STOP: a stop's overhead in days; FR_KEEP: how much better a new target must be to drop the errand. */
const STOP = Number(env("FR_STOP") ?? 0.1);
const KEEP = Number(env("FR_KEEP") ?? 1.3);
/** The furthest a guard may cost the main army (share of its worth) to be passed on the way. */
/** A stronger rival, by this much, who can catch the hero tomorrow makes a tile not worth going to. */
const BRAVE = Number(env("FR_BRAVE") ?? 1);
/** FR_TRAP=0: a rival as fast as we are two days off is not counted as tomorrow's danger (as before 2026-11-06 night). */
const TRAP = env("FR_TRAP") !== "0";
// FR_DREAD=n: a rival n times stronger in reach keeps the hero off a tile whatever it's worth (2 before 2026-11-05; now
// priced like any danger). trick-slip-past-hero: a scout of 360 never went past 8 Black Dragons to the empty 56k town.
const DREAD = Number(env("FR_DREAD") ?? Infinity);
/** FR_DANGERTENTH=1: a target in a stronger rival's reach keeps a tenth of its worth (as before 2026-11-04 night), not that less the army. */
const DANGER_TENTH = env("FR_DANGERTENTH") === "1";
/** FR_CARRIER=0: a hero carrying more than the main hero's army fights only as a helper (as before 2026-11-05). */
const CARRIER = env("FR_CARRIER") !== "0";
/** 0: a hero caught out with no town in reach stays where it is (as before 2026-11-02 evening). */
const FLEE = env("FR_FLEE") !== "0";
/** A hero leading this share of the main army's strength fights as a second army (FR_STRIKE=0: never). */
const STRIKE = Number(env("FR_STRIKE") ?? 0.25);
/** The share of a rival hero's worth kept for each day it must be chased (FR_CHASE=1: as if it stood still). */
const [CHASE, CHASE_MAIN] = [Number(env("FR_CHASE") ?? 0.3), Number(env("PL_CHASEMAIN") ?? 0.65)]; // (PL_CHASEMAIN: a rival's strongest army, when attacked, was beaten 38 times of 58 and fled 20: sim-data jobs/RP58.)
const FALLBACK = env("FR_FALLBACK") !== "0";
const GUARDED_STEP = env("PL_GUARDSTEP") !== "0";
/** FR_TOP=n: the diary lists each hero's n best targets of the day (to read why one was chosen). */
const TOP = Number(env("FR_TOP") ?? 0);
/** PL_TAKENIN=0: a town a hero takes is exposed there as in the open (as until 2026-11-25). */
const TAKEN_IN = env("PL_TAKENIN") !== "0";
/** PL_MERGE=0: the main hero fetches a helper's troops only when idle (as the New AI). PL_JOINARMY=0: nor a helper's army larger than its own, out in the field (it is the kingdom's army: the two walk to each other. Shadow Valleys seed 4 at Hard, 2026-11-12: the main hero, 25,000 after a siege, searched on at full speed from day 71 to 81 while a level-2 helper with 150,000 followed where it had stood the day before). */
const [MERGE, JOIN_ARMY, DEAR, HUNT] = [env("PL_MERGE") !== "0", env("PL_JOINARMY") !== "0", env("PL_DEARFIGHT") !== "0", env("PL_HUNT") !== "0"];


/** PL_FARPLAY: the days of walking within which a guard on a route is played out; beyond, judged by strength (0: always played). */
const FAR_PLAY = Number(env("PL_FARPLAY") ?? 4);
/** FR_THROUGH=0: routes stop at our own garrisons (as before 2026-11-04). */
const THROUGH = env("FR_THROUGH") !== "0";
const SPELLS = env("FR_SPELLS") !== "0";
/** From this day the main hero takes a chest's experience rather than its gold. */
const CHEST_XP_DAY = Number(env("FR_CHESTXP") ?? 1);
const tileOf = (w: World, h: { x: number; y: number; z: number }) => w.index(h.x, h.y, h.z);

/** The kingdom's main hero: kept while it lives; else the one with the most levels and army. FR_REMAIN: times the main hero's worth (experience x2 + army) another hero must reach to take over (0: never; 1.5 since 11-06: a main of 46,000 beside a helper of 195,000). */
const REMAIN = Number(env("FR_REMAIN") ?? 1.5);
/** FR_RESTSHARE: the share of the kingdom's other armies a candidate is reckoned to lead (they walk to it). */
const REST_SHARE = Number(env("FR_RESTSHARE") ?? 0.8);
const [REST_FITS, TRAPPED] = [env("FR_RESTFITS") !== "0", env("PL_TRAPPED") === "1"]; // (PL_TRAPPED=1: a hero cut off from home (pocket.ts) counts none of the kingdom's rest; off: loop 54, Chasing a Dream s1/s2/s4 later or none.)
export function mainHero(s: AdventureState, w: World, player: number, mind: Mind): Hero | undefined {
  const heroes = mapHeroesOf(s, player);
  const kept = mind.main !== undefined ? heroes.find((h) => h.id === mind.main) : undefined;
  // (The main hero leads the kingdom's army: its worth is what the army is worth under it, its attack and defence (aiThreat.ts power: 5% a point), over its own army and the rest of the kingdom's, which comes to it.
  // Before, experience x2 + its own army: Darwin's Prize seed 2 day 85-87, 2026-11-06, objective run: the level-13 main hero lost its army to a raider, a level-1 helper holding 127,000 became the main hero at once, led the kingdom's whole army into a siege against a spellcaster and lost it all; the level 13 stood by with one creature.)
  // (The rest counted as far as it fits the hero's seven slots (FR_RESTFITS=0: all of it). Tale of two lands seed 1, 2026-11-07: Red's level-18 main hero held its town with 25,000 of two factions' creatures, all seven kinds, while a level-6 helper carried 86,000 of a third faction's that no slot of the main's could take.)
  const total = kingdomArmies(s, w, player);
  const trapped = (h: Hero) => TRAPPED && heroes.length > 1 && cutOff(s, w, player, h); // (Nothing comes to a hero cut off from home: pocket.ts.)
  const rest = (h: Hero) => (trapped(h) ? 0 : REST_FITS ? restOf(w, h, comingTo(s, w, player, h)) : total - armyGold(w, h.army));
  const score = WIN ? (h: Hero) => (1 + 0.05 * (h.primary[0] + h.primary[1])) * (armyGold(w, h.army) + REST_SHARE * rest(h)) : (h: Hero) => h.experience * 2 + armyGold(w, h.army);
  const best = [...heroes].sort((a, b) => score(b) - score(a))[0];
  // (Kept while it lives, unless another hero has become REMAIN times its worth: Province, the owner's seat, seed 1: the main hero, a level 1 with 4k, stood stuck for
  // twenty days while a level 4 with 20k waited to hand it its army. Off by default: FR_REMAIN=2 there gave level 6.5 -> 7.5 over 4 games, and nothing changed from the first seat.)
  if (kept && !(REMAIN > 0 && best && best !== kept && score(best) > REMAIN * score(kept))) return kept;
  mind.main = best?.id;
  return best;
}


/** The hero's best target tile today: its worth per day of walking, the guards on the way and the hero's errand counted. */
export function bestTarget(l: Look, paths: Map<number, PathNode>, errand?: number, budget?: number): { tile: number; step: number; value: number; why: string; claim?: number } | undefined {
  const top: { score: number; line: string }[] = [];
  const { s, w, h } = l;
  const day = Math.max(1, h.maxMovement);
  const start = tileOf(w, h);
  let best: { tile: number; step: number; value: number; why: string; score: number; gives?: Gives; passed: number; claim?: number } | undefined;
  const stops: Stop[] = [];
  const ranked: Ranked[] = [];
  // A rival that wins when it strikes first (played out, it attacking us), however even the armies look: the tiles it
  // reaches tomorrow are as dangerous as a stronger one's. Strategy case vs-human-even-armies-hold, 2026-11-04: armies
  // of 16,000 and 14,900, ours walked to within a day of the human's and was beaten when it struck first.
  const struck = new Map<number, boolean>();
  const strikes = (e: Hero) => {
    let v = struck.get(e.id);
    if (v === undefined) struck.set(e.id, (v = l.main && power(w, e) > 0.5 * l.mine && againstHero(s, w, e, h).win));
    return v;
  };
  // The danger at a target and where the walk to it ends tonight, whichever is worse: the rival's strength there and who.
  // (`atTarget`: the strength that stands at the target, when it isn't this hero's own: a helper bringing its troops to
  // the main hero leaves them in the main army, which is what a rival meets there. Darwin's Prize seed 2 day 99,
  // 2026-11-06: Red's 94,000 under a level-1 hero never walked to its main hero of 35,000 because the main hero's tile
  // was in a rival's reach, and the kingdom's 300,000 stood in four parts against the rival's 245,000 for twelve days.)
  /** Where the walk to `i` ends tonight (`i` itself within today's movement). */
  const nightOf = (i: number) => {
    let tonight = i;
    for (let k = i; k >= 0 && k !== start && (paths.get(k)?.cost ?? 0) > h.movement; k = paths.get(k)?.prev ?? -1) tonight = paths.get(k)?.prev ?? k;
    return tonight;
  };
  const exposed = (i: number, atTarget = l.mine) => {
    const tonight = FLEE ? nightOf(i) : i;
    const worse = tonight !== i && (l.danger.one.get(tonight) ?? 0) - l.mine > (l.danger.one.get(i) ?? 0) - atTarget ? tonight : i;
    const mine = worse === i ? atTarget : l.mine;
    const one = { threat: l.danger.one.get(worse) ?? 0, by: l.danger.by.get(worse), chance: l.danger.chance.get(worse) ?? 1, mine };
    // (Two days out, a rival as fast as we are: there is no running from it tomorrow, so a tile in its two days' reach is
    // as exposed as one in tomorrow's, unless a town of ours a day from there holds with us inside. Darwin's Prize
    // seed 3, 2026-11-06: Red's main army of 157,000 (1,500 movement) went a day out to find Orange, Ingham's 238,000
    // (1,560) two days off; it ran for home the next morning and was caught in the open at a tenth of the way.)
    const two = l.danger.two.get(worse) ?? 0;
    const by2 = l.danger.by2.get(worse);
    if (TRAP && two > one.threat && by2 && by2.maxMovement >= h.maxMovement * 0.9 && !refuge(worse, two)) return { threat: two, by: by2, chance: l.danger.chance2.get(worse) ?? 1, mine };
    return one;
  };
  /** A town of ours within a day's tiles of the tile that holds against power p with this hero inside. */
  const refuge = (i: number, p: number) => {
    const N = w.size, A = N * N;
    const tiles = Math.max(1, h.maxMovement / 100);
    for (const o of s.objects) {
      if (!o.town || o.removed || o.owner !== h.owner) continue;
      const t = visitTile(w, o);
      if (Math.floor(t / A) !== Math.floor(i / A) || Math.max(Math.abs((t % N) - (i % N)), Math.abs(Math.floor((t % A) / N) - Math.floor((i % A) / N))) > tiles) continue;
      if (townHolds(s, w, o, true) + l.mine > p) return true;
    }
    return false;
  };
  const ahead = aheadOf(l, paths);
  // (The nearest town of ours that holds with this hero inside, by today's routes: where it shelters tonight from a
  // rival that would catch it in the open, shelter.ts. Infinity: none in reach.)
  let shelterCost = Infinity;
  if (GRAB && l.backToday === undefined) {
    for (const o of s.objects) {
      if (!o.town || o.removed || o.owner !== h.owner) continue;
      const gate = visitTile(w, o);
      const c = gate === start ? 0 : paths.get(gate)?.cost;
      if (c === undefined || c >= shelterCost || (w.heroAt[gate] && gate !== start)) continue;
      if (stands(s, w, o, h, l.danger.one.get(gate) ?? 0, l.danger.by.get(gate))) shelterCost = c;
    }
  }
  let safe: number | undefined;
  const safeAt = (i: number) => ((e) => !(e.threat > e.mine * BRAVE || (e.by && strikes(e.by))))(exposed(i));
  const townless = !!s.players[h.owner].noTown, grail = knownGrail(s, w, h.owner);
  // (A town it could take, as far as it has seen the map.)
  const townSeen = townless && s.objects.some((x) => !x.removed && x.town && x.owner !== h.owner && !(x.owner >= 0 && allied(s, x.owner, h.owner)));
  for (const [i, node] of paths) {
    // (A sortie's budget: no further than it can come back from today, heroes.ts heroDay.)
    if (budget !== undefined && node.cost > budget && !(node.cost <= h.movement && callerAt(s, w, h.owner, l.leashed ?? w.visitBy[start] - 1, i))) continue;
    if (i === start || node.passOnly) continue;
    const other = w.heroAt[i] ? s.heroes[w.heroAt[i] - 1] : undefined;
    // (A tile another hero of ours is headed for is its; not the tile a hero of ours stands on: the main hero holding a town stands on its own target, and no helper could bring it troops. Darwin's Prize seed 2 day 99, 2026-11-06: Red's 94,000 under a level-1 hero wandered for twelve days while its main hero held a town with 35,000.)
    if (l.claimed.has(i) && !(other && other.owner === h.owner)) continue;
    let [v, why] = [0, ""];
    let siege = 1;
    let gives: Gives | undefined;
    const guard = w.guardedBy[i] ? s.objects[w.guardedBy[i] - 1] : undefined;
    const o = w.visitable(s, i);
    if (other && other.owner === h.owner && other.id !== h.id) {
      // A hero of ours: the main hero gets the other's troops; another hero takes its own to the main one.
      // (What the meeting adds to the main army: its best seven stacks of the two armies over its own. A second army
      // goes too when that is worth its own fights.)
      if (l.mainHero && other.id === l.mainHero.id && h.id !== l.mainHero.id) {
        gives = { troops: mergeGain(w, l.mainHero, h) };
        v = price(l.goals, gives) + (FRONT ? frontGain(s, w, h.owner, l.mainHero, merged(w, l.mainHero, h)) : 0) + musterWorth(s, w, h.owner, gives.troops!);
        why = "brings troops";
      } else if (l.mainHero?.id === h.id && !leads(s, h.owner, other.id) && (l.idle || musterWorth(s, w, h.owner, mergeGain(w, h, other), true) > 0 || (MERGE && !!o?.town && o.owner === h.owner && helperHolds(s, w, h.owner, other, o)) || (JOIN_ARMY && (mergeGain(w, h, other) > armyGold(w, h.army) || (FIELD_FETCH && fieldGain(s, w, h.owner, h, merged(w, h, other)) > 0))))) { // (or the pile turns the odds against the rival's strongest army, war.ts: the main hero goes to meet it. Shadow Valleys seed 4, days 99-108, 2026-11-14: a helper's 70,000 followed the main army for nine days and never met it.)
        // (Not when the helper will bring them itself, out in the field: the main hero goes on with its own walk. Strategy
        // case vs-human-catch-intruder, 2026-11-06: the main hero turned home on day 2 for a new helper's 1,880 instead of
        // catching the intruder; the helper was on its way.)
        // (A helper holding a town of ours, in the plan engine: the troops are worth more with the main hero, whose skills lead them, than with a
        // helper holding them at home. Small 1v1, seed 31, 2026-11-05: Blue's L12 main hero walked with 6 Orcs for 40
        // days while an L2 helper sat at home on 80,000; Red's main hero never left its town: no one won in 84 days.)
        // (The main hero with nothing worth the walk goes for the troops another hero holds: the best seven of both
        // armies are its. The owner's Province seat, seed 1, 2026-11-05: a helper took the town's 25,000 as a second army it
        // couldn't use while the main hero, 16,800, stood idle before the Arch Mages it needed them for.)
        gives = { troops: mergeGain(w, h, other) };
        v = price(l.goals, gives) + (FRONT ? frontGain(s, w, h.owner, h, merged(w, h, other)) : 0) + musterWorth(s, w, h.owner, gives.troops!, true);
        why = "fetches troops";
      } else if (!l.main && (v = ferryWorth(s, w, h.owner, h, other)) > 0) why = "ferries a boat"; // (helpers only: never hijack the main army as a boat taxi)
    } else if (other && other.owner !== h.owner && !allied(s, other.owner, h.owner)) {
      // A rival hero: beaten if the battle, played out, is won (at its town's gate, behind the town's walls).
      const town = o?.town ? o : undefined;
      // (With another hero up in the town's garrison this one is fought before the walls, the town not falling with
      // it: a field battle, combat.ts fightHero. PL_TWOFIGHTS=0: behind them, as before.)
      const walled = town && gateAndUp(s, w, town, other, h.owner) ? undefined : town;
      // (Not played when it can't pay: the main hero takes a battle costing up to half its army, another hero a tenth,
      // and by Lanchester's law the losses are the square of the strength ratio: under 0.9 and 2.5 times the rival's
      // strength neither is met. Those battles were most of an 8-player game's time.)
      // (A hero carrying more than the main hero has meets a rival as the main army would: on its way the army is that
      // hero's. Drop test, Sands of Blood, seed 1, 2026-11-04: a level-1 hero bringing 23,700 to a main hero of 11,000
      // found a rival of 11,850 in our town; as a helper it needed 2.5 times the rival, went back and forth for five days
      // and never retook it. Only against rivals: taking guards too, it was a day late with the owner's Castle.)
      const carries = CARRIER && !l.main && !!l.mainHero && l.mainHero.id !== h.id && armyGold(w, h.army) > armyGold(w, l.mainHero.army);
      if (QUICK && power(w, h) < (l.main || carries ? 0.9 : 2.5) * power(w, other) * (walled ? wallsOf(walled) : 1)) continue;
      const out = walled ? againstTown(s, w, h, walled, other) : againstHero(s, w, h, other);
      if (env("FR_DEBUG")) note(s, h.owner, `  vs ${other.name}${town ? " in town" : ""}: ${other.army.map((x) => (x ? `${x.count} ${w.creatures[x.creature]?.name}` : "")).filter(Boolean).join(", ")} prim ${other.primary.join("/")} -> win ${out.win} share ${out.share.toFixed(2)}`);
      const outs = ODDS ? rivalOutcomes(s, w, h, walled ? siegeStacks(s, w, walled, other) : other.army.filter((x): x is ArmySlot => !!x), walled ? walled.id : -1, { hero: other, owner: other.owner, town: walled }, ATTACK_BAR) : [out];
      const won = outs.filter((x) => x.win);
      if (!won.length || (!(WIN && DEAR) && won.reduce((a, x) => a + x.share, 0) / won.length > (l.main ? 0.5 : 0.1))) continue;
      // (The town comes with the win only when nobody else holds it: a hero up in its garrison fights again. Arrogance,
      // 2026-11-06: Purple hired a hero into its last town each day; Teal beat it for the town's worth, days 97-120,
      // while the hero up in the garrison kept the town.)
      const falls = town && !s.heroes.some((x) => !x.removed && x.garrison === town.id && x.id !== other.id);
      gives = { xp: out.xp, lost: out.lost, town: falls ? townPrize(s, w, h.owner, town, TOWN_RIVAL) : 0, rival: heroPrize(s, w, h.owner, other, KILL), victory: victoryOf(s, h, town, other) };
      // (PL_ODDS: over its outcomes, as a guard's fight is: the prize with each win, the army and the stake with each loss.)
      // (PL_WIN: by the chance of winning the game it moves, kingdom/win.ts: the rival's army off the board, its town's
      // income ours, the rival gone with its last town; our army gone with a loss.)
      if (WIN) {
        const prize = falls ? both(beatsDelta(s, w, h.owner, other), takeDelta(s, w, h.owner, town)) : beatsDelta(s, w, h.owner, other);
        gives = { xp: out.xp, lost: out.lost, victory: victoryOf(s, h, town, other) };
        v = fightWorth(winOf(s, w, h.owner), outs, prize, armyGold(w, h.army), 0, l.goals.xp, heroStake(winOf(s, w, h.owner), h.experience, l.goals.xp), townless) + price(l.goals, { victory: gives.victory }) + (node.cost <= h.movement ? (won.length / outs.length) * callerBeaten(s, w, h.owner, h, other) : 0) + (won.length / outs.length) * decisive(s, w, h.owner, other);
      } else v = ODDS ? expected(l.goals, outs, price(l.goals, { ...gives, xp: 0, lost: 0 }), armyGold(w, h.army) * l.goals.loss + STAKE, l.wealth, damageWorth(s, w, h.owner, h) * l.goals.loss) : price(l.goals, gives);
      // A hero in the field moves on its own turn: one we can't reach today is caught only if it stays, and one weaker
      // than us doesn't (the danger map sends it off). Each day of the chase keeps CHASE of the prize (8-player Free for
      // All, 2026-11-04: Green's main hero of 1,200,000 spent days 158-175 after six rival heroes in turn, caught none,
      // and took two towns in those 18 days).
      if (!town && node.cost > h.movement && !(HUNT && s.players[other.owner]?.townlessSince !== undefined)) v *= (leadsStrongest(s, w, h.owner, other) ? CHASE_MAIN : CHASE) ** Math.ceil((node.cost - h.movement) / day);
      why = `attacks ${other.name}`;
      l.attacks.add(other.id);
    } else if (o && !o.removed) {
      if (o.type === Obj.MONSTER) {
        const g = guardValue(l, o);
        if (g === undefined) continue;
        v = g;
        why = "fights";
      } else {
        const d = describe(l, o);
        gives = d?.gives;
        v = d ? (d.floor ? Math.max(0, price(l.goals, d.gives)) : price(l.goals, d.gives)) : 0;
        why = `goes to ${o.type}:${o.subid}`;
        // (Without a town, a town whose defenders the hero wouldn't take on otherwise: at the siege's chance, below.)
        if (!d && townless && o.town && o.owner !== h.owner && !(o.owner >= 0 && allied(s, o.owner, h.owner))) {
          const keeper = homeDefender(s, w, o, arrivalDay(h, node.cost), h.owner);
          const out = againstTown(s, w, h, o, keeper);
          siege = out.p ?? (out.win ? 1 : 0);
          v = 1;
        }
      }
    } else if (i === grail && !guard && node.cost > 0 && (gives = grailSpot(l, i))) [v, why] = [price(l.goals, gives), "digs the Grail"];
    else if (!guard && node.cost > 0 && i % 2 === 0) {
      // Open ground: what it shows of the shroud.
      const fog = fogAt(s, w, h, i);
      if (fog >= 12) {
        gives = { sight: HIDDEN_WIN ? fogAt(s, w, h, i, true) : fog };
        v = price(l.goals, gives);
        why = "explores";
      }
      // (Without a town and none seen: along a road that runs on into the black land, unlock.ts roadAhead.)
      const road = townless && !townSeen ? roadAhead(s, w, h.owner, i) : 0;
      if (road) [v, why, gives] = [v + road, "follows the road", gives ?? { sight: fog }];
    }
    // (What it brings itself; the guards in the way are the price of getting there.)
    const own = v;
    // (A kingdom without a town has a week to take one (conditions.ts): a town it could take is worth what the week
    // would cost it, everything, the more the fewer days are left after the walk; and a guard in the way that it
    // wouldn't fight otherwise is fought at its chance, the army's price falling with the days too, since the army is
    // gone with the kingdom. So it gathers what it can while the days allow, and goes for the town while it still can.
    // Lost at Sea (Foolhardy Waywardness 1), 2026-11-21: Christian picked up piles for seven days three tiles from an
    // empty town behind 75 Goblins it beat one time in four, and was out on day 7; so in 14 campaign scenarios.)
    const rush = townless && !!o?.town && o.owner !== h.owner && v > 0;
    // (And with no town in sight that it could take, finding one comes first: whatever shows no new ground counts a
    // tenth. Gelu 1, 2026-11-21: the town a day off, behind a guard, never seen; Gelu went for mines and chests.)
    if (townless && !townSeen && !rush && !gives?.sight) v *= 0.1;
    let odds = siege;
    const refused = (g: AdvObject) => {
      if (!rush) return true;
      odds *= guardChance(l, g);
      return false;
    };
    if (guard && guard !== o) {
      // (On the way to the town a townless kingdom needs, every guard is fought at its chance: `refused`.)
      const g = rush ? undefined : guardValue(l, guard);
      if (g === undefined && refused(guard)) continue;
      v += g ?? 0;
      // (A guard beside a hero of ours, nothing else on the tile: the fight is the target.)
      why ||= "fights";
    }
    // The guards passed on the way (the route went through them: see `through`), each fought once.
    let step = i;
    const fought = new Set<number>();
    for (let k = node.prev, next = i; k >= 0 && k !== start; next = k, k = paths.get(k)?.prev ?? -1) {
      // (A teleport on the way, a Subterranean Gate or a monolith: the walk goes to its entrance, the next day's from its exit.)
      if (carriedOver(w, k, next) || l.landings?.has(k) || l.boardings?.has(k)) step = k;
      // (A garrison of ours on the way: the walk goes into it and on from there.)
      if (THROUGH && stopPass(w, s, h, k)) step = k;
      // (A rival's garrison on the way: the walk stops in it, at its toll.)
      const rk = rivalGarrisonAt(l, k);
      if (rk) (step = k), (v += garrisonToll(l, rk) ?? -1e9);
      const gk = w.guardedBy[k] ? s.objects[w.guardedBy[k] - 1] : w.visitable(s, k)?.type === Obj.MONSTER ? w.visitable(s, k) : undefined;
      if (!gk) continue;
      // (The walk stops at the first guarded tile: the fight is there, whichever guard it is.)
      step = k;
      if (!fought.has(gk.id) && gk !== guard) {
        fought.add(gk.id);
        const g = rush ? undefined : guardValue(l, gk);
        v += g ?? (refused(gk) ? -1e9 : 0);
      }
    }
    if (rush) {
      const left = s.players[h.owner].townlessSince === undefined ? TOWNLESS_DAYS : daysToTakeTown(s.players[h.owner], s.day);
      const u = Math.max(0, Math.min(1, 1 - (left - Math.ceil(node.cost / day)) / TOWNLESS_DAYS));
      // (On the last day it can get there, the army is lost with the kingdom anyway: the town is tried at any odds.
      // The owner, 2026-11-21: "you will lose without a town ... you should attack them anyway ... maybe waiting until the
      // last day to check that there are no other options".)
      if (u >= 1) odds = Math.max(odds, LAST_TRY);
      v = odds * (v + (l.wealth ?? armyGold(w, h.army)) * u) - (1 - odds) * armyGold(w, h.army) * (1 - u);
    }
    if ((v -= carryCost(w, h, l.mainHero, why, node.cost / day + STOP)) <= 0) continue;
    // Where a stronger rival can catch the hero tomorrow: not worth it (unless it's that rival we go for, or home). Both
    // the target and, when it's further than today's walk, where the walk ends tonight (medium 1v1 seed 6: a hero with
    // the town's army went for a safe mine two days off, stopped halfway inside the rival's reach and was taken).
    const meeting = why === "brings troops" && l.mainHero ? power(w, { ...l.mainHero, army: merged(w, l.mainHero, h) }) : 0;
    // (A town it takes: the hero stands in it tonight behind its walls, as the campaign's walk to a rival town counts it
    // (campaign.ts takenWalls); what a rival in reach must beat there is that, and a strike at it is a siege, not a fight
    // in the open. The owner's note 2026-11-20T12-18-28, Strife in the Woods day 33: Teal's Astral, 40,000, walked past his
    // empty Cove town with a Fort two tiles off for mines; his Lord Haart, a little stronger, was a day off and the
    // town was priced as a field where Haart would catch Astral.)
    const takes = !!o?.town && !other && o.owner !== h.owner && !(o.owner >= 0 && allied(s, o.owner, h.owner)) && step === i && TAKEN_IN;
    const { threat, by, chance, mine } = exposed(i, takes ? l.mine * wallsOf(o!) : Math.max(l.mine, meeting));
    // (Or any town when we have none left: without one the game ends within the week, whatever the danger. Strategy case
    // vs-human-townless-retake, 2026-11-04: townless, our hero kept out of a strong human hero's reach and never took
    // back its empty town.)
    // (Our own town only where the hero would stand there (stands): drop test, Sands of Blood seed 2, 2026-11-05, a
    // rival of 39,600 walked at our town; danger 95,000 against 40,700 with the main hero inside, and the main hero
    // of 17,900 walked home anyway and lost itself with the town.)
    // (Home only once there: a walk home that ends tonight in the open, in a stronger rival's reach, is caught there as any
    // walk is. The owner's note 2026-11-20T12-18-28, Strife in the Woods day 33: Teal's Astral, 40,000, set out for its own town
    // three days north for troops and ended the day beside his empty town, in reach of his Lord Haart's 74,000.)
    const night = HOME_TONIGHT && !townless && node.cost > h.movement ? nightOf(i) : i;
    const home = o?.town && (townless || (o.owner === h.owner && (!HOME_STANDS || stands(s, w, o, h, threat, by)) && (night === i || (l.danger.one.get(night) ?? 0) <= l.mine * BRAVE)));
    // (Nor what a hero holding a town is back from tonight: the rivals move after our turn, and it stands at the gate
    // then as it would have anyway. Race for the Town, Green, 2026-11-22: Rion held its town for two weeks against a
    // rival of 22,000 that never came, three piles a third of a day from the gate.)
    const plain = !guard && !other && !fought.size && o?.type !== Obj.MONSTER; // (no fight on it: the town is held with the army whole)
    const backTonight = plain && (l.backToday !== undefined ? node.cost <= l.backToday : 2 * node.cost + shelterCost <= h.movement);
    // (Nor, for any hero, a plain visit it is back in a town of ours from today, there and back with the way to the town
    // (the round trip bounds the way on to it): the rival moves after our turn, and the hero shelters in that town at the
    // day's end, shelter.ts. The owner's note 2026-11-19T18-57-25, Strife in the Woods: Teal's heroes left some thirty piles
    // lying within ten tiles of its towns for weeks, each in reach of a stronger rival's army, though a walk there and
    // back to the gate took half a day: GRAB.)
    let caught = false;
    // (Nor a plain visit it is back from tonight on ground no stronger rival reaches, where it stands now first: shelter.ts safeGround.)
    if ((threat > mine * BRAVE || (by && !takes && strikes(by))) && !(by && l.attacks.has(by.id) && other?.id === by.id) && !home && !backTonight && !(plain && GRAB && l.backToday === undefined && 2 * node.cost + (safe ??= safeGround(s, w, h, paths, safeAt, !l.main)) <= h.movement)) {
      if (FLEE && threat > mine * DREAD) continue;
      caught = true;
      // (Caught there, the army is gone: that is the price of the walk, not a tenth of the target's worth. Strategy case
      // vs-human-even-armies-hold, 2026-11-04: a target worth 56,000, a tenth of it, 5,600, was still the day's best, and
      // our army of 16,000 walked within reach of a stronger human one and was beaten.)
      // (Out of sight for days, the rival is there by the chance of it (danger.ts): the army's price by that.)
      v = DANGER_TENTH ? v * 0.1 : v * 0.1 - armyGold(w, h.army) * chance;
      if (v <= 0) continue;
    }
    const days = detourCost(l, i, node.cost, ahead) / day + STOP;
    let score = v / days;
    // (A plain visit within today's walk: a stop on the way to whatever is the day's best, stops.ts.)
    if (o && !other && o.type !== Obj.MONSTER && !rush && !caught && !fought.size && !(guard && guard !== o) && step === i && node.cost <= h.movement) stops.push({ tile: i, value: v, cost: node.cost, why, gives });
    if (i === errand) score *= KEEP;
    if (TOP) top.push({ score, line: `${why} ${gives ? reasons(l.goals, gives) : ""} v ${Math.round(v)} days ${days.toFixed(1)} at ${i}` });
    ranked.push([score, other ? -1 - other.id : ((o && !o.removed ? o : guard)?.id ?? 1e6 + i), i]);
    if (!best || score > best.score) best = { tile: i, step, value: v, why, score, gives, passed: v - own };
  }
  // (PL_FRONT: the campaign's search for a rival none of whose towns is seen: the main hero walks to the edge of what
  // we've seen nearest it, at the campaign's worth a day. Arrogance, seed 1, 2026-11-06: Red's main army of 373,000 went
  // for experience and skills for forty days, its campaign at 130,000 a day on a rival unseen four days off.)
  // (And the campaign's target itself, a rival's town seen, at the campaign's odds (played out, campaign.ts): the walk's
  // own pricing never offered it. Darwin's Prize, seed 1, 2026-11-06: Orange's last town stood two days off at odds 1.00
  // from day 141; the main army went to a Learning Stone instead: the quick power cut dropped the siege before pricing.)
  if (FRONT && (l.mainHero?.id === l.h.id || ownArmy(l.w, l.h, l.mainHero))) {
    const f = frontOf(l.s, l.w, l.h.owner, l.h);
    // (As far along the campaign's way as the routes go: to the first pile, guard or garrison on it; 11-06, nobody set out.)
    // (The search for a rival does not end on a rival's hero, pass.ts searchMeets: that is a battle, priced as one
    // above. A rival's hero on the search's end, or standing in its way as far as the routes go: the rival is found
    // there, and the search has no walk today.)
    const met = (i: number) => f?.target === undefined && searchMeets(w, s, l.h.owner, i);
    let found = f?.to !== undefined && met(f.to);
    let to = !found && f?.to !== undefined && paths.has(f.to) ? f.to : undefined;
    if (!found && to === undefined && f?.way)
      for (let k = f.way.length - 1; k > 0 && to === undefined && !found; k--) {
        if (!paths.has(f.way[k])) continue;
        if (met(f.way[k])) found = true;
        else if (!l.claimed.has(f.way[k])) to = f.way[k];
      }
    if (!found && to === undefined) to = f?.gate;
    const n = to !== undefined && !l.claimed.has(to) ? paths.get(to) : undefined;
    // (Within a sortie's budget like any target: the main hero holding its town against a townless rival's last army set out on a four-day search for another rival and the town fell to a scout. Golems Aplenty seed 2 day 37, 2026-11-06.)
    if (f && n && to !== undefined && f.rate > 0 && (budget === undefined || n.cost <= budget)) {
      const days = n.cost / day + STOP;
      const what = f.target !== undefined ? `attacks town ${f.target} (rival ${f.rival})` : `finds rival ${f.rival}`;
      if (TOP) top.push({ score: f.rate, line: `${what} v ${Math.round(f.rate * days)} days ${days.toFixed(1)} at ${to}` });
      // (Its walk stops where any other walk would: a teleport's entrance, a garrison of ours, the first guard.)
      let step = to;
      let fights = 0;
      for (let k = to, next = to; k >= 0 && k !== start; next = k, k = paths.get(k)?.prev ?? -1) {
        if (carriedOver(w, k, next) || l.landings?.has(k) || l.boardings?.has(k) || (THROUGH && stopPass(w, s, l.h, k))) step = k;
        const rk = rivalGarrisonAt(l, k);
        if (rk) (step = k), (fights += garrisonToll(l, rk) ?? -1e9);
        const gk = w.guardedBy[k] ? s.objects[w.guardedBy[k] - 1] : w.visitable(s, k)?.type === Obj.MONSTER ? w.visitable(s, k) : undefined;
        if (gk) (step = k), (fights += guardValue(l, gk) ?? -1e9);
      }
      // (Nor past a rival's army that beats ours, striking first, on the way: priced as any walk's, above. The owner's Brave New
      // World, day 21: Teal's main army walked past his even one, five tiles off, for his town; he struck first.)
      const { threat, by, chance, mine } = exposed(to, takenWalls(s, h.owner, f, to, l.mine) ?? l.mine);
      const caught = mine > l.mine /* behind the walls of the town it takes: campaign.ts takenWalls */ ? threat > mine * BRAVE : threat > l.mine * BRAVE || (by && strikes(by));
      const v = f.rate * days * (caught ? 0.1 : 1) + fights - (caught ? armyGold(w, h.army) * chance : 0);
      if (v > 0 && (!best || v / days > best.score)) best = { tile: to, step, value: v, why: what, score: v / days, passed: fights };
    }
  }
  for (const x of [...scoutSearches(l, paths, (i) => exposed(i), STOP, TOP ? top : undefined, budget), ...towardSeen(l, paths, (i) => exposed(i), STOP, TOP ? top : undefined, budget)]) if (!best || x.score > best.score) best = x;
  // Town Portal: each town of ours it reaches is a target like a walk's, there today (step -1: cast, not walked). Strategy
  // case vs-human-portal-home, 2026-11-04: the hero was four days off with Town Portal and the mana, a human army walked
  // at its capital, the town called it home at 40,000, and it walked; the town fell on day 2.
  const portal = w.data.spells?.[SPELL.TOWN_PORTAL];
  if (portal && h.spells?.includes(SPELL.TOWN_PORTAL) && h.boat === undefined && !cannotCastAdventure(s, w, h, portal)) {
    for (const o of portalTowns(s, w, h, heroMastery(w, h, portal))) {
      const gate = visitTile(w, o);
      if ((paths.get(gate)?.cost ?? Infinity) <= h.movement || l.claimed.has(gate)) continue;
      const d = describe(l, o);
      if (!d) continue;
      const v = d.floor ? Math.max(0, price(l.goals, d.gives)) : price(l.goals, d.gives);
      if (v <= 0) continue;
      const score = v / (STOP + 0.1);
      if (TOP) top.push({ score, line: `portals to ${o.id} ${reasons(l.goals, d.gives)} v ${Math.round(v)} at ${gate}` });
      if (!best || score > best.score) best = { tile: gate, step: -1, value: v, why: `portals to town ${o.id}`, score, gives: d.gives, passed: 0 };
    }
  }
  // (A stop on the way there first, when it costs less of the walk than it brings: stops.ts.)
  const stop = best && best.step !== -1 ? stopOnWay(l, paths, best, stops, ranked) : undefined;
  if (stop) best = { tile: stop.tile, step: stop.tile, value: stop.value, why: stop.why, score: best!.score, gives: stop.gives, passed: 0 };
  if (TOP) for (const x of top.sort((a, b) => b.score - a.score).slice(0, TOP)) note(l.s, l.h.owner, `    top ${Math.round(x.score)}: ${x.line}`);
  // The day's reason: the goals the target serves, and what the guards in the way add or cost.
  if (best?.gives) best.why += `: ${reasons(l.goals, best.gives)}${Math.round(best.passed) ? `, guards ${Math.round(best.passed)}` : ""}`;
  return best;
}

/** The chance a townless kingdom's last-day try at a town counts for at least. */
const LAST_TRY = 0.02;
/** The goals with the rivals' unseen towns in the fog (unlock.ts hiddenTowns). */
const withHidden = (g: Goals, hidden: number): Goals => (hidden ? { ...g, sight: g.sight + hidden } : g);

/** The kingdom's worth: its heroes' armies, its garrisons, its resources and a week's income, at the goals' prices. */
export function kingdomWorth(s: AdventureState, w: World, player: number, worth: number[]): number {
  let v = 0;
  for (const h of mapHeroesOf(s, player)) v += armyGold(w, h.army);
  for (const o of s.objects) if (o.town && !o.removed && o.owner === player) v += armyGold(w, o.town.garrison);
  const income = dailyIncome(s, w, player);
  s.players[player].resources.forEach((n, r) => (v += (n + 7 * income[r]) * worth[r]));
  return v;
}
/** One hero's day: walk to the best target, again and again, until nothing is worth the walk or the day is spent. */

/** FR_SORTIE=0: a hero holding a town stands in it all day (as before 2026-11-06 night). */
const [SORTIE, SORTIE_ATTACK] = [env("FR_SORTIE") !== "0", env("PL_SORTIEFRONT") === "1" ? /^attacks/ : /^attacks (?!town )/]; // (PL_SORTIEFRONT: the campaign's far town is no sortie: Warlords s1, 2026-11-08, out and back each day; =1 old)
/** FR_IDLE_ERRANDS=0: a main hero with nothing worth the walk doesn't fetch troops itself (as before 2026-11-05). */
const IDLE_ERRANDS = env("FR_IDLE_ERRANDS") !== "0";
/** FR_HOMESTANDS=0: our own towns are safe to walk into whatever the danger (before 2026-11-05). */
const HOME_STANDS = env("FR_HOMESTANDS") !== "0";
/** PL_HOMETONIGHT=0: a walk home is safe wherever it ends tonight (as until 2026-11-25). */
const HOME_TONIGHT = env("PL_HOMETONIGHT") !== "0";
/** PL_GRAB=0: only a hero holding a town counts what it is back in it from today as safe (as until 2026-11-25). */
const GRAB = env("PL_GRAB") !== "0";
export function heroDay(s: AdventureState, w: World, player: number, h: Hero, mind: Mind, mainH: Hero | undefined, claimed: Set<number>, stop: () => boolean): AdventureEvent[] {
  const events: AdventureEvent[] = [];
  const isMain = mainH?.id === h.id;
  // A second army: another hero leading a good share of the main army's strength fights as the main hero does (its
  // own fights, towns and rivals, its troops at home), rather than gathering for it. Its troops often can't join the
  // main army anyway: seven slots, full of other creatures (8-player Free for All, 2026-11-04: Pink's main hero led
  // 600,000 of its 3,300,000, two helpers 150,000 and 115,000 picked up mines while the war waited on the main hero).
  // (Only when its troops can't join: with slots free in the main army they make it stronger where it fights; 1v1 S,
  // 96 games: a helper of a quarter fighting on its own lost 43-50 where joining won 53-38.)
  const strike = !isMain && !!mainH && STRIKE > 0 && armyGold(w, h.army) >= STRIKE * armyGold(w, mainH.army) && joinable(w, mainH, h) < 0.5 * armyGold(w, h.army);
  const fights = isMain || strike;
  const targets = (mind.targets ??= {});
  // (Chests: the main hero takes the experience once its kingdom has gold coming, before that the gold: FR_CHESTXP the day.)
  // (A chest's experience is about 0.6 of its gold: taken when that is worth more than the gold, at the plan's worth.)
  if (isMain && s.day >= CHEST_XP_DAY && XP_MAIN * 0.6 > resourceWorth(s, w, player, mind)[6]) h.aiChestXp = true;
  else delete h.aiChestXp;
  // Cheap magic first, as the classic computer casts it: View Earth / Air weekly, Visions by a monster, Disguise with a
  // rival near, Scuttle Boat on a rival's way across (FR_SPELLS=0: none).
  let [castOver, doorUsed] = [false, false];
  // (Through the teleport it stands on once a day, unlock.ts PL_REVISIT: after that the routes begin on foot.)
  let hopped = false;
  if (SPELLS) events.push(...castForKnowledge(s, w, player, h), ...scuttleBoat(s, w, player, h));
  // The tiles this hero has reached today: not gone back to (the owner's Realm of Chaos, 2026-11-03: Green's main hero
  // went through a whirlpool and back twenty times a day, each side's worth seen from the other).
  const reached = new Set<number>();
  // The town the hero holds today, once it holds one: a sortie goes only as far as it can come back from (SORTIE).
  let holdAt: AdvObject | undefined;
  // (The town this hero walks toward across unexplored ground, toward.ts: its own claim, not the other heroes'.)
  let own: number | undefined;
  // Its kit in order (ai.ts heroUpkeep), then the Grail: carried into a town of ours, dug on its tile or waited for there.
  const grail = (events.push(...digAtDawn(s, w, player, h)), grailDay(s, w, player, h));
  if ((events.push(...heroUpkeep(s, w, player, h), ...grail.events), grail.stay)) return events;
  // (A town taken yesterday with the day's last step: into it before anything else.)
  const walkIn = mind.walkIn?.[h.id];
  if (walkIn !== undefined) {
    delete mind.walkIn![h.id];
    const o = s.objects[walkIn];
    if (o && !o.removed && o.owner === player && h.garrison === undefined && w.visitBy[tileOf(w, h)] !== o.id + 1) {
      const got = act(s, w, player, { type: "move", hero: h.id, to: visitTile(w, o) });
      if (got) (events.push(...got), got.forEach((ev) => arrive(s, w, player, h, ev, mainH)));
    }
  }
  atHome(s, w, player, h, mainH); // (a day that begins in a town of ours is an arrival there: arrive.ts, PL_DAWNHOME)
  for (let k = 0; k < 24 && h.movement > 0 && !h.removed && h.garrison === undefined; k++) {
    if (stop() || waitsAtGrail(s, w, h) || digsHere(s, w, h)) return events;
    if (own !== undefined) own = void claimed.delete(own);
    w.refresh(s);
    // (PL_WIN: a gold is worth what it turns into, troops or buildings (win.ts goldWorth); a fight's risk is in the
    // chance of winning itself, not a log utility over the kingdom's gold.)
    const worth = WIN ? resourceWorth(s, w, player, mind).map((x) => x * winOf(s, w, player).goldWorth) : resourceWorth(s, w, player, mind);
    const l: Look = { s, w, h, main: fights, mainHero: mainH, worth, goals: withHidden(goalsFor(fights, worth, mind.planFor, { army: pricedArmy(s, w, player, armyGold(w, h.army)), book: !!h.spells, maxMovement: h.maxMovement }), hiddenTowns(s, w, player, mainH ? armyGold(w, mainH.army) : 0)), claimed, guards: new Map(), danger: dangerOf(s, w, player), mine: power(w, h), attacks: new Set(), calls: isMain ? callsFor(s, w, player, h, mainCalls(s, w, player, h, FRONT ? frontOf(s, w, player, h) : undefined)) : new Map(), wealth: WIN ? undefined : kingdomWorth(s, w, player, worth) };
    if (reached.size && env("FR_REACHED") !== "0") l.claimed = new Set([...claimed, ...reached]);
    if (isMain) l.ferry = new Set(Object.entries(targets).filter(([id]) => Number(id) !== h.id && !s.heroes[Number(id)]?.removed).map(([, t]) => t));
    // Holding a town in danger: it stays, unless the rival can be beaten first.
    const here = w.visitBy[tileOf(w, h)] ? s.objects[w.visitBy[tileOf(w, h)] - 1] : undefined;
    // (PL_FRONT: the main hero's call home weighed against the kingdom's campaign, both expected gold a day: the town's
    // call, held today, against the front's worth by its odds over the days to it. Arrogance, seed 1, 2026-11-06:
    // Purple's main army held its town against a rival for twenty days while the campaign had a rival town four days off
    // at odds 1, worth 515,000.)
    const call = here?.town && isMain ? l.calls.get(here.id) : undefined;
    const front = FRONT && isMain && call !== undefined ? frontOf(s, w, player, h) : undefined;
    const finishing = isMain && here?.town ? finishHold(s, w, player, h, here) : undefined;
    if (finishing !== undefined) note(s, player, `${h.name} holds ${here!.id}: rival ${finishing} has no town left`);
    const holding = here?.town && here.owner === player && (finishing !== undefined || (isMain ? call !== undefined && !(front && front.rate > call) : helperHolds(s, w, player, h, here)));
    if (front && call !== undefined && front.rate > call) note(s, player, `${h.name} leaves ${here!.id} (call ${Math.round(call)}) for the campaign (${Math.round(front.rate)} a day)`);
    const mineArmy = armyGold(w, h.army);
    // Routes go on past the guards the hero beats at little cost (the far side of a passage counts: the owner's "break").
    const through = (i: number, cost = 0) => {
      // (And through our own garrisons, as a player walks in and on: Darwin's Prize, 2026-11-04, each corner's way out is a garrison; routes stopped at it, nothing behind it was ever seen, and every hero stood in its corner all game.)
      if (THROUGH && stopPass(w, s, h, i)) return true;
      // (And a rival's garrison the hero takes or beats cheaply (describe.ts garrisonToll): the walk goes into it and on.)
      const r = rivalGarrisonAt(l, i);
      if (r) return garrisonToll(l, r) !== undefined;
      const g = w.guardedBy[i] ? s.objects[w.guardedBy[i] - 1] : undefined;
      if (!g || g.type !== Obj.MONSTER) return false;
      // (A guard more than FAR_PLAY days off is judged by strength alone (fight.ts quickGuard) until the hero is near: every guard on the map in the hero's reach was played out each day its army changed, Golems Aplenty, 2026-11-06.)
      if (FAR_PLAY > 0 && cost > FAR_PLAY * Math.max(1, h.maxMovement)) {
        const q = quickGuard(w, h, g);
        return q.win && (isMain || OTHERS_FIGHT) && q.lost <= PASS_SHARE * mineArmy * (isMain ? 1 : 0.1);
      }
      if (fights) {
        const outs = monsterOutcomes(s, w, h, g);
        return passes(outs, mineArmy);
      }
      const out = againstMonster(s, w, h, g);
      return out.win && (isMain || OTHERS_FIGHT) && out.lost <= PASS_SHARE * mineArmy * (isMain ? 1 : 0.1);
    };
    const { paths, landings, boardings, yards, summon } = routesOf(s, w, h, through, undefined, !hopped);
    [l.routes, l.landings, l.boardings, l.yards, l.summon, l.through] = [paths, landings, boardings, yards, summon, through];
    // (Holding a town: only what it can come back from today, the town held again by nightfall: the sum of the way
    // there and twice the way back bounds the round trip. Quick start s-siege, seed 7, 2026-11-06: the main army stood
    // in its town two days running with a rival of 666,000 beside it and a resource for its Capitol a few tiles off.)
    holdAt = roamHome(s, w, player, h, l, paths, holdAt, isMain && !holding && SORTIE, () => (FRONT ? frontOf(s, w, player, h)?.rate : undefined), () => bestTarget(l, paths, targets[h.id])?.tile); const homeCost = holdAt ? (tileOf(w, h) === visitTile(w, holdAt) ? 0 : (paths.get(visitTile(w, holdAt))?.cost ?? Infinity)) : 0;
    const budget = holdAt && SORTIE ? leash(s, w, player, h, holdAt, homeCost) : undefined;
    if (holdAt && SORTIE) l.backToday = Math.max(0, (h.movement - homeCost) / 2);
    let t = bestTarget(l, paths, targets[h.id], budget);
    if (!t && isMain && IDLE_ERRANDS) {
      l.idle = true;
      t = bestTarget(l, paths, targets[h.id], budget);
    }
    if (holding && !holdAt) {
      holdAt = here;
      // (Also with nothing found: what it is back from tonight is judged as from the gate, bestTarget's backTonight.)
      if (SORTIE && !(t && SORTIE_ATTACK.test(t.why) && !(sortieToday(player) && (paths.get(t.tile)?.cost ?? 0) > h.movement))) (l.backToday = h.movement / 2), (t = bestTarget(l, paths, targets[h.id], leash(s, w, player, h, here!, 0)));
    }
    if (holdAt && !SORTIE && t && !SORTIE_ATTACK.test(t.why)) t = undefined;
    if (holdAt && !t) {
      const home = visitTile(w, holdAt), at = tileOf(w, h);
      // (Home along the routes, a stop of the way at a time: toward.ts firstLeg, PL_WAYSTOPS.)
      const leg = at !== home && wayStopsOn(player) ? firstLeg(l, paths, at, home) : home;
      const got = leg !== at ? act(s, w, player, { type: "move", hero: h.id, to: leg }) : null;
      if (got && (events.push(...got), leg !== home) && tileOf(w, h) !== at && h.movement > 0 && !h.removed) continue;
      note(s, player, got ? `${h.name} back in ${holdAt.name ?? holdAt.id} from its sortie` : `${h.name} holds ${holdAt.name ?? holdAt.id} against a rival`);
      break;
    }
    if (!t) {
      delete targets[h.id];
      const back = backOut(s, w, player, h);
      if (back) { events.push(...back); continue; }
      // Nothing on foot: what the fresh engine doesn't do yet (boats, whirlpools, monoliths, airships, spells to get out) the classic picker does, for this one step.
      let classic = FALLBACK ? chooseTarget(s, w, h) : -1;
      // Only scouting left on foot (or nothing): Water Walk / Fly / Summon Boat or Dimension Door over to what lies
      // across, else a boat by magic or Town Portal out, as the classic computer casts them (FR_SPELLS=0: none).
      if (SPELLS && !castOver && h.boat === undefined && (classic < 0 || h.aiExploring)) {
        castOver = true;
        const cast = castToReach(s, w, player, h);
        if (!cast.length) cast.push(...doorOver(s, w, player, h));
        if (!cast.length && classic < 0) cast.push(...castToGetOut(s, w, player, h));
        if (cast.length) {
          events.push(...cast);
          for (const ev of cast) arrive(s, w, player, h, ev, mainH);
          w.refresh(s);
          classic = chooseTarget(s, w, h);
        }
      }
      // (Not into a stronger rival's reach: the classic picker doesn't look. Strategy case danger-flee-stronger-hero,
      // 2026-11-04: the hero fled a hero with Black Dragons, found nothing worth the walk the next day, and the classic
      // picker walked it back to its town's gate, where the dragons caught it.)
      if (classic >= 0 && (l.danger.one.get(classic) ?? 0) > l.mine * BRAVE) classic = -1;
      // (Nor back to a tile this hero stood on today: the owner's Province seat, seed 1, days 21-23, the main hero stepped
      // between two tiles sixteen times a day, its corner emptied and nothing in the classic picker's sight either.)
      if (classic >= 0 && reached.has(classic)) classic = -1;
      // (Nor into a fight our own picker turned down: a guard on the way or a monster at the end that guardValue
      // refuses. Drop test, Face To Face seed 2, 2026-11-06: a rival four times our size walked in, nothing on foot was
      // worth the walk, and the classic picker sent the main army of 10,500 into a guard that left it 394.)
      if (classic >= 0 && GUARDED_STEP && refusedOnWay(l, paths, tileOf(w, h), classic)) classic = -1;
      if (classic >= 0 && classic !== tileOf(w, h)) {
        note(s, player, `${h.name}: the classic picker's step to ${classic}`);
        const before = h.movement;
        const got = act(s, w, player, { type: "move", hero: h.id, to: classic });
        if (got) {
          events.push(...got);
          for (const ev of got) arrive(s, w, player, h, ev, mainH);
        }
        if (!got || h.movement === before) break;
        reached.add(tileOf(w, h));
        continue;
      }
      // Nothing left ashore: a boat from a shipyard of ours in reach (tomorrow's routes weigh it).
      if (h.boat === undefined && orderBoat(s, w, player, h, paths)) continue;
      // (Not on a monolith's or gate's tile, nor a one-way exit: a hero there closes the way for the others. The owner's Province seat, seed 1, 2026-11-05: a scout went through the monolith out of the main hero's corner, found nothing and stayed on its exit; the main hero, 40,000 strong, saw no way out. Race for Ardintinny seed 1, 2026-11-07: Orange's scout stood on a one-way exit for days and the monolith carried nobody.)
      if (onWay(s, w, tileOf(w, h))) {
        if (stepOff(s, w, player, h, paths)) continue;
        // (Nowhere to step: a helper is dismissed rather than close the way. That scout's exit lay in a pocket of four tiles, every one in the Sorceresses' reach.)
        if (!isMain && mainH && armyGold(w, h.army) < COURIER * armyGold(w, mainH.army)) {
          note(s, player, `${h.name} retires: it closes the way through and has nowhere to go`);
          act(s, w, player, { type: "dismiss", hero: h.id });
          break;
        }
      }
      note(s, player, `${h.name}: nothing worth the walk`);
      break;
    }
    targets[h.id] = t.tile;
    if ((own = t.claim) !== undefined) claimed.add(own);
    note(s, player, `${h.name} ${t.why} at ${t.tile} (${Math.round(t.value)})`);
    // (Its way sails from a shipyard: the boat's price is kept back until it is there, economy.ts.)
    if (l.yards && sailsFromYard(l, paths, tileOf(w, h), t.tile)) mind.boatDay = s.day;
    if (env("FR_DEBUG")) note(s, player, `  danger there ${Math.round(l.danger.one.get(t.tile) ?? 0)} by ${l.danger.by.get(t.tile)?.name ?? "-"}, here ${Math.round(l.danger.one.get(tileOf(w, h)) ?? 0)}, mine ${Math.round(l.mine)}, rivals ${l.danger.rivals.map((e) => `${e.name}@${e.x},${e.y}`).join(" ")}`);
    // Town Portal there (bestTarget's step -1).
    if (t.step === -1) {
      const o = w.visitBy[t.tile] ? s.objects[w.visitBy[t.tile] - 1] : undefined;
      const cast = o ? tryCast(s, w, player, h, SPELL.TOWN_PORTAL, o.id) : [];
      if (!cast.length) break;
      events.push(...cast);
      for (const ev of cast) arrive(s, w, player, h, ev, mainH);
      continue;
    }
    // More than today's walk off: Dimension Door toward it first (once a day; FR_SPELLS=0: never).
    if (SPELLS && !doorUsed && (paths.get(t.tile)?.cost ?? 0) > h.movement) {
      doorUsed = true;
      const jumped = doorToward(s, w, player, h, t.tile);
      if (jumped.length) {
        events.push(...jumped);
        continue;
      }
    }
    const before = h.movement;
    const at = tileOf(w, h);
    // (At a shipyard's gate, its way on by the boat the yard builds: the boat is ordered and boarded like any that lies
    // there; without its price the hero waits at the yard, the price kept back from tomorrow's spending.)
    const dock = l.yards?.get(t.step);
    if (dock !== undefined && !boatAt(w, s, t.step)) {
      if (orderBoat(s, w, player, h, paths, s.objects[dock])) continue;
      mind.boatDay = s.day;
      note(s, player, `${h.name} waits at ${s.objects[dock].name ?? dock} for a boat's price`);
      break;
    }
    // (Into the shroud a step at a time: the walk stops at the last tile it can see around, or one tile on, and the next look is
    // with what it reveals. What the shroud hides may guard the way. Small 1v1, seed 21, 2026-11-06: Red's main hero of
    // 5,800 walked to explore a tile in the shroud that 12 Sentinel Automatons, unseen, guarded, and died there on day 3.)
    if (FOG_STEP && s.viewer !== undefined) t.step = sightStop(s, w, paths, at, t.step, player);
    // (A guard at the walk's end: what the plan foresaw of the fight, in the diary beside the battle's record (sim/_probe/foreseen.py).)
    const met = w.guardedBy[t.step] ? s.objects[w.guardedBy[t.step] - 1] : w.visitable(s, t.step);
    const banked = met && met.type !== Obj.MONSTER && !met.town ? bankChance(l, met) : undefined;
    const odds: { p: number; army: number; share?: number } | undefined = met?.type === Obj.MONSTER ? { p: guardChance(l, met), army: armyGold(w, h.army), share: guardShare(l, met) } : met?.town && met.owner !== player && !(met.owner >= 0 && allied(s, met.owner, player)) ? { p: siegeChance(l, met), army: armyGold(w, h.army) } : banked ? { ...banked, army: armyGold(w, h.army) } : undefined;
    // (A route that begins through the monolith or gate under the hero: entered again first, as a player's Space bar,
    // and the walk goes on from where it carries the hero. unlock.ts PL_REVISIT.)
    const way0 = mapPathTo(paths, t.step);
    let got: AdventureEvent[] | null = null;
    if (way0.length >= 2 && way0[0] === at && carriedOver(w, at, way0[1])) {
      hopped = true;
      const carried = act(s, w, player, { type: "visit", hero: h.id });
      if (carried?.some((e) => e.e === "teleport" && e.hero === h.id) && tileOf(w, h) !== at) {
        note(s, player, `  ${h.name} goes back through ${w.visitBy[at] ? (s.objects[w.visitBy[at] - 1].name ?? w.visitBy[at] - 1) : at} for ${t.tile}`);
        events.push(...carried);
        for (const ev of carried) arrive(s, w, player, h, ev, mainH);
        reached.add(tileOf(w, h));
        // (Not where the routes meant, a monolith of several exits: looked at again from here.)
        if (tileOf(w, h) !== way0[1] || stop()) continue;
        if (tileOf(w, h) === t.step) continue;
      } else {
        // (It carried nobody: a hero on its exit. The routes begin on foot for the rest of the day.)
        if (carried) events.push(...carried);
        continue;
      }
    }
    got = act(s, w, player, { type: "move", hero: h.id, to: t.step });
    if (!got) {
      if (env("FR_DEBUG")) {
        const plain = findPaths(w, s, h);
        note(s, player, `  no path: at ${at} step ${t.step} target ${t.tile} plain ${plain.has(t.step)} cost ${paths.get(t.step)?.cost} guard ${w.guardedBy[t.step]} visit ${w.visitBy[t.step]} hero ${w.heroAt[t.step]} prev ${paths.get(t.step)?.prev} first shut ${mapPathTo(paths, t.step).find((k) => !plain.has(k))}`);
      }
      // (The game refuses a way the view shows open: something stands on it the view has lost (a garrison under a
      // Cover of Darkness, aiView.ts rememberPlaces). As a person would, the hero walks the same way as far as the game
      // lets it, and sees what blocks it. Darwin's Prize seed 1, 2026-11-06: refused every morning from day 110 to 125. Halving the way, each walk from where the last ended: tile by tile from the far end was 65 refusals a try, Shadow Valleys seed 4 days 85-93, 2026-11-14.)
      const way = mapPathTo(paths, t.step).filter((k) => k !== at && !paths.get(k)?.passOnly);
      for (let lo = -1, hi = way.length - 1; hi - lo > 1 && tileOf(w, h) === (lo < 0 ? at : way[lo]); ) {
        const mid = (lo + hi) >> 1, r = act(s, w, player, { type: "move", hero: h.id, to: way[mid] });
        if (!r) hi = mid;
        else (got = [...(got ?? []), ...r]), (lo = mid), note(s, player, `  ${h.name} walks as far as the game lets it, to ${way[mid]}`);
      }
      if (!got) {
        claimed.add(t.tile);
        continue;
      }
    }
    // (A town taken in a siege: the hero stands before its gate, the town its player's (visit.ts heldAgainst, the
    // original's rule since 2026-11-21). It walks in while it has the points: the town's troops and spells are taken
    // and what holds it left there only from inside.)
    const taken = got.find((e) => e.e === "townTaken" && e.hero === h.id);
    if (taken && taken.e === "townTaken" && !h.removed) {
      const inside = h.movement > 0 ? act(s, w, player, { type: "move", hero: h.id, to: visitTile(w, s.objects[taken.object]) }) : undefined;
      if (inside) got = [...got, ...inside];
      // (No points left for the step: first thing tomorrow.)
      if (w.visitBy[tileOf(w, h)] !== taken.object + 1) (mind.walkIn ??= {})[h.id] = taken.object;
    }
    events.push(...got);
    if (odds && got.some((e) => e.e === "battle")) note(s, player, `  ${h.name}'s fight with ${met!.id}: foreseen ${odds.p.toFixed(2)}, army ${Math.round(odds.army)}${odds.share !== undefined ? `, share ${odds.share.toFixed(2)}` : ""}`);
    if (env("FR_DEBUG")) note(s, player, `  ${h.name} walked ${at} -> ${tileOf(w, h)}${h.boat !== undefined ? " afloat" : ""} (step ${t.step}, target ${t.tile}), movement ${before} -> ${h.movement}, events ${got.map((e) => e.e).join(",")}`);
    for (const ev of got) arrive(s, w, player, h, ev, mainH);
    const yard = w.visitBy[tileOf(w, h)] ? s.objects[w.visitBy[tileOf(w, h)] - 1] : undefined;
    // (On a monolith or gate that carried nobody (a hero on its exit): remembered, describe.ts leaves it for a week.)
    if (yard && (yard.type === 43 || yard.type === 45 || yard.type === 103) && !got.some((e) => e.e === "teleport")) (mind.ways ??= {})[yard.id] = s.day;
    // (At the shipyard it came for, or the one on its way across the sea (unlock.ts voyage): the boat, boarded tomorrow.)
    if (yard && tileOf(w, h) === t.tile && yard.owner === player && yardValue(l, yard) > 0) orderBoat(s, w, player, h, paths);
    else if (yard && tileOf(w, h) !== t.tile && l.yards && [...l.yards.values()].includes(yard.id) && orderBoat(s, w, player, h, paths, yard)) note(s, player, `  ${h.name} sails from ${yard.name ?? yard.id} for ${t.tile}`);
    else if (l.summon === tileOf(w, h) && tileOf(w, h) !== t.tile && (got = summonAboard(s, w, player, h)).length) (events.push(...got), note(s, player, `  ${h.name} summons a boat for ${t.tile}`));
    if (!isMain && tileOf(w, h) === t.tile) mind.gain = (mind.gain ?? 0) + Math.max(0, t.value);
    if (tileOf(w, h) === t.tile || h.removed) delete targets[h.id];
    // (Its target only when reached: a walk that stops on the way, at a garrison, a gate or a fight, goes on to it.)
    if (tileOf(w, h) === t.tile) reached.add(t.tile);
    // (A target visited from where the hero stands, an object's tile it can't stand on, is done with as much as one it
    // reached: the owner's Key to Victory from day 10, 2026-11-06, the main hero visited the object on its search tile fifteen
    // times a day from the tile beside it, two whole days, and the Fort went unpaid for.)
    if (tileOf(w, h) === at) reached.add(t.tile);
    reached.add(tileOf(w, h));
    if (h.movement === before && tileOf(w, h) === at) break;
  }
  if (targets[h.id] !== undefined) claimed.add(targets[h.id]);
  if (!stop()) (clearWay(s, w, player, h), shelter(s, w, player, h));
  return events;
}

/** Upper army of a town: what waits there for the main hero. */
export const waiting = (s: AdventureState, w: World, o: AdvObject) => armyGold(w, upperArmy(s, o));

export { handOver, makeWay, settleTown, tileOf, visitTile, townInfo };
