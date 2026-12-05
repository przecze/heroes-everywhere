// What a town keeps when the main army passes (the goal graph's towns, held). With several rivals a town left empty is
// taken by whoever walks by: in an 8-player Free for All (2026-11-04, seed 2, days 151-165) Blue's main hero of
// 2,000,000 took nine towns and lost seven of them back within days, four to heroes of 100,000-530,000 that a part of
// its army behind the walls would have stopped. So when the main hero leaves a town of ours a rival can reach in two
// days, it leaves enough of its army to hold it, when the town (rivals.ts townPrize, by the share of rivals beyond the
// first, as the town calls) is worth more than what those troops take from the main army's fights (rivals.ts
// pricedArmy: nothing once the main army is far above the strongest army left). Couriers leave that much in a town too.
import type { AdventureState, AdvObject, ArmySlot, Hero } from "../types.ts";
import { type World, visitTile } from "../world.ts";
import { armyGold } from "./fight.ts";
import { dangerOf, townHolds, wallsOf } from "./danger.ts";
import { pricedArmy, rivalsIn, townPrize } from "./rivals.ts";
import { act, env, note } from "./mind.ts";
import { power } from "../aiThreat.ts";
import { RACE, inTime, raceOf } from "./race.ts";

/** FR_LEAVE=0: the main hero takes every troop with it, as before. */
export const LEAVE = env("FR_LEAVE") !== "0";
/** Held with this margin over the strongest rival in two days' reach. */
const MARGIN = 1.15;
/** Rivals beyond the first for a town to be worth all of its prize to hold (FR_SHARE). */
const SHARE = Number(env("FR_SHARE") ?? 3);
/** FR_TAKERS=0: a town is worth holding only by the share of rivals beyond the first (as before 2026-11-04 evening). */
const TAKERS = env("FR_TAKERS") !== "0";
const FAR_ODDS = Number(env("FR_FARODDS") ?? 0.3);
/** A town's flag (describe.ts TOWN_RIVAL; repeated here to keep the import ring away). */
const FLAG = Number(env("FR_RIVALTOWN") ?? 40000);

const valueOf = (w: World, x: ArmySlot | null | undefined) => (x ? x.count * (w.creatures[x.creature]?.aiValue ?? 0) : 0);

/**
 * What holding this town is worth to the player, and the rivals that can reach it in two days: what each needs to be
 * held off (weakest first), and how likely each is to come here: one over the towns of ours it can reach and take.
 */
function stake(s: AdventureState, w: World, player: number, o: AdvObject): { worth: number; threats: number[]; odds: number[]; turns: number[] } {
  if (!LEAVE) return { worth: 0, threats: [], odds: [], turns: [] };
  // (The race, race.ts: each rival's odds of coming here, from what else it can take, and the turn it gets here.)
  if (RACE) {
    const list = (raceOf(s, w, player).at.get(o.id) ?? []).map((t) => ({ need: power(w, t.hero) * MARGIN, odds: t.odds, turn: t.turn })).sort((a, b) => a.need - b.need);
    return { worth: townPrize(s, w, -1, o, FLAG), threats: list.map((x) => x.need), odds: list.map((x) => x.odds), turns: list.map((x) => x.turn) };
  }
  const d = dangerOf(s, w, player);
  const gate = visitTile(w, o);
  // (Within FAR days, not two: the main army is gone for longer. Strategy case vs-human-keep-the-garrison: the human
  // army was three days off when our hero passed through and took the garrison; Golems Aplenty, seed 2: Tan's main
  // army took Blue's town on day 91 with no rival in two days' reach, left it empty, and a hero of 54,000 took it on
  // day 93.)
  const reaches = (e: Hero, t: number) => (TAKERS ? d.far : d.reach).get(e.id)?.has(t);
  const near = d.rivals.filter((e) => reaches(e, gate));
  if (!TAKERS) {
    const share = Math.min(1, Math.max(0, (rivalsIn(s, player) - 1) / SHARE));
    if (!share) return { worth: 0, threats: [], odds: [], turns: [] };
    const threats = near.map((e) => power(w, e) * MARGIN).sort((a, b) => a - b);
    return { worth: share * townPrize(s, w, -1, o, FLAG), threats, odds: threats.map(() => 1 / threats.length), turns: threats.map(() => 1) };
  }
  // (Each rival hero in reach goes for one of the towns of ours it can take, as likely one as another: in 1v1 too.
  // Strategy case vs-human-keep-the-garrison, 2026-11-04: a human army of 8,850 walked straight at our town; our hero
  // passed through, took its garrison of 24 Halberdiers and 20 Archers (with one rival no town was worth a garrison)
  // and the town fell the next day.)
  const ours = s.objects.filter((x) => x.town && !x.removed && x.owner === player);
  const list = near
    .map((e) => {
      const p = power(w, e);
      const takes = ours.filter((x) => reaches(e, visitTile(w, x)) && townHolds(s, w, x, true) < p).length;
      // (Further than two days, a rival has other things to go for on the way: its odds here weighed down (FR_FARODDS).
      // 1v1 against the old AI, 64 games, 2026-11-04: at full odds four days out every town kept a garrison all game,
      // the main armies were short, 20 of 64 games ended undecided: 24-20, against 33-19 with no garrisons in 1v1.)
      const close = d.reach.get(e.id)?.has(gate) ? 1 : FAR_ODDS;
      return { need: p * MARGIN, odds: close / Math.max(1, takes) };
    })
    .sort((a, b) => a.need - b.need);
  return { worth: townPrize(s, w, -1, o, FLAG), threats: list.map((x) => x.need), odds: list.map((x) => x.odds), turns: list.map(() => 1) };
}

