// What a town keeps when the main army passes (the goal graph's towns, held). With several rivals a town left empty is
// taken by whoever walks by: in an 8-player Free for All (2026-11-04, seed 2, days 151-165) Blue's main hero of
// 2,000,000 took nine towns and lost seven of them back within days, four to heroes of 100,000-530,000 that a part of
// its army behind the walls would have stopped. So when the main hero leaves a town of ours a rival can reach in two
// days, it leaves enough of its army to hold it, when the town (rivals.ts townPrize, by the share of rivals beyond the
// first, as the town calls) is worth more than what those troops take from the main army's fights (rivals.ts
// pricedArmy: nothing once the main army is far above the strongest army left). Couriers leave that much in a town too.
import type { AdventureState, AdvObject, ArmySlot, Hero } from "../types.ts";
import { type World, visitTile } from "../world.ts";
import { armyGold, fightOutcome, rivalOutcomes, siegeStacks } from "./fight.ts";

/** A garrison plan a rival in sight still beats in the playout is raised by RAISE, up to ROUNDS times (PL_HOLDROUNDS=0: by value only). */
const ROUNDS = Number(env("PL_HOLDROUNDS") ?? 3);
const RAISE = 1.5;
import { dangerOf, townHolds, wallsOf } from "./danger.ts";
import { pricedArmy, rivalsIn, townPrize } from "./rivals.ts";
import { WIN, loseDelta, winOf } from "../kingdom/win.ts";
import { raiderCap } from "../kingdom/strategy.ts";
import { act, env, knows, mindOf, note, seatOn } from "./mind.ts";
import { swapOn } from "./army.ts";
import { landRegions } from "../aiMap.ts";
import { FIELD_LEAVE, fieldGain } from "./war.ts";
import { power } from "../aiThreat.ts";
import { cannotHire, mapHeroesOf } from "../rules.ts";
import { findPaths } from "../movement.ts";
import { garrisonHero, upperArmy } from "../town.ts";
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
/** How near (tiles) a rival hero last seen out of sight counts as a taker of a town. */
export const FOE_TILES = Number(env("PL_FOETILES") ?? 30);

const valueOf = (w: World, x: ArmySlot | null | undefined) => (x ? x.count * (w.creatures[x.creature]?.aiValue ?? 0) : 0);

/**
 * What holding this town is worth to the player, and the rivals that can reach it in two days: what each needs to be
 * held off (weakest first), and how likely each is to come here: one over the towns of ours it can reach and take.
 */
