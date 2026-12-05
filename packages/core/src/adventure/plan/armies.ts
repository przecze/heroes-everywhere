// Several armies (PL_ARMIES=N, the most leaders a kingdom keeps; 1 or unset: one main hero, as before). The owner,
// 2026-11-27 23:23 Berlin: "as soon as you have towns from different factions having multiple mains is a thing to
// consider. also when your main is on a campaign your second becomes main for local matters like killing remaining
// guards or defending". The Viking game (A Viking We Shall Go, seed 1, six computers at Hard) stalled from day 62 with
// the kingdoms' best leaders leading 5 to 30% of their troops: troops of other factions and troops days behind the
// campaign stood in towns that no main hero would ever take (docs/ai/handover-1127-late-stall.md).
//
// A leader plays the main hero's day (heroes.ts heroDay with itself as `mainH`): it fights, answers the calls of the
// towns nearest to it, keeps a rival of its own (campaign.ts frontOf) and is settled in a town of ours each morning.
// Every other hero serves the leader nearest to it. A leader exists only for troops no leader before it serves (out of
// about three days' walk, or troops its best seven stacks would take less than half of: another faction's), and is a
// helper again once the main hero serves its army. Leaders never bring troops to each other nor fetch them (describe,
// arrive: a meeting would move a whole army). What the kingdom's economy reckons with stays the main hero's (mind.main).
import type { AdventureState, ArmySlot, Hero } from "../types.ts";
import { type World, visitTile } from "../world.ts";
import { mapHeroesOf } from "../rules.ts";
import { upperArmy } from "../town.ts";
import { armyGold } from "./fight.ts";
import { bestSeven, gainWith } from "./army.ts";
import { routesOf } from "./unlock.ts";
import { stopPass } from "./pass.ts";
import { perGame } from "./memo.ts";
import { type Mind, env, mindOf, note, seatOn } from "./mind.ts";

/** PL_ARMIES: the most leaders (the main hero among them). */
export const ARMIES = Number(env("PL_ARMIES") ?? 1);
/** PL_ARMYREACH: the days of walking within which a leader serves troops. */
const REACH = Number(env("PL_ARMYREACH") ?? 3);
/** PL_ARMYSHARE: unserved troops worth this share of the main army raise a leader for them. */
const SHARE = Number(env("PL_ARMYSHARE") ?? 0.4);
/** PL_ARMYTAKE: a leader serves troops when its best seven stacks would take this share of them. */
const TAKE = Number(env("PL_ARMYTAKE") ?? 0.5);
/** PL_ARMYKEEP: a leader kept from yesterday counts this many times its score against a new candidate. */
const KEEP = Number(env("PL_ARMYKEEP") ?? 1.5);

export const armiesOn = (player: number) => seatOn(ARMIES > 1, player, "ARMIES");

/** The days of walking from a hero to every tile it reaches (our own heroes off the map, as pocket.ts walks). */
function daysOf(s: AdventureState, w: World, h: Hero): Map<number, number> {
  const memo = perGame(w, "armyDays", () => new Map<string, Map<number, number>>());
  const key = `${s.day}:${h.id}:${w.index(h.x, h.y, h.z)}:${h.boat ?? ""}`;
  let out = memo.get(key);
  if (out) return out;
  if (memo.size > 96) memo.clear();
  const cleared: [number, number][] = [];
  for (const x of mapHeroesOf(s, h.owner)) {
    const i = w.index(x.x, x.y, x.z);
    if (i >= 0 && w.heroAt[i]) cleared.push([i, w.heroAt[i]]), (w.heroAt[i] = 0);
  }
  try {
    const paths = routesOf(s, w, h, (i) => stopPass(w, s, h, i)).paths;
    const day = Math.max(1, h.maxMovement);
    out = new Map<number, number>();
    for (const [i, p] of paths) out.set(i, p.cost / day);
  } finally {
    for (const [i, v] of cleared) w.heroAt[i] = v;
  }
  memo.set(key, out);
  return out;
}

