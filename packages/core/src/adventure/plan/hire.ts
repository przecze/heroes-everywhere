// The fresh AI's hires: how many heroes the kingdom keeps, and the work that would pay a new one (moved out of heroes.ts, 2026-11-25).
import { GATE_TAKEN, cannotHire, heroesOf, mapHeroesOf } from "../rules.ts";
import { garrisonHero, swapGarrisonRefusal, visitingHero } from "../town.ts";
import { findPaths } from "../movement.ts";
import { type AdventureState, type AdvObject, type Hero, Obj } from "../types.ts";
import { type World, visitTile } from "../world.ts";
import { armyGold } from "./fight.ts";
import { dangerOf } from "./danger.ts";
import { power } from "../aiThreat.ts";
import { resourceWorth } from "./economy.ts";
import { type Mind, act, env, note, seatOn } from "./mind.ts";
import { handOver } from "./arrive.ts";
import { joinable } from "./army.ts";
import { spareGarrison, takeTown, townTroops } from "./garrison.ts";
import { type Look, goalsFor } from "./graph.ts";
import { COURIER, courierReaches, objectValue } from "./describe.ts";
import { landRegions } from "../ai.ts";

/** Heroes by week: 2 from the first day, 3 from the second week (a schedule, not a valuation: to be replaced by hires that pay, FR_HIREVALUE / FR_HIREOPEN). */
const HEROES = (env("FR_HEROES") ?? "2,3,3,4").split(",").map(Number);

/**
 * Heroes by the week's count (HEROES), or with FR_HIREVALUE=1 when one pays: the army it comes with (handed to the main
 * hero) and what a gathering hero has been bringing in a day (mind.rate, smoothed) over HIRE_LIFE days, against its
 * price at what gold is worth to the plan now.
 */
// (Off by default: on Province it went up to eight heroes; the rate counts errands done again and again. FR_HIREVALUE=1.)
const HIRE_VALUE = env("FR_HIREVALUE") === "1";
const HIRE_LIFE = Number(env("FR_HIRELIFE") ?? 14);
const HIRE_PRIOR = Number(env("FR_HIREPRIOR") ?? 300);
/**
 * FR_HIREOPEN=1 (2026-11-03: "it fundamentally values heroes too much"; the count was a schedule, 2,3,3,4 by
 * week): a third hero and on only for work nobody does. Open work = what a hero hired today would reach from our towns
 * within OPEN_DAYS (each thing at what it's worth to a gatherer, a day's walk discounting it), leaving out what lies
 * within a day of a hero we have; it must beat the hire's price and HIRE_UPKEEP.
 */
const HIRE_OPEN = env("FR_HIREOPEN") === "1";
const OPEN_DAYS = Number(env("FR_OPENDAYS") ?? 3);
const HIRE_UPKEEP = Number(env("FR_HIREUPKEEP") ?? 2500);
export function openWork(s: AdventureState, w: World, player: number, mind: Mind) {
  if (!HIRE_OPEN) return;
  const heroes = mapHeroesOf(s, player);
  const proto = heroes.find((h) => h.id !== mind.main) ?? heroes[0];
  if (!proto) return;
  // Where our heroes can be in a day: their work.
  const near = new Set<number>();
  for (const h of heroes) for (const [i, n] of findPaths(w, s, { ...h, movement: h.maxMovement }, false)) if (n.cost <= h.maxMovement) near.add(i);
  const worth = resourceWorth(s, w, player, mind);
  let best = 0;
  for (const t of s.objects) {
    if (!t.town || t.removed || t.owner !== player) continue;
    const at = visitTile(w, t);
    const h: Hero = { ...proto, x: at % w.size, y: Math.floor(at / w.size) % w.size, z: Math.floor(at / (w.size * w.size)), movement: proto.maxMovement, army: [proto.army.find((x) => x) ?? null, null, null, null, null, null, null], boat: undefined };
    const l: Look = { s, w, h, main: false, worth, goals: goalsFor(false, worth), claimed: new Set(), guards: new Map(), danger: dangerOf(s, w, player), mine: power(w, h), attacks: new Set(), calls: new Map() };
    const day = Math.max(1, h.maxMovement);
    let v = 0;
    const counted = new Set<number>();
    for (const [i, n] of findPaths(w, s, h, false)) {
      if (n.passOnly || near.has(i) || n.cost > OPEN_DAYS * day) continue;
      const o = w.visitable(s, i);
      if (!o || o.removed || counted.has(o.id) || o.type === Obj.MONSTER || o.town) continue;
      counted.add(o.id);
      const x = objectValue(l, o);
      if (x > 0) v += x / (1 + n.cost / day);
    }
    best = Math.max(best, v);
  }
  mind.open = best;
  note(s, player, `open work ${Math.round(best)}`);
}
/**
 * PL_HIREGATE=0: no hire at a town with a hero of ours in its gate (as before 2026-11-26). On: that hero steps up into
 * the garrison, the new one is hired into the gate, hands the main hero its troops there (all but one creature), and
 * the two change places again: the hero that stood there has its day as it would, the new one waits up in the garrison
 * and comes down when the gate is free (townDuty.ts comeDown, after each hero's day). A player's first day: the second
 * hero hired and its troops under the first before anything moves. tools/ai/bench, 16 maps, 2026-11-26: the first
 * morning's hire was refused in 53 of 59 seats (the starting hero stands in the gate), came on day 2, and its troops
 * (976 beside the main hero's 3,767, medians) reached the main hero a day after that.
 */
