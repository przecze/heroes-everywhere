// The random map generator (the original's New Game -> Random Map): a start zone per player with
// its town, mines and pickups; treasure zones between them with guarded mines and artifacts;
// zones walled off by obstacles, joined by passages that monsters guard. The result is the same
// H3Map the map parser gives, so everything else (rules, AI, saves) takes it as it is.
//
// The edges between terrains are separate pictures (tile.view), chosen in the original by its
// editor. The generator picks them as the editor did in the game's own maps (terrainTiles.ts); road pieces come
// from a TerrainLook learnt from the player's maps, see learnTerrainLook.
import { START_PRESETS } from "./starts.ts";
import { CASE_KINDS, type CaseKind, type CaseSpec, caseSuffix } from "./cases.ts";
import { TOWNS } from "../townData.ts";

/** Towns a random map can give the first player (the case of a HotA town's building too). */
const TOWN_COUNT = TOWNS.length;
import type { H3Map, MapObject } from "@heroes/formats";
import { type Personality, PERSONALITIES } from "./aiPersonality.ts";
import type { HasRng } from "../rng.ts";
import { OBSTACLE_IDS } from "./rmgShared.ts";
import type { GameData } from "./create.ts";
import { Obj } from "./types.ts";
import { SUBTERRANEAN_GATE } from "./world.ts";
import { type RmgTemplate, rmgTitle } from "./rmgTemplates.ts";
import { type Placed, dist, makeGrid } from "./rmgGrid.ts";
import { layOut } from "./rmgLayout.ts";
import { makeBoard } from "./rmgBoard.ts";
import { drawRoads, paintTerrain } from "./rmgTerrain.ts";
import { makeWays } from "./rmgWays.ts";
import { placeStarts } from "./rmgStarts.ts";
import { joinZones } from "./rmgPassages.ts";
import { placeBoats } from "./rmgBoats.ts";
import { fillZones } from "./rmgContents.ts";
import { placeObstacles } from "./rmgObstacles.ts";
import { reachFlaws, sealedFlaws } from "./rmgChecks.ts";
export { learnTerrainLook } from "./rmgTerrain.ts";
import { type RuleOverrides, addNoHotaBans, rulesFromLetters, rulesLetters } from "./gameRules.ts";

export interface RandomMapOptions {
  /** 36 (S), 72 (M), 108 (L) or 144 (XL). */
  size: number;
  /** Players 2..8; the first `humans` of them may be played by people. */
  players: number;
  humans: number;
  /** 0 weak, 1 normal, 2 strong. */
  monsters: number;
  seed: number;
  /** An underground level, joined to the surface by Subterranean Gates. */
  underground?: boolean;
  /** A lake in the middle (3+ players), with a boat at every shore. */
  water?: boolean;
  /** Every zone an island: the sea between them, a boat on each. */
  islands?: boolean;
  /** The computer players all on one team (against the humans): `compTeams` 1. */
  allied?: boolean;
  /** "Human or Computer Teams": the players who may be human split into this many teams (0: each alone). */
  teams?: number;
  /** "Computer Only Teams": the computer-only players split into this many teams (0: each alone; `allied` is 1). */
  compTeams?: number;
  /** An advanced start (starts.ts START_PRESETS): the game begins weeks or months in. */
  start?: string;
  /** The original's template the map follows (rmgTemplates.ts rmgIndex's key), else the generator's own layout. */
  template?: string;
  /** The first player's town (faction index), else drawn from the seed. */
  faction?: number;
  /** A playable case (cases.ts): its object beside the first player's town, the game set up for it. */
  case?: CaseSpec;
  /** The kinds of road it may have (bits: 1 dirt, 2 gravel, 4 cobblestone; VCMI's road choice), else all three. 0: no roads. */
  roads?: number;
  /** The computer players' personality (the map's AI tactic): one for all, or "mixed", each its own by the seed. */
  ai?: Personality | "mixed";
  /** Without the content HotA added: only the original towns, creatures, artifacts, heroes and skills (HotA's rules stay). */
  noHota?: boolean;
  /** HotA's rule changes turned off (gameRules.ts). */
  rules?: RuleOverrides;
  /** A new player's first game: a few weak monsters waiting a few steps from their town, to win a first battle (the client's first steps). */
  guided?: boolean;
}

export const RANDOM_MAP_SIZES = [36, 72, 108, 144];

