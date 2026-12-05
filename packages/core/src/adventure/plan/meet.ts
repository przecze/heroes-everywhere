// When the decisive battles may come (docs/ai/charter.md section 3, T): the days whose army counts in the kingdom's
// forecast (forecast.ts). The meeting day is the soonest a known rival can stand at one of our towns' gates: each
// rival hero we know of walks there on its own paths (a guard on the way not before an army grown as ours could beat it), and
// for each rival town we've seen, our own strongest hero walks from there home (the rival's heroes start there). With
// no rival known yet, contact is expected at a quarter of the map's width in days (the people's games,
// /mnt/project-files/ai/human-baselines.md: first contact on days 6-27, about a day per four tiles of width). The
// battles are then spread evenly over the eight weeks from the meeting day (PL_SPREAD; 2026-11-06, 192 small 1v1 and
// stage 1: four weeks 93-60 and 1.05 of the people's strength, eight weeks 87-54 and 1.19, the Capitol in 53 games against 28).
import type { AdventureState, Hero } from "../types.ts";
import type { World } from "../world.ts";
import { contested } from "./economy.ts";
import { rivalsOf } from "./danger.ts";
import { allied, mapHeroesOf } from "../rules.ts";
import { upperArmy } from "../town.ts";
import { bandTop } from "../playerView.ts";
import { visitTile } from "../world.ts";
import { findPaths } from "../movement.ts";
import { env, knows } from "./mind.ts";
import { type Weights, forecast } from "./forecast.ts";
import { Obj } from "../types.ts";

const CONTACT = Number(env("PL_CONTACT") ?? 0.25);
const SPREAD = Number(env("PL_SPREAD") ?? 56);
/** Days looked ahead for a rival's walk (beyond: not known to come). */
const LOOK = 40;

const cache = new WeakMap<AdventureState, { key: string; v: number }>();

/** Days from today until a known rival can stand at one of our towns (Infinity: none known that can). */
export function meetDay(s: AdventureState, w: World, player: number, growth?: number[]): number {
  const key = `${s.day}:${player}`;
  const known = cache.get(s);
  if (known?.key === key) return known.v;
  const ours = new Set(s.objects.filter((o) => o.town && !o.removed && o.owner === player).map((o) => visitTile(w, o)));
  let best = Infinity;
  const walk = (h: Hero) => {
    const day = Math.max(1000, h.maxMovement);
    const paths = findPaths(w, s, { ...h, movement: day }, false, () => true, true, (_i, cost) => cost > LOOK * day);
    for (const t of ours) {
      const n = paths.get(t);
      if (!n) continue;
      // The guards on the way stand until someone can beat them: the day an army grown as ours grows (troops only,
      // forecast.ts) is as strong as the strongest of them (its band's top). Neither side gets through sooner.
      let guard = 0;
      for (let k = n.prev; k >= 0; k = paths.get(k)?.prev ?? -1) {
        const g = w.guardedBy[k] ? s.objects[w.guardedBy[k] - 1] : undefined;
        if (g?.type === Obj.MONSTER) guard = Math.max(guard, bandTop(g.amount ?? 1) * (w.creatures[g.subid]?.aiValue ?? 0));
      }
      let open = 0;
      if (guard > 0 && growth) {
        open = growth.findIndex((a) => a >= guard);
        if (open < 0) open = Infinity;
      }
      best = Math.min(best, Math.max(Math.ceil(n.cost / day), open));
    }
  };
  for (const e of rivalsOf(s, player)) walk(e);
  const mine = mapHeroesOf(s, player).sort((a, b) => b.maxMovement - a.maxMovement)[0];
  if (mine)
    for (const o of s.objects) {
      if (!o.town || o.removed || o.owner < 0 || o.owner === player || allied(s, o.owner, player) || !knows(s, player, visitTile(w, o))) continue;
      const g = visitTile(w, o);
      walk({ ...mine, x: g % w.size, y: Math.floor(g / w.size) % w.size, z: Math.floor(g / (w.size * w.size)) });
    }
  cache.set(s, { key, v: best });
  return best;
}

/** PL_FORECASTODDS=1: the forecast weighs each day by our odds against the strongest rival's projected army; off, it
 * weighs our army itself (before 2026-11-06). Its own switch since 2026-11-06 night: it shared PL_ODDS with the pricing
 * of rival battles (fight.ts), and when that went on by default, the owner's Key to Victory from day 10 lost its Fort: the
 * plan's whole worth fell to 0.5 against a rival read as far stronger, and troops came before every building. */
