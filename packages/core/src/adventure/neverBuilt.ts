// Which buildings a town will never build as things stand (the hall greys them) against those waiting on time, gold
// or other buildings (red): the owner's notes 2026-11-07.
import type { Requirement } from "../townData.ts";
import { type AdvObject, type AdventureState } from "./types.ts";
import type { World } from "./world.ts";
import { FORBIDDEN_HERE, NOT_IN_TOWN, NO_SEA, cannotBuild } from "./town.ts";
import { townInfo } from "./buildings.ts";

/** cannotBuild's reasons that no turn, gold or other building in this town will change. */
const NEVER = new Set([NOT_IN_TOWN, "Appears with its hall.", FORBIDDEN_HERE, "Comes with the horde building and the upgraded dwelling.", "Built only by bringing the Grail to the town.", "Not a building: the shipyard builds boats.", NO_SEA, "You already have a Capitol."]);

/**
 * Why a building will never be built in this town as things stand (the map forbids it or a building it needs, no sea
 * for the shipyard it needs, a Capitol elsewhere...), or null when only time, gold or other buildings stand in the way.
 * The hall greys the first kind and reds the second (2026-11-07: "town too far from shore: shipyard should
 * be grey, not red"; "inherent limitations always grey").
 */
export function neverBuilt(s: AdventureState, w: World, o: AdvObject, id: number, seen = new Set<number>()): string | null {
  const why = cannotBuild(s, w, o, id);
  if (why === null || why === "Already built.") return null;
  if (NEVER.has(why)) return why;
  if (seen.has(id)) return null;
  seen.add(id);
  const b = townInfo(o)?.buildings[id];
  const built = new Set(o.town?.built ?? []);
  let blocker: string | null = null;
  // Each building it still needs: possible unless it can never be built itself (of "any" alternatives, all of them).
  const possible = (req: Requirement | null): boolean => {
    if (req === null) return true;
    if (typeof req === "number") {
      if (built.has(req)) return true;
      const no = neverBuilt(s, w, o, req, seen);
      if (no) blocker ??= no;
      return !no;
    }
    const [op, ...rest] = req;
    if (op === "any") return rest.some(possible);
    if (op === "none") return true;
    return rest.every(possible);
  };
  const ok = (b?.upgrades === null || b?.upgrades === undefined || possible(b.upgrades)) && possible(b?.requires ?? null);
  return ok ? null : blocker;
}
