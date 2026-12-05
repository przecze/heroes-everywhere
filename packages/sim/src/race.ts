// Eight computer players on one map, day by day until one wins: each player's towns and the milestones they reach
// (Capitol, an upgraded 7th-level dwelling, a hero at level 10 and 20, the first town taken, out of the game), as JSON
// for the README's race chart.
//   npm run sim:race -- --map "Free for All.h3m" --days 400 --seed 1 > race.json
// RACE_FROM=<state> goes on from a saved game (RACE_STATE writes one).
// RACE_DIFFICULTY=n: 0 Easy .. 4 Impossible (default 1, Normal); The owner plays Hard (2), the AI's 10,000 gold start.
// RACE_DIARY=1 prints each player's last AI diary pages (a game that never ends: what holds the heroes back).
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { gunzipSync } from "node:zlib";
import { Obj, PLAYER_NAMES, type AdventureState, type World, army, beginAdventure, buildGameData, findPaths, generateRandomMap, nextAiPlayer, parseRandomMapName, playAiTurn, power } from "@heroes/core";
import { parseH3m } from "@heroes/formats";
import { loadGameData } from "./gameFiles.ts";
import { simRecord } from "./simRecord.ts";
import { visitTile } from "../../core/src/adventure/world.ts";

export type GameData = ReturnType<typeof buildGameData>;

export function loadData(): GameData {
  return loadGameData({ rmg: true });
}

export interface Race {
  map: string;
  file: string;
  size: number;
  seed: number;
  days: number;
  winner?: number;
  players: { color: number; name: string; faction?: string; engine?: string }[];
  /** Towns held at the end of each day, by colour. */
  towns: Record<number, number[]>;
  /** Strength at the end of each week (heroes' armies and garrisons, the AI's own power measure), by colour. */
  strength: Record<number, number[]>;
  /** The most experienced hero's experience at the end of each week, by colour. */
  experience: Record<number, number[]>;
  milestones: { day: number; player: number; what: string }[];
}

const CAPITOL = 13;
const DWELLING_7_UP = 43;

