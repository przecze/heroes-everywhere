// The rival army the war is decided against: what the main army's size is worth against it.
import type { AdventureState, ArmySlot, Hero } from "../types.ts";
import type { World } from "../world.ts";
import { armyGold } from "./fight.ts";
import { power } from "../aiThreat.ts";
import { beatsDelta, winOf } from "../kingdom/win.ts";
import { env } from "./mind.ts";
import { perGame } from "./memo.ts";
import { allied } from "../rules.ts";

/**
 * PL_FIELDARMY=0: off. On: troops joining the main army are priced not against the
 * campaign's towns alone but also against the strongest rival army in the field that we know of. Recorded games (sim-data
 * jobs/RP58): with a rival's strongest army beaten the rival is out within a week 89% of the time; a town of its taken
 * while that army lives ends it 31% of the time, and half of those cost the leader a town. Yet nothing priced the main
 * army's size against that army: Shadow Valleys seed 4 at Hard, day 99 (2026-11-14), Red held 328,000 in seven piles,
 * the main army 110,000 of it, a day from Tan's one army of 149,000, and no pile moved to the main army; seed 2, days
 * 98-101, Red's main army of 101,000 left 41,000 in three towns it took, stood at 35,000 before Orange's army of
 * 88,000, held a town for a week and fetched the troops back before it beat that army on day 110.
 * Paired games, Shadow Valleys seeds 1-8 from day 29 (sim-data jobs/RP68, RP69). All three uses on: 5 games ended
 * against 5, each 6 to 29 days later. The cost of leaving troops in a town alone: 4 against 5, and the leader's
 * garrisons grew (48% of its army against 33% on day 60): off, not understood. Helpers bringing troops alone: 6
 * against 5 at the same median day, main heroes lost 11 against 20, the leader's main army 46% of its army on day 90
 * against 33%, its garrisons 24% against 33%: on.
 */
const FIELD = env("PL_FIELDARMY") !== "0";
/** Its three uses: helpers bringing troops (on; PL_FIELDBRING=0 off), the main hero going to meet a pile and troops left in a town (off; PL_FIELDFETCH=1, PL_FIELDLEAVE=1). */
export const [FIELD_BRING, FIELD_FETCH, FIELD_LEAVE] = [env("PL_FIELDBRING") !== "0", env("PL_FIELDFETCH") === "1", env("PL_FIELDLEAVE") === "1"];

export interface Field {
  foe: Hero;
  /** What beating it is worth (kingdom/win.ts beatsDelta: its army off the board, and the towns of ours it would take). */
  worth: number;
  /** The chance `h` beats it. */
  oddsWith(h: Hero): number;
}

/** The strongest army a rival leads in the field, as far as we see them (none: no rival hero known, or PL_FIELDARMY=0). */
export function fieldOf(s: AdventureState, w: World, player: number): Field | undefined {
  if (!FIELD) return undefined;
  const by = perGame(w, "field", () => new Map<number, { key: string; field: Field | undefined }>());
  let sig = 0;
  for (const e of s.heroes) {
    if (e.removed || e.owner < 0 || e.owner === player || allied(s, e.owner, player) || !s.players[e.owner]?.alive || e.garrison !== undefined) continue;
    sig += (e.id + 1) * 31 + e.army.reduce((a, x) => a + (x?.count ?? 0), 0);
  }
  const key = `${s.day}:${sig}`;
  const known = by.get(player);
  if (known?.key === key) return known.field;
  let foe: Hero | undefined;
  for (const e of s.heroes) {
    if (e.removed || e.owner < 0 || e.owner === player || allied(s, e.owner, player) || !s.players[e.owner]?.alive || e.garrison !== undefined || w.index(e.x, e.y, e.z) < 0) continue;
    if (!foe || armyGold(w, e.army) > armyGold(w, foe.army)) foe = e;
  }
  let field: Field | undefined;
  if (foe && armyGold(w, foe.army) > 0) {
    const e = foe;
    const worth = Math.max(0, winOf(s, w, player).value(beatsDelta(s, w, player, e)));
    const theirs = power(w, e);
    const oddsWith = (h: Hero) => Math.min(1, Math.max(0, power(w, h) / theirs - 0.5));
    if (worth > 0) field = { foe: e, worth, oddsWith };
  }
  by.set(player, { key, field });
  return field;
}

/** What `army` instead of its own changes for hero `main` against that army: the odds it adds or takes, by what beating it is worth. */
export function fieldGain(s: AdventureState, w: World, player: number, main: Hero, army: (ArmySlot | null)[]): number {
  const f = fieldOf(s, w, player);
  if (!f) return 0;
  const now = f.oddsWith(main);
  const then = f.oddsWith({ ...main, army });
  return (then - now) * f.worth;
}
