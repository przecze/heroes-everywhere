// Hero movement on the adventure map, per heroes.thelazy.net/index.php/Movement.
import { skillFactor, specialtyCreatureSpeed, specialtyValue } from "../specialty.ts";
import { LOGISTICS, NAVIGATION, skillLevel } from "../skills.ts";
import { bonus, hasBonus } from "./artifacts.ts";
import type { AdventureState, Hero, Pos } from "./types.ts";
import { Terrain, type World, exitPassable, isRevealed } from "./world.ts";
import { closedFrom } from "./entranceSides.ts";
import { favorableWinds } from "./grounds.ts";

/** Daily movement by the speed of the slowest creature (0..11+). */
const BASE_MOVEMENT = [1300, 1360, 1430, 1500, 1560, 1630, 1700, 1760, 1830, 1900, 1960, 2000];

// dirt, sand, grass, snow, swamp, rough, subterranean, lava, water, rock, highlands, wasteland
const TERRAIN_COST = [100, 150, 100, 150, 175, 125, 100, 100, 100, 100, 100, 125];
const ROAD_COST = [0, 75, 65, 50];
const WASTELAND = 11;

const NATIVE_TERRAIN: Record<string, number> = {
  castle: Terrain.GRASS,
  rampart: Terrain.GRASS,
  tower: Terrain.SNOW,
  inferno: Terrain.LAVA,
  necropolis: Terrain.DIRT,
  dungeon: Terrain.SUBTERRANEAN,
  stronghold: Terrain.ROUGH,
  fortress: Terrain.SWAMP,
  // HotA: Conflux moved to the highlands; the new towns' homes.
  conflux: 10,
  cove: Terrain.SWAMP,
  factory: 11,
  bulwark: Terrain.SNOW,
};

/** Daily movement at sea, whatever the army. */
export const BOAT_MOVEMENT = 1500;

/**
 * HotA's Airship (a boat, subtype 100; heroes.thelazy.net Airship): it flies over land, water and
 * obstacles, every step at the plain 100 (VCMI's airship layer), on the army's land movement; it
 * stops only over clear land, its hero visits, meets and attacks nothing while aboard, and boarding
 * or landing takes the rest of the day as a boat's.
 */
export const AIRSHIP = 100;
export const isAirship = (o: { type: number; subid: number }) => o.type === 8 && o.subid === AIRSHIP;
/** At sea in a boat (not flying an airship). */
export const sailing = (h: Hero) => h.boat !== undefined && !h.airship;

/**
 * Brings every hero's `maxMovement` (a full day's points, what the panels show and digging asks for) up
 * to date after whatever changed it: a stack or an artifact gained or lost, a boat boarded.
 */
export function refreshMovement(s: AdventureState, w: World) {
  for (const h of s.heroes) if (!h.removed) h.maxMovement = maxMovement(w, h);
}

export function maxMovement(w: World, h: Hero): number {
  return sailing(h) ? seaMovement(w, h) : landMovement(w, h);
}

/** A full day's points at sea (Navigation, the sea artifacts and specialties, Lighthouses). */
export function seaMovement(w: World, h: Hero): number {
  return Math.floor(BOAT_MOVEMENT * (1 + NAVIGATION[skillLevel(h.skills, "navigation")] * skillFactor(h, "navigation"))) + bonus(h, "MOVEMENT", "heroMovementSea") + (skillLevel(h.skills, "navigation") ? specialtyValue(h, "MOVEMENT", "heroMovementSea") : 0) + 500 * (w.lighthouses[h.owner] ?? 0);
}

/** A full day's points on land (the slowest stack, Logistics, the land artifacts, Stables). */
export function landMovement(w: World, h: Hero): number {
  // heroes.thelazy.net Movement: speed artifacts, Sir Mullich and native terrain don't count, a creature specialty does.
  const speeds = h.army.filter((x) => x).map((x) => w.creatures[x!.creature].speed + specialtyCreatureSpeed(h, x!.creature));
  const slowest = speeds.length ? Math.min(...speeds) : 11;
  // Stables (HotA): +300 a day for the rest of the week.
  const stables = h.stablesWeek === w.week ? 300 : 0;
  return Math.floor(BASE_MOVEMENT[Math.min(11, Math.max(0, slowest))] * (1 + LOGISTICS[skillLevel(h.skills, "logistics")] * skillFactor(h, "logistics"))) + bonus(h, "MOVEMENT", "heroMovementLand") + stables;
}

/**
 * Sets a hero's day: both pools as the day begins (or the hero is hired) and today's points from the
 * one it stands in. The Admiral's Hat carries points over between them by these, so a swap of troops
 * or boots during the day changes nothing (HotA 1.4.0 "Fixed a bug where a player could abuse the
 * Admiral's Hat for endless movement points"; heroes.thelazy.net Admiral's Hat: "MPbas cannot be
 * changed during the day").
 */
export function startDay(w: World, s: AdventureState, h: Hero) {
  h.pools = { day: s.day, land: landMovement(w, h), sea: seaMovement(w, h) };
  h.movement = h.maxMovement = sailing(h) ? h.pools.sea : h.pools.land;
}

/** Today's full pool on land or at sea, as fixed when the day began. */
export function dayPool(w: World, s: AdventureState, h: Hero, sea: boolean): number {
  if (h.pools?.day === s.day) return sea ? h.pools.sea : h.pools.land;
  return sea ? seaMovement(w, h) : landMovement(w, h);
}

