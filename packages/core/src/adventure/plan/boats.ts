// The plan's boats: whether a route sails from a shipyard, and the boat ordered there (from heroes.ts, 2026-11-21).
import { BOAT_COST, BOAT_PRICE, cannotBuildBoat, isAirshipYard } from "../rules.ts";
import { isAirship, type PathNode } from "../movement.ts";
import { type AdventureState, type AdvObject, type Hero, Obj } from "../types.ts";
import { type World, visitTile } from "../world.ts";

import { B } from "../town.ts";
import { tradeFor } from "./economy.ts";
import { yardsChanged } from "./unlock.ts";
import { act, note } from "./mind.ts";
import { perGame } from "./memo.ts";
import type { Look } from "./graph.ts";

const tileOf = (w: World, h: { x: number; y: number; z: number }) => w.index(h.x, h.y, h.z);

/** Whether the route to a target takes a boat from a shipyard (unlock.ts routesOf `yards`: the water its boat is put on). */
export function sailsFromYard(l: Look, paths: Map<number, PathNode>, from: number, to: number): boolean {
  for (let k = to, guard = 0; k >= 0 && k !== from && guard < 100000; k = paths.get(k)?.prev ?? -1, guard++) if (l.yards!.has(k)) return true;
  return false;
}

/** A boat built at a shipyard of ours the hero can walk to (one at a time; 3000 gold in hand). */
export function orderBoat(s: AdventureState, w: World, player: number, h: Hero, paths: Map<number, PathNode>, at?: AdvObject): boolean {
  const boatDay = perGame(w, "boatDay", () => new Map<number, number>());
  if (boatDay.get(player) === s.day) return false;
  if (!at && s.players[player].resources[6] < 3000) return false;
  if (!at && [...paths.keys()].some((i) => { const o = w.visitable(s, i); return o?.type === 8 && !o.removed && o.carriedBy === undefined && !isAirship(o); })) return false;
  const yard = at ?? s.objects.find((o) => !o.removed && o.owner === player && ((o.type === Obj.SHIPYARD && !isAirshipYard(o)) || o.town?.built.includes(B.SHIPYARD)) && !cannotBuildBoat(s, w, o, player) && (paths.has(visitTile(w, o)) || visitTile(w, o) === tileOf(w, h)));
  if (!yard) return false;
  const why = cannotBuildBoat(s, w, yard, player);
  if (why !== null && why !== BOAT_PRICE) return false;
  // (On its way across the sea: the wood a boat takes bought at the market when the purse has only the gold.)
  if (at && why === BOAT_PRICE) tradeFor(s, w, player, BOAT_COST);
  if (s.players[player].resources[6] < (at ? 1000 : 3000)) return false;
  if (cannotBuildBoat(s, w, yard, player) !== null || !act(s, w, player, { type: "buildBoat", object: yard.id })) return false;
  boatDay.set(player, s.day);
  yardsChanged(w);
  note(s, player, `${h.name}: a boat built at ${yard.name ?? yard.id}`);
  return true;
}