function stake(s: AdventureState, w: World, player: number, o: AdvObject): Stake {
  const all = stakeAll(s, w, player, o);
  // (The grand strategy, kingdom/strategy.ts: a town is held by its garrison against a rival's raiders only; a force
  // above that is the gathered army's to meet, and the troops that would not hold it off are that army's.)
  const cap = raiderCap(s, w, player);
  if (cap === undefined || !all.threats.some((t) => t > cap)) return all;
  const keep = all.threats.map((t, k) => (t <= cap ? k : -1)).filter((k) => k >= 0);
  return { worth: all.worth, threats: keep.map((k) => all.threats[k]), odds: keep.map((k) => all.odds[k]), turns: keep.map((k) => all.turns[k]), heroes: keep.map((k) => all.heroes[k]) };
}
interface Stake { worth: number; threats: number[]; odds: number[]; turns: number[]; heroes: (Hero | undefined)[] }
function stakeAll(s: AdventureState, w: World, player: number, o: AdvObject): Stake {
  if (!LEAVE) return { worth: 0, threats: [], odds: [], turns: [], heroes: [] };
  // (PL_WIN: holding the town is worth what losing it to the rival most likely to come moves the chance of winning,
  // kingdom/win.ts; else the town's prize at a neutral's view.)
  const worthOf = (takers: (Hero | undefined)[]) => {
    if (!WIN) return townPrize(s, w, -1, o, FLAG);
    const win = winOf(s, w, player);
    const by = takers.filter((e): e is Hero => !!e).sort((a, b) => power(w, b) - power(w, a))[0]?.owner ?? [...win.rivals].sort((a, b) => b.army - a.army)[0]?.player ?? -1;
    return Math.max(0, -win.value(loseDelta(s, w, o, by)));
  };
  // (The race, race.ts: each rival's odds of coming here, from what else it can take, and the turn it gets here.)
  if (RACE) {
    // (And the rivals it holds off now: what holds them off is what may not be taken. Chasing a Dream seed 6 day 52,
    // sparePlayed: the race left Calid out while the town held, so a courier saw nothing to hold and took it all.)
    const r = raceOf(s, w, player);
    const list = [...(r.at.get(o.id) ?? []), ...(r.held.get(o.id) ?? [])].map((t) => ({ need: power(w, t.hero) * MARGIN, odds: t.odds, turn: t.turn, hero: t.hero as Hero | undefined }));
    // (And the scout nobody has seen, as below.)
    if (scoutAbout(s, w, player, o)) list.push({ need: SCOUT * MARGIN, odds: FAR_ODDS, turn: 1, hero: undefined });
    list.sort((a, b) => a.need - b.need);
    return { worth: worthOf(list.map((x) => x.hero)), threats: list.map((x) => x.need), odds: list.map((x) => x.odds), turns: list.map((x) => x.turn), heroes: list.map((x) => x.hero) };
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
    if (!share) return { worth: 0, threats: [], odds: [], turns: [], heroes: [] };
    const by = [...near].sort((a, b) => power(w, a) - power(w, b));
    const threats = by.map((e) => power(w, e) * MARGIN);
    return { worth: share * worthOf(by), threats, odds: threats.map(() => 1 / threats.length), turns: threats.map(() => 1), heroes: by };
  }
  // (Each rival hero in reach goes for one of the towns of ours it can take, as likely one as another: in 1v1 too.
  // Strategy case vs-human-keep-the-garrison, 2026-11-04: a human army of 8,850 walked straight at our town; our hero
  // passed through, took its garrison of 24 Halberdiers and 20 Archers (with one rival no town was worth a garrison)
  // and the town fell the next day.)
  const ours = s.objects.filter((x) => x.town && !x.removed && x.owner === player);
  const list = near.map((e) => {
    const p = power(w, e);
    const takes = ours.filter((x) => reaches(e, visitTile(w, x)) && townHolds(s, w, x, true) < p).length;
    // (Further than two days, a rival has other things to go for on the way: its odds here weighed down (FR_FARODDS).
    // 1v1 against the old AI, 64 games, 2026-11-04: at full odds four days out every town kept a garrison all game,
    // the main armies were short, 20 of 64 games ended undecided: 24-20, against 33-19 with no garrisons in 1v1.)
    const close = d.reach.get(e.id)?.has(gate) ? 1 : FAR_ODDS;
    return { need: p * MARGIN, odds: close / Math.max(1, takes), hero: e as Hero | undefined };
  });
  // (And the rival heroes out of sight, where they were last seen (campaign.ts noteSeen), within FOE_TILES of the town:
  // a raider gone into the fog is a raider still. Darwin's Prize, seed 1, 2026-11-06: the main army took a rival's town
  // and walked off the same day with no rival in sight; the rival's hero of 50,000, seen a week before, walked in; the
  // town changed hands five times in three weeks.)
  const inSight = new Set(near.map((e) => e.id));
  for (const [key, m] of Object.entries(mindOf(s, player).foes ?? {})) {
    if (inSight.has(Number(key)) || m.z !== o.z || Math.max(Math.abs(m.x - o.x), Math.abs(m.y - o.y)) > FOE_TILES) continue;
    list.push({ need: m.power * MARGIN, odds: FAR_ODDS, hero: undefined });
  }
  // (And a rival's town within FOE_TILES: a hero hired there tomorrow with the town's garrison, or a fresh one with its
  // starting troops (FRESH), is a taker nobody has seen yet. Darwin's Prize seed 2 day 60, 2026-11-06 (sim records):
  // Red took Green's town on day 58, left 3,200 in it with no rival in sight, and a hero of 1,750 hired in Green's
  // other town took it back two days later while Red's heroes held 150,000 elsewhere.)
  const mind = mindOf(s, player);
  for (const [key, m] of Object.entries(mind.towns ?? {})) {
    if (m.z !== o.z || Math.max(Math.abs(m.x - o.x), Math.abs(m.y - o.y)) > FOE_TILES || !s.players[m.owner]?.alive) continue;
    const x = s.objects[Number(key)];
    if (!x?.town || x.removed || x.owner !== m.owner) continue;
    const need = Math.max(FRESH, armyGold(w, x.town.garrison.length ? x.town.garrison : m.stacks)) * MARGIN;
    list.push({ need, odds: FAR_ODDS, hero: undefined });
  }
  // (And a scout nobody has seen: a town with nothing in it falls to the first hero that passes, and one always passes.
  // Darwin's Prize seed 3 day 49-50, 2026-11-06, objective run: Red's main army took a town, walked on with nothing
  // left in it, and a hero of 132 took it the next day; the town it came from had fallen to one of 221 the day before.)
  if (scoutAbout(s, w, player, o)) list.push({ need: SCOUT * MARGIN, odds: FAR_ODDS, hero: undefined });
  list.sort((a, b) => a.need - b.need);
  return { worth: worthOf(list.map((x) => x.hero)), threats: list.map((x) => x.need), odds: list.map((x) => x.odds), turns: list.map(() => 1), heroes: list.map((x) => x.hero) };
}
/** What a hero hired at a rival's town is reckoned to lead at least (its starting troops, as power). */
const FRESH = Number(env("PL_FRESH") ?? 3000);
/** The scout nobody has seen that every town of ours is held against (power; PL_SCOUT=0: none). */
const SCOUT = Number(env("PL_SCOUT") ?? 1500);
/**
 * PL_SCOUTWEEK (0: by the rules below it): the scout nobody has seen is about from the second week (PL_SCOUTFROM, the
 * day), not from the first morning. Held against it from day 1, the main hero left a thousand of its first week's four
 * or five thousand in its town on every map (tools/ai/bench, 16 maps, 28 days: 117 such leavings in week 1, 29% of
 * the kingdoms' troops in garrisons on day 7), and in no record did a town fall that week: none before day 19 in those
 * games, none in weeks 1 and 2 of the growth check's games whatever the rule (packages/sim/src/growth.ts, 30 games,
 * with a raider on the other seat who walks into every town he can take), the first by a person on day 8
 * (/mnt/project-files/ai/human-baselines.md, the owner's main army on a small map for two). A week-three start begins on day
 * 15: there the scout is about at once, as he is (the raider takes the first empty town on day 16). With it 14 towns
 * were lost to that raider in those 30 games, 12 with the scout about from day 1, and the field army against him was
 * 29, 19, 19 and 8% bigger in weeks 1 to 4.
 *
 * The evening's two other answers, measured on the same games and switched off (with the scout about from day 1: 71
 * turn ends with an empty town and a rival a day off):
 * - PL_SCOUTMET=1 (with PL_SCOUTWEEK=0): about once the kingdom has met a rival, a hero or a town of its seen by any of
 *   ours ("where we have found none of them, none of them has found us"). On the bench's maps the same seat ended
 *   15,000 stronger for it at day 42; where rivals live a day or two apart with open land between, the first rival
 *   seen is the one at the gate: 24 towns lost to the raider, 176 such turn ends, a week-three start seven towns in
 *   one game, a random map for two its home town on day 19 to 21 in three games of three.
 * - PL_SCOUTDARK=1: about only where unexplored land lies within a day's walk of the gate (`darkNear`: a hero on
 *   explored ground is seen as it comes). 31 towns lost to the raider: seen a day off is seen too late where the main
 *   army is three days out and the town has nothing to buy; a week-three start shows 14 tiles round each town.
 *   (Open: the scout's days from the dark as the turn he comes on, against our heroes home in time, race.ts inTime.)
 * A smaller scout (PL_SCOUT 300 or 700 for 1,500) leaves no town empty and loses as many to the raider as no hold (24, 23).
 */
