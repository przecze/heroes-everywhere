// The random map's ways between its zones (rmg.ts): passages where neighbouring zones touch, each with its guard (or a
// border guard and its Keymaster's tent), the land kept in one piece, the walks and roads from each zone's middle out
// to its passages, and a template's links between zones that don't touch (two-way monoliths, Subterranean Gates).
// Split from rmg.ts (2026-11-04).
import { random } from "../rng.ts";
import type { GameData } from "./create.ts";
import { Obj } from "./types.ts";
import { MONOLITH_TWO_WAY, SUBTERRANEAN_GATE } from "./world.ts";
import type { RmgConnection } from "./rmgTemplates.ts";
import { chooseGuard, guardStrength, zoneStrength } from "./rmgZones.ts";
import { isHotaCreature } from "./gameRules.ts";
import { type Grid, type Placed, type Zone } from "./rmgGrid.ts";
import type { Layout } from "./rmgLayout.ts";
import type { Board } from "./rmgBoard.ts";
import type { Ways } from "./rmgWays.ts";
import type { RandomMapOptions } from "./rmg.ts";
import { BORDER_GUARD, KEYMASTER, RMG_MONSTER, guardCount } from "./rmgShared.ts";

export function joinZones(data: GameData, o: RandomMapOptions, g: Grid, lay: Layout, board: Board, ways: Ways) {
  const { rng, N, T, X, Y, Z, step } = g;
  const { zones, zoneOf, tiles, border, pocket, wet, plan, tplZone } = lay;
  const { blocked, keep, homeWay, bind, unplace, findTemplate, put, putOn, front, placeIn } = board;
  const { nearestOfZone, roadWay, path } = ways;
  let flaws = 0;
  // ---- passages between neighbouring zones, each with a guard in it
  const strength = [0.5, 1, 1.6][o.monsters] ?? 1;
  /** The creatures that have a picture on the adventure map. */
  const monsterIds = new Set(data.templates.filter((t) => t.id === Obj.MONSTER).map((t) => t.subid));
  const hasMonster = (id: number) => monsterIds.has(id) && !(o.noHota && isHotaCreature(id));
  /** A template zone's monsters' factions (bits: neutral, then Castle .. Conflux): its own town's when it says so. */
  const monsterTypes = (zn: Zone) => (zn.spec ? (zn.spec.monsterMatch && zn.faction >= 0 && zn.faction < 9 ? 1 | (1 << (zn.faction + 1)) : zn.spec.monsterTypes || 0x3ff) : 0x3ff);
  /** A guard worth `value` in front of a template zone's thing (by the zone's monster strength). */
  const valueGuard = (zn: Zone, value: number) => (zn.spec ? chooseGuard(rng, data.creatures, guardStrength(value, zoneStrength(zn.spec), o.monsters), monsterTypes(zn), hasMonster) : null);
  const monsterTemplate = (level: number, terrain: number) => findTemplate(level <= 4 ? Obj.RANDOM_MONSTER_L1 + level - 1 : Obj.RANDOM_MONSTER_L5 + level - 5, undefined, terrain);
  // Stronger further out; and strong between two players' homes, so nobody walks straight in.
  const guardLevel = (a: Zone, b: Zone) => Math.min(7, a.player >= 0 && b.player >= 0 ? 5 + o.monsters : Math.max(a.tier, b.tier) * 2 + o.monsters + 1);
  const contact = new Map<string, number[]>();
  for (let i = 0; i < T; i++) {
    for (const [dx, dy] of [[1, 0], [0, 1]]) {
      const j = step(i, dx, dy);
      if (j < 0 || pocket[i] || pocket[j]) continue;
      const a = zoneOf[i];
      const b = zoneOf[j];
      if (a === b) continue;
      const key = `${Math.min(a, b)}-${Math.max(a, b)}`;
      (contact.get(key) ?? contact.set(key, []).get(key)!).push(i);
    }
  }
  const links: [Zone, Zone, number][] = [];
  /** A template's connection behind each passage. */
  const linkSpec = new Map<[Zone, Zone, number], RmgConnection>();
  /** A template's connections whose zones don't touch (or lie on different levels): a pair of monoliths (gates) instead. */
  const farLinks: [Zone, Zone, RmgConnection][] = [];
  if (plan) {
    const count = new Map<string, number>();
    for (const c of plan.connections) {
      const a = tplZone.get(c.a);
      const b = tplZone.get(c.b);
      if (!a || !b || a === b) continue;
      const key = `${Math.min(a.id, b.id)}-${Math.max(a.id, b.id)}`;
      const along = contact.get(key);
      // A second connection between the same two zones: another passage further along their border.
      const n = count.get(key) ?? 0;
      count.set(key, n + 1);
      if (c.portal || a.level !== b.level || !along || along.length < 4 + 6 * n) {
        farLinks.push([a, b, c]);
        continue;
      }
      const link: [Zone, Zone, number] = [a, b, along[Math.floor(along.length * [0.5, 0.2, 0.8, 0.35, 0.65][n % 5])]];
      links.push(link);
      linkSpec.set(link, c);
    }
  } else
  for (const [key, along] of contact) {
    if (along.length < 4) continue;
    const [a, b] = key.split("-").map((n) => zones[Number(n)]);
    // Across the water a boat does it.
    if (a.tier === 3 || b.tier === 3) continue;
    // Two start zones touching: a passage only on small maps with nothing else between them.
    if (a.player >= 0 && b.player >= 0 && contact.size > zones.length) continue;
    // The middle of their common border.
    links.push([a, b, along[Math.floor(along.length / 2)]]);
  }
  // No zone without a way in by land: one through its best contact, a treasure zone first.
  for (const zn of plan ? [] : zones) {
    if (zn.tier === 3 || links.some(([a, b]) => a === zn || b === zn)) continue;
    const options = [...contact.entries()]
      .map(([key, along]) => ({ ids: key.split("-").map(Number), along }))
      .filter(({ ids, along }) => ids.includes(zn.id) && along.length >= 4 && ids.every((id) => zones[id].tier !== 3))
      .sort((p, q) => Number(zones[p.ids.find((id) => id !== zn.id)!].player >= 0) - Number(zones[q.ids.find((id) => id !== zn.id)!].player >= 0) || q.along.length - p.along.length);
    const best = options[0];
    if (best) links.push([zones[best.ids[0]], zones[best.ids[1]], best.along[Math.floor(best.along.length / 2)]]);
  }
  // The land in one piece: while zones fall into separate groups (e.g. homes that only touch each
  // other and the lake), the longest contact between two groups becomes a passage too.
  while (!plan) {
    const group = zones.map((z) => z.id);
    const find = (i: number): number => (group[i] === i ? i : (group[i] = find(group[i])));
    for (const [a, b] of links) group[find(a.id)] = find(b.id);
    const land = zones.filter((z) => z.tier !== 3);
    if (new Set(land.map((z) => find(z.id))).size <= 1) break;
    const best = [...contact.entries()]
      .map(([key, along]) => ({ ids: key.split("-").map(Number), along }))
      .filter(({ ids, along }) => along.length >= 4 && ids.every((id) => zones[id].tier !== 3) && zones[ids[0]].level === zones[ids[1]].level && find(ids[0]) !== find(ids[1]))
      .sort((p, q) => q.along.length - p.along.length)[0];
    if (!best) break;
    links.push([zones[best.ids[0]], zones[best.ids[1]], best.along[Math.floor(best.along.length / 2)]]);
  }

  // Each passage's guard where it doesn't cut its own zones in two: from the middle of the common
  // border outwards, the first spot that leaves both zones' open ground in one piece (but for the
  // guard's own surroundings) with the guards already placed.
  const guards: number[] = [];
  /** The passages' guards: they stay whatever else is cleared away. */
  const passageGuards = new Set<Placed>();
  /** A template's passages left open (wide, or worth too little for a guard): the zones on both sides are one walk. */
  const openWays: [number, number][] = [];
  /** A template zone's steps (connections) from the nearest start zone. */
  const startSteps = new Map<number, number>();
  if (plan) {
    const queue = plan.zones.filter((z) => z.type === "human" || z.type === "computer").map((z) => z.id);
    for (const id of queue) startSteps.set(id, 0);
    for (let q = 0; q < queue.length; q++)
      for (const c of plan.connections) {
        const next = c.a === queue[q] ? c.b : c.b === queue[q] ? c.a : -1;
        if (next >= 0 && !startSteps.has(next)) (startSteps.set(next, startSteps.get(queue[q])! + 1), queue.push(next));
      }
  }
  /** The next colour for a template's border guard and its Keymaster's Tent. */
  let keyColour = 0;
  const nearGuard = (i: number) => guards.some((g) => Z(g) === Z(i) && Math.abs(X(g) - X(i)) <= 1 && Math.abs(Y(g) - Y(i)) <= 1);
  const pieces = (zn: Zone) => {
    const open = zn.tiles.filter((i) => !border[i] && !blocked[i] && !nearGuard(i));
    if (!open.length) return 0;
    const seen = new Set([open[0]]);
    const queue = [open[0]];
    for (let q = 0; q < queue.length; q++)
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const j = step(queue[q], dx, dy);
        if (j >= 0 && !seen.has(j) && zoneOf[j] === zn.id && !border[j] && !blocked[j] && !nearGuard(j)) (seen.add(j), queue.push(j));
      }
    return open.length - seen.size;
  };
  const touchesOther = (j: number, own: number) =>
    [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].some(([ex, ey]) => {
      const k = step(j, ex, ey);
      return k >= 0 && zoneOf[k] !== own && !wet(zoneOf[k]);
    });
  /**
   * The way from a passage at m into the zone's open ground: the 3x3 around m is opened, and
   * where the wall is thicker (a boundary running diagonally) a corridor goes on through it, but
   * never along the wall (a corridor tile touching the other zone would open the wall out of the
   * guard's reach). The corridor's tiles (none needed: []), or null when the open ground can't be
   * reached from there.
   */
  const corridorFor = (m: number, zn: Zone): number[] | null => {
    const home = new Set(zn.tiles);
    const prev = new Map<number, number>();
    const queue: number[] = [];
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const j = step(m, dx, dy);
        if (j >= 0 && zoneOf[j] === zn.id && X(j) > 0 && Y(j) > 0 && X(j) < N - 1 && Y(j) < N - 1) (prev.set(j, -1), queue.push(j));
      }
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q];
      if (i !== m && !border[i] && !blocked[i] && !keep[i] && home.has(i)) {
        const way: number[] = [];
        for (let k = prev.get(i)!; k >= 0; k = prev.get(k) ?? -1) way.push(k);
        return way;
      }
      if (prev.get(i) === -1 && border[i] === 0 && home.has(i) && !blocked[i] && i !== m) return [];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const j = step(i, dx, dy);
        if (j >= 0 && !prev.has(j) && zoneOf[j] === zn.id && !blocked[j] && X(j) > 0 && Y(j) > 0 && X(j) < N - 1 && Y(j) < N - 1 && !touchesOther(j, zn.id)) (prev.set(j, i), queue.push(j));
      }
    }
    return null;
  };
  for (let k = links.length - 1; k >= 0; k--) {
    const link = links[k];
    const [a, b] = link;
    const along = contact.get(`${Math.min(a.id, b.id)}-${Math.max(a.id, b.id)}`) ?? [link[2]];
    const mid = Math.max(0, along.indexOf(link[2]));
    const order = along.map((i, n) => ({ i, d: Math.abs(n - mid) })).sort((p, q) => p.d - q.d).map((c) => c.i);
    // (Not at a town's door either: four tiles from either zone's hub at least.)
    // Nor next to a town's walk to its mines.
    const clear = (m: number) =>
      [a, b].every((z) => Math.max(Math.abs(X(m) - X(z.hub)), Math.abs(Y(m) - Y(z.hub))) >= 4) &&
      [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].every(([dx, dy]) => {
        const j = step(m, dx, dy);
        return j < 0 || !homeWay[j];
      });
    const reaches = (m: number) => corridorFor(m, a) !== null && corridorFor(m, b) !== null;
    let found = -1;
    for (const m of order.filter(clear).slice(0, 60)) {
      if (!reaches(m)) continue;
      guards.push(m);
      if (pieces(a) === 0 && pieces(b) === 0) {
        found = m;
        break;
      }
      guards.pop();
    }
    // Else anywhere along the contact a way through exists (still away from the towns).
    if (found < 0) found = order.find((m) => clear(m) && reaches(m)) ?? -1;
    if (found < 0) {
      // No way through this contact at all: no passage here (a template's connection goes by monoliths then).
      if (linkSpec.has(link)) farLinks.push([a, b, linkSpec.get(link)!]);
      links.splice(k, 1);
      continue;
    }
    link[2] = found;
    if (guards.at(-1) !== found) guards.push(found);
  }
  // A land zone left without any passage (none could be made where it touches the others) is a
  // flaw: another attempt will do better.
  for (const zn of zones) if (zn.tier !== 3 && zn.level === 0 && !o.islands && zones.filter((z) => z.level === 0 && z.tier !== 3).length > 1 && !links.some(([a, b]) => a === zn || b === zn) && !farLinks.some(([a, b]) => a === zn || b === zn)) flaws++;
  for (const [a, b, m] of links) {
    // Open the wall in the 3x3 around the passage's middle (every tile of it is next to the
    // guard), and the corridors on.
    const ways = [corridorFor(m, a) ?? [], corridorFor(m, b) ?? []];
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const j = step(m, dx, dy);
        if (j >= 0 && X(j) > 0 && Y(j) > 0 && X(j) < N - 1 && Y(j) < N - 1) {
          border[j] = 0;
          keep[j] = 1;
        }
      }
    for (const way of ways) for (const i of way) (border[i] = 0), (keep[i] = 1);
    // The guard stands in the middle of it: a template's by the connection's value (none for a wide one).
    const spec = [...linkSpec].find(([l]) => l[2] === m)?.[1];
    if (spec) {
      // A border guard instead of a monster: its colour's Keymaster's Tent in the zone on the start's side.
      if (spec.borderGuard && !spec.wide && keyColour < 8) {
        const bt = data.templates.find((x) => x.id === BORDER_GUARD && x.subid === keyColour);
        const kt = data.templates.find((x) => x.id === KEYMASTER && x.subid === keyColour);
        // (The side nearer a start: the key is reached without passing this guard.)
        const home = (startSteps.get(b.spec?.id ?? -1) ?? 99) < (startSteps.get(a.spec?.id ?? -1) ?? 99) ? b : a;
        if (bt && kt) {
          keep[m] = 0;
          const guard = putOn(bt, m, {}, 0);
          keep[m] = 1;
          const tent = placeIn(home, kt, {}, undefined, false);
          if (tent) {
            passageGuards.add(guard);
            keyColour++;
            continue;
          }
          unplace(guard);
        }
      }
      const g = spec.wide ? null : chooseGuard(rng, data.creatures, guardStrength(spec.value, 0, o.monsters, true), monsterTypes(a) | monsterTypes(b), hasMonster);
      const t = g && findTemplate(Obj.MONSTER, g.creature, tiles[m].terrain);
      if (t) {
        keep[m] = 0;
        passageGuards.add(putOn(t, m, { count: g.count, ...RMG_MONSTER }, 0));
        keep[m] = 1;
      } else openWays.push([a.id, b.id]);
      continue;
    }
    const level = guardLevel(a, b);
    const guard = monsterTemplate(level, tiles[m].terrain);
    if (guard) {
      keep[m] = 0;
      passageGuards.add(put(guard, X(m), Y(m), Z(m), { count: Math.max(1, Math.round(guardCount(level) * strength)), ...RMG_MONSTER }, 0));
      keep[m] = 1;
    }
  }

  // Roads: a template's connection may have none, or one half the time (VCMI's "road"); and the
  // map's choice of kinds (o.roads): a kind not allowed is drawn as the next better one, else worse.
  const roadlessSpec = (c: RmgConnection) => c.road === false || (c.road === "random" && random(rng) < 0.5);
  const roadless = new Set<[Zone, Zone, number]>(links.filter((l) => linkSpec.has(l) && roadlessSpec(linkSpec.get(l)!)));
  const roadKind = (k: number) => {
    const allowed = o.roads ?? 7;
    for (const c of [k, k + 1, k + 2, k - 1, k - 2]) if (c >= 1 && c <= 3 && allowed & (1 << (c - 1))) return c;
    return 0;
  };
  // The walks from each zone's middle (or town) to its passages, kept before anything else is
  // placed so nothing can close them.
  const exitWays = new Map<number, number[][]>();
  const onWay = new Uint8Array(T);
  for (const zn of zones) {
    if (zn.tier === 3) continue;
    for (const link of links) {
      const [a, b, m] = link;
      if (a !== zn && b !== zn) continue;
      const way = roadWay(zn.hub, nearestOfZone(m, zn.id), zn.id, onWay);
      if (!way.length) flaws++;
      // Kept, and no guard of a treasure next to it: leaving home doesn't mean a fight.
      for (const i of way) (keep[i] = 1), (homeWay[i] = 1);
      // (A roadless passage's walk is kept all the same, without its road.)
      if (roadless.has(link)) continue;
      for (const i of way) onWay[i] = 1;
      (exitWays.get(zn.id) ?? exitWays.set(zn.id, []).get(zn.id)!).push(way);
    }
  }

  // ---- a template's connections between zones that don't touch: two-way monoliths of a colour of
  // their own (Subterranean Gates between the levels), each end within reach of its zone's middle,
  // the guard (by the connection's value) in front of the end in the zone that isn't a player's.
  /** Monolith and gate pairs, for the check that every zone can be reached. */
  const portals: [Placed, Placed][] = [];
  if (plan) {
    const colours = [...new Set(data.templates.filter((x) => x.id === MONOLITH_TWO_WAY).map((x) => x.subid))].sort((p, q) => p - q);
    let colour = 0;
    let gate = 0;
    const walks = new Map<Placed, number[]>();
    for (const [a, b, c] of farLinks) {
      const cross = a.level !== b.level;
      if (!cross && colour >= colours.length) {
        flaws++;
        continue;
      }
      const sub = cross ? undefined : colours[colour];
      const ends = [a, b].map((zn) => {
        const t = cross ? findTemplate(SUBTERRANEAN_GATE, undefined, zn.terrain) : data.templates.find((x) => x.id === MONOLITH_TWO_WAY && x.subid === sub);
        for (let tries = 0; tries < 4; tries++) {
          const p = placeIn(zn, t, cross ? { gate } : {}, undefined, true);
          if (!p) return null;
          const way = path(zn.hub, front(p), zn.id);
          if (way.length) {
            for (const i of way) keep[i] = 1;
            walks.set(p, way);
            return p;
          }
          unplace(p);
        }
        return null;
      });
      if (!ends[0] || !ends[1]) {
        for (const e of ends) if (e) unplace(e);
        flaws++;
        continue;
      }
      if (cross) gate++;
      else colour++;
      // (Roads lead to the gates, as to the passages.)
      if (cross && !roadlessSpec(c)) [a, b].forEach((zn, k) => (exitWays.get(zn.id) ?? exitWays.set(zn.id, []).get(zn.id)!).push(walks.get(ends[k]!)!));
      bind(ends[0], ends[1]);
      portals.push([ends[0], ends[1]]);
      const pg = c.wide ? null : chooseGuard(rng, data.creatures, guardStrength(c.value, 0, o.monsters, true), monsterTypes(a) | monsterTypes(b), hasMonster);
      const f = front(ends[a.player < 0 && b.player >= 0 ? 0 : 1]!);
      const gt = pg && findTemplate(Obj.MONSTER, pg.creature, tiles[f].terrain);
      if (gt && !blocked[f]) {
        keep[f] = 0;
        passageGuards.add(putOn(gt, f, { count: pg.count, ...RMG_MONSTER }, 0));
        keep[f] = 1;
        const below = step(f, 0, 1);
        if (below >= 0 && !border[below]) keep[below] = 1;
      }
    }
  }
  return { strength, valueGuard, monsterTemplate, links, guards, passageGuards, openWays, roadless, roadKind, exitWays, portals, flaws };
}
