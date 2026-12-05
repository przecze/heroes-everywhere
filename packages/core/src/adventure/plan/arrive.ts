// What a hero does where it arrives: a town's troops, a dwelling's creatures, a service, a meeting (from heroes.ts, 2026-11-21).
import { type AdventureAction, type AdventureEvent, dwellingCreatures, dwellingPrice } from "../rules.ts";
import type { AdventureState, AdvObject, Hero } from "../types.ts";
import type { World } from "../world.ts";
import { affordableCount, upperArmy, visitingHero } from "../town.ts";
import { artifactWorth, useService } from "../aiWorth.ts";
import { COMBOS, SLOT, SPELL_SCROLL } from "../artifacts.ts";
import { heroUpkeep } from "../ai.ts";
import { armyGold } from "./fight.ts";
import { act, env, grandOn, mindOf, note, seatOn } from "./mind.ts";
import { spareGarrison, takeTown, townTroops } from "./garrison.ts";
import { COURIER, atDawn, courierReaches, secondArmy } from "./describe.ts";
import { settleTown } from "./townDuty.ts";
import { rewardOpen, rewardableDef } from "../rewardable.ts";
import { leads } from "./armies.ts";
import { upgradeByWorth } from "../kingdom/strategy.ts";

/** PL_SETTLEALL=0: only the main hero leaves a garrison in a town it arrives at (as before 2026-11-06 night). */
const SETTLE_ALL = env("PL_SETTLEALL") !== "0";
const UPGRADE = env("PL_UPGRADE") !== "0";

/** Upgrade affordable stacks on arrival while keeping the plan's gold reserve intact, then merge like stacks. */
function upgradeArrived(s: AdventureState, w: World, player: number, o: AdvObject) {
  const res = s.players[player].resources;
  const keep = Math.max(0, Math.min(mindOf(s, player).saving ?? 0, res[6]));
  res[6] -= keep;
  try {
    upgradeByWorth(s, w, player, o, (a) => act(s, w, player, a));
    for (const who of ["hero", "garrison"] as const) {
      const army = who === "hero" ? visitingHero(s, w, o)?.army : upperArmy(s, o);
      if (!army || (who === "hero" && visitingHero(s, w, o)?.owner !== player)) continue;
      for (let i = 0; i < army.length; i++)
        for (let j = i + 1; j < army.length; j++)
          if (army[i] && army[j] && army[i]!.creature === army[j]!.creature) act(s, w, player, { type: "moveStack", town: o.id, from: { who, slot: j }, to: { who, slot: i } });
    }
  } finally {
    res[6] += keep;
  }
}

function tryAct(s: AdventureState, w: World, player: number, a: AdventureAction): boolean {
  try {
    return !!act(s, w, player, a);
  } catch {
    return false;
  }
}

