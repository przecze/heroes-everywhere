// What a hero owes the town it stands in: the gate left free, the troops that hold it (from heroes.ts, 2026-11-21).
import { mapHeroesOf } from "../rules.ts";
import { swapGarrisonRefusal } from "../town.ts";
import type { AdventureState, AdvObject, ArmySlot, Hero } from "../types.ts";
import { type World, visitTile } from "../world.ts";
import { power } from "../aiThreat.ts";
import { armyGold } from "./fight.ts";
import { dangerOf, wallsOf } from "./danger.ts";
import { act, env, note, seatOn } from "./mind.ts";
import { leaveGarrison } from "./garrison.ts";
import { townCalls } from "./hold.ts";
import { RACE, UP_RACE, raceOf } from "./race.ts";

const tileOf = (w: World, h: { x: number; y: number; z: number }) => w.index(h.x, h.y, h.z);

/**
 * Before the heroes move: one of ours other than the main hero standing at the gate of a town of ours a rival can reach
 * tomorrow goes up into the garrison (its place free), behind the walls, and leaves the gate to the main hero. Strategy
 * case vs-human-hold-together, 2026-11-04: a helper of 126 stood in the capital's gate, the main hero of 11,000 found
 * the town no target (a hero of ours stood there) and all three walked off; the town fell. Or a town the race lists a
 * rival for: the table counts a hero up in the garrison, not one at the gate (loop 24), so a helper at the gate read as
 * a bare town and called the main army home every other day (Chasing a Dream seed 1, days 46-54, 2026-11-07).
 */
export function makeWay(s: AdventureState, w: World, player: number, main: Hero | undefined) {
  const d = dangerOf(s, w, player);
  for (const h of mapHeroesOf(s, player)) {
    if (h.id === main?.id || h.garrison !== undefined) continue;
    const here = w.visitBy[tileOf(w, h)] ? s.objects[w.visitBy[tileOf(w, h)] - 1] : undefined;
    if (!here?.town || here.owner !== player || !((d.one.get(tileOf(w, h)) ?? 0) || (RACE && UP_RACE && raceOf(s, w, player).at.get(here.id)?.length))) continue;
    if (s.heroes.some((x) => !x.removed && x.garrison === here.id)) continue;
    // (Not asked where the game would refuse: the garrison's troops and the hero's are more kinds than one army holds.
    // The hero stays in the gate and defends with the strongest of both, combat.ts mergeGarrisonOnSiege.)
    if (swapGarrisonRefusal(s, w, here) !== undefined) continue;
    act(s, w, player, { type: "swapGarrison", town: here.id });
    if (h.garrison === here.id) note(s, player, `${h.name} goes up into town ${here.id}'s garrison`);
  }
}

/** PL_COMEDOWN=0: a hero that went up into a garrison stays there for good (as before 2026-11-26). */
const COME_DOWN = env("PL_COMEDOWN") !== "0";

/**
 * makeWay's other half: a hero of ours up in a garrison comes down to the gate once what sent it up has passed: no
 * rival reaches the gate by tomorrow, the race lists none for the town, and those it lists as held off the town's
 * troops hold off without the hero. The troops stay: all of its army but one creature (a hero keeps one; the fastest,
 * as a player picks for a hero that gathers) goes into the garrison, and what a hero takes out of a town is then the
 * arriving hero's rule (arrive.ts: a courier's spare part), whoever the troops came from. Returns who came down where.
 * Nothing brought one down before: 16 maps, 28 days, 2026-11-26 (tools/ai/bench): 41 helpers went up, 21 of them never
 * acted again; a kingdom's second hero was a garrison's commander from its second week, the town's recruits joined it
 * (garrison.ts townTroops), and the morning's hire saw one hero on the map and bought another.
 */
export function comeDown(s: AdventureState, w: World, player: number): [Hero, AdvObject][] {
  const down: [Hero, AdvObject][] = [];
  if (!seatOn(COME_DOWN, player, "COMEDOWN")) return down;
  const value = (x: ArmySlot | null, n = x?.count ?? 0) => (x ? n * (w.creatures[x.creature]?.aiValue ?? 0) : 0);
  for (const h of s.heroes) {
    if (h.removed || h.owner !== player || h.garrison === undefined) continue;
    const o = s.objects[h.garrison];
    if (!o?.town || o.removed || o.owner !== player) continue;
    const gate = visitTile(w, o);
    if (w.heroAt[gate] || mapHeroesOf(s, player).length >= 8 || (dangerOf(s, w, player).one.get(gate) ?? 0)) continue;
    const stacks = h.army.map((x, slot) => ({ x, slot })).filter((e): e is { x: ArmySlot; slot: number } => !!e.x && e.x.count > 0);
    const keep = stacks.reduce<(typeof stacks)[number] | undefined>((a, e) => (!a || (w.creatures[e.x.creature]?.speed ?? 0) > (w.creatures[a.x.creature]?.speed ?? 0) ? e : a), undefined);
    if (!keep) continue;
    if (RACE && UP_RACE) {
      const race = raceOf(s, w, player);
      const alone = (stacks.reduce((a, e) => a + value(e.x), 0) - value(keep.x, 1)) * wallsOf(o);
      if (race.at.get(o.id)?.length || (race.held.get(o.id) ?? []).some((t) => power(w, t.hero) > alone)) continue;
    }
    if (!act(s, w, player, { type: "swapGarrison", town: o.id }) || h.garrison !== undefined) continue;
    for (const { x, slot } of stacks) {
      const count = slot === keep.slot ? x.count - 1 : x.count;
      const row = o.town.garrison;
      let to = row.findIndex((y) => y?.creature === x.creature);
      if (to < 0) to = row.findIndex((y) => !y || y.count === 0);
      if (count > 0 && to >= 0) act(s, w, player, { type: "moveStack", town: o.id, from: { who: "hero", slot }, to: { who: "garrison", slot: to }, count: count < x.count ? count : undefined });
    }
    note(s, player, `${h.name} comes down from town ${o.id}'s garrison (${Math.round(armyGold(w, o.town.garrison))} stays in it)`);
    down.push([h, o]);
  }
  return down;
}

/**
 * The main hero in a town of ours: troops left in the garrison to hold it (garrison.ts), unless that takes most of its
 * army and the town calls the hero itself to hold it: the hero and its army together hold, its troops alone don't. Strategy case
 * vs-human-stand-behind-walls, 2026-11-04: the main hero left all but 445 of its 12,000 in the garrison against a human
 * army of 13,400 (walls counted, they held on paper) and walked off; the garrison, with no hero's skills, lost.
 */
export function settleTown(s: AdventureState, w: World, player: number, h: Hero, o: AdvObject) {
  // (Most of the army, rather than half of it, stays with the hero: the hero holds the town itself. A part that holds
  // goes to the garrison: Strategy case vs-human-retake-town, the hero held its capital all day against a scout of 1,400
  // instead of leaving a few troops and retaking its second town.)
  if (leaveGarrison(s, w, player, h, o, true) > 0.5 * armyGold(w, h.army) && townCalls(s, w, player, h).has(o.id)) return;
  leaveGarrison(s, w, player, h, o);
}
