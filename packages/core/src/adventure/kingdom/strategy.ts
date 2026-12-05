// The grand strategy: how the kingdom stands against each rival, and what follows from it (2026-11-27: "I keep
// track of how well I'm doing and if I'm doing well I'm more likely to attack ... if not I wait for the enemy to make
// a move and then when their army is destroyed I retaliate"; 2026-11-28: "solve the grand strategy").
//
// The measure is the army each kingdom can put into one battle: the best seven kinds of all its troops, the heroes'
// and the garrisons', under its best leader ("gathered"). The win model (win.ts) sums a kingdom's troops wherever they
// stand, so gathering them moved nothing and a kingdom never knew it was ahead. A Viking We Shall Go, six computers at
// Hard, seed 1, the morning of day 63 (sim/_probe/masses.ts): Britain held 514,000, of it 412,000 in seven kinds;
// under Ufretin (attack and defence 20) that is 1.9 times Norway's and Italy's gathered and 2.4 times Spain's, and
// 6 to 8 times the largest single force any of them had (128,000). Ufretin led 117,000, a level 2 held 112,000, seven
// towns the rest; Britain took a town now and then and nobody fell in the next sixty days, in nineteen such games.
//
// From the measure, the stance, once a morning:
// - war on a rival we are AHEAD of (gathered against gathered), or, when we are the strongest kingdom we know of, on
//   the one we lead most: someone is always pushing. The rival is kept while we stay level with it and it lives.
// - hold otherwise: gather at home, take only what costs nothing, strike back when a rival's army has broken (the
//   measure is read again every morning, so a rival that lost its army is one we are ahead of).
// And from the stance, in the plan (each at the place that decides it, read through this file):
// - the muster: while the main hero leads less than MUSTER of what can come to it, the troops in our towns and with
//   our other heroes are worth their share of the war to bring, to fetch and for the main hero to walk to
//   (musterWorth), and a campaign waits for them (marches);
// - towns keep no troops against a rival's armies, only against its raiders (raiderCap): the army is the defence;
// - a rival's town is the war's when it is the rival's we are at war with; any other is taken only when it is cheap
//   (takes), so the main army is not worn down trading towns it cannot keep.
// PL_GRAND=1: on (off by default while measured). By the seat: PL_OFF_GRAND.
import { allied, mapHeroesOf } from "../rules.ts";
import type { AdventureState, AdvObject, ArmySlot, Hero } from "../types.ts";
import type { World } from "../world.ts";
import { TOWNS } from "../../townData.ts";
import { dwellingId, townUpgrade, townUpgradeCost, townUpgradeOf } from "../town.ts";
import { armyGold } from "../plan/fight.ts";
import { perGame } from "../plan/memo.ts";
import { env, grandOn, mindOf, note } from "../plan/mind.ts";
import { comingTo } from "../plan/pocket.ts";
import { routesOf } from "../plan/unlock.ts";
import { visitTile } from "../world.ts";
import { tavernLevel, thievesGuild } from "../thieves.ts";
import { winOf } from "./win.ts";
import { isLastTown } from "../plan/rivals.ts";
import { frontsOf } from "../plan/campaign.ts";

/** How far ahead (our gathered army over the rival's) a war is begun at; kept down to KEEP. */
const AHEAD = Number(env("PL_AHEAD") ?? 1.25);
const KEEP = Number(env("PL_AHEADKEEP") ?? 0.8);
/** The share of what can come to it that the main hero leads before a campaign marches. */
const MUSTER = Number(env("PL_MUSTER") ?? 0.7);
/** The least a rival we have seen something of is reckoned at: this share of our own gathered army. */
const UNSEEN = Number(env("PL_UNSEEN") ?? 0.5);
/** The share of the war's worth that beating the rival's strongest army is reckoned at. */
const DECISIVE = Number(env("PL_DECISIVE") ?? 0.5);
/** A town is held against a rival's force up to this share of our gathered army (a raider); a larger one is the army's. */
const RAIDER = Number(env("PL_RAIDER") ?? 0.03);
/** Days a war goes on with no town of the rival's lost before it turns to another rival we are ahead of. */
const STALE = Number(env("PL_WARSTALE") ?? 0);
/** PL_WARFRONT=1: the war goes to the rival with the campaign's best town front before the one we lead most. Both off:
 * four whole Viking games (the Mac, seeds 1 to 4, to day 121, 2026-11-28) with PL_WARFRONT and PL_WARSTALE=14: 7
 * kingdoms out against 8 without them (6 with the layer off); the leader changed its war every 15 to 25 days and
 * led less in three games of four (seed 1: Spain 327,000 against 1,514,000); towns were kept longer (median 10 to 19
 * days against 7 to 13). */
