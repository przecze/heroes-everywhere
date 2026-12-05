// The map's things, one handler each, in quantities (graph.ts prices them by the goals): what a player knows a thing
// holds, not what the dice put in it. A Flotsam is 5 wood and 175 gold on average, a Sea Chest 1,150 gold and a tenth
// of a treasure artifact, a Mercenary Camp a point of attack, worth 3% of the army the hero leads (graph.ts PRIM). So
// the same shrine is worth little to a scout and much to a main hero with 40,000 of troops, and a Library of
// Enlightenment (8 points) is worth a detour that a Lean To is not. Most-placed first (the bundled maps, 2026-11-04:
// artifacts in 221 of 228 maps, then treasure chests, campfires, flotsam, sea chests, wagons, skeletons, shrines...).
// What isn't here yet falls back to the older tables (aiPlaces.ts) as a single number.
import { treeKind } from "../rewardable.ts";
import { ARTIFACT_INFO } from "../../artifactData.ts";
import { randomArtifactPool } from "../artifacts.ts";
import { artifactWorth, objectWorth } from "../aiWorth.ts";
import { PRIMARY_SHRINES } from "../rules.ts";
import { experienceForLevel } from "../experience.ts";
import { maxMana } from "../magic.ts";
import { training } from "../visit.ts";
import { type AdvObject, Obj } from "../types.ts";
import { armyGold } from "./fight.ts";
import type { World } from "../world.ts";
import { type Gives, type Look, HOLD, PRIM } from "./graph.ts";
import { env, knows } from "./mind.ts";
import { perGame } from "./memo.ts";
import { isBarren } from "./fog.ts";
import { CARTOGRAPHER_PRICE, cartographerShows } from "../objects.ts";
import { pricedArmy } from "./rivals.ts";

/** FR_THINGS=0: the older tables' single numbers for these things. */
export const THINGS = env("FR_THINGS") !== "0";
/** An artifact found by another hero reaches the main hero later: this share of its worth there. */
const HANDED = Number(env("FR_HANDED") ?? 0.7);

const PRIMARY = ["attack", "defence", "spellpower", "knowledge"];

/**
 * What an artifact is worth to the hero who will wear it: its primary skills at the goals' price of a point, and what
 * the older rules (aiWorth.ts artifactWorth: a set finished, a second spellbook, the sea's, archery's) say of the rest.
 */
export function artifactPrice(l: Look, id: number): number {
  const wearer = l.main || !l.mainHero ? l.h : l.mainHero;
  // (Another hero's find is worth what it does for the main hero, once handed over.)
  const prim = l.main || !l.mainHero ? l.goals.prim : mainPrim(l);
  const bonuses = ARTIFACT_INFO[id]?.bonuses ?? [];
  let skills = 0;
  let rest = false;
  for (const b of bonuses) {
    const i = b.type === "PRIMARY_SKILL" && !b.limiters?.length ? PRIMARY.indexOf(String(b.subtype)) : -1;
    if (i >= 0) skills += (b.val ?? 0) * prim[i];
    else rest = true;
  }
  const older = artifactWorth(l.s, l.w, wearer, id);
  const v = !bonuses.length ? older : skills + (rest ? (skills ? 0.5 : 1) * older : 0);
  return (l.main || !l.mainHero ? 1 : HANDED) * v;
}

/** The main hero's price of a primary skill point (another hero's finds are worn by it). */
function mainPrim(l: Look): number[] {
  const m = l.mainHero!;
  return PRIM.map((k, i) => pricedArmy(l.s, l.w, m.owner, armyGold(l.w, m.army)) * HOLD * k * (i < 2 ? 1 : m.spells ? 1 : 0.1));
}