/** The days from a leader to a tile, or to the nearest tile next to it (a hero's or a town gate's). */
function daysTo(s: AdventureState, w: World, from: Hero, x: number, y: number, z: number): number {
  const d = daysOf(s, w, from);
  let best = Infinity;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (x + dx < 0 || y + dy < 0 || x + dx >= w.size || y + dy >= w.size) continue;
    const v = d.get(w.index(x + dx, y + dy, z));
    if (v !== undefined && v < best) best = v;
  }
  return best;
}

interface Lot { x: number; y: number; z: number; stacks: (ArmySlot | null)[]; gold: number; hero?: number }

/** The kingdom's troops not with a leader: each helper's army and each town's garrison. */
function lotsOf(s: AdventureState, w: World, player: number, leaders: Set<number>): Lot[] {
  const out: Lot[] = [];
  for (const h of mapHeroesOf(s, player)) if (!leaders.has(h.id) && !h.removed) out.push({ x: h.x, y: h.y, z: h.z, stacks: h.army, gold: armyGold(w, h.army), hero: h.id });
  for (const o of s.objects) if (o.town && !o.removed && o.owner === player) {
    const g = visitTile(w, o);
    const stacks = upperArmy(s, o);
    out.push({ x: g % w.size, y: Math.floor(g / w.size) % w.size, z: o.z, stacks, gold: armyGold(w, stacks) });
  }
  return out.filter((l) => l.gold > 0);
}

const serves = (s: AdventureState, w: World, l: Hero, lot: Lot) => daysTo(s, w, l, lot.x, lot.y, lot.z) <= REACH && gainWith(w, l.army, lot.stacks) >= TAKE * lot.gold;
const lead = (h: Hero) => 1 + 0.05 * (h.primary[0] + h.primary[1]);

/** The kingdom's leaders, the main hero first; the others kept in mind.armies. Reckoned once a day. */
export function leadersOf(s: AdventureState, w: World, player: number, mind: Mind, main: Hero | undefined): Hero[] {
  if (!main || !armiesOn(player)) return main ? [main] : [];
  const heroes = mapHeroesOf(s, player).filter((h) => !h.removed);
  const byId = (id: number) => heroes.find((h) => h.id === id);
  if (mind.armiesDay === s.day && mind.armiesMain === main.id) return [main, ...(mind.armies ?? []).map(byId).filter((h): h is Hero => !!h && h.id !== main.id)];
  const before = mind.armies ?? [];
  const leaders: Hero[] = [main];
  // (A leader the main hero serves is a helper again and joins it.)
  const kept = new Set(before.filter((id) => {
    const h = byId(id);
    return !!h && h.id !== main.id && !serves(s, w, main, { x: h.x, y: h.y, z: h.z, stacks: h.army, gold: armyGold(w, h.army) });
  }));
  const mainGold = armyGold(w, main.army);
  while (leaders.length < ARMIES) {
    const ids = new Set(leaders.map((h) => h.id));
    const open = lotsOf(s, w, player, ids).filter((lot) => !leaders.some((l) => serves(s, w, l, lot)));
    if (open.reduce((a, lot) => a + lot.gold, 0) < SHARE * mainGold) break;
    // (The troops in reach go to the best commander in reach, not to whoever carries them: Viking day 62 to 121
    // (2026-11-28), the leaders picked by army were level 1 to 7 carriers beside level 20 veterans. A hero is scored by
    // its attack and defence over the best seven stacks of all the unserved troops within its reach, its own among them;
    // a leader kept from yesterday counts KEEP times that.)
    let best: { h: Hero; score: number } | undefined;
    for (const h of heroes) {
      if (ids.has(h.id) || h.garrison !== undefined) continue;
      const near = open.filter((lot) => lot.hero === h.id || daysTo(s, w, h, lot.x, lot.y, lot.z) <= REACH).flatMap((lot) => (lot.hero === h.id ? [] : lot.stacks));
      const army = armyGold(w, bestSeven(w, h.army, near));
      const score = lead(h) * army * (kept.has(h.id) ? KEEP : 1);
      if (army >= SHARE * mainGold && (!best || score > best.score)) best = { h, score };
    }
    if (!best) break;
    leaders.push(best.h);
  }
  const now = leaders.slice(1).map((h) => h.id);
  if (now.join() !== before.join()) note(s, player, `armies: ${leaders.map((h) => `${h.name} L${h.level} ${Math.round(armyGold(w, h.army))}`).join(", ")}`);
  [mind.armies, mind.armiesDay, mind.armiesMain] = [now, s.day, main.id];
  for (const id of Object.keys(mind.wars ?? {})) if (!now.includes(Number(id))) delete mind.wars![Number(id)];
  return leaders;
}