/** The most players a size holds (a Small map is too cramped for more than four). */
export function maxRandomMapPlayers(size: number): number {
  return size <= 36 ? 4 : 8;
}

/** The "file name" a generated map goes by: everything needed to make it again. */
export function randomMapName(o: RandomMapOptions): string {
  return `random:${o.size}:${o.players}:${o.humans}:${o.monsters}:${o.seed}${o.underground ? ":u" : ""}${o.water ? ":w" : ""}${o.islands ? ":i" : ""}${o.allied || o.compTeams === 1 ? ":a" : ""}${o.teams ? `:ht-${o.teams}` : ""}${(o.compTeams ?? 0) > 1 ? `:ct-${o.compTeams}` : ""}${o.start ? `:s-${o.start}` : ""}${o.template ? `:t-${o.template}` : ""}${o.faction !== undefined ? `:f-${o.faction}` : ""}${o.case ? caseSuffix(o.case) : ""}${o.roads !== undefined && o.roads !== 7 ? `:r-${o.roads}` : ""}${o.ai ? `:ai-${o.ai}` : ""}${o.noHota ? ":nh" : ""}${rulesLetters(o.rules) ? `:rl-${rulesLetters(o.rules)}` : ""}${o.guided ? ":g" : ""}`;
}

export function parseRandomMapName(file: string): RandomMapOptions | null {
  const m = /^random:(\d+):(\d+):(\d+):(\d+):(\d+)(:u)?(:w)?(:i)?(:a)?(?::ht-(\d))?(?::ct-(\d))?(?::s-([a-z]+))?(?::t-([a-z0-9-]+))?(?::f-(\d+))?(?::c-([a-z]+)-(\d+)(?:-(\d+))?(?::p-(\d+))?(?::x-([a-z_]+))?)?(?::r-([0-7]))?(?::ai-([a-z]+))?(:nh)?(?::rl-([a-z]+))?(:g)?$/.exec(file);
  if (!m) return null;
  const [size, players, humans, monsters, seed] = m.slice(1, 6).map(Number);
  if (!RANDOM_MAP_SIZES.includes(size) || players < 2 || players > maxRandomMapPlayers(size) || humans < 1 || humans > players || monsters > 2) return null;
  const o: RandomMapOptions = { size, players, humans, monsters, seed };
  if (m[6]) o.underground = true;
  // (Without a template, the lake needs three players or more; a template's sea is along the rim.)
  if (m[7] && (players >= 3 || m[13])) o.water = true;
  if (m[8]) o.islands = true;
  if (m[9]) o.allied = true;
  // Teams: fewer than the players in the row (as many teams as players is no teams).
  if (m[10] && Number(m[10]) < humans) o.teams = Number(m[10]);
  if (m[11] && Number(m[11]) < players - humans) o.compTeams = Number(m[11]);
  if (m[12]) o.start = m[12];
  if (m[13]) o.template = m[13];
  if (m[14] && Number(m[14]) < TOWN_COUNT) o.faction = Number(m[14]);
  if (m[15] && (CASE_KINDS as string[]).includes(m[15])) o.case = { kind: m[15] as CaseKind, id: Number(m[16]), ...(m[17] ? { sub: Number(m[17]) } : {}), ...(m[18] ? { price: Number(m[18]) } : {}), ...(m[19] ? { context: m[19] } : {}) };
  if (m[20]) o.roads = Number(m[20]);
  if (m[21] && (m[21] === "mixed" || m[21] === "fresh" || (PERSONALITIES as string[]).includes(m[21]))) o.ai = m[21] as Personality | "mixed";
  if (m[22]) o.noHota = true;
  if (m[23]) o.rules = rulesFromLetters(m[23]);
  if (m[24]) o.guided = true;
  return o;
}

/** Picks road pieces; built from real maps by learnTerrainLook. */
export interface TerrainLook {
  /** A road piece for a road of `type` with road on the neighbours marked in `around` (8 bits, row by row). */
  road?(type: number, around: number, r: number): { dir: number; flags: number };
}

/** "the computers allied", "two teams of the humans"...: the teams in words, for the map's description. */
function teamsText(o: RandomMapOptions): string {
  const ct = o.compTeams ?? (o.allied ? 1 : 0);
  const parts = [o.teams ? (o.teams === 1 ? "the humans allied" : `the humans in ${o.teams} teams`) : "", ct ? (ct === 1 ? "the computers allied" : `the computers in ${ct} teams`) : ""].filter(Boolean);
  return parts.length ? `, ${parts.join(", ")}` : "";
}

