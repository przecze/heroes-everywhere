// The map as the computer player reads it: the boats it sails, the land's and the water's stretches (regions), what
// a sea or a whirlpool opens, and the border guards and quest gates it can't pass. Split from ai.ts (2026-11-04).
import { hasBonus } from "./artifacts.ts";
import { mapData } from "./objects.ts";
import { boatAt as anyBoatAt, isAirship } from "./movement.ts";
import { type Quest, questDone, questExpired } from "./quests.ts";
import { scriptQuestReady, scriptedQuest } from "./scripts.ts";
import { type AdventureState, type AdvObject, type ArmySlot, type Hero, Obj } from "./types.ts";
import { type World, Terrain, tileSpan, visitTile } from "./world.ts";
import { LOSS_WEIGHT, objectValue } from "./aiWorth.ts";

/** The boats the AI sails (HotA's airships are weighed apart: see bestFlight). */
export const seaBoatAt = (w: World, s: AdventureState, i: number) => {
  const b = anyBoatAt(w, s, i);
  return b && !isAirship(b) ? b : undefined;
};

/** The land's walkable stretches: each tile's region (-1: water, rock, blocked), neighbours joined. */
const regionsOf = new WeakMap<World, Int32Array>();
export function landRegions(w: World): Int32Array {
  const known = regionsOf.get(w);
  if (known) return known;
  const region = landRegionsNow(w);
  regionsOf.set(w, region);
  return region;
}
function landRegionsNow(w: World): Int32Array {
  const n = w.levels * w.size * w.size;
  const region = new Int32Array(n).fill(-1);
  const open = (i: number) => i >= 0 && w.map.tiles[i]?.terrain !== Terrain.WATER && !w.blocked(i);
  let id = 0;
  for (let i = 0; i < n; i++) {
    if (region[i] >= 0 || !open(i)) continue;
    const queue = [i];
    region[i] = id;
    while (queue.length) {
      const j = queue.pop()!;
      const x = j % w.size;
      const y = Math.floor(j / w.size) % w.size;
      const z = Math.floor(j / (w.size * w.size));
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const k = w.index(x + dx, y + dy, z);
          if (k >= 0 && region[k] < 0 && open(k)) (region[k] = id), queue.push(k);
        }
    }
    id++;
  }
  return region;
}

/** What the objects in the water within ten tiles of a boat are worth to the hero (each counted at most 5000). */
export function seaWorth(s: AdventureState, w: World, h: Hero, boat: AdvObject, enemies: Hero[]): number {
  // (Only the boat's own stretch of water: what lies past a whirlpool counts through the whirlpool's
  // worth, troops lost on the way and all. Counted in full, a hero boarded for it, found the whirlpool
  // not worth its toll from the deck, landed, and boarded again, day after day.)
  const sea = seaRegions(w);
  const home = sea[w.index(boat.x, boat.y, boat.z)];
  const values: number[] = [];
  for (const o of s.objects) {
    if (o.removed || o.type === Obj.BOAT || o.z !== boat.z || tileSpan(o, boat) > 10) continue;
    const gate = visitTile(w, o);
    if (gate < 0 || w.map.tiles[gate]?.terrain !== Terrain.WATER || (home >= 0 && sea[gate] !== home)) continue;
    values.push(Math.max(0, Math.min(5000, objectValue(s, w, h, o, enemies))));
  }
  return bestAndRest(values);
}
/**
 * What a switch between land and water opens: the best thing there, and a share of the rest. (Summed in
 * full, the shore and the sea each looked better from the other side than the one target the hero then
 * picked there: it landed, boarded, landed again, a day's walk spent on each.)
 */
export function bestAndRest(values: number[]): number {
  const best = Math.max(0, ...values);
  return best + 0.3 * (values.reduce((a, v) => a + v, 0) - best);
}

/** The water's stretches, as landRegions the land's: each tile's sea (-1: land). */
const seasOf = new WeakMap<World, Int32Array>();
export function seaRegions(w: World): Int32Array {
  const known = seasOf.get(w);
  if (known) return known;
  const n = w.levels * w.size * w.size;
  const sea = new Int32Array(n).fill(-1);
  const wet = (i: number) => i >= 0 && w.map.tiles[i]?.terrain === Terrain.WATER;
  let id = 0;
  for (let i = 0; i < n; i++) {
    if (sea[i] >= 0 || !wet(i)) continue;
    const queue = [i];
    sea[i] = id;
    while (queue.length) {
      const j = queue.pop()!;
      const [x, y, z] = [j % w.size, Math.floor(j / w.size) % w.size, Math.floor(j / (w.size * w.size))];
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const k = w.index(x + dx, y + dy, z);
          if (k >= 0 && sea[k] < 0 && wet(k)) (sea[k] = id), queue.push(k);
        }
    }
    id++;
  }
  seasOf.set(w, sea);
  return sea;
}

/**
 * A whirlpool, when it lets out into other water than this (the same water is sailed to instead):
 * what lies within six tiles of the way out (each counted at most 5000, the exits' mean), less half
 * of the weakest stack, which the sea takes (nothing with the Sea Captain's Hat).
 */
export function whirlpoolWorth(s: AdventureState, w: World, h: Hero, o: AdvObject, enemies: Hero[]): number {
  const exits = s.objects.filter((x) => !x.removed && x.type === Obj.WHIRLPOOL && x !== o);
  const sea = seaRegions(w);
  const from = visitTile(w, o);
  if (!exits.length || from < 0) return 0;
  let worth = 0;
  for (const e of exits) {
    const to = visitTile(w, e);
    if (to < 0 || sea[to] === sea[from]) continue;
    for (const x of s.objects) {
      if (x.removed || x.type === Obj.WHIRLPOOL || x.type === Obj.BOAT || x.z !== e.z || tileSpan(x, e) > 6) continue;
      worth += Math.max(0, Math.min(5000, objectValue(s, w, h, x, enemies))) / exits.length;
    }
  }
  if (!worth || hasBonus(h, "WHIRLPOOL_PROTECTION")) return worth;
  const weakest = h.army.filter((x): x is ArmySlot => !!x).sort((a, b) => a.count * (w.creatures[a.creature]?.hp ?? 1) - b.count * (w.creatures[b.creature]?.hp ?? 1))[0];
  const lost = weakest && weakest.count > 1 ? Math.ceil(weakest.count / 2) * (w.creatures[weakest.creature]?.aiValue ?? 0) : 0;
  return worth - lost * LOSS_WEIGHT;
}

/** A border guard or gate (a quest gate) the hero can't pass: no key of its colour, the quest not done. */
export function locked(s: AdventureState, w: World, h: Hero, o: AdvObject): boolean {
  if ((o.type !== 9 && o.type !== 212) || o.subid === 1001) return false;
  if (o.subid === 1000 && o.data?.opened) return false;
  if (o.subid === 1000 && scriptedQuest(w, o)) return !scriptQuestReady(s, w, h, o);
  if (o.subid === 1000) return !(questDone(s, w, h, mapData(w, o) as unknown as Quest) && !questExpired(s, mapData(w, o) as unknown as Quest));
  return !s.players[h.owner].keys?.includes(o.subid);
}
