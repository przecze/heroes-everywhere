// Marching on what lies out of today's reach: rival heroes and towns, the map's victory goal; the route there
// through guards the hero can beat, and over the sea by boat. Split from ai.ts's target search (2026-11-04).
import { BANKS } from "../bankData.ts";
import { bankKnown } from "./aiValues.ts";
import { type PathNode, findPaths, isStop, mapPathTo } from "./movement.ts";
import { abandonedMine, allied } from "./rules.ts";
import { type AdventureState, type AdvObject, type Hero, Obj } from "./types.ts";
import { type World, Terrain, visitTile } from "./world.ts";
import { GOAL_WORTH, aiGoal, mapHasWater, objectValue, objectWorth } from "./aiWorth.ts";
import { traitsOf } from "./aiPersonality.ts";
import { boldness, canBeat, contested, heroPrize, leaderBonus, leavesTownsOpen, power, threatened } from "./aiThreat.ts";
import { landRegions, locked, seaBoatAt } from "./aiMap.ts";
import type { Consider } from "./ai.ts";

/**
 * Rival towns and heroes out of today's reach (past guards we can beat, objects in the way, days
 * off): the route there planned through them, and its first leg, up to the first stop, worth the
 * prize at the whole route's cost. Without it a hero never left the land it had emptied while weak
 * guards stood between it and the enemy (the advanced starts: the AI never came for the player).
 */
export function marchOn(s: AdventureState, w: World, h: Hero, paths: Map<number, PathNode>, enemies: Hero[], consider: Consider, bestScore: number) {
  const mine = power(w, h);
  const bold = boldness(s, h.owner);
  const rivals = traitsOf(s, h.owner).rivals;
  const beatable = (o: AdvObject | undefined) => !!o && o.type === Obj.MONSTER && mine > bold.march * (o.amount ?? 0) * (w.creatures[o.subid]?.aiValue ?? 0);
  const { prizes, decisive } = marchPrizes(s, w, h, paths, enemies, rivals);
  // The first week goes to the land around (marching on day 1 had heroes fight their way past what
  // they'd otherwise judge: dilemmas fell from 2351 to 2031).
  if (!prizes.length || s.day <= bold.marchAfter) return;
  const far = marchOverland(s, w, h, paths, enemies, prizes, decisive, beatable, consider, bestScore);
  const overSea = prizes.filter(([goal]) => !far.has(goal));
  if (!overSea.length || !mapHasWater(w)) return;
  marchOverSea(s, w, h, paths, overSea, consider, bestScore);
}

/** What's worth marching on out of today's reach (tile, worth), and which of it is the map's victory goal. */
function marchPrizes(s: AdventureState, w: World, h: Hero, paths: Map<number, PathNode>, enemies: Hero[], rivals: number): { prizes: [number, number][]; decisive: Set<number> } {
  const prizes: [number, number][] = [];
  // (The map's victory goal is the game: gone for, even rivals and open towns and all. See evenRivals.)
  const decisive = new Set<number>();
  for (const e of enemies) {
    const i = w.index(e.x, e.y, e.z);
    // (Not one only remembered where it was last seen, out of sight now: marched on across the map, a leader's five
    // heroes went after a 300-creature scout's old tracks for weeks while an empty rival town stood by. It still counts
    // as a threat, and within today's reach as a prize: the walk there shows it.)
    if (e.garrison === undefined && !e.unseen && !paths.has(i) && canBeat(s, w, h, e)) prizes.push([i, heroPrize(s, w, e) * leaderBonus(s, w, h.owner, e.owner) * rivals + (aiGoal(s)?.type === 5 && aiGoal(s)?.hero === e.id ? GOAL_WORTH : 0)]);
  }
  // The monster to beat or the artifact to find for the map's victory, out of today's reach.
  const goal = aiGoal(s);
  for (const o of goal && [0, 7, 10].includes(goal.type) ? s.objects : []) {
    if (o.removed || !(goal!.type === 7 ? o.id === goal!.object : o.type === Obj.ARTIFACT && o.subid === goal!.artifact)) continue;
    const at = visitTile(w, o);
    const v = at >= 0 && !paths.has(at) ? objectValue(s, w, h, o, enemies) : 0;
    if (v > 0) prizes.push([at, v]), decisive.add(at);
  }
  for (const t of s.objects) {
    if (!t.town || t.removed || (t.owner >= 0 && allied(s, t.owner, h.owner))) continue;
    const gate = visitTile(w, t);
    if (gate < 0 || paths.has(gate) || w.heroAt[gate]) continue;
    const v = objectValue(s, w, h, t, enemies);
    if (v > 0) prizes.push([gate, v]);
    if (v > 0 && aiGoal(s)?.type === 6 && aiGoal(s)?.object === t.id) decisive.add(gate);
  }
  return { prizes, decisive };
}

