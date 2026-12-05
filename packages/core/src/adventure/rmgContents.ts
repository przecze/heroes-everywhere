// What each zone of a random map holds (rmg.ts): a template's zone what its template says (mines, treasures by
// value, Seer's Huts asking for an artifact a passage or two away, dwellings, towns), each thing guarded by its value;
// the generator's own zones its mines, pickups, artifacts and places to visit, guarded further out. Split from rmg.ts
// (2026-11-04).
import type { ObjectTemplate } from "@heroes/formats";
import { random } from "../rng.ts";
import type { GameData } from "./create.ts";
import { Obj } from "./types.ts";
import { START_PRESETS } from "./starts.ts";
import { DWELLINGS } from "../dwellingData.ts";
import { TOWNS } from "../townData.ts";
import { SCHOOLS } from "../spells.ts";
import { randomArtifactPool } from "./artifacts.ts";
import { hotaArtifactIds } from "./gameRules.ts";
import type { RmgZone } from "./rmgTemplates.ts";
import { MINE_VALUES, TREASURES, pandoraCount, pickTreasure, zoneStrength } from "./rmgZones.ts";
import { type Grid, type Placed, type Zone, dist } from "./rmgGrid.ts";
import type { Layout } from "./rmgLayout.ts";
import type { Board } from "./rmgBoard.ts";
import type { joinZones } from "./rmgPassages.ts";
import type { RandomMapOptions } from "./rmg.ts";
import { RMG_MONSTER, guardCount } from "./rmgShared.ts";

/** What a pile's extra things can be: resources, chests, campfires, artifacts (taken from any side, one tile each). */
export const PICKUPS = new Set([79, 76, 101, 12, 66, 67, 68, 69]);

/** Minor places to visit (windmill, water wheel, garden, lean-to, wells, fountains, idol, temple...). */
export const MINOR_SITES = [112, 109, 55, 39, 49, 30, 38, 96, 64, 31, 100, 88, 113, 81, 58, 61, 23, 51, 32];
/** Better ones, worth a guard (library, tree of knowledge, shrines, arena, schools, university, tomb, den of thieves). */
export const MAJOR_SITES = [41, 102, 89, 90, 4, 47, 107, 104, 108, 97];
/** Creature banks: Cyclops Stockpile, Dwarven Treasury, Griffin Conservatory, Imp Cache, Medusa Stores, Naga Bank, Dragon Fly Hive. */
export const SMALL_BANKS: [number, number][] = [[16, 0], [16, 1], [16, 2], [16, 3], [16, 4], [16, 5], [16, 6]];
/** Dragon Utopia, Crypt, Pyramid. */
export const BIG_BANKS: [number, number][] = [[25, 0], [84, 0], [63, 0]];
export const BANK_IDS = new Set([16, 25, 84, 63]);

