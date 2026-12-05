// What a way through opens (2026-11-02: "the dependency for the conquest goals turns out to be 'unlock red gate',
// then you find 'red tent' underground behind a guardian, so you put 'kill guardian' on the queue"). A guard in a
// passage, a Keymaster's Tent, a border guard or gate: each is worth what lies behind it, found the same way. The
// hero's routes are walked again as if that one way were open, and every tile they reach that today's routes don't
// counts: the shroud there to explore, the towns, mines and piles already seen there. So the chain builds itself: the
// rival's town beyond the red gate gives the red tent its worth, and the tent gives the guard before it its worth.
import { boatAt, dayPool, findPaths, isAirship, type Legs, type PathNode } from "../movement.ts";
import { allied, boatSpot, isAirshipYard } from "../rules.ts";
import { B } from "../buildings.ts";
import { type AdventureState, type AdvObject, type Hero, Obj } from "../types.ts";
import { Terrain, type World, teleportExits, visitTile } from "../world.ts";
import { objectWorth } from "../aiWorth.ts";
import { env, knows, note, seatOn } from "./mind.ts";
import { perGame } from "./memo.ts";
import { isBarren } from "./fog.ts";
import { strongestFoe, townPrize } from "./rivals.ts";
import { armyGold } from "./fight.ts";
import { WIN, townDaily, winOf } from "../kingdom/win.ts";

/** The share of what lies beyond that counts (it is further, and partly unknown). */
const OPEN = Number(env("FR_OPEN") ?? 0.5);
/** An unexplored tile beyond, in gold. */
const SHROUD = Number(env("FR_SHROUD") ?? 15);
/** A town beyond: a neutral one, a rival's (before its siege is known). */
const TOWN = 10000;
const RIVAL_TOWN = 20000;
/**
 * The unexplored land a way through leads into, as a player sees it on the map: the black area, flooded from the tiles
 * the opened routes reach at its edge (routes stop at the shroud, so before this only that edge counted). Each of its
 * tiles is worth SHROUD like one at the edge, unless today's routes already touch that black area (exploring reaches
 * it anyway). The owner's Province seat (2026-11-03): the main hero, 90k strong, wandered ten days in its explored corner
 * while the Arch Mages before the rest of the map were worth 2,040. Off by default (FR_DEEP=1, or 2 also counting black areas today's routes touch): on Province it changed nothing, the land behind that guard was a monolith.
 */
const DEEP = env("FR_DEEP") === "1" || env("FR_DEEP") === "2";
/** FR_DEEP=2: a black area counts even when today's routes touch it too (the shroud hides whether they lead in). */
const DEEP_ALL = env("FR_DEEP") === "2";

/** The day's worths of ways through and sails, per game (memo.ts). */
function dayCache(s: AdventureState, w: World): Map<string, number> {
  const memo = perGame(w, "opens", () => ({ cache: new Map<string, number>(), day: -1 }));
  if (memo.day !== s.day) (memo.cache.clear(), (memo.day = s.day));
  return memo.cache;
}

/**
 * What opening these tiles (a guard's, a gate's) adds to the hero's reach, in gold. `routes` are today's routes (the
 * cheap guards already counted as passed by `through`); `what` names the opening for the day's cache.
 */
/** `area`: a break into a new area (a garrison): the black land its routes touch counts too, tile by tile. */
export function opens(s: AdventureState, w: World, h: Hero, routes: Map<number, PathNode>, through: (i: number) => boolean, opening: () => Set<number>, what: string, area = false): number {
  const cache = dayCache(s, w);
  const key = `${h.id}|${what}`;
  const known = cache.get(key);
  if (known !== undefined) return known;
  const open = opening();
  const far = findPaths(w, s, h, false, (i) => open.has(i) || through(i), true);
  // (To a kingdom without a town, the black land a guard opens is where its town may stand: townlessFog.)
  const lost = townlessFog(s, w, h.owner);
  let v = 0;
  const counted = new Set<number>();
  for (const [i, node] of far) {
    if (routes.has(i) || node.passOnly) continue;
    if (!knows(s, h.owner, i)) v += SHROUD + lost;
    const o = w.visitable(s, i);
    if (o && !o.removed && !counted.has(o.id)) {
      counted.add(o.id);
      v += seenWorth(s, w, h, o);
    }
  }
  const deep = DEEP || area ? darkBeyond(s, w, h, routes, far, DEEP_ALL || area) : 0;
  if (env("FR_DEBUG")) {
    let tiles = 0, black = 0;
    for (const [i, node] of far) if (!routes.has(i) && !node.passOnly) (tiles++, knows(s, h.owner, i) || black++);
    note(s, h.owner, `  opens ${what}: ${tiles} tiles beyond (${black} unexplored), ${[...counted].map((id) => `${s.objects[id].type}:${s.objects[id].subid}`).join(" ")}, dark ${deep}, worth ${Math.round(v)}`);
  }
  v += (SHROUD + lost) * deep;
  v *= OPEN;
  cache.set(key, v);
  return v;
}

