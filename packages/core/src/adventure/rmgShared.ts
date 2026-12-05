// What the random map generator's steps share (rmg.ts runs them; each step is its own file): the ids and settings of
// what they place, and who plays what, known from the options alone before any map is made. A leaf: the steps and
// rmg.ts both import it, so no step needs rmg.ts itself.
import type { PlayerSlot } from "@heroes/formats";
import { PERSONALITIES } from "./aiPersonality.ts";
import { type HasRng, random, randInt } from "../rng.ts";
import type { RandomMapOptions } from "./rmg.ts";

/** A Border Guard and the Keymaster's Tent of its colour (subid 0-7). */
export const BORDER_GUARD = 9;
export const KEYMASTER = 10;
/** A guided first game's foe beside the town (rmg ":g"): Peasants, a handful. */
export const GUIDED_FOE = 139;
export const GUIDED_COUNT = 8;
/**
 * A random map's monsters: hostile (mood 4-10, heroes.thelazy.net Wandering creature) and, as on
 * all of HotA's standard templates, joining only for gold and only half of them (Diplomacy).
 */
export const RMG_MONSTER = { character: 3, joinOnlyForMoney: true, joiningPercentage: 50 };

/** The object types that are scenery in the way (the obstacle step places them, the checks read them). */
export const OBSTACLE_IDS = new Set([...Array.from({ length: 46 }, (_, i) => 116 + i), ...Array.from({ length: 23 }, (_, i) => 177 + i), 206, 207, 208, 209, 210, 211]);

/** How many guards of a level stand in a passage at normal strength. */
export function guardCount(level: number): number {
  return [0, 30, 22, 16, 12, 8, 5, 3][level] ?? 3;
}

/** Each player's town (faction index): the generator's first draws, so known without making the map. */
export function randomMapFactions(o: RandomMapOptions): number[] {
  const rng: HasRng = { rng: o.seed | 0 || 1 };
  random(rng); // the ring's turn
  const drawn = Array.from({ length: o.players }, () => randInt(rng, 0, 8));
  if (o.faction !== undefined) drawn[0] = o.faction;
  return drawn;
}

/**
 * Each player's team on a random map, or none when nobody is allied: the original's two rows
 * (VCMI's CMapGenerator: the players who may be human in `teams` teams, then the computer-only ones
 * in `compTeams` of their own, never mixed; 0 teams: each alone). A row's players are dealt out in
 * order, as evenly as they go.
 */
export function randomMapTeams(o: RandomMapOptions): number[] | undefined {
  const compTeams = o.compTeams ?? (o.allied ? 1 : 0);
  const comps = o.players - o.humans;
  if (!o.teams && !compTeams) return undefined;
  const row = (n: number, k: number, from: number) => Array.from({ length: n }, (_, i) => from + (k > 0 && k < n ? Math.floor((i * k) / n) : i));
  const humans = row(o.humans, o.teams ?? 0, 0);
  return [...humans, ...row(comps, compTeams, humans.length ? Math.max(...humans) + 1 : 0)];
}

/** A random map's AI tactic for a player (h3m's: 0 random, 1 warrior, 2 builder, 3 explorer). */
const aiTactic = (o: RandomMapOptions, p: number) => (!o.ai ? 0 : o.ai === "fresh" ? 4 : 1 + (o.ai === "mixed" ? Math.abs((o.seed * 31 + p * 7919) | 0) % 3 : PERSONALITIES.indexOf(o.ai)));

/** The player slots of a random map (who may play, each one's town), without making it. */
export function randomMapSlots(o: RandomMapOptions): PlayerSlot[] {
  const factions = randomMapFactions(o);
  const teams = randomMapTeams(o);
  return Array.from({ length: 8 }, (_, p) =>
    p < o.players
      ? { canHuman: p < o.humans, canComputer: true, aiTactic: aiTactic(o, p), allowedFactions: 1 << factions[p], randomFaction: false, randomHero: true, mainHero: -1, ...(teams ? { team: teams[p] } : {}) }
      : { canHuman: false, canComputer: false },
  );
}
