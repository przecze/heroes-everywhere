// The race for our towns: where each rival hero we know of is likely going, on which of its turns it gets there, and
// which of our heroes can be at each town of ours before it. One table for every question about holding a town (stage 2
// audit, 2026-11-05: a chase decay, a danger tenth, a two-day call at 0.3, far odds at 0.3 and a share of rivals over 3
// each guessed at part of it).
//
// A rival's aims: the towns it can take in FAR days (ours, anyone else's, neutral ones), each scored as our own picker
// scores a target, its worth to that rival over the days of the walk; its odds of going for one, that score over the
// sum. Turns are counted from now: our turn k comes before the rival's turn k (we are in ours), so one of ours that gets
// there on its turn k or sooner is in time for a rival arriving on its turn k.
import { findPaths } from "../movement.ts";
import type { AdventureState, AdvObject, Hero } from "../types.ts";
import { type World, visitTile } from "../world.ts";
import { power } from "../aiThreat.ts";
import { allied, mapHeroesOf } from "../rules.ts";
import { PASS_EDGE, passes, rivalsOf, townHolds, wallsOf } from "./danger.ts";
import { guardTiles } from "./unlock.ts";
import { townPrize } from "./rivals.ts";
import { env } from "./mind.ts";
import { perGame } from "./memo.ts";
import { WIN, loseDelta, winOf } from "../kingdom/win.ts";

/** FR_RACE: garrisons and calls read the race (FR_RACE=0: they guess at the rivals' aims, danger reach and fixed odds).
 * Off 2026-11-05 to 11-06 (docs/agents/handover-stage2-1105.md: rivals' odds overstated, no non-town aims); on with the
 * objective since 2026-11-06 night: a town's loss is what it moves the chance of winning by (kingdom/win.ts), and a
 * rival's other aims weigh as a week of its income (OTHER). Darwin's Prize, loop 20g: three games with the race on, one
 * won on day 119, first rival towns taken on days 28-58 against 64-72 without it. */
export const RACE = WIN ? env("FR_RACE") !== "0" : env("FR_RACE") === "1";
/** PL_RACEDAYS: how many days out the race looks. Four, as danger.ts FAR: at seven (a rival five days off took a home
 * the table never listed, Darwin's Prize seed 2 day 146, 2026-11-06) every kingdom kept its army home against rivals
 * a week out, armies grew to 1.3 million and no one took a town before day 95 (three games, 2026-11-06 night). */
const DAYS = Number(env("PL_RACEDAYS") ?? 4);
/** PL_OTHERAIMS: a rival hero's aims beyond towns (mines, guards, our heroes), as weeks of its kingdom's income. */
const OTHER = Number(env("PL_OTHERAIMS") ?? 1);
/** A town's flag (describe.ts TOWN_RIVAL; repeated here to keep the import ring away). */
const FLAG = Number(env("FR_RIVALTOWN") ?? 40000);

export interface Threat {
  hero: Hero;
  /** Its turn (from 0, its next) it stands at the gate. */
  turn: number;
  /** Its odds of going for this town. */
  odds: number;
}

export interface Race {
  /** By town of ours: the rivals that may come, soonest first. */
  at: Map<number, Threat[]>;
  /** By town of ours: the rivals that could come but that what holds it now holds off (not in `at`), soonest first;
   * what a courier may take from it leaves them held off (garrison.ts spareGarrison). */
  held: Map<number, Threat[]>;
  /** By hero of ours, by town of ours: the turn (0: today) it can stand at the gate. */
  home: Map<number, Map<number, number>>;
  /** By rival hero: the sum its aims' scores are shared over (its other aims counted). */
  sum: Map<number, number>;
}

const cache = new WeakMap<AdventureState, { key: string; r: Race }>();

