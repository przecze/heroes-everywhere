// Holding a town as one decision (docs/ai/defence.md): every lever the game gives before a rival arrives, priced in
// one currency (what the town, the troops and the gold are worth to us), each defence judged by the siege played out
// against each rival that may come (race.ts), not by a strength ratio. Walls with nobody to man them change nothing in
// the playout, so they buy nothing; seven stacks or one are two arrangements of the same troops, and the playout says
// which holds; a town that falls either way loses what was put in it, so nothing is bought into it.
// This is the evaluator; the turn does not act on it yet (PL_HOLD, off, wires it in).
import type { AdventureState, AdvObject, ArmySlot, Hero } from "../types.ts";
import type { World } from "../world.ts";
import { TOWNS } from "../../townData.ts";
import { B, buildingCost, cannotBuild, dwellingId } from "../town.ts";
import { againstTown, armyGold } from "./fight.ts";
import { army, power, wallsOf } from "../aiThreat.ts";
import { townPrize } from "./rivals.ts";
import { type Threat, raceOf } from "./race.ts";
import { act, env, note } from "./mind.ts";

/** PL_HOLD=1: the turn acts on the chosen defence. */
export const HOLD = env("PL_HOLD") === "1";
/** PL_HOLDCALL=1: the main hero's calls home priced by the defence too (hold.ts townCalls). */
export const HOLD_CALL = env("PL_HOLDCALL") === "1";
const FLAG = Number(env("FR_RIVALTOWN") ?? 40000);

export type Lever =
  | { kind: "recruit"; level: number; upgraded: boolean; creature: number; count: number; cost: number[] }
  | { kind: "build"; id: number; cost: number[] }
  | { kind: "hero"; hero: number };

export interface Defence {
  levers: Lever[];
  /** The expected worth after the threats: the town and its defenders if it holds, less what was spent. */
  value: number;
  /** The chance the town is still ours after every rival that may come. */
  holds: number;
  /** The same with nothing done. */
  base: { value: number; holds: number };
  /** Each threat's verdict for the chosen defence. */
  verdicts: { hero: string; turn: number; odds: number; holds: boolean }[];
  /** Split into single stacks to give the towers more targets. */
  spread: boolean;
}

/** Stacks merged by creature, the strongest seven kept. */
function merge(w: World, slots: (ArmySlot | null)[]): ArmySlot[] {
  const by = new Map<number, number>();
  for (const x of slots) if (x && x.count > 0) by.set(x.creature, (by.get(x.creature) ?? 0) + x.count);
  return [...by]
    .map(([creature, count]) => ({ creature, count }))
    .sort((a, b) => armyGold(w, [b]) - armyGold(w, [a]))
    .slice(0, 7);
}

/** The same troops in seven stacks: the biggest split while there's room (more targets for the towers, more turns). */
function spreadOut(stacks: ArmySlot[]): ArmySlot[] {
  const out = stacks.map((x) => ({ ...x }));
  while (out.length < 7) {
    const big = out.reduce((a, x) => (x.count > a.count ? x : a), out[0]);
    if (!big || big.count < 2) break;
    const half = Math.floor(big.count / 2);
    big.count -= half;
    out.push({ creature: big.creature, count: half });
  }
  return out;
}

/** What the game lets us do for this town before the first rival comes. */
export function levers(s: AdventureState, w: World, player: number, o: AdvObject, threats: Threat[]): Lever[] {
  const t = o.town!;
  const out: Lever[] = [];
  const info = TOWNS[o.subid];
  info?.creatures.forEach((pair, l) => {
    const n = t.available[l] ?? 0;
    if (!n) return;
    const up = pair[1] !== undefined && t.built.includes(dwellingId(l, true));
    if (!up && !t.built.includes(dwellingId(l))) return;
    const creature = pair[up ? 1 : 0];
    const c = w.creatures[creature];
    if (c) out.push({ kind: "recruit", level: l, upgraded: up, creature, count: n, cost: c.cost.map((x) => x * n) });
  });
  for (const id of [B.FORT, B.CITADEL, B.CASTLE]) {
    if (t.built.includes(id)) continue;
    if (cannotBuild(s, w, o, id) === null) out.push({ kind: "build", id, cost: buildingCost(w, o, id) });
    break;
  }
  const first = threats.length ? Math.min(...threats.map((x) => x.turn)) : 0;
  const home = raceOf(s, w, player).home;
  for (const h of s.heroes) if (!h.removed && h.owner === player && (home.get(h.id)?.get(o.id) ?? Infinity) <= first) out.push({ kind: "hero", hero: h.id });
  return out;
}

