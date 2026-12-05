// The shroud in a hero's walk (moved out of heroes.ts, 2026-11-06): what a tile shows of it, and where a walk into it
// stops so as not to go blind.
import type { AdventureState, Hero } from "../types.ts";
import type { PathNode } from "../movement.ts";
import { Terrain, type World, heroSight } from "../world.ts";
import { env, knows } from "./mind.ts";

/** Water or rock: no town stands there (the black land's price counts land alone, unlock.ts hiddenTowns). */
export const isBarren = (w: World, i: number) => w.map.tiles[i]?.terrain === Terrain.WATER || w.map.tiles[i]?.terrain === Terrain.ROCK;

/** Unexplored tiles the hero's sight uncovers from a tile (the disc world.ts reveal draws, not the square around it:
 * the square's corners stay dark after the visit, and 24 of them paid an explorer to come back to the same tile every day). */
export function fogAt(s: AdventureState, w: World, h: Hero, i: number, land = false): number {
  const x = i % w.size, y = Math.floor(i / w.size) % w.size, z = Math.floor(i / (w.size * w.size)), r = heroSight(h);
  let n = 0;
  for (let dy = -r; dy <= r; dy++)
    for (let dx = -r; dx <= r; dx++) {
      const j = dx * dx + dy * dy <= r * r + r ? w.index(x + dx, y + dy, z) : -1;
      if (j >= 0 && !knows(s, h.owner, j) && !(land && isBarren(w, j))) n++;
    }
  return n;
}

/** PL_FOGSTEP=0: a walk into the shroud goes all the way (as before 2026-11-06). */
export const FOG_STEP = env("PL_FOGSTEP") !== "0";

/** Where a walk to `step` stops so as not to go blind: the last seen tile before the first unseen one (one tile in at least). */
export function sightStop(s: AdventureState, w: World, paths: Map<number, PathNode>, start: number, step: number, player: number): number {
  const path: number[] = [];
  for (let k = step; k >= 0 && k !== start; k = paths.get(k)?.prev ?? -1) path.unshift(k);
  // (A tile next to the shroud is as blind: a monster just inside guards it. Seed 21's Automatons stood one tile in.)
  const blind = (k: number) => {
    const n = w.size;
    const [x, y, z] = [k % n, Math.floor(k / n) % n, Math.floor(k / (n * n))];
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const j = w.index(x + dx, y + dy, z);
        if (j >= 0 && !knows(s, player, j)) return true;
      }
    return false;
  };
  const j = path.findIndex(blind);
  if (j < 0) return step;
  // (A tile we can't stop on, water under Fly or an obstacle, is no place to wait: on to the next one we can.)
  let k = Math.max(0, j - 1);
  while (k < path.length - 1 && paths.get(path[k])?.passOnly) k++;
  return path[k];
}
