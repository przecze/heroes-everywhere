// A stop on the way: a pile, a chest or a place a few steps off the walk to the day's best target, taken first.
import type { Gives, Look } from "./graph.ts";
import { type PathNode, findPaths } from "../movement.ts";
import type { Hero } from "../types.ts";
import { env, seatOn } from "./mind.ts";

/** A plain visit within today's walk (no guard on the way, no rival's reach): heroes.ts bestTarget lists them. */
export interface Stop {
  tile: number;
  value: number;
  cost: number;
  why: string;
  gives?: Gives;
}

/** PL_STOPS=0: no stops on the way (the day's best target alone, as until 2026-11-22). */
const STOPS = env("PL_STOPS") !== "0";
/** PL_SLACK=0: a stop's detour is priced at the best target's own worth a day, whichever day the walk arrives (as until 2026-11-27). */
const SLACK = env("PL_SLACK") !== "0";

/** A target the walk ranked: its worth a day, what it is (a hero, an object, else its tile), its tile. */
export type Ranked = [score: number, key: number, tile: number];
/** What stepping onto a thing costs of the day beyond the walk (a share of a day): nothing but the turn of the feet. */
const STEP = 0.02;

/**
 * The stop to make before the day's best target: the one that brings the most over what its detour costs, the detour
 * (the walk there and on to the target, less the walk straight to the target) priced at the best target's own worth a
 * day. The walk picks one target at a time by worth a day, so a pile a third of a day off lost to a mine a day off
 * every morning, the hero walked on, and the pile lay there: Irrational Hostility, Green, 2026-11-22, day 13, a pile
 * of 2,000 at 0.3 days (7,900 a day) against a mine at 13,700 a day, twenty such piles within a day of the main hero;
 * the census of 2026-11-21 counted 752 piles left beside a hero for a week or more on 104 maps. A person takes what
 * lies along the way.
 * `ranked` (PL_SLACK): a stop that leaves the walk arriving at the target on the same day is paid for out of that
 * day's leftover movement, which would have gone to the next-best thing: the detour is priced at the best of the other
 * targets' worth a day, never above the target's own. Only a stop that costs the target a day is priced at the
 * target's worth a day. Before, every tenth of a day was: a chest worth 4,000 a step away makes the hero's day worth
 * 31,000, a crypt most of a day off 4,900, and the 300 gold beside the hero, 0.084 of a day there and back with the
 * turn of the feet, cost 413 of it though the crypt was reached that evening either way and nothing else was in the
 * day (Province, Blue, day 12, 2026-11-26: the pile lay there five days beside the main hero).
 */
export function stopOnWay(l: Look, paths: Map<number, PathNode>, best: { tile: number; score: number }, stops: Stop[], ranked?: Ranked[]): Stop | undefined {
  const { s, w, h } = l;
  const target = paths.get(best.tile);
  if (!STOPS || !stops.length || !target || h.boat !== undefined || best.score <= 0) return undefined;
  const day = Math.max(1, h.maxMovement);
  // The best two of the other targets (not the target's own object from another tile), and the day the walk arrives.
  const slack = !!ranked && seatOn(SLACK, h.owner, "SLACK");
  const own = ranked?.find((r) => r[2] === best.tile && r[0] === best.score)?.[1];
  let [first, second]: [Ranked | undefined, Ranked | undefined] = [undefined, undefined];
  if (slack) for (const r of ranked!) if (r[1] !== own && r[0] > (second?.[0] ?? 0)) [first, second] = r[0] > (first?.[0] ?? 0) ? [r, first] : [first, r];
  const arrives = (cost: number) => (cost <= h.movement ? 0 : Math.ceil((cost - h.movement) / day));
  const left = (target.cost <= h.movement ? h.movement : h.movement + arrives(target.cost) * day) - target.cost;
  const rate = (p: Stop, extra: number) => (slack && extra <= left ? Math.min(best.score, (first?.[2] === p.tile ? second?.[0] : first?.[0]) ?? 0) : best.score);
  const N = w.size, A = N * N;
  const [tx, ty, tz] = [best.tile % N, Math.floor((best.tile % A) / N), Math.floor(best.tile / A)];
  // (First by the least the way on could cost, a road's step a tile as the crow flies: most are out before any search.)
  const tiles = (i: number) => Math.max(Math.abs((i % N) - tx), Math.abs(Math.floor((i % A) / N) - ty)) + (Math.floor(i / A) === tz ? 0 : 20);
  const worth = (p: Stop, on: number) => ((extra) => p.value - rate(p, extra) * (extra / day + STEP))(Math.max(0, p.cost + on - target.cost));
  const near = stops.filter((p) => p.tile !== best.tile && worth(p, tiles(p.tile) * 50) > 0);
  if (!near.length) return undefined;
  // The way on from each: the walk from the target back, as far as the furthest of them could be.
  const far = Math.max(...near.map((p) => target.cost - p.cost + Math.max((p.value / best.score) * day, slack ? left : 0)));
  const from = findPaths(w, s, { ...h, x: tx, y: ty, z: tz, movement: 1e7, patrol: undefined } as Hero, false, undefined, false, (_i, cost) => cost > far);
  let pick: Stop | undefined;
  let most = 0;
  for (const p of near) {
    const on = from.get(p.tile)?.cost;
    if (on === undefined) continue;
    const v = worth(p, on);
    if (v > most) [pick, most] = [p, v];
  }
  return pick ? { ...pick, why: `${pick.why}, on the way` } : undefined;
}