/**
 * The best defence of town o: levers added while each adds the most value for its gold, judged by the sieges played
 * out. `worth`: what a resource is worth to us (economy.ts resourceWorth); gold 1.
 */
export function defend(s: AdventureState, w: World, player: number, o: AdvObject, worth: number[] = [0, 0, 0, 0, 0, 0, 1], without?: number | "heroes"): Defence | undefined {
  const race = raceOf(s, w, player);
  const threats = race.at.get(o.id) ?? [];
  if (!threats.length) return undefined;
  // (Asked many times a turn, by every hero's look: kept while the race, the purse and the town stay as they are.)
  const memo = cache.get(race) ?? new Map<string, Defence>();
  cache.set(race, memo);
  const key = `${o.id}:${without ?? ""}:${worth.map((x) => x.toFixed(2)).join(",")}:${s.players[player].resources.join(",")}:${o.town!.built.length}:${o.town!.available.join(",")}:${o.town!.garrison.map((x) => (x ? `${x.creature}x${x.count}` : "")).join(",")}`;
  const known = memo.get(key);
  if (known) return known;
  const town = townPrize(s, w, -1, o, FLAG);
  const purse = s.players[player].resources;
  const all = levers(s, w, player, o, threats).filter((l) => l.kind !== "hero" || (without !== "heroes" && l.hero !== without));
  let final = false;
  const judge = (chosen: Lever[], spread: boolean) => {
    const spent = [0, 0, 0, 0, 0, 0, 0];
    for (const l of chosen) if (l.kind !== "hero") l.cost.forEach((x, r) => (spent[r] += x));
    if (spent.some((x, r) => x > purse[r])) return undefined;
    const built = [...o.town!.built, ...chosen.flatMap((l) => (l.kind === "build" ? [l.id] : []))];
    const recruits = chosen.flatMap((l) => (l.kind === "recruit" ? [{ creature: l.creature, count: l.count }] : []));
    const heroes = chosen.flatMap((l) => (l.kind === "hero" ? [s.heroes[l.hero]] : []));
    let stacks = merge(w, [...o.town!.garrison, ...recruits, ...heroes.flatMap((h) => h.army)]);
    if (spread) stacks = spreadOut(stacks);
    const keeper: Hero | undefined = heroes.length ? { ...heroes.sort((a, b) => b.level - a.level)[0], army: stacks } : undefined;
    const there: AdvObject = { ...o, town: { ...o.town!, built, garrison: keeper ? [] : stacks } };
    let holds = 1;
    const verdicts: Defence["verdicts"] = [];
    for (const k of threats) {
      const ok = !stacks.length ? false : holdsAgainst(s, w, k.hero, there, keeper, stacks, final);
      verdicts.push({ hero: k.hero.name, turn: k.turn, odds: k.odds, holds: ok });
      if (!ok) holds *= 1 - Math.min(1, k.odds);
    }
    const kept = armyGold(w, stacks);
    const cost = spent.reduce((a, x, r) => a + x * worth[r], 0);
    // (Troops and heroes we already have count as kept only if the town holds; recruits too, against their price.)
    const had = armyGold(w, [...o.town!.garrison, ...heroes.flatMap((h) => h.army)]);
    return { value: holds * (town + kept) - cost - had, holds, verdicts, spread };
  };
  const none = judge([], false)!;
  let best = { levers: [] as Lever[], ...none };
  for (;;) {
    let next: (typeof best) | undefined;
    // (Each building, each hero, and the town's recruits at once, the cheapest left out one by one: a garrison may hold
    // only with all of them, none alone helps, and the playouts are too dear to try every subset.)
    const left = all.filter((l) => !best.levers.includes(l));
    const recruits = left.filter((l) => l.kind === "recruit");
    const tries = [...left.filter((l) => l.kind !== "recruit").map((l) => [l]), ...recruits.map((_, i) => recruits.slice(i))].filter((x) => x.length);
    for (const add of tries)
      for (const spread of [false, true]) {
        const r = judge([...best.levers, ...add], spread);
        if (r && r.value > (next?.value ?? best.value)) next = { levers: [...best.levers, ...add], ...r };
      }
    if (!next) break;
    best = next;
  }
  // (The search judged by strength where it's clear; the defence chosen is played out against each rival.)
  final = true;
  const sure = judge(best.levers, best.spread);
  const bare = judge([], false)!;
  best = sure && sure.value > bare.value ? { ...best, ...sure } : { levers: [], ...bare };
  const out: Defence = { levers: best.levers, value: best.value, holds: best.holds, base: { value: bare.value, holds: bare.holds }, verdicts: best.verdicts, spread: best.spread };
  memo.set(key, out);
  return out;
}

