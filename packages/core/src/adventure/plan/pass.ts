// The stops a hero's route runs on past: the walk goes onto the stop and on from there with the next step.
import { garrisonPass } from "../movement.ts";
import { allied } from "../rules.ts";
import { type AdventureState, type Hero, Obj } from "../types.ts";
import type { World } from "../world.ts";
import { env, seatOn } from "./mind.ts";

/** PL_MINEPASS=0: a route ends at a mine of ours as at any building (as before 2026-11-26). */
const MINE_PASS = env("PL_MINEPASS") !== "0";

/**
 * A garrison of ours or an open gate (movement.ts garrisonPass), or a mine of ours: stepping onto its entrance does
 * nothing, and the ground behind it is reached from there. Where a mine stands in a pass (2026-11-20
 * 07:22, a Sawmill of his: "passing through the passage requires stopping at sawmill here, can ai even pathfind
 * through here") the routes ended on it: once flagged it was no target, and what lay behind was off the route map.
 */
export function stopPass(w: World, s: AdventureState, h: Hero, i: number): boolean {
  if (garrisonPass(w, s, h, i)) return true;
  if (!seatOn(MINE_PASS, h.owner, "MINEPASS")) return false;
  const o = w.visitBy[i] ? s.objects[w.visitBy[i] - 1] : undefined;
  return !!o && !o.removed && o.type === Obj.MINE && o.owner === h.owner && !w.guardedBy[i] && !w.heroAt[i];
}

/** PL_SEARCHMEETS=1: a search for a rival may end on a rival hero's tile (as before 2026-11-26). */
const SEARCH_MEETS = env("PL_SEARCHMEETS") === "1";
/**
 * Is a rival's hero standing on tile `i`? A search of ours does not end there: stepping onto it is a battle, and that
 * one is priced as a battle (heroes.ts "attacks"), at its chance and under the attack bar. Carpe Diem, 2026-11-26:
 * Tan's main army of 13,000 "found rival 1" on the tile Blue's main hero stood on, a fight nobody had judged, and was
 * lost there.
 */
export function searchMeets(w: World, s: AdventureState, player: number, i: number): boolean {
  const e = w.heroAt[i] ? s.heroes[w.heroAt[i] - 1] : undefined;
  return !!e && !e.removed && e.owner !== player && !allied(s, e.owner, player) && seatOn(!SEARCH_MEETS, player, "SEARCHMEETS");
}