/** Troops and useful artifacts from `from` to `to` (swapping 1 cheap unit down when `from`'s last stack is expensive). */
export function handOver(s: AdventureState, w: World, player: number, to: Hero, from: Hero) {
  const ids: [number, number] = [to.id, from.id];
  // (The best stacks first: when the main army's seven slots are full, what's left behind is the weakest.)
  const order = from.army.map((x, slot) => ({ x, slot })).filter((e) => e.x).sort((a, b) => b.x!.count * (w.creatures[b.x!.creature]?.aiValue ?? 0) - a.x!.count * (w.creatures[a.x!.creature]?.aiValue ?? 0));
  for (const { slot } of order) {
    const st = from.army[slot];
    if (!st) continue;
    let dest = to.army.findIndex((x) => x?.creature === st.creature);
    if (dest < 0) dest = to.army.findIndex((x) => !x);
    if (dest < 0) {
      // No room: the weakest stack of the main army goes back to make room, if this one is worth more.
      const weakest = to.army.map((x, k) => ({ x, k })).sort((a, b) => armyGold(w, [a.x]) - armyGold(w, [b.x]))[0];
      if (!weakest?.x || armyGold(w, [weakest.x]) >= armyGold(w, [st])) continue;
      act(s, w, player, { type: "transfer", heroes: ids, kind: "army", from: { who: 1, slot }, to: { who: 0, slot: weakest.k } });
      continue;
    }
    let last = from.army.filter((x) => x).length === 1;
    // Before stranding an expensive unit as `from`'s sole creature, lend 1 cheaper unit from `to` so the whole stack moves.
    if (last) {
      const spare = from.army.findIndex((x) => !x);
      const val = w.creatures[st.creature]?.aiValue ?? 0;
      const cheap = spare >= 0 ? to.army.map((x, k) => ({ x, k })).filter((e) => e.x && e.x.count > 1 && e.x.creature !== st.creature && (w.creatures[e.x.creature]?.aiValue ?? 0) < val).sort((a, b) => (w.creatures[a.x!.creature]?.aiValue ?? 0) - (w.creatures[b.x!.creature]?.aiValue ?? 0))[0] : undefined;
      if (cheap && tryAct(s, w, player, { type: "transfer", heroes: ids, kind: "army", from: { who: 0, slot: cheap.k }, to: { who: 1, slot: spare }, count: 1 })) {
        last = from.army.filter((x) => x).length === 1;
      }
    }
    const count = last ? st.count - 1 : st.count;
    if (count <= 0) continue;
    act(s, w, player, { type: "transfer", heroes: ids, kind: "army", from: { who: 1, slot }, to: { who: 0, slot: dest }, count: last ? count : undefined });
  }
  // Pass combo pieces and useful artifacts from `from` to `to` (excluding spellbooks, war machines, and scrolls).
  const parts = (h: Hero) => [...(h.equipped ?? []), ...(h.backpack ?? [])];
  const started = Object.values(COMBOS).filter((list) => list.some((p) => parts(to).includes(p)));
  let movedArt = false;
  for (const list of started)
    for (const p of list) {
      if (parts(to).includes(p)) continue;
      const sl = (from.equipped ?? []).indexOf(p);
      const bag = (from.backpack ?? []).indexOf(p);
      if (sl < 0 && bag < 0) continue;
      if (tryAct(s, w, player, { type: "transfer", heroes: ids, kind: "artifact", from: sl >= 0 ? { who: 1, slot: sl } : { who: 1, backpack: bag }, to: { who: 0, backpack: (to.backpack ?? []).length } })) movedArt = true;
    }
  for (let sl = SLOT.MACH1 - 1; sl >= 0; sl--) {
    const id = (from.equipped ?? [])[sl] ?? -1;
    if (id < 0 || id === SPELL_SCROLL || artifactWorth(s, w, to, id) <= 0) continue;
    if (tryAct(s, w, player, { type: "transfer", heroes: ids, kind: "artifact", from: { who: 1, slot: sl }, to: { who: 0, backpack: (to.backpack ?? []).length } })) movedArt = true;
  }
  for (let k = (from.backpack ?? []).length - 1; k >= 0; k--) {
    const id = from.backpack![k];
    if (id === SPELL_SCROLL || artifactWorth(s, w, to, id) <= 0) continue;
    if (tryAct(s, w, player, { type: "transfer", heroes: ids, kind: "artifact", from: { who: 1, backpack: k }, to: { who: 0, backpack: (to.backpack ?? []).length } })) movedArt = true;
  }
  if (movedArt) (heroUpkeep(s, w, player, to), heroUpkeep(s, w, player, from));
}

/**
 * PL_HELPERBUYS=0: only the main hero buys at a map dwelling (as before 2026-11-26). The walk has credited any hero
 * with what the main army could field of a dwelling's creatures since 2026-11-22 (describe.ts case 17), and only the
 * main hero bought: a helper walked to a flagged dwelling for its troops every morning and left with none (16 maps,
 * 28 days: some 250 such walks against 115 buys; Province, Blue's Edric at the same dwelling eight days running).
 */
const HELPER_BUYS = env("PL_HELPERBUYS") !== "0";
/**
 * A map dwelling we stand at: buy what fits and the purse allows (it was flagged on the way in). `main`: a helper
 * buying for the main army, only the kinds that army has or has room for, to carry over (heroes.ts "brings troops").
 */
