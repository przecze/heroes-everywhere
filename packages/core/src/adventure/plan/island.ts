// A kingdom on an island: nothing left to walk to, and its own town may build the Shipyard that is the way off.
import { findPaths, isAirship } from "../movement.ts";
import { allied, isAirshipYard, mapHeroesOf } from "../rules.ts";
import { type AdventureState, Obj } from "../types.ts";
import { type World, visitTile } from "../world.ts";
import { env, knows } from "./mind.ts";

/** PL_ISLAND=0: a Shipyard only by what the known sea opens (economy.ts shipyardPays, as until 2026-11-22). */
const ISLAND = env("PL_ISLAND") !== "0";

/**
 * Whether the player's heroes have walked their land out: on foot, every guard taken as passable, they reach no town
 * of another's, no boat, no shipyard, no portal with an exit they haven't seen, and no ground beside the unexplored.
 * What a player then knows: the way on is the sea. The Shipyard's own measure (unlock.ts `sails`: what the known sea
 * opens) can't say so, for the sea around an island is black: Thousand Islands, Orange, census of 2026-11-22: "a
 * Shipyard at 188: the sea opens 1655, costs 5600" every day of the game, one town and 0 of the map's 12 others on
 * its route map; so on Help! (Pink), Ice Assault (Tan), Thousand Islands Allied (Tan) and The Mandate of Heaven.
 */
export function walledIn(s: AdventureState, w: World, player: number): boolean {
  if (!ISLAND) return false;
  // (Not for a hero the map keeps on patrol: a boat would take it nowhere. [HotA] Help!, Pink's Sandro, radius 0.)
  const all = mapHeroesOf(s, player);
  const heroes = all.filter((h) => h.boat === undefined && !h.patrol);
  if (!heroes.length || all.some((h) => h.boat !== undefined)) return false;
  const N = w.size;
  const A = N * N;
  for (const h of heroes) {
    const paths = findPaths(w, s, { ...h, movement: h.maxMovement }, false, () => true, true);
    for (const i of paths.keys()) {
      const o = w.visitable(s, i);
      if (o && !o.removed) {
        if (o.town && o.owner !== player && !(o.owner >= 0 && allied(s, o.owner, player))) return false;
        if (o.type === Obj.SHIPYARD && !isAirshipYard(o)) return false;
        if (o.type === 8 && !isAirship(o) && o.carriedBy === undefined) return false;
        if (o.type === 43 || o.type === 45 || o.type === 103) {
          if (w.teleportTo[i] <= 0 && !w.teleportMany.get(i)?.length) return false;
          if (s.objects.some((e) => e !== o && !e.removed && e.type === (o.type === 43 ? 44 : o.type) && e.subid === o.subid && !knows(s, player, visitTile(w, e)))) return false;
        }
      }
      const x = i % N;
      const y = Math.floor((i % A) / N);
      const z = Math.floor(i / A);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const k = w.index(x + dx, y + dy, z);
          if (k >= 0 && !knows(s, player, k)) return false;
        }
    }
  }
  return true;
}