/** Penalty-free terrain: every creature in the army is native to it. */
function nativeTo(w: World, h: Hero, terrain: number): boolean {
  const army = h.army.filter((x) => x);
  return army.length > 0 && army.every((x) => NATIVE_TERRAIN[w.creatures[x!.creature].faction] === terrain);
}

const TERRAIN_NAMES = ["dirt", "sand", "grass", "snow", "swamp", "rough", "subterra", "lava", "water", "rock", "highlands", "wasteland"];

/**
 * What a hero's steps cost doesn't change while the pathfinder runs (its flight, water walking and
 * the cost of each terrain): worked out once per findPaths, not again on every step (they read the
 * hero's artifacts; on a big map the AI's routes spent half its time there).
 */
let memo: { w: World; s: AdventureState; h: Hero; fly: number; ww: number; terrain: number[] } | null = null;

function terrainCost(w: World, h: Hero, terrain: number): number {
  if (memo && memo.h === h && memo.w === w) return (memo.terrain[terrain] ??= terrainCostOf(w, h, terrain));
  return terrainCostOf(w, h, terrain);
}

function terrainCostOf(w: World, h: Hero, terrain: number): number {
  const c = TERRAIN_COST[terrain] ?? 100;
  // A Trailblazer guides the hero through the wasteland this week: 75 a tile, natives and
  // Pathfinding too (the mod's "down to 75%"; heroes.thelazy.net's Movement page).
  if (terrain === WASTELAND && bonus(h, "WASTELAND_GUIDE")) return 75;
  // At sea Pathfinding counts for nothing (the wiki's table names the land terrains only).
  if (terrain === Terrain.WATER) return c;
  // No penalty: plain ground, an army all native to it, Nomads in the army on sand. Pathfinding
  // still lowers it below 100 in HotA.
  const name = TERRAIN_NAMES[terrain];
  const plain = c <= 100 || nativeTo(w, h, terrain) || h.army.some((x) => x && w.creatures[x.creature]?.abilities.some((b) => b.type === "NO_TERRAIN_PENALTY" && b.subtype === name));
  return penalised(h, plain ? 100 : c);
}

/**
 * A land terrain's cost (100, or its penalty) after Pathfinding, Wayfarer's Boots and Ergon. HotA's
 * Pathfinding (heroes.thelazy.net Pathfinding): 25 points off a tile per level, down to 95 / 90 / 85,
 * on every land terrain, the plain ones too (Dirt, Grass, Lava, Subterranean, Highlands 95 / 90 / 85%).
 * Wayfarer's Boots take off the whole penalty.
 */
function penalised(h: Hero, c: number): number {
  const p = skillLevel(h.skills, "pathfinding");
  // Ergon (HotA): 10 points less on every terrain (heroes.thelazy.net Ergon: at Expert Pathfinding 90
  // on swamp and 75 on all other terrain types, against 100 and 85).
  const ergon = specialtyValue(h, "ROUGH_TERRAIN_DISCOUNT") ? 10 : 0;
  return Math.max(100 - 5 * p - ergon, c - 25 * p - bonus(h, "ROUGH_TERRAIN_DISCOUNT") - ergon);
}

/** Cost of one step; the tile left decides, except road<->terrain where the terrain tile does. */
export function stepCost(w: World, h: Hero, from: Pos, to: Pos, straight = false): number {
  const a = w.tile(from)!;
  const b = w.tile(to)!;
  let c: number;
  if (a.road && b.road) c = ROAD_COST[a.road];
  else if (a.road) c = terrainCost(w, h, b.terrain);
  else if (b.road) c = terrainCost(w, h, a.terrain);
  else c = terrainCost(w, h, a.terrain);
  const diagonal = !straight && from.x !== to.x && from.y !== to.y;
  return diagonal ? Math.floor(c * 1.414) : c;
}

/** Can the hero still take this step today? Includes the last-diagonal-step exception. */
// Fly / Water Walk from a spell cast today, or for good from Angel Wings / Boots of Levitation.
const flyingOf = (s: AdventureState, h: Hero) => (h.boat !== undefined ? 0 : hasBonus(h, "FLYING_MOVEMENT") ? 100 : h.fly?.day === s.day ? h.fly.efficiency : 0);
const waterWalkingOf = (s: AdventureState, h: Hero) => (h.boat !== undefined ? 0 : hasBonus(h, "WATER_WALKING") ? 100 : h.waterWalk?.day === s.day ? h.waterWalk.efficiency : 0);
const flying = (s: AdventureState, h: Hero) => (memo && memo.h === h && memo.s === s ? memo.fly : flyingOf(s, h));
const waterWalking = (s: AdventureState, h: Hero) => (memo && memo.h === h && memo.s === s ? memo.ww : waterWalkingOf(s, h));

/**
 * A tile the hero may cross today only thanks to Fly (water and obstacles, not rock)
 * or Water Walk (water), but not stop on.
 */
