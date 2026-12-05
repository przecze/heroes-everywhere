// Whether a hero is cut off from every town of ours (heroes.ts mainHero): the kingdom's other armies can't come to it.
import type { AdventureState, ArmySlot, Hero } from "../types.ts";
import { Obj } from "../types.ts";
import { type World, visitTile } from "../world.ts";
import { stopPass } from "./pass.ts";
import { quickGuard } from "./fight.ts";
import { routesOf } from "./unlock.ts";
import { env } from "./mind.ts";
import { mapHeroesOf } from "../rules.ts";
import { upperArmy } from "../town.ts";
import { perGame } from "./memo.ts";

/**
 * No walk leads from hero h to a town of ours: through our garrisons, the guards it beats (by strength alone, fight.ts
 * quickGuard) and by sea. Twins seed 1 at Hard, 2026-11-08: Blue's main hero of 4,000-7,800 stood days 6-38 in a pocket
 * underground behind guards it couldn't beat, stepping between two tiles, while a helper held 18,000 in town; the main
 * hero's worth counted those 18,000 as coming to it (FR_RESTSHARE), so the helper never took over and nobody fought.
 * Ready or Not seed 1 the same (2,050 against 21,000, days 19-42).
 */
export function cutOff(s: AdventureState, w: World, player: number, h: Hero): boolean {
  const homes = s.objects.filter((o) => o.town && !o.removed && o.owner === player);
  if (!homes.length || h.garrison !== undefined) return false;
  const at = w.index(h.x, h.y, h.z);
  if (homes.some((o) => visitTile(w, o) === at)) return false;
  const pass = (i: number) => {
    if (stopPass(w, s, h, i)) return true;
    const g = w.guardedBy[i] ? s.objects[w.guardedBy[i] - 1] : undefined;
    return !!g && g.type === Obj.MONSTER && quickGuard(w, h, g).win;
  };
  const r = routesOf(s, w, h, pass).paths;
  return !homes.some((o) => r.has(visitTile(w, o)));
}

/**
 * The kingdom's other stacks that can come to hero h (heroes.ts mainHero: the rest a candidate is reckoned to lead):
 * those of the heroes and towns h walks to as the map stands today, through our garrisons and by sea, no guard fought.
 * [HotA] In Defense seed 1 at Hard, 2026-11-14: Tan's level-10 Miriam stood all sixty days on 11 tiles behind a guard,
 * 17,000 of army; its worth as the main hero counted the 240,000 its three helpers held in three other pockets, so it
 * stayed the main hero, the campaign's odds were its own 17,000's (0.00), and every hero read "nothing worth the walk".
 * With only what reaches it counted, the helper of 123,000 leads: a rival town on day 21, six towns of eight on day 60.
 * (cutOff above, all or nothing and with the guards it beats passed, is PL_TRAPPED=1.) PL_RESTREACH=0: every stack.
 */
const REST_REACH = env("PL_RESTREACH") !== "0";
export function comingTo(s: AdventureState, w: World, player: number, h: Hero): (ArmySlot | null)[] {
  const heroes = mapHeroesOf(s, player).filter((x) => x !== h);
  const towns = s.objects.filter((o) => o.town && !o.removed && o.owner === player);
  const ok = joined(s, w, player, h);
  if (!ok) return [...heroes.flatMap((x) => x.army), ...towns.flatMap((o) => upperArmy(s, o))];
  return [...heroes.filter((x) => ok.has(x.id)).flatMap((x) => x.army), ...towns.filter((o) => ok.has(-1 - o.id)).flatMap((o) => upperArmy(s, o))];
}

/** Which of the kingdom's other heroes (by id) and towns (by -1 - the object's id) hero h is joined with by a walk (undefined: all, not reckoned). */
export function joined(s: AdventureState, w: World, player: number, h: Hero): Set<number> | undefined {
  const heroes = mapHeroesOf(s, player).filter((x) => x !== h);
  const towns = s.objects.filter((o) => o.town && !o.removed && o.owner === player);
  if (!REST_REACH || h.garrison !== undefined) return undefined;
  // (Either way: the hero walks to them, or they to it; a main hero gone out by a one-way portal is still joined.
  // Reckoned once a morning for the heroes and towns as they stand.)
  const key = `${s.day}:${player}:${h.id}:${[h, ...heroes].map((x) => w.index(x.x, x.y, x.z)).join(",")}:${towns.map((o) => o.id).join(",")}`;
  const memo = perGame(w, "comingTo", () => new Map<string, Set<number>>());
  let ok = memo.get(key);
  if (!ok) {
    if (memo.size > 64) memo.clear();
    // (With our own heroes off the map: one standing in a teleport's exit shuts it for a day, no more. Shadow Valleys
    // seed 4 day 55, 2026-11-14: a helper stood in the portal between Red's two towns, the level-7 main hero's worth lost
    // the far town's 94,000, the helper became the main hero and was handed the army; four such changes by day 85.)
    // Patch w.heroAt in O(heroes) instead of rebuilding all World spatial layers twice via w.refresh().
    const cleared: [number, number][] = [];
    for (const x of mapHeroesOf(s, player)) {
      const i = w.index(x.x, x.y, x.z);
      if (i >= 0 && w.heroAt[i]) cleared.push([i, w.heroAt[i]]), (w.heroAt[i] = 0);
    }
    const walk = (from: Hero) => {
      const pass = (i: number) => stopPass(w, s, from, i);
      return routesOf(s, w, from, pass).paths;
    };
    const near = (r: Map<number, unknown>, x: { x: number; y: number; z: number }) => {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (x.x + dx >= 0 && x.y + dy >= 0 && x.x + dx < w.size && x.y + dy < w.size && r.has(w.index(x.x + dx, x.y + dy, x.z))) return true;
      return false;
    };
    ok = new Set<number>();
    try {
      const out = walk(h);
      for (const x of heroes) if (near(out, x) || near(walk(x), h)) ok.add(x.id);
      for (const o of towns) {
        const gate = visitTile(w, o);
        if (out.has(gate) || near(walk({ ...h, x: gate % w.size, y: Math.floor(gate / w.size) % w.size, z: o.z, boat: undefined }), h)) ok.add(-1 - o.id);
      }
    } finally {
      for (const [i, v] of cleared) w.heroAt[i] = v;
    }
    memo.set(key, ok);
  }
  return ok;
}