/** How many of the threats (weakest first) a defence this strong holds against. */
const heldOff = (threats: number[], holds: number) => threats.filter((t) => t <= holds).length;

/** The garrison's gold a courier or the main hero may take: all of it, less what holds off the rivals it does hold off. */
export function spareGarrison(s: AdventureState, w: World, player: number, o: AdvObject): number {
  const g = o.town!.garrison;
  const gold = armyGold(w, g);
  const { threats, turns } = stake(s, w, player, o);
  const walls = wallsOf(o);
  const holds = g.reduce((a, x) => a + valueOf(w, x), 0) * walls;
  // (With RACE: a garrison that holds a rival off together with the heroes of ours there in time, and they not without
  // it, is kept as much as it takes. Province, Tan's seat from day 32 against the owner's Victoria, 2026-11-05: a scout with 50
  // took Mosswood's garrison of 20,400 the day before she came, while the main hero of 49,500 was on its way back.)
  if (RACE && holds > 0) {
    let keep = 0;
    threats.forEach((need, k) => {
      const come = inTime(s, w, player, o, turns[k]).reduce((a, h) => a + power(w, h), 0) * walls;
      if (come < need && come + holds >= need) keep = Math.max(keep, (need - come) / holds);
    });
    if (keep > 0) return gold * Math.max(0, 1 - keep);
  }
  const n = heldOff(threats, holds);
  if (!n || holds <= 0) return gold;
  return gold * Math.max(0, 1 - threats[n - 1] / holds);
}

/**
 * The main hero leaving (or standing in) a town of ours: troops go to the garrison when what they hold off is worth
 * more than what they take from the main army's fights. Each rival in reach is as likely as the next to be the one that
 * comes: holding off a rival keeps its odds of the town's worth (Blue's towns were retaken by the raiders, rarely by the
 * rival main armies, which had towns of their own to take). `dry`: only what it would leave. Returns what it leaves.
 */