/** Cheap checksum of revealed + remembered masks so darkAreas invalidates mid-turn as heroes explore. */
function sightSig(s: AdventureState, player: number): number {
  const r = s.players[player]?.revealed;
  const k = (s.players[player]?.aiFresh as { known?: number[] } | undefined)?.known;
  let h = 0;
  if (r) for (let i = 0; i < r.length; i++) h = (h * 31 + (r[i] | (k?.[i] ?? 0))) | 0;
  else if (k) for (let i = 0; i < k.length; i++) h = (h * 31 + k[i]) | 0;
  return h;
}

/** The player's unexplored areas (8-neighbour, per level), invalidated when sight grows. */
type Dark = { day: number; player: number; sig: number; label: Int32Array; size: number[] };
export function darkAreas(s: AdventureState, w: World, player: number): Dark {
  const memo = perGame(w, "dark", () => ({ dark: undefined as Dark | undefined }));
  const sig = sightSig(s, player);
  const dark = memo.dark;
  if (dark && dark.day === s.day && dark.player === player && dark.sig === sig) return dark;
  const N = w.size, A = N * N, n = w.levels * A;
  const label = new Int32Array(n);
  const size = [0];
  const stack: number[] = [];
  for (let i = 0; i < n; i++) {
    if (label[i] || knows(s, player, i)) continue;
    const id = size.length;
    size.push(0);
    label[i] = id;
    stack.push(i);
    while (stack.length) {
      const j = stack.pop()!;
      size[id]++;
      const x = j % N, y = Math.floor((j % A) / N), zOff = Math.floor(j / A) * A;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= N) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if ((!dx && !dy) || nx < 0 || nx >= N) continue;
          const k = zOff + ny * N + nx;
          if (!label[k] && !knows(s, player, k)) (label[k] = id), stack.push(k);
        }
      }
    }
  }
  return (memo.dark = { day: s.day, player, sig, label, size });
}
function around(w: World, i: number): number[] {
  const x = i % w.size;
  const y = Math.floor(i / w.size) % w.size;
  const z = Math.floor(i / (w.size * w.size));
  const out: number[] = [];
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const k = w.index(x + dx, y + dy, z);
      if (k >= 0) out.push(k);
    }
  return out;
}
/** Unexplored tiles in the black areas the opened routes `far` touch and today's `routes` don't. */
function darkBeyond(s: AdventureState, w: World, h: Hero, routes: Map<number, PathNode>, far: Map<number, PathNode>, all: boolean): number {
  const d = darkAreas(s, w, h.owner);
  const touched = (m: Map<number, PathNode>, skip?: Map<number, PathNode>) => {
    const out = new Set<number>();
    for (const i of m.keys()) {
      if (skip?.has(i)) continue;
      if (d.label[i]) out.add(d.label[i]);
      for (const k of around(w, i)) if (d.label[k]) out.add(d.label[k]);
    }
    return out;
  };
  const near = all ? new Set<number>() : touched(routes);
  let v = 0;
  for (const id of touched(far, routes)) if (!near.has(id)) v += d.size[id];
  return v;
}

/**
 * A way out whose far end nobody has seen (a monolith, a Subterranean Gate: its exit lies in the shroud, so the view
 * knows of none): worth a share of all the black land, which it may lead into. The owner's Province seat (2026-11-03): the
 * Arch Mages guarded a two-way monolith into the rest of the map, and the 3 explored tiles behind them were all the
 * fight was worth; the main hero, 90k strong, then wandered its explored corner for ten days. FR_WAY=0: nothing.
 */
