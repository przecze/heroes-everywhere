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
import { FAR, rivalsOf, townHolds } from "./danger.ts";
import { townPrize } from "./rivals.ts";
import { env } from "./mind.ts";

/** FR_RACE=1: garrisons and calls read the race (off: they guess at the rivals' aims, danger reach and fixed odds). Off by default: see docs/agents/handover-stage2-1105.md. */
export const RACE = env("FR_RACE") === "1";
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
  /** By hero of ours, by town of ours: the turn (0: today) it can stand at the gate. */
  home: Map<number, Map<number, number>>;
}

const cache = new WeakMap<AdventureState, { key: string; r: Race }>();

export function raceOf(s: AdventureState, w: World, player: number): Race {
  const rivals = rivalsOf(s, player);
  const ours = mapHeroesOf(s, player);
  const key = `${s.day}:${s.current}:${[...rivals, ...ours].map((e) => `${e.id}@${e.x},${e.y},${e.z}:${e.movement}:${Math.round(power(w, e))}`).join(";")}`;
  const known = cache.get(s);
  if (known?.key === key) return known.r;
  const r: Race = { at: new Map(), home: new Map() };
  const towns = s.objects.filter((o) => o.town && !o.removed);
  const mine = towns.filter((o) => o.owner === player);
  for (const h of ours) {
    const day = Math.max(1, h.maxMovement);
    const paths = h.garrison === undefined ? findPaths(w, s, h, false, undefined, true, (_i, cost) => cost > h.movement + FAR * day) : undefined;
    const by = new Map<number, number>();
    for (const o of mine) {
      if (h.garrison === o.id) by.set(o.id, 0);
      const c = paths?.get(visitTile(w, o))?.cost;
      if (c !== undefined) by.set(o.id, c <= h.movement ? 0 : Math.ceil((c - h.movement) / day));
    }
    r.home.set(h.id, by);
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
      const p = power(w, e);
      const paths = findPaths(w, s, { ...e, movement: day }, false, undefined, true, (_i, cost) => cost > FAR * day);
      const aims: { o: AdvObject; turn: number; score: number }[] = [];
      for (const o of towns) {
        if (o.owner === e.owner || (o.owner >= 0 && allied(s, o.owner, e.owner))) continue;
        const c = paths.get(visitTile(w, o))?.cost;
        if (c === undefined) continue;
        if (townHolds(s, w, o, o.owner !== player) >= p) continue;
        const turn = Math.max(0, Math.ceil(c / day) - 1);
        aims.push({ o, turn, score: townPrize(s, w, e.owner, o, FLAG) / (turn + 1) });
      }
      const sum = aims.reduce((a, x) => a + x.score, 0);
      for (const a of aims) {
        if (a.o.owner !== player) continue;
        const list = r.at.get(a.o.id) ?? [];
        list.push({ hero: e, turn: a.turn, odds: a.score / sum });
        r.at.set(a.o.id, list);
      }
    }
  } finally {
    for (const [i, v] of cleared) w.heroAt[i] = v;
  }
  for (const list of r.at.values()) list.sort((a, b) => a.turn - b.turn);
  cache.set(s, { key, r });
  return r;
}

/** Our heroes that can stand at town o's gate on or before turn k (but `except`). */
export function inTime(s: AdventureState, w: World, player: number, o: AdvObject, k: number, except?: number): Hero[] {
  const r = raceOf(s, w, player);
  return mapHeroesOf(s, player).filter((h) => h.id !== except && (r.home.get(h.id)?.get(o.id) ?? Infinity) <= k);
}