/** The mean worth of an artifact of these classes (T treasure, N minor, J major, R relic), by their odds. */
const pools = new WeakMap<World, Map<string, number[]>>();
function classPrice(l: Look, odds: [string, number][]): number {
  let byClass = pools.get(l.w);
  if (!byClass) pools.set(l.w, (byClass = new Map()));
  let v = 0;
  for (const [tier, p] of odds) {
    let pool = byClass.get(tier);
    if (!pool) byClass.set(tier, (pool = randomArtifactPool(l.w.data.artifacts, tier)));
    if (!pool.length) continue;
    // (A sample of the class: the mean of a dozen spread through it.)
    const step = Math.max(1, Math.floor(pool.length / 12));
    let sum = 0;
    let n = 0;
    for (let k = 0; k < pool.length; k += step) (sum += artifactPrice(l, pool[k])), n++;
    v += p * (sum / n);
  }
  return v;
}

const res = (r: number, n: number) => {
  const out = [0, 0, 0, 0, 0, 0, 0];
  out[r] = n;
  return out;
};
/** n of one resource among these, not known which: n / k of each. */
const anyOf = (kinds: number[], n: number) => {
  const out = [0, 0, 0, 0, 0, 0, 0];
  for (const r of kinds) out[r] = n / kinds.length;
  return out;
};