const WARFRONT = env("PL_WARFRONT") === "1";
/** PL_MUSTERGATE=0: the war's towns are gone for before the muster is done too (the fight's forecast alone decides). */
const GATE = env("PL_MUSTERGATE") !== "0";
/** A town not the war's is taken when its defenders are worth at most this share of the army that takes it. */
const CHEAP = Number(env("PL_CHEAP") ?? 0.2);

export interface Stance {
  mode: "war" | "hold";
  /** The rival the war is on. */
  rival?: number;
  /** The day the war on it began. */
  since?: number;
  /** Our gathered army over each rival's (by colour); 1 for a rival nothing is known of. */
  lead: Record<number, number>;
  /** Our gathered army, gold (its leader's attack and defence not counted). */
  gathered: number;
  /** The share of it the main hero leads. */
  mustered: number;
  /** What a war won is worth, in gold of army (win.ts value of the rival gone and its towns ours): the muster's measure. */
  worth: number;
}

/**
 * The worth of the best seven creature lines of these stacks: a creature and its upgrade are one line where `lines`
 * says so (they stand in one slot after a visit to the town that upgrades), each stack at its own price. The owner,
 * 2026-11-28: "and how upgrading plays into it?": counted by kind, Archers beside Marksmen took two of the seven
 * slots, and a town's base troops looked like no gain to an army that led their upgrades.
 */
function sevenLines(w: World, stacks: readonly (ArmySlot | null | undefined)[], lines: Map<number, number>, home?: Set<number>): number {
  const by = new Map<number, number>();
  // (The ideal army, the owner, 2026-11-28: "generally my ideal army is my biggest faction's seven stacks all upgraded",
  // adjusted for other factions' towns, big stacks from dwellings and stacks not yet upgraded that are still worth a
  // place. So a line of another faction counts at MIX of its price, what mixing costs in morale: it takes a place
  // from a home line only when it is clearly the larger.)
  for (const x of stacks) if (x && x.count > 0) by.set(lines.get(x.creature) ?? x.creature, (by.get(lines.get(x.creature) ?? x.creature) ?? 0) + armyGold(w, [x]) * (!home || home.has(x.creature) ? 1 : MIX));
  return [...by.values()].sort((a, b) => b - a).slice(0, 7).reduce((a, b) => a + b, 0);
}
/** What a line of another faction than the kingdom's own counts for in its army. */
const MIX = Number(env("PL_MIX") ?? 0.8);
/** The creatures of a player's biggest faction: the town kind it holds most of (as far as `towns` are known), base and upgraded. */
function homeOf(towns: AdvObject[]): Set<number> | undefined {
  const n = new Map<number, number>();
  for (const o of towns) n.set(o.subid, (n.get(o.subid) ?? 0) + 1);
  const top = [...n].sort((a, b) => b[1] - a[1])[0];
  const info = top && TOWNS[top[0]];
  return info ? new Set(info.creatures.flatMap((c) => c.filter((x): x is number => x !== undefined))) : undefined;
}
/** Base creature to its upgrade, for every town's creatures (`owner`: only those a town of that player can upgrade today). */
function linesOf(s: AdventureState, owner?: number): Map<number, number> {
  const out = new Map<number, number>();
  for (const [id, info] of Object.entries(TOWNS)) {
    const mine = owner === undefined ? undefined : s.objects.filter((o) => o.town && !o.removed && o.owner === owner && o.subid === Number(id));
    info.creatures.forEach(([base, up], l) => {
      if (up !== undefined && (!mine || mine.some((o) => o.town!.built.includes(dwellingId(l, true))))) out.set(base, up);
    });
  }
  return out;
}

