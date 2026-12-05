// Which sides an object's entrance is open to: the rule movement goes by (movement.ts) and a monster's watch too
// (world.ts guardOf). On its own, with nothing of the rules imported, so the world's layers can use it.
import type { AdventureState } from "./types.ts";
import type { World } from "./world.ts";

/**
 * Objects entered from above too (VCMI's isOnVisitableFromTopList: OBJECTS.TXT's classes 2-5): monsters, heroes,
 * artifacts, resources, Pandora's Box and the Treasure Chest, and these sea and road-side objects. Everything else only from the side or below.
 */
const FROM_TOP = new Set([
  54, 71, 72, 73, 74, 75, 162, 163, 164, // monsters
  34, 70, // heroes
  5, 65, 66, 67, 68, 69, 93, // artifacts, spell scrolls
  76, 79, // resources
  // Pandora's Box and the Treasure Chest: OBJECTS.TXT puts them in the artifacts' and resources' classes (4, 5), which
  // VCMI's list takes whole (2026-10-28: a chest on Arrogance reachable only from above could not be picked up).
  6, 101,
  // HotA's pickups (Ancient Lamp, Sea Barrel, Jetsam, Vial of Mana): class 5 in HotA's maps, "visitableFrom" every way in
  // the HotA mod's configs.
  145,
  29, 82, 86, 11, 59, 8, 111, 33, 219, 81, 12, 9, 212, 215, 22,
  26, // map events (invisible: from any side)
]);
export const visitableFromTop = (o: { type: number }) => FROM_TOP.has(o.type);

/**
 * Is this tile an entrance closed to the three tiles above it: no step down into it from them, and none up out of it to
 * them (the original's rule both ways; VCMI's CMap::canMoveBetween). Every map object's entrance in the original's and
 * HotA's maps is also one of its blocked tiles, so VCMI's "blocking objects only" leaves nothing out.
 */
export function closedAbove(w: World, s: AdventureState, i: number): boolean {
  return closedFrom(w, s, i, 0, -1);
}

/**
 * The few HotA templates the HotA mod (VCMI's config, "visitableFrom") gives directions of their own, where the
 * general rule would leave a side open (2026-11-04 "apply these"): rows top, middle, bottom; columns left, middle,
 * right; "+" open. Water Border Guards and Border Gates only from above and below (a channel's gate, not from its banks),
 * the water Beholder Sanctuary not from the right.
 */
const OWN_DIRECTIONS: Record<string, string> = {
  ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7].map((k) => [`avxwbor${k}`, "+++/-+-/+++"])),
  ...Object.fromEntries(["lb", "gr", "rd", "bl", "br", "vl", "wh", "bk", "qu"].map((c) => [`avxwgt${c}`, "+++/-+-/+++"])),
  sanct_wt: "---/-+-/+++",
};
// (Read once per template name: every step of every route asks.)
const ownByDef = new Map<string, string | undefined>();
const ownDirections = (def: string) => {
  if (ownByDef.has(def)) return ownByDef.get(def);
  const own = OWN_DIRECTIONS[def.toLowerCase().replace(/\.def$/, "")];
  ownByDef.set(def, own);
  return own;
};

/**
 * Is the entrance on tile `i` closed to the neighbour at (dx, dy) from it: no step between them either way (the
 * original checks both ends of a step; VCMI's CMap::canMoveBetween). The general rule: closed to the three tiles above
 * unless the object is visited from the top too; a few HotA templates have their own (OWN_DIRECTIONS).
 */
export function closedFrom(w: World, s: AdventureState, i: number, dx: number, dy: number): boolean {
  const id = w.visitBy[i];
  if (!id) return false;
  const o = s.objects[id - 1];
  if (!o) return false;
  const own = ownDirections(o.def);
  if (own) return own.split("/")[dy + 1][dx + 1] !== "+";
  return dy === -1 && !visitableFromTop(o);
}