/** A random map's name and description. */
export function randomMapTitle(o: RandomMapOptions, template?: RmgTemplate): { name: string; description: string } {
  const L = o.underground ? 2 : 1;
  // An advanced start (starts.ts): its own name and what the player finds.
  const start = o.start ? START_PRESETS[o.start] : undefined;
  // A playable case (cases.ts): what it's for.
  if (o.case) return { name: `Case: ${o.case.kind} ${o.case.id}${o.case.sub !== undefined ? `/${o.case.sub}` : ""}${o.faction !== undefined ? ` (${TOWNS[o.faction]?.faction ?? "town"})` : ""}`, description: `A small map made to try one thing: the ${o.case.kind} stands near your town (a building is left for you to build), with a hero, an army and resources to spend. Opened from the Matrix tab.` };
  if (o.guided) return { name: "First steps", description: `A small map for a first game against one computer player: weak monsters wait a few steps from your town, the goals are listed on the screen. Seed ${o.seed}.` };
  if (start) return { name: `${start.name} (random ${["S", "M", "L", "XL"][RANDOM_MAP_SIZES.indexOf(o.size)] ?? o.size}, ${o.players} players)`, description: `${start.text}${template ? ` On the ${rmgTitle(template)} template.` : ""} Seed ${o.seed}.` };
  const size = `${["S", "M", "L", "XL"][RANDOM_MAP_SIZES.indexOf(o.size)] ?? o.size}${L > 1 ? "+U" : ""}`;
  // (The kinds of road, when the map was asked for fewer than all three.)
  const roads = o.roads === undefined || o.roads === 7 ? "" : o.roads === 0 ? ", no roads" : `, ${["dirt", "gravel", "cobblestone"].filter((_, k) => o.roads! & (1 << k)).join(" and ")} roads only`;
  if (template) return { name: `${rmgTitle(template)} (random ${size}, ${o.players} players)`, description: `A random map from the ${rmgTitle(template)} template for ${o.players} players, ${["weak", "normal", "strong"][o.monsters]} monsters${teamsText(o)}${roads}. Seed ${o.seed}.` };
  return {
    name: `Random map (${["S", "M", "L", "XL"][RANDOM_MAP_SIZES.indexOf(o.size)] ?? o.size}${L > 1 ? "+U" : ""}${o.water ? ", water" : ""}${o.islands ? ", islands" : ""}, ${o.players} players)`,
    description: `A random map for ${o.players} players, ${["weak", "normal", "strong"][o.monsters]} monsters${L > 1 ? ", with an underground level" : ""}${o.water ? ", a lake in the middle" : ""}${o.islands ? ", islands" : ""}${teamsText(o)}${roads}. Seed ${o.seed}.`,
  };
}

/**
 * Makes the map. It checks its own result (every player has a town, both home mines with their
 * walks, every passage reachable from its zone, a boat on every island, gates in pairs) and, when
 * something is off, tries again from a seed derived from the first (so the same options always
 * give the same map); the players' towns stay those of the options' seed.
 */
export function generateRandomMap(data: GameData, o: RandomMapOptions, look?: TerrainLook): H3Map {
  let best: { map: H3Map; flaws: number } | null = null;
  for (let attempt = 0; attempt < 8; attempt++) {
    const made = generateOnce(data, o, attempt, look);
    if (!best || made.flaws < best.flaws) best = made;
    if (made.flaws < 1) break;
  }
  const map = best!.map;
  // HotA: without water Summon Boat is banned, and the Sea Captain's and Admiral's Hats with it (heroes.thelazy.net Summon Boat).
  if (!map.tiles.some((t) => t.terrain === 8)) {
    const banned = (map.banned ??= { artifacts: [], spells: [], skills: [] });
    if (!banned.spells.includes(0)) banned.spells.push(0);
    for (const a of [123, 136]) if (!banned.artifacts.includes(a)) banned.artifacts.push(a);
  }
  if (o.noHota) addNoHotaBans(map);
  return map;
}