const command = (h: { primary: number[] } | undefined) => 1 + 0.05 * ((h?.primary[0] ?? 0) + (h?.primary[1] ?? 0));
const best = <T extends { primary: number[] }>(hs: T[]) => hs.reduce<T | undefined>((a, h) => (!a || command(h) > command(a) ? h : a), undefined);

/**
 * A rival's gathered army as we reckon it. What we know: its heroes as last seen, its towns as seen or remembered;
 * undefined when that is nothing. A kingdom sees little of its rivals: Viking seed 1, day 62, Britain knew of Italy
 * one town and no hero, of Spain 19,000, of Norway nothing, and read itself 12 and 24 times ahead. So what is seen is a
 * floor: a rival still in is reckoned at UNSEEN of our own army at the least, and one the Thieves' Guild ranks above
 * us by its heroes' armies (the guild of four taverns and more) at the armies our own heroes lead.
 */
function rivalGathered(s: AdventureState, w: World, player: number, rival: number, ours: number, led: number, above: Set<number>): number | undefined {
  const seen = rivalSeen(s, w, player, rival);
  return seen === undefined ? undefined : Math.max(seen, UNSEEN * ours, above.has(rival) ? led : 0);
}
/** The players the Thieves' Guild places above `player` by their heroes' armies (none when our guild doesn't tell). */
function aboveUs(s: AdventureState, w: World, player: number): Set<number> {
  const out = new Set<number>();
  for (const place of thievesGuild(s, w, tavernLevel(s, player)).rows[7] ?? []) {
    if (place.includes(player)) break;
    for (const p of place) out.add(p);
  }
  return out;
}
function rivalSeen(s: AdventureState, w: World, player: number, rival: number): number | undefined {
  const heroes = s.heroes.filter((h) => !h.removed && h.owner === rival);
  const stacks: (ArmySlot | null)[] = heroes.flatMap((h) => h.army);
  const towns = mindOf(s, player).towns ?? {};
  let known = heroes.length;
  for (const o of s.objects) {
    if (!o.town || o.removed) continue;
    const m = towns[o.id];
    if (o.owner === rival && o.town.garrison.some((x) => x && x.count > 0)) (stacks.push(...o.town.garrison), known++);
    else if (m?.owner === rival) (stacks.push(...m.stacks), known++);
  }
  if (!known) return undefined;
  return sevenLines(w, stacks, linesOf(s), homeOf(s.objects.filter((o) => !!o.town && !o.removed && (o.owner === rival || towns[o.id]?.owner === rival)))) * command(best(heroes));
}