const cache = new WeakMap<object, Map<string, Defence>>();
/** Clear by strength: a ratio this far either way decides without the playout while searching. */
const CLEAR = 3;

/** Whether the defenders hold against rival hero e: played out, or in the search by strength when it's clear. */
function holdsAgainst(s: AdventureState, w: World, e: Hero, there: AdvObject, keeper: Hero | undefined, stacks: ArmySlot[], played: boolean): boolean {
  if (!played) {
    const ours = (keeper ? power(w, { ...keeper, army: stacks }) : army(w, stacks)) * wallsOf(there);
    const theirs = power(w, e);
    if (ours > CLEAR * theirs) return true;
    if (theirs > CLEAR * ours) return false;
  }
  return !againstTown(s, w, e, there, keeper).win;
}

/**
 * The morning's part of each threatened town's defence (PL_HOLD): its buildings and recruits, before the build plan
 * spends the gold. The heroes' part goes through the calls home (hold.ts townCalls).
 */
export function holdTowns(s: AdventureState, w: World, player: number, worth: number[]) {
  for (const o of s.objects) {
    if (!o.town || o.removed || o.owner !== player) continue;
    // (Only what holds without a hero coming: troops bought into a town for a hero who then goes elsewhere are kept from
    // its army. Drop test, Face To Face seed 2 x1, 2026-11-06: the week's recruits stayed in the town, the main hero
    // fought the invader without them and lost both.)
    const d = defend(s, w, player, o, worth, "heroes");
    if (!d || !d.levers.length) continue;
    note(s, player, `  holds town ${o.id}: ${d.base.holds.toFixed(2)} -> ${d.holds.toFixed(2)} (${d.verdicts.map((v) => `${v.hero} ${v.holds ? "held" : "falls"}`).join(", ")})`);
    for (const l of d.levers) {
      if (l.kind === "build") act(s, w, player, { type: "build", town: o.id, building: l.id });
      else if (l.kind === "recruit") act(s, w, player, { type: "recruit", town: o.id, level: l.level, upgraded: l.upgraded, count: l.count });
    }
  }
}

/** What standing in town o adds to its defence for hero h (the call home's worth; 0 when it adds nothing). */
export function heroHolds(s: AdventureState, w: World, player: number, o: AdvObject, h: Hero, worth?: number[]): number {
  const all = defend(s, w, player, o, worth);
  if (!all?.levers.some((l) => l.kind === "hero" && l.hero === h.id)) return 0;
  const without = defend(s, w, player, o, worth, h.id);
  return Math.max(0, all.value - (without?.value ?? all.base.value));
}
