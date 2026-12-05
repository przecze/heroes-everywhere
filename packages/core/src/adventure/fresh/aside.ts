// A helper standing where the main hero's routes need to go steps out of its way before the main hero moves.
import type { AdventureState, Hero } from "../types.ts";
import type { World } from "../world.ts";
import { mapHeroesOf } from "../rules.ts";
import { findPaths } from "../movement.ts";
import { act, env, note } from "./mind.ts";

const ASIDE = env("FR_ASIDE") === "1";
const tileOf = (w: World, h: { x: number; y: number; z: number }) => w.index(h.x, h.y, h.z);

export function stepAside(s: AdventureState, w: World, player: number, main: Hero | undefined) {
  if (!main || main.garrison !== undefined || !ASIDE) return;
  for (const h of mapHeroesOf(s, player)) {
    if (h.id === main.id || h.garrison !== undefined || !h.movement) continue;
    const base = findPaths(w, s, main).size;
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
    return findPaths(w, s, main).size;
  } finally {
    if (to >= 0) w.heroAt[to] = was;
    w.heroAt[at] = mark;
  }
}