export function fillZones(data: GameData, o: RandomMapOptions, g: Grid, lay: Layout, board: Board, joined: ReturnType<typeof joinZones>) {
  const { rng, N, idx, X, Y, Z, step, pick, shuffle } = g;
  const { zones, zoneOf, border, plan, tplZone, ownerPlayer } = lay;
  const { blocked, keep, placed, bind, findTemplate, put, putOn, front, placeIn } = board;
  const { strength, valueGuard, monsterTemplate } = joined;
  let flaws = 0;
  // ---- what each zone holds: a template's zone what its template says, each thing guarded by its value
  // Seer's Huts (VCMI's way): each asks for a treasure artifact of its own, which lies in a zone one
  // or two passages away in place of a random artifact or a Pandora's Box placed there.
  const questArts = plan && data.templates.some((t) => t.id === 83) ? shuffle(randomArtifactPool(data.artifacts, "T", o.noHota ? hotaArtifactIds() : [])) : [];
  const seers: { hut: Placed; art: number; zone: number; at?: Placed }[] = [];
  const templateContents = (zn: Zone, z: RmgZone) => {
    /** A thing with its guard in front (by `value`, the whole pile's when more lies round it), or none when it's worth too little. */
    const valued = (t: ObjectTemplate | undefined, value: number, d: Record<string, unknown> = {}, ok?: (i: number) => boolean) => {
      const g = valueGuard(zn, value);
      const p = placeIn(zn, t, d, undefined, !!g, ok);
      const gt = p && g && findTemplate(Obj.MONSTER, g.creature, zn.terrain);
      if (!p || !gt) return { p, guard: null };
      const f = front(p);
      if (blocked[f]) return { p, guard: null };
      keep[f] = 0;
      const guard = putOn(gt, f, { count: g!.count, ...RMG_MONSTER }, 0);
      bind(p, guard);
      keep[f] = 1;
      const below = step(f, 0, 1);
      if (below >= 0 && zoneOf[below] === zn.id && !border[below]) keep[below] = 1;
      return { p, guard };
    };
    // Towns: the player's (beside the one it starts in; a zone of a player nobody plays has them
    // neutral) and neutral ones, castles with their forts.
    const owner = zn.player >= 0 ? zn.player : (ownerPlayer.get(z.owner) ?? -1);
    const started = zn.player >= 0 ? 1 : 0;
    const towns: [number, boolean][] = [];
    for (let k = 0; k < z.playerTowns.castles - started; k++) towns.push([owner, true]);
    for (let k = 0; k < z.playerTowns.towns - Math.max(0, started - z.playerTowns.castles); k++) towns.push([owner, false]);
    for (let k = 0; k < z.neutralTowns.castles; k++) towns.push([-1, true]);
    for (let k = 0; k < z.neutralTowns.towns; k++) towns.push([-1, false]);
    const allowed = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((f) => z.townTypes & (1 << f));
    for (const [who, fort] of towns) {
      const f = z.sameType && zn.faction >= 0 ? zn.faction : pick(allowed.length ? allowed : [0, 1, 2, 3, 4, 5, 6, 7, 8]);
      if (!placeIn(zn, findTemplate(Obj.TOWN, f, zn.terrain), { owner: who, formation: 0, spellResearch: true, ...(fort ? { hasFort: true } : {}) })) flaws++;
    }
    // An advanced start (starts.ts): an obelisk in every zone for its grail puzzle.
    if (o.start) placeIn(zn, findTemplate(57, undefined, zn.terrain));
    // Mines: the template's least, as VCMI places them (the start town's wood and ore came with it),
    // each with one to three heaps of what it gives nearby.
    for (let r = 0; r < 7; r++) {
      let n = z.mines[r];
      if (zn.player >= 0 && (r === 0 || r === 2)) n--;
      for (let k = 0; k < n; k++) {
        const { p } = valued(findTemplate(Obj.MINE, r, zn.terrain), MINE_VALUES[r], { owner: -1 });
        if (!p) {
          flaws++;
          continue;
        }
        const f = front(p);
        for (let heaps = 1 + Math.floor(random(rng) * 3); heaps > 0; heaps--) placeIn(zn, findTemplate(Obj.RESOURCE, r, zn.terrain), {}, { x: X(f), y: Y(f), min: 1, max: 4 });
      }
    }
    // Treasure, as the original's generator places it: the tiers from the most valuable down, each
    // with zone area x density / 400 piles, the piles further apart the more they're worth. A pile is
    // things worth a quarter to all of what's still to fill (one large thing at most, the rest
    // pickups round its guard: every tile next to a monster is guarded), done once past the tier's
    // least half the time; guarded when worth more than the zone's strength lets lie.
    const strength = zoneStrength(z);
    const unguardedUpTo = [6500, 4167, 3000, 1833, 1333][Math.max(0, Math.min(4, strength + o.monsters))];
    // Dwellings of the zone's own town (a zone without towns: one of its allowed kinds), worth their
    // creature's AI value times its growth, more the more zones are of that town (VCMI's measure).
    const kinds = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((f) => z.townTypes & (1 << f));
    const townType = zn.faction >= 0 ? zn.faction : (kinds[zn.id % Math.max(1, kinds.length)] ?? zn.id % 9);
    const native = zones.filter((q) => q.spec && q.faction === townType).length;
    const withTowns = zones.filter((q) => q.spec).length || 1;
    const dwellingValue = (level: number) => {
      const c = data.creatures.find((x) => x.id === TOWNS[townType]?.creatures[level - 1]?.[0]);
      return c ? Math.round(c.aiValue * c.growth * (1 + native / withTowns + native / 2)) : 0;
    };
    const have = TREASURES.filter((x) => data.templates.some((t) => t.id === x.id && (x.sub === undefined || t.subid === x.sub)))
      // (The dwelling itself, not the random one's picture: a real dwelling's ground is larger.)
      .map((x) => {
        if (x.id !== 216) return x;
        const level = Number(x.data!.minLevel) + 1;
        const creature = TOWNS[townType]?.creatures[level - 1]?.[0];
        const sub = Object.entries(DWELLINGS).find(([sub, cs]) => cs[0] === creature && data.templates.some((t) => t.id === 17 && t.subid === Number(sub)))?.[0];
        return sub === undefined ? { ...x, value: 0 } : { ...x, id: 17, sub: Number(sub), value: dwellingValue(level), data: undefined };
      })
      // Pandora's Boxes of the zone's own town's creatures, worth their AI value, more the more zones are of that town.
      .concat(
        (TOWNS[townType]?.creatures ?? []).flat().flatMap((id) => {
          const c = data.creatures.find((x) => x.id === id);
          const count = c ? pandoraCount(c.level, c.aiValue) : 0;
          return c && count ? [{ id: 6, value: Math.round(c.aiValue * count * (1 + native / withTowns)), rarity: 3, data: { creatures: [{ creature: id, count }] } }] : [];
        }),
      )
      // Seer's Huts worth 500 to place, their rewards (experience, gold, the zone's creatures) no more than the zone's best treasure.
      .concat(
        questArts.length
          ? [
              ...[5000, 10000, 15000, 20000].flatMap((v) => [
                { id: 83, value: 500, rarity: 10, reward: v, data: { reward: 1, amount: v } },
                { id: 83, value: 500, rarity: 10, reward: v, data: { reward: 5, resource: 6, amount: v } },
              ]),
              ...(TOWNS[townType]?.creatures ?? []).flat().flatMap((id) => {
                const c = data.creatures.find((x) => x.id === id);
                const count = c ? pandoraCount(c.level, c.aiValue) : 0;
                const reward = c ? Math.round((2 * c.aiValue * count * (1 + native / withTowns) - 4000) / 3) : 0;
                return c && count && reward > 0 ? [{ id: 83, value: 500, rarity: 3, reward, data: { reward: 10, creature: id, amount: count } }] : [];
              }),
            ]
              .filter((x) => x.reward <= Math.max(0, ...z.treasure.map((t) => t.high)))
              .map(({ reward: _, ...x }) => x)
          : [],
      )
      .filter((x) => x.value > 0)
      .sort((p, q) => p.value - q.value);
    /** A box's spells, drawn as it's placed. */
    const spellsFor = (d: Record<string, unknown>) => {
      const all = (data.spells ?? []).filter((x) => x.id < 70 && x.level > 0);
      const pool = d.spellLevel ? all.filter((x) => x.level === d.spellLevel) : d.spellSchool !== undefined ? all.filter((x) => x.schools.includes(SCHOOLS[[3, 2, 1, 0][Number(d.spellSchool)]])) : all;
      const n = d.spellLevel ? 12 : d.spellSchool !== undefined ? 15 : 60;
      return shuffle(pool.map((x) => x.id)).slice(0, n);
    };
    const used = new Map<(typeof TREASURES)[number], number>();
    // (One Seer's Hut a zone at most, while there are artifacts left for it to ask for.)
    let huts = 0;
    const mine = (x: (typeof TREASURES)[number]) => (!x.zoneLimit || (used.get(x) ?? 0) < x.zoneLimit) && (x.id !== 83 || (huts < 1 && questArts.length > seers.length));
    // How far each tile of the zone is from the nearest thing in it, squared, kept as things are
    // placed. (VCMI keeps it squared and holds it against the tier's distance unsquared: piles stand
    // the square root of that apart, 2 to 7 tiles; held against the square, most piles found no room.)
    const reachOf = Math.ceil(Math.sqrt(Math.sqrt(30000 / 10))) + 1;
    const gap = new Map<number, number>(zn.tiles.map((i) => [i, Infinity]));
    const spot = (s: number) => {
      for (let dy = -reachOf; dy <= reachOf; dy++)
        for (let dx = -reachOf; dx <= reachOf; dx++) {
          const j = step(s, dx, dy);
          const old = j >= 0 ? gap.get(j) : undefined;
          if (old !== undefined && dx * dx + dy * dy < old) gap.set(j, dx * dx + dy * dy);
        }
    };
    for (const q of placed) if (zoneOf[idx(q.x, q.y, q.z)] === zn.id) spot(idx(q.x, q.y, q.z));
    const homeRoom = zn.player >= 0 ? Math.max(6, Math.sqrt(zn.tiles.length) / 3) : 0;
    let density = 0;
    for (const tier of z.treasure.slice().sort((p, q) => q.high - p.high)) {
      density += tier.density;
      const count = Math.floor((zn.tiles.length * tier.density) / 400);
      const apart = Math.max(1, Math.sqrt(Math.min(tier.low, 30000) / 10 / density));
      for (let made = 0, misses = 0; made < count && misses < count; ) {
        const target = tier.low + Math.floor(random(rng) * (tier.high - tier.low + 1));
        const pile: (typeof TREASURES)[number][] = [];
        let value = 0;
        while (value <= target - 100) {
          const left = target - value;
          const fit = have.filter((x) => x.value <= left && x.value >= 0.25 * left && mine(x) && (PICKUPS.has(x.id) || !pile.some((y) => !PICKUPS.has(y.id))));
          if (!fit.length) break;
          const x = pickTreasure(rng, fit, 0, left)!;
          if (PICKUPS.has(x.id)) pile.push(x);
          else pile.unshift(x);
          used.set(x, (used.get(x) ?? 0) + 1);
          value += x.value;
          if (value >= tier.low && random(rng) < 0.5) break;
        }
        const lost = () => {
          for (const x of pile) used.set(x, used.get(x)! - 1);
          misses++;
        };
        if (!pile.length) {
          misses++;
          continue;
        }
        const [first, ...more] = pile;
        const t = findTemplate(first.id, first.sub, zn.terrain);
        const far = (i: number) => (gap.get(i) ?? 0) >= apart;
        const box = first.data && (first.data.spellLevel !== undefined || first.data.spellSchool !== undefined || first.data.spellCount !== undefined);
        const art = first.id === 83 ? questArts[seers.length] : -1;
        const d = box
          ? { spells: spellsFor(first.data!) }
          : first.id === 83
            ? { quests: [{ mission: 5, artifacts: [art], lastDay: -1, ...first.data }] }
            : { ...(first.id === Obj.MINE || first.id === 17 || first.id === 216 ? { owner: -1 } : {}), ...first.data };
        // (A guard not too near the start's town: guards round it would close the first days' walk.)
        const roomy = (i: number) => far(i) && dist(X(i) - X(zn.hub), Y(i) - Y(zn.hub)) >= homeRoom;
        const placedPile = first.guarded || value <= unguardedUpTo ? { p: placeIn(zn, t, d, undefined, false, far), guard: null } : valued(t, value, d, roomy);
        if (!placedPile.p) {
          lost();
          continue;
        }
        made++;
        if (first.id === 83) (seers.push({ hut: placedPile.p, art, zone: zn.id }), huts++);
        spot(idx(placedPile.p.x, placedPile.p.y, placedPile.p.z));
        // The pickups round the guard (or round the thing when it has none), on free ground of the zone.
        const g = placedPile.guard ? front(placedPile.p) : idx(placedPile.p.x, placedPile.p.y, placedPile.p.z);
        const round = shuffle([[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]]);
        for (const x of more) {
          const pt = findTemplate(x.id, x.sub, zn.terrain);
          const at = round.map(([dx, dy]) => step(g, dx, dy)).find((j) => j >= 0 && zoneOf[j] === zn.id && !blocked[j] && !keep[j] && !border[j] && !standsOn(j));
          if (!pt || at === undefined) continue;
          bind(placedPile.p, put(pt, X(at), Y(at), Z(at), {}, 0));
          spot(at);
        }
      }
    }
  };
  // An advanced start on a template (starts.ts): the towns its players hold already (applyStart gives
  // them away), placed first, in their own zones, or where a start zone has no room for them (a small
  // template's are little more than the town and its mines) in the largest zones next to it that no one starts in.
  if (plan && o.start)
    for (const zn of zones) {
      if (!zn.spec || zn.player < 0) continue;
      const next = plan.connections.flatMap((c) => (c.a === zn.spec!.id ? [c.b] : c.b === zn.spec!.id ? [c.a] : [])).map((id) => tplZone.get(id)).filter((q): q is Zone => !!q && q.player < 0 && q.tier !== 3);
      const where = [zn, ...next.sort((a, b) => b.tiles.length - a.tiles.length)];
      for (let k = 0; k < (START_PRESETS[o.start]?.extraTowns ?? 0); k++) if (!where.some((q) => placeIn(q, findTemplate(Obj.TOWN, zn.faction, q.terrain), { owner: -1, formation: 0, spellResearch: true }))) flaws++;
    }
  /** Does an object stand with its anchor on the tile (a monster, a pickup)? */
  const standsOn = (j: number) => placed.some((q) => q.z === Z(j) && q.x === X(j) && q.y === Y(j));
  for (const zn of zones) {
    if (zn.tier === 3) continue;
    if (zn.spec) {
      templateContents(zn, zn.spec);
      continue;
    }
    const guarded = (t: ObjectTemplate | undefined, level: number, d: Record<string, unknown> = {}, near?: { x: number; y: number; min: number; max: number }) => {
      const p = placeIn(zn, t, d, near, level > 0);
      if (!p || level <= 0) return p;
      // A monster on the tile in front of the entrance: no way in without a fight.
      const f = front(p);
      const g = monsterTemplate(level, zn.terrain);
      if (g && !blocked[f]) {
        keep[f] = 0;
        bind(p, put(g, X(f), Y(f), Z(f), { count: Math.max(1, Math.round(guardCount(level) * strength * 0.7)), ...RMG_MONSTER }, 0));
        keep[f] = 1;
        // Its own front: where the hero fights from.
        const below = step(f, 0, 1);
        if (below >= 0 && zoneOf[below] === zn.id && !border[below]) keep[below] = 1;
      }
      return p;
    };
    if (zn.tier === 0) {
      // An advanced start (starts.ts): the towns its players hold already (applyStart gives them
      // away), in their own zones, so nobody's second town lies behind a rival's.
      for (let k = 0; k < (o.start ? START_PRESETS[o.start]?.extraTowns ?? 0 : 0); k++) if (!placeIn(zn, findTemplate(Obj.TOWN, zn.faction, zn.terrain), { owner: -1, formation: 0 })) flaws++;
      // Home (wood and ore came with the town): one more mine, pickups.
      guarded(findTemplate(Obj.MINE, pick([1, 3, 4, 5]), zn.terrain), 1, { owner: -1 });
      for (let k = 0; k < 2 + Math.floor(N / 36); k++) placeIn(zn, findTemplate(Obj.RANDOM_RESOURCE, undefined, zn.terrain), {});
      placeIn(zn, findTemplate(Obj.TREASURE_CHEST, undefined, zn.terrain));
      placeIn(zn, findTemplate(Obj.CAMPFIRE, undefined, zn.terrain));
      guarded(findTemplate(216, undefined, zn.terrain), 1, { owner: -1, factions: 1 << zn.faction, minLevel: 0, maxLevel: 1 });
      guarded(findTemplate(Obj.RANDOM_ART + 1, undefined, zn.terrain), 1);
    } else {
      const lvl = zn.tier === 2 ? 4 : 2;
      guarded(findTemplate(Obj.MINE, 6, zn.terrain), lvl, { owner: -1 });
      guarded(findTemplate(Obj.MINE, pick([1, 3, 4, 5]), zn.terrain), lvl - 1, { owner: -1 });
      guarded(findTemplate(Obj.MINE, pick([0, 2]), zn.terrain), lvl - 1, { owner: -1 });
      for (let k = 0; k < 2 + Math.floor(N / 36); k++) guarded(findTemplate(Obj.RANDOM_ART + (zn.tier === 2 ? 3 + (k % 2) : 1 + (k % 3)), undefined, zn.terrain), lvl + (k % 2));
      for (let k = 0; k < 2; k++) guarded(findTemplate(Obj.TREASURE_CHEST, undefined, zn.terrain), lvl - 1);
      for (let k = 0; k < 3; k++) placeIn(zn, findTemplate(Obj.RANDOM_RESOURCE, undefined, zn.terrain));
      guarded(findTemplate(216, undefined, zn.terrain), lvl, { owner: -1, minLevel: 2, maxLevel: zn.tier === 2 ? 6 : 4 });
      // An advanced start (starts.ts) wants towns to take and a grail to puzzle out: a guarded
      // neutral town in each treasure zone. (Ordinary random maps are left as they were.)
      if (o.start && zn.tier === 1) guarded(findTemplate(Obj.TOWN, pick([0, 1, 2, 3, 4, 5, 6, 7, 8]), zn.terrain), lvl, { owner: -1, formation: 0 });
    }
    if (o.start) placeIn(zn, findTemplate(57, undefined, zn.terrain));
    // Then places to visit, as the original's generator scatters them: minor ones at home, unguarded;
    // the better ones and creature banks (which bring their own guards) further out.
    const site = (ids: (number | [number, number])[], level: number) => {
      const choice = pick(ids);
      const [id, sub] = Array.isArray(choice) ? choice : [choice, undefined];
      const t = findTemplate(id, sub, zn.terrain);
      return BANK_IDS.has(id) ? placeIn(zn, t) : guarded(t, level);
    };
    const count = Math.max(1, Math.round(zn.tiles.length / 400));
    if (zn.tier === 0) for (let k = 0; k < 2 + count; k++) site(MINOR_SITES, 0);
    else if (zn.tier === 1) {
      for (let k = 0; k < 1 + count; k++) site(MAJOR_SITES, 2);
      for (let k = 0; k < count; k++) site(SMALL_BANKS, 0);
    } else if (zn.tier === 2) {
      site(BIG_BANKS, 0);
      for (let k = 0; k < count; k++) site([...SMALL_BANKS, ...MAJOR_SITES], 4);
    }
  }
  return { seers, flaws };
}
