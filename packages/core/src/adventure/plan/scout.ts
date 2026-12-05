// A scout's search: the campaign's searches for rivals none of whose towns is seen, as targets for the heroes other
// than the main one (the main hero walks its own campaign, heroes.ts bestTarget).
import type { Look } from "./graph.ts";
import type { PathNode } from "../movement.ts";
import { searchMeets } from "./pass.ts";
import { COURIER, garrisonToll, rivalGarrisonAt } from "./describe.ts";
import { passStop, wayStopsOn } from "./toward.ts";
import { FRONT, frontsOf } from "./campaign.ts";
import { env } from "./mind.ts";
import { armyGold } from "./fight.ts";
import { darkAreas, hiddenTowns } from "./unlock.ts";
import { mergeGain } from "./army.ts";
import { leads } from "./armies.ts";
import { isBarren } from "./fog.ts";
import { Obj } from "../types.ts";

/** PL_SCOUTFIND: a found rival's odds of being one the kingdom can beat, before anything of it is seen (0: no scout
 * searches). A coin's toss: the campaign reckons an unseen rival a mirror of the kingdom itself and so never worth the
 * main army's walk; the scouts, cheap, are what turns the mirror into a rival seen. Golems Aplenty seed 8, 2026-11-06:
 * Green, the strongest from day 15, saw no rival until day 29 and took no town until day 57 while its two scouts ran
 * building errands; Battle of the Sexes seed 1: three of four rivals unseen on day 59. */
const FIND = Number(env("PL_SCOUTFIND") ?? 0.5);
/** PL_SCOUTODDS=1: the find is worth it by the campaign's own odds of beating what it finds (the mirror prior and the
 * guards on the way), as the main army's search is: a find the main army can't act on for weeks is worth little now,
 * and the scout's errands (the Fort's wood) are worth more. The ship thread's replay of the owner's first Key to Victory
 * game, 2026-11-07: the one helper scouted from day 3 for 13,000-31,000 against errands of 500-1,600, the army on
 * day 26 was 20,400 against 27,600 without scout searches. 0: a coin's toss (FIND) whatever the odds. */
const ODDS = env("PL_SCOUTODDS") === "1";

/**
 * The searches a scout may take, as targets scored like any walk's (heroes.ts bestTarget): each rival the campaign is
 * searching for, at the search's entry tile (the edge of the seen land where the hero's sight uncovers the most of the
 * likeliest black area), worth what finding and beating it is worth by the area's share and FIND; a tenth of that
 * where a stronger rival can catch the scout tomorrow; the walk stops at the first guard on the way.
 */