export function passOnly(w: World, s: AdventureState, h: Hero, i: number): boolean {
  if (h.airship) return !airshipStop(w, s, i);
  if (h.boat !== undefined) return false;
  const water = isWater(w, i);
  // A map event on the water is no object to them: it fires for boats only (HotA 1.5.0).
  const clear = !w.visitBy[i] || (water && s.objects[w.visitBy[i] - 1]?.type === EVENT);
  if (flying(s, h)) return (water || w.blocked(i)) && w.map.tiles[i].terrain !== Terrain.ROCK && clear && !w.heroAt[i];
  if (waterWalking(s, h)) return water && clear && !w.heroAt[i];
  return false;
}

/** Where an airship may stop (and its hero step down): clear land, no object, guard or hero there. */
export function airshipStop(w: World, s: AdventureState, i: number): boolean {
  const t = w.map.tiles[i].terrain;
  return t !== Terrain.WATER && t !== Terrain.ROCK && !w.blocked(i) && !isStop(w, s, i) && !w.guardedBy[i];
}

/**
 * Cost of a step with today's spells: Fly and Water Walk add their penalty to the plain 100 (the
 * spell's 60/60/80/100 "efficiency" is a 40/40/20/0% penalty: 140, 120 or 100 a tile, 197, 169 or
 * 141 diagonally, as heroes.thelazy.net's Movement table and VCMI); Fly never costs more than the
 * ground under it (roads, Pathfinding).
 */
export function moveCost(w: World, s: AdventureState, h: Hero, from: Pos, to: Pos): number {
  const base = stepCost(w, h, from, to);
  const diagonal = from.x !== to.x && from.y !== to.y;
  if (h.airship) return Math.min(base, diagonal ? 141 : 100);
  if (sailing(h) && favorableWinds(w, w.index(from.x, from.y, from.z)) && favorableWinds(w, w.index(to.x, to.y, to.z))) return Math.floor((base * 2) / 3);
  const penalty = (eff: number) => Math.floor((200 - eff) * (diagonal ? 1.414 : 1));
  const fly = flying(s, h);
  const i = w.index(to.x, to.y, to.z);
  const ww = waterWalking(s, h);
  // Over water with both spells the better one counts (HotA 1.7.0: "the penalty for Fly on water is
  // not used if the more effective Water Walk is also cast").
  const wet = ww && isWater(w, i) ? penalty(ww) : Infinity;
  if (fly) return Math.min(wet, passOnly(w, s, h, i) ? penalty(fly) : Math.min(base, penalty(fly)));
  if (wet < Infinity) return wet;
  return base;
}

/**
 * What a step takes from the hero's `points`, or -1 when it can't be taken today. The original's
 * diagonal exception (heroes.thelazy.net Movement): with fewer points than a diagonal step but at
 * least a straight one's, the hero still steps diagonally and pays a straight step. The original's
 * check forgot roads and the army's nativity; HotA 1.7.3 counts every modifier ("Fixed a hero last
 * step cost bug", its changelog), so the cheap diagonal is always the day's last step.
 */
export function stepPrice(w: World, s: AdventureState, h: Hero, from: Pos, to: Pos, points: number): number {
  const cost = moveCost(w, s, h, from, to);
  if (points >= cost) return cost;
  const diagonal = from.x !== to.x && from.y !== to.y;
  const magic = h.airship || flying(s, h) || (waterWalking(s, h) && isWater(w, w.index(to.x, to.y, to.z)));
  if (diagonal && !magic) {
    const straight = stepCost(w, h, from, to, true);
    if (points >= straight) return straight;
  }
  return -1;
}

/**
 * Can the hero still take one step today, anywhere it may go (`onlyExplored`: as its player sees the map)? A few
 * points left that buy no step on the hero's ground don't count (2026-11-03: End turn asked about a hero who could
 * not move a single tile).
 */
export function canStepToday(w: World, s: AdventureState, h: Hero, onlyExplored = true): boolean {
  if (h.movement <= 0) return false;
  const paths = findPaths(w, s, h, onlyExplored);
  let start = -1;
  for (const [i, n] of paths) if (n.prev === -1) start = i;
  if (start < 0) return false;
  for (const [i, n] of paths) if (n.prev === start && stepsToday(w, s, h, [start, i]) >= 1) return true;
  return false;
}

/**
 * Beyond HotA (EXTRAS throughGarrisons, the owner 2026-11-03): a garrison of the hero's own player, unguarded and with no
 * hero in it, that a route may run through instead of stopping at (pass it to findPaths as `through`); and an open gate.
 */
export function garrisonPass(w: World, s: AdventureState, h: Hero, i: number): boolean {
  const v = w.visitBy[i];
  const o = v ? s.objects[v - 1] : undefined;
  if (!o || w.guardedBy[i] || w.heroAt[i]) return false;
  // (And a Border Gate whose key the player holds, a Quest Gate once opened: the visit only steps the hero onto it
  // (visitPlaces.ts visitGrave), so the walk goes on through, as the original's does. The computer's routes ended at
  // every gate: with the key in hand the gate itself stayed a target worth all the land behind it, and its heroes
  // walked from gate to gate for weeks. Grave Robber (Crag Hack 4), 2026-11-21, census: Septienna, days 2-28.)
  if (o.type === 212 && o.subid !== 1001) return o.subid === 1000 ? !!o.data?.opened : !!s.players[h.owner]?.keys?.includes(o.subid);
  return (o.type === 33 || o.type === 219) && o.owner === h.owner;
}