/** The leader a hero serves: itself for a leader, else the one nearest by days of walking (the main when none reaches). */
export function leaderFor(s: AdventureState, w: World, h: Hero, leaders: Hero[]): Hero | undefined {
  if (leaders.length < 2) return leaders[0];
  if (leaders.some((l) => l.id === h.id)) return h;
  let best = leaders[0], days = Infinity;
  for (const l of leaders) {
    const d = daysTo(s, w, l, h.x, h.y, h.z);
    if (d < days) [best, days] = [l, d];
  }
  return best;
}

/** Whether a hero of ours leads an army of its own beside the main hero's (none brings troops to it nor fetches them). */
export function leads(s: AdventureState, player: number, id: number): boolean {
  if (!armiesOn(player)) return false;
  const mind = mindOf(s, player);
  return !!mind.armies?.length && (mind.armies.includes(id) || mind.main === id);
}

/** A leader's towns' calls: only the towns nearer to it than to any other leader (the local leader answers). */
export function callsFor(s: AdventureState, w: World, player: number, h: Hero, calls: Map<number, number>): Map<number, number> {
  const mind = mindOf(s, player);
  if (!armiesOn(player) || !mind.armies?.length || calls.size === 0) return calls;
  const leaders = [mind.main, ...mind.armies].map((id) => mapHeroesOf(s, player).find((x) => x.id === id)).filter((x): x is Hero => !!x);
  const out = new Map<number, number>();
  for (const [id, v] of calls) {
    const o = s.objects[id];
    const g = visitTile(w, o);
    const [x, y] = [g % w.size, Math.floor(g / w.size) % w.size];
    const mine = daysTo(s, w, h, x, y, o.z);
    if (!leaders.some((l) => l.id !== h.id && daysTo(s, w, l, x, y, o.z) < mine)) out.set(id, v);
  }
  return out;
}

type War = NonNullable<Mind["war"]>;
/** The rival a leader's campaign is on: the main hero's is mind.war, another leader's its own. */
export function warOf(mind: Mind, player: number, id: number): War | undefined {
  return armiesOn(player) && mind.armies?.includes(id) ? mind.wars?.[id] : mind.war;
}
export function setWar(mind: Mind, player: number, id: number, war: War) {
  if (armiesOn(player) && mind.armies?.includes(id)) (mind.wars ??= {})[id] = war;
  else mind.war = war;
}

/** Whether a leader of ours (the main hero or another, PL_ARMIES) stands within `days` of walking of town `o`'s gate. */
export function leaderNear(s: AdventureState, w: World, player: number, o: { x: number; y: number; z: number } & Parameters<typeof visitTile>[1], days: number): boolean {
  const mind = mindOf(s, player);
  const ids = [mind.main, ...(armiesOn(player) ? (mind.armies ?? []) : [])];
  const g = visitTile(w, o);
  const [x, y] = [g % w.size, Math.floor(g / w.size) % w.size];
  return mapHeroesOf(s, player).some((h) => ids.includes(h.id) && !h.removed && daysTo(s, w, h, x, y, o.z) <= days);
}
