// The fresh AI's heroes. One main hero carries the kingdom's army and grows: it fights every guard whose battle, played
// out (fight.ts), pays in experience more than it costs in troops, the guards in passages too (the owner's "break": what lies
// behind counts). The others gather (piles, mines, the week's gold), flag what they can take without a fight, and bring
// the towns' troops to the main hero. Every hero walks to the tile with the best worth per day of walking, and keeps to
// its errand unless something clearly better comes up.
import { type AdventureEvent, allied, cannotHire, dailyIncome, dwellingCreatures, dwellingPrice, mapHeroesOf } from "../rules.ts";
import { findPaths, type PathNode } from "../movement.ts";
import { type AdventureState, type AdvObject, type Hero, Obj } from "../types.ts";
import { type World, isRevealed, visitTile } from "../world.ts";
import { affordableCount, townInfo, upperArmy } from "../town.ts";
import { useService } from "../aiWorth.ts";
import { QUICK, armyGold, againstHero, againstMonster, againstTown, monsterOutcomes } from "./fight.ts";
import { dangerOf, wallsOf } from "./danger.ts";
import { power } from "../aiThreat.ts";
import { resourceWorth } from "./economy.ts";
import { type Mind, act, env, note } from "./mind.ts";
import { chooseTarget } from "../ai.ts";
import { garrisonPass, isAirship } from "../movement.ts";
import { cannotBuildBoat, isAirshipYard } from "../rules.ts";
import { B } from "../town.ts";
import { castForKnowledge, castToGetOut, castToReach, doorOver, doorToward, scuttleBoat, tryCast } from "../aiSpells.ts";
import { cannotCastAdventure, heroMastery, portalTowns } from "../advSpells.ts";
import { SPELL } from "../../spells.ts";
import { heroPrize, pricedArmy, townPrize } from "./rivals.ts";
import { helperHolds, leaveGarrison, spareGarrison } from "./garrison.ts";
import { ashore, hiddenTowns } from "./unlock.ts";
import { stands, townCalls } from "./hold.ts";
export { stands, townCalls };
import { perGame } from "./memo.ts";
import { type Gives, type Goals, type Look, XP_MAIN, goalsFor, price, reasons } from "./graph.ts";
import { victoryOf } from "./victory.ts";
import { COURIER, KILL, courierReaches, secondArmy, OTHERS_FIGHT, TOWN_RIVAL, describe, guardValue, objectValue, yardValue } from "./describe.ts";

/** A day's walk as a share of the worth (the overhead of a stop, in days). */
const STOP = Number(env("FR_STOP") ?? 0.1);
/** How much better a new target must be to drop the errand. */
const KEEP = Number(env("FR_KEEP") ?? 1.3);
/** Heroes by week: 2 from the first day, 3 from the second week (a schedule, not a valuation: to be replaced by hires that pay, FR_HIREVALUE / FR_HIREOPEN). */
const HEROES = (env("FR_HEROES") ?? "2,3,3,4").split(",").map(Number);
/** The furthest a guard may cost the main army (share of its worth) to be passed on the way. */
const PASS_SHARE = Number(env("FR_PASS") ?? 0.3);
/** A stronger rival, by this much, who can catch the hero tomorrow makes a tile not worth going to. */
const BRAVE = Number(env("FR_BRAVE") ?? 1);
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
const CHASE = Number(env("FR_CHASE") ?? 0.3);
const FALLBACK = env("FR_FALLBACK") !== "0";
/** FR_TOP=n: the diary lists each hero's n best targets of the day (to read why one was chosen). */
const TOP = Number(env("FR_TOP") ?? 0);
/** FR_THROUGH=0: routes stop at our own garrisons (as before 2026-11-04). */
const THROUGH = env("FR_THROUGH") !== "0";
const SPELLS = env("FR_SPELLS") !== "0";
/** From this day the main hero takes a chest's experience rather than its gold. */
const CHEST_XP_DAY = Number(env("FR_CHESTXP") ?? 1);

const tileOf = (w: World, h: { x: number; y: number; z: number }) => w.index(h.x, h.y, h.z);

/** The kingdom's main hero: kept while it lives; else the one with the most levels and army. */
/** FR_REMAIN: how many times the main hero's worth (experience x2 + army) another hero must reach to take over (0: never). */
const REMAIN = Number(env("FR_REMAIN") ?? 0);
export function mainHero(s: AdventureState, w: World, player: number, mind: Mind): Hero | undefined {
  const heroes = mapHeroesOf(s, player);
  const kept = mind.main !== undefined ? heroes.find((h) => h.id === mind.main) : undefined;
  const score = (h: Hero) => h.experience * 2 + armyGold(w, h.army);
  const best = [...heroes].sort((a, b) => score(b) - score(a))[0];
  // (Kept while it lives, unless another hero has become REMAIN times its worth: Province, the owner's seat, seed 1: the
  // main hero, a level 1 with 4k, stood stuck for twenty days while a level 4 with 20k waited to hand it its army. Off by
  // default: FR_REMAIN=2 there gave level 6.5 -> 7.5 over 4 games, and nothing changed from the first seat.)
  if (kept && !(REMAIN > 0 && best && best !== kept && score(best) > REMAIN * score(kept))) return kept;
  mind.main = best?.id;
  return best;
}