/** How many steps of a route (hero's tile first) today's movement takes. */
export function stepsToday(w: World, s: AdventureState, h: Hero, path: readonly number[]): number {
  let points = h.movement;
  let k = 1;
  for (; k < path.length; k++) {
    const price = stepPrice(w, s, h, pos(w, path[k - 1]), pos(w, path[k]), points);
    if (price < 0) break;
    points -= price;
  }
  return k - 1;
}

/**
 * Which day each step of a route is walked on (0 today, 1 tomorrow...; the first entry, the hero's
 * own tile, 0): today's points first, then a full day's each day after.
 */
export function stepDays(w: World, s: AdventureState, h: Hero, path: readonly number[]): number[] {
  const full = Math.max(1, h.maxMovement ?? h.movement);
  const days = [0];
  let points = h.movement;
  let day = 0;
  for (let k = 1; k < path.length; k++) {
    let price = stepPrice(w, s, h, pos(w, path[k - 1]), pos(w, path[k]), points);
    if (price < 0) {
      day++;
      points = full;
      price = Math.max(0, stepPrice(w, s, h, pos(w, path[k - 1]), pos(w, path[k]), points));
    }
    points = Math.max(0, points - price);
    days.push(day);
  }
  return days;
}

/** On which of the hero's turns the walk ends: 1 today, 2 tomorrow... (as stepDays, the arrows' colours). */
export function turnsAway(w: World, s: AdventureState, h: Hero, path: readonly number[]): number {
  return 1 + (stepDays(w, s, h, path).at(-1) ?? 0);
}

const pos = (w: World, i: number): Pos => ({ x: i % w.size, y: Math.floor(i / w.size) % w.size, z: Math.floor(i / (w.size * w.size)) });

export interface PathNode {
  cost: number;
  prev: number;
  /** Crossed by Fly / Water Walk: the path may go over it but not end there. */
  passOnly?: boolean;
}

/**
 * A journey of several legs (the computer's far routes: plan/unlock.ts routesOf): the search goes on past a boarding and
 * a landing, each at the day's end, so one route map holds the walk to a boat, the sea, the far shore and the next sea
 * after it. Also from a shipyard's gate onto the water where its boat is put, and through a whirlpool or a monolith
 * with several exits to each of them (the rules pick one at random: the far sides are all on the map, the walk learns
 * which it got).
 */
export interface Legs {
  /** The cost the journey goes on at after a boarding or a landing made at `cost`: the end of that day. */
  dayEnd: (cost: number) => number;
  /** Shipyards whose boat the journey may sail in: the gate's tile -> the water its boat is put on. */
  yards?: Map<number, number>;
  /** What a boat from a yard costs in movement: the day it is boarded on is the next. */
  yardCost?: number;
  /** A step's cost on foot and at sea, as a share of the hero's own day (its day at sea is not its day on land). */
  rate?: [number, number];
  /** The journey may begin through the monolith, gate or whirlpool the hero stands on (the rules' revisit, a player's
   * Space bar): the plan's walker enters it again before the walk (plan/heroes.ts go). */
  revisit?: boolean;
}

/**
 * Dijkstra from the hero over passable tiles. Visitable objects, guarded
 * tiles and other heroes end a path; you can step onto them but not through.
 * `through`: stops the route may carry on past (the AI planning beyond today: guards it can beat), told the
 * tile and the cost of getting there.
 * `beyond`: routes go on from a teleport's exit (the AI weighing what lies past a monolith or a
 * gate; walked, the hero stops at the entrance, is carried over and goes on from there).
 * `enough`: asked of each tile as its cost is settled (cheapest first); true ends the search there
 * (the AI's far search, once nothing further could be worth the walk). The tiles not yet settled
 * come back with their costs so far.
 */
export function findPaths(w: World, s: AdventureState, h: Hero, onlyExplored = false, through?: (i: number, cost: number) => boolean, beyond = false, enough?: (i: number, cost: number) => boolean, legs?: Legs): Map<number, PathNode> {
  const outer = memo;
  memo = { w, s, h, fly: flyingOf(s, h), ww: waterWalkingOf(s, h), terrain: [] };
  depth++;
  try {
    return searchPaths(w, s, h, onlyExplored, through, beyond, enough, h.airship ? undefined : legs);
  } finally {
    memo = outer;
    depth--;
  }
}

/**
 * A search's working arrays, a tile apiece, kept between searches (one set per nesting depth: a
 * `through` test may search too). A tile's entries count only when its stamp is this search's.
 */
const scratch: { seen: Int32Array; done: Int32Array; cost: Float64Array; prev: Int32Array; pass: Uint8Array; gen: number }[] = [];
let depth = 0;
/** The search's queue, one per nesting depth as `scratch`. */
const heaps: MinHeap[] = [];

/**
 * Whether a tile is within the hero's patrol (always, for a hero without one or played by a person: as VCMI, the patrol
 * binds only the computer). A patrol of 0 keeps the hero where it stands.
 */
export function inPatrol(s: AdventureState, h: Hero, i: number, size: number): boolean {
  const p = h.patrol;
  if (!p || s.players[h.owner]?.controller !== "ai") return true;
  const z = Math.floor(i / (size * size));
  return z === p.z && Math.abs((i % size) - p.x) + Math.abs((Math.floor(i / size) % size) - p.y) <= p.r;
}