/** The kingdom's stance today (undefined: PL_GRAND off for this seat, or no hero to lead). */
export function stanceOf(s: AdventureState, w: World, player: number): Stance | undefined {
  if (!grandOn(player)) return undefined;
  const mind = mindOf(s, player);
  const heroes = mapHeroesOf(s, player).filter((h) => !h.removed);
  const main = heroes.find((h) => h.id === mind.main) ?? best(heroes);
  if (!main) return undefined;
  const memo = perGame(w, "stance", () => new Map<number, { key: string; stance: Stance }>());
  const lines = linesOf(s, player);
  const home = homeOf(s.objects.filter((o) => !!o.town && !o.removed && o.owner === player));
  const mine = sevenLines(w, main.army, lines, home);
  const key = `${s.day}:${main.id}:${Math.round(mine)}:${s.players.map((p) => (p.alive ? 1 : 0)).join("")}`;
  const known = memo.get(player);
  if (known?.key === key) return known.stance;
  const gathered = Math.max(1, sevenLines(w, [...main.army, ...comingTo(s, w, player, main)], lines, home));
  const cmd = command(best(heroes));
  const ours = gathered * cmd;
  const led = heroes.reduce((a, h) => a + armyGold(w, h.army), 0) * cmd;
  const above = aboveUs(s, w, player);
  const leads: Record<number, number> = {};
  const win = winOf(s, w, player);
  let worth = 0;
  const unknown = new Set<number>();
  for (const r of win.rivals) {
    if (allied(s, r.player, player)) continue;
    const theirs = rivalGathered(s, w, player, r.player, ours, led, above);
    if (theirs === undefined) unknown.add(r.player);
    leads[r.player] = theirs === undefined ? 1 : ours / Math.max(1, theirs);
    worth = Math.max(worth, win.value({ rival: r.player, gone: true, rivalArmy: -r.army, income: r.income, rivalIncome: -r.income }));
  }
  const before = mind.stance;
  const rivals = Object.keys(leads).map(Number);
  let rival: number | undefined;
  // (The strongest we know of only when we know something of every rival: one nothing is known of reads 1. The owner's game
  // on Brave New World, his day 21 (test aiEvenRivals): Teal's Tiva, 9,847, knew of him alone, 1.02 over his Gurnisson's
  // 9,858, was "the strongest" among five kingdoms it had never seen, went to war on him and attacked the even army
  // for half the war's worth.)
  const top = !unknown.size && rivals.every((r) => leads[r] >= 1);
  // (The rival whose town the main army takes soonest for the most, by the campaign's own fronts, before the one we
  // lead most: the weakest kingdom may be the far one. Four whole Viking games with the layer, 2026-11-28: Spain, 20
  // towns and 1.8 million gathered, was at war on Russia (two towns, a fifth of it, beyond Norway) from day 78 to
  // day 121, searched for its hero on five days of 22 and took Norway's towns as cheap on fifteen; Norway and
  // Britain were at war on Russia too. Norway in seed 4: on Italy's last two towns for 76 days, never at their gates.)
  const rate = new Map<number, number>();
  // (The kingdoms whose stance is being reckoned: the campaign's fronts read the stance in turn.)
  const picking = perGame(w, "stancePicking", () => new Set<number>());
  if (WARFRONT && !picking.has(player)) {
    picking.add(player);
    try {
      for (const f of frontsOf(s, w, player, main)) if (f.target !== undefined && f.rate > (rate.get(f.rival) ?? 0)) rate.set(f.rival, f.rate);
    } finally {
      picking.delete(player);
    }
  }
  const townsOf = (r: number) => s.objects.filter((o) => o.town && !o.removed && o.owner === r).length;
  // (A war goes on while the rival loses towns: STALE days with none lost and another rival open, the war turns.)
  const last = before?.rival !== undefined && before.towns !== undefined && townsOf(before.rival) < before.towns ? s.day : (before?.last ?? before?.since ?? s.day);
  const others = rivals.filter((r) => r !== before?.rival && (leads[r] >= AHEAD || (top && leads[r] >= 1)) && !unknown.has(r));
  const stale = STALE > 0 && before?.mode === "war" && s.day - last > STALE && others.length > 0;
  // (The war we are on, while we are level with that rival and it lives.)
  if (before?.mode === "war" && before.rival !== undefined && (leads[before.rival] ?? 0) >= KEEP && !stale) rival = before.rival;
  else {
    const open = rivals.filter((r) => (leads[r] >= AHEAD || (top && leads[r] >= 1)) && !(stale && r === before?.rival)).sort((a, b) => (rate.get(b) ?? 0) - (rate.get(a) ?? 0) || leads[b] - leads[a]);
    // (A rival nothing is known of is found first (the campaign's search): no war on it yet. And one whose towns we
    // know before one we would have to search for: the hand-gathered replay of Viking day 62 (2026-11-28), Britain's
    // 369,000 sailed days 70 to 76 in search of Norway, five times weaker, with Italy's towns known and as weak.)
    const towns = new Set(Object.values(mind.towns ?? {}).map((m) => m.owner));
    for (const o of s.objects) if (o.town && !o.removed && o.owner >= 0) towns.add(o.owner);
    rival = open.find((r) => towns.has(r)) ?? open.find((r) => !unknown.has(r));
  }
  const stance: Stance = { mode: rival !== undefined ? "war" : "hold", rival, since: rival !== undefined ? (before?.rival === rival ? before.since : s.day) : undefined, lead: leads, gathered, mustered: Math.min(1, mine / gathered), worth };
  if (before?.mode !== stance.mode || before?.rival !== stance.rival)
    note(s, player, `stance: ${stance.mode}${rival !== undefined ? ` on ${rival}` : ""} (gathered ${Math.round(gathered)}, the main hero leads ${Math.round(100 * stance.mustered)}%; over ${rivals.map((r) => `${r}: ${leads[r].toFixed(2)}`).join(", ")})`);
  mind.stance = { mode: stance.mode, rival: stance.rival, since: stance.since, towns: rival !== undefined ? townsOf(rival) : undefined, last: rival !== undefined ? (before?.rival === rival ? last : s.day) : undefined };
  memo.set(player, { key, stance });
  return stance;
}