/**
 * The prizes a road leads to: the route planned through guards the hero can beat, its first leg (up to the first
 * stop) considered at the whole route's cost. Answers what the far search reached.
 */
function marchOverland(s: AdventureState, w: World, h: Hero, paths: Map<number, PathNode>, enemies: Hero[], prizes: [number, number][], decisive: Set<number>, beatable: (o: AdvObject | undefined) => boolean, consider: Consider, bestScore: number): Map<number, PathNode> {
  // (No further than a prize could still beat the best found so far: its score is at most twice
  // value / (cost + 300). On a map with water the search goes on until every prize is reached or
  // none is left to reach: those it never reaches are the ones over the sea.)
  const cap = bestScore > 0 ? Math.max(...prizes.map(([, v]) => (2 * v) / bestScore)) - 300 : Infinity;
  const left = new Set(prizes.map(([i]) => i));
  const water = mapHasWater(w);
  const enough = (i: number, cost: number) => {
    left.delete(i);
    return cost > cap && (!water || !left.size);
  };
  const far = findPaths(w, s, h, false, (i) => {
    if (w.heroAt[i]) return false;
    const guard = w.guardedBy[i] ? s.objects[w.guardedBy[i] - 1] : undefined;
    if (guard && !beatable(guard)) return false;
    const o = w.visitBy[i] ? s.objects[w.visitBy[i] - 1] : undefined;
    // (Not through a gate it has no key for: heroes stood at one for days on Gambit.)
    // (Nor through a creature bank or an abandoned mine whose guards it can't beat: For Sale's road
    // to the castle passed Medusa Stores, and heroes with one Dwarf walked in.)
    const guarded = !!o && ((!!BANKS[`${o.type}:${o.subid}`] && !bankKnown(o, h.owner)?.cleared) || !!abandonedMine(s, w, o)) && objectWorth(s, w, h, o, enemies) <= 0;
    return !(o?.type === Obj.MONSTER && !beatable(o)) && !(o && locked(s, w, h, o)) && !guarded;
  }, false, enough);
  for (const [goal, value] of prizes) {
    const node = far.get(goal);
    if (!node) continue;
    // The first leg: from the start along the route while today's paths agree, ending at the first stop.
    const route = mapPathTo(far, goal);
    let step = -1;
    for (const i of route.slice(1)) {
      if (!paths.has(i)) break;
      step = i;
      if (isStop(w, s, i)) break;
    }
    const [sx, sy, sz] = [step % w.size, Math.floor(step / w.size) % w.size, Math.floor(step / (w.size * w.size))];
    if (step >= 0 && !threatened(s, w, h, sx, sy, sz, enemies) && (decisive.has(goal) || (!contested(s, w, h, sx, sy, sz, enemies) && !leavesTownsOpen(s, w, h, Math.ceil(node.cost / Math.max(1, h.maxMovement)))))) consider(step, value, node.cost);
  }
  return far;
}

/** The voyages weighed today: each hero weighed each boat in reach at every step. */
const sailCache: { day: number; state?: AdventureState; maps: Map<string, { reach: number; paths: Map<number, PathNode> }> } = { day: -1, maps: new Map() };

/**
 * Across the water (islands): the prizes no road leads to, by boat. At sea, the landing on the prize's own shore;
 * ashore, a free boat in reach, worth the voyage it starts.
 */