/**
 * The hero as the search moves it (on foot or afloat, Legs): what its steps cost is worked out once per search
 * (its flight, water walking, each terrain's cost: they read the hero's artifacts and army) and read from here on
 * every step.
 */
interface Mover {
  h: Hero;
  airship: boolean;
  boat: boolean;
  sail: boolean;
  fly: number;
  ww: number;
  terrain: number[];
}

const moverOf = (s: AdventureState, h: Hero): Mover => ({ h, airship: !!h.airship, boat: h.boat !== undefined, sail: sailing(h), fly: flyingOf(s, h), ww: waterWalkingOf(s, h), terrain: [] });

function searchPaths(w: World, s: AdventureState, h: Hero, onlyExplored: boolean, through: ((i: number, cost: number) => boolean) | undefined, beyond: boolean, enough?: (i: number, cost: number) => boolean, legs?: Legs): Map<number, PathNode> {
  const start = w.index(h.x, h.y, h.z);
  // (Several legs: the hero as it walks and as it sails, whichever the tile it goes on from asks for.)
  const onFoot = !legs || h.boat === undefined ? h : ({ ...h, boat: undefined } as Hero);
  const atSea = !legs || h.boat !== undefined ? h : ({ ...h, boat: -1 } as Hero);
  const [footRate, seaRate] = legs?.rate ?? [1, 1];
  if (start < 0) return new Map([[start, { cost: 0, prev: -1 }]]);
  // (The same numbers as moveCost / passOnly / enterable give, by tile index and with the hero's costs read once:
  // these run for every step of every search, the computer's largest single cost.)
  const footM = moverOf(s, onFoot);
  const seaM = atSea === onFoot ? footM : moverOf(s, atSea);
  const tiles = w.map.tiles;
  const { visitBy, heroAt, guardedBy, teleportTo, teleportMany, size } = w;
  const objects = s.objects;
  const water = (j: number) => tiles[j].terrain === Terrain.WATER;
  const terrainOf = (m: Mover, t: number) => (m.terrain[t] ??= terrainCostOf(w, m.h, t));
  const passOver = (m: Mover, j: number): boolean => {
    if (m.airship) return !airshipStop(w, s, j);
    if (m.boat || (!m.fly && !m.ww)) return false;
    const wet = water(j);
    // A map event on the water is no object to them: it fires for boats only (HotA 1.5.0).
    const clear = !visitBy[j] || (wet && objects[visitBy[j] - 1]?.type === EVENT);
    if (m.fly) return (wet || w.blocked(j)) && tiles[j].terrain !== Terrain.ROCK && clear && !heroAt[j];
    return wet && clear && !heroAt[j];
  };
  const stepOf = (m: Mover, i: number, j: number, diagonal: boolean, over: boolean): number => {
    const a = tiles[i];
    const b = tiles[j];
    let c: number;
    if (a.road && b.road) c = ROAD_COST[a.road];
    else if (a.road) c = terrainOf(m, b.terrain);
    else c = terrainOf(m, a.terrain);
    const base = diagonal ? Math.floor(c * 1.414) : c;
    if (m.airship) return Math.min(base, diagonal ? 141 : 100);
    if (m.sail && favorableWinds(w, i) && favorableWinds(w, j)) return Math.floor((base * 2) / 3);
    const wet = m.ww && water(j) ? Math.floor((200 - m.ww) * (diagonal ? 1.414 : 1)) : Infinity;
    if (m.fly) {
      const p = Math.floor((200 - m.fly) * (diagonal ? 1.414 : 1));
      return Math.min(wet, over ? p : Math.min(base, p));
    }
    if (wet < Infinity) return wet;
    return base;
  };
  // A player's routes stay on explored tiles (VCMI: unexplored tiles are blocked to the pathfinder), and so do
  // all routes in a player's view (the computer's turn is played on one: aiView.ts).
  const sightOwner = s.viewer !== undefined && (s.players[s.viewer]?.revealed.length ?? 0) > 0 ? s.viewer : h.owner;
  const explored = (onlyExplored || s.viewer !== undefined) && (s.players[sightOwner]?.revealed.length ?? 0) > 0;
  // (The computer remembers the ground it saw (plan/mind.ts known): a Necropolis's Cover of Darkness takes the land
  // around its town out of the view every morning, and routes that stopped at its edge left the town unreachable.)
  const known = explored ? s.players[sightOwner]?.aiFresh?.known : undefined;
  const revealed = s.players[sightOwner]?.revealed;
  const unknown = (j: number) => !(revealed && ((revealed[j >> 5] >>> (j & 31)) & 1) === 1) && !(known && ((known[j >> 5] >>> (j & 31)) & 1) === 1);
  // The patrol (inPatrol): only a computer's hero's.
  const patrol = h.patrol && s.players[h.owner]?.controller === "ai" ? h.patrol : undefined;
  const outside = (j: number) => !!patrol && !(Math.floor(j / (size * size)) === patrol.z && Math.abs((j % size) - patrol.x) + Math.abs((Math.floor(j / size) % size) - patrol.y) <= patrol.r);
  // (See the note at `far` below.)
  const watchFar = !!through && !h.airship && s.players[h.owner]?.controller !== "human";
  const n = w.levels * size * size;
  let b = scratch[depth];
  if (!b || b.seen.length !== n) b = scratch[depth] = { seen: new Int32Array(n), done: new Int32Array(n), cost: new Float64Array(n), prev: new Int32Array(n), pass: new Uint8Array(n), gen: 0 };
  const g = ++b.gen;
  const { seen, done, cost: costOf, prev: prevOf, pass } = b;
  // (The tiles in the order first reached: the routes come back in that order.)
  const order: number[] = [];
  const reach = (j: number, c: number, p: number, over: boolean) => {
    if (seen[j] !== g) {
      seen[j] = g;
      order.push(j);
    }
    costOf[j] = c;
    prevOf[j] = p;
    pass[j] = over ? 1 : 0;
  };
  reach(start, 0, -1, false);
  const open = heaps[depth] ?? (heaps[depth] = new MinHeap());
  open.clear();
  open.push(0, start);
  while (open.size) {
    const cost = open.topKey();
    const i = open.pop();
    if (done[i] === g) continue;
    done[i] = g;
    if (enough?.(i, cost)) break;
    // A teleport entrance continues at its exit (not for an airship: nothing is entered from the air). Not one a monster
    // guards: stepping on it is the fight, and only a won fight carries the hero through (a route past a guarded
    // Subterranean Gate led a player's computer rival's main army, 39,000 strong, into 39 Minotaur Kings, 2026-10-28).
    const exit = (i !== start || !!legs?.revisit) && !h.airship && (!guardedBy[i] || !!through?.(i, cost)) ? teleportTo[i] - 1 : -1;
    // (Afloat here: the start as the hero is, any other tile by its water, unless flown or walked over by magic.)
    const afloat = legs ? (i === start ? h.boat !== undefined : water(i) && !pass[i]) : h.boat !== undefined;
    const m = afloat ? seaM : footM;
    // Several exits (a whirlpool, a monolith of many): the journey goes on from each the player knows.
    const many = legs && (i !== start || !!legs.revisit) && !pass[i] && (!guardedBy[i] || !!through?.(i, cost)) ? teleportMany.get(i) : undefined;
    if (many)
      for (const e of many) {
        if (done[e] === g || (explored && unknown(e)) || heroAt[e] || outside(e)) continue;
        if (seen[e] !== g || cost < costOf[e]) (reach(e, cost, i, false), open.push(cost, e));
      }
    // A shipyard's gate: on from the water its boat is put on, the day after.
    const spot = !afloat ? legs?.yards?.get(i) : undefined;
    if (spot !== undefined && done[spot] !== g && !(explored && unknown(spot))) {
      const c = legs!.dayEnd(cost) + (legs!.yardCost ?? 0);
      if (seen[spot] !== g || c < costOf[spot]) (reach(spot, c, i, false), open.push(c, spot));
    }
    // Only to an exit the player has seen (VCMI: a channel's exits as the player knows them), and onto a hero there only
    // where going in meets them (exitPassable: an enemy's is fought from the entrance, one's own met at a gate): the
    // route ends on that hero, so the far side's cursor tells the fight before the click, as VCMI's TELEPORT_BATTLE.
    const exitOk = exit >= 0 && !(explored && unknown(exit)) && (!heroAt[exit] || exitPassable(s, w, h, objects[visitBy[i] - 1], exit));
    if (exitOk && done[exit] !== g && !outside(exit)) {
      if (seen[exit] !== g || cost < costOf[exit]) {
        reach(exit, cost, i, false);
        open.push(cost, exit);
      }
    }
    // Boarding or coming ashore ends a path (unless walking on water by magic); an airship flies on.
    if (!legs && i !== start && !h.airship && (h.boat !== undefined) !== water(i) && !pass[i]) continue;
    // Carried out of a teleport (and no guard there): the hero walks on from its exit as from the start.
    const prev = prevOf[i];
    const arrived = beyond && i !== start && prev >= 0 && (teleportTo[prev] - 1 === i || (!!legs && !!teleportMany.get(prev)?.includes(i))) && !guardedBy[i] && !heroAt[i];
    // (Aboard the boat that lay here: its tile is no stop to the journey, but for a guard that watches it.)
    const boarded = !!legs && afloat && i !== start && !heroAt[i] && !!boatAt(w, s, i);
    // Stops end a path; from a guarded tile you can still step into its guard to attack.
    // (A hero on ground the owner hasn't seen isn't known: the route goes over it, as a player's does (the walk stops
    // when the hero comes into sight: rules.ts moveHero). Darwin's Prize seed 1, day 110, 2026-11-06: a rival's hero
    // stood unseen in a one-tile pass under a Cover of Darkness, and every move toward the rival's town was refused.)
    const guard = i !== start && !arrived && !h.airship && (boarded ? !!guardedBy[i] : isStop(w, s, i)) && !unseenHero(w, s, h, i) && !through?.(i, cost) ? guardedBy[i] : -1;
    if (guard === 0) continue;
    // (Only from the bare ground of the zone: a pickup, a building's entrance or a hero that stands in it ends the route
    // like any other. Battle of the Sexes, the owner's note 2026-11-06 23:18: the route to 30 Halberdiers ran over a pile of
    // Wood beside them, "should not allow walk over logs".)
    if (guard > 0 && visitBy[i] !== guard && (heroAt[i] || (visitBy[i] && objects[visitBy[i] - 1]?.type !== EVENT))) continue;
    const x = i % size;
    const y = Math.floor(i / size) % size;
    const z = Math.floor(i / (size * size));
    const rate = afloat ? seaRate : footRate;
    const passed = pass[i] && !h.airship;
    const entrance = !h.airship && !!visitBy[i];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const j = w.index(x + dx, y + dy, z);
        if (j < 0 || done[j] === g) continue;
        if (explored && unknown(j)) continue;
        if (outside(j)) continue;
        const over = passOver(m, j);
        if ((!over || h.airship) && !enterable(w, s, m.h, j)) continue;
        // (Over water or an obstacle the hero can't stop, so nor visit, fight or meet from there: moveHero turns back. But it
        // may land on bare ground in a monster's zone and fight there: wiki Fly, HotA 1.3.4 "to trigger a guarded object
        // while flying or water walking you will now have to first land on an adjacent tile and fight". A player's note
        // 2026-11-15 19:58, Crag Hack's second scenario: Water Walk to the beach the Firebirds watch was refused.)
        if (passed && isStop(w, s, j) && !landsIntoFight(w, s, j)) continue;
        // Most objects can't be entered from the three tiles above them, nor left upwards from their entrance
        // (VCMI's CMap::canMoveBetween checks the step both ways: a hero who visited the Alchemist's Lab walked on
        // up over its roof, the owner's note 2026-11-01 21:51). A hero standing on the entrance changes nothing.
        if (!h.airship && ((visitBy[j] && closedFrom(w, s, j, -dx, -dy)) || (entrance && closedFrom(w, s, i, dx, dy)))) continue;
        if (guard > 0 && visitBy[j] !== guard) continue;
        let c = cost + stepOf(m, i, j, dx !== 0 && dy !== 0, over) * rate;
        // (Boarding a boat or coming ashore takes the rest of the day: the journey goes on the next.)
        if (legs && (afloat ? !water(j) : water(j) && !over && !!boatAt(w, s, j))) c = legs.dayEnd(c);
        // (A computer's search (`through` given, the hero the computer's; A player's `through` is only their own garrisons,
        // EXTRAS throughGarrisons, and a player may go through to the fight: a player's notes 2026-11-15 19:39 and 19:55,
        // Crag Hack's second scenario, a green monolith and a Subterranean Gate whose far sides monsters watch did nothing
        // with that switch on): not onto a monolith or gate whose far side a guard watches unless the
        // hero passes that guard. Carried into its zone, the hero can only fight it or stand. The Five Rings seed 1,
        // 2026-11-07: Teal's main hero went through a two-way monolith on day 1, landed before 15 Yetis it couldn't
        // beat (won 0/4) and stood in a pocket of 13 tiles for the rest of the game; the town's garrison grew to 10,700.)
        const far = watchFar ? teleportTo[j] - 1 : -1;
        if (far >= 0 && guardedBy[far] && !through!(far, c)) continue;
        if (seen[j] !== g || c < costOf[j]) {
          reach(j, c, i, over);
          open.push(c, j);
        }
      }
    }
  }
  const out = new Map<number, PathNode>();
  for (const j of order) out.set(j, pass[j] ? { cost: costOf[j], prev: prevOf[j], passOnly: true } : { cost: costOf[j], prev: prevOf[j] });
  return out;
}

