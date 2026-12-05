// A helper standing where the main hero's routes need to go steps out of its way before the main hero moves.
import type { AdventureState, Hero } from "../types.ts";
import type { World } from "../world.ts";
import { mapHeroesOf } from "../rules.ts";
import { findPaths } from "../movement.ts";
import { act, env, note } from "./mind.ts";

/** FR_ASIDE=0: helpers never step out of the main hero's way (off until 2026-11-06: Darwin's Prize, seed 2, a helper of 600 stood in the garrison's one exit tile for fifty days while the main army of 127,000 "met" it every morning, a siege at odds 1.00 two days off). */
const ASIDE = env("FR_ASIDE") !== "0";
/**
 * The main hero's reach as its routes have it: on through monoliths and gates (findPaths `beyond`), not only the walk
 * up to the first one. FR_ASIDEFAR=0: the walk alone. The owner's Province seat, seed 1, 2026-11-12, days 29-35: a helper
 * with the week's troops stood in the one-tile pass behind the monolith home, the main army's routes ended at the
 * monolith every other day, and it turned back for a chest each time with 25,000 of troops waiting two days off.
 */
const FAR = env("FR_ASIDEFAR") !== "0";
const reach = (s: AdventureState, w: World, main: Hero) => findPaths(w, s, main, false, undefined, FAR).size;
const tileOf = (w: World, h: { x: number; y: number; z: number }) => w.index(h.x, h.y, h.z);

export function stepAside(s: AdventureState, w: World, player: number, main: Hero | undefined) {
  if (!main || main.garrison !== undefined || !ASIDE) return;
  for (const h of mapHeroesOf(s, player)) {
    if (h.id === main.id || h.garrison !== undefined || !h.movement) continue;
    const base = reach(s, w, main);
    const open = reachWithout(s, w, main, h, -1);
    if (open <= base) continue;
    const paths = findPaths(w, s, h);
    const free: [number, number][] = [];
    for (const [i, node] of paths) {
      if (node.passOnly || node.cost <= 0 || node.cost > h.movement) continue;
      if (w.teleportTo[i] || w.visitBy[i] || w.heroAt[i] || w.guardedBy[i]) continue;
      free.push([i, node.cost]);
    }
    free.sort((a, b) => a[1] - b[1]);
    const to = free.find(([i]) => reachWithout(s, w, main, h, i) >= open)?.[0];
    if (env("FR_DEBUG")) note(s, player, `${h.name} blocks ${main.name}: reach ${base} -> ${open}, ${free.length} tiles, aside ${to ?? "none"}`);
    if (to === undefined) continue;
    act(s, w, player, { type: "move", hero: h.id, to });
  }
}
function reachWithout(s: AdventureState, w: World, main: Hero, h: Hero, to: number): number {
  const at = tileOf(w, h);
  const mark = w.heroAt[at];
  const was = to >= 0 ? w.heroAt[to] : 0;
  w.heroAt[at] = 0;
  if (to >= 0) w.heroAt[to] = h.id + 1;
  try {
    return reach(s, w, main);
  } finally {
    if (to >= 0) w.heroAt[to] = was;
    w.heroAt[at] = mark;
  }
}