/**
 * Heroes by the week's count (HEROES), or with FR_HIREVALUE=1 when one pays: the army it comes with (handed to the main
 * hero) and what a gathering hero has been bringing in a day (mind.rate, smoothed) over HIRE_LIFE days, against its
 * price at what gold is worth to the plan now.
 */
// (Off by default: on Province it went up to eight heroes; the rate counts errands done again and again. FR_HIREVALUE=1.)
const HIRE_VALUE = env("FR_HIREVALUE") === "1";
const HIRE_LIFE = Number(env("FR_HIRELIFE") ?? 14);
const HIRE_PRIOR = Number(env("FR_HIREPRIOR") ?? 300);
/**
 * FR_HIREOPEN=1 (2026-11-03: "it fundamentally values heroes too much"; the count was a schedule, 2,3,3,4 by
 * week): a third hero and on only for work nobody does. Open work = what a hero hired today would reach from our towns
 * within OPEN_DAYS (each thing at what it's worth to a gatherer, a day's walk discounting it), leaving out what lies
 * within a day of a hero we have; it must beat the hire's price and HIRE_UPKEEP.
 */
const HIRE_OPEN = env("FR_HIREOPEN") === "1";
const OPEN_DAYS = Number(env("FR_OPENDAYS") ?? 3);
const HIRE_UPKEEP = Number(env("FR_HIREUPKEEP") ?? 2500);
export function openWork(s: AdventureState, w: World, player: number, mind: Mind) {
  if (!HIRE_OPEN) return;
  const heroes = mapHeroesOf(s, player);
  const proto = heroes.find((h) => h.id !== mind.main) ?? heroes[0];
  if (!proto) return;
  // Where our heroes can be in a day: their work.
  const near = new Set<number>();
  for (const h of heroes) for (const [i, n] of findPaths(w, s, { ...h, movement: h.maxMovement }, false)) if (n.cost <= h.maxMovement) near.add(i);
  const worth = resourceWorth(s, w, player, mind);
  let best = 0;
  for (const t of s.objects) {
    if (!t.town || t.removed || t.owner !== player) continue;
    const at = visitTile(w, t);
    const h: Hero = { ...proto, x: at % w.size, y: Math.floor(at / w.size) % w.size, z: Math.floor(at / (w.size * w.size)), movement: proto.maxMovement, army: [proto.army.find((x) => x) ?? null, null, null, null, null, null, null], boat: undefined };
    const l: Look = { s, w, h, main: false, worth, goals: goalsFor(false, worth), claimed: new Set(), guards: new Map(), danger: dangerOf(s, w, player), mine: power(w, h), attacks: new Set(), calls: new Map() };
    const day = Math.max(1, h.maxMovement);
    let v = 0;
    const counted = new Set<number>();
    for (const [i, n] of findPaths(w, s, h, false)) {
      if (n.passOnly || near.has(i) || n.cost > OPEN_DAYS * day) continue;
      const o = w.visitable(s, i);
      if (!o || o.removed || counted.has(o.id) || o.type === Obj.MONSTER || o.town) continue;
      counted.add(o.id);
      const x = objectValue(l, o);
      if (x > 0) v += x / (1 + n.cost / day);
    }
    best = Math.max(best, v);
  }
  mind.open = best;
  note(s, player, `open work ${Math.round(best)}`);
}
export function hire(s: AdventureState, w: World, player: number, keep: number, mind?: Mind) {
  const week = Math.floor((s.day - 1) / 7);
  const want = HEROES[Math.min(week, HEROES.length - 1)];
  for (const o of s.objects) {
    const count = mapHeroesOf(s, player).length;
    if (count >= 8) return;
    if (!(HIRE_VALUE && mind) && !(HIRE_OPEN && mind && count >= 2) && count >= want) return;
    if (!o.town || o.removed || o.owner !== player || cannotHire(s, w, o)) continue;
    // (The second hero comes whatever the plan saves for: it gathers what the main hero leaves.)
    if (s.players[player].resources[6] - 2500 < (count >= 2 ? keep : 0)) return;
    // FR_HIREOPEN: past the second hero, one more only when yesterday's open work pays its price (openWork).
    if (HIRE_OPEN && mind && count >= 2) {
      const price = 2500 * resourceWorth(s, w, player, mind)[6] + HIRE_UPKEEP;
      if ((mind.open ?? 0) <= price) return;
      note(s, player, `hires: open work ${Math.round(mind.open ?? 0)} against ${Math.round(price)}`);
      mind.open = 0;
    } else if (HIRE_VALUE && mind && count >= 1) {
      const type = s.players[player].tavern?.[0];
      const comes = type !== undefined ? armyGold(w, s.players[player].tavernArmies?.[type] ?? []) : 0;
      const worth = comes + (mind.rate ?? HIRE_PRIOR) * HIRE_LIFE;
      const price = 2500 * resourceWorth(s, w, player, mind)[6];
      if (worth <= price) return;
      note(s, player, `hires: ${Math.round(comes)} in troops + ${Math.round(mind.rate ?? HIRE_PRIOR)} a day x ${HIRE_LIFE} against ${Math.round(price)}`);
    }
    act(s, w, player, { type: "hireHero", town: o.id, slot: 0 });
  }
}