function marchOverSea(s: AdventureState, w: World, h: Hero, paths: Map<number, PathNode>, overSea: [number, number][], consider: Consider, bestScore: number) {
  const region = landRegions(w);
  const landing = (sea: Map<number, PathNode>, goal: number): [number, number] | undefined => {
    const gx = goal % w.size;
    const gy = Math.floor(goal / w.size) % w.size;
    const gz = Math.floor(goal / (w.size * w.size));
    let best: [number, number] | undefined;
    for (let dy = -8; dy <= 8; dy++)
      for (let dx = -8; dx <= 8; dx++) {
        const j = w.index(gx + dx, gy + dy, gz);
        const node = j >= 0 ? sea.get(j) : undefined;
        if (!node || w.map.tiles[j]?.terrain === Terrain.WATER || region[j] < 0 || region[j] !== region[goal] || w.heroAt[j]) continue;
        const cost = node.cost + 100 * Math.max(Math.abs(dx), Math.abs(dy));
        if (!best || cost < best[1]) best = [j, cost];
      }
    return best;
  };
  if (h.boat !== undefined) {
    for (const [goal, value] of overSea) {
      const land = landing(paths, goal);
      if (land) consider(land[0], value * 0.8, land[1]);
    }
    return;
  }
  // The voyage's search ends once every prize's landing is settled: a shore tile reached later costs
  // more, and so can't be a cheaper landing (searching the whole sea from every boat in reach, at
  // every step, was most of the AI's time on Myth and Legend).
  const goals = overSea.map(([g]) => g);
  let cheapest = new Map<number, number>();
  let dearest = Infinity;
  // (Nor further than a landing could still be worth the voyage against the best found so far.)
  const sailCap = bestScore > 0 ? Math.max(...overSea.map(([, v]) => (1.4 * v) / bestScore)) - 300 : Infinity;
  let reach = Infinity;
  const landed = (j: number, cost: number) => {
    if (cost > dearest || cost > reach) return true;
    if (w.map.tiles[j].terrain === Terrain.WATER || region[j] < 0 || w.heroAt[j]) return false;
    const x = j % w.size;
    const y = Math.floor(j / w.size) % w.size;
    const z = Math.floor(j / (w.size * w.size));
    let changed = false;
    for (const g of goals) {
      const d = Math.max(Math.abs((g % w.size) - x), Math.abs((Math.floor(g / w.size) % w.size) - y));
      if (d > 8 || Math.floor(g / (w.size * w.size)) !== z || region[j] !== region[g]) continue;
      const c = cost + 100 * d;
      if (c < (cheapest.get(g) ?? Infinity)) cheapest.set(g, c), (changed = true);
    }
    if (changed && cheapest.size === goals.length) dearest = Math.max(...cheapest.values());
    return false;
  };
  for (const [i, node] of paths) {
    const boat = node.cost > 0 ? seaBoatAt(w, s, i) : undefined;
    if (!boat) continue;
    // (From the boat's tile: its anchor is a tile to the right. Kept for the day: each hero weighed
    // each boat in reach at every step. A voyage searched as far reaches as far again.)
    reach = sailCap - node.cost;
    const key = `${h.id}:${i}:${boat.id}:${goals.join(",")}`;
    if (sailCache.day !== s.day || sailCache.state !== s) sailCache.day = s.day, sailCache.state = s, sailCache.maps.clear();
    let sailing = sailCache.maps.get(key);
    if (!sailing || sailing.reach < reach) {
      cheapest = new Map();
      dearest = Infinity;
      sailCache.maps.set(key, (sailing = { reach, paths: findPaths(w, s, { ...h, x: i % w.size, y: Math.floor(i / w.size) % w.size, z: boat.z, boat: boat.id }, false, undefined, false, landed) }));
    }
    let worth = 0;
    let cost = 0;
    for (const [goal, value] of overSea) {
      const land = landing(sailing.paths, goal);
      if (land && value / (land[1] + 300) > worth / (cost + 300)) [worth, cost] = [value * 0.7, land[1]];
    }
    if (worth > 0) consider(i, worth, node.cost + cost);
  }
}