/**
 * A rival's odds of coming for a town it could take, by the turn it would stand at the gate: what rivals did in 56
 * recorded games (Mac RP30, `sim/_probe/callodds.ts`, 4,220 listings of a town its owner's main hero could not reach in
 * time): on its next turn 54%, a turn later 15%, then 7% and 4%. The share of its aims' scores, the odds until
 * 2026-11-12, said 20-60% whatever the turn (held out, log loss 0.76 against 0.36 by the turn alone; the rival's
 * strength, its other aims and the share add 0.004): two to ten times too much from the second turn on, which kept
 * main heroes home and whole armies in garrisons against rivals that came one time in fifteen, and too little for
 * the rival at the door. A person's hero: the larger of the two, as nothing was measured. PL_RACEFIT=0: the share.
 */
const FIT = env("PL_RACEFIT") !== "0";
const COMES = [0.54, 0.15, 0.07, 0.04];
/** A seat a check plays as a person would (the growth check's raider) is marked `asPerson`: its odds are a person's. */
function comes(s: AdventureState, e: Hero, turn: number, share: number): number {
  if (!FIT) return share;
  const fitted = COMES[Math.min(turn, COMES.length - 1)];
  const p = s.players.find((p) => p.color === e.owner);
  return p?.controller === "ai" && !p.asPerson ? fitted : Math.max(fitted, share);
}

