// The magic grounds (Magic Plains, Rocklands, Cursed Ground...) and HotA's overlay grounds laid over the map: where
// they lie. What they do: in battle battle/ground.ts; on the adventure map, to the hero standing on one, the same
// grounds' spell levels (advSpells.ts heroSchoolLevel: VCMI's CGHeroInstance::updateSpecialTerrain attaches the hero to
// the battlefield's bonuses, config/battlefields.json: MAGIC_SCHOOL_SKILL 3, Cursed Ground's BLOCK_MAGIC_ABOVE 1).
import type { World } from "./world.ts";

/** The magic grounds (map objects laid over the terrain) and the battlefield each gives (VCMI's CGTerrainPatch). */
const SPECIAL_GROUND: Record<number, string> = {
  21: "cursed_ground", 46: "magic_plains", 222: "clover_field", 223: "cursed_ground", 224: "evil_fog",
  226: "fiery_fields", 227: "holy_ground", 228: "lucid_pools", 229: "magic_clouds", 230: "magic_plains", 231: "rocklands",
};
/** Their art's size in tiles by the def's last digit (avxcf0 6x4 ... avxcf7 2x5), the bottom-right tile at the object. */
/** HotA's overlay grounds (the mod's terrainOverlays), by their map pictures: the field and each picture's size. */
const OVERLAYS: [RegExp, string, [number, number][]][] = [
  [/^zice0([1-8])/i, "cracked_ice", [[6, 4], [8, 6], [6, 6], [8, 3], [3, 6], [3, 3], [5, 2], [2, 5]]],
  [/^zsand0([0-7])/i, "dunes", [[6, 4], [8, 6], [6, 6], [8, 3], [3, 6], [3, 3], [5, 2], [2, 5]]],
  [/^avxfld0([0-7])/i, "fields_of_glory", [[6, 4], [8, 6], [6, 6], [8, 3], [3, 5], [3, 3], [4, 2], [3, 6]]],
];
function overlayGround(def: string): { field: string; size: [number, number] } | undefined {
  for (const [re, field, sizes] of OVERLAYS) {
    const m = re.exec(def);
    if (m) return { field, size: sizes[Number(m[1]) - (field === "cracked_ice" ? 1 : 0)] };
  }
  return undefined;
}
const PATCH_SIZE: [number, number][] = [[6, 4], [8, 6], [6, 6], [8, 3], [3, 6], [3, 3], [5, 2], [2, 5]];

/** Is this map object a patch of magic ground or one of HotA's overlays (Cursed Ground, Magic Plains, Fields of Glory...)? */
export const isGroundPatch = (type: number, def: string): boolean => !!(SPECIAL_GROUND[type] ?? overlayGround(def));

/** Each map's patches, tile by tile (built once: they are decorations that never change), for groundPatch. */
const PATCHES = new WeakMap<object, Map<number, { field: string; type: number; y: number }>>();
function patchesOf(w: World): Map<number, { field: string; type: number; y: number }> {
  let m = PATCHES.get(w.map);
  if (m) return m;
  m = new Map();
  for (const o of w.map.objects) {
    const def = w.map.templates[o.template]?.def ?? "";
    const overlay = overlayGround(def);
    const field = SPECIAL_GROUND[o.id] ?? overlay?.field;
    if (!field) continue;
    const [pw, ph] = overlay?.size ?? PATCH_SIZE[Number(/(\d)\.def$/i.exec(def)?.[1] ?? 0)] ?? PATCH_SIZE[0];
    for (let y = o.y - ph + 1; y <= o.y; y++)
      for (let x = o.x - pw + 1; x <= o.x; x++) {
        const i = w.index(x, y, o.z);
        // Where two overlap the topmost counts (heroes.thelazy.net Terrain: "if magical terrains are stacked on top of
        // one another in the map editor, the topmost terrain effect applies"): the one drawn last, as the map view
        // draws them (map/view.ts: by row, then by order in the map).
        if (i < 0) continue;
        const was = m.get(i);
        if (!was || o.y >= was.y) m.set(i, { field, type: o.id, y: o.y });
      }
  }
  PATCHES.set(w.map, m);
  return m;
}

/**
 * The magic ground (or HotA overlay) laid over a tile, if any: its battlefield and the map object's
 * type (whose name is the ground's: "Cursed Ground"). Decorations, kept only in the map: they never change.
 */
export function groundPatch(w: World, at: { x: number; y: number; z: number }): { field: string; type: number } | undefined {
  const i = w.index(at.x, at.y, at.z);
  // HotA: Favorable Winds cancel any magic ground on their tiles (heroes.thelazy.net Terrain).
  if (i < 0 || favorableWinds(w, i)) return undefined;
  const p = patchesOf(w).get(i);
  return p && { field: p.field, type: p.type };
}

/**
 * Favorable Winds on this tile: the map's tile flag (bit 7, which the editor sets under the object's picture). A boat
 * pays a third less, rounded up, from one such tile to the next (heroes.thelazy.net Terrain; VCMI's
 * CPathfinderHelper::getMovementCost, hasFavorableWinds on both tiles: cost * 2 / 3).
 */
export function favorableWinds(w: World, i: number): boolean {
  return ((w.map.tiles[i]?.flags ?? 0) & 128) !== 0;
}
