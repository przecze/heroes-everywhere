// The map's special victory, when the computer plays for it too (aiWorth.ts aiGoal; a scenario's "applies to computer"):
// what a step does towards it, in gold. The town to capture, the monster or hero to beat, the artifact to find (or bring
// to its town) are the game, worth more than anything else the hero could do (GOAL_WORTH, as the classic engine's).
// What the victory asks the towns to save (resources to gather, a Quest Guard's price) is kept from them: aiWorth.ts
// goalSavings, around runTowns in index.ts.
import { GOAL_WORTH, aiGoal } from "../aiWorth.ts";
import { env } from "./mind.ts";
const GRAIL_GOAL = env("PL_GRAILGOAL") !== "0";
import { type AdvObject, type AdventureState, type Hero, Obj } from "../types.ts";

/** What reaching `o` (and beating `rival` there) does for the map's victory, for hero `h`. */
export function victoryOf(s: AdventureState, h: Hero, o?: AdvObject, rival?: Hero): number {
  const g = aiGoal(s);
  if (!g) return 0;
  let v = 0;
  if (rival && g.type === 5 && g.hero === rival.id) v += GOAL_WORTH;
  if (!o || o.removed) return v;
  if ((g.type === 6 || g.type === 7) && o.id === g.object && o.owner !== h.owner) v += GOAL_WORTH;
  // (Found: the whole goal; to be brought to a town, half, and the rest at the town with it.)
  if ((g.type === 0 || g.type === 10) && o.type === Obj.ARTIFACT && o.subid === g.artifact) v += g.type === 0 ? GOAL_WORTH : GOAL_WORTH / 2;
  if (g.type === 10 && o.id === g.object && g.artifact !== undefined && (h.equipped?.includes(g.artifact) || h.backpack?.includes(g.artifact))) v += GOAL_WORTH / 2;
  // (Build the Grail: every obelisk not seen yet is a share of the goal, the dig and the carry home the rest (grail.ts:
  // the Grail is dug once every obelisk is seen). Search for the Grail seed 1 at Hard, 2026-11-08: by day 90 the
  // players had seen 2-3 of the 11 obelisks, priced as any sight; nobody dug. PL_GRAILGOAL=0: off.)
  if (g.type === 4 && GRAIL_GOAL && o.type === 57 && !(s.players[h.owner].obelisks ?? []).includes(o.id)) v += GOAL_WORTH / (2 * Math.max(1, s.objects.filter((x) => x.type === 57).length));
  return v;
}
