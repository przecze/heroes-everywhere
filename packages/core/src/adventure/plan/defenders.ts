// Who holds a rival's town when our army gets there: a hero in its garrison or at its gate, else the strongest of its
// owner's heroes that can walk home first. A siege priced against the garrison alone walked our army past the rival's
// field army for its town (the owner's Brave New World, 2026-10-31, days 20-21: Teal's main army, even with his, set out for
// his town three days off at odds 1.00; his army, five tiles from Teal's way, struck first and beat it).
import { heroesOf } from "../rules.ts";
import type { AdventureState, AdvObject, Hero } from "../types.ts";
import { type World, visitTile } from "../world.ts";
import { power } from "../aiThreat.ts";
import { seatOn } from "./mind.ts";

/** PL_HOMEFIRST=0: a rival army counted home if it reaches the town in as many turns as ours takes, our first day too (as until 2026-11-25). */
const HOME_FIRST = globalThis.process?.env?.PL_HOMEFIRST !== "0";
const GATE_KEEPER = globalThis.process?.env?.PL_GATEKEEPER !== "0";
/** A day's walk in tiles for a hero (a tile 100 movement points, straight). */
const reach = (h: Hero, days: number) => (days * Math.max(100, h.maxMovement)) / 100;

/**
 * The day (1 = today) a hero gets to a tile `cost` movement points away: today while its movement left covers it, then a
 * full day's walk a day.
 */
export function arrivalDay(h: Hero, cost: number): number {
  if (cost <= h.movement) return 1;
  return 1 + Math.ceil((cost - h.movement) / Math.max(1, h.maxMovement));
}

/**
 * The rival hero that defends town `o` against an army arriving on day `days` (1 = today, arrivalDay), or undefined:
 * the garrison alone. The rival walks home in the turns it has before ours arrive: none for an army at the gate today
 * (it moves after us), `days - 1` for one that gets there later. (2026-11-20T12-18-28, Strife in the Woods
 * day 33: Teal's Astral, 40,000, stood two tiles from his empty Cove town and walked on to mines; his Lord Haart,
 * twelve tiles off, was counted home in the town though Astral would have been through its gate first. A rival army
 * that comes back for the town later is the danger of holding it, danger.ts, not a defender of the siege.)
 */
export function homeDefender(s: AdventureState, w: World, o: AdvObject, days: number, by?: number): Hero | undefined {
  if (o.owner < 0) return undefined;
  // (A hero in the gate stands on the town's entrance, two tiles from the town's own corner: looked for at that corner,
  // it was never found, and since arrivalDay gave a siege today no walk home at all (11-25), a town with its owner's
  // main army in the gate read as held by its garrison alone. tools/ai/bench, 16 maps x 4 runs, 2026-11-26: of 68
  // sieges begun at a foreseen 0.97 and over, 33 were won; Strife in the Woods day 13, Teal's 31,000 attacked a town
  // "at 1.00" with a rival's 25,000 in its gate and its hero in the garrison, and lost all of it in two battles.
  // PL_GATEKEEPER=0: as before; `by`: the seat asking, for the per-seat switch.)
  const gate = (by === undefined ? GATE_KEEPER : seatOn(GATE_KEEPER, by, "GATEKEEPER")) ? visitTile(w, o) : -1;
  const at = heroesOf(s, o.owner).filter((e) => e.garrison === o.id || (e.x === o.x && e.y === o.y && e.z === o.z) || (gate >= 0 && e.garrison === undefined && w.index(e.x, e.y, e.z) === gate));
  const home = at.length ? at : heroesOf(s, o.owner).filter((e) => e.garrison === undefined && e.z === o.z && Math.max(Math.abs(e.x - o.x), Math.abs(e.y - o.y)) <= reach(e, HOME_FIRST ? days - 1 : Math.max(1, days)));
  return home.sort((a, b) => power(w, b) - power(w, a))[0];
}
