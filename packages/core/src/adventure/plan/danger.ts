// The fresh AI's danger map: for every tile, the strongest rival army that can stand on it (or attack it from next to
// it) tomorrow and within two days, from what the player knows (aiView.ts: rivals where they were last seen, armies as
// bands). Every decision about safety reads this one map: a hero doesn't end its day where a stronger rival reaches
// it, a town that wouldn't hold calls the main hero home, the main hero stays to hold a town in danger.
import { findPaths } from "../movement.ts";
import { allied, dwellingCreatures } from "../rules.ts";
import { type AdventureState, type AdvObject, type Hero, Obj } from "../types.ts";
import { type World, visitTile } from "../world.ts";
import { army, power } from "../aiThreat.ts";
import { B } from "../town.ts";
import { env, mindOf } from "./mind.ts";

export interface Danger {
  /** By tile: the strongest rival power that can get there by tomorrow, and within two days. */
  one: Map<number, number>;
  two: Map<number, number>;
  /** Who: by tile, the rival hero of `one`. */
  by: Map<number, Hero>;
  /** By tile: the chance that rival is there to strike, 1 seen today, 1/(1+days) out of sight for days (it may be
   * anywhere in the reach it has had since; what it would cost us is priced by this, its strength never cut). */
  chance: Map<number, number>;
  /** By tile: the rival hero of `two`, and the chance it is there. */
  by2: Map<number, Hero>;
  chance2: Map<number, number>;
  rivals: Hero[];
  /** By rival hero id: the tiles it can stand on or attack within two days. */
  reach: Map<number, Set<number>>;
  /** By rival hero id: the tiles it can stand on within FAR days (a town left for longer than two: garrison.ts). */
  far: Map<number, Set<number>>;
  /** By rival hero id: the power it can hire on its way (hires). */
  grow: Map<number, number>;
}
/** FR_GROW=0: a rival's strength is its army as seen (as before 2026-11-06 night). */
const GROW = env("FR_GROW") !== "0";
/** FR_FAR: the days ahead a town's garrison looks for rivals (2: as far as the danger map). */
export const FAR = Math.max(2, Number(env("FR_FAR") ?? 4));
/** FR_GHOST=0: a rival hero out of sight reckoned with where it was last seen, as if seen today (as before 2026-11-05). */
const GHOST = env("FR_GHOST") !== "0";
/** FR_RIVALPASS=0: a rival's routes stop at every guard and garrison (as before 2026-11-06 night). */
const PASS = env("FR_RIVALPASS") !== "0";
/** The share of a rival's quick strength a guard or a garrison may have for the rival to be reckoned walking through it. */
export const PASS_EDGE = Number(env("FR_PASSEDGE") ?? 0.5);

/**
 * Whether rival `e`, of quick strength `p`, walks on through tile i: its own garrisons, and the monsters and garrisons
 * its army beats at little cost. (Darwin's Prize seed 2 day 101, 2026-11-06: Red's main hero stood two tiles behind an
 * empty garrison of Red's, the danger map read 0 there since the rival's routes ended at the garrison, and Lorelei's
 * 245,000 walked in, flagged it and killed the main hero that day.)
 */
export function passes(s: AdventureState, w: World, e: Hero, p: number) {
  return (i: number): boolean => {
    // (A hero on the way is a stop, a scout of 66 on a pass too. Tried as a fight it wins at little cost, 2026-11-06
    // night, six games: every rival's routes then ran through our scouts, every town read as in danger, armies stayed
    // home and no game was won (seeds 4-6: two won without it).)
    if (w.heroAt[i]) return false;
    const g = w.guardedBy[i] ? s.objects[w.guardedBy[i] - 1] : undefined;
    if (g && g.type === Obj.MONSTER) return (g.amount ?? 1) * (w.creatures[g.subid]?.aiValue ?? 0) < PASS_EDGE * p;
    const o = w.visitBy[i] ? s.objects[w.visitBy[i] - 1] : undefined;
    if (o && (o.type === 33 || o.type === 219)) return o.owner === e.owner || (!g && army(w, o.army ?? []) < PASS_EDGE * p);
    return false;
  };
}

const cache = new WeakMap<AdventureState, { key: string; d: Danger }>();

/** The rivals in the field this player knows of (garrison heroes too: they ride out). */
export const rivalsOf = (s: AdventureState, player: number) => s.heroes.filter((e) => !e.removed && e.owner >= 0 && e.owner !== player && !allied(s, e.owner, player));