function buyAtDwelling(s: AdventureState, w: World, player: number, h: Hero, o: AdvObject, main?: Hero) {
  const kinds = new Set((main?.army ?? []).filter((x) => x && x.count > 0).map((x) => x!.creature));
  let free = (main?.army ?? []).filter((x) => !x || x.count <= 0).length;
  (dwellingCreatures(o) ?? []).forEach((creature, slot) => {
    const avail = o.dwelling?.available[slot] ?? 0;
    if (!avail || !h.army.some((x) => !x || x.creature === creature)) return;
    if (main && !kinds.has(creature) && free <= 0) return;
    const n = affordableCount(dwellingPrice(w, o, creature), s.players[player].resources, avail);
    if (n > 0 && act(s, w, player, { type: "recruitDwelling", hero: h.id, object: o.id, slot, count: n }) && main && !kinds.has(creature)) (kinds.add(creature), free--);
  });
}

/** What the hero does on arrival: home troops and recruits, a dwelling's creatures, a service, a meeting. */
export function arrive(s: AdventureState, w: World, player: number, h: Hero, ev: AdventureEvent, mainH: Hero | undefined) {
  if (h.removed) return;
  const isMain = mainH?.id === h.id;
  if (ev.e === "town" && s.objects[ev.object]?.owner === player) {
    const o = s.objects[ev.object];
    // (The main hero takes the troops; another hero takes them to the main one when they are worth fetching.)
    // (Not what holds a town in need: garrison.ts.)
    const all = armyGold(w, townTroops(s, o)); // (the hero up in the garrison's too: a courier read it as empty, took nothing, 11-06)
    if (env("FR_DEBUG")) note(s, player, `  ${h.name} at town ${o.id}: garrison ${Math.round(all)}, spare ${Math.round(spareGarrison(s, w, player, o))}, main ${mainH?.name}`);
    // (A courier takes the spare part when that is worth bringing: all-or-nothing left it walking back for the rest daily.)
    if (isMain) {
      takeTown(s, w, player, h, o);
      if (grandOn(player) && UPGRADE) upgradeArrived(s, w, player, o);
    }
    else if (mainH && Math.min(all, spareGarrison(s, w, player, o)) >= COURIER * armyGold(w, mainH.army) && (courierReaches(w, o, mainH, s) || secondArmy(s, w, h, o, mainH) > 0)) takeTown(s, w, player, h, o, false);
    // (What holds the town stays, or goes back from the army that came: any hero's, not the main hero's alone. Golems Aplenty seeds 1-2, 2026-11-06: the spare town was taken by a helper, left with nothing, taken back by a scout of 63 the next day and so on, five times without a fight; the main hero never passed it. PL_SETTLEALL=0: the main only.)
    if (isMain || SETTLE_ALL) settleTown(s, w, player, h, o);
  }
  if (ev.e === "dwelling" && isMain) buyAtDwelling(s, w, player, h, s.objects[ev.object]);
  else if (ev.e === "dwelling" && mainH && !mainH.removed && seatOn(HELPER_BUYS, player, "HELPERBUYS")) buyAtDwelling(s, w, player, h, s.objects[ev.object], mainH);
  if (ev.e === "market" && ev.hero === h.id) useService(s, w, player, h, s.objects[ev.object]);
  if (ev.e === "meet") {
    const a = s.heroes[ev.hero];
    const b = s.heroes[ev.other];
    if (a?.owner === player && b?.owner === player && mainH && !mainH.removed) {
      if ((a.id === mainH.id || b.id === mainH.id) && !(leads(s, player, a.id) && leads(s, player, b.id))) {
        handOver(s, w, player, mainH, a.id === mainH.id ? b : a);
      } else if (!leads(s, player, a.id) && !leads(s, player, b.id) && a.z === mainH.z && b.z === mainH.z) {
        // Courier-to-courier chain: forward troops and artifacts toward the helper closer to the main hero.
        const dist = (x: Hero) => Math.max(Math.abs(x.x - mainH.x), Math.abs(x.y - mainH.y));
        const [da, db] = [dist(a), dist(b)];
        const [ga, gb] = [armyGold(w, a.army), armyGold(w, b.army)];
        if (da + 2 <= db || (da <= db && ga > gb && gb > 0)) handOver(s, w, player, a, b);
        else if (db + 2 <= da || (db <= da && gb > ga && ga > 0)) handOver(s, w, player, b, a);
      }
    }
  }
}