const SCOUT_WEEK = env("PL_SCOUTWEEK") !== "0";
const SCOUT_FROM = Number(env("PL_SCOUTFROM") ?? 8);
const SCOUT_DARK = env("PL_SCOUTDARK") === "1";
const SCOUT_MET = env("PL_SCOUTMET") === "1";
function scoutAbout(s: AdventureState, w: World, player: number, o: AdvObject): boolean {
  if (!(SCOUT > 0) || !(rivalsIn(s, player) > 0)) return false;
  if (seatOn(SCOUT_WEEK, player, "SCOUTWEEK")) return s.day >= SCOUT_FROM;
  if (seatOn(SCOUT_DARK, player, "SCOUTDARK")) return darkNear(s, w, player, o);
  if (!seatOn(SCOUT_MET, player, "SCOUTMET")) return true;
  return Object.keys(mindOf(s, player).seen ?? {}).length > 0;
}

/**
 * Whether unexplored land lies within a day's walk of the town's gate: a hero like ours walked out of the gate (the
 * pathfinder's walk: roads, a monolith's far side; a guard or a thing to visit ends it), each tile it reaches in a
 * day asked whether it, or a tile beside it, is one the kingdom has never seen. Reckoned again when a hero of ours has
 * moved (what is known grows with their steps).
 */
const darkMemo = new WeakMap<AdventureState, Map<number, { key: string; dark: boolean }>>();
export function darkNear(s: AdventureState, w: World, player: number, o: AdvObject): boolean {
  const gate = visitTile(w, o);
  const heroes = mapHeroesOf(s, player);
  // (No gate to walk from, no hero to reckon a walk by: nothing known says the land is clear.)
  if (gate < 0 || !heroes.length) return true;
  const key = `${s.day}:${heroes.map((h) => `${h.x},${h.y},${h.z}`).join(";")}`;
  let towns = darkMemo.get(s);
  if (!towns) darkMemo.set(s, (towns = new Map()));
  const known = towns.get(o.id);
  if (known?.key === key) return known.dark;
  const like = heroes.reduce((a, h) => (h.maxMovement > a.maxMovement ? h : a));
  const day = Math.max(1, like.maxMovement);
  const [x, y, z] = [gate % w.size, Math.floor(gate / w.size) % w.size, Math.floor(gate / (w.size * w.size))];
  const unseen = (i: number) => {
    if (!knows(s, player, i)) return true;
    const [ix, iy, iz] = [i % w.size, Math.floor(i / w.size) % w.size, Math.floor(i / (w.size * w.size))];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && w.index(ix + dx, iy + dy, iz) >= 0 && !knows(s, player, w.index(ix + dx, iy + dy, iz))) return true;
    return false;
  };
  let dark = false;
  // (Our own heroes off the map for the walk: one standing in the road is no wall to whoever comes.)
  const cleared: [number, number][] = [];
  for (const h of s.heroes) {
    const i = h.removed || h.owner !== player ? -1 : w.index(h.x, h.y, h.z);
    if (i >= 0 && w.heroAt[i]) cleared.push([i, w.heroAt[i]]), (w.heroAt[i] = 0);
  }
  try {
    findPaths(w, s, { ...like, x, y, z, movement: day, garrison: undefined, boat: undefined, airship: undefined, patrol: undefined }, false, undefined, true, (i, cost) => dark || cost > day || (dark = unseen(i)));
  } finally {
    for (const [i, v] of cleared) w.heroAt[i] = v;
  }
  towns.set(o.id, { key, dark });
  return dark;
}