function generateOnce(data: GameData, o: RandomMapOptions, attempt: number, look?: TerrainLook): { map: H3Map; flaws: number } {
  const rng: HasRng = { rng: (o.seed + attempt * 7919) | 0 || 1 };
  /** What came out wrong (a missing town or mine, a passage its zone can't reach...). */
  let flaws = 0;
  /** A template's things cut off and taken away: up to one in fifty is no reason to start again. */
  let cutOff = 0;
  const g = makeGrid(o, rng);
  const { N, L, T, idx, X, Y, shuffle } = g;
  const lay = layOut(data, o, g);
  const { zones, zoneOf, tpl, plan, tiles, border } = lay;
  flaws += lay.flaws;
  const board = makeBoard(data, g, lay);
  const ways = makeWays(g, lay, board);
  const { walkTree, wayIn, path } = ways;
  const { blocked, keep, placed, bind, unplace, templates, templateIndex, findTemplate, front, placeIn } = board;

  const starts = placeStarts(data, o, g, lay, board, ways);
  const players = starts.players;
  flaws += starts.flaws;

  const joined = joinZones(data, o, g, lay, board, ways);
  const { links, passageGuards, openWays, roadless, roadKind, exitWays, portals } = joined;
  flaws += joined.flaws;
  const { shore, boatOf } = placeBoats(g, lay, board, ways);

  const filled = fillZones(data, o, g, lay, board, joined);
  const seers = filled.seers;
  flaws += filled.flaws;

  // ---- Subterranean Gates: each underground zone gets one, with its pair in the surface zone
  // above it (the game pairs each gate with the nearest one on the other level).
  if (L > 1 && !plan) {
    for (const zn of zones.filter((x) => x.level === 1)) {
      const t = findTemplate(SUBTERRANEAN_GATE, undefined, zn.terrain);
      const down = placeIn(zn, t, {}, { x: zn.cx, y: zn.cy, min: 0, max: N * 0.12 }) ?? placeIn(zn, t);
      if (!down) continue;
      // Its pair in the land zone above it (the nearest land zone when the lake or the sea is there).
      const overhead = zones[zoneOf[idx(down.x, down.y, 0)]];
      const above = overhead.tier !== 3 ? overhead : zones.filter((x) => x.level === 0 && x.tier !== 3).sort((a, b) => dist(a.cx - down.x, a.cy - down.y) - dist(b.cx - down.x, b.cy - down.y))[0];
      let up = placeIn(above, findTemplate(SUBTERRANEAN_GATE, undefined, above.terrain), {}, { x: down.x, y: down.y, min: 0, max: N * 0.15 }) ?? placeIn(above, findTemplate(SUBTERRANEAN_GATE, undefined, above.terrain));
      // No room there: the other land zones, nearest first.
      for (const other of zones.filter((x) => x.level === 0 && x.tier !== 3 && x !== above).sort((a, b) => dist(a.cx - down.x, a.cy - down.y) - dist(b.cx - down.x, b.cy - down.y))) {
        if (up) break;
        up = placeIn(other, findTemplate(SUBTERRANEAN_GATE, undefined, other.terrain));
      }
      // A gate with no way back is useless: then neither stays.
      if (!up) unplace(down);
      else bind(down, up);
    }
  }

  const road = new Uint8Array(T);
  // ---- paths: from each zone's hub to every entrance and passage in it, kept clear of obstacles.
  // Each Seer's Hut's artifact, in place of a random artifact or Pandora's Box one or two passages
  // away (template connections); a hut whose artifact finds no place goes.
  if (seers.length && plan) {
    const steps = (from: number) => {
      const d = new Map([[from, 0]]);
      const queue = [from];
      for (let q = 0; q < queue.length; q++)
        for (const c of plan.connections) {
          const next = c.a === queue[q] ? c.b : c.b === queue[q] ? c.a : -1;
          if (next >= 0 && !d.has(next)) (d.set(next, d.get(queue[q])! + 1), queue.push(next));
        }
      return d;
    };
    const taken = new Set<Placed>();
    for (const seer of seers) {
      const d = steps(zones[seer.zone].spec!.id);
      const near = (q: Placed) => {
        const zq = zones[zoneOf[idx(q.x, q.y, q.z)]];
        const k = zq?.spec ? d.get(zq.spec.id) : undefined;
        return k !== undefined && k >= 1 && k <= 2;
      };
      const swap = shuffle(placed.filter((q) => !taken.has(q) && ((q.id >= 65 && q.id <= 69) || (q.id === 6 && !q.data.creatures)) && near(q)))[0];
      const t = swap && findTemplate(5, seer.art, tiles[idx(swap.x, swap.y, swap.z)].terrain);
      if (!swap || !t || t.subid !== seer.art) {
        unplace(seer.hut);
        continue;
      }
      if (!templateIndex.has(t)) templateIndex.set(t, templates.push(t) - 1);
      Object.assign(swap, { template: t, id: 5, subid: seer.art, data: {} });
      taken.add(swap);
      seer.at = swap;
    }
  }
  for (const zn of zones) {
    // A hub something was put on moves to the nearest free tile of the zone.
    if (blocked[zn.hub] || border[zn.hub] || zoneOf[zn.hub] !== zn.id) {
      const hx = X(zn.hub);
      const hy = Y(zn.hub);
      zn.hub = zn.tiles.filter((i) => !blocked[i] && !border[i]).sort((a, b) => dist(X(a) - hx, Y(a) - hy) - dist(X(b) - hx, Y(b) - hy))[0] ?? zn.hub;
    }
    if (zn.tier === 3) continue;
    const targets = new Set<number>();
    // (A template's guards are reached from any side: not by the tile below them, which may be wall.)
    for (const p of placed) if (p.id !== Obj.BOAT && zoneOf[front(p)] === zn.id && !OBSTACLE_IDS.has(p.id) && !(plan && p.id === Obj.MONSTER)) targets.add(front(p));
    if (shore.has(zn.id)) targets.add(shore.get(zn.id)!);
    // Roads lead out: to the passages, and to the boat.
    const exits = new Set<number>(shore.has(zn.id) ? [shore.get(zn.id)!] : []);
    // Roads along the walks to the passages, kept earlier.
    for (const way of exitWays.get(zn.id) ?? []) for (const i of way) if (!blocked[i]) road[i] = zn.tier === 0 ? 3 : 2;
    // (A template's zone: one walk out from the hub for all its targets, instead of a walk to each.)
    const tree = plan ? walkTree(zn.hub, zn.id) : null;
    for (const t of targets) {
      const way = tree ? wayIn(tree, zn.hub, t) : path(zn.hub, t, zn.id);
      // Cut off after all (later objects closed the way): what stands there goes.
      if (!way.length && t !== zn.hub) {
        // (A template's thing lost: another attempt may keep it.)
        if (plan) cutOff++;
        for (const p of placed.filter((q) => !(q.id === Obj.TOWN && Number(q.data.owner) >= 0) && !passageGuards.has(q) && front(q) === t)) unplace(p);
        if (shore.get(zn.id) === t) unplace(boatOf.get(zn.id)!);
        continue;
      }
      for (const i of way) keep[i] = 1;
      // Roads from the town (or the zone's middle) out to the passages: cobblestone at home, gravel elsewhere.
      if (exits.has(t)) for (const i of way) if (!blocked[i]) road[i] = zn.tier === 0 ? 3 : 2;
    }
  }
  placeObstacles(data, g, lay, board);
  drawRoads(g, lay, board, road, roadless, links, roadKind, look);
  paintTerrain(g, lay, board, look);
  flaws += sealedFlaws(g, lay, board, openWays);
  const reached = reachFlaws(o, g, lay, board, portals);
  flaws += reached.flaws;
  cutOff += reached.cutOff;
  // Gates in pairs; with islands, a boat on every island.
  if (L > 1) {
    const gates = placed.filter((p) => p.id === SUBTERRANEAN_GATE);
    if (!gates.length || gates.filter((g) => g.z === 0).length !== gates.filter((g) => g.z === 1).length) flaws++;
  }
  if (o.islands) for (const zn of zones) if (zn.level === 0 && zn.tier !== 3 && !(boatOf.get(zn.id) && placed.includes(boatOf.get(zn.id)!))) flaws++;
  // (A hut whose artifact was cleared away after all, walled in: it goes too.)
  for (const seer of seers) if (seer.at && !placed.includes(seer.at)) unplace(seer.hut);
  const objects: MapObject[] = placed.map((p) => ({ x: p.x, y: p.y, z: p.z, template: templateIndex.get(p.template)!, id: p.id, subid: p.subid, data: p.data }));
  const map: H3Map = {
    version: 0x1c,
    hotaVersion: 0,
    size: N,
    levels: L,
    ...randomMapTitle(o, tpl),
    difficulty: 1,
    levelLimit: 0,
    players,
    victory: { type: -1 },
    loss: { type: -1 },
    rumors: [],
    tiles,
    templates,
    objects,
    events: [],
  };
  return { map, flaws: flaws + cutOff / Math.max(40, placed.length / 50) };
}