/** The morning's book of the gatherers: yesterday's gain a hero folded into the rate, the count for today's. */
export function gatherBook(mind: Mind) {
  if (mind.gatherers) mind.rate = 0.7 * (mind.rate ?? HIRE_PRIOR) + 0.3 * ((mind.gain ?? 0) / mind.gatherers);
  mind.gain = 0;
  mind.gatherers = 0;
}
/** Today's gatherers, counted after the day's hires. */
export const countGatherers = (s: AdventureState, player: number, mind: Mind, main: Hero | undefined) => void (mind.gatherers = mapHeroesOf(s, player).filter((h) => h.id !== main?.id).length);

/** Troops from `from` to `to` (all of them but one creature, which a hero must keep), as many as fit. */
export function handOver(s: AdventureState, w: World, player: number, to: Hero, from: Hero) {
  const ids: [number, number] = [to.id, from.id];
  // (The best stacks first: when the main army's seven slots are full, what's left behind is the weakest.)
  const order = from.army.map((x, slot) => ({ x, slot })).filter((e) => e.x).sort((a, b) => b.x!.count * (w.creatures[b.x!.creature]?.aiValue ?? 0) - a.x!.count * (w.creatures[a.x!.creature]?.aiValue ?? 0));
  for (const { slot } of order) {
    const st = from.army[slot];
    if (!st) continue;
    let dest = to.army.findIndex((x) => x?.creature === st.creature);
    if (dest < 0) dest = to.army.findIndex((x) => !x);
    if (dest < 0) {
      // No room: the weakest stack of the main army goes back to make room, if this one is worth more.
      const weakest = to.army.map((x, k) => ({ x, k })).sort((a, b) => armyGold(w, [a.x]) - armyGold(w, [b.x]))[0];
      if (!weakest?.x || armyGold(w, [weakest.x]) >= armyGold(w, [st])) continue;
      act(s, w, player, { type: "transfer", heroes: ids, kind: "army", from: { who: 1, slot }, to: { who: 0, slot: weakest.k } });
      continue;
    }
    const last = from.army.filter((x) => x).length === 1;
    const count = last ? st.count - 1 : st.count;
    if (count <= 0) continue;
    act(s, w, player, { type: "transfer", heroes: ids, kind: "army", from: { who: 1, slot }, to: { who: 0, slot: dest }, count: last ? count : undefined });
  }
}

/** The main hero in a town of ours: the garrison's troops join it, then whatever the town sells and the purse allows. */
export function takeTown(s: AdventureState, w: World, player: number, h: Hero, o: AdvObject) {
  const g = o.town!.garrison;
  for (let slot = 0; slot < g.length; slot++) {
    const st = g[slot];
    if (!st) continue;
    let dest = h.army.findIndex((x) => x?.creature === st.creature);
    if (dest < 0) dest = h.army.findIndex((x) => !x);
    if (dest < 0) continue;
    act(s, w, player, { type: "moveStack", town: o.id, from: { who: "garrison", slot }, to: { who: "hero", slot: dest } });
  }
}

/** A map dwelling we stand at: buy what fits and the purse allows (it was flagged on the way in). */
function buyAtDwelling(s: AdventureState, w: World, player: number, h: Hero, o: AdvObject) {
  (dwellingCreatures(o) ?? []).forEach((creature, slot) => {
    const avail = o.dwelling?.available[slot] ?? 0;
    if (!avail || !h.army.some((x) => !x || x.creature === creature)) return;
    const n = affordableCount(dwellingPrice(w, o, creature), s.players[player].resources, avail);
    if (n > 0) act(s, w, player, { type: "recruitDwelling", hero: h.id, object: o.id, slot, count: n });
  });
}

/** Unexplored tiles around a tile, a little worth each. */
function fogAt(s: AdventureState, w: World, player: number, i: number): number {
  const x = i % w.size;
  const y = Math.floor(i / w.size) % w.size;
  const z = Math.floor(i / (w.size * w.size));
  let n = 0;
  for (let dy = -5; dy <= 5; dy++)
    for (let dx = -5; dx <= 5; dx++) {
      const j = w.index(x + dx, y + dy, z);
      if (j >= 0 && !isRevealed(s, player, j)) n++;
    }
  return n;
}

