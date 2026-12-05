// What each thing on the map brings a hero, in quantities (graph.ts prices them by the kingdom's goals): its descriptor.
// A pile gives its resources, a mine its daily output, a guard its experience less the troops the fight costs (played
// out, fight.ts) and what lies behind it (unlock.ts), a town of ours the troops waiting there, a rival's town itself.
// Kinds the older tables (aiPlaces.ts PLACES, the banks) already weigh give that worth as one number until they get a
// descriptor of their own.
import { allied, dwellingCreatures, dwellingGuards, dwellingPrice, mapHeroesOf, boatSpot, isAirshipYard } from "../rules.ts";
import { type AdvObject, type AdventureState, type ArmySlot, type Hero, Obj } from "../types.ts";
import type { World } from "../world.ts";
import { visitTile } from "../world.ts";
import { affordableCount } from "../town.ts";
import { objectWorth } from "../aiWorth.ts";
import { BANKS } from "../../bankData.ts";
import { rewardOpen, rewardableDef } from "../rewardable.ts";
import { isAirship } from "../movement.ts";
import { B } from "../town.ts";
import { landRegions, locked } from "../ai.ts";
import { armyGold, againstBanded, againstMonster, againstTown, monsterOutcomes, playOut, priceOf } from "./fight.ts";
import { gateTiles, guardTiles, opens, sails, unknownWay } from "./unlock.ts";
import { type Gives, type Look, STAKE, expected, fightPart, price } from "./graph.ts";
import { env, note } from "./mind.ts";
import { describeThing } from "./things.ts";
import { heroPrize, townPrize } from "./rivals.ts";
import { spareGarrison } from "./garrison.ts";
import { victoryOf } from "./victory.ts";

/** A town taken: a neutral one, a rival's (the game is won by taking them). */
export const TOWN_NEUTRAL = Number(env("FR_TOWN") ?? 20000);
export const TOWN_RIVAL = Number(env("FR_RIVALTOWN") ?? 40000);
/** A rival hero beaten, on top of its army. */
export const KILL = Number(env("FR_KILL") ?? 3000);
export const OTHERS_FIGHT = env("FR_OTHERS_FIGHT") === "1";
/** The troops waiting in a town (share of the main army) another hero fetches for the main one. */
export const COURIER = Number(env("FR_COURIER") ?? 0.1);
/**
 * Troops a town holds that the main army has no room for, as a second army for `h` (heroes.ts STRIKE): 0 when they
 * aren't worth one. (Sands of Blood, seed 1, 2026-11-04: Tan's Castle held 75,000 of Castle troops; its Necropolis main
 * hero, 7 slots full, couldn't take them, it was too near for a courier to fetch them, and they sat there while the
 * last rival held on.)
 */
export function secondArmy(s: AdventureState, w: World, h: Hero, o: AdvObject, m: Hero | undefined): number {
  if (!SECOND || !m || h.id === m.id) return 0;
  if (spareGarrison(s, w, h.owner, o) < armyGold(w, o.town!.garrison)) return 0;
  let free = m.army.filter((x) => !x).length;
  const own = o.town!.garrison.filter((x) => x && h.army.some((y) => !y || y.creature === x.creature)).sort((a, b) => armyGold(w, [b]) - armyGold(w, [a]));
  let left = 0;
  for (const x of own) {
    if (m.army.some((y) => y?.creature === x!.creature)) continue;
    if (free > 0) free--;
    else left += armyGold(w, [x]);
  }
  return left > 0 && armyGold(w, h.army) + left >= SECOND * armyGold(w, m.army) ? left : 0;
}

/**
 * Whether a courier can walk a town's troops to the main hero: the town's gate and the hero on one stretch of land
 * (FR_COURIERLAND=0: assumed always). The owner's Realm of Chaos, Green, 2026-11-03: the main hero sailed off to another
 * island; at home a level-2 helper took each week's 15,000-50,000 "for it", couldn't bring them, wandered with them and
 * was beaten, the main hero fought on with 5,000, and new heroes were hired to stand in the emptied town.
 */