const WAY = Number(env("FR_WAY") ?? 0.5);
export function unknownWay(s: AdventureState, w: World, h: Hero, o: AdvObject): number {
  return SHROUD * wayTiles(s, w, h, o);
}
/** The black tiles a way nobody has seen the far end of may lead into (its share of all the black land). */
export function wayTiles(s: AdventureState, w: World, h: Hero, o: AdvObject): number {
  if (!WAY || !(o.type === 43 || o.type === 45 || o.type === 103) || teleportExits(s, o).length) return 0;
  const d = darkAreas(s, w, h.owner);
  let black = 0;
  for (let k = 1; k < d.size.length; k++) black += d.size[k];
  return WAY * black;
}

/** A thing seen beyond, worth at a glance (no battles played: it's further on). */
function seenWorth(s: AdventureState, w: World, h: Hero, o: AdvObject): number {
  if (o.owner >= 0 && allied(s, o.owner, h.owner)) return 0;
  const way = unknownWay(s, w, h, o);
  if (way) return way;
  if (o.type === Obj.TOWN) return o.owner >= 0 ? RIVAL_TOWN : TOWN;
  if (o.type === Obj.MONSTER) return 0;
  const v = objectWorth(s, w, h, o, []);
  return v > 0 ? v : 0;
}

/** The tiles of a guard: its own and those it watches. */
export function guardTiles(w: World, g: AdvObject): Set<number> {
  const out = new Set<number>([visitTile(w, g)]);
  for (let i = 0; i < w.guardedBy.length; i++) if (w.guardedBy[i] === g.id + 1) out.add(i);
  return out;
}

/** The tiles of the border guards and gates of a key's colour. */
export function gateTiles(s: AdventureState, w: World, colour: number): Set<number> {
  const out = new Set<number>();
  for (const o of s.objects) if (!o.removed && (o.type === 9 || o.type === 212) && o.subid === colour) out.add(visitTile(w, o));
  return out;
}

/**
 * What a boat at this tile opens (the owner: "if there's seafaring on the map, put a scout or two on a ship"): the coasts
 * the sea reaches that today's routes don't, each landing's surroundings (3 tiles) counted once, and what floats on the
 * way, by the same measure as above.
 */
export function sails(s: AdventureState, w: World, h: Hero, routes: Map<number, PathNode>, at: number): number {
  const cache = dayCache(s, w);
  const key = `${h.id}|s${at}`;
  const known = cache.get(key);
  if (known !== undefined) return known;
  // (A hero afloat there: the boat it would take, or one a shipyard would put there.)
  const sea = findPaths(w, s, { ...h, x: at % w.size, y: Math.floor(at / w.size) % w.size, z: Math.floor(at / (w.size * w.size)), boat: -1, movement: h.maxMovement }, false);
  const near = new Set<number>();
  const counted = new Set<number>();
  let v = 0;
  for (const j of sea.keys()) {
    const wet = w.map.tiles[j].terrain === Terrain.WATER;
    if (wet) {
      const o = w.visitable(s, j);
      if (o && !o.removed && o.type !== 8 && !counted.has(o.id)) (counted.add(o.id), (v += seenWorth(s, w, h, o)));
      continue;
    }
    if (routes.has(j)) continue;
    const x = j % w.size;
    const y = Math.floor(j / w.size) % w.size;
    const z = Math.floor(j / (w.size * w.size));
    for (let dy = -3; dy <= 3; dy++)
      for (let dx = -3; dx <= 3; dx++) {
        const k = w.index(x + dx, y + dy, z);
        if (k >= 0 && !routes.has(k) && w.map.tiles[k].terrain !== Terrain.WATER) near.add(k);
      }
  }
  for (const k of near) {
    if (!knows(s, h.owner, k)) v += SHROUD;
    const o = w.visitable(s, k);
    if (o && !o.removed && !counted.has(o.id)) (counted.add(o.id), (v += seenWorth(s, w, h, o)));
  }
  v *= OPEN;
  cache.set(key, v);
  return v;
}

/**
 * What an unexplored tile is worth as a place a rival's town may stand (FR_HIDDEN, the town's flag): one town for each
 * rival none of whose towns we have seen, spread over all the black land. Deluge, seed 2, 2026-11-04: Red's main hero,
 * 131,000 strong, had seen a third of the map and none of its rivals' towns; the fog was worth 10 a tile, its own mines
 * 10,000, and it stood at home from day 38 to the end.
 */