/** The hero's best target tile today: its worth per day of walking, the guards on the way and the hero's errand counted. */
export function bestTarget(l: Look, paths: Map<number, PathNode>, errand?: number): { tile: number; step: number; value: number; why: string } | undefined {
  const top: { score: number; line: string }[] = [];
  const { s, w, h } = l;
  const day = Math.max(1, h.maxMovement);
  const start = tileOf(w, h);
  let best: { tile: number; step: number; value: number; why: string; score: number; gives?: Gives; passed: number } | undefined;
  // A rival that wins when it strikes first (played out, it attacking us), however even the armies look: the tiles it
  // reaches tomorrow are as dangerous as a stronger one's. Strategy case vs-human-even-armies-hold, 2026-11-04: armies
  // of 16,000 and 14,900, ours walked to within a day of the human's and was beaten when it struck first.
  const struck = new Map<number, boolean>();
  const strikes = (e: Hero) => {
    let v = struck.get(e.id);
    if (v === undefined) struck.set(e.id, (v = l.main && power(w, e) > 0.5 * l.mine && againstHero(s, w, e, h).win));
    return v;
  };
  for (const [i, node] of paths) {
    if (i === start || node.passOnly) continue;
    if (l.claimed.has(i)) continue;
    let v = 0;
    let why = "";
    let gives: Gives | undefined;
    const guard = w.guardedBy[i] ? s.objects[w.guardedBy[i] - 1] : undefined;
    const o = w.visitable(s, i);
    const other = w.heroAt[i] ? s.heroes[w.heroAt[i] - 1] : undefined;
    if (other && other.owner === h.owner && other.id !== h.id) {
      // A hero of ours: the main hero gets the other's troops; another hero takes its own to the main one.
      // (What the meeting adds to the main army: its best seven stacks of the two armies over its own. A second army
      // goes too when that is worth its own fights.)
      if (l.mainHero && other.id === l.mainHero.id && h.id !== l.mainHero.id) {
        gives = { troops: mergeGain(w, l.mainHero, h) };
        v = price(l.goals, gives);
        why = "brings troops";
      } else if (l.idle && l.mainHero?.id === h.id) {
        // (The main hero with nothing worth the walk goes for the troops another hero holds: the best seven of both
        // armies are its. The owner's Province seat, seed 1, 2026-11-05: a helper took the town's 25,000 as a second army it
        // couldn't use while the main hero, 16,800, stood idle before the Arch Mages it needed them for.)
        gives = { troops: mergeGain(w, h, other) };
        v = price(l.goals, gives);
        why = "fetches troops";
      }
    } else if (other && other.owner !== h.owner && !allied(s, other.owner, h.owner)) {
      // A rival hero: beaten if the battle, played out, is won (at its town's gate, behind the town's walls).
      const town = o?.town ? o : undefined;
      // (Not played when it can't pay: the main hero takes a battle costing up to half its army, another hero a tenth,
      // and by Lanchester's law the losses are the square of the strength ratio: under 0.9 and 2.5 times the rival's
      // strength neither is met. Those battles were most of an 8-player game's time.)
      // (A hero carrying more than the main hero has meets a rival as the main army would: on its way the army is that
      // hero's. Drop test, Sands of Blood, seed 1, 2026-11-04: a level-1 hero bringing 23,700 to a main hero of 11,000
      // found a rival of 11,850 in our town; as a helper it needed 2.5 times the rival, went back and forth for five days
      // and never retook it. Only against rivals: taking guards too, it was a day late with the owner's Castle.)
      const carries = CARRIER && !l.main && !!l.mainHero && l.mainHero.id !== h.id && armyGold(w, h.army) > armyGold(w, l.mainHero.army);
      if (QUICK && power(w, h) < (l.main || carries ? 0.9 : 2.5) * power(w, other) * (town ? wallsOf(town) : 1)) continue;
      const out = town ? againstTown(s, w, h, town, other) : againstHero(s, w, h, other);
      if (env("FR_DEBUG")) note(s, h.owner, `  vs ${other.name}${town ? " in town" : ""}: ${other.army.map((x) => (x ? `${x.count} ${w.creatures[x.creature]?.name}` : "")).filter(Boolean).join(", ")} prim ${other.primary.join("/")} -> win ${out.win} share ${out.share.toFixed(2)}`);
      if (!out.win || out.share > (l.main ? 0.5 : 0.1)) continue;
      gives = { xp: out.xp, lost: out.lost, town: town ? townPrize(s, w, h.owner, town, TOWN_RIVAL) : 0, rival: heroPrize(s, w, h.owner, other, KILL), victory: victoryOf(s, h, town, other) };
      v = price(l.goals, gives);
      // A hero in the field moves on its own turn: one we can't reach today is caught only if it stays, and one weaker
      // than us doesn't (the danger map sends it off). Each day of the chase keeps CHASE of the prize (8-player Free for
      // All, 2026-11-04: Green's main hero of 1,200,000 spent days 158-175 after six rival heroes in turn, caught none,
      // and took two towns in those 18 days).
      if (!town && node.cost > h.movement) v *= CHASE ** Math.ceil((node.cost - h.movement) / day);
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
      }
    } else if (!guard && node.cost > 0 && i % 2 === 0) {
      // Open ground: what it shows of the shroud.
      const fog = fogAt(s, w, h.owner, i);
      if (fog >= 12) {
        gives = { sight: fog };
        v = price(l.goals, gives);
        why = "explores";
      }
    }
    // (What it brings itself; the guards in the way are the price of getting there.)
    const own = v;
    if (guard && guard !== o) {
      const g = guardValue(l, guard);
      if (g === undefined) continue;
      v += g;
    }
    // The guards passed on the way (the route went through them: see `through`), each fought once.
    let step = i;
    const fought = new Set<number>();
    for (let k = node.prev, next = i; k >= 0 && k !== start; next = k, k = paths.get(k)?.prev ?? -1) {
      // (A teleport on the way, a Subterranean Gate or a monolith: the walk goes to its entrance, the next day's from its exit.)
      if (w.teleportTo[k] - 1 === next || l.landings?.has(k)) step = k;
      // (A garrison of ours on the way: the walk goes into it and on from there.)
      if (THROUGH && garrisonPass(w, s, h, k)) step = k;
      const gk = w.guardedBy[k] ? s.objects[w.guardedBy[k] - 1] : w.visitable(s, k)?.type === Obj.MONSTER ? w.visitable(s, k) : undefined;
      if (!gk) continue;
      // (The walk stops at the first guarded tile: the fight is there, whichever guard it is.)
      step = k;
      if (!fought.has(gk.id) && gk !== guard) {
        fought.add(gk.id);
        v += guardValue(l, gk) ?? -1e9;
      }
    }
    if (v <= 0) continue;
    // Where a stronger rival can catch the hero tomorrow: not worth it (unless it's that rival we go for, or home). Both
    // the target and, when it's further than today's walk, where the walk ends tonight (medium 1v1 seed 6: a hero with
    // the town's army went for a safe mine two days off, stopped halfway inside the rival's reach and was taken).
    let tonight = i;
    if (FLEE) for (let k = i; k >= 0 && k !== start && (paths.get(k)?.cost ?? 0) > h.movement; k = paths.get(k)?.prev ?? -1) tonight = paths.get(k)?.prev ?? k;
    const worse = (l.danger.one.get(tonight) ?? 0) > (l.danger.one.get(i) ?? 0) ? tonight : i;
    const threat = l.danger.one.get(worse) ?? 0;
    const by = l.danger.by.get(worse);
    // (Or any town when we have none left: without one the game ends within the week, whatever the danger. Strategy case
    // vs-human-townless-retake, 2026-11-04: townless, our hero kept out of a strong human hero's reach and never took
    // back its empty town.)
    // (Our own town only where the hero would stand there (stands): drop test, Sands of Blood seed 2, 2026-11-05, a
    // rival of 39,600 walked at our town; danger 95,000 against 40,700 with the main hero inside, and the main hero
    // of 17,900 walked home anyway and lost itself with the town.)
    const townless = !!s.players[h.owner].noTown;
    const home = o?.town && (townless || (o.owner === h.owner && (!HOME_STANDS || stands(s, w, o, h, threat))));
    if ((threat > l.mine * BRAVE || (by && strikes(by))) && !(by && l.attacks.has(by.id) && other?.id === by.id) && !home) {
      if (FLEE && threat > l.mine * DREAD) continue;
      // (Caught there, the army is gone: that is the price of the walk, not a tenth of the target's worth. Strategy case
      // vs-human-even-armies-hold, 2026-11-04: a target worth 56,000, a tenth of it, 5,600, was still the day's best, and
      // our army of 16,000 walked within reach of a stronger human one and was beaten.)
      v = DANGER_TENTH ? v * 0.1 : v * 0.1 - armyGold(w, h.army);
      if (v <= 0) continue;
    }
    const days = node.cost / day + STOP;
    let score = v / days;
    if (i === errand) score *= KEEP;
    if (TOP) top.push({ score, line: `${why} ${gives ? reasons(l.goals, gives) : ""} v ${Math.round(v)} days ${days.toFixed(1)} at ${i}` });
    if (!best || score > best.score) best = { tile: i, step, value: v, why, score, gives, passed: v - own };
  }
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
  if (TOP) for (const x of top.sort((a, b) => b.score - a.score).slice(0, TOP)) note(l.s, l.h.owner, `    top ${Math.round(x.score)}: ${x.line}`);
  // The day's reason: the goals the target serves, and what the guards in the way add or cost.
  if (best?.gives) best.why += `: ${reasons(l.goals, best.gives)}${Math.round(best.passed) ? `, guards ${Math.round(best.passed)}` : ""}`;
  return best;
}