export function courierReaches(w: World, o: AdvObject, m: Hero): boolean {
  if (env("FR_COURIERLAND") === "0") return true;
  const r = landRegions(w);
  const a = r[visitTile(w, o)];
  return a >= 0 && a === r[w.index(m.x, m.y, m.z)];
}
/** A second army's share of the main one (heroes.ts STRIKE, read here too to keep the import ring away). */
const SECOND = Number(env("FR_STRIKE") ?? 0.25);
/** The share of its army the main hero may lose in a fight with a guard (a bank: 0.1 less). */
export const MAIN_SHARE = Number(env("FR_SHARE") ?? 0.6);
/** FR_BREAKS=0: a guarded garrison is worth nothing (as before 2026-11-03: never attacked). */
const BREAKS = env("FR_BREAKS") !== "0";
/** FR_WAYNEAR=1: a monolith in reach with an unseen exit is worth the black land too (not only one behind a guard). */
const WAY_NEAR = env("FR_WAYNEAR") === "1";

/** What lies beyond these tiles (unlock.ts), for the main hero once its routes are known. */
export function beyond(l: Look, opening: () => Set<number>, what: string, area = false): number {
  if (!l.routes || !l.through) return 0;
  return opens(l.s, l.w, l.h, l.routes, l.through, opening, what, area);
}


/** What beating this guard is worth to the hero (experience less the troops it costs), or undefined if it loses. */
export function guardValue(l: Look, g: AdvObject): number | undefined {
  const known = l.guards.get(g.id);
  if (known !== undefined) return Number.isNaN(known) ? undefined : known;
  // The main hero: its expected worth over the band (graph.ts expected), weighed against the kingdom's worth.
  if (l.main) {
    const outs = monsterOutcomes(l.s, l.w, l.h, g);
    const passed = !!l.through?.(visitTile(l.w, g));
    // (The map's monster to beat is the prize itself: victory.ts.)
    const far = (passed ? 0 : beyond(l, () => guardTiles(l.w, g), `g${g.id}`)) + victoryOf(l.s, l.h, g);
    const v = expected(l.goals, outs, far, armyGold(l.w, l.h.army) * l.goals.loss + STAKE, l.wealth);
    // (A guard the routes pass anyway is a price on the way, whatever its sign; one to be gone for must pay.)
    const ok = passed || v > 0;
    if (env("FR_DEBUG")) note(l.s, l.h.owner, `  guard ${g.id} ${l.w.creatures[g.subid]?.name} x${g.amount}: won ${outs.filter((o) => o.win).length}/${outs.length} lost ${Math.round(outs.reduce((a, o) => a + o.lost, 0) / outs.length)} xp ${Math.round(outs.reduce((a, o) => a + o.xp, 0) / outs.length)} opens ${Math.round(far)} -> ${ok ? Math.round(v) : "no"}`);
    l.guards.set(g.id, ok ? v : NaN);
    return ok ? v : undefined;
  }
  // (Another hero: the band's top, fought only when it costs next to nothing and FR_OTHERS_FIGHT says so.)
  const out = againstMonster(l.s, l.w, l.h, g);
  const v = out.win ? fightPart(l.goals, out) : NaN;
  const ok = out.win && OTHERS_FIGHT && out.share < 0.08;
  l.guards.set(g.id, ok ? v : NaN);
  return ok ? v : undefined;
}

/** A descriptor's answer: what the thing gives, and whether a worth below nothing counts as nothing. */
export interface Described {
  gives: Gives;
  /** The visit is worth nothing rather than less (its parts are weighed together). */
  floor?: boolean;
}

/** What reaching this object is worth to the hero, in gold (0: nothing). */
export function objectValue(l: Look, o: AdvObject): number {
  const d = describe(l, o);
  if (!d) return 0;
  const v = price(l.goals, d.gives);
  return d.floor ? Math.max(0, v) : v;
}

/** What reaching this object brings the hero (undefined: nothing, or not to be gone to), the map's victory too. */
export function describe(l: Look, o: AdvObject): Described | undefined {
  const d = describeOwn(l, o);
  const victory = victoryOf(l.s, l.h, o);
  if (!victory) return d;
  // (Nothing else there: worth going to only when it's ours, the town the artifact is brought to; a rival's thing
  // undescribed is one the hero can't take.)
  if (!d) return o.owner === l.h.owner ? { gives: { victory } } : undefined;
  return { ...d, gives: { ...d.gives, victory } };
}