const ODDS = env("PL_FORECASTODDS") === "1";

/**
 * The strongest rival kingdom's army in hand each evening (troops only). The AI sees the board as a player does: not the
 * rival's purse nor its towns' stock. So a rival is taken to grow as we do on troops alone (`grow`, our towns played
 * forward with an empty build order: the maps are fair, every seat starts alike), by its towns we've seen against ours,
 * from the larger of that and what we've seen of its heroes and garrisons. Small 1v1, seed 37, 2026-11-05: the plan
 * engine built toward the Capitol while Red's main hero grew to 22,000 against Valeska's 8,500 and took Blue's only
 * town on day 18.
 */
export function rivalArmy(s: AdventureState, w: World, player: number, grow: number[]): number[] | undefined {
  const val = (slots: readonly ({ creature: number; count: number } | null)[]) => slots.reduce((a, x) => a + (x ? x.count * (w.creatures[x.creature]?.aiValue ?? 0) : 0), 0);
  const mine = Math.max(1, s.objects.filter((o) => o.town && !o.removed && o.owner === player).length);
  let best: number[] | undefined;
  for (const p of s.players.keys()) {
    const q = s.players[p];
    if (p === player || !q.alive || q.controller === "none" || (q.team !== undefined && q.team === s.players[player].team)) continue;
    const towns = s.objects.filter((o) => o.town && !o.removed && o.owner === p);
    const ratio = Math.max(1, towns.length) / mine;
    const seen = s.heroes.filter((h) => !h.removed && h.owner === p).reduce((a, h) => a + val(h.army), 0) + towns.reduce((a, o) => a + val(o.town!.garrison), 0);
    const from = Math.max(seen, grow[0] * ratio);
    const a = grow.map((g) => from + (g - grow[0]) * ratio);
    if (!best) best = a;
    else for (let d = 0; d < a.length; d++) best[d] = Math.max(best[d], a[d]);
  }
  return best;
}

/** Our army in hand: the heroes' (and the garrisons'). */
function armyOf(s: AdventureState, w: World, player: number, garrisons = true): number {
  const val = (slots: readonly ({ creature: number; count: number } | null)[]) => slots.reduce((a, x) => a + (x ? x.count * (w.creatures[x.creature]?.aiValue ?? 0) : 0), 0);
  return mapHeroesOf(s, player).reduce((a, h) => a + val(h.army), 0) + (garrisons ? s.objects.filter((o) => o.town && !o.removed && o.owner === player).reduce((a, o) => a + val(upperArmy(s, o)), 0) : 0);
}

const wCache = new WeakMap<AdventureState, { key: string; v: Weights }>();
export function meetWeights(s: AdventureState, w: World, player: number): Weights {
  const key = `${s.day}:${player}`;
  const known = wCache.get(s);
  if (known?.key === key) return known.v;
  const v = weightsOf(s, w, player);
  if (ODDS && contested(s, player)) {
    const days = v.from + v.w.length;
    v.rival = rivalArmy(s, w, player, forecast(s, w, player, [], { from: 0, w: Array.from({ length: days }, () => 0) }, armyOf(s, w, player)).army);
  }
  wCache.set(s, { key, v });
  return v;
}

function weightsOf(s: AdventureState, w: World, player: number): Weights {
  let from: number;
  if (!contested(s, player)) from = Number(env("PL_SOLO") ?? 28);
  else {
    // (How our army would grow on troops alone, the guards' opening day read off it.)
    const grow = forecast(s, w, player, [], { from: 0, w: Array.from({ length: 60 }, () => 0) }, armyOf(s, w, player, false)).army;
    const m = meetDay(s, w, player, grow);
    from = Number.isFinite(m) ? m : Math.max(0, Math.round(w.size * CONTACT) - s.day);
  }
  // (Every day's army counts until then too: it fights the guards and holds the towns. PL_EARLY=0: only the battle days.)
  if (env("PL_EARLY") === "0") return { from, w: Array.from({ length: SPREAD }, () => 1 / SPREAD) };
  return { from: 0, w: Array.from({ length: from + SPREAD }, () => 1 / (from + SPREAD)) };
}
