// The random map's starts (rmg.ts): each player's town where its gate opens onto its zone, its wood and ore mines
// close by with their walks kept, and a playable case's object (or a guided first game's foe) a few steps from the
// first player's town. Split from rmg.ts (2026-11-04).
import type { GameData } from "./create.ts";
import { Obj } from "./types.ts";
import { Terrain, maskTiles } from "./world.ts";
import { needsShipyard } from "./town.ts";
import { CASE_GUARD, caseMonsterCount, caseObject, caseObjectData } from "./cases.ts";
import type { Grid, Placed } from "./rmgGrid.ts";
import type { Layout } from "./rmgLayout.ts";
import type { Board } from "./rmgBoard.ts";
import type { Ways } from "./rmgWays.ts";
import type { RandomMapOptions } from "./rmg.ts";
import { GUIDED_COUNT, GUIDED_FOE, RMG_MONSTER, randomMapSlots } from "./rmgShared.ts";

export function placeStarts(data: GameData, o: RandomMapOptions, g: Grid, lay: Layout, board: Board, ways: Ways) {
  const { N, idx, X, Y, Z, inside, step } = g;
  const { zones, zoneOf, tiles, border } = lay;
  const { blocked, keep, homeWay, findTemplate, placeIn, placeTown, placeAnyway, put, front, unplace } = board;
  const { path } = ways;
  // ---- towns and starting places
  const players = randomMapSlots(o);
  let flaws = 0;
  /** Turns a 3x3 patch two or three tiles from (gx, gy) into water: the first spot whose tiles are all the zone's own and free. */
  const pond = (gx: number, gy: number, z: number, zone: number) => {
    for (const [ox, oy] of [[-1, 2], [1, 2], [-3, 1], [2, 1], [-1, -4], [-4, -1], [3, -1]]) {
      const patch: number[] = [];
      for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) patch.push(inside(gx + ox + dx, gy + oy + dy) ? idx(gx + ox + dx, gy + oy + dy, z) : -1);
      if (patch.some((i) => i < 0 || zoneOf[i] !== zone || blocked[i] || keep[i] || border[i])) continue;
      for (const i of patch) (tiles[i].terrain = Terrain.WATER), (blocked[i] = 1);
      return;
    }
  };
  for (const zn of zones) {
    if (zn.player < 0) continue;
    const t = findTemplate(Obj.TOWN, zn.faction, zn.terrain);
    // (A template's start zone with a castle: the town has its fort.)
    const td = { owner: zn.player, formation: 0, spellResearch: true, ...(zn.spec && zn.spec.playerTowns.castles > 0 ? { hasFort: true } : {}) };
    const town = placeTown(zn, t, td) ?? placeAnyway(zn, t, td);
    if (!town) {
      flaws++;
      continue;
    }
    const gate = maskTiles(town.template.visitMask, 1)[0];
    // (A template may start players underground: VCMI's forcedLevel.)
    players[zn.player].mainTown = { x: town.x + gate.dx, y: town.y + gate.dy, z: town.z, generateHero: true };
    zn.hub = front(town);
    // The hero comes out of the gate: the gate's own tile stays free of other objects.
    keep[idx(town.x + gate.dx, town.y + gate.dy, town.z)] = 1;
    // A case of the Shipyard (or what needs it): a pond by the town, for it can only be built by the sea (town.ts nearSea).
    if (zn.player === 0 && o.case?.kind === "building" && needsShipyard(zn.faction, o.case.id)) pond(town.x + gate.dx, town.y + gate.dy, town.z, zn.id);
    // Its wood and ore mines next, before anything else takes the room: close by when possible,
    // each with its walk from the town kept (nothing later stands on it or guards it).
    for (const r of [0, 2]) {
      let done = false;
      for (let tries = 0; tries < 10 && !done; tries++) {
        const mine = placeIn(zn, findTemplate(Obj.MINE, r, zn.terrain), { owner: -1 }, tries < 5 ? { x: X(zn.hub), y: Y(zn.hub), min: 3, max: N * 0.12 } : undefined);
        if (!mine) continue;
        const way = path(zn.hub, front(mine), zn.id);
        if (!way.length) {
          // No way to it from the town: somewhere else.
          unplace(mine);
          continue;
        }
        for (const i of way) (keep[i] = 1), (homeWay[i] = 1);
        done = true;
      }
      if (!done) flaws++;
    }
  }

  // ---- a playable case's object: a few steps from the first player's town, its way kept open.
  // (A guided first game: a few Peasants, who neither join nor flee, for a first battle that is won.)
  const theCase: [number, number] | null = o.case ? caseObject(o.case) : o.guided ? [Obj.MONSTER, GUIDED_FOE] : null;
  if (theCase) {
    const zn = zones.find((z) => z.player === 0);
    const [id, sub] = theCase;
    // (A subtype without its own template, e.g. a HotA artifact the archives have no picture for: any of the type.)
    const t = zn && (data.templates.find((x) => x.id === id && x.subid === sub && x.terrainMask & (1 << zn.terrain)) ?? data.templates.find((x) => x.id === id && x.subid === sub) ?? findTemplate(id, undefined, zn.terrain));
    const extra = !o.case ? { count: GUIDED_COUNT, character: 4, noJoin: true, neverFlees: true } : { ...(id === Obj.MONSTER ? { count: caseMonsterCount(o.case, data.creatures[sub]?.level ?? 1), ...RMG_MONSTER, character: 1 } : {}), ...caseObjectData(o.case) };
    let p: Placed | null = null;
    for (let tries = 0; tries < 6 && zn && t && !p; tries++) {
      p = placeIn(zn, t, extra, { x: X(zn.hub), y: Y(zn.hub), min: 2 + tries, max: 5 + 2 * tries });
      if (p && !path(zn.hub, front(p), zn.id).length) (unplace(p), (p = null));
    }
    if (p) {
      p.subid = sub;
      for (const i of path(zn!.hub, front(p), zn!.id)) (keep[i] = 1), (homeWay[i] = 1);
      // A dilemma's price: a guard on the tile it is entered from (applyCase sizes it).
      const guard = o.case?.price !== undefined && id !== Obj.MONSTER ? findTemplate(Obj.MONSTER, CASE_GUARD, zn!.terrain) : undefined;
      const f = front(p);
      if (guard) {
        keep[f] = 0;
        put(guard, X(f), Y(f), Z(f), { count: 1, character: 4, noJoin: true, neverFlees: true }, 0).subid = CASE_GUARD;
        keep[f] = 1;
        // Things taken from any side (pickups): a second guard above, so every way in is guarded.
        const above = step(idx(p.x, p.y, p.z), 0, -1);
        if (above >= 0 && !blocked[above] && !keep[above] && zoneOf[above] === zn!.id) put(guard, X(above), Y(above), Z(above), { count: 1, character: 4, noJoin: true, neverFlees: true }, 0).subid = CASE_GUARD;
      }
    } else flaws++;
  }
  return { players, flaws };
}
