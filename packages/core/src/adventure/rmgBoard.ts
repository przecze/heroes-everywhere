// The random map's board (rmg.ts): what stands where, and the ways to place an object (fits, put, near a spot, a town
// whose gate opens onto its zone, a town anyhow). Split from rmg.ts (2026-11-04).
import type { ObjectTemplate } from "@heroes/formats";
import type { GameData } from "./create.ts";
import { maskTiles } from "./world.ts";
import { visitableFromTop } from "./movement.ts";
import { type Grid, type Placed, type Zone, dist } from "./rmgGrid.ts";
import type { Layout } from "./rmgLayout.ts";

export type Board = ReturnType<typeof makeBoard>;

export function makeBoard(data: GameData, g: Grid, lay: Layout) {
  const { N, T, idx, X, Y, Z, inside, step, shuffle } = g;
  const { zoneOf, wet, border } = lay;
  // ---- occupancy
  const blocked = new Uint8Array(T); // objects' blocked tiles
  const busy = new Uint8Array(T); // no other object here (footprints and a ring around entrances)
  const entry = new Uint8Array(T); // no obstacle here: round each entrance (an obstacle may lean on an object's blocked side, as in VCMI's maps)
  const keep = new Uint8Array(T); // must stay walkable (paths, entrances' fronts, passages)
  const homeWay = new Uint8Array(T); // the walk from a town to its own mines: no guard next to it
  const placed: Placed[] = [];
  /** Objects that stand or fall together: a treasure and its guard, the two ends of a gate pair. */
  const together = new Map<Placed, Placed[]>();
  const bind = (a: Placed, b: Placed) => {
    (together.get(a) ?? together.set(a, []).get(a)!).push(b);
    (together.get(b) ?? together.set(b, []).get(b)!).push(a);
  };
  /** Takes an object off the map, with whatever stands or falls with it. */
  const unplace = (p: Placed) => {
    const k = placed.indexOf(p);
    if (k < 0) return;
    placed.splice(k, 1);
    // Its ground is free again (else a wall tile under it would stay open, neither wall nor rock).
    for (const { dx, dy } of maskTiles(p.template.blockMask, 0))
      if (inside(p.x + dx, p.y + dy)) {
        const i = idx(p.x + dx, p.y + dy, p.z);
        if (!placed.some((q) => q.z === p.z && maskTiles(q.template.blockMask, 0).some((b) => q.x + b.dx === p.x + dx && q.y + b.dy === p.y + dy))) blocked[i] = 0;
      }
    for (const q of together.get(p) ?? []) unplace(q);
  };
  const templates: ObjectTemplate[] = [];
  const templateIndex = new Map<ObjectTemplate, number>();
  /** The object's picture for the terrain: the one drawn for it (its editor menu's) first, then one allowed on it. */
  const findTemplate = (id: number, subid: number | undefined, terrain: number) => {
    const all = data.templates.filter((t) => t.id === id && (subid === undefined || t.subid === subid));
    return all.find((t) => (t.menuMask ?? 0) & (1 << terrain)) ?? all.find((t) => t.terrainMask & (1 << terrain)) ?? all[0];
  };

  /** Can a template sit with its anchor at x, y, z (its blocked tiles inside the zone, free, off borders, not needed for paths)? */
  const fits = (t: ObjectTemplate, x: number, y: number, z: number, zoneId: number, guarded = false) => {
    for (const { dx, dy } of maskTiles(t.blockMask, 0)) {
      if (!inside(x + dx, y + dy)) return false;
      const i = idx(x + dx, y + dy, z);
      if (blocked[i] || busy[i] || keep[i] || border[i] || zoneOf[i] !== zoneId) return false;
    }
    for (const { dx, dy } of maskTiles(t.visitMask, 1)) {
      // The tile in front of the entrance must be free ground in the zone.
      if (!inside(x + dx, y + dy + 1)) return false;
      const f = idx(x + dx, y + dy + 1, z);
      if (border[f] || blocked[f] || zoneOf[f] !== zoneId) return false;
      // Its guard will stand at f: not next to a town's walk to its mines.
      if (guarded)
        for (let dy = -1; dy <= 1; dy++)
          for (let dx2 = -1; dx2 <= 1; dx2++) {
            const j = step(f, dx2, dy);
            if (j >= 0 && homeWay[j]) return false;
          }
    }
    return true;
  };
  const put = (t: ObjectTemplate, x: number, y: number, z: number, data: Record<string, unknown> = {}, ring = 1): Placed => {
    if (!templateIndex.has(t)) templateIndex.set(t, templates.push(t) - 1);
    const p: Placed = { template: t, x, y, z, id: t.id, subid: t.subid, data };
    placed.push(p);
    for (const { dx, dy } of maskTiles(t.blockMask, 0)) blocked[idx(x + dx, y + dy, z)] = 1;
    for (const { dx, dy } of [...maskTiles(t.blockMask, 0), ...maskTiles(t.visitMask, 1)])
      for (let ry = -ring; ry <= ring; ry++) for (let rx = -ring; rx <= ring; rx++) if (inside(x + dx + rx, y + dy + ry)) busy[idx(x + dx + rx, y + dy + ry, z)] = 1;
    // (Not above an entrance that can't be entered from above.)
    const top = visitableFromTop({ type: t.id }) ? -1 : 0;
    for (const { dx, dy } of maskTiles(t.visitMask, 1)) for (let ry = top; ry <= 1; ry++) for (let rx = -1; rx <= 1; rx++) if (inside(x + dx + rx, y + dy + ry)) entry[idx(x + dx + rx, y + dy + ry, z)] = 1;
    // (Never a tile of the walls: a monster by a wall would keep the wall open below it.)
    for (const { dx, dy } of maskTiles(t.visitMask, 1)) if (inside(x + dx, y + dy + 1) && !border[idx(x + dx, y + dy + 1, z)]) keep[idx(x + dx, y + dy + 1, z)] = 1;
    return p;
  };
  /** An object with its entrance on tile i (HotA's creatures stand a tile left of their anchor). */
  const putOn = (t: ObjectTemplate, i: number, data: Record<string, unknown> = {}, ring = 1) => {
    const v = maskTiles(t.visitMask, 1)[0] ?? { dx: 0, dy: 0 };
    return put(t, X(i) - v.dx, Y(i) - v.dy, Z(i), data, ring);
  };
  /** The tile a hero steps on to enter an object (below its entrance). */
  const front = (p: Placed) => {
    const v = maskTiles(p.template.visitMask, 1)[0];
    return v && inside(p.x + v.dx, p.y + v.dy + 1) ? idx(p.x + v.dx, p.y + v.dy + 1, p.z) : idx(p.x, p.y, p.z);
  };
  /** Places a template somewhere in the zone (near x, y when given); null when no room. */
  const placeIn = (zn: Zone, t: ObjectTemplate | undefined, data: Record<string, unknown> = {}, near?: { x: number; y: number; min: number; max: number }, guarded = false, ok?: (i: number) => boolean) => {
    if (!t) return null;
    const spots = shuffle(zn.tiles.slice()).filter((i) => {
      if (ok && !ok(i)) return false;
      if (!near) return true;
      const d = dist(X(i) - near.x, Y(i) - near.y);
      return d >= near.min && d <= near.max;
    });
    for (const i of spots) if (fits(t, X(i), Y(i), zn.level, zn.id, guarded)) return put(t, X(i), Y(i), zn.level, data);
    return null;
  };

  /**
   * A town near the zone's middle whose gate opens onto most of the zone: with the town standing
   * there, the ground in front of its gate must reach at least 60% of the zone's open ground.
   */
  const placeTown = (zn: Zone, t: ObjectTemplate | undefined, data: Record<string, unknown>) => {
    if (!t) return null;
    const open = zn.tiles.filter((i) => !border[i] && !blocked[i]);
    const hx = X(zn.hub);
    const hy = Y(zn.hub);
    const spots = open.slice().sort((a, b) => dist(X(a) - hx, Y(a) - hy) - dist(X(b) - hx, Y(b) - hy));
    const gate = maskTiles(t.visitMask, 1)[0];
    for (const i of spots.slice(0, 400)) {
      if (!gate || !fits(t, X(i), Y(i), zn.level, zn.id)) continue;
      const foot = new Set(maskTiles(t.blockMask, 0).map(({ dx, dy }) => idx(X(i) + dx, Y(i) + dy, zn.level)));
      const start = idx(X(i) + gate.dx, Y(i) + gate.dy + 1, zn.level);
      const seen = new Set([start]);
      const queue = [start];
      for (let q = 0; q < queue.length; q++)
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
          const j = step(queue[q], dx, dy);
          if (j >= 0 && !seen.has(j) && zoneOf[j] === zn.id && !border[j] && !blocked[j] && !foot.has(j)) (seen.add(j), queue.push(j));
        }
      if (seen.size >= 0.6 * (open.length - foot.size)) return put(t, X(i), Y(i), zn.level, data);
    }
    return null;
  };
  /** A town that found no room: anywhere its footprint is inside the zone, walls or not. */
  const placeAnyway = (zn: Zone, t: ObjectTemplate | undefined, data: Record<string, unknown>) => {
    if (!t) return null;
    for (const i of zn.tiles) {
      const ok =
        maskTiles(t.blockMask, 0).every(({ dx, dy }) => inside(X(i) + dx, Y(i) + dy) && X(i) + dx > 0 && Y(i) + dy > 0 && zoneOf[idx(X(i) + dx, Y(i) + dy, zn.level)] === zn.id && !blocked[idx(X(i) + dx, Y(i) + dy, zn.level)]) &&
        maskTiles(t.visitMask, 1).every(({ dx, dy }) => inside(X(i) + dx, Y(i) + dy + 1) && Y(i) + dy + 1 < N - 1 && zoneOf[idx(X(i) + dx, Y(i) + dy + 1, zn.level)] === zn.id);
      if (!ok) continue;
      const p = put(t, X(i), Y(i), zn.level, data);
      // Its own footprint and the ground in front become the zone's open ground.
      for (const { dx, dy } of [...maskTiles(t.blockMask, 0), ...maskTiles(t.visitMask, 1)])
        for (let ry = -1; ry <= 2; ry++)
          for (let rx = -1; rx <= 1; rx++) {
            const x = X(i) + dx + rx;
            const y = Y(i) + dy + ry;
            if (x <= 0 || y <= 0 || x >= N - 1 || y >= N - 1) continue;
            const j = idx(x, y, zn.level);
            // (Never the wall to another zone.)
            const touches = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].some(([ex, ey]) => {
              const k = step(j, ex, ey);
              return k >= 0 && zoneOf[k] !== zn.id && !wet(zoneOf[k]);
            });
            if (zoneOf[j] === zn.id && !touches) border[j] = 0;
          }
      return p;
    }
    return null;
  };
  return { blocked, busy, entry, keep, homeWay, placed, together, bind, unplace, templates, templateIndex, findTemplate, fits, put, putOn, front, placeIn, placeTown, placeAnyway };
}