/**
 * Where a route (hero's tile first) runs into a fight: the first step onto a monster or into the
 * tiles around it (its guard zone, which stops the hero for a battle). -1 when no guard is met.
 */
export function fightStep(w: Pick<World, "guardedBy">, path: readonly number[]): number {
  for (let k = 1; k < path.length; k++) if (w.guardedBy[path[k]]) return k;
  return -1;
}

/**
 * Tiles where movement has to stop: objects to visit, monster guard zones, other heroes. Not a map
 * event: it's invisible, so routes run over it as over bare ground (the walk stops there if it fires).
 */
/** A hero on this tile the owner can't see (the tile unrevealed to them), and nothing else there to stop at. */
export function unseenHero(w: World, s: AdventureState, h: Hero, i: number): boolean {
  if (!w.heroAt[i] || w.visitBy[i] || w.guardedBy[i]) return false;
  const r = s.players[h.owner]?.revealed;
  return !!r?.length && !isRevealed(s, h.owner, i);
}

/** Bare ground in a monster's zone (no object, no hero): a hero over water or an obstacle (Fly / Water Walk) may land there, and the monster attacks. */
export function landsIntoFight(w: World, s: AdventureState, i: number): boolean {
  return !!w.guardedBy[i] && !w.heroAt[i] && (!w.visitBy[i] || s.objects[w.visitBy[i] - 1]?.type === EVENT) && !isWater(w, i);
}