export function leaveGarrison(s: AdventureState, w: World, player: number, h: Hero, o: AdvObject, dry = false): number {
  if (!o.town || o.owner !== player || h.garrison !== undefined) return 0;
  const { worth, threats, odds } = stake(s, w, player, o);
  if (!threats.length || !worth) return 0;
  const walls = wallsOf(o);
  const base = o.town.garrison.reduce((a, x) => a + valueOf(w, x), 0) * walls;
  const now = heldOff(threats, base);
  const full = armyGold(w, h.army);
  let best: { gain: number; moves: Move[]; left: number; cost: number; k: number } | undefined;
  for (let k = now; k < threats.length; k++) {
    const moves = plan(w, h, o, base, threats[k], walls);
    if (!moves) break;
    const left = moves.reduce((a, m) => a + armyGold(w, [{ creature: m.creature, count: m.count }]), 0);
    // What the troops left cost the main army's fights (nothing once it's far above the strongest army left).
    const cost = pricedArmy(s, w, player, full) - pricedArmy(s, w, player, full - left);
    const gain = worth * odds.slice(now, k + 1).reduce((a, x) => a + x, 0) - cost;
    if (gain > 0 && (!best || gain > best.gain)) best = { gain, moves, left, cost, k };
  }
  if (!best) return 0;
  if (dry) return best.left;
  for (const m of best.moves) {
    const st = h.army[m.slot];
    act(s, w, player, { type: "moveStack", town: o.id, from: { who: "hero", slot: m.slot }, to: { who: "garrison", slot: m.to }, count: st && m.count < st.count ? m.count : undefined });
  }
  note(s, player, `${h.name} leaves ${Math.round(best.left)} in town ${o.id}: holds off ${best.k + 1} of ${threats.length} rivals in reach (worth ${Math.round(worth)}, costs ${Math.round(best.cost)})`);
  return best.left;
}

interface Move {
  slot: number;
  to: number;
  count: number;
  creature: number;
}

/** The troops that make the garrison hold `need`: the weakest stacks first, whole, then a part of the next (one creature stays with the hero). */
function plan(w: World, h: Hero, o: AdvObject, base: number, need: number, walls: number): Move[] | undefined {
  const garrison = o.town!.garrison.map((x) => (x ? { ...x } : x));
  let holds = base;
  const order = h.army.map((x, slot) => ({ x, slot })).filter((e) => e.x && e.x.count > 0).sort((a, b) => valueOf(w, a.x) - valueOf(w, b.x));
  const moves: Move[] = [];
  for (let k = 0; k < order.length && holds < need; k++) {
    const { x, slot } = order[k];
    const per = (w.creatures[x!.creature]?.aiValue ?? 0) * walls;
    if (per <= 0) continue;
    const last = k === order.length - 1;
    const count = Math.min(Math.ceil((need - holds) / per), last ? x!.count - 1 : x!.count);
    if (count <= 0) break;
    let to = garrison.findIndex((y) => y?.creature === x!.creature);
    if (to < 0) to = garrison.findIndex((y) => !y || y.count === 0);
    if (to < 0) break;
    garrison[to] = { creature: x!.creature, count: (garrison[to]?.count ?? 0) + count };
    moves.push({ slot, to, count, creature: x!.creature });
    holds += count * per;
  }
  return holds >= need ? moves : undefined;
}

/** FR_HELPERS_HOLD=0: only the main hero stays to hold a town (as before 2026-11-05 evening). */
const HELPERS_HOLD = env("FR_HELPERS_HOLD") !== "0";

/**
 * Another hero than the main one, at a town of ours: it stays there when its army with the garrison holds off a rival
 * in reach the garrison alone doesn't (the town's worth by that rival's odds of coming). The owner's Ascension, Red seat, from
 * day 8 against the recorded Blue, 2026-11-05: Lorelei (17,300) stood a day from Blackquarter; a helper of 15,300 went
 * in, took the garrison of 12,600 for the main hero three days off, walked out, and the town fell that evening.
 */
export function helperHolds(s: AdventureState, w: World, player: number, h: Hero, o: AdvObject): boolean {
  if (!HELPERS_HOLD || !o.town || o.owner !== player) return false;
  const { worth, threats, odds } = stake(s, w, player, o);
  if (!threats.length || !worth) return false;
  const walls = wallsOf(o);
  const alone = o.town.garrison.reduce((a, x) => a + valueOf(w, x), 0) * walls;
  const both = alone + h.army.reduce((a, x) => a + valueOf(w, x), 0) * walls;
  const [n, m] = [heldOff(threats, alone), heldOff(threats, both)];
  return m > n && worth * odds.slice(n, m).reduce((a, x) => a + x, 0) > 0;
}
