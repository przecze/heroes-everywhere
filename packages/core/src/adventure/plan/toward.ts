// A town seen across ground nobody has walked: the walk to the edge of the known ground on the way to it.
import type { Look } from "./graph.ts";
import { price } from "./graph.ts";
import { type PathNode, carriedOver } from "../movement.ts";
import { stopPass } from "./pass.ts";
import { Obj } from "../types.ts";
import { visitTile } from "../world.ts";
import { allied } from "../rules.ts";
import { COURIER, describe, garrisonToll, guardValue, rivalGarrisonAt, siegeChance } from "./describe.ts";
import { ATTACK_BAR, armyGold } from "./fight.ts";
import { mergeGain } from "./army.ts";
import { leads } from "./armies.ts";
import { env, knows, seatOn } from "./mind.ts";

/** PL_TOWARD=0: no walks toward a town seen across unexplored ground (as until 2026-11-22). */
const TOWARD = env("PL_TOWARD") !== "0";
/**
 * PL_TOWARDFIGHTS=0: the walk toward a far town ends on the tile before the first guard on its way (as before
 * 2026-11-26), and the guard is fought only if it pays by itself. It seldom does: what it opens is counted over known
 * ground (describe.ts guardValue, `beyond`), and the town lies across the black. Strife in the Woods, Teal, days 5 to
 * 11 (tools/ai/bench, FR_DEBUG): the main army of 19,700 stood before 175 Master Gremlins on its way to a rival's
 * town worth 98,000 to 227,000, "won 4/4 lost 1893 xp 698 opens 0 -> 907", walked to the tile before them every day
 * and away again (the walk has no step left once the hero stands there), and took the town on day 11. A route to a
 * thing in reach fights the guards on its way at their price (heroes.ts bestTarget); so does this one now.
 */
const TOWARD_FIGHTS = env("PL_TOWARDFIGHTS") !== "0";
/**
 * PL_WAYSTOPS=0 (as before 2026-11-27): a rival's garrison on the way is a stop only for the errands heroes.ts
 * bestTarget prices itself, and the walk home from a sortie is one order to the gate. The routes go through a rival's
 * garrison that stands empty or is beaten at little cost (describe.ts garrisonToll), and through our own garrisons,
 * mines in a pass, monoliths and boats (heroes.ts `through`, unlock.ts); the game's own move ends on each of them
 * (rules.ts moveHero). A scout's search and the walk toward a far town were ordered past the rival's garrison, the
 * walk home past whatever stood on its way, and the game refused the order: "refused: move: no path" 175 times for
 * 60 seats over 56 days (tools/ai/bench, 2026-11-27), about half of them the walk home. Darwin's Prize, Blue: on
 * days 8 and 11 Rion, the main hero, called home by a town a rival's army could take, the kingdom's own garrison on
 * its way, stood where it was for the rest of the day ("holds Kelan against a rival", 2,551 points from the gate);
 * on days 18 and 19 two scouts were ordered four times past a rival's garrison (heroes.ts walked them "as far as
 * the game lets it", up to the garrison and never in).
 * Seats with the stops against seats without, 16 maps to day 42, two seeds, 120 seats each (2026-11-27): the game
 * refused 34 orders against 214, heroes walked "as far as the game lets it" 24 times against 129 and came "back from
 * a sortie" 837 times against 756; the seats are no worse for it and no better: power +3,283 [90%: -5,839 ..
 * +13,303], best army +3,817 [-1,331 .. +9,491], towns +0.03 [-0.11 .. +0.20], fights lost to map monsters -0.03
 * [-0.07 .. 0.00], fights against rival heroes won -0.10 [-0.29 .. +0.09] and lost +0.04 [0.00 .. +0.09] (the first
 * seed alone had 0.27 fewer won, the second 0.07 more).
 */
const WAY_STOPS = env("PL_WAYSTOPS") !== "0";
export const wayStopsOn = (player: number) => seatOn(WAY_STOPS, player, "WAYSTOPS");
/** A stop of any walk that is no fight: a teleport's entrance, a landing, a boarding, a garrison or mine of ours. */
export const passStop = (l: Look, k: number, next: number) => carriedOver(l.w, k, next) || !!l.landings?.has(k) || !!l.boardings?.has(k) || stopPass(l.w, l.s, l.h, k);
/**
 * The tile a walk along the routes to `to` is ordered to first: the nearest stop on its way (passStop, a rival's
 * garrison the routes go through), the tile before the first guard, or `to` itself. For a walk bestTarget does not
 * price, the walk home from a sortie (heroes.ts): a stop at a time, the next look goes on from there.
 */