/** Whether the main hero still gathers: it leads less than MUSTER of what can come to it. */
export const mustering = (st: Stance | undefined) => !!st && st.mustered < MUSTER;

/**
 * What troops worth `gain` (gold, as the main army gains them: army.ts gainWith) are worth beyond their own price when
 * they join the main army: their share of the gathered army, by what the war is worth. For the main hero's own walk
 * only while it gathers (`own`): past the muster the couriers bring the rest and it marches.
 */
export function musterWorth(s: AdventureState, w: World, player: number, gain: number, own = false): number {
  const st = stanceOf(s, w, player);
  if (!st || gain <= 0 || (own && !mustering(st))) return 0;
  return (st.worth * Math.min(gain, st.gathered)) / st.gathered;
}

/**
 * The troops that stand where no walk of theirs leads to the main hero (an island of ours without a boat or a
 * shipyard), by the town of ours they stand at: the armies of our heroes there and the garrisons they walk to, with
 * their worth to the war once they can come (musterWorth). A Shipyard there is worth that (economy.ts).
 * A Viking We Shall Go, seed 1, replay from day 62 with PL_GRAND (2026-11-28): Britain's Dublin has no Shipyard and
 * no boat lay on Ireland; from day 95 to day 109 a level 2 hero stood there on 104,000 and then 211,000, a third of
 * the army Britain could gather, 64 tiles to walk; the measure did not even count them.
 */
export interface Stranded { town: AdvObject; troops: number; worth: number; heroes: number[] }
export function stranded(s: AdventureState, w: World, player: number): Stranded[] {
  // (Once a morning: the heroes' routes are a search each.)
  const memo = perGame(w, "stranded", () => new Map<number, { day: number; out: Stranded[] }>());
  const known = memo.get(player);
  if (known?.day === s.day) return known.out;
  const out = strandedNow(s, w, player);
  memo.set(player, { day: s.day, out });
  return out;
}
/**
 * What a hero of ours that is not cut off is worth on the land where hero `other` is: it comes by a boat, the boat
 * lies at that shore, and the troops there sail to the main army with it (their own routes hold it from the next
 * morning). Dublin, the map's first British town, can build no Shipyard.
 */