function describeOwn(l: Look, o: AdvObject): Described | undefined {
  const { s, w, h } = l;
  if (o.owner >= 0 && allied(s, o.owner, h.owner) && o.type !== Obj.TOWN) return undefined;
  // (A monolith or gate to somewhere nobody has seen: unlock.ts.)
  const way = WAY_NEAR ? unknownWay(s, w, h, o) : 0;
  if (way) return { gives: { opens: way } };
  // (A configurable place with nothing for this hero now: had already, or a shrine's spell it can't learn. Province,
  // 2026-11-04: two heroes went back to a Shrine of Magic Mystery every day for a spell they couldn't learn.)
  if (rewardOpen(s, w, h, o) === false) return undefined;
  // (The things with handlers of their own: things.ts.)
  const thing = describeThing(l, o);
  if (thing) return { gives: thing, floor: true };
  const share = (n: number) => (l.main ? n : n * 0.6);
  switch (o.type) {
    case Obj.RESOURCE: {
      const res = [0, 0, 0, 0, 0, 0, 0];
      res[o.subid] = o.amount ?? (o.subid === 6 ? 750 : 5);
      return { gives: { res } };
    }
    case Obj.MINE: {
      if (o.owner === h.owner) return undefined;
      const r = o.subid >= 7 ? -1 : o.subid;
      if (r < 0) return undefined;
      const daily = [0, 0, 0, 0, 0, 0, 0];
      daily[r] = r === 6 ? 1000 : r === 0 || r === 2 ? 2 : 1;
      const guards = (o.army ?? []).filter((x): x is ArmySlot => !!x);
      if (!guards.length) return { gives: { daily } };
      const out = playOut(s, w, h, guards, o.id);
      if (!out.win || out.share > (l.main ? 0.5 : 0.08)) return undefined;
      return { gives: { xp: out.xp, lost: out.lost, daily } };
    }
    case Obj.MONSTER:
      return undefined;
    case Obj.TOWN: {
      if (o.owner === h.owner) {
        // Home: the main hero takes the troops waiting there and buys the week's; another one hasn't much to do.
        const g = armyGold(w, o.town!.garrison.filter((x) => x && h.army.some((y) => !y || y.creature === x.creature)));
        // (With another hero of ours to bring them, the main hero's days are its fights', not the road
        // home: the troops are the courier's errand, and the main hero takes them only on today's walk. The owner's Province
        // game: Victoria never went home, Bertram, level 1, brought the troops.)
        // (Unless the main hero has nothing else to do: the owner's Province seat, seed 1, 2026-11-05, Melchior, 16,800 strong,
        // stood nine days in its emptied corner while 25,000 of the town's troops waited.)
        const ferried = !l.idle && mapHeroesOf(s, h.owner).length > 1 && courierReaches(w, o, h) && (l.routes?.get(visitTile(w, o))?.cost ?? Infinity) > h.movement;
        // (The main hero counts only what it may take: not what holds the town, garrison.ts.)
        const mine = Math.min(g, spareGarrison(s, w, h.owner, o));
        if (l.main) return { gives: { troops: mine > 0.1 * armyGold(w, h.army) && !ferried ? mine : 0, town: l.calls.get(o.id) ?? 0, opens: yardValue(l, o) } };
        // Another hero fetches them for the main one when they are worth it and the main hero is more than a day away.
        const m = l.mainHero;
        // Troops the main army has no room for are a second army's (heroes.ts STRIKE): the hero that takes them fights
        // with them. (Sands of Blood, seed 1, 2026-11-04: Tan's Castle held 75,000 of Castle troops; its Necropolis main
        // hero, 7 slots full, couldn't take them, it was too near for a courier to fetch them, and they sat there while the
        // last rival held on.)
        const left = secondArmy(s, w, h, o, m);
        if (left > 0) return { gives: { troops: left } };
        if (!m || (spareGarrison(s, w, h.owner, o) < armyGold(w, o.town!.garrison) ? 0 : g) < COURIER * armyGold(w, m.army)) return { gives: { opens: yardValue(l, o) } };
        const away = Math.max(Math.abs(m.x - o.x), Math.abs(m.y - o.y)) * 100 > m.maxMovement || m.z !== o.z;
        return away && courierReaches(w, o, m) ? { gives: { troops: 0.8 * g } } : undefined;
      }
      // Someone else's: taken if the siege, played out, is won (a rival's towns are the game: they count double).
      const keeper = s.heroes.find((x) => !x.removed && x.garrison === o.id);
      const out = againstTown(s, w, h, o, keeper);
      if (!out.win || out.share > (l.main ? 0.6 : 0.05)) return undefined;
      const rival = o.owner >= 0 && !allied(s, o.owner, h.owner);
      return { gives: { xp: out.xp, lost: out.lost, town: townPrize(s, w, h.owner, o, rival ? TOWN_RIVAL : TOWN_NEUTRAL), rival: keeper ? heroPrize(s, w, h.owner, keeper, 0) : 0 } };
    }
    case 10: {
      // A Keymaster's Tent: the key, worth what the gates of its colour open.
      if (s.players[h.owner].keys?.includes(o.subid)) return undefined;
      const gates = gateTiles(s, w, o.subid);
      const d = { gives: { worth: 300 + (gates.size ? 1200 : 0), opens: gates.size ? beyond(l, () => gates, `k${o.subid}`) : 0 } };
      if (env("FR_DEBUG")) note(s, h.owner, `  tent ${o.subid} for ${h.name}: ${Math.round(price(l.goals, d.gives))}`);
      return d;
    }
    case 9:
    case 212:
      // A border guard or gate with its key in hand: the way through, worth what it opens.
      if (o.subid === 1001 || o.subid === 1000) return { gives: { worth: share(Math.max(0, objectWorth(s, w, h, o, []))) } };
      return locked(s, w, h, o) ? undefined : { gives: { worth: 800, opens: beyond(l, () => new Set([visitTile(w, o)]), `b${o.id}`) } };
    case Obj.TREASURE_CHEST:
      // (The main hero takes the experience: 500-1500.)
      return l.main ? { gives: { xp: 1000 } } : { gives: { res: [0, 0, 0, 0, 0, 0, 1500] } };
    case 8:
      // A free boat: worth the coasts it reaches (a scout on a ship, the owner).
      if (h.boat !== undefined || isAirship(o) || o.carriedBy !== undefined || !l.routes) return undefined;
      return { gives: { opens: sails(s, w, h, l.routes, visitTile(w, o)) } };
    case Obj.SHIPYARD:
      // A shipyard: flagged, and a boat built there worth the coasts it reaches (the guard at the yard gets that too).
      return { gives: { worth: share(Math.max(0, objectWorth(s, w, h, o, []))), opens: yardValue(l, o) } };
    case Obj.CAMPFIRE:
      return { gives: { res: [0, 0, 0, 0, 0, 0, 500], worth: 5 * 300 } };
    case Obj.GARRISON:
    case Obj.GARRISON2: {
      // A guarded garrison: a break (2026-11-03). Its guards, seen by their bands, fought when 3 of 4 counts in
      // them are won; worth what it opens, the black land behind it counted tile by tile (a new area to explore).
      const guards = (o.army ?? []).filter((x): x is ArmySlot => !!x && x.count > 0);
      if (o.owner === h.owner || !guards.length) return { gives: { worth: Math.max(0, objectWorth(s, w, h, o, [])) } };
      if (!BREAKS || !l.main) return undefined;
      const out = againstBanded(s, w, h, guards, o.id);
      if (env("FR_DEBUG") && (!out.win || out.share > MAIN_SHARE)) note(s, h.owner, `  garrison ${o.id}: ${guards.map((x) => `${x.count} ${w.creatures[x.creature]?.name}`).join(", ")}: win ${out.win} share ${out.share.toFixed(2)} -> no`);
      if (!out.win || out.share > MAIN_SHARE) return undefined;
      const far = beyond(l, () => new Set([visitTile(w, o)]), `b${o.id}`, true);
      if (env("FR_DEBUG")) note(s, h.owner, `  garrison ${o.id}: lost ${Math.round(out.lost)} share ${out.share.toFixed(2)} xp ${Math.round(out.xp)} opens ${Math.round(far)}`);
      return { gives: { xp: out.xp, lost: out.lost, opens: far }, floor: true };
    }
    case 17:
    case 20: {
      // A creature dwelling (a Golem Factory, an Elemental Conflux: several): flagged (its creatures join the town's
      // growth) and what's for sale that the army has room for and the purse allows.
      // (Golems Aplenty, 2026-11-04: an owned Golem Factory was worth 1,500 whenever it had golems, room or not; four
      // heroes with full armies walked to two of them every day for sixty days and never left their tunnel.)
      const creatures = dwellingCreatures(o) ?? [];
      const c = w.creatures[creatures[0]];
      if (!c) return undefined;
      // Its guards (a level 5-7 dwelling's three weeks of growth, a special one's), played out like any fight: on
      // [HotA] Long Road the main hero walked into a Labyrinth's eight guards for its Minotaurs and died on day 4.
      const guards = o.owner === h.owner ? [] : dwellingGuards(s, w, o, h);
      const gives: Gives = {};
      if (guards.length) {
        if (!l.main && !OTHERS_FIGHT) return undefined;
        const out = playOut(s, w, h, guards, o.id);
        if (!out.win || out.share > (l.main ? 0.5 : 0.08)) return undefined;
        gives.xp = out.xp;
        gives.lost = out.lost;
      }
      let free = h.army.filter((x) => !x).length;
      const purse = [...s.players[h.owner].resources];
      let bought = 0;
      creatures.forEach((creature, slot) => {
        const x = w.creatures[creature];
        if (!x) return;
        const has = h.army.some((y) => y?.creature === creature);
        if (!has && free <= 0) return;
        const price = dwellingPrice(w, o, creature);
        const n = affordableCount(price, purse, o.dwelling?.available[slot] ?? 0);
        if (n <= 0) return;
        if (!has) free--;
        price.forEach((p, r) => (purse[r] -= p * n));
        bought += n * x.cost[6];
      });
      gives.worth = o.owner === h.owner ? 0 : creatures.reduce((a, k) => a + 400 + (w.creatures[k]?.growth ?? 0) * (w.creatures[k]?.cost[6] ?? 0) * 0.3, 0);
      gives.troops = l.main ? bought * 0.4 : 0;
      if (!gives.worth && !gives.troops) return undefined;
      return { gives, floor: true };
    }
    // Experience and primary skills: the main hero's (another hero's are worth little: it doesn't fight).
    case 100: // Learning Stone
    case 102: // Tree of Knowledge
    case 4: // Arena
    case 23: // Marletto Tower
    case 32: // Garden of Revelation
    case 51: // Mercenary Camp
    case 61: // Star Axis
      if (o.visitors?.includes(h.id)) return undefined;
      return { gives: { worth: l.main ? 3000 : 300 } };
    default: {
      const bank = BANKS[`${o.type}:${o.subid}`];
      if (bank && !(rewardableDef(o) && !rewardableDef(o)!.bank)) return describeBank(l, o);
      const v = objectWorth(s, w, h, o, []);
      return v > 0 ? { gives: { worth: share(v) } } : undefined;
    }
  }
}

