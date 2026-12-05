// What a meeting of two heroes of ours does to the main army: the best seven stacks of both (heroes.ts).
import type { ArmySlot, Hero } from "../types.ts";
import type { World } from "../world.ts";
import { armyGold } from "./fight.ts";
import { env, grandOn, seatOn } from "./mind.ts";

/**
 * What `from` meeting `to` adds to `to`'s army: the best seven stacks of the two (the same creatures together) over
 * what `to` has; `from` keeps one creature. On Province (2026-11-04) the leader's main army held seven kinds of its own
 * town's and its helpers three other towns' creatures: a helper was worth its whole army to the main hero, and went;
 * now the meeting is worth what the main army gains in it.
 */
export function mergeGain(w: World, to: Hero, from: Hero): number {
  return Math.max(0, armyGold(w, merged(w, to, from)) - armyGold(w, to.army));
}

/** The army `to` leads after meeting `from`: the best seven stacks of the two (`from` keeps one creature). */
export function merged(w: World, to: Hero, from: Hero): ArmySlot[] {
  const by = new Map<number, number>();
  // (A hero keeps one creature of its last stack: handOver.)
  const last = from.army.filter((x) => x && x.count > 0).length === 1;
  for (const x of to.army) if (x && x.count > 0) by.set(x.creature, (by.get(x.creature) ?? 0) + x.count);
  for (const x of from.army) if (x && x.count > (last ? 1 : 0)) by.set(x.creature, (by.get(x.creature) ?? 0) + x.count - (last ? 1 : 0));
  const stacks = [...by].map(([creature, count]) => ({ creature, count })).sort((a, b) => armyGold(w, [b]) - armyGold(w, [a]));
  return stacks.slice(0, 7);
}

/**
 * PL_SWAP=1 (trial of 2026-11-27, off): a hero in a town of ours leads the best seven stacks of its army and the town's
 * troops together, as two heroes of ours do when they meet (merged, arrive.ts handOver): its weakest stacks go into
 * the garrison for the garrison's better ones. A hero took a town's troops only into a free slot or onto a stack of
 * the same creature (garrison.ts takeTown), and the walk there was priced by the same count (describe.ts), so an army
 * of seven kinds took nothing and was sent for nothing. A Viking We Shall Go, six computers at Hard, seed 1 (the Mac's
 * record of 2026-11-27, rec/_tools/vspare.ts): Italy on day 105, Edric's main army of 154,275 in seven full slots, its
 * helpers' 58,065 and 30,090 in seven each; of Taranto's 95,220 the main army "fit" 0, of Rome's 86,575 it fit
 * 20,000, of Copenhagen's 39,280 it fit 0, and the helpers the same; Spain's Spadum, 115,395 in seven slots, fit 0 of
 * Nice's 77,700, 0 of Calais's 57,300 and 0 of Kiev's 43,700. On day 196 Italy led 1.0M and its towns held 2.1M.
 * By the seat: PL_OFF_SWAP.
 */
const SWAP = env("PL_SWAP") === "1";
// (With the grand strategy, kingdom/strategy.ts, always: its muster is reckoned in the best seven kinds.)
export const swapOn = (player: number) => seatOn(SWAP, player, "SWAP") || grandOn(player);

/** The best seven stacks of an army and more stacks together (the same creatures joined), the best first. */
export function bestSeven(w: World, army: readonly (ArmySlot | null | undefined)[], more: readonly (ArmySlot | null | undefined)[]): ArmySlot[] {
  const by = new Map<number, number>();
  for (const x of [...army, ...more]) if (x && x.count > 0) by.set(x.creature, (by.get(x.creature) ?? 0) + x.count);
  return [...by].map(([creature, count]) => ({ creature, count })).sort((a, b) => armyGold(w, [b]) - armyGold(w, [a])).slice(0, 7);
}

/** What `more` adds to an army that keeps the best seven stacks of both. */
export function gainWith(w: World, army: readonly (ArmySlot | null | undefined)[], more: readonly (ArmySlot | null | undefined)[]): number {
  return Math.max(0, armyGold(w, bestSeven(w, army, more)) - armyGold(w, bestSeven(w, army, [])));
}

/** The gold of `from`'s troops that would fit in `to`'s army: stacks of creatures it has, then one per free slot, best first. */
export function joinable(w: World, to: Hero, from: Hero): number {
  return fits(w, to, from.army);
}

/** The gold of these stacks that would fit in `to`'s army: its own kinds, then one kind per free slot, best first. */
export function fits(w: World, to: Hero, stacks: (ArmySlot | null | undefined)[]): number {
  let free = to.army.filter((x) => !x).length;
  let v = 0;
  const kinds = new Set(to.army.filter((x) => x && x.count > 0).map((x) => x!.creature));
  const by = new Map<number, number>();
  for (const x of stacks) if (x && x.count > 0) by.set(x.creature, (by.get(x.creature) ?? 0) + armyGold(w, [x]));
  for (const [creature, gold] of [...by].sort((a, b) => b[1] - a[1])) {
    if (kinds.has(creature)) v += gold;
    else if (free > 0) (free--, (v += gold));
  }
  return v;
}