/** Plays every seat by the AI until a winner or `days`; `diary` gets each player's last pages at the end. */
export function playRace(data: GameData, file: string, seed: number, days: number, end?: (s: AdventureState, w: World) => void, onDay?: (s: AdventureState, w: World) => void): Race {
  const random = parseRandomMapName(file);
  let raw: Buffer | undefined;
  for (const d of random ? [] : (process.env.HEROES_MAP_DIRS ?? "").split(":").filter(Boolean))
    try {
      raw = readFileSync(join(d, file));
      break;
    } catch {
      // the next folder
    }
  if (!random && !raw) throw new Error(`map ${file} not found in HEROES_MAP_DIRS`);
  const map = random ? generateRandomMap(data, random) : parseH3m(gunzipSync(raw!));
  let { state: s, world: w } = beginAdventure(map, data, { seed, mapFile: file, difficulty: Number(process.env.RACE_DIFFICULTY ?? 1), controllers: map.players.map((p) => (p.canHuman || p.canComputer ? "ai" : "none")) });
  // RACE_FROM=<file>: go on from a game RACE_STATE saved (the same map), to try a change on its endgame.
  if (process.env.RACE_FROM) {
    s = JSON.parse(readFileSync(process.env.RACE_FROM, "utf8"));
    // RACE_RESEED=n: the game's dice reseeded, so the same checkpoint plays out differently each time (2026-11-06:
    // late-game findings from checkpoints with noise, not fresh 150-day games).
    if (process.env.RACE_RESEED) s.rng = (Math.imul(Number(process.env.RACE_RESEED) + 1, 2654435761) ^ s.rng) >>> 0;
    w.refresh(s);
  }
  // AI_FAIR=0: the original's all-seeing computer (rule aiFair off).
  if (process.env.AI_FAIR === "0") s.rules = { ...s.rules, aiFair: false };
  const players = s.players.filter((p) => p.controller === "ai");
  // RACE_ENGINES=base,search: the seats take the engines in turn (shifted by the seed, so each engine gets each seat).
  const engines = (process.env.RACE_ENGINES ?? "").split(",").filter(Boolean) as NonNullable<AdventureState["players"][number]["aiEngine"]>[];
  if (engines.length) players.forEach((p, k) => (p.aiEngine = engines[(k + seed) % engines.length]));
  const towns: Record<number, number[]> = Object.fromEntries(players.map((p) => [p.color, []]));
  const strength: Record<number, number[]> = Object.fromEntries(players.map((p) => [p.color, []]));
  const experience: Record<number, number[]> = Object.fromEntries(players.map((p) => [p.color, []]));
  const milestones: Race["milestones"] = [];
  const reached = new Set<string>();
  const lastWin = new Map<number, number>();
  const mark = (player: number, what: string) => {
    if (reached.has(`${player}:${what}`)) return;
    reached.add(`${player}:${what}`);
    milestones.push({ day: s.day, player, what });
  };
  // Who held each town yesterday: a town that changes hands between players is a rival's town taken.
  const heldBy = new Map(s.objects.filter((o) => o.town).map((o) => [o.id, o.owner]));
  const startTowns = new Map(players.map((p) => [p.color, new Set(s.objects.filter((o) => o.town && o.owner === p.color).map((o) => o.id))]));
  // The borders between players (2026-11-08; _probe/routeguards.ts, docs/ai/borders.md): on the shortest walk
  // through every guard from each starting town's gate to each other's, the strongest guard when it is at least twice
  // the next. Each one gone is "Border broken" for the player whose hero beat it (by the day's battles; the guard gone).
  const borders = new Map<number, Set<number>>();
  if (s.day === 1) {
    const N = w.size, A = N * N;
    const gates = players.map((p) => s.objects.find((o) => !o.removed && o.town && o.owner === p.color)).filter((o): o is NonNullable<typeof o> => !!o).map((o) => visitTile(w, o));
    const aiWorth = (o: { subid: number; amount?: number }) => (o.amount ?? 1) * (w.creatures[o.subid]?.aiValue ?? 0);
    const hero = s.heroes.find((x) => !x.removed && x.owner >= 0);
    for (const g of hero ? gates : []) {
      const paths = findPaths(w, s, { ...hero!, x: g % N, y: Math.floor((g % A) / N), z: Math.floor(g / A), movement: 1e7, maxMovement: 1e7 }, false, () => true, true);
      for (const to of gates) {
        if (to === g || !paths.has(to)) continue;
        const on: { id: number; v: number }[] = [];
        for (let k = to; k >= 0 && k !== g; k = paths.get(k)?.prev ?? -1) {
          const m = w.guardedBy[k] ? s.objects[w.guardedBy[k] - 1] : undefined;
          if (m && m.type === Obj.MONSTER && !on.some((x) => x.id === m.id)) on.push({ id: m.id, v: aiWorth(m) });
        }
        // (The top group, within a quarter of the strongest, stands out when its weakest is 1.25 times the strongest of the
        // rest: Golems Aplenty's two Diamond Golem packs, one per side; Ascension's Arch Magi and Storm Elementals back to back.)
        const max = Math.max(0, ...on.map((x) => x.v));
        const top = on.filter((x) => x.v >= 0.75 * max), rest = on.filter((x) => x.v < 0.75 * max);
        if (top.length && rest.length && Math.min(...top.map((x) => x.v)) >= 1.25 * Math.max(...rest.map((x) => x.v))) for (const x of top) borders.set(x.id, new Set());
      }
    }
  }
  const record = () => {
    for (const id of borders.keys()) if (s.objects[id]?.removed) for (const p of players) if (!borders.get(id)!.has(p.color) && lastWin.get(id) === p.color) (borders.get(id)!.add(p.color), mark(p.color, "Border broken"));
    for (const o of s.objects) {
      if (!o.town) continue;
      const was = heldBy.get(o.id) ?? -1;
      if (was >= 0 && o.owner >= 0 && o.owner !== was && !o.removed) mark(o.owner, "Rival town taken");
      // RACE_FLIPS=1: each town changing hands, and the hero who took it (its strength, and its side's strongest).
      if (process.env.RACE_FLIPS && o.owner !== was && !o.removed && o.owner >= 0) {
        const by = s.heroes.filter((h) => !h.removed && h.owner === o.owner).sort((a, b) => Math.hypot(a.x - o.x, a.y - o.y) - Math.hypot(b.x - o.x, b.y - o.y))[0];
        const top = Math.max(0, ...s.heroes.filter((h) => !h.removed && h.owner === o.owner).map((h) => power(w, h)));
        console.error(`flip day ${s.day}: town ${o.id} ${was >= 0 ? PLAYER_NAMES[was] : "neutral"} -> ${PLAYER_NAMES[o.owner]} by ${by?.name ?? "?"} ${Math.round(by ? power(w, by) : 0)} (strongest ${Math.round(top)})`);
      }
      heldBy.set(o.id, o.removed ? -1 : o.owner);
    }
    for (const p of players) {
      const own = s.objects.filter((o) => o.town && o.owner === p.color && !o.removed);
      towns[p.color][s.day - 1] = own.length;
      if (s.day % 7 === 0) strength[p.color][s.day / 7 - 1] = Math.round(s.heroes.filter((h) => h.owner === p.color && !h.removed).reduce((a, h) => a + power(w, h), 0) + own.reduce((a, o) => a + army(w, o.town!.garrison), 0));
      if (s.day % 7 === 0) experience[p.color][s.day / 7 - 1] = Math.max(0, ...s.heroes.filter((h) => h.owner === p.color && !h.removed).map((h) => h.experience));
      if (own.some((o) => o.town!.built.includes(CAPITOL))) mark(p.color, "Capitol");
      if (own.some((o) => o.town!.built.includes(DWELLING_7_UP))) mark(p.color, "Upgraded 7th-level dwelling");
      const level = Math.max(0, ...s.heroes.filter((h) => h.owner === p.color && !h.removed).map((h) => h.level));
      // (2026-11-12: level 20 is rare; in his games a late hero is about 12. Level 10 stays for raceBench and duo.)
      if (level >= 7) mark(p.color, "Hero level 7");
      if (level >= 10) mark(p.color, "Hero level 10");
      if (level >= 12) mark(p.color, "Hero level 12");
      if (own.some((o) => !startTowns.get(p.color)!.has(o.id))) mark(p.color, "First town taken");
      if (!p.alive) mark(p.color, "Out of the game");
    }
  };
  const rec = simRecord(file, seed);
  let day = s.day;
  let actions = 0;
  while (s.day <= days && s.winner === undefined) {
    const player = nextAiPlayer(s);
    if (player < 0) break;
    // (Each teleport a hero goes through, as it happens: the first through a monolith, an underground gate, a whirlpool.
    // The owner, 2026-11-08, on the Carpe Diem chart: "portal break" is the first walk through the start pocket's portal.)
    playAiTurn(s, w, player, (evs) => {
      actions++;
      for (const e of evs as { e: string; hero?: number; object?: number; won?: boolean }[]) {
        if (e.e === "battleResult" && e.won && e.object !== undefined && e.hero !== undefined) lastWin.set(e.object, s.heroes[e.hero]?.owner ?? player);
        if (e.e !== "teleport" || e.object === undefined || e.hero === undefined) continue;
        const t = s.objects[e.object]?.type;
        mark(s.heroes[e.hero]?.owner ?? player, t === 43 || t === 45 ? "Through a portal" : t === 103 ? "Through an underground gate" : t === Obj.WHIRLPOOL ? "Through a whirlpool" : "Through a teleport");
      }
    });
    rec?.turn(s, w, player);
    if (s.day !== day) {
      s.day--;
      record();
      s.day++;
      day = s.day;
      rec?.day(s, w);
      onDay?.(s, w);
      // RACE_SAVES=<dir>: the game saved every week (dir/day-N.json; RACE_SAVEALL=1: every day), to go on from any day with RACE_FROM.
      if (process.env.RACE_SAVES && (day % 7 === 1 || process.env.RACE_SAVEALL)) writeFileSync(join(process.env.RACE_SAVES, `day-${day}.json`), JSON.stringify(s));
      // RACE_DIARY=all: every player's diary page of every day, as the game goes.
      if (process.env.RACE_DIARY === "all") for (const p of players.filter((p) => p.alive)) for (const page of (p.aiDiary ?? []).filter((x) => x.day === day - 1)) console.error(`== ${PLAYER_NAMES[p.color]} day ${page.day}\n  ${page.lines.join("\n  ")}`);
      if (process.env.RACE_LOG && day % 28 === 1) console.error(`${file} month ${(day - 1) / 28}: ${players.map((p) => `${PLAYER_NAMES[p.color]} ${towns[p.color][day - 2]}`).join(", ")}`);
    }
    if (actions > 2_000_000) throw new Error("stuck");
  }
  if (s.day <= days) record();
  if (s.winner !== undefined && s.winner >= 0) mark(s.winner, "Wins");
  rec?.end(s, { winner: s.winner ?? null, players: players.map((p) => ({ color: p.color, faction: p.faction, engine: p.aiEngine ?? null, alive: p.alive })), milestones });
  end?.(s, w);
  return { map: map.name, file, size: map.size, seed, days: Math.min(s.day, days), winner: s.winner, players: players.map((p) => ({ color: p.color, name: PLAYER_NAMES[p.color], faction: p.faction, engine: p.aiEngine })), towns, strength, experience, milestones };
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { map: { type: "string", default: "Free for All.h3m" }, days: { type: "string", default: "400" }, seed: { type: "string", default: "1" } } });
  process.env.RACE_LOG ??= "1";
  const race = playRace(loadData(), values.map!, Number(values.seed), Number(values.days), (s) => {
    // RACE_DIARY=1: each player's last AI diary pages (what each hero went for and what held it back).
    if (process.env.RACE_DIARY) for (const p of s.players.filter((p) => p.controller === "ai" && p.alive)) for (const page of (p.aiDiary ?? []).slice(-3)) console.error(`== ${PLAYER_NAMES[p.color]} day ${page.day}\n  ${page.lines.join("\n  ")}`);
    // RACE_STATE=<file>: the game as it ended, to look into (a game that never ends, say).
    if (process.env.RACE_STATE) writeFileSync(process.env.RACE_STATE, JSON.stringify(s));
  });
  console.log(JSON.stringify(race));
}