/**
 * What `from` meeting `to` adds to `to`'s army: the best seven stacks of the two (the same creatures together) over
 * what `to` has; `from` keeps one creature. On Province (2026-11-04) the leader's main army held seven kinds of its own
 * town's and its helpers three other towns' creatures: a helper was worth its whole army to the main hero, and went;
 * now the meeting is worth what the main army gains in it.
 */
export function mergeGain(w: World, to: Hero, from: Hero): number {
  const by = new Map<number, number>();
  // (A hero keeps one creature of its last stack: handOver.)
  const last = from.army.filter((x) => x && x.count > 0).length === 1;
  for (const x of to.army) if (x && x.count > 0) by.set(x.creature, (by.get(x.creature) ?? 0) + x.count);
  for (const x of from.army) if (x && x.count > (last ? 1 : 0)) by.set(x.creature, (by.get(x.creature) ?? 0) + x.count - (last ? 1 : 0));
  const stacks = [...by].map(([creature, count]) => ({ creature, count })).sort((a, b) => armyGold(w, [b]) - armyGold(w, [a]));
  const best = armyGold(w, stacks.slice(0, 7));
  return Math.max(0, best - armyGold(w, to.army));
}

/** The goals with the rivals' unseen towns in the fog (unlock.ts hiddenTowns). */
const withHidden = (g: Goals, hidden: number): Goals => (hidden ? { ...g, sight: g.sight + hidden } : g);

/** The gold of `from`'s troops that would fit in `to`'s army: stacks of creatures it has, then one per free slot, best first. */
export function joinable(w: World, to: Hero, from: Hero): number {
  let free = to.army.filter((x) => !x).length;
  let v = 0;
  const stacks = from.army.filter((x) => !!x).sort((a, b) => armyGold(w, [b]) - armyGold(w, [a]));
  for (const x of stacks) {
    if (to.army.some((y) => y?.creature === x!.creature)) v += armyGold(w, [x]);
    else if (free > 0) (free--, (v += armyGold(w, [x])));
  }
  return v;
}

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
/** Steps the hero to the nearest free tile in reach that is no teleport's. */
function stepOff(s: AdventureState, w: World, player: number, h: Hero, paths: Map<number, PathNode>): boolean {
  let best = -1;
  let cost = Infinity;
  for (const [i, node] of paths) {
    if (node.passOnly || node.cost <= 0 || node.cost > h.movement || node.cost >= cost) continue;
    if (w.teleportTo[i] || w.visitBy[i] || w.heroAt[i] || w.guardedBy[i]) continue;
    [best, cost] = [i, node.cost];
  }
  if (best < 0) return false;
  note(s, player, `${h.name} steps off the way through`);
  return !!act(s, w, player, { type: "move", hero: h.id, to: best });
}