export function raceOf(s: AdventureState, w: World, player: number): Race {
  const rivals = rivalsOf(s, player);
  const ours = mapHeroesOf(s, player);
  const towns = s.objects.filter((o) => o.town && !o.removed);
  const mine = towns.filter((o) => o.owner === player);
  const townSig = mine.map((o) => `${o.id}:${Math.round(townHolds(s, w, o, true))}`).join(",");
  const ourSig = ours.map((e) => `${e.id}@${e.x},${e.y},${e.z}:${e.movement}:${e.garrison ?? -1}:${e.boat ?? -1}:${Math.round(power(w, e))}`).join(";");
  const rivalHeroSig = rivals.map((e) => `${e.id}@${e.x},${e.y},${e.z}:${e.aiAgo ?? 0}:${Math.round(power(w, e))}`).join(";");
  const key = `${s.day}:${s.current}:${player}:${townSig}:${rivalHeroSig}:${ourSig}`;
  const known = cache.get(s);
  if (known?.key === key) return known.r;
  const r: Race = { at: new Map(), held: new Map(), home: new Map(), sum: new Map() };
  for (const h of ours) {
    const day = Math.max(1, h.maxMovement);
    // (Through its own garrisons and the guards and garrisons it beats, as a rival's routes go (danger.ts passes): Darwin's
    // Prize, each corner's way out is a garrison, often a rival's; with routes stopping there no hero of ours reached
    // any town and the table stayed empty all game, 2026-11-06.)
    const paths = h.garrison === undefined ? findPaths(w, s, h, false, passes(s, w, h, power(w, h)), true, (_i, cost) => cost > h.movement + DAYS * day) : undefined;
    const by = new Map<number, number>();
    for (const o of mine) {
      if (h.garrison === o.id) by.set(o.id, 0);
      const c = paths?.get(visitTile(w, o))?.cost;
      if (c !== undefined) by.set(o.id, c <= h.movement ? 0 : Math.ceil((c - h.movement) / day));
    }
    r.home.set(h.id, by);
  }
  // Rivals do not move during our turn and our heroes are cleared from w.heroAt for rival pathfinding, so cache the
  // rival half separately from our heroes' coordinates/movement (invalidating on any map/sight/town/win change).
  let objSig = 0;
  for (let i = 0; i < s.objects.length; i++) if (!s.objects[i].removed) objSig = (objSig * 31 + i + 1) | 0;
  let sight = 0;
  const rev = s.players[player]?.revealed;
  if (rev) for (let i = 0; i < rev.length; i++) sight = (sight * 31 + rev[i]) | 0;
  const win = WIN ? winOf(s, w, player) : undefined;
  const winSig = win ? `${Math.round(win.me.army)}:${Math.round(win.me.income)}:${win.rivals.map((k) => `${k.player}:${Math.round(k.army)}:${Math.round(k.income)}`).join(",")}` : "";
  const allTownSig = towns.map((o) => `${o.id}:${o.owner}:${Math.round(townHolds(s, w, o, true))}`).join(",");
  const rivalKey = `${s.day}:${s.current}:${player}:${objSig}:${sight}:${allTownSig}:${rivalHeroSig}:${winSig}`;
  const rivalMemo = perGame(w, "raceRivals", () => new Map<number, { key: string; at: Map<number, Threat[]>; held: Map<number, Threat[]>; sum: Map<number, number> }>());
  const rivalHit = rivalMemo.get(player);
  if (rivalHit?.key === rivalKey) {
    r.at = rivalHit.at;
    r.held = rivalHit.held;
    r.sum = rivalHit.sum;
    cache.set(s, { key, r });
    return r;
  }
  // (Our heroes off the map while a rival walks: they move first, and stand in its way only on paper.)
  const cleared: [number, number][] = [];
  for (const x of ours) {
    const i = w.index(x.x, x.y, x.z);
    if (w.heroAt[i]) cleared.push([i, w.heroAt[i]]), (w.heroAt[i] = 0);
  }
  try {
    for (const e of rivals) {
      const day = Math.max(1, e.maxMovement);
      const ago = e.aiAgo ?? 0;
      const p = power(w, e);
      // (Its other aims: a week of what its kingdom makes, as the objective reckons it (a mirror of ours when unseen).)
      const other = win ? OTHER * 7 * (win.rivals.find((k) => k.player === e.owner)?.income ?? win.me.income) : 0;
      // (A rival walks through its own garrisons and the guards and garrisons it beats: danger.ts passes.)
      const paths = findPaths(w, s, { ...e, movement: day }, false, passes(s, w, e, p), true, (_i, cost) => cost > (DAYS + ago) * day);
      const aims: { o: AdvObject; turn: number; score: number }[] = [];
      const held: typeof aims = [];
      for (const o of towns) {
        if (o.owner === e.owner || (o.owner >= 0 && allied(s, o.owner, e.owner))) continue;
        const c = paths.get(visitTile(w, o))?.cost;
        if (c === undefined) continue;
        const holds = townHolds(s, w, o, true) >= p;
        if (holds && (!HELD || o.owner !== player)) continue;
        const turn = Math.max(0, Math.ceil(c / day) - 1 - ago);
        const worth = win && o.owner === player ? Math.max(0, -win.value(loseDelta(s, w, o, e.owner))) : townPrize(s, w, e.owner, o, FLAG);
        (holds ? held : aims).push({ o, turn, score: worth / (turn + 1) });
      }
      const sum = aims.reduce((a, x) => a + x.score, 0) + other;
      r.sum.set(e.id, sum);
      for (const a of aims) {
        if (a.o.owner !== player) continue;
        const list = r.at.get(a.o.id) ?? [];
        list.push({ hero: e, turn: a.turn, odds: comes(s, e, a.turn, sum > 0 ? a.score / sum : 0) });
        r.at.set(a.o.id, list);
      }
      // (A town held off now: the odds it would have, were what holds it taken away.)
      for (const a of held) r.held.set(a.o.id, [...(r.held.get(a.o.id) ?? []), { hero: e, turn: a.turn, odds: comes(s, e, a.turn, sum + a.score > 0 ? a.score / (sum + a.score) : 0) }]);
    }
  } finally {
    for (const [i, v] of cleared) w.heroAt[i] = v;
  }
  for (const list of [...r.at.values(), ...r.held.values()]) list.sort((a, b) => a.turn - b.turn);
  rivalMemo.set(player, { key: rivalKey, at: r.at, held: r.held, sum: r.sum });
  cache.set(s, { key, r });
  return r;
}

/** PL_RACEHELD=0: the rivals a town of ours holds off now are left out of the table altogether (`held` stays empty). */
const HELD = env("PL_RACEHELD") !== "0";

/** PL_UPRACE=0: a helper at the gate goes up into the garrison only against a rival a day out, not one the table lists. */
export const UP_RACE = env("PL_UPRACE") !== "0";
/** PL_EXPOSE=0: a guard's worth leaves out the towns of ours beating it opens to rivals. */
const EXPOSE = env("PL_EXPOSE") !== "0";