const HIRE_GATE = env("PL_HIREGATE") !== "0";

/**
 * PL_HIREAT=1 (trial of 2026-11-27, off): a hero is hired where the troops wait. Among the towns that can hire, the
 * one with the most troops to spare (HIRE_AT_MIN and more, garrison.ts spareGarrison) comes first, and the hero hired
 * there takes them (a courier's part; all of it when it is the main hero come back from the tavern). Off: the first
 * town of ours in the map's own order of objects, whatever stands in it.
 * A Viking We Shall Go, six computers at Hard, seed 1 (the Mac's record of 2026-11-27): Britain holds London and
 * Glasgow on Great Britain and Dublin on Ireland; Dublin is the map's object 4, the other two 812 and 813. Its heroes
 * fell on the continent on days 64 to 84 (its main hero, level 20, at Bordeaux on day 77), and all four were hired
 * again at Dublin, the main hero with 120 of troops. Ireland has no shipyard and Dublin's site takes none: the four
 * stood there to day 200, "scouts for rival 2" every morning, while London and Glasgow grew from 111,010 and 92,300 on
 * day 91 to 676,000 and 640,000 on day 180 with no hero on their island; Britain was the strongest kingdom on the map
 * for most of days 112 to 168 and took its last town on day 77.
 * By the seat: PL_OFF_HIREAT.
 */
const HIRE_AT = env("PL_HIREAT") !== "0";
const HIRE_AT_MIN = Number(env("PL_HIREATMIN") ?? 10000);
export const hireAtOn = (player: number) => seatOn(HIRE_AT, player, "HIREAT");

/** Pick the better of the two tavern slots: returning high-level heroes first, else best starting army (preferring troops that join `main`). */
function pickTavernSlot(s: AdventureState, w: World, player: number, main?: Hero): number {
  const offer = s.players[player].tavern ?? [];
  if (offer.length < 2) return 0;
  const score = (slot: number) => {
    const type = offer[slot];
    const back = s.heroes.find((x) => x.removed && x.retired && x.type === type);
    const vet = back ? (back.level - 1) * 2000 + (back.primary[0] + back.primary[1]) * 500 : 0;
    const army = s.players[player].tavernArmies?.[type] ?? [];
    const troops = armyGold(w, army) + (main ? 0.5 * joinable(w, main, { army } as Hero) : 0);
    return vet + troops;
  };
  return score(1) > score(0) ? 1 : 0;
}

/** Desired hero count: weekly schedule, scaling to 5-6 once an empire holds 6-8+ towns. */
function heroWant(s: AdventureState, player: number): number {
  const week = Math.floor((s.day - 1) / 7);
  const ownedTowns = s.objects.filter((o) => o.town && !o.removed && o.owner === player).length;
  const empireWant = ownedTowns >= 6 ? Math.min(6, Math.floor(ownedTowns / 2) + 2) : 0;
  return Math.max(HEROES[Math.min(week, HEROES.length - 1)], empireWant);
}