export function isStop(w: World, s: AdventureState, i: number): boolean {
  return (!!w.visitBy[i] && s.objects[w.visitBy[i] - 1]?.type !== EVENT) || !!w.guardedBy[i] || !!w.heroAt[i];
}

const EVENT = 26;

/** A free boat waiting at this tile, if any. */
export function boatAt(w: World, s: AdventureState, i: number) {
  const o = w.visitable(s, i);
  return o && o.type === 8 && o.carriedBy === undefined ? o : undefined;
}

const isWater = (w: World, i: number) => w.map.tiles[i].terrain === Terrain.WATER;

export { closedAbove, closedFrom, visitableFromTop } from "./entranceSides.ts";

/**
 * Objects visited from the tile beside them, the hero never standing on them (VCMI's blockVisit /
 * "blockedVisitable"): monsters, heroes and prisons, artifacts, scrolls and resources, and the
 * pickups (Pandora's Box, Treasure Chest, Campfire, Flotsam, Sea Chest, Shipwreck Survivor, Ocean
 * Bottle, Corpse, Scholar, HotA's Ancient Lamp, Sea Barrel, Jetsam, Vial of Mana), the Buoy, the
 * Shipwreck, Border and Quest Guards. Every other object's entrance is walked onto: the hero visits
 * it there and stays standing on it (Space visits it again).
 */
