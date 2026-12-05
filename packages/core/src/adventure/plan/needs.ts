// What the army is worth, from the map (the goal graph's "an army needs dwellings, gold and the week's growth; a level
// needs experience, which needs fights the army can win"). Each morning the main hero's guards in reach that it can't
// beat now are played again with half as much army again: the prizes of those that would then fall (their experience
// and what they open) over that extra army are what a point of army is worth today. The towns' plan weighs the
// dwellings' growth and the troops by it (economy.ts kingdomValue), so a kingdom whose main hero is held up by guards
// buys and grows its army before its halls, and one with nothing left to beat builds (the owner's Sands of Blood: 92 Master
// Gremlins on day 7 and 28k of army by day 14, the AI's Capitol on day 9 and half that army).
import { findPaths } from "../movement.ts";
import { type AdventureState, type Hero, Obj } from "../types.ts";
import { type World, visitTile } from "../world.ts";
import { army } from "../aiThreat.ts";
import { expected, goalsFor } from "./graph.ts";
import { monsterOutcomes } from "./fight.ts";
import { guardTiles, opens } from "./unlock.ts";
import { type Mind, env, note } from "./mind.ts";

/** How much more army the guards are played with. */
const MORE = Number(env("FR_NEEDMORE") ?? 0.5);
/** The furthest a guard counts, in days of the main hero's walk. */
const DAYS = Number(env("FR_NEEDDAYS") ?? 3);
/** The most a point of army may be worth (gold), and the least (the fixed price). */
const CAP = Number(env("FR_NEEDCAP") ?? 3);

const scaled = (h: Hero, k: number): Hero => ({ ...h, army: h.army.map((x) => (x ? { ...x, count: Math.ceil(x.count * k) } : x)) });

/** The gold a point of the main army's worth (aiValue) is worth today, from the guards it would open; undefined if none. */
export function armyPrice(s: AdventureState, w: World, player: number, main: Hero | undefined, mind: Mind): number | undefined {
  if (!main || main.garrison !== undefined) return undefined;
  const mine = army(w, main.army);
  if (mine <= 0) return undefined;
  const day = Math.max(1, main.maxMovement);
  const h = { ...main, movement: day };
  // Where the main hero can go past the guards it beats now, and past every guard (what lies behind the rest).
  const wins = new Map<number, boolean>();
  const beats = (i: number) => {
    const g = w.guardedBy[i] ? s.objects[w.guardedBy[i] - 1] : undefined;
    if (!g || g.type !== Obj.MONSTER) return false;
    if (!wins.has(g.id)) wins.set(g.id, monsterOutcomes(s, w, h, g).every((o) => o.win));
    return wins.get(g.id)!;
  };
  const routes = findPaths(w, s, h, false, beats, true);
  const anyGuard = (i: number) => !!w.guardedBy[i];
  const reach = findPaths(w, s, h, false, anyGuard, true, (_i, cost) => cost > DAYS * day);
  mind.armyExtra = MORE * mine;
  const more = scaled(h, 1 + MORE);
  let prize = 0;
  const seen = new Set<number>();
  const lines: string[] = [];
  for (const [i, n] of reach) {
    if (n.cost > DAYS * day) continue;
    const g = w.guardedBy[i] ? s.objects[w.guardedBy[i] - 1] : w.visitable(s, i)?.type === Obj.MONSTER ? w.visitable(s, i) : undefined;
    if (!g || g.type !== Obj.MONSTER || seen.has(g.id)) continue;
    seen.add(g.id);
    if (beats(visitTile(w, g))) continue;
    const outs = monsterOutcomes(s, w, more, g);
    if (!outs.every((o) => o.win)) continue;
    const behind = opens(s, w, h, routes, beats, () => guardTiles(w, g), `need${g.id}`);
    const v = expected({ ...goalsFor(true, []), sight: 0 }, outs, behind, 0) / (1 + n.cost / day);
    if (v <= 0) continue;
    prize += v;
    if (env("FR_DEBUG")) lines.push(`${w.creatures[g.subid]?.name} x${g.amount} ${Math.round(v)}`);
  }
  if (!prize) return undefined;
  const price = Math.min(CAP, prize / (MORE * mine));
  note(s, player, `army worth ${price.toFixed(2)} a point: ${Math.round(prize)} of guards fall with ${Math.round(MORE * mine)} more${lines.length ? ` (${lines.join(", ")})` : ""}`);
  mind.armyPrice = price;
  return price;
}