/**
 * PL_DAWNHOME=1 (built, off: not better over 56 days, below): a hero whose day begins in a town of ours has arrived there.
 * What a hero takes on walking into a town (the spare garrison for the main army, a second army's troops; what holds
 * the town left behind) it takes at dawn too. The arrival's rules ran only on a walk in, and the walk to the tile a
 * hero stands on is no walk: a hero hired beside a pile left with its own few, and a helper that slept in a town saw
 * the morning's recruits go into the garrison behind it. (Carpe Diem, Orange, day 24: Inteus hired in a town with
 * 25,000 to spare and no way back to it for the main army of 21,000, walked off with its own 1,675; four days later
 * 30,920 stood there. Key to Victory, Red, day 27: the main army lost, Sephinroth hired again in the town, its best
 * target "army 17,996" on the tile under it, nothing taken, gone the next morning. Sixteen maps on day 28: of 12,300
 * a seat standing in its towns 6,200 was the part a courier may take, beside a main army of 21,300; to day 56 the
 * main army's share of a seat's troops falls to under a half, `_probe/stands.ts`, `_probe/holds.ts`.)
 * Seats with it against seats without, 16 maps to day 56, 60 seats each, 2026-11-27: 232 such mornings took 1,602,275
 * in all (the largest 47,645), most carried on to the main army ("brings troops"), and the seats were not stronger for
 * it: power -17,126 [90%: -54,972 .. +25,254], best army -8,118 [-26,141 .. +9,346], towns -0.27 [-0.68 .. +0.20],
 * fights with map monsters won -0.93 [-1.38 .. -0.42]. Not read yet why (the troops out of the town's hold, a
 * helper's army on the road in a rival's reach, or the main hero's own fetch forestalled).
 * The main hero's own morning in a town is plan/index.ts settle.
 */
const DAWN_HOME = env("PL_DAWNHOME") === "1";
export function atHome(s: AdventureState, w: World, player: number, h: Hero, mainH: Hero | undefined) {
  if (!seatOn(DAWN_HOME, player, "DAWNHOME") || h.removed || h.garrison !== undefined || mainH?.id === h.id) return;
  const under = w.visitBy[w.index(h.x, h.y, h.z)];
  const o = under ? s.objects[under - 1] : undefined;
  if (!o?.town || o.removed || o.owner !== player) return;
  const before = armyGold(w, h.army);
  arrive(s, w, player, h, { e: "town", hero: h.id, object: o.id }, mainH);
  if (armyGold(w, h.army) > before) note(s, player, `${h.name} begins its day in town ${o.id}: takes ${Math.round(armyGold(w, h.army) - before)} of its troops`);
}

/**
 * The place the hero stands on that gives only to a hero with its whole day's movement (HotA's Grave: the digging takes
 * the day), and would give to this one: it waits there for the morning, and digs first thing (the visit on the spot,
 * as a person presses the space bar). The Great Wasteland, Red, 2026-11-22 census: Drakon walked to a Grave every day
 * from day 3, arrived with its day spent, got nothing and walked off again; so the "gate walkers" of four maps (the
 * Grave is object 212:1001, a Border Gate's number).
 */
export function digsHere(s: AdventureState, w: World, h: Hero): AdvObject | undefined {
  const o = w.visitable(s, w.index(h.x, h.y, h.z));
  return o && !o.removed && rewardableDef(o)?.rewards.some((r) => r.needsFullMove) && rewardOpen(s, w, atDawn(h), o) ? o : undefined;
}
export function digAtDawn(s: AdventureState, w: World, player: number, h: Hero): AdventureEvent[] {
  const o = h.movement >= h.maxMovement ? digsHere(s, w, h) : undefined;
  if (!o) return [];
  note(s, player, `${h.name} digs at ${o.id}`);
  return act(s, w, player, { type: "visit", hero: h.id }) ?? [];
}