/**
 * A creature bank: its loot (the levels' mean, or the rolled level's) and the experience, less the troops the battle,
 * played out against its guards (the strongest level's until it's been looked at), costs. The main hero's only.
 */
function describeBank(l: Look, o: AdvObject): Described | undefined {
  const { s, w, h } = l;
  const bank = BANKS[`${o.type}:${o.subid}`]!;
  if (o.bank?.cleared || !l.main) return undefined;
  const levels = o.bank ? [bank.levels[o.bank.level]] : bank.levels;
  const strongest = [...levels].sort((a, b) => armyGold(w, b.guards.map(([creature, count]) => ({ creature, count }))) - armyGold(w, a.guards.map(([creature, count]) => ({ creature, count }))))[0];
  const guards = o.bank?.guards ?? strongest.guards.map(([creature, count]) => ({ creature, count }));
  const out = playOut(s, w, h, guards, o.id, !bank.ordinary);
  if (!out.win || out.share > MAIN_SHARE - 0.1) return undefined;
  const lootOf = (lv: (typeof bank.levels)[number]) =>
    (lv.resources ?? []).reduce((a, n, r) => a + n * l.worth[r], 0) + (lv.artifacts?.length ?? 0) * 2500 + (lv.creatures ?? []).reduce((a, [c, n]) => a + n * priceOf(w, c), 0) + (lv.spells ? 500 * lv.spells : 0);
  const total = levels.reduce((a, lv) => a + lv.chance, 0) || 1;
  const loot = levels.reduce((a, lv) => a + (lv.chance * lootOf(lv)) / total, 0);
  return { gives: { xp: out.xp, lost: out.lost, worth: loot } };
}

/** What a boat from this shipyard (a map one, a town's) is worth to the hero: the sea's coasts less its price. */
export function yardValue(l: Look, o: AdvObject): number {
  const { s, w, h } = l;
  if (h.boat !== undefined || !l.routes || isAirshipYard(o) || (o.type !== Obj.SHIPYARD && !o.town?.built.includes(B.SHIPYARD))) return 0;
  if (s.players[h.owner].resources[6] < 3000 || (o.owner >= 0 && o.owner !== h.owner)) return 0;
  // (One at sea at a time.)
  if (mapHeroesOf(s, h.owner).some((x) => x.boat !== undefined && !x.airship)) return 0;
  const spot = boatSpot(s, w, o);
  if (spot < 0) return 0;
  return Math.max(0, sails(s, w, h, l.routes, spot) - 1500);
}