/** How many of the threats (weakest first) a defence this strong holds against. */
const heldOff = (threats: number[], holds: number) => threats.filter((t) => t <= holds).length;

/** The garrison's gold a courier or the main hero may take: all of it, less what holds off the rivals it does hold off. */
export function spareGarrison(s: AdventureState, w: World, player: number, o: AdvObject): number {
  const g = townTroops(s, o);
  const gold = armyGold(w, g);
  const { threats, turns, odds, worth, heroes } = stake(s, w, player, o);
  const walls = wallsOf(o);
  const holds = g.reduce((a, x) => a + valueOf(w, x), 0) * walls;
  // (Priced, as what the main hero leaves is (leaveGarrison): the part kept is the one whose holding, by each rival's
  // odds of coming and the town's worth, pays more than those troops add to the main army's fights. Before, whatever
  // held a rival off stayed, however unlikely the rival and however short the main army. Shadow Valleys seed 4 at
  // Hard, 2026-11-12, day 64: Red, 287,000 against Orange's 76,000 and a win chance of 0.97, kept 249,000 in six
  // garrisons against Orange's one army of 93,000 (odds of coming 0.04-0.15 a town) and searched for Orange's last
  // town with a main army of 25,000 at odds 0.24. PL_SPAREPRICED=0: as before.)
  if (SPARE_PRICED && holds > 0 && threats.length) {
    const come = threats.map((_, k) => (RACE ? inTime(s, w, player, o, turns[k]).reduce((a, h) => a + power(w, h), 0) * walls : 0));
    const lostAt = (f: number) => 1 - threats.reduce((a, need, k) => (come[k] + f * holds >= need ? a : a * (1 - odds[k])), 1);
    const main = mapHeroesOf(s, player).find((h) => h.id === mindOf(s, player).main);
    const full = main ? armyGold(w, main.army) : 0;
    const costOf = (f: number) => pricedArmy(s, w, player, full + gold) - pricedArmy(s, w, player, full + gold * (1 - f));
    let [keep, best] = [0, 0];
    threats.forEach((need, k) => {
      if (come[k] >= need || come[k] + holds < need) return;
      const f = (need - come[k]) / holds;
      const gain = worth * (lostAt(0) - lostAt(f)) - costOf(f);
      if (gain > best) [keep, best] = [f, gain];
    });
    const kept = new Set(heroes.filter((e, k) => !!e && come[k] < threats[k] && come[k] + keep * holds >= threats[k]).map((e) => e!.id));
    if (env("FR_DEBUG")) note(s, player, `  spare ${o.id}: keeps ${Math.round(gold * keep)} of ${Math.round(gold)} (worth ${Math.round(worth)}, lost ${lostAt(0).toFixed(2)} -> ${lostAt(keep).toFixed(2)}, costs ${Math.round(costOf(keep))})`);
    return SPARE_PLAY ? sparePlayed(s, w, player, o, gold * (1 - keep), kept) : gold * (1 - keep);
  }
  // (With RACE: a garrison that holds a rival off together with the heroes of ours there in time, and they not without
  // it, is kept as much as it takes. Province, Tan's seat from day 32 against the owner's Victoria, 2026-11-05: a scout with 50
  // took Mosswood's garrison of 20,400 the day before she came, while the main hero of 49,500 was on its way back.)
  if (RACE && holds > 0) {
    let keep = 0;
    threats.forEach((need, k) => {
      const come = inTime(s, w, player, o, turns[k]).reduce((a, h) => a + power(w, h), 0) * walls;
      if (come < need && come + holds >= need) keep = Math.max(keep, (need - come) / holds);
    });
    if (keep > 0) return SPARE_PLAY ? sparePlayed(s, w, player, o, gold * Math.max(0, 1 - keep)) : gold * Math.max(0, 1 - keep);
  }
  const n = heldOff(threats, holds);
  const byValue = !n || holds <= 0 ? gold : gold * Math.max(0, 1 - threats[n - 1] / holds);
  return SPARE_PLAY ? sparePlayed(s, w, player, o, byValue) : byValue;
}
/** PL_SPAREPRICED=1: a garrison keeps only the part whose holding pays, by each rival's odds of coming (2026-11-12, loop 94; off: twelve pairs from day 29, sim-data jobs/RP40: the garrisons' share of the leader's army fell (Shadow Valleys day 57: 21% against 37%) but where the same seat won in both arms it won later in all five, 20 towns lost with an empty garrison against 15. The odds of coming are too low: a rival without a town comes for sure). */
const SPARE_PRICED = env("PL_SPAREPRICED") === "1";
/** PL_SPAREPLAY=0: what a town can spare by its troops' value alone, not played out against the rivals in sight. */
const SPARE_PLAY = env("PL_SPAREPLAY") !== "0";

/**
 * The troops left in town o after a courier takes `take` gold of them, the best stacks first (a part of the last).
 */