const BLOCK_VISIT = new Set([
  54, 71, 72, 73, 74, 75, 162, 163, 164, // monsters
  34, 62, 70, // heroes, prisons
  5, 65, 66, 67, 68, 69, 93, // artifacts, spell scrolls
  76, 79, // resources
  6, 101, 12, 29, 82, 86, 59, 22, 81, 11, 85, 9, 215,
  145, // HotA's pickups
]);
export const blockVisit = (o: { type: number }) => BLOCK_VISIT.has(o.type);

/**
 * Does a hero stepping onto this object's entrance stand there before the visit? Not for the
 * objects visited from beside them, nor for those the visit itself lets the hero onto or not
 * (Border Gates, Garrisons: stepOnto) or that the move handles itself (boats).
 */
export const entersToVisit = (o: { type: number; subid?: number }) => !BLOCK_VISIT.has(o.type) && o.type !== 8 && !(o.type === 212 && o.subid !== 1001) && o.type !== 33 && o.type !== 219;

function enterable(w: World, s: AdventureState, h: Hero, i: number): boolean {
  // An airship flies over anything but rock and other heroes.
  if (h.airship) return w.map.tiles[i].terrain !== Terrain.ROCK && !w.heroAt[i];
  if (w.blocked(i)) return false;
  if (h.boat !== undefined) {
    // At sea: water without another boat, or land to come ashore: clear, or watched by a monster, whose fight then
    // comes as on any step into its zone (VCMI's LayerTransitionRule: "can disembark only on accessible tiles or tiles
    // guarded by monsters"; The owner, 2026-11-10: the one free shore tile of a Carpe Diem island lay beside its guard and
    // the boat could not land at all). Never straight onto an object: ashore first.
    if (isWater(w, i)) return !boatAt(w, s, i);
    if (w.visitBy[i] && s.objects[w.visitBy[i] - 1]?.type !== EVENT) return false;
    // Never into a hole someone dug (heroes.thelazy.net Boat; boarding from one is fine).
    if (s.holes?.includes(i)) return false;
    // Nor onto a hero standing ashore, an enemy's to fight or a friend's to meet: ashore first (VCMI's LayerTransitionRule,
    // sail to land: "have to disembark first before visiting objects on land"; a hero is one).
    if (w.heroAt[i]) return false;
  } else if (isWater(w, i)) {
    // From the shore: board a free boat, meet one of our own heroes sailing beside it (2026-10-28: no trade
    // with a hero on a boat), or attack another's (VCMI's LayerTransitionRule: land to sea onto a boat or a hero;
    // The owner, 2026-11-01: "can't attack boat on shore, I should").
    const other = w.heroAt[i] ? s.heroes[w.heroAt[i] - 1] : undefined;
    return !!boatAt(w, s, i) || (!!other && other.id !== h.id);
  }
  const other = w.heroAt[i];
  // Another hero's tile ends the path: attack an enemy, meet a friend.
  if (other && other - 1 !== h.id) return true;
  return true;
}

/** A step of a route the hero is carried over: from a teleport's entrance (one exit or one of several, a whirlpool's) to its exit. */
export const carriedOver = (w: World, from: number, to: number) => w.teleportTo[from] - 1 === to || !!w.teleportMany.get(from)?.includes(to);

export function mapPathTo(paths: Map<number, PathNode>, target: number): number[] {
  if (!paths.has(target)) return [];
  const out: number[] = [];
  for (let i = target; i !== -1; i = paths.get(i)!.prev) out.unshift(i);
  return out;
}

/** Binary min-heap of (priority, value) pairs. */
class MinHeap {
  private readonly keys: number[] = [];
  private readonly vals: number[] = [];

  get size() {
    return this.keys.length;
  }

  clear() {
    this.keys.length = 0;
    this.vals.length = 0;
  }

  push(key: number, val: number) {
    const { keys, vals } = this;
    let i = keys.length;
    keys.push(key);
    vals.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      keys[i] = keys[p];
      vals[i] = vals[p];
      i = p;
    }
    keys[i] = key;
    vals[i] = val;
  }

  /** The least key, of the entry pop() takes next. */
  topKey(): number {
    return this.keys[0];
  }

  /** Takes the entry with the least key and gives its value. */
  pop(): number {
    const { keys, vals } = this;
    const top = vals[0];
    const key = keys.pop()!;
    const val = vals.pop()!;
    if (keys.length) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= keys.length) break;
        if (c + 1 < keys.length && keys[c + 1] < keys[c]) c++;
        if (keys[c] >= key) break;
        keys[i] = keys[c];
        vals[i] = vals[c];
        i = c;
      }
      keys[i] = key;
      vals[i] = val;
    }
    return top;
  }
}