export function ferryWorth(s: AdventureState, w: World, player: number, h: Hero, other: Hero): number {
  const all = grandOn(player) ? stranded(s, w, player) : [];
  if (all.some((x) => x.heroes.includes(h.id))) return 0;
  const hit = all.find((x) => x.heroes.includes(other.id));
  if (!hit) return 0;
  // Another allied hero already afloat near the stranded hero: one boat is already on the way.
  if (mapHeroesOf(s, player).some((x) => x.id !== h.id && x.id !== other.id && x.boat !== undefined && x.z === other.z && Math.max(Math.abs(x.x - other.x), Math.abs(x.y - other.y)) <= 8)) return 0;
  return hit.worth;
}
function strandedNow(s: AdventureState, w: World, player: number): Stranded[] {
  const st = stanceOf(s, w, player);
  const main = st && mapHeroesOf(s, player).find((h) => h.id === mindOf(s, player).main);
  if (!st || !main) return [];
  const at = w.index(main.x, main.y, main.z);
  const by = new Map<number, Stranded>();
  for (const h of mapHeroesOf(s, player)) {
    if (h === main || h.boat !== undefined || h.garrison !== undefined) continue;
    // (Its own side of the walk: the main hero may reach the island by a boat from its shore, pocket.ts joined, and
    // still nothing leaves it. An island of ours: the hero's routes hold only our towns and not the main hero.)
    const r = routesOf(s, w, h).paths;
    if (r.has(at)) continue;
    const towns = s.objects.filter((o) => o.town && !o.removed && (r.has(visitTile(w, o)) || visitTile(w, o) === w.index(h.x, h.y, h.z)));
    if (!towns.length || towns.some((o) => o.owner !== player || visitTile(w, o) === at)) continue;
    const e = by.get(towns[0].id) ?? { town: towns[0], troops: towns.reduce((a, o) => a + armyGold(w, o.town!.garrison), 0), worth: 0, heroes: [] };
    e.troops += armyGold(w, h.army);
    e.heroes.push(h.id);
    by.set(towns[0].id, e);
  }
  for (const e of by.values()) e.worth = e.troops >= 0.1 * st.gathered ? (st.worth * e.troops) / (st.gathered + e.troops) : 0;
  return [...by.values()].filter((e) => e.worth > 0).sort((a, b) => b.worth - a.worth);
}

/**
 * What hero `h` gains by a visit to town `o` of ours in upgrades: its stacks whose upgraded dwelling stands there, as
 * far as the purse pays, at the upgraded creatures' price over their own (economy.ts upgradeStacks does it on the
 * morning it stands there). No walk was ever priced for it: troops were upgraded only where they happened to stand.
 */
export function upgradeWorth(s: AdventureState, w: World, player: number, h: Hero, o: AdvObject): number {
  if (!grandOn(player) || env("PL_UPGRADE") === "0" || !o.town || o.owner !== player) return 0;
  const avail = [...s.players[player].resources];
  avail[6] = Math.max(0, avail[6] - (mindOf(s, player).saving ?? 0));
  const goldWorth = winOf(s, w, player).goldWorth;
  const picks: { cost: number[]; gain: number; per: number }[] = [];
  for (const x of h.army) {
    if (!x || x.count <= 0) continue;
    const up = townUpgradeOf(w, o, x.creature, h);
    if (up === undefined) continue;
    const cost = townUpgradeCost(w, x.creature, up, x.count);
    const gain = armyGold(w, [{ creature: up, count: x.count }]) - armyGold(w, [x]) - cost[6] * goldWorth;
    if (gain <= 0) continue;
    const denom = Math.max(1, cost.reduce((a, c, r) => a + c * (r === 6 ? 1 : 250), 0));
    picks.push({ cost, gain, per: gain / denom });
  }
  picks.sort((a, b) => b.per - a.per);
  let v = 0;
  for (const p of picks) {
    // (The game upgrades whole stacks only and requires all 7 resources beyond the reserve.)
    if (p.cost.some((c, r) => c > avail[r])) continue;
    p.cost.forEach((c, r) => (avail[r] -= c));
    v += p.gain;
  }
  return v;
}

/**
 * The stacks standing in town `o` upgraded with the gold at hand, the most worth for its price first (the upgraded
 * creatures' price over their own, a share of a stack when the purse pays for no more is not bought: the game
 * upgrades a whole stack). The town's morning took them by creature level, the highest first (aiTowns.ts upgradeAll):
 * Gremlins to Master Gremlins (44 to 66 a creature for 10 gold) waited behind any dearer, flatter upgrade. The owner,
 * 2026-11-28: "I hope it also understands the value of upgrading some stacks more than others".
 */
