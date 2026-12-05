// A target's days as a detour from the main hero's campaign: what going there first adds to the walk to the front.
import type { Look } from "./graph.ts";
import type { PathNode } from "../movement.ts";
import { FRONT, frontOf } from "./campaign.ts";
import { env, grandOn } from "./mind.ts";
import { mergeGain } from "./army.ts";
import { armyGold } from "./fight.ts";

/** PL_DETOUR=1: a target's days count the walk back to the campaign's way. Off: over 32 games on the four loop maps
 * (seeds 1-8, 60 days, 2026-11-07) it changed nothing (eliminations 18 against 18, first captures on day 37 against 38,
 * wins 1 against 2) and the games took half again as long; Chasing a Dream seed 1 alone went from a first town on day
 * 59 to day 45 and a rival out on day 51. */
const DETOUR = env("PL_DETOUR") === "1";

/**
 * The reinforcement column (the grand strategy, kingdom/strategy.ts; The owner, 2026-11-28: "sending second hero out as
 * reinforcements maybe the second hero gets drawn into own adventure but if not it just delivers more units to the
 * conquering main"): a hero of ours that is not the main one and carries troops the main army would gain a real share
 * by (COLUMN of its own) has the main hero for its way ahead, as the main hero has its campaign: what lies on the way
 * it takes and fights, a target off the way costs the walk back to it. Viking seed 1 from day 62 with PL_GRAND
 * (2026-11-28): Britain's level 2 Kyrre took 159,000 from the continent's towns on day 102 while the main hero led
 * 328,000 2.7 days off, took two towns and three fights of its own and stood at 490,000 on day 109, 4.9 days off,
 * the main hero still at 309,000 (a third of what could come to it). PL_COLUMN: the share (0: no column).
 */
const COLUMN = Number(env("PL_COLUMN") ?? 0.25);
function columnTo(l: Look, paths: Map<number, PathNode>): { to: number; cost: number } | undefined {
  const m = l.mainHero;
  if (!COLUMN || !m || m.id === l.h.id || !grandOn(l.h.owner)) return undefined;
  const to = l.w.index(m.x, m.y, m.z);
  const n = paths.get(to);
  return n && mergeGain(l.w, m, l.h) >= COLUMN * armyGold(l.w, m.army) ? { to, cost: n.cost } : undefined;
}

/** Where the main hero's campaign walks (heroes.ts bestTarget's front target) and the cost of the way there. */
export function aheadOf(l: Look, paths: Map<number, PathNode>): { to: number; cost: number } | undefined {
  const column = columnTo(l, paths);
  if (column) return column;
  if (!DETOUR || !FRONT || l.mainHero?.id !== l.h.id) return undefined;
  const f = frontOf(l.s, l.w, l.h.owner, l.h);
  if (!f || f.rate <= 0) return undefined;
  let to = f.to !== undefined && paths.has(f.to) ? f.to : undefined;
  if (to === undefined && f.way) for (let k = f.way.length - 1; k > 0 && to === undefined; k--) if (paths.has(f.way[k]) && !l.claimed.has(f.way[k])) to = f.way[k];
  if (to === undefined) to = f.gate;
  const n = to !== undefined && !l.claimed.has(to) ? paths.get(to) : undefined;
  return n && to !== undefined ? { to, cost: n.cost } : undefined;
}

/**
 * The days a target costs the main hero: with a campaign ahead, the walk there and back to the campaign's way, as the
 * crow flies (a level apart counts twenty tiles, as the search does), less the walk it would have made anyway; a stop
 * on the way costs nothing, one behind costs its walk twice. Chasing a Dream seed 1, days 40-53, 2026-11-07: Blue's
 * main army walked out through a monolith toward a rival two days off and back home for the week's troops, 26,000 to
 * 40,000 a day away, every other day for two weeks; each was the better rate from where it stood. Blue took its first
 * town on day 59 of a three-player 36-tile map.
 */
export function detourCost(l: Look, i: number, cost: number, ahead: { to: number; cost: number } | undefined): number {
  if (!ahead || i === ahead.to) return cost;
  const N = l.w.size, A = N * N;
  const z = Math.floor(i / A), zt = Math.floor(ahead.to / A);
  const back = (Math.max(Math.abs((i % N) - (ahead.to % N)), Math.abs(Math.floor((i % A) / N) - Math.floor((ahead.to % A) / N))) + (z === zt ? 0 : 20)) * 100;
  return Math.max(cost, cost + back - ahead.cost);
}
