// The Grail in the plan engine, by the classic computer's rules (ai.ts): once every obelisk is seen, a hero walks to the
// spot, waits there for a whole day's movement and digs; the hero carrying it goes to a town of ours, where the monument
// is built as it arrives. Priced as what the monument brings, its 5,000 gold a day (graph.ts `daily`, a mine's way).
// (Before 2026-11-06 the plan engine never dug: core/test/aiGrail.test.ts, once the plan engine became the default.)
import { type AdventureEvent, GRAIL_ARTIFACT, cannotDig } from "../rules.ts";
import type { AdvObject, Hero } from "../types.ts";
import { B } from "../town.ts";
import { atKnownGrail, grailHome, knownGrail } from "../ai.ts";
import type { Gives, Look } from "./graph.ts";
import { act, env } from "./mind.ts";
import { GOAL_WORTH, aiGoal } from "../aiWorth.ts";
import type { AdventureState } from "../types.ts";
import type { World } from "../world.ts";

/** What the monument brings: a day's gold, counted as a mine's. */
const MONUMENT: Gives = { daily: [0, 0, 0, 0, 0, 0, 5000] };

const carries = (h: Hero) => [...(h.equipped ?? []), ...(h.backpack ?? [])].includes(GRAIL_ARTIFACT);

/**
 * The hero's Grail errands before its walk: the step out and back into a town of ours with it (the monument is built on
 * arrival), the dig on its tile. `stay`: the hero stands on the Grail's tile and spends its day there (dug, or waiting
 * for tomorrow's whole day).
 */
export function grailDay(s: AdventureState, w: World, player: number, h: Hero): { events: AdventureEvent[]; stay: boolean } {
  const events = grailHome(s, w, player, h);
  if (!atKnownGrail(s, w, h)) return { events, stay: false };
  if (!cannotDig(s, w, h)) events.push(...(act(s, w, player, { type: "dig", hero: h.id }) ?? []));
  return { events, stay: true };
}

/** Whether the hero's walk ends here today: on the Grail's tile, to dig it tomorrow. */
export const waitsAtGrail = (s: AdventureState, w: World, h: Hero) => atKnownGrail(s, w, h);

/** The known Grail's tile as a target (open ground in bestTarget), or undefined. */
export function grailSpot(l: Look, i: number): Gives | undefined {
  return i === knownGrail(l.s, l.w, l.h.owner) && !l.w.heroAt[i] ? goal(l.s, MONUMENT, 2) : undefined;
}

/** A town of ours the hero carries the Grail to: the monument built there. */
export function grailTown(h: Hero, o: AdvObject): Gives | undefined {
  const t = o.town;
  return t && o.owner === h.owner && carries(h) && !t.built.includes(B.GRAIL) && !t.forbidden?.includes(B.GRAIL) ? MONUMENT : undefined;
}

/** On a map won by building the Grail, the dig (and the carry home) a share of the goal itself (victory.ts). */
function goal(s: AdventureState, g: Gives, share: number): Gives {
  return aiGoal(s)?.type === 4 && env("PL_GRAILGOAL") !== "0" ? { ...g, worth: (g.worth ?? 0) + GOAL_WORTH / share } : g;
}