/** Gold to keep back from non-emergency troop recruitment so `hire` can recruit a needed hero right after `runTowns`. */
export function needsHireGold(s: AdventureState, w: World, player: number, mind?: Mind): number {
  const count = HIRE_GATE ? heroesOf(s, player).length : mapHeroesOf(s, player).length;
  if (count >= 8 || count >= heroWant(s, player)) return 0;
  if ((HIRE_VALUE && mind && count >= 1) || (HIRE_OPEN && mind && count >= 2)) return 0;
  for (const o of s.objects) {
    if (!o.town || o.removed || o.owner !== player) continue;
    const why = cannotHire(s, w, o);
    if (!why) return 2500;
    const guest = why === GATE_TAKEN && seatOn(HIRE_GATE, player, "HIREGATE") ? visitingHero(s, w, o) : undefined;
    const emptyGarrison = !o.town.garrison.some((x) => x && x.count > 0);
    if (guest && guest.owner === player && emptyGarrison && !garrisonHero(s, o) && swapGarrisonRefusal(s, w, o) === undefined) return 2500;
  }
  return 0;
}

export function hire(s: AdventureState, w: World, player: number, keep: number, mind?: Mind, main?: Hero) {
  const want = heroWant(s, player);
  // Count garrisoned heroes (including `makeWay` defenders and gate-hired helpers) so garrisoning doesn't trigger endless extra hires.
  const heroCount = () => (HIRE_GATE ? heroesOf(s, player).length : mapHeroesOf(s, player).length);
  const land = landRegions(w);
  const heroRegions = new Set(mapHeroesOf(s, player).map((h) => `${h.z}:${land[w.index(h.x, h.y, h.z)]}`));
  const mainGold = main ? armyGold(w, main.army) : 0;
  // Island/isolated town with a large spare army, 0 heroes on its landmass, and a sea/land route to `main`: worth a dedicated courier.
  const islandCourier = (o: AdvObject) => {
    if (!main || !o.town || o.removed || o.owner !== player) return 0;
    const gate = visitTile(w, o);
    if (gate < 0 || heroRegions.has(`${o.z}:${land[gate]}`)) return 0;
    const sp = spareGarrison(s, w, player, o);
    return sp >= Math.max(20000, COURIER * mainGold) && courierReaches(w, o, main, s) ? sp : 0;
  };
  let towns: readonly AdvObject[] = s.objects;
  const hasIsland = heroCount() < 6 && s.objects.some((o) => islandCourier(o) > 0);
  if (hireAtOn(player)) {
    // (Asked only on a morning that hires: the loop's own first two questions.)
    const count = heroCount();
    if (count >= 8 || (!hasIsland && !(HIRE_VALUE && mind) && !(HIRE_OPEN && mind && count >= 2) && count >= want)) return;
    const spare = new Map<number, number>();
    for (const o of s.objects) {
      if (!o.town || o.removed || o.owner !== player || visitingHero(s, w, o)) continue;
      const v = spareGarrison(s, w, player, o);
      // Prefer towns that can reach `main` (land or sea) over trapped islands with no shipyard/boat.
      spare.set(o.id, v >= HIRE_AT_MIN && (!main || courierReaches(w, o, main, s)) ? v : 0);
    }
    towns = s.objects.filter((o) => o.town && !o.removed && o.owner === player).sort((a, b) => (spare.get(b.id) ?? 0) - (spare.get(a.id) ?? 0));
  }
  for (const o of towns) {
    const count = heroCount();
    if (count >= 8) return;
    const iso = count < 6 ? islandCourier(o) : 0;
    if (!iso && !(HIRE_VALUE && mind) && !(HIRE_OPEN && mind && count >= 2) && count >= want) return;
    if (!o.town || o.removed || o.owner !== player) continue;
    const why = cannotHire(s, w, o);
    const guest = why === GATE_TAKEN && seatOn(HIRE_GATE, player, "HIREGATE") ? visitingHero(s, w, o) : undefined;
    // Only gate-swap when the town garrison is empty so swapGarrisonHero does not merge the garrison into the guest.
    const emptyGarrison = !o.town.garrison.some((x) => x && x.count > 0);
    const up = guest && guest.owner === player && emptyGarrison && !garrisonHero(s, o) && swapGarrisonRefusal(s, w, o) === undefined ? guest : undefined;
    if (why && !up) continue;
    // (The second hero comes whatever the plan saves for; an island courier unlocking >=20k stranded troops does too.)
    if (s.players[player].resources[6] - 2500 < (count >= 2 && !iso ? keep : 0)) return;
    // FR_HIREOPEN: past the second hero, one more only when yesterday's open work pays its price (openWork).
    if (!iso && HIRE_OPEN && mind && count >= 2) {
      const price = 2500 * resourceWorth(s, w, player, mind)[6] + HIRE_UPKEEP;
      if ((mind.open ?? 0) <= price) return;
      note(s, player, `hires: open work ${Math.round(mind.open ?? 0)} against ${Math.round(price)}`);
      mind.open = 0;
    } else if (!iso && HIRE_VALUE && mind && count >= 1) {
      const type = s.players[player].tavern?.[pickTavernSlot(s, w, player, main)];
      const comes = type !== undefined ? armyGold(w, s.players[player].tavernArmies?.[type] ?? []) : 0;
      const worth = comes + (mind.rate ?? HIRE_PRIOR) * HIRE_LIFE;
      const price = 2500 * resourceWorth(s, w, player, mind)[6];
      if (worth <= price) return;
      note(s, player, `hires: ${Math.round(comes)} in troops + ${Math.round(mind.rate ?? HIRE_PRIOR)} a day x ${HIRE_LIFE} against ${Math.round(price)}`);
    }
    if (up) {
      act(s, w, player, { type: "swapGarrison", town: o.id });
      if (up.garrison !== o.id) continue;
      // (Refused for another reason once the gate is free, an empty tavern: back down, nothing hired.)
      if (cannotHire(s, w, o)) {
        act(s, w, player, { type: "swapGarrison", town: o.id });
        continue;
      }
    }
    const was = (hireAtOn(player) || iso > 0) && !up ? new Set(mapHeroesOf(s, player).map((h) => h.id)) : undefined;
    const slot = pickTavernSlot(s, w, player, main);
    act(s, w, player, { type: "hireHero", town: o.id, slot });
    const came = was && mapHeroesOf(s, player).find((h) => !was.has(h.id));
    if (came) heroRegions.add(`${o.z}:${land[visitTile(w, o)]}`);
    if (came && armyGold(w, townTroops(s, o)) >= HIRE_AT_MIN) {
      const had = armyGold(w, came.army);
      takeTown(s, w, player, came, o, came.id === mind?.main || !mapHeroesOf(s, player).some((h) => h.id !== came.id));
      if (armyGold(w, came.army) > had) note(s, player, `${came.name} hired at ${o.id} where the troops wait: takes ${Math.round(armyGold(w, came.army) - had)}`);
    }
    if (up) {
      const hired = visitingHero(s, w, o);
      const had = armyGold(w, up.army);
      if (hired && hired.owner === player && up.id === main?.id) handOver(s, w, player, up, hired);
      act(s, w, player, { type: "swapGarrison", town: o.id });
      if (hired) note(s, player, `${hired.name} hired through the gate ${up.name} stands in${armyGold(w, up.army) > had ? `: its troops join, ${Math.round(had)} -> ${Math.round(armyGold(w, up.army))}` : ""}`);
    }
  }
}

/** The morning's book of the gatherers: yesterday's gain a hero folded into the rate, the count for today's. */
export function gatherBook(mind: Mind) {
  if (mind.gatherers) mind.rate = 0.7 * (mind.rate ?? HIRE_PRIOR) + 0.3 * ((mind.gain ?? 0) / mind.gatherers);
  mind.gain = 0;
  mind.gatherers = 0;
}
/** Today's gatherers, counted after the day's hires. */
export const countGatherers = (s: AdventureState, player: number, mind: Mind, main: Hero | undefined) => void (mind.gatherers = mapHeroesOf(s, player).filter((h) => h.id !== main?.id).length);