/**
 * What beating guard g opens for the rivals, in gold of army: each town of ours a rival within DAYS can reach and take
 * only once the guard is gone (it stops at guards it can't beat: danger.ts passes), by the odds the table would give
 * it, when no hero of ours can be at the gate in time (hero h, the one weighing the fight, counted from the guard's
 * tiles: `cost` is its walk there). Golems Aplenty seed 8 day 18, 2026-11-06: Red's main army, two tiles from home,
 * beat the Diamond Golems eight tiles west for what they opened, and so opened the only way from Torosar's 5,000 to
 * its town held by 2,000; it walked on, Torosar took the town the next day, and it was lost and retaken twice more.
 */
export function exposes(s: AdventureState, w: World, h: Hero, g: AdvObject, cost: number): number {
  if (!EXPOSE || !WIN) return 0;
  const player = h.owner;
  const mine = s.objects.filter((o) => o.town && !o.removed && o.owner === player);
  if (!mine.length) return 0;
  const worth = (g.amount ?? 1) * (w.creatures[g.subid]?.aiValue ?? 0);
  const tiles = guardTiles(w, g);
  const far = (e: Hero) => Math.max(Math.abs(e.x - g.x), Math.abs(e.y - g.y)) * 100 > DAYS * Math.max(1, e.maxMovement) || e.z !== g.z;
  const rivals = rivalsOf(s, player).filter((e) => worth >= PASS_EDGE * power(w, e) && !far(e));
  if (!rivals.length) return 0;
  const r = raceOf(s, w, player);
  const win = winOf(s, w, player);
  const ours = mapHeroesOf(s, player);
  const day = Math.max(1, h.maxMovement);
  // (Hero h back from the guard: the walk there and the way home, as the crow flies.)
  const back = (o: AdvObject) => {
    const c = cost + Math.max(Math.abs(o.x - g.x), Math.abs(o.y - g.y)) * 100;
    return c <= h.movement ? 0 : Math.ceil((c - h.movement) / day);
  };
  const cleared: [number, number][] = [];
  for (const x of ours) {
    const i = w.index(x.x, x.y, x.z);
    if (w.heroAt[i]) cleared.push([i, w.heroAt[i]]), (w.heroAt[i] = 0);
  }
  let v = 0;
  try {
    for (const e of rivals) {
      const p = power(w, e);
      const eday = Math.max(1, e.maxMovement);
      const base = passes(s, w, e, p);
      const paths = findPaths(w, s, { ...e, movement: eday }, false, (i) => tiles.has(i) || base(i), true, (_i, c) => c > DAYS * eday);
      for (const o of mine) {
        const holds = townHolds(s, w, o, true);
        if (holds >= p) continue;
        const c = paths.get(visitTile(w, o))?.cost;
        if (c === undefined) continue;
        const turn = Math.max(0, Math.ceil(c / eday) - 1);
        const now = r.at.get(o.id)?.find((t) => t.hero.id === e.id);
        if (now && now.turn <= turn) continue;
        // (A hero of ours in time, and the town holds with it inside.)
        const keeps = (x: Hero) => holds + power(w, x) * wallsOf(o) > p;
        if (ours.some((x) => x.id !== h.id && keeps(x) && (r.home.get(x.id)?.get(o.id) ?? Infinity) <= turn) || (keeps(h) && back(o) <= turn)) continue;
        const loss = Math.max(0, -win.value(loseDelta(s, w, o, e.owner)));
        const score = loss / (turn + 1);
        v += (score / ((r.sum.get(e.id) ?? 0) + score)) * loss;
      }
    }
  } finally {
    for (const [i, x] of cleared) w.heroAt[i] = x;
  }
  return v;
}

/** Our heroes that can stand at town o's gate on or before turn k (but `except`). */
export function inTime(s: AdventureState, w: World, player: number, o: AdvObject, k: number, except?: number): Hero[] {
  const r = raceOf(s, w, player);
  return mapHeroesOf(s, player).filter((h) => h.id !== except && (r.home.get(h.id)?.get(o.id) ?? Infinity) <= k);
}
