// The towns that call the main hero home, and whether a hero holds a town against a rival (from heroes.ts).
import type { AdventureState, AdvObject, Hero } from "../types.ts";
import { type World, visitTile } from "../world.ts";
import { power } from "../aiThreat.ts";
import { armyGold } from "./fight.ts";
import { dangerOf, townHolds, wallsOf } from "./danger.ts";
import { rivalsIn, townPrize } from "./rivals.ts";
import { TOWN_RIVAL } from "./describe.ts";
import { env, note } from "./mind.ts";
import { RACE, raceOf } from "./race.ts";

/**
 * The towns of ours that call the main hero home: a rival who can get there by tomorrow (or in two days) and would take
 * it from what holds it now, when the main hero and the garrison together would hold. Worth the town (twice tomorrow's).
 */
export function townCalls(s: AdventureState, w: World, player: number, main: Hero): Map<number, number> {
  const out = new Map<number, number>();
  // (With RACE: each rival that may come (race.ts), by its odds of coming, when the main hero gets there in time and the
  // town wouldn't hold without it but holds with it; worth the town to us, by those odds. No fixed share of a second day
  // or of the rivals beyond the first: the odds say both.)
  if (RACE) {
    const r = raceOf(s, w, player);
    for (const [id, list] of r.at) {
      const o = s.objects[id];
      const turn = r.home.get(main.id)?.get(id);
      if (turn === undefined) continue;
      const holds = townHolds(s, w, o, true);
      const odds = list.filter((t) => t.turn >= turn && power(w, t.hero) > holds && stands(s, w, o, main, power(w, t.hero))).reduce((a, t) => a + t.odds, 0);
      if (env("FR_DEBUG") && list.length) note(s, player, `  calls ${id}: ${list.map((t) => `${t.hero.name} turn ${t.turn} odds ${t.odds.toFixed(2)} ${Math.round(power(w, t.hero))}`).join(", ")}; holds ${Math.round(holds)}, main there turn ${turn}`);
      if (odds > 0) out.set(id, odds * townPrize(s, w, -1, o, TOWN_RIVAL));
    }
    return out;
  }
  const d = dangerOf(s, w, player);
  for (const o of s.objects) {
    if (!o.town || o.removed || o.owner !== player) continue;
    const gate = visitTile(w, o);
    const one = d.one.get(gate) ?? 0;
    const two = d.two.get(gate) ?? 0;
    // (What holds it without a hero at the gate: standing there the main hero counted itself, the town looked safe and
    // it walked on. Province, seed 4, 2026-11-04: Red's main army of 160,000 took Green's town on day 64, stepped a tile
    // off to a Learning Stone, Green's of 135,000 took it back the next day; eight times to day 84. Strategy case
    // vs-human-keep-the-garrison: our hero passed through a town an army was walking at and went on.)
    const holds = townHolds(s, w, o, true);
    const withMain = holds + power(w, main) * wallsOf(o);
    // (Worth what the rival would take: the town, what it makes, and for our last town everything: rivals.ts.)
    // What holding it is worth: the flag, and what the town makes (and for our last town everything: rivals.ts) by the
    // share of rivals beyond the first. With one rival, its army is the only taker and can't be everywhere: the town's
    // whole making there kept main heroes home on S maps (1v1, 96 games: 47-42 against 55-37). With many, a town left
    // empty is taken by whoever passes: in 8-player games two main armies took each other's empty towns in turn (town
    // changes in 120 days: 140 flat, 83 at the full worth).
    const share = Math.min(1, Math.max(0, (rivalsIn(s, player) - 1) / 3));
    const worth = TOWN_RIVAL + share * (townPrize(s, w, -1, o, TOWN_RIVAL) - TOWN_RIVAL);
    if (env("FR_DEBUG") && (one > 0 || two > 0)) note(s, player, `  calls ${o.id}: one ${Math.round(one)} two ${Math.round(two)} holds ${Math.round(holds)} withMain ${Math.round(withMain)} main ${Math.round(power(w, main))}`);
    if (one > holds && stands(s, w, o, main, one)) out.set(o.id, worth);
    else if (two > holds && stands(s, w, o, main, two)) out.set(o.id, worth * 0.3);
  }
  return out;
}

const STAND_K = Number(env("FR_STANDK") ?? 4);

/**
 * Whether hero h holds town o against an army of the given threat: not whether it surely wins, but whether the fight's
 * odds are worth what is at stake. Standing, it keeps the town and its army with the odds and loses both without;
 * leaving, it keeps its army and gives up the town (and with our last town, everything: rivals.ts townPrize). The odds
 * from the strength ratio, even at 1:1. Strategy case vs-human-join-forces, seed 2, 2026-11-04: the main hero of 15,107
 * in our only town, no fort, against a human of 15,386, fled; the town fell on day 3. With the same armies (seeds 1, 3)
 * it had stood and won.
 */
export function stands(s: AdventureState, w: World, o: AdvObject, h: Hero, threat: number): boolean {
  const mine = townHolds(s, w, o, true) + (h.garrison === o.id ? 0 : power(w, h) * wallsOf(o));
  if (mine <= 0) return false;
  if (!STAND_K) return mine > threat;
  const odds = 1 / (1 + (threat / mine) ** STAND_K);
  const army = armyGold(w, h.army);
  return odds * (townPrize(s, w, -1, o, TOWN_RIVAL) + army) > army;
}

