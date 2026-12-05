// The rivals as goals (the goal graph's step 6). The game is won by taking towns: a town is worth what it makes for
// the weeks ahead (its hall's gold, its dwellings' growth at the creatures' prices) on top of the flag, and a rival's
// last town is worth that rival's whole field army besides (a player with no town is out a week later, its heroes
// with it). A rival hero beaten is its army gone, but with more than one rival that helps every other player as much
// as us: its worth is shared out over the rivals still in. Before (8-player Free for All, 2026-11-04, 200 days): a main
// hero of 535,000 spent its last months chasing rival heroes worth their armies (100-200,000) while every town was a
// flat 40,000, and nobody won.
import { allied } from "../rules.ts";
import { townInfo, townIncome, weeklyGrowth } from "../town.ts";
import { type AdventureState, type AdvObject, type Hero, Obj } from "../types.ts";
import { type World, visitTile } from "../world.ts";
import { dangerOf, townHolds } from "./danger.ts";
import { power } from "../aiThreat.ts";
import { armyGold, priceOf } from "./fight.ts";
import { env } from "./mind.ts";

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
  const info = townInfo(o);
  if (!info || !o.town) return 0;
  let week = townIncome(o)[6] * 7;
  for (let level = 0; level < 7; level++) {
    const n = weeklyGrowth(w, o, level, s);
    if (!n) continue;
    const kinds = info.creatures[level] ?? [];
    // (The best of the level the town has built: the upgrade when its dwelling is up.)
    const c = kinds.length > 1 && o.town.built.some((b) => b === 37 + level) ? kinds[1] : kinds[0];
    week += BOUGHT * n * priceOf(w, c);
  }
  return WEEKS * week;
}

/** A town taken: its flag (`flat`), what it makes, and for a rival's last town the rival's heroes in the field. */
export function townPrize(s: AdventureState, w: World, player: number, o: AdvObject, flat: number): number {
  if (!RIVALS) return flat;
  let v = flat + townMakes(s, w, o);
  if (o.owner >= 0 && o.owner !== player) {
    const left = s.objects.filter((x) => !x.removed && x.town && x.owner === o.owner).length;
    if (left <= 1) v += s.heroes.filter((x) => !x.removed && x.owner === o.owner && x.garrison === undefined).reduce((a, x) => a + armyGold(w, x.army), 0);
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
const foes = new WeakMap<AdventureState, Map<number, { day: number; v: number }>>();

/**
 * The strongest army this player still has to fight (gold): a rival hero's, a rival town's garrison behind its walls,
 * or a monster on the map. A point of attack is worth a share of the fights it decides (graph.ts PRIM), and a fight is
 * decided against the army on the other side: once the main army is several times anything left, another point
 * changes little. Before (8-player Free for All, 2026-11-04, 300 days): Teal's main hero at 5,000,000, Pink's best at
 * 1,400,000, priced an attack point at 225,000 and a town at 100,000, and went for shrines and artifacts while the
 * towns it could take stood there; nobody won.
 */
export function strongestFoe(s: AdventureState, w: World, player: number): number {
  let byPlayer = foes.get(s);
  if (!byPlayer) foes.set(s, (byPlayer = new Map()));
  const known = byPlayer.get(player);
  if (known && known.day === s.day) return known.v;
  let v = 0;
  for (const e of s.heroes) if (!e.removed && e.owner >= 0 && e.owner !== player && !allied(s, e.owner, player)) v = Math.max(v, armyGold(w, e.army));
  for (const o of s.objects) {
    if (o.removed) continue;
    if (o.town && o.owner >= 0 && o.owner !== player && !allied(s, o.owner, player)) v = Math.max(v, 1.5 * armyGold(w, o.town.garrison));
    else if (o.type === Obj.MONSTER) v = Math.max(v, (o.amount ?? 0) * priceOf(w, o.subid));
  }
  byPlayer.set(player, { day: s.day, v });
  return v;
}

/** The army a strength gain is priced by: the hero's own, at most FOE times the strongest still to be fought. */
export function pricedArmy(s: AdventureState, w: World, player: number, army: number): number {
  if (!FOE) return army;
  const foe = strongestFoe(s, w, player);
  return foe > 0 ? Math.min(army, FOE * foe) : army;
}