function leftAfter(w: World, troops: (ArmySlot | null)[], take: number): ArmySlot[] {
  const out: ArmySlot[] = [];
  for (const x of troops.filter((y): y is ArmySlot => !!y && y.count > 0).sort((a, b) => armyGold(w, [b]) - armyGold(w, [a]))) {
    const each = Math.max(1, armyGold(w, [{ creature: x.creature, count: 1 }]));
    const gone = Math.min(x.count, Math.floor(Math.max(0, take) / each));
    take -= gone * each;
    if (x.count > gone) out.push({ creature: x.creature, count: x.count - gone });
  }
  return out;
}

/** Whether these troops (under `keeper`, a hero of ours up in the garrison or at the gate) hold town o against rival e, the siege played out: most of the playouts lost by e. */
export function holdsAgainst(s: AdventureState, w: World, o: AdvObject, stacks: ArmySlot[], keeper: Hero | undefined, e: Hero): number {
  if (!stacks.length) return 0;
  const outs = rivalOutcomes(s, w, e, stacks, o.id, { hero: keeper, owner: o.owner, town: o });
  return outs.length ? outs.filter((x) => !x.win).length / outs.length : 0;
}

/**
 * The spare by value, checked against each rival in sight that the town's troops hold off when played out (its
 * walls, the hero up in the garrison and its skills): no more is spare than leaves them holding it. The values miss
 * what a hero's level and the walls do both ways. Chasing a Dream seed 6 day 52, 2026-11-07 (sim records): Calid,
 * 87,000, a day from Red's town held by Solmyr up in the garrison with 36,000; played out the town held 4 of 4, by value
 * it held off nothing (87,000 x 1.15 against 36,000 x 1.3), so all of it was spare; a courier took it, stood at the
 * gate, and Calid beat the courier outside the walls and Solmyr with 1,650 behind them.
 */