/** FR_IDLE_ERRANDS=0: a main hero with nothing worth the walk doesn't fetch troops itself (as before 2026-11-05). */
const IDLE_ERRANDS = env("FR_IDLE_ERRANDS") !== "0";
/** FR_HOMESTANDS=0: our own towns are safe to walk into whatever the danger (before 2026-11-05). */
const HOME_STANDS = env("FR_HOMESTANDS") !== "0";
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
  let castOver = false;
  let doorUsed = false;
  if (SPELLS) events.push(...castForKnowledge(s, w, player, h), ...scuttleBoat(s, w, player, h));
  // The tiles this hero has reached today: not gone back to (the owner's Realm of Chaos, 2026-11-03: Green's main hero
  // went through a whirlpool and back twenty times a day, each side's worth seen from the other).
  const reached = new Set<number>();
  for (let k = 0; k < 24 && h.movement > 0 && !h.removed && h.garrison === undefined; k++) {
    if (stop()) return events;
    w.refresh(s);
    const worth = resourceWorth(s, w, player, mind);
    const l: Look = { s, w, h, main: fights, mainHero: mainH, worth, goals: withHidden(goalsFor(fights, worth, mind.planFor, { army: pricedArmy(s, w, player, armyGold(w, h.army)), book: !!h.spells, maxMovement: h.maxMovement }), hiddenTowns(s, w, player, mainH ? armyGold(w, mainH.army) : 0)), claimed, guards: new Map(), danger: dangerOf(s, w, player), mine: power(w, h), attacks: new Set(), calls: isMain ? townCalls(s, w, player, h) : new Map(), wealth: kingdomWorth(s, w, player, worth) };
    if (reached.size && env("FR_REACHED") !== "0") l.claimed = new Set([...claimed, ...reached]);
    // Holding a town in danger: it stays, unless the rival can be beaten first.
    const here = w.visitBy[tileOf(w, h)] ? s.objects[w.visitBy[tileOf(w, h)] - 1] : undefined;
    const holding = here?.town && here.owner === player && (isMain ? l.calls.has(here.id) : helperHolds(s, w, player, h, here));
    const mineArmy = armyGold(w, h.army);
    // Routes go on past the guards the hero beats at little cost (the far side of a passage counts: the owner's "break").
    const through = (i: number) => {
      // (And through our own garrisons, as a player walks in and on: Darwin's Prize, 2026-11-04, each corner's way out
      // is a garrison; routes stopped at it, nothing behind it was ever seen, and every hero stood in its corner all game.)
      if (THROUGH && garrisonPass(w, s, h, i)) return true;
      const g = w.guardedBy[i] ? s.objects[w.guardedBy[i] - 1] : undefined;
      if (!g || g.type !== Obj.MONSTER) return false;
      if (fights) {
        const outs = monsterOutcomes(s, w, h, g);
        return outs.every((o) => o.win) && outs.reduce((a, o) => a + o.lost, 0) / outs.length <= PASS_SHARE * mineArmy;
      }
      const out = againstMonster(s, w, h, g);
      return out.win && (isMain || OTHERS_FIGHT) && out.lost <= PASS_SHARE * mineArmy * (isMain ? 1 : 0.1);
    };
    // (Through teleports too: the other level and the monoliths' far ends count.)
    const { paths, landings } = ashore(s, w, h, findPaths(w, s, h, false, through, true), through);
    [l.routes, l.landings] = [paths, landings];
    l.through = through;
    let t = bestTarget(l, paths, targets[h.id]);
    if (!t && isMain && IDLE_ERRANDS) {
      l.idle = true;
      t = bestTarget(l, paths, targets[h.id]);
    }
    if (holding && t && !t.why.startsWith("attacks")) t = undefined;
    if (holding && !t) {
      note(s, player, `${h.name} holds ${here!.name ?? here!.id} against a rival`);
      break;
    }
    if (!t) {
      delete targets[h.id];
      // Nothing on foot: what the fresh engine doesn't do yet (boats, whirlpools, monoliths, airships, spells to get
      // out) the classic picker does, for this one step.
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
      // (Not on a monolith's or gate's tile: a hero there closes the way for the others. The owner's Province seat, seed 1,
      // 2026-11-05: a scout went through the monolith out of the main hero's corner, found nothing and stayed on its
      // exit; the main hero, 40,000 strong, saw no way out for the rest of the game.)
      if (w.teleportTo[tileOf(w, h)]) {
        if (stepOff(s, w, player, h, paths)) continue;
        // (Nowhere to step: a helper is dismissed rather than close the way. That scout's exit lay in a pocket of four
        // tiles, every one in the Sorceresses' reach.)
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
    note(s, player, `${h.name} ${t.why} at ${t.tile} (${Math.round(t.value)})`);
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
    const got = act(s, w, player, { type: "move", hero: h.id, to: t.step });
    if (!got) {
      if (env("FR_DEBUG")) {
        const plain = findPaths(w, s, h);
        note(s, player, `  no path: at ${at} step ${t.step} target ${t.tile} plain ${plain.has(t.step)} cost ${paths.get(t.step)?.cost} guard ${w.guardedBy[t.step]} visit ${w.visitBy[t.step]} hero ${w.heroAt[t.step]} prev ${paths.get(t.step)?.prev}`);
      }
      claimed.add(t.tile);
      continue;
    }
    events.push(...got);
    if (env("FR_DEBUG")) note(s, player, `  ${h.name} walked ${at} -> ${tileOf(w, h)} (step ${t.step}, target ${t.tile}), movement ${before} -> ${h.movement}, events ${got.map((e) => e.e).join(",")}`);
    for (const ev of got) arrive(s, w, player, h, ev, mainH);
    // At the shipyard it came for: the boat (tomorrow's routes weigh it, today's what's left of the day).
    const yard = w.visitBy[tileOf(w, h)] ? s.objects[w.visitBy[tileOf(w, h)] - 1] : undefined;
    if (yard && tileOf(w, h) === t.tile && yard.owner === player && yardValue(l, yard) > 0) orderBoat(s, w, player, h, paths);
    if (!isMain && tileOf(w, h) === t.tile) mind.gain = (mind.gain ?? 0) + Math.max(0, t.value);
    if (tileOf(w, h) === t.tile || h.removed) delete targets[h.id];
    // (Its target only when reached: a walk that stops on the way, at a garrison, a gate or a fight, goes on to it.)
    if (tileOf(w, h) === t.tile) reached.add(t.tile);
    reached.add(tileOf(w, h));
    if (h.movement === before && tileOf(w, h) === at) break;
  }
  if (targets[h.id] !== undefined) claimed.add(targets[h.id]);
  if (!stop()) shelter(s, w, player, h);
  return events;
}

/** A boat built at a shipyard of ours the hero can walk to (one at a time; 3000 gold in hand). */
function orderBoat(s: AdventureState, w: World, player: number, h: Hero, paths: Map<number, PathNode>): boolean {
  const boatDay = perGame(w, "boatDay", () => new Map<number, number>());
  if (s.players[player].resources[6] < 3000 || boatDay.get(player) === s.day) return false;
  if ([...paths.keys()].some((i) => { const o = w.visitable(s, i); return o?.type === 8 && !o.removed && o.carriedBy === undefined && !isAirship(o); })) return false;
  const yard = s.objects.find((o) => !o.removed && o.owner === player && ((o.type === Obj.SHIPYARD && !isAirshipYard(o)) || o.town?.built.includes(B.SHIPYARD)) && !cannotBuildBoat(s, w, o, player) && (paths.has(visitTile(w, o)) || visitTile(w, o) === tileOf(w, h)));
  if (!yard) return false;
  boatDay.set(player, s.day);
  note(s, player, `${h.name}: a boat built at ${yard.name ?? yard.id}`);
  return !!act(s, w, player, { type: "buildBoat", object: yard.id });
}

/** The day's walking over: a hero a stronger rival can catch tomorrow gets into a town of ours in reach, if any. */
/**
 * Before the heroes move: one of ours other than the main hero standing at the gate of a town of ours a rival can reach
 * tomorrow goes up into the garrison (its place free), behind the walls, and leaves the gate to the main hero. Strategy
 * case vs-human-hold-together, 2026-11-04: a helper of 126 stood in the capital's gate, the main hero of 11,000 found
 * the town no target (a hero of ours stood there) and all three walked off; the town fell.
 */
export function makeWay(s: AdventureState, w: World, player: number, main: Hero | undefined) {
  const d = dangerOf(s, w, player);
  for (const h of mapHeroesOf(s, player)) {
    if (h.id === main?.id || h.garrison !== undefined) continue;
    const here = w.visitBy[tileOf(w, h)] ? s.objects[w.visitBy[tileOf(w, h)] - 1] : undefined;
    if (!here?.town || here.owner !== player || !(d.one.get(tileOf(w, h)) ?? 0)) continue;
    if (s.heroes.some((x) => !x.removed && x.garrison === here.id)) continue;
    act(s, w, player, { type: "swapGarrison", town: here.id });
    if (h.garrison === here.id) note(s, player, `${h.name} goes up into town ${here.id}'s garrison`);
  }
}

export function shelter(s: AdventureState, w: World, player: number, h: Hero) {
  if (h.removed || h.garrison !== undefined || !h.movement) return;
  const d = dangerOf(s, w, player);
  const threat = d.one.get(tileOf(w, h)) ?? 0;
  if (threat <= power(w, h) * BRAVE) return;
  // (In a town of ours that holds with it, behind the walls: it stays. Strategy case vs-human-stand-behind-walls,
  // 2026-11-04: the main hero held its town for a day, then fled out of it into the open, the town fell.)
  const here = w.visitBy[tileOf(w, h)] ? s.objects[w.visitBy[tileOf(w, h)] - 1] : undefined;
  if (here?.town && here.owner === player && stands(s, w, here, h, threat)) return;
  const paths = findPaths(w, s, h);
  let best = -1;
  let cost = Infinity;
  for (const o of s.objects) {
    if (!o.town || o.removed || o.owner !== player) continue;
    // (Only a town that holds with it: one that doesn't is a trap. Strategy case danger-flee-stronger-hero, 2026-11-04:
    // a hero of 3,500 ran for its town from a hero with twelve Black Dragons, 107,000, and was caught at the gate.)
    if (!stands(s, w, o, h, threat)) continue;
    const gate = visitTile(w, o);
    const node = paths.get(gate);
    if (node && node.cost <= h.movement && node.cost < cost && !w.heroAt[gate]) [best, cost] = [gate, node.cost];
  }
  if (best >= 0) {
    note(s, player, `${h.name} shelters in a town from a stronger rival`);
    act(s, w, player, { type: "move", hero: h.id, to: best });
    return;
  }
  // No town in reach: out of the rival's reach, if it can (the tile nearest home), else the least dangerous one (seed 4
  // of the small 1v1 maps: the main hero stood where it was, was caught on day 9 and gave up its army).
  if (!FLEE) return;
  const mine = power(w, h) * BRAVE;
  const home = s.objects.find((o) => o.town && !o.removed && o.owner === player);
  const hx = home ? home.x : h.x;
  const hy = home ? home.y : h.y;
  let to = -1;
  let key = [Infinity, Infinity, Infinity];
  // (Out of tomorrow's reach first, then of the day after's; where neither can be, as far from the hunter as it gets,
  // not towards home. Strategy case danger-flee-stronger-hero, 2026-11-04: every tile in reach was in the dragons'
  // reach alike, the nearest to home won, and the hero ran into its map corner and was caught there on day 4.)
  const hunter = d.by.get(tileOf(w, h));
  for (const [i, node] of paths) {
    if (node.cost > h.movement || w.heroAt[i] || w.guardedBy[i] || w.visitable(s, i)) continue;
    const t = d.one.get(i) ?? 0;
    const t2 = d.two.get(i) ?? 0;
    const x = i % w.size;
    const y = Math.floor(i / w.size) % w.size;
    const safe = t <= mine;
    const k = [safe ? 0 : t, t2 <= mine ? 0 : t2, safe || !hunter ? Math.hypot(x - hx, y - hy) : -Math.hypot(x - hunter.x, y - hunter.y)];
    if (k[0] < key[0] || (k[0] === key[0] && (k[1] < key[1] || (k[1] === key[1] && k[2] < key[2])))) [to, key] = [i, k];
  }
  if (to >= 0 && to !== tileOf(w, h) && (key[0] < (d.one.get(tileOf(w, h)) ?? 0) || (hunter && key[2] < -Math.hypot(h.x - hunter.x, h.y - hunter.y)))) {
    note(s, player, `${h.name} flees a stronger rival`);
    act(s, w, player, { type: "move", hero: h.id, to });
  }
}

/**
 * The main hero in a town of ours: troops left in the garrison to hold it (garrison.ts), unless that takes most of its
 * army and the town calls the hero itself to hold it: the hero and its army together hold, its troops alone don't. Strategy case
 * vs-human-stand-behind-walls, 2026-11-04: the main hero left all but 445 of its 12,000 in the garrison against a human
 * army of 13,400 (walls counted, they held on paper) and walked off; the garrison, with no hero's skills, lost.
 */
export function settleTown(s: AdventureState, w: World, player: number, h: Hero, o: AdvObject) {
  // (Most of the army, rather than half of it, stays with the hero: the hero holds the town itself. A part that holds
  // goes to the garrison: Strategy case vs-human-retake-town, the hero held its capital all day against a scout of 1,400
  // instead of leaving a few troops and retaking its second town.)
  if (leaveGarrison(s, w, player, h, o, true) > 0.5 * armyGold(w, h.army) && townCalls(s, w, player, h).has(o.id)) return;
  leaveGarrison(s, w, player, h, o);
}

/** What the hero does on arrival: home troops and recruits, a dwelling's creatures, a service, a meeting. */
function arrive(s: AdventureState, w: World, player: number, h: Hero, ev: AdventureEvent, mainH: Hero | undefined) {
  if (h.removed) return;
  const isMain = mainH?.id === h.id;
  if (ev.e === "town" && s.objects[ev.object]?.owner === player) {
    const o = s.objects[ev.object];
    // (The main hero takes the troops; another hero takes them to the main one when they are worth fetching.)
    // (Not what holds a town in need: garrison.ts.)
    const all = armyGold(w, o.town!.garrison);
    if (env("FR_DEBUG")) note(s, player, `  ${h.name} at town ${o.id}: garrison ${Math.round(all)}, spare ${Math.round(spareGarrison(s, w, player, o))}, main ${mainH?.name}`);
    if (isMain || (mainH && all >= COURIER * armyGold(w, mainH.army) && spareGarrison(s, w, player, o) >= all && (courierReaches(w, o, mainH) || secondArmy(s, w, h, o, mainH) > 0))) takeTown(s, w, player, h, o);
    // (What holds the town stays, or goes back from the main army.)
    if (isMain) settleTown(s, w, player, h, o);
  }
  if (ev.e === "dwelling" && isMain) buyAtDwelling(s, w, player, h, s.objects[ev.object]);
  if (ev.e === "market" && ev.hero === h.id) useService(s, w, player, h, s.objects[ev.object]);
  if (ev.e === "meet") {
    const a = s.heroes[ev.hero];
    const b = s.heroes[ev.other];
    if (a?.owner === player && b?.owner === player && mainH && (a.id === mainH.id || b.id === mainH.id)) handOver(s, w, player, mainH, a.id === mainH.id ? b : a);
  }
}

/** Upper army of a town: what waits there for the main hero. */
export const waiting = (s: AdventureState, w: World, o: AdvObject) => armyGold(w, upperArmy(s, o));

export { tileOf, visitTile, townInfo };