export function scoutSearches(
  l: Look,
  paths: Map<number, PathNode>,
  exposed: (i: number) => { threat: number; chance: number },
  stop: number,
  top?: { score: number; line: string }[],
  budget?: number,
): { tile: number; step: number; value: number; why: string; score: number; passed: number }[] {
  if (!FRONT || FIND <= 0 || !l.mainHero || l.mainHero.id === l.h.id) return [];
  const { s, w, h } = l;
  const mainGold = armyGold(w, l.mainHero.army);
  const carrying = mergeGain(w, l.mainHero, h);
  // Secondary army leaders and loaded couriers that can reach `mainHero` must not abandon war/delivery to scout fog.
  if (leads(s, h.owner, h.id) || (carrying >= COURIER * mainGold && paths.has(w.index(l.mainHero.x, l.mainHero.y, l.mainHero.z)))) return [];
  const day = Math.max(1, h.maxMovement);
  const start = w.index(h.x, h.y, h.z);
  const out: { tile: number; step: number; value: number; why: string; score: number; passed: number }[] = [];
  const garrisons = wayStopsOn(h.owner);
  const pushSearch = (via: number, value: number, why: string) => {
    const n = paths.get(via);
    if (!n || (budget !== undefined && n.cost > budget) || value <= 0) return;
    // (Stopping short of the first guard, teleport, landing, boarding, or our garrison.)
    let step = via;
    let toll = 0;
    for (let k = via, next = via; k >= 0 && k !== start; next = k, k = paths.get(k)?.prev ?? -1) {
      if (passStop(l, k, next)) step = k;
      const r = garrisons ? rivalGarrisonAt(l, k) : undefined;
      if (r) (step = k), (toll += garrisonToll(l, r) ?? -Infinity);
      if (w.guardedBy[k] || w.visitable(s, k)?.type === Obj.MONSTER) step = paths.get(k)?.prev ?? start;
    }
    if (step === start || step < 0 || value + toll <= 0) return;
    const days = n.cost / day + stop;
    top?.push({ score: (value + toll) / days, line: `${why} v ${Math.round(value + toll)} days ${days.toFixed(1)} at ${via}` });
    out.push({ tile: via, step, value: value + toll, why, score: (value + toll) / days, passed: 0 });
  };
  for (const f of frontsOf(s, w, h.owner, l.mainHero)) {
    if (f.target !== undefined || f.via === undefined || l.claimed.has(f.via) || searchMeets(w, s, h.owner, f.via)) continue;
    const { threat, chance } = exposed(f.via);
    const value = FIND * (ODDS ? f.odds : 1) * (f.share ?? 1) * f.worth * (threat > l.mine ? 0.1 : 1) - (threat > l.mine ? armyGold(w, h.army) * chance : 0);
    pushSearch(f.via, value, `scouts for rival ${f.rival}`);
  }
  // Independent frontier fan-out for scouts once the main army is ready to hunt rivals (fogVal > 0): keeps extra scouts
  // exploring unclaimed dark areas even after one rival town is known or when another scout claimed `frontsOf`'s tile.
  const fogVal = hiddenTowns(s, w, h.owner, mainGold);
  if (fogVal > 0 && carrying < 0.15 * mainGold) {
    const dark = darkAreas(s, w, h.owner);
    const N = w.size, A = N * N;
    const gap = Math.max(5, Math.min(14, Math.floor(N / 10)));
    const taken = new Set<number>(out.map((x) => x.tile));
    // Spread scouts away from both claimed targets and other allied helpers' current positions.
    const avoid: number[] = [...l.claimed];
    for (const o of s.heroes) if (!o.removed && o.owner === h.owner && o.id !== h.id && o.id !== l.mainHero.id && o.garrison === undefined) avoid.push(w.index(o.x, o.y, o.z));
    const nearAvoid = (t: number) => {
      const [tx, ty, tz] = [t % N, Math.floor((t % A) / N), Math.floor(t / A)];
      for (const c of avoid) {
        if (Math.floor(c / A) !== tz) continue;
        if (Math.max(Math.abs((c % N) - tx), Math.abs(Math.floor((c % A) / N) - ty)) <= gap) return true;
      }
      return false;
    };
    const [hx, hy] = [l.mainHero.x, l.mainHero.y];
    const bestBySector = new Map<number, { via: number; cost: number; size: number }>();
    for (const [i, n] of paths) {
      if (n.cost <= 0 || taken.has(i) || l.claimed.has(i) || (budget !== undefined && n.cost > budget) || searchMeets(w, s, h.owner, i) || nearAvoid(i)) continue;
      const x = i % N, y = Math.floor((i % A) / N), zOff = Math.floor(i / A) * A;
      const oct = Math.floor(((Math.atan2(y - hy, x - hx) + Math.PI) / (2 * Math.PI)) * 8) & 7;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= N) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if ((!dx && !dy) || nx < 0 || nx >= N) continue;
          const k = zOff + ny * N + nx;
          const id = dark.label[k];
          if (!id || dark.size[id] < 16 || isBarren(w, k)) continue;
          const sec = (id << 3) | oct;
          const prev = bestBySector.get(sec);
          if (!prev || n.cost < prev.cost) bestBySector.set(sec, { via: i, cost: n.cost, size: dark.size[id] });
        }
      }
    }
    const picks = [...bestBySector.values()].sort((a, b) => b.size / (b.cost + day) - a.size / (a.cost + day)).slice(0, 6);
    for (const p of picks) {
      const { threat, chance } = exposed(p.via);
      // Cap the tile multiplier per frontier step (one step uncovers a local sector, not the whole XL dark component) so
      // dark-frontier scouting beats idle wandering without swamping neutral towns, mines, chests, or troop deliveries.
      const value = 0.35 * FIND * fogVal * Math.min(p.size, 400) * (threat > l.mine ? 0.1 : 1) - (threat > l.mine ? armyGold(w, h.army) * chance : 0);
      pushSearch(p.via, value, `scouts dark frontier (${p.size})`);
    }
  }
  return out;
}