function sparePlayed(s: AdventureState, w: World, player: number, o: AdvObject, byValue: number, only?: Set<number>): number {
  const heroes = stake(s, w, player, o).heroes.filter((e) => !only || (!!e && only.has(e.id)));
  const troops = townTroops(s, o);
  const keeper = GARRISON_HERO ? s.heroes.find((x) => !x.removed && x.owner === player && x.garrison === o.id) : undefined;
  const all = leftAfter(w, troops, 0);
  const held = heroes.filter((e): e is Hero => !!e && holdsAgainst(s, w, o, all, keeper, e) >= 0.5);
  if (env("FR_DEBUG")) note(s, player, `  spare ${o.id}: by value ${Math.round(byValue)}, rivals ${heroes.map((e) => e?.name ?? "?").join(",")}, held played ${held.map((e) => e.name).join(",")}`);
  const holds = (take: number) => held.every((e) => holdsAgainst(s, w, o, leftAfter(w, troops, take), keeper, e) >= 0.5);
  if (!held.length || holds(byValue)) return byValue;
  let [lo, hi] = [0, byValue];
  for (let k = 0; k < 6; k++) {
    const mid = (lo + hi) / 2;
    if (holds(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/**
 * The troops a town of ours keeps: its garrison, or with a hero up in the garrison that hero's army (the town's
 * recruits join it). Small 1v1 seed 46, 2026-11-06: a helper went up into the garrison on day 10 to hold the town and
 * stayed; every recruit for seventy days joined it, 281,000 by day 79, while the main hero of 180,000 saw an empty
 * garrison and never fetched them, and neither side won.
 */
export function townTroops(s: AdventureState, o: AdvObject): (ArmySlot | null)[] {
  const up = GARRISON_HERO ? s.heroes.find((x) => !x.removed && x.owner === o.owner && x.garrison === o.id) : undefined;
  return up ? up.army : o.town!.garrison;
}
/** PL_UPHERO=0: a hero up in the garrison keeps its army (as before 2026-11-06). */
export const GARRISON_HERO = env("PL_UPHERO") !== "0";

/**
 * The main hero leaving (or standing in) a town of ours: troops go to the garrison when what they hold off is worth
 * more than what they take from the main army's fights. Each rival in reach is as likely as the next to be the one that
 * comes: holding off a rival keeps its odds of the town's worth (Blue's towns were retaken by the raiders, rarely by the
 * rival main armies, which had towns of their own to take). `dry`: only what it would leave. Returns what it leaves.
 */
export function leaveGarrison(s: AdventureState, w: World, player: number, h: Hero, o: AdvObject, dry = false): number {
  if (!o.town || o.owner !== player || h.garrison !== undefined) return 0;
  const { worth, threats, odds, heroes } = stake(s, w, player, o);
  if (!threats.length || !worth) return 0;
  const walls = wallsOf(o);
  // (The row the troops go to: with a hero up in the garrison, its army, as moveStack takes it (town.ts upperArmy). Planned
  // on the town's own garrison, empty under the hero, every move went to slot 0 beside a stack of another creature and
  // the rules refused it: the census's "can only split into an empty slot or the same creature", 14 a game on Strife
  // in the Woods, 2026-11-25.)
  const row = upperArmy(s, o);
  const base = row.reduce((a, x) => a + valueOf(w, x), 0) * walls;
  // (A rival hero in sight is played out against the garrison (fight.ts fightOutcome, walls and all), not weighed: the
  // values miss what a hero's level and a mass of cheap troops do. Darwin's Prize, seed 1, 2026-11-06: Red's town of
  // 111,000 by value, held by a level 1 hero with no attack or defence, fell to a level 10 with 31,000 of Skeleton
  // Warriors and Wraiths; nineteen such flips in sixty days and no one kept a town long enough to win.)
  const up = garrisonHero(s, o);
  const takes = (e: Hero, stacks: (ArmySlot | null)[]) => fightOutcome(s, w, e, stacks.filter((x): x is ArmySlot => !!x && x.count > 0), o.id, false, { hero: up, owner: player, town: o }).win;
  const needs = [...threats];
  let now = 0;
  while (now < threats.length && (heroes[now] ? !takes(heroes[now]!, row) : threats[now] <= base)) now++;
  const full = armyGold(w, h.army);
  let best: { gain: number; moves: Move[]; left: number; cost: number; k: number } | undefined;
  for (let round = 0; round < Math.max(1, ROUNDS); round++) {
    best = undefined;
    for (let k = now; k < threats.length; k++) {
      const moves = plan(w, h, row, base, needs[k], walls);
      if (!moves) break;
      const left = moves.reduce((a, m) => a + armyGold(w, [{ creature: m.creature, count: m.count }]), 0);
      // What the troops left cost the main army's fights (nothing once it's far above the strongest army left).
      // (And what they take from its odds against the rival's strongest army in the field, by what beating that is worth: war.ts.)
      const less = h.army.map((x, slot) => { const m = moves.find((y) => y.slot === slot); return x && m ? (x.count > m.count ? { ...x, count: x.count - m.count } : null) : x; });
      const cost = pricedArmy(s, w, player, full) - pricedArmy(s, w, player, full - left) + (FIELD_LEAVE ? Math.max(0, -fieldGain(s, w, player, h, less)) : 0);
      // (The town is lost once: the chance of that is one less the chance that none of the rivals not held off comes,
      // and the gain is what holding off k more of them takes from it. Summed, seven rivals' odds of 0.3-0.8 came to
      // 4.2 times the town's worth and the main hero left its whole army in a spare town: Golems Aplenty seed 2 day 22,
      // 2026-11-06.)
      const lost = (from: number) => 1 - odds.slice(from).reduce((a, x) => a * (1 - x), 1);
      const gain = worth * (lost(now) - lost(k + 1)) - cost;
      if (env("FR_DEBUG")) note(s, player, `  leave ${o.id} k ${k}: need ${Math.round(needs[k])} left ${Math.round(left)} cost ${Math.round(cost)} gain ${Math.round(gain)} (worth ${Math.round(worth)}, lost ${lost(now).toFixed(2)} -> ${lost(k + 1).toFixed(2)})`);
      if (gain > 0 && (!best || gain > best.gain)) best = { gain, moves, left, cost, k };
    }
    if (!best) {
      if (env("FR_DEBUG")) note(s, player, `  leave ${o.id}: nothing (threats ${threats.map((x) => Math.round(x)).join(",")}, held already ${now}, worth ${Math.round(worth)})`);
      return 0;
    }
    // (The plan played out against each rival it claims to hold off: one that still takes the town needs more.)
    const after = row.map((x) => (x ? { ...x } : x));
    for (const m of best.moves) after[m.to] = { creature: m.creature, count: (after[m.to]?.count ?? 0) + m.count };
    const bad = ROUNDS ? heroes.findIndex((e, j) => j >= now && j <= best!.k && !!e && takes(e, after)) : -1;
    if (bad < 0) break;
    needs[bad] *= RAISE;
    if (round === ROUNDS - 1) return 0;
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
function plan(w: World, h: Hero, row: (ArmySlot | null)[], base: number, need: number, walls: number): Move[] | undefined {
  const garrison = row.map((x) => (x ? { ...x } : x));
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
  const { worth, threats, odds, heroes } = stake(s, w, player, o);
  if (!threats.length || !worth) return false;
  // (Played out against the rivals in sight, as the siege would go: with this hero, the garrison joined to its army (or
  // its own army up in the garrison), and without it, the garrison alone. Not with another hero up in the garrison: then
  // a hero at the gate fights outside the walls first, combat.ts attackHero.)
  const other = s.heroes.some((x) => !x.removed && x.owner === player && x.garrison === o.id && x.id !== h.id);
  if (SPARE_PLAY && !other && heroes.some((e) => !!e)) {
    const gar = o.town.garrison.filter((x): x is ArmySlot => !!x && x.count > 0);
    const gain = heroes.reduce((a, e, k) => {
      if (!e) return a;
      const both = holdsAgainst(s, w, o, h.garrison === o.id ? h.army.filter((x): x is ArmySlot => !!x && x.count > 0) : siegeStacks(s, w, o, h), h, e);
      return a + odds[k] * (both - holdsAgainst(s, w, o, gar, undefined, e));
    }, 0);
    if (env("FR_DEBUG")) note(s, player, `  ${h.name} at ${o.id} played: holds ${gain.toFixed(2)} more of the rivals' odds`);
    if (gain > 0) return true;
  }
  const walls = wallsOf(o);
  const alone = o.town.garrison.reduce((a, x) => a + valueOf(w, x), 0) * walls;
  const both = alone + h.army.reduce((a, x) => a + valueOf(w, x), 0) * walls;
  const [n, m] = [heldOff(threats, alone), heldOff(threats, both)];
  return m > n && worth * odds.slice(n, m).reduce((a, x) => a + x, 0) > 0;
}

const UP_LAST = env("PL_UPLAST") !== "0";
/** The main hero in a town of ours: the garrison's troops join it, then whatever the town sells and the purse allows. */
export function takeTown(s: AdventureState, w: World, player: number, h: Hero, o: AdvObject, main = true) {
  const g = o.town!.garrison;
  // (A courier takes what the town can spare, the best stacks first, a part of a stack when the rest must stay: the
  // main hero takes all and leaves what holds behind (heroes.ts settleTown). Darwin's Prize seed 3 days 90-97, 2026-11-06
  // (sim records): a courier went for a garrison of 38,000 of which 36,000 was spare, took nothing because not all of
  // it was, walked two tiles to a boat and back for the garrison every day for a week; the main army searched with
  // 71,000 while the kingdom held 457,000.)
  let left = main ? Infinity : spareGarrison(s, w, player, o);
  const stacks = g.map((x, slot) => ({ x, slot })).filter((e) => e.x && e.x.count > 0).sort((a, b) => armyGold(w, [b.x]) - armyGold(w, [a.x]));
  for (const { x, slot } of stacks) {
    const st = x!;
    let dest = h.army.findIndex((y) => y?.creature === st.creature);
    if (dest < 0) dest = h.army.findIndex((y) => !y);
    if (dest < 0) continue;
    const each = armyGold(w, [{ creature: st.creature, count: 1 }]);
    const count = left === Infinity ? st.count : Math.min(st.count, Math.floor(left / Math.max(1, each)));
    if (count <= 0) continue;
    if (!act(s, w, player, { type: "moveStack", town: o.id, from: { who: "garrison", slot }, to: { who: "hero", slot: dest }, count: count < st.count ? count : undefined })) continue;
    left -= count * each;
  }
  // (PL_SWAP, army.ts: no slot left, and the garrison still holds a stack worth more than the hero's weakest: the
  // two change places, whole. What goes into the garrison holds the town in its turn, so a courier's take is the
  // difference. One creature never leaves a hero's last stack; the game's own swap is one order, rules moveStack.)
  for (let k = 0; swapOn(player) && k < 7 && !s.heroes.some((x) => !x.removed && x.garrison === o.id); k++) {
    const row = o.town!.garrison;
    const weak = h.army.map((x, slot) => ({ x, slot })).filter((e): e is { x: ArmySlot; slot: number } => !!e.x && e.x.count > 0).sort((a, b) => armyGold(w, [a.x]) - armyGold(w, [b.x]))[0];
    const best = row.map((x, slot) => ({ x, slot })).filter((e): e is { x: ArmySlot; slot: number } => !!e.x && e.x.count > 0 && !h.army.some((y) => y?.creature === e.x!.creature)).sort((a, b) => armyGold(w, [b.x]) - armyGold(w, [a.x]))[0];
    if (!weak || !best) break;
    const gain = armyGold(w, [best.x]) - armyGold(w, [weak.x]);
    // (Worth a quarter more at the creatures' prices, and more in the field too: a few gold of difference is no trade
    // of Cavaliers for Walking Dead.)
    const field = (x: ArmySlot) => x.count * (w.creatures[x.creature]?.aiValue ?? 0);
    if (gain <= 0.25 * armyGold(w, [weak.x]) || field(best.x) <= field(weak.x) || gain > left) break;
    const line = `  ${h.name} in town ${o.id}: its ${weak.x.count} ${w.creatures[weak.x.creature]?.name} for the garrison's ${best.x.count} ${w.creatures[best.x.creature]?.name} (+${Math.round(gain)})`;
    if (!act(s, w, player, { type: "moveStack", town: o.id, from: { who: "garrison", slot: best.slot }, to: { who: "hero", slot: weak.slot } })) break;
    left -= gain;
    if (env("FR_DEBUG")) note(s, player, line);
  }
  // (A hero up in the garrison: what of its army the town can spare, the best stacks first: garrison.ts townTroops.)
  const up = GARRISON_HERO ? s.heroes.find((x) => !x.removed && x.owner === player && x.garrison === o.id && x.id !== h.id) : undefined;
  if (!up) return;
  let spare = main ? Infinity : spareGarrison(s, w, player, o);
  const order = up.army.map((x, slot) => ({ x, slot })).filter((e) => e.x).sort((a, b) => armyGold(w, [b.x]) - armyGold(w, [a.x]));
  for (const { x, slot } of order) {
    if (!x) break;
    // (Its last stack: all but one creature, which a hero keeps. PL_UPLAST=0: the last stack stays whole, as before 2026-11-26.)
    const last = up.army.filter((y) => y).length <= 1;
    if (last && (!UP_LAST || x.count <= 1)) break;
    const each = Math.max(1, armyGold(w, [{ creature: x.creature, count: 1 }]));
    const maxTake = last ? x.count - 1 : x.count;
    const count = spare === Infinity ? maxTake : Math.min(maxTake, Math.floor(spare / each));
    if (count <= 0) continue;
    let dest = h.army.findIndex((y) => y?.creature === x.creature);
    if (dest < 0) dest = h.army.findIndex((y) => !y);
    if (dest < 0) continue;
    if (!act(s, w, player, { type: "transfer", heroes: [h.id, up.id], kind: "army", from: { who: 1, slot }, to: { who: 0, slot: dest }, count: count < x.count ? count : undefined })) continue;
    spare -= count * each;
  }
  // When the visiting hero has 7 full slots, swap weaker stacks with stronger distinct stacks held by the garrison hero `up`.
  for (let k = 0; swapOn(player) && k < 7; k++) {
    const weak = h.army.map((x, slot) => ({ x, slot })).filter((e): e is { x: ArmySlot; slot: number } => !!e.x && e.x.count > 0).sort((a, b) => armyGold(w, [a.x]) - armyGold(w, [b.x]))[0];
    const best = up.army.map((x, slot) => ({ x, slot })).filter((e): e is { x: ArmySlot; slot: number } => !!e.x && e.x.count > 0 && !h.army.some((y) => y?.creature === e.x!.creature)).sort((a, b) => armyGold(w, [b.x]) - armyGold(w, [a.x]))[0];
    if (!weak || !best) break;
    const gain = armyGold(w, [best.x]) - armyGold(w, [weak.x]);
    const field = (x: ArmySlot) => x.count * (w.creatures[x.creature]?.aiValue ?? 0);
    if (gain <= 0.25 * armyGold(w, [weak.x]) || field(best.x) <= field(weak.x) || gain > spare) break;
    if (!act(s, w, player, { type: "transfer", heroes: [h.id, up.id], kind: "army", from: { who: 1, slot: best.slot }, to: { who: 0, slot: weak.slot } })) break;
    spare -= gain;
  }
  if (env("FR_DEBUG")) note(s, player, `  ${h.name} takes from ${up.name} up in town ${o.id}: ${Math.round(armyGold(w, up.army))} stays`);
}

/**
 * PL_HIRECARRY=1 (OFF: four own paired replays of Shadow Valleys 2 from day 77 won on day 90/91/91/93 against
 * 87/89/95/89; the hired hero scouts with the troops instead of carrying them). Off: heroes are hired by the week's count alone (heroes.ts HEROES: four from the fourth week), as before
 * 2026-11-13. On: past that count, a town whose spare garrison is worth CARRY_MIN and more with no hero of ours within
 * CARRY_TILES gets one hired to carry it (up to the game's eight): what the troops add to the main army against the
 * tavern's 2,500. The Mac's split of the decided leader's army over 60 weekly saves of 12 games (sim-data jobs/RP49,
 * 2026-11-13): main hero 21%, other heroes 18%, garrisons 39% (79% of that in towns no rival was reckoned to come
 * for; where one was, the garrison stood at 0.21 of it), unbought 22%; couriers carried 9% of the kingdom's army on
 * any morning, four heroes for seven or eight towns. The strongest rival on the same days: main hero 39%.
 * One a morning, before the towns spend the purse (they left 2,439 of 28,009 on Shadow Valleys 2, day 89).
 * By the seat: PL_OFF_HIRECARRY.
 */
const CARRY = env("PL_HIRECARRY") === "1";
const CARRY_MIN = Number(env("PL_CARRYMIN") ?? 10000);
const CARRY_TILES = Number(env("PL_CARRYTILES") ?? 15);
const CARRY_LAND = env("PL_CARRYLAND") === "1";
export function carryWorth(s: AdventureState, w: World, player: number, o: AdvObject): number {
  if (!seatOn(CARRY, player, "HIRECARRY") || !o.town || armyGold(w, townTroops(s, o)) < CARRY_MIN) return 0;
  // (PL_CARRYLAND=1, trial of 2026-11-27: a hero across the water is not near. A Viking We Shall Go, Britain: Glasgow's
  // 92,300 on Great Britain, its four heroes twelve tiles off on Ireland, an island with no shipyard.)
  const land = CARRY_LAND ? landRegions(w) : undefined;
  if (mapHeroesOf(s, player).some((h) => h.z === o.z && Math.max(Math.abs(h.x - o.x), Math.abs(h.y - o.y)) <= CARRY_TILES && (!land || h.boat !== undefined || land[w.index(h.x, h.y, h.z)] === land[visitTile(w, o)]))) return 0;
  const spare = spareGarrison(s, w, player, o);
  return spare >= CARRY_MIN ? spare : 0;
}
export function hireCarrier(s: AdventureState, w: World, player: number, keep: number) {
  if (!seatOn(CARRY, player, "HIRECARRY") || s.players[player].resources[6] - 2500 < keep) return;
  for (const o of s.objects) {
    if (!o.town || o.removed || o.owner !== player || cannotHire(s, w, o)) continue;
    const spare = carryWorth(s, w, player, o);
    if (spare <= 0) continue;
    note(s, player, `hires at ${o.id}: ${Math.round(spare)} of spare troops to carry, no hero within ${CARRY_TILES} tiles`);
    const before = new Set(mapHeroesOf(s, player).map((h) => h.id));
    act(s, w, player, { type: "hireHero", town: o.id, slot: 0 });
    const h = mapHeroesOf(s, player).find((x) => !before.has(x.id));
    if (h) takeTown(s, w, player, h, o, false);
    return;
  }
}