export function upgradeByWorth(s: AdventureState, w: World, player: number, o: AdvObject, act: (a: { type: "upgradeInTown"; town: number; who: "garrison" | "hero"; slot: number }) => unknown) {
  for (let n = 0; n < 14; n++) {
    let pick: { who: "garrison" | "hero"; slot: number; per: number } | undefined;
    for (const who of ["hero", "garrison"] as const) for (let slot = 0; slot < 7; slot++) {
      const up = townUpgrade(s, w, o, who, slot);
      if (!up || up.cost.some((c, r) => c > s.players[player].resources[r])) continue;
      const gain = armyGold(w, [{ creature: up.to, count: up.stack.count }]) - armyGold(w, [up.stack]);
      const per = gain / Math.max(1, up.cost.reduce((a, c, r) => a + c * (r === 6 ? 1 : 250), 0));
      if (gain > 0 && (!pick || per > pick.per)) pick = { who, slot, per };
    }
    if (!pick || !act({ type: "upgradeInTown", town: o.id, who: pick.who, slot: pick.slot })) return;
  }
}

/** The strength of a rival's force up to which a town of ours is held by its garrison (undefined: PL_GRAND off). */
export function raiderCap(s: AdventureState, w: World, player: number): number | undefined {
  const st = stanceOf(s, w, player);
  return st ? RAIDER * st.gathered : undefined;
}

/**
 * Whether army `h` goes for rival town `o` held by troops worth `against`, by the stance: the towns of the rival the
 * war is on once the muster is done, a rival's last town (it is gone with it), and whatever is cheap. True with
 * PL_GRAND off.
 */
export function takes(s: AdventureState, w: World, player: number, h: Hero, o: AdvObject, against: number): boolean {
  const st = stanceOf(s, w, player);
  if (!st || o.owner < 0) return true;
  if (against <= CHEAP * armyGold(w, h.army)) return true;
  if (isLastTown(s, player, o.owner)) return true;
  return st.mode === "war" && st.rival === o.owner && !(GATE && mustering(st));
}

/**
 * What beating rival hero `e` is worth beyond its army: at war with its kingdom, and `e` the strongest army we know it
 * to have, the war itself by DECISIVE. With its strongest army beaten a rival's towns fall and stay taken (recorded
 * games, sim-data jobs/RP58: the rival out within a week 89% of the time; with a town of its taken while that army
 * lives, 31%); Viking seed 1 from day 62, nineteen games: the main armies met 4 to 10 times in sixty days.
 */
export function decisive(s: AdventureState, w: World, player: number, e: Hero): number {
  const st = stanceOf(s, w, player);
  if (!st) return 0;
  // (A rival without a town is gone with its heroes, whoever the war is on: its last one is the kingdom. The same
  // replay with PL_GRAND, 2026-11-28: Italy lost its last town on day 97; its one hero of 53,000 walked seven days
  // among three kingdoms' armies of 300,000 to 470,000 and took a town back on day 104.)
  const townless = !!s.players[e.owner]?.noTown;
  const others = s.heroes.filter((h) => !h.removed && h.x !== undefined && h.owner === e.owner && h.id !== e.id);
  if (townless && !others.length) return st.worth;
  if (!townless && (st.mode !== "war" || st.rival !== e.owner)) return 0;
  const mine = armyGold(w, e.army);
  if (mine <= 0 || others.some((h) => armyGold(w, h.army) > mine)) return 0;
  return DECISIVE * st.worth;
}

/** Whether the stance is hold. */
export const holds = (s: AdventureState, w: World, player: number) => stanceOf(s, w, player)?.mode === "hold";
/** The rival the war is on, when the stance is war. */
export const warRival = (s: AdventureState, w: World, player: number) => stanceOf(s, w, player)?.rival;

/** The stance for the diary (FR_DEBUG or PL_CAMPAIGN=show). */
export function describeStance(st: Stance): string {
  return `stance ${st.mode}${st.rival !== undefined ? ` on ${st.rival}` : ""}: gathered ${Math.round(st.gathered / 1000)}k, mustered ${Math.round(100 * st.mustered)}%, war worth ${Math.round(st.worth / 1000)}k, over ${Object.entries(st.lead).map(([r, x]) => `${r}: ${x.toFixed(2)}`).join(", ")}`;
}