/** What this thing brings the hero (undefined: not a thing handled here, or nothing). */
export function describeThing(l: Look, o: AdvObject): Gives | undefined {
  if (!THINGS) return undefined;
  const { s, w, h } = l;
  // (The older tables know when a thing has been had: visited this week, by this hero, emptied.)
  const had = () => !(objectWorth(s, w, h, o, []) > 0);
  switch (o.type) {
    case Obj.ARTIFACT:
      return { gear: artifactPrice(l, o.subid) };
    case 29: // Flotsam: nothing, 5 wood, 5 wood and 200 gold, 10 wood and 500 gold, equally likely.
      return { res: [5, 0, 0, 0, 0, 0, 175] };
    case 82: // Sea Chest: nothing (20%), 1,500 gold (70%), 1,000 gold and a treasure artifact (10%).
      return { res: res(6, 1150), gear: classPrice(l, [["T", 0.1]]) };
    case 86: // Shipwreck Survivor: an artifact, treasure 55%, minor 20%, major 20%, relic 5%.
      return { gear: classPrice(l, [["T", 0.55], ["N", 0.2], ["J", 0.2], ["R", 0.05]]) };
    case 22: // Skeleton: a treasure (10%) or minor (10%) artifact, for the first visitor.
      return had() ? undefined : { gear: classPrice(l, [["T", 0.1], ["N", 0.1]]) };
    case 105: // Wagon: a treasure (20%) or minor (20%) artifact, or 2-5 of a resource (50%), for the first visitor.
      return had() ? undefined : { res: anyOf([0, 1, 2, 3, 4, 5], 0.5 * 3.5), gear: classPrice(l, [["T", 0.2], ["N", 0.2]]) };
    case 39: // Lean To: 1-5 of a resource (not gold), for the first visitor.
      return had() ? undefined : { res: anyOf([0, 1, 2, 3, 4, 5], 3) };
    case 55: // Mystical Garden: 5 gems or 500 gold, weekly.
      return had() ? undefined : { res: [0, 0, 0, 0, 0, 2.5, 250] };
    case 112: // Windmill: 3-6 of a rare resource (or ore), weekly.
      return had() ? undefined : { res: anyOf([1, 2, 3, 4, 5], 4.5) };
    case 109: // Water Wheel: 500 gold in the first week, then 1,000, weekly.
      return had() ? undefined : { res: res(6, s.day > 7 ? 1000 : 500) };
    case 32: // Garden of Revelation, Mercenary Camp, Marletto Tower, Star Axis: a primary skill, once per hero.
    case 51:
    case 23:
    case 61: {
      if (o.visitors?.includes(h.id)) return undefined;
      const [skill, n] = PRIMARY_SHRINES[o.type];
      const primary = [0, 0, 0, 0];
      primary[skill] = n;
      return { primary };
    }
    case 4: // Arena: +2 attack or defense; Schools: +1 for 1,000 gold (the AI takes the weaker skill: either is the same here).
    case 47:
    case 107: {
      if (o.visitors?.includes(h.id)) return undefined;
      const t = training(o);
      if (s.players[h.owner].resources[6] < t.cost) return undefined;
      const primary = [0, 0, 0, 0];
      primary[t.skills[0]] = t.amount;
      return { primary, res: t.cost ? res(6, -t.cost) : undefined };
    }
    case 13: {
      // Cartographer: the map of its kind of ground for 10,000 gold, once per player: the black tiles it shows, priced
      // as the tiles a walk uncovers are (land, where towns stand; a tenth for water and rock). The older table bought
      // it only with 25,000 in the purse, for a flat 1,000: not once in the 228 census games of 2026-11-22 (78 maps
      // have one), while searches for unseen rivals took main armies weeks. PL_CARTOGRAPHER=0: the older table.
      if (env("PL_CARTOGRAPHER") === "0") break;
      if (((o.data?.boughtBy as number[] | undefined) ?? []).includes(h.owner) || s.players[h.owner].resources[6] < CARTOGRAPHER_PRICE) return undefined;
      const memo = perGame(w, "cartographer", () => new Map<string, number>());
      const key = `${s.day}|${h.owner}|${o.subid}`;
      let n = memo.get(key);
      if (n === undefined) {
        n = 0;
        for (let i = 0; i < w.levels * w.size * w.size; i++) if (cartographerShows(w, o.subid, i) && !knows(s, h.owner, i)) n += isBarren(w, i) ? 0.1 : 1;
        memo.set(key, n);
      }
      return n >= 1 ? { sight: n, res: res(6, -CARTOGRAPHER_PRICE) } : undefined;
    }
    case 100: // Learning Stone: 1,000 experience, once per hero.
      return o.visitors?.includes(h.id) ? undefined : { xp: 1000 };
    case 102: {
      // Tree of Knowledge: a level, once per hero, free or for 2,000 gold or 10 gems: its price known once a hero of
      // this player has stood at it (rewardable.ts treeKind), till then hoped free.
      if (o.visitors?.includes(h.id)) return undefined;
      const xp = Math.max(0, experienceForLevel(h.level + 1) - h.experience);
      const kind = o.scouted?.includes(h.owner) ? treeKind(w, o) : 0;
      if (!kind) return { xp };
      const [r, n] = kind === 1 ? [6, 2000] : [5, 10];
      return s.players[h.owner].resources[r] < n ? undefined : { xp, res: res(r, -n) };
    }
    case 41: // Library of Enlightenment: +2 to every primary skill, from level 10 (less with Diplomacy).
      return had() ? undefined : { primary: [2, 2, 2, 2] };
    case 49: // Magic Well: the spell points back.
      return h.spells && h.wellDay !== s.day ? { mana: Math.max(0, maxMana(h) - (h.mana ?? 0)) } : undefined;
    case 48: // Magic Spring: spell points up to double, weekly.
      return had() ? undefined : { mana: Math.max(0, 2 * maxMana(h) - (h.mana ?? 0)) };
    case 94: // Stables: 300 movement today (HotA), and the week's.
      return had() ? undefined : { move: 300 };
    case 11: // Buoy, Temple: +1 morale till the next battle; Rally Flag, Oasis... handled by the older table's checks.
    case 96:
    case 28: // Faerie Ring, Fountain of Fortune, Idol of Fortune, Mermaids: luck.
    case 30:
    case 38:
    case 52:
      return had() ? undefined : { boost: o.type === 96 ? 1.5 : 1 };
    case 31: // Fountain of Youth, Watering Hole: morale and 400 movement; Oasis: morale and 800 (objects.ts).
    case 110:
      return had() ? undefined : { boost: 1, move: 400 };
    case 56:
      return had() ? undefined : { boost: 1, move: 800 };
    case 14: // Swan Pond: +2 luck, and the rest of the day's walk.
      return had() ? undefined : { boost: 2, move: -h.movement };
    case 64: // Rally Flag: luck, morale and 400 movement.
      return had() ? undefined : { boost: 2, move: 400 };
    case 113: {
      // Witch Hut: its skill, once seen (the older table knows when the hero can learn it).
      const v = objectWorth(s, w, h, o, []);
      return v > 0 ? { gear: v * (l.main ? 1 : 0.3) } : undefined;
    }
    default:
      return undefined;
  }
}