const HIDDEN = Number(env("FR_HIDDEN") ?? 40000);
// (Ten a tile, the old fog, against a town's 150,000 spread over 1,700 black tiles: the hero still kept to its mines.)
/** FR_ABLE: the main army's strength over the strongest it may meet at which unseen towns start to count (all at 2). */
export const ABLE = Number(env("FR_ABLE") ?? 0.5);
export const HIDDEN_WIN = env("PL_HIDDENWIN") !== "0";
const MORE_TOWNS = Number(env("PL_MORETOWNS") ?? 0.5);
const FOUND = 0.5;
/**
 * A black tile's worth to a kingdom without a town that has seen none it could take: the week ends it (conditions.ts),
 * so a town found is everything it has, spread over the black land. Long Live the Queen 2, 2026-11-21: an empty town
 * stood under a day from both heroes, behind a guard, unseen; they looked where the most fog lifted at 10 a tile, took
 * chests, and were out on day 7.
 */
export function townlessFog(s: AdventureState, w: World, player: number): number {
  const prize = townlessPrize(s, w, player);
  if (!prize) return 0;
  const d = darkAreas(s, w, player);
  let land = 0;
  for (let i = 0; i < d.label.length; i++) if (d.label[i] && !isBarren(w, i)) land++;
  return land ? prize / land : 0;
}
/** What finding a town is worth to a kingdom without one that has seen none it could take (else 0): a town's prize as the fog prices one unseen, and the armies that are lost without it. */
export function townlessPrize(s: AdventureState, w: World, player: number): number {
  if (!s.players[player]?.noTown) return 0;
  if (s.objects.some((o) => o.town && !o.removed && o.owner !== player && !(o.owner >= 0 && allied(s, o.owner, player)) && knows(s, player, visitTile(w, o)))) return 0;
  let armies = 0;
  for (const h of s.heroes) if (!h.removed && h.owner === player) armies += armyGold(w, h.army);
  return HIDDEN + armies;
}
/** PL_ROADS: the share of a town's prize a road running into the black land counts for, to a kingdom looking for a town (0: off). */
const ROADS = Number(env("PL_ROADS") ?? 0.5);
/**
 * A road seen to run on into the black land from this tile (a road tile with unseen ground within two tiles): roads
 * lead to towns, and a player without one follows them. In five of the campaigns' townless starts (Playing with Fire
 * 2 and 3, Festival of Life 4, Elixir of Life 1, Birth of a Barbarian 1; 2026-11-21) a road ran from the hero to a town
 * one to three days off; the computer looked where the most fog lifted, off the road, and never saw the town.
 */
export function roadAhead(s: AdventureState, w: World, player: number, i: number): number {
  if (!ROADS || !w.map.tiles[i]?.road) return 0;
  const prize = townlessPrize(s, w, player);
  if (!prize) return 0;
  const N = w.size, A = N * N;
  const x = i % N, y = Math.floor((i % A) / N), z = Math.floor(i / A);
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const nx = x + dx, ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
    if (!knows(s, player, z * A + ny * N + nx)) return ROADS * prize;
  }
  return 0;
}