/**
 * PL_LEADER=1 (trial of 2026-11-27, off): a candidate for the kingdom's main hero is reckoned to lead the best seven
 * stacks of its army and of the kingdom's others that come to it (gainWith), as two heroes of ours do when they meet
 * (merged, arrive.ts handOver). The rest was counted only as far as it fit the candidate's own kinds and free slots
 * (fits): a veteran whose army had worn down to seven small stacks was worth nothing more, the title went to a hero
 * hired at a pile, and the kingdom's best leader walked its last creatures to a level 1. A Viking We Shall Go, six
 * computers at Hard, seed 1, replayed from day 62 with the troop rules (PL_SWAP, PL_HIREAT, carriers), day 121
 * (2026-11-27, sim/_probe/leaders.ts): Italy's Edric, level 25, led 45,000; its main hero was Adelaide, level 2, with
 * 277,000, and six heroes of level 1 and 2 held 86,000 to 138,000 each; Britain's Ufretin, level 23, led 37,000 beside
 * a level 1 with 151,000. By the seat: PL_OFF_LEADER.
 * Replayed from day 62 to 121 (2026-11-27): with PL_SWAP and PL_HIREAT nobody out (Norway on day 116 without it),
 * Italy's and Spain's veterans the main heroes with 19% and 21% of their troops, Britain's a level 1 with 339,000
 * beside its level 16 with 171,000 (5% a point of attack and defence leaves the two even); with the carriers,
 * PL_FINISH and PL_KEEPWAR=4 too nobody out (Norway on day 120 without it), Britain's and Spain's veterans the
 * main heroes with 16% each, Italy's a level 7 with 356,000 beside its level 24 with 109,000, ten heroes leading
 * its 1,053,000. The title stays with most veterans; the troops stay spread, and no kingdom falls for it.
 */
const LEADER = env("PL_LEADER") === "1";
/** The kingdom's other stacks (`coming`, pocket.ts) that a candidate for its main hero would lead with its own, in gold. */
export const restOf = (w: World, h: Hero, coming: (ArmySlot | null | undefined)[]): number => (seatOn(LEADER, h.owner, "LEADER") || grandOn(h.owner) ? gainWith(w, h.army, coming) : fits(w, h, coming));

/**
 * PL_CARRYHOLD (0: off, the default: eight own paired games from four RP43 case saves at 1/7 against 0 won 6 against 6,
 * sooner in two pairs and later in three; and its games of 2026-11-27, below): what a day of anything else costs a hero that carries troops for the
 * main hero (a tenth of its army and more): that share of what the troops add to the main army, so a week of errands
 * (CARRY_HOLD = 1/7 a day) forfeits the delivery. Walks rank by worth per day, and a short errand always outranks the
 * walk to the main hero while the delivery waits at no cost. The Mac's count over 12 games to day 120 (RP46 arm A,
 * 2026-11-13): on 1,335 hero-mornings a hero carrying a tenth of the main army and more chose an errand or a search
 * (the plan's piles 709, searches 292, skills 153, gear 105, guards 76); its troops reached the main hero after a
 * median of five days, in a third of the cases never, and the leader at a win chance of 0.9 led 21% of its army.
 * Seats with it at 1/7 against seats without, 16 maps to day 56, 60 seats each (2026-11-27): the main army on day 56
 * 56,713 against 50,043, and the seats no stronger for it: power -13,559 [90%: -46,188 .. +18,123], towns -0.23
 * [-0.57 .. +0.16], level -0.83, fights against rival heroes won -0.40 and lost +0.12 [-0.01 .. +0.23]; hero-days of
 * "brings troops" 1,265 against 1,272, so the choices hardly moved at that price. Off.
 * By the seat: PL_OFF_CARRYHOLD.
 */
const CARRY_HOLD = Number(env("PL_CARRYHOLD") ?? 0);
export function carryCost(w: World, h: Hero, main: Hero | undefined, why: string, days: number): number {
  if (!seatOn(CARRY_HOLD > 0, h.owner, "CARRYHOLD") || !main || main.id === h.id || why === "brings troops" || armyGold(w, h.army) < 0.1 * armyGold(w, main.army)) return 0;
  return CARRY_HOLD * days * mergeGain(w, main, h);
}

/**
 * PL_OWNARMY=0: only the main hero walks the campaign (a rival's town days away, a search), as before 2026-11-13. On:
 * so does a hero leading OWN_SHARE of the main hero's army and more of which the main hero's seven slots could take
 * less than half: an army of its own. A kingdom of several factions' towns cannot put its troops under one hero.
 * Shadow Valleys 3 at Hard, day 99 (sim-data RP43's save replayed, _probe/armyfit.ts): Red, eight towns of four
 * factions, its main hero 257,000 of Tower troops, 1,008,000 outside it; a level-2 hero held 128,000 of Dungeon
 * troops (6 Black Dragons, 16 Scorpicores) of which the main hero could take 19,000, and ran errands.
 */
const OWN_ARMY = env("PL_OWNARMY") !== "0";
const OWN_SHARE = Number(env("PL_OWNSHARE") ?? 0.4);
export function ownArmy(w: World, h: Hero, main: Hero | undefined): boolean {
  if (!OWN_ARMY || !main || main.id === h.id) return false;
  const mine = armyGold(w, h.army);
  return mine >= OWN_SHARE * armyGold(w, main.army) && mergeGain(w, main, h) < 0.5 * mine;
}