export function firstLeg(l: Look, paths: Map<number, PathNode>, start: number, to: number): number {
  let step = to;
  for (let k = to, next = to; k >= 0 && k !== start; next = k, k = paths.get(k)?.prev ?? -1) {
    if (passStop(l, k, next) || rivalGarrisonAt(l, k)) step = k;
    if (l.w.guardedBy[k] || l.w.visitable(l.s, k)?.type === Obj.MONSTER) step = paths.get(k)?.prev ?? start;
  }
  return step;
}
/**
 * Where a walk along a route stops first, and what the guards on it cost. `way`: the route's tiles from its far end
 * back to the first one after the hero's own (`start`). A stop (a teleport's entrance, a landing, a garrison of ours)
 * ends the walk on its tile; a guarded tile is where the fight is, whichever guard it is, and each guard is fought
 * once at its price (none: the fight is refused and the toll is without end). `fights` false: the walk ends on the
 * tile before the first guard and nothing is paid (PL_TOWARDFIGHTS=0).
 */
export function wayStops<G extends { id: number }>(way: readonly number[], start: number, stops: (k: number, next: number) => boolean, guardAt: (k: number) => G | undefined, priceOf: (g: G) => number | undefined, fights: boolean): { step: number; toll: number } {
  let step = way[0] ?? start;
  let toll = 0;
  const fought = new Set<number>();
  for (let i = 0; i < way.length; i++) {
    const k = way[i];
    if (stops(k, i ? way[i - 1] : k)) step = k;
    const g = guardAt(k);
    if (!g) continue;
    step = fights ? k : (way[i + 1] ?? start);
    if (fights && !fought.has(g.id)) (fought.add(g.id), (toll += priceOf(g) ?? -Infinity));
  }
  return { step, toll };
}
/** The walks with the one toward the town the hero is on (`kept`, a gate's tile) scored as an errand is: by `keep`. */
export function keepToward<T extends { score: number; claim?: number }>(xs: T[], kept: number | undefined, keep: number): T[] {
  return kept === undefined ? xs : xs.map((x) => (x.claim === kept ? { ...x, score: x.score * keep } : x));
}

/**
 * The towns the hero would take that its routes don't reach because the ground between is black: a town shows from
 * afar (a corner of it in sight is the whole of it on the map), while the routes, as a person's, run over explored
 * ground only (movement.ts searchPaths on a view), and the shroud's own price is a count of tiles. Each as a target
 * scored like any walk's (heroes.ts bestTarget): the last tile of known ground on the way there over any ground, worth
 * the town at the days of the whole way; the next look, with what the walk uncovers, goes on from there. Valleys of
 * War, Orange, 2026-11-22 census: the empty town 483 underground stood two days from three heroes from day 19 to the
 * game's end, worth 23,000 to each, and was in nobody's routes; so on eight more maps of the 228.
 */