export function hiddenTowns(s: AdventureState, w: World, player: number, main: number): number {
  if (!HIDDEN) return 0;
  const lost = townlessFog(s, w, player);
  if (lost) return lost;
  // (Found, a town is worth its prize only to an army that can take it: none at half the strongest army it may meet,
  // all of it at twice. Priced in full from day 1, the fog drew the main hero off its mines and guards: 1v1 S 39-53; from
  // par, three main armies at par on Darwin's Prize saw no rival town by day 99; from half: 1v1 54-35, Darwin a player out.)
  const foe = strongestFoe(s, w, player);
  const able = foe > 0 ? Math.min(1, Math.max(0, (main / foe - ABLE) / (2 - ABLE))) : 1;
  if (!able) return 0;
  const seen = new Set<number>();
  for (const o of s.objects) if (o.type === Obj.TOWN && !o.removed && o.owner >= 0 && knows(s, player, visitTile(w, o))) seen.add(o.owner);
  const rivals = s.players.filter((p) => p.alive && p.color !== player && !allied(s, p.color, player));
  // (PL_HIDDENWIN, on; 0: as before 2026-11-13: a rival one of whose towns we know may hold more in the black land
  // (MORE_TOWNS of a town each), and a town found is worth the chance of winning it moves once taken (kingdom/win.ts:
  // its income ours and no longer the rival's), at a coin's toss that it is there and falls. Shadow Valleys seed 2 at
  // Hard, loop 96: Red, 800,000 against Blue's 260,000, had never seen Blue's home town in the middle of the map by day
  // 92 nor its other town by day 106, a sixth of the land black; the fog was worth 10 a tile from the day one town of
  // Blue's was known and about 60 before, its six heroes ran errands worth 900 to 10,000, and the main army itself
  // walked four days to look.)
  const count = (p: { color: number }) => (!seen.has(p.color) ? 1 : HIDDEN_WIN ? MORE_TOWNS : 0);
  const hidden = rivals.reduce((a, p) => a + count(p), 0);
  if (!hidden) return 0;
  // (A town unseen is worth what one of ours makes, its flag and its weeks of income and troops: rivals.ts townPrize.)
  const ours = s.objects.filter((o) => o.town && !o.removed && o.owner === player);
  const each = ours.length ? ours.reduce((a, o) => a + townPrize(s, w, player, o, HIDDEN), 0) / ours.length : HIDDEN;
  const d = darkAreas(s, w, player);
  let black = 0;
  for (let k = 1; k < d.size.length; k++) black += d.size[k];
  if (!black) return 0;
  if (WIN && HIDDEN_WIN && ours.length) {
    // (Over the black land alone: under ground most of the black is rock, where no town stands.)
    let land = 0;
    for (let i = 0; i < d.label.length; i++) if (d.label[i] && !isBarren(w, i)) land++;
    black = Math.max(1, land);
    const win = winOf(s, w, player);
    const inc = ours.reduce((a, o) => a + townDaily(s, w, o), 0) / ours.length;
    const found = rivals.reduce((a, p) => a + (count(p) * (win.after({ income: inc, rival: p.color, rivalIncome: -inc }) - win.after({}))) / win.dArmy, 0);
    if (env("FR_DEBUG")) note(s, player, `  black land ${black} tiles: ${Math.round((able * hidden * each) / black)} a tile by towns, ${Math.round((able * FOUND * found) / black)} by the win (able ${able.toFixed(2)}, hidden ${hidden})`);
    return Math.max((able * hidden * each) / black, (able * FOUND * found) / black);
  }
  return (able * hidden * each) / black;
}

/**
 * A hero's route map: every tile it can get to, with the cost in its own movement points, by every way of travel the
 * map holds, over as many legs as it takes (movement.ts Legs): on foot, through the ways `through` opens, past
 * teleports, by a boat that lies in its reach or one from a shipyard (ours, or a map shipyard a visit flags, whoever
 * holds it now), ashore again on any coast, on to the next boat; through a whirlpool, and out of a monolith with
 * several exits by each of them. The one entry for a hero's far routes: what is not on it, no plan is made for.
 *
 * Boarding and landing each take the rest of the day; a boat from a yard is boarded the day the yard is reached
 * (`yards`: the water it sails from -> the yard; the walk goes to the yard's gate and orders the boat there). The walk
 * stops at each change (`boardings`, `landings`) and the next look goes on from there.
 *
 * Before 2026-11-21 this was one sea leg bolted onto the walk (`voyage`: the two nearest boats or a shipyard of ours
 * with the gold in hand, then the walk from at most twenty landings). The reach audit (sim reachaudit.ts) over the 228
 * bundled maps: on 95 of them some seat's route map lacked towns the rules reach, 82 by a shipyard not yet ours, 21 by
 * a second sea leg or a boat further off, 10 by a monolith with several exits, 6 by a whirlpool. PL_VOYAGE=0: on foot.
 */
const VOYAGE = env("PL_VOYAGE") !== "0";
/** PL_ANYYARD=0: only shipyards of ours count (as before). */
const ANY_YARD = env("PL_ANYYARD") !== "0";
export interface Routes { paths: Map<number, PathNode>; landings?: Set<number>; boardings?: Set<number>; yards?: Map<number, number>; summon?: number }