export function dangerOf(s: AdventureState, w: World, player: number): Danger {
  const rivals = rivalsOf(s, player);
  const key = `${s.day}:${rivals.map((e) => `${e.id}@${e.x},${e.y},${e.z}:${Math.round(power(w, e))}`).join(";")}`;
  const known = cache.get(s);
  if (known?.key === key) return known.d;
  const d: Danger = { one: new Map(), two: new Map(), by: new Map(), chance: new Map(), by2: new Map(), chance2: new Map(), rivals, reach: new Map(), far: new Map(), grow: new Map() };
  // (Our heroes off the map while it walks: they'd be gone by then, and stood in its way only on paper.)
  const cleared: [number, number][] = [];
  for (const x of s.heroes) {
    const i = x.removed || x.owner !== player ? -1 : w.index(x.x, x.y, x.z);
    if (i >= 0 && w.heroAt[i]) cleared.push([i, w.heroAt[i]]), (w.heroAt[i] = 0);
  }
  try {
    for (const e of rivals) {
      // (Out of sight for some days: it may be anywhere it could have walked since, as likely one place as another: the
      // chance it is at a tile falls with the days, its strength never does. Darwin's Prize seed 3, 2026-11-06: Orange's
      // Ingham, 203,000, two days out of sight, read as 68,000, and Red's main army of 157,000 walked two tiles from it
      // for a prize of 1,045 and was gone the next morning. GHOST=0: where it was last seen, as if seen today.)
      const ago = GHOST ? (e.aiAgo ?? 0) : 0;
      const chance = 1 / (1 + ago);
      const day = Math.max(1, e.maxMovement);
      // (Its reach goes on past a Subterranean Gate or a Monolith, as its walk would. Golems Aplenty seed 2 day 29,
      // 2026-11-07: Blue's main army, 22,000, stopped two tiles from a gate's exit, Tan's main of 60,000 one tile
      // from its entrance underground; the danger read 16,000 by a hero on the surface, and Halon came through.)
      const paths = findPaths(w, s, { ...e, movement: day }, false, PASS ? passes(s, w, e, power(w, e)) : undefined, true, (_i, cost) => cost > (FAR + ago) * day);
      const mine = new Set<number>();
      const far = new Set<number>();
      d.reach.set(e.id, mine);
      d.far.set(e.id, far);
      const grow = GROW ? hires(s, w, player, e, paths, (2 + ago) * day) : 0;
      d.grow.set(e.id, grow);
      const p = power(w, e) + grow;
      for (const [i, node] of paths) {
        if (node.cost <= (FAR + ago) * day) far.add(i);
        if (node.cost > (2 + ago) * day) continue;
        // (A tile next to the one it reaches is attacked from there.)
        const x = i % w.size;
        const y = Math.floor(i / w.size) % w.size;
        const z = Math.floor(i / (w.size * w.size));
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const j = w.index(x + dx, y + dy, z);
            if (j < 0) continue;
            mine.add(j);
            if ((d.two.get(j) ?? 0) < p) (d.two.set(j, p), d.by2.set(j, e), d.chance2.set(j, chance));
            if (node.cost <= (1 + ago) * day && (d.one.get(j) ?? 0) < p) (d.one.set(j, p), d.by.set(j, e), d.chance.set(j, chance));
          }
      }
    }
  } finally {
    for (const [i, v] of cleared) w.heroAt[i] = v;
  }
  cache.set(s, { key, d });
  return d;
}

/**
 * What a rival hero can add to its army within `cost` of walking: a week's growth at the dwellings its kingdom holds
 * or that stand unflagged, and the garrison remembered at its towns (mind.towns). Its army is not what it was when
 * seen: a garrison sized to that snapshot falls the day after. Darwin's Prize seed 2 day 60, 2026-11-06 (sim records):
 * Red took a town and left 2,400 against a rival of 3,750 three tiles off, played out and held; the rival hired four
 * Golems at a dwelling on its way the next day and took the town with 4,750.
 */
function hires(s: AdventureState, w: World, player: number, e: Hero, paths: Map<number, { cost: number }>, cost: number): number {
  let v = 0;
  const towns = mindOf(s, player).towns ?? {};
  for (const o of s.objects) {
    if (o.removed) continue;
    const i = visitTile(w, o);
    const node = paths.get(i);
    if (!node || node.cost > cost) continue;
    if (o.town) {
      const m = towns[o.id];
      if (o.owner === e.owner && m) v += m.stacks.reduce((a, x) => a + (x ? x.count * (w.creatures[x.creature]?.aiValue ?? 0) : 0), 0);
      continue;
    }
    if (o.owner !== e.owner && o.owner !== undefined && o.owner >= 0) continue;
    for (const c of dwellingCreatures(o) ?? []) v += (w.creatures[c]?.growth ?? 0) * (w.creatures[c]?.aiValue ?? 0);
  }
  return v;
}

/** What a town of ours holds out with: its garrison (and a hero in it or at its gate; `staying`: only a hero in it), behind its walls. */
export function townHolds(s: AdventureState, w: World, o: AdvObject, staying = false): number {
  const gate = visitTile(w, o);
  let v = o.town!.garrison.reduce((a, x) => a + (x ? x.count * (w.creatures[x.creature]?.aiValue ?? 0) : 0), 0);
  for (const h of s.heroes) if (!h.removed && h.owner === o.owner && (h.garrison === o.id || (!staying && w.index(h.x, h.y, h.z) === gate))) v += power(w, h);
  return v * wallsOf(o);
}

/** What a town's walls multiply its defenders by. */
export const wallsOf = (o: AdvObject) => (o.town!.built.includes(B.CASTLE) ? 1.6 : o.town!.built.includes(B.CITADEL) ? 1.45 : o.town!.built.includes(B.FORT) ? 1.3 : 1);
