// The rivals as goals (the goal graph's step 6). The game is won by taking towns: a town is worth what it makes for
// the weeks ahead (its hall's gold, its dwellings' growth at the creatures' prices) on top of the flag, and a rival's
// last town is worth that rival's whole field army besides (a player with no town is out a week later, its heroes
// with it). A rival hero beaten is its army gone, but with more than one rival that helps every other player as much
// as us: its worth is shared out over the rivals still in. Before (8-player Free for All, 2026-11-04, 200 days): a main
// hero of 535,000 spent its last months chasing rival heroes worth their armies (100-200,000) while every town was a
// flat 40,000, and nobody won.
import { allied } from "../rules.ts";
import { garrisonHero, townInfo, townIncome, visitingHero, weeklyGrowth } from "../town.ts";
import { wornArtifacts } from "../artifacts.ts";
import { type AdventureState, type AdvObject, type Hero, Obj } from "../types.ts";
import { type World, visitTile } from "../world.ts";
import { dangerOf, townHolds } from "./danger.ts";
import { power } from "../aiThreat.ts";
import { armyGold, priceOf } from "./fight.ts";
import { env, mindOf } from "./mind.ts";
import { perGame } from "./memo.ts";

/** FR_RIVALS=0: towns at their flat worth and rival heroes at their whole army (as before). */
export const RIVALS = env("FR_RIVALS") !== "0";
/** Weeks of a town's making counted. */
const WEEKS = Number(env("FR_TOWNWEEKS") ?? 4);
/** The share of a week's growth bought (the gold runs out before the creatures do). */
const BOUGHT = Number(env("FR_BOUGHT") ?? 0.6);

/** The rivals still in for this player (not allied, alive). */
export function rivalsIn(s: AdventureState, player: number): number {
  return s.players.filter((p) => p.alive && p.color !== player && !allied(s, p.color, player)).length;
}

/** What a town makes in WEEKS weeks: its gold, and the growth bought at the creatures' prices. */
export function townMakes(s: AdventureState, w: World, o: AdvObject): number {
  return WEEKS * (townIncome(o)[6] * 7 + townGrowthWeek(s, w, o));
}

/** A week's growth of the town's creatures bought (BOUGHT of it), at their prices: the army a week of it makes. */
export function townGrowthWeek(s: AdventureState, w: World, o: AdvObject): number {
  const info = townInfo(o);
  if (!info || !o.town) return 0;
  const dwellings = perGame(w, "dwellingIds", () => {
    const ids: number[] = [];
    for (let i = 0; i < s.objects.length; i++) if (s.objects[i].type === 17 || s.objects[i].type === 20) ids.push(i);
    return ids;
  });
  let dSig = 0;
  if (o.owner >= 0) for (let i = 0; i < dwellings.length; i++) {
    const x = s.objects[dwellings[i]];
    if (!x.removed && x.owner === o.owner) dSig = (dSig * 31 + dwellings[i] + 1) | 0;
  }
  const gh = o.owner >= 0 ? garrisonHero(s, o) : undefined;
  const vh = o.owner >= 0 ? visitingHero(s, w, o) : undefined;
  let leg = 0;
  if (gh?.owner === o.owner) for (const a of wornArtifacts(gh)) if (a >= 118 && a <= 122) leg |= 1 << (a - 118);
  if (vh?.owner === o.owner) for (const a of wornArtifacts(vh)) if (a >= 118 && a <= 122) leg |= 1 << (a - 113);
  if (o.owner >= 0 && s.heroes.some((h) => !h.removed && h.owner === o.owner && wornArtifacts(h).includes(133))) leg |= 1 << 10;
  const key = `${s.day}:${o.owner}:${o.town.built.length}:${dSig}:${leg}:${s.week?.creature ?? -1}:${s.week?.deity ? 1 : 0}`;
  const memo = perGame(w, "townGrowthWeek", () => new Map<number, { key: string; v: number }>());
  const hit = memo.get(o.id);
  if (hit?.key === key) return hit.v;
  let week = 0;
  for (let level = 0; level < 7; level++) {
    const n = weeklyGrowth(w, o, level, s);
    if (!n) continue;
    const kinds = info.creatures[level] ?? [];
    // (The best of the level the town has built: the upgrade when its dwelling is up.)
    const c = kinds.length > 1 && o.town.built.some((b) => b === 37 + level) ? kinds[1] : kinds[0];
    week += BOUGHT * n * priceOf(w, c);
  }
  memo.set(o.id, { key, v: week });
  return week;
}