/** Within the three tiles around a yard's gate where its boats are put (rules.ts boatSpot). */
const near = (i: number, gate: number, n: number) => Math.abs((i % n) - (gate % n)) <= 3 && Math.abs((Math.floor(i / n) % n) - (Math.floor(gate / n) % n)) <= 3;
/** A boat was built: the day's yards are read again. */
export const yardsChanged = (w: World) => void (perGame(w, "yards", () => ({ day: -1, by: new Map<number, Map<number, number>>() })).day = -1);
/** The shipyards a hero of this player may sail from: the gate's tile -> the water its boat is put on (once a day per game). */
function yardsOf(s: AdventureState, w: World, player: number): Map<number, number> {
  const memo = perGame(w, "yards", () => ({ day: -1, by: new Map<number, Map<number, number>>() }));
  if (memo.day !== s.day) (memo.by.clear(), (memo.day = s.day));
  let out = memo.by.get(player);
  if (out) return out;
  memo.by.set(player, (out = new Map()));
  for (const o of s.objects) {
    if (o.removed || isAirshipYard(o)) continue;
    const ours = o.owner === player;
    // (A map shipyard is flagged by the visit that orders the boat, whoever held it; a town's is ours with the town.)
    if (o.type === Obj.SHIPYARD ? !(ours || (ANY_YARD && !(o.owner >= 0 && allied(s, o.owner, player)))) : !(o.town && ours && o.town.built.includes(B.SHIPYARD))) continue;
    const gate = visitTile(w, o);
    // (A free boat already lies at this yard: that one is boarded, no second is ordered. The yard puts the next boat
    // on the next free water (rules.ts boatSpot), often nearer the gate than the boat that lies there, so the route
    // took the yard again: Carpe Diem seed 1, 2026-11-22, Green's main army of 29,000 built a boat at shipyard 242
    // on day 29 and then stood at its gate "waiting for a boat's price" until day 49, the boat two tiles off.)
    if (gate >= 0 && s.objects.some((b) => b.type === 8 && !b.removed && b.carriedBy === undefined && !isAirship(b) && b.z === o.z && near(visitTile(w, b), gate, w.size))) continue;
    const spot = gate >= 0 ? boatSpot(s, w, o) : -1;
    if (spot >= 0 && !w.heroAt[spot] && !boatAt(w, s, spot)) out.set(gate, spot);
  }
  return out;
}

export function legsOf(s: AdventureState, w: World, h: Hero): Legs {
  const day = Math.max(1, h.maxMovement);
  const [land, sea] = [Math.max(1, dayPool(w, s, h, false)), Math.max(1, dayPool(w, s, h, true))];
  // (A step in the other element costs its share of that element's day, in the hero's own day's points.)
  const rate: [number, number] = h.boat === undefined ? [1, land / sea] : [sea / land, 1];
  return { dayEnd: (cost) => (cost <= h.movement ? h.movement : h.movement + Math.ceil((cost - h.movement) / day) * day), yards: yardsOf(s, w, h.owner), rate };
}

/**
 * PL_REVISIT (0: as before 2026-11-26): the routes of a hero standing on a monolith, a gate or a whirlpool begin through
 * it as well, as a player presses Space there. A route never followed the teleport under its start, so a hero on a
 * two-way monolith's far side had no way back: [HotA] Province, the owner's seat (Green), seed 1, 2026-11-26: the main hero
 * went through the monolith on day 18 with 22,500, turned down the guard beyond, and said "nothing worth the walk"
 * eleven days running on the exit, 15,000 of troops waiting in its town on the near side. `revisit` false: not this
 * time (the walker has been through once today).
 */
const REVISIT = env("PL_REVISIT") !== "0";
export function routesOf(s: AdventureState, w: World, h: Hero, through?: (i: number, cost: number) => boolean, enough?: (i: number, cost: number) => boolean, revisit = true): Routes {
  if (!VOYAGE || h.airship) return { paths: findPaths(w, s, h, false, through, true, enough) };
  const legs = legsOf(s, w, h);
  if (revisit && seatOn(REVISIT, h.owner, "REVISIT")) legs.revisit = true;
  const paths = findPaths(w, s, h, false, through, true, enough, legs);
  const start = w.index(h.x, h.y, h.z);
  const wet = (i: number, n: PathNode) => (i === start ? h.boat !== undefined : w.map.tiles[i].terrain === Terrain.WATER && !n.passOnly);
  let landings: Set<number> | undefined, boardings: Set<number> | undefined, yards: Map<number, number> | undefined;
  for (const [j, n] of paths) {
    const p = n.prev >= 0 ? paths.get(n.prev) : undefined;
    if (!p) continue;
    const [a, b] = [wet(n.prev, p), wet(j, n)];
    if (a && !b) (landings ??= new Set()).add(j);
    else if (!a && b) {
      (boardings ??= new Set()).add(j);
      const yard = legs.yards?.get(n.prev) === j && !boatAt(w, s, j) ? w.visitable(s, n.prev) : undefined;
      if (yard) ((yards ??= new Map()).set(j, yard.id), boardings.add(n.prev));
    }
  }
  return { paths, landings, boardings, yards };
}

