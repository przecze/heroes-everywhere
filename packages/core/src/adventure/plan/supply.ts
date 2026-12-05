// What the heroes can bring in from the map (docs/ai/charter.md section 3, GROW / RESOURCES): the piles, chests, camp
// fires and unflagged mines they can walk to, each on the day the nearest of our heroes gets there (a hero picks up at
// most PER_DAY things a day, the nearest first). The kingdom's forecast (forecast.ts) adds these to the income: a
// building whose ore lies on the map two days off is two days away, not "never" (Realm of Chaos from the owner's seat,
// 2026-11-05: the forecast saw 9 wood, 9 ore and no market, and put the Capitol off to day 26 while the New AI's
// heroes fetched what it needed and stood it on day 12). Guarded things count for the main hero when it beats the guard cheaply.
import { findPaths } from "../movement.ts";
import { mapHeroesOf } from "../rules.ts";
import { type AdventureState, type ArmySlot, Obj } from "../types.ts";
import { type World, visitTile } from "../world.ts";
import { env, knows } from "./mind.ts";
import { againstMonster, fightOutcome } from "./fight.ts";

/** The share of the main army a guard on the way may cost (heroes.ts FR_PASS). */
const PASS = Number(env("FR_PASS") ?? 0.3);

/** By day from today: resources picked up that day, and mines' daily output starting that day. */
export interface Supply {
  once: Map<number, number[]>;
  daily: Map<number, number[]>;
}

/** Days ahead a hero's walk is looked at; things a hero picks up a day. */
const DAYS = Number(env("PL_SUPPLYDAYS") ?? 10);
const PER_DAY = Number(env("PL_PERDAY") ?? 3);

const cache = new WeakMap<AdventureState, { key: string; v: Supply }>();

export function supplyOf(s: AdventureState, w: World, player: number, main?: number): Supply {
  const key = `${s.day}:${player}`;
  const known = cache.get(s);
  if (known?.key === key) return known.v;
  // The nearest of our heroes to each thing, in days.
  const near = new Map<number, { day: number; hero: number }>();
  for (const h of mapHeroesOf(s, player)) {
    if (h.garrison !== undefined) continue;
    const day = Math.max(1000, h.maxMovement);
    const paths = findPaths(w, s, { ...h, movement: day }, false, undefined, false, (_i, cost) => cost > DAYS * day);
    for (const o of s.objects) {
      if (o.removed || !(o.type === Obj.RESOURCE || o.type === Obj.CAMPFIRE || o.type === Obj.TREASURE_CHEST || (o.type === Obj.MINE && o.owner !== player && o.subid < 7))) continue;
      // (A mine's own guards: the main hero's, on the same terms.)
      const guards = o.type === Obj.MINE ? (o.army ?? []).filter((x): x is ArmySlot => !!x && x.count > 0) : [];
      if (guards.length) {
        if (h.id !== main) continue;
        const out = fightOutcome(s, w, h, guards, o.id);
        if (!out.win || out.share > PASS) continue;
      }
      const t = visitTile(w, o);
      if (!knows(s, player, t)) continue;
      // (A guarded one by the main hero only, when it beats the guard for a small share of its army: PASS, as heroes.ts passes guards.)
      if (w.guardedBy[t]) {
        const g = s.objects[w.guardedBy[t] - 1];
        if (h.id !== main || !g || g.type !== Obj.MONSTER) continue;
        const out = againstMonster(s, w, h, g);
        if (!out.win || out.share > PASS) continue;
      }
      const n = paths.get(t);
      if (!n) continue;
      const d = n.cost / day;
      if (!(d < (near.get(o.id)?.day ?? Infinity))) continue;
      near.set(o.id, { day: d, hero: h.id });
    }
  }
  const once = new Map<number, number[]>();
  const daily = new Map<number, number[]>();
  const add = (m: Map<number, number[]>, day: number, r: number, n: number) => {
    const v = m.get(day) ?? [0, 0, 0, 0, 0, 0, 0];
    v[r] += n;
    m.set(day, v);
  };
  // Each hero's things in the order it reaches them, at most PER_DAY a day.
  const byHero = new Map<number, [number, number][]>();
  for (const [id, x] of near) (byHero.get(x.hero) ?? byHero.set(x.hero, []).get(x.hero)!).push([id, x.day]);
  for (const list of byHero.values()) {
    list.sort((a, b) => a[1] - b[1]);
    list.forEach(([id, d], k) => {
      const day = Math.max(0, Math.floor(Math.max(d, k / PER_DAY)));
      const o = s.objects[id];
      if (o.type === Obj.RESOURCE) add(once, day, o.subid, o.amount ?? (o.subid === 6 ? 750 : 5));
      else if (o.type === Obj.CAMPFIRE) add(once, day, 6, 500);
      else if (o.type === Obj.TREASURE_CHEST) add(once, day, 6, 1000);
      else if (o.type === Obj.MINE) add(daily, day, o.subid, o.subid === 6 ? 1000 : o.subid === 0 || o.subid === 2 ? 2 : 1);
    });
  }
  const v = { once, daily };
  cache.set(s, { key, v });
  return v;
}