/**
 * Whether `rival` is known to hold at most one town (fair under `aiFair`: shrouded towns are hidden from `s.objects`,
 * so seeing 1 town does not prove it is the last unless Thieves' Guild row 0 or high map coverage confirms it).
 */
export function isLastTown(s: AdventureState, player: number, rival: number): boolean {
  if (rival < 0) return false;
  const knownIds = new Set<number>();
  for (const o of s.objects) if (o.town && !o.removed && o.owner === rival) knownIds.add(o.id);
  const mindTowns = player >= 0 ? (mindOf(s, player).towns ?? {}) : {};
  for (const [id, m] of Object.entries(mindTowns)) if (m.owner === rival && s.objects[Number(id)]?.town) knownIds.add(Number(id));
  if (knownIds.size > 1) return false;
  if (s.viewer === undefined || player < 0) return true;
  const places = s.ranks?.rows[0];
  if (places?.length) {
    const rankOf = (p: number) => places.findIndex((g) => g.includes(p));
    const rRank = rankOf(rival);
    const myRank = rankOf(player);
    const myTowns = s.objects.filter((o) => o.town && !o.removed && o.owner === player).length;
    if (rRank >= 0 && myRank >= 0) {
      if (myTowns >= 1 && rRank < myRank) return false;
      if (myTowns >= 2 && rRank === myRank) return false;
      if (myTowns === 1 && rRank >= myRank) return true;
    }
    for (let p = 0; p < s.players.length; p++) {
      if (p === rival || !s.players[p]?.alive || s.players[p].noTown) continue;
      const pRank = rankOf(p);
      if (pRank >= 0 && rRank >= 0 && rRank < pRank) return false;
    }
    const k = mindOf(s, player).known;
    if (k?.length) {
      let bits = 0;
      for (let i = 0; i < k.length; i++) {
        let v = k[i] >>> 0;
        v -= (v >>> 1) & 0x55555555;
        v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
        bits += (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
      }
      if (bits < k.length * 32 * 0.7) return false;
    }
  }
  return knownIds.size <= 1;
}

/** A town taken: its flag (`flat`), what it makes, and for a rival's last town the rival's heroes in the field. */
export function townPrize(s: AdventureState, w: World, player: number, o: AdvObject, flat: number): number {
  if (!RIVALS) return flat;
  let v = flat + townMakes(s, w, o);
  if (o.owner >= 0 && o.owner !== player && isLastTown(s, player, o.owner)) {
    v += s.heroes.filter((x) => !x.removed && x.owner === o.owner && x.garrison === undefined).reduce((a, x) => a + armyGold(w, x.army), 0);
  }
  return v;
}

/**
 * A rival hero beaten: its army, shared out over the rivals still in (beating it helps them all), the kill, and the
 * towns of ours it would take: each of ours in its two days' reach that doesn't hold against it, at the town's worth
 * over the rivals who could take it, by the share of rivals beyond the first (as the town calls; heroes.ts townCalls).
 * In an 8-player game (2026-11-04, seed 2) raiders of 100,000-500,000 retook Blue's towns behind its main army of
 * 2,000,000 for weeks, each worth a sixth of its army to Blue, less than any town ahead.
 */
/**
 * What a gold of a rival's army destroyed is worth to us when hero h fights it: heroPrize's army term (over the rivals
 * it is spread among), by the share of the kingdom's army that is not h's own. The owner, 2026-11-06 (AI53): a battle is
 * worth the damage it causes too, won or lost, "for my next attack that I'm cooking": the damage pays off through the
 * armies left to follow it up; a kingdom's only army trades itself for nothing. (Darwin's Prize seed 1 day 109, sim
 * records: at a flat worth Red's only army of 148,000 besieged a town at odds 0.25 to strip 190,000 of Elementals from
 * it, and came out with 16,000 and nothing to do.)
 */
export function damageWorth(s: AdventureState, w: World, player: number, h: Hero): number {
  const own = armyGold(w, h.army);
  const rest = kingdomArmies(s, w, player) - own;
  return (2 / (1 + Math.max(1, rivalsIn(s, player)))) * (rest / Math.max(1, rest + own));
}

/** The kingdom's armies in gold: its heroes' and its garrisons'. */
export function kingdomArmies(s: AdventureState, w: World, player: number): number {
  let v = 0;
  for (const x of s.heroes) if (!x.removed && x.owner === player) v += armyGold(w, x.army);
  for (const o of s.objects) if (o.town && !o.removed && o.owner === player) v += armyGold(w, o.town.garrison);
  return v;
}

export function heroPrize(s: AdventureState, w: World, player: number, e: Hero, kill: number): number {
  const army = armyGold(w, e.army);
  if (!RIVALS) return army + kill;
  return (2 * army) / (1 + Math.max(1, rivalsIn(s, player))) + kill + threatOf(s, w, player, e);
}

/** What a rival hero threatens: our towns in its two days' reach it would take, each over the rivals that could. */
export function threatOf(s: AdventureState, w: World, player: number, e: Hero): number {
  if (e.owner < 0) return 0;
  const d = dangerOf(s, w, player);
  // (Beaten, it takes none of them, ever: the town counts whole, in 1v1 too, unlike holding it, which the town calls
  // weigh by the rivals beyond the first. Strategy case vs-human-catch-intruder, 2026-11-04: a human hero of 858 walked
  // past our empty town; beating it was worth its army and the kill, 3,720, against 4,000 for a dwelling's plan, and
  // our hero of 12,500 went building.)
  const share = 1;
  const mine = d.reach.get(e.id);
  if (!mine) return 0;
  const p = power(w, e);
  let v = 0;
  for (const o of s.objects) {
    if (!o.town || o.removed || o.owner !== player) continue;
    const gate = visitTile(w, o);
    if (!mine.has(gate)) continue;
    // (Without a hero at the gate: it walks on, as the main hero does every day.)
    const holds = townHolds(s, w, o, true);
    if (p <= holds) continue;
    const takers = d.rivals.filter((x) => d.reach.get(x.id)?.has(gate) && power(w, x) > holds).length;
    v += (share * townPrize(s, w, -1, o, 40000)) / Math.max(1, takers);
  }
  return v;
}

/** The opposition counted as this many times the strongest army still to be fought (FR_FOE=0: no cap). */
const FOE = Number(env("FR_FOE") ?? 2);

/**
 * The strongest army this player still has to fight (gold): a rival hero's, a rival town's garrison behind its walls,
 * or a monster on the map.
 */
export function strongestFoe(s: AdventureState, w: World, player: number): number {
  const byPlayer = perGame(w, "strongestFoe", () => new Map<number, { key: string; v: number }>());
  let sig = 0;
  for (const e of s.heroes) if (!e.removed && e.owner >= 0 && e.owner !== player && !allied(s, e.owner, player)) sig += (e.id + 1) * 31 + e.army.reduce((a, x) => a + (x?.count ?? 0), 0);
  const key = `${s.day}:${sig}`;
  const known = byPlayer.get(player);
  if (known?.key === key) return known.v;
  let v = 0;
  for (const e of s.heroes) if (!e.removed && e.owner >= 0 && e.owner !== player && !allied(s, e.owner, player)) v = Math.max(v, armyGold(w, e.army));
  for (const o of s.objects) {
    if (o.removed) continue;
    if (o.town && o.owner >= 0 && o.owner !== player && !allied(s, o.owner, player)) v = Math.max(v, 1.5 * armyGold(w, o.town.garrison));
    else if (o.type === Obj.MONSTER) v = Math.max(v, (o.amount ?? 0) * priceOf(w, o.subid));
  }
  byPlayer.set(player, { key, v });
  return v;
}

/** The army a strength gain is priced by: the hero's own, at most FOE times the strongest still to be fought. */
export function pricedArmy(s: AdventureState, w: World, player: number, army: number): number {
  if (!FOE) return army;
  const foe = strongestFoe(s, w, player);
  return foe > 0 ? Math.min(army, FOE * foe) : army;
}