export function towardSeen(
  l: Look,
  paths: Map<number, PathNode>,
  exposed: (i: number) => { threat: number; chance: number },
  stop: number,
  top?: { score: number; line: string }[],
  budget?: number,
): { tile: number; step: number; value: number; why: string; score: number; passed: number; claim: number }[] {
  const { s, w, h } = l;
  // Allow heroes already afloat to keep sailing toward towns seen across fog (multi-leg `routesOf` paths include sea & landings).
  if (!TOWARD || s.viewer === undefined || l.backToday !== undefined) return [];
  // Loaded non-leader couriers with a path to `mainHero` must deliver reinforcements instead of wandering into fog.
  if (!l.main && l.mainHero && !leads(s, h.owner, h.id) && mergeGain(w, l.mainHero, h) >= COURIER * armyGold(w, l.mainHero.army) && paths.has(w.index(l.mainHero.x, l.mainHero.y, l.mainHero.z))) return [];
  const far = s.objects.filter((o) => o.type === Obj.TOWN && !o.removed && o.town && o.owner !== h.owner && !(o.owner >= 0 && allied(s, o.owner, h.owner)) && !paths.has(visitTile(w, o)));
  if (!far.length) return [];
  const day = Math.max(1, h.maxMovement);
  const start = w.index(h.x, h.y, h.z);
  const N = w.size, A = N * N;
  const nearFog = (k: number) => {
    const z = Math.floor(k / A), y = Math.floor((k % A) / N), x = k % N;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const j = w.index(x + dx, y + dy, z);
        if (j >= 0 && !knows(s, h.owner, j)) return true;
      }
    return false;
  };
  // Only count frontier tiles whose adjacent shroud actually lies closer to the target town (never wander away into back-edge fog).
  const fogToward = (k: number, gx: number, gy: number, gz: number) => {
    const ky = Math.floor((k % A) / N), kx = k % N;
    const cur = (kx - gx) * (kx - gx) + (ky - gy) * (ky - gy);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = kx + dx, ny = ky + dy;
        if ((nx - gx) * (nx - gx) + (ny - gy) * (ny - gy) >= cur) continue;
        const j = w.index(nx, ny, gz);
        if (j >= 0 && !knows(s, h.owner, j)) return true;
      }
    return false;
  };
  // Fair frontier: reachable explored tiles bordering the shroud, never pathfinding through unexplored fog.
  const frontier: [number, PathNode][] = [];
  for (const [k, n] of paths) if (k !== start && !n.passOnly && !w.visitBy[k] && !w.heroAt[k] && nearFog(k)) frontier.push([k, n]);
  if (!frontier.length) return [];
  const out: { tile: number; step: number; value: number; why: string; score: number; passed: number; claim: number }[] = [];
  for (const o of far) {
    const gate = visitTile(w, o);
    const gz = Math.floor(gate / A), gy = Math.floor((gate % A) / N), gx = gate % N;
    const d = describe(l, o);
    // (A rival's town only at the odds any attack is started at, fight.ts ATTACK_BAR, and worth it at those odds.)
    const odds = d && o.owner >= 0 ? siegeChance(l, o) : 1;
    const value = d && odds >= ATTACK_BAR ? price(l.goals, d.gives) * odds : 0;
    // (One hero for a town: the gate is its claim for the turn, heroes.ts heroDay.)
    if (value <= 0 || l.claimed.has(gate)) continue;
    let edge = -1;
    let bestEst = Infinity;
    for (const [k, n] of frontier) {
      if (Math.floor(k / A) !== gz || !fogToward(k, gx, gy, gz)) continue;
      const rem = Math.max(Math.abs((k % N) - gx), Math.abs(Math.floor((k % A) / N) - gy)) * 150;
      const est = n.cost + rem;
      if (est < bestEst) [edge, bestEst] = [k, est];
    }
    const n = edge >= 0 ? paths.get(edge) : undefined;
    if (!n || l.claimed.has(edge) || (budget !== undefined && n.cost > budget)) continue;
    const { threat } = exposed(edge);
    if (threat > l.mine) continue;
    // (Where any other walk stops: a teleport's entrance, a landing, a boarding, a garrison of ours, the first guard,
    // and there the fight, at the guards' price: wayStops. A rival's garrison the routes go through is such a guard,
    // at its toll: PL_WAYSTOPS.)
    const way: number[] = [];
    for (let k = edge; k >= 0 && k !== start; k = paths.get(k)?.prev ?? -1) way.push(k);
    const garrisons = wayStopsOn(h.owner);
    const { step, toll } = wayStops(
      way,
      start,
      (k, next) => passStop(l, k, next),
      (k) => (w.guardedBy[k] ? s.objects[w.guardedBy[k] - 1] : w.visitable(s, k)?.type === Obj.MONSTER ? w.visitable(s, k) : garrisons ? rivalGarrisonAt(l, k) : undefined),
      (g) => (g.type === Obj.MONSTER ? guardValue(l, g) : garrisonToll(l, g)),
      seatOn(TOWARD_FIGHTS, h.owner, "TOWARDFIGHTS"),
    );
    if (step === start || step < 0 || value + toll <= 0) continue;
    const days = Math.max(bestEst, n.cost) / day + stop;
    const why = `walks toward town ${o.id}`;
    top?.push({ score: (value + toll) / days, line: `${why} v ${Math.round(value)}${toll ? ` guards ${Math.round(toll)}` : ""} days ${days.toFixed(1)} at ${edge}` });
    out.push({ tile: edge, step, value: value + toll, why, score: (value + toll) / days, passed: 0, claim: gate });
  }
  return out;
}
