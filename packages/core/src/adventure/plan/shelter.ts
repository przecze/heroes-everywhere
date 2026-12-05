// A hero's safety at the day's end (heroes.ts heroDay calls these): shelter in a town of ours that holds with it, a step
// off a teleport's tile. Split from heroes.ts at its 800-line ratchet, 2026-11-06.
import { findPaths, type PathNode } from "../movement.ts";
import { type AdventureState, type Hero, Obj } from "../types.ts";
import type { AdventureEvent } from "../rules.ts";
import { againstMonster, armyGold } from "./fight.ts";
import { type World, visitTile } from "../world.ts";
import { power } from "../aiThreat.ts";
import { dangerOf } from "./danger.ts";
import { stands } from "./hold.ts";
import { act, env, note, seatOn } from "./mind.ts";
const tileOf = (w: World, h: { x: number; y: number; z: number }) => w.index(h.x, h.y, h.z);
const BRAVE = Number(env("FR_BRAVE") ?? 1);
const FLEE = env("FR_FLEE") !== "0";

/** PL_SAFEGROUND=0: a visit in a stronger rival's reach is safe only from a town of ours it is back in tonight (as until 2026-11-27). */
const SAFE_GROUND = env("PL_SAFEGROUND") !== "0";
/** PL_NOWHERESAFE=0: a helper with no ground out of a stronger rival's reach today visits nothing in that reach (as until 2026-11-27). */
const NOWHERE_SAFE = env("PL_NOWHERESAFE") !== "0";

/**
 * The walk from where the hero stands to the nearest ground no stronger rival reaches tomorrow, by a plain way (0: it
 * stands on such ground; Infinity: none within today's movement). A plain visit it is back there from tonight costs
 * it no safety: the rivals move after our turn, and `shelter` takes the hero to that ground at the day's end, as it
 * would have without the visit. Exposure is where the day ends, not every tile the day touches: the walk judged each
 * target's own tile, so a scout beside a pile in a rival's reach left it lying though it stood, and would stand again
 * tonight, out of that reach. Strife in the Woods, Teal, day 14, 2026-11-26: six heroes, 42 free pickups within two
 * days' walk (9 chests, 2 artifacts), three heroes with "nothing worth the walk", a pile a step from one and an
 * artifact a quarter of a day from another; over 16 maps 4.5 pickups a seat lay within two days of a hero on day 14.
 * `lone`: a hero that leads no army of the kingdom's (not the main hero, no second army). With no such ground in its
 * reach at all it is in the rival's reach wherever it stands tonight, so a visit costs it no safety it has: 0, the
 * visit there and back within today's movement, half the day left for the flight. (Those three heroes: every tile
 * of their day lay in a rival main army's reach; they fled, day after day, past the rival's mines and piles.)
 */
export function safeGround(s: AdventureState, w: World, h: Hero, paths: Map<number, PathNode>, safeAt: (i: number) => boolean, lone: boolean): number {
  if (!seatOn(SAFE_GROUND, h.owner, "SAFEGROUND")) return Infinity;
  if (safeAt(tileOf(w, h))) return 0;
  let cost = Infinity;
  for (const [i, node] of paths) {
    if (node.passOnly || node.cost <= 0 || node.cost >= cost || node.cost > h.movement) continue;
    if (w.teleportTo[i] || w.visitBy[i] || w.heroAt[i] || w.guardedBy[i] || !safeAt(i)) continue;
    // (By a plain way, as stepOff's: not past a guard or through an object the routes carry on through.)
    let plain = true;
    for (let k = node.prev; plain && k >= 0 && paths.get(k)?.cost; k = paths.get(k)?.prev ?? -1) if (w.visitBy[k] || w.guardedBy[k] || w.heroAt[k]) plain = false;
    if (plain) cost = node.cost;
  }
  return cost === Infinity && lone && seatOn(NOWHERE_SAFE, h.owner, "NOWHERESAFE") ? 0 : cost;
}

/** Steps the hero to the nearest free tile in reach that is no teleport's. */
export function stepOff(s: AdventureState, w: World, player: number, h: Hero, paths: Map<number, PathNode>): boolean {
  let best = -1;
  let cost = Infinity;
  for (const [i, node] of paths) {
    if (node.passOnly || node.cost <= 0 || node.cost > h.movement || node.cost >= cost) continue;
    if (w.teleportTo[i] || w.visitBy[i] || w.heroAt[i] || w.guardedBy[i]) continue;
    // (By a plain way: the game refuses a step past a guard or an object the routes carry on through.)
    let plain = true;
    for (let k = node.prev; plain && k >= 0 && paths.get(k)?.cost; k = paths.get(k)?.prev ?? -1) if (w.visitBy[k] || w.guardedBy[k] || w.heroAt[k]) plain = false;
    if (!plain) continue;
    [best, cost] = [i, node.cost];
  }
  if (best < 0) return false;
  note(s, player, `${h.name} steps off the way through`);
  const got = !!act(s, w, player, { type: "move", hero: h.id, to: best });
  if (!got && env("FR_DEBUG")) note(s, player, `  no step off: to ${best} cost ${cost} prev ${paths.get(best)?.prev} movement ${h.movement}`);
  return got;
}

/**
 * Carried into a guard's zone (the far side unseen when the hero set out, so the routes couldn't know): back through
 * the way it came, as a player presses Space, rather than a step off into the pocket, from which the only way is the
 * guard. The Five Rings seed 1, 2026-11-07: Teal's main hero went through a two-way monolith on day 1, landed before 15
 * Yetis it couldn't beat, stepped off and stood in a pocket of 13 tiles for the rest of the game.
 */
export function backOut(s: AdventureState, w: World, player: number, h: Hero): AdventureEvent[] | undefined {
  const here = tileOf(w, h);
  const back = w.teleportTo[here] - 1;
  if (!w.guardedBy[here] || back < 0 || w.guardedBy[back] || w.heroAt[back]) return undefined;
  // (Not in again: the guard, seen now, keeps the entrance out of the routes (movement.ts).)
  const got = act(s, w, player, { type: "visit", hero: h.id });
  if (got) note(s, player, `${h.name} goes back through the way it came: a guard watches this side`);
  return got || undefined;
}

/**
 * Back through the teleport the hero stands on (a step off it and onto it again), when the other side is the safer:
 * no route goes on from the tile a hero stands on (movement.ts: the start's teleport isn't followed), so the way back
 * is never a target. Golems Aplenty seed 2 day 29, 2026-11-07: Blue's main army came up a Subterranean Gate beside
 * Tan's main of 97,000, found nothing worth the walk, couldn't step off, stood, and was gone in the morning.
 */
export function backThrough(s: AdventureState, w: World, player: number, h: Hero, paths: Map<number, PathNode>): boolean {
  const here = tileOf(w, h);
  const exit = w.teleportTo[here] - 1;
  if (exit < 0 || w.heroAt[exit] || w.guardedBy[exit]) return false;
  const d = dangerOf(s, w, player);
  let off = -1;
  let cost = Infinity;
  // (A guard's tile does when the hero beats the guard for less than half its army, the whole of it at stake where it
  // stands: the exit's pocket here had an object's tile and two the Lizardmen guarded, 2,400 of 21,800, nothing else.)
  const cheap = (i: number) => {
    const g = w.guardedBy[i] ? s.objects[w.guardedBy[i] - 1] : undefined;
    if (!g) return true;
    if (g.type !== Obj.MONSTER) return false;
    const out = againstMonster(s, w, h, g);
    return out.win && out.lost <= 0.5 * armyGold(w, h.army);
  };
  for (const [i, node] of paths) {
    if (node.prev !== here || node.passOnly || node.cost >= cost || node.cost * 2 > h.movement) continue;
    // (Not an object's tile: visited from beside it, the hero doesn't move.)
    if (w.teleportTo[i] || w.visitBy[i] || w.heroAt[i] || !cheap(i)) continue;
    [off, cost] = [i, node.cost];
  }
  if (off < 0) {
    if (env("FR_DEBUG")) note(s, player, `  ${h.name}: no step off ${here} to come back through (${[...paths].filter(([, n]) => n.prev === here).map(([i]) => `${i}${w.teleportTo[i] ? "t" : ""}${w.heroAt[i] ? "h" : ""}${w.guardedBy[i] ? "g" : ""}`).join(" ")})`);
    return false;
  }
  // (The other side is the safer when the least dangerous tile it can still reach there beats this one: the rival
  // follows through the gate, but the way on from it is open.)
  const there: Hero = { ...h, x: exit % w.size, y: Math.floor(exit / w.size) % w.size, z: Math.floor(exit / (w.size * w.size)), movement: h.movement - 2 * cost };
  const hunter = d.by.get(here);
  const mine = power(w, h) * BRAVE;
  // The best tile either side offers: out of tomorrow's reach, the day after's, then as far from the hunter as it gets.
  const key = (from: Hero, ps: Map<number, PathNode>) => {
    let k = [Infinity, Infinity, Infinity];
    for (const [i, node] of ps) {
      if (node.cost > from.movement || w.heroAt[i] || w.guardedBy[i] || w.visitable(s, i)) continue;
      const t = d.one.get(i) ?? 0;
      const t2 = d.two.get(i) ?? 0;
      const c = [t <= mine ? 0 : t, t2 <= mine ? 0 : t2, hunter ? -Math.hypot((i % w.size) - hunter.x, (Math.floor(i / w.size) % w.size) - hunter.y) - (Math.floor(i / (w.size * w.size)) !== hunter.z ? 1 : 0) : 0];
      if (c[0] < k[0] || (c[0] === k[0] && (c[1] < k[1] || (c[1] === k[1] && c[2] < k[2])))) k = c;
    }
    return k;
  };
  const [a, b] = [key(h, paths), key(there, findPaths(w, s, there))];
  if (!(b[0] < a[0] || (b[0] === a[0] && (b[1] < a[1] || (b[1] === a[1] && b[2] < a[2]))))) {
    if (env("FR_DEBUG")) note(s, player, `  ${h.name}: the other side of ${here} no safer (${b.map(Math.round).join("/")} against ${a.map(Math.round).join("/")})`);
    return false;
  }
  note(s, player, `${h.name} goes back through the way it came: a stronger rival this side (${b.map(Math.round).join("/")} against ${a.map(Math.round).join("/")})`);
  if (!act(s, w, player, { type: "move", hero: h.id, to: off }) || tileOf(w, h) !== off) {
    if (env("FR_DEBUG")) note(s, player, `  no step to ${off} (cost ${cost}, visit ${w.visitBy[off]}, from ${here}, movement ${h.movement})`);
    return false;
  }
  w.refresh(s);
  const back = !!act(s, w, player, { type: "move", hero: h.id, to: here });
  if (!back && env("FR_DEBUG")) note(s, player, `  no step back onto ${here} from ${off} (movement ${h.movement}, hero there ${w.heroAt[here]}, at the exit ${w.heroAt[exit]})`);
  return back;
}

/** A monolith's, exit's or gate's tile at the day's end: a step off it, so the way stays open for everyone (heroes.ts). */
export const onWay = (s: AdventureState, w: World, i: number) => !!w.teleportTo[i] || [43, 44, 45, 103].includes(w.visitable(s, i)?.type ?? -1);
export function clearWay(s: AdventureState, w: World, player: number, h: Hero) {
  // (Race for Ardintinny seed 1, 2026-11-07: Orange's scout came through a one-way monolith beside its main hero, met it
  // and stood on the exit for weeks with movement left; the monolith carried nobody else.)
  if (h.removed || h.garrison !== undefined || !h.movement || !onWay(s, w, tileOf(w, h))) return;
  stepOff(s, w, player, h, findPaths(w, s, h));
}

export function shelter(s: AdventureState, w: World, player: number, h: Hero, depth = 0) {
  if (h.removed || h.garrison !== undefined || !h.movement) return;
  const d = dangerOf(s, w, player);
  const threat = d.one.get(tileOf(w, h)) ?? 0;
  if (threat <= power(w, h) * BRAVE) return;
  if (!depth && w.teleportTo[tileOf(w, h)] && backThrough(s, w, player, h, findPaths(w, s, h))) return shelter(s, w, player, h, 1);
  // (In a town of ours that holds with it, behind the walls: it stays. Strategy case vs-human-stand-behind-walls,
  // 2026-11-04: the main hero held its town for a day, then fled out of it into the open, the town fell.)
  const here = w.visitBy[tileOf(w, h)] ? s.objects[w.visitBy[tileOf(w, h)] - 1] : undefined;
  if (here?.town && here.owner === player && stands(s, w, here, h, threat, d.by.get(tileOf(w, h)))) return;
  const paths = findPaths(w, s, h);
  let best = -1;
  let cost = Infinity;
  for (const o of s.objects) {
    if (!o.town || o.removed || o.owner !== player) continue;
    const gate = visitTile(w, o);
    const node = paths.get(gate);
    if (!node || node.cost > h.movement || node.cost >= cost || w.heroAt[gate]) continue;
    // Evaluate whether the town holds against the threat at the town's own gate, not at the hero's current tile.
    const gateThreat = d.one.get(gate) ?? 0;
    if (gateThreat > 0 && !stands(s, w, o, h, gateThreat, d.by.get(gate))) continue;
    [best, cost] = [gate, node.cost];
  }
  if (best >= 0) {
    note(s, player, `${h.name} shelters in a town from a stronger rival`);
    act(s, w, player, { type: "move", hero: h.id, to: best });
    return;
  }
  // No town in reach: out of the rival's reach, if it can (the tile nearest home), else the least dangerous one (seed 4
  // of the small 1v1 maps: the main hero stood where it was, was caught on day 9 and gave up its army).
  if (!FLEE) return;
  const mine = power(w, h) * BRAVE;
  const home = s.objects.find((o) => o.town && !o.removed && o.owner === player);
  const hx = home ? home.x : h.x;
  const hy = home ? home.y : h.y;
  const hz = home ? home.z : h.z;
  let to = -1;
  let key = [Infinity, Infinity, Infinity];
  const hunter = d.by.get(tileOf(w, h));
  const A = w.size * w.size;
  for (const [i, node] of paths) {
    if (node.cost > h.movement || node.passOnly || w.heroAt[i] || w.guardedBy[i] || w.visitable(s, i)) continue;
    const t = d.one.get(i) ?? 0;
    const t2 = d.two.get(i) ?? 0;
    const x = i % w.size;
    const y = Math.floor(i / w.size) % w.size;
    const z = Math.floor(i / A);
    const safe = t <= mine;
    const homeDist = Math.hypot(x - hx, y - hy) + (z === hz ? 0 : 100);
    const huntDist = hunter ? Math.hypot(x - hunter.x, y - hunter.y) + (z === hunter.z ? 0 : 100) : 0;
    const k = [safe ? 0 : t, t2 <= mine ? 0 : t2, safe || !hunter ? homeDist : -huntDist];
    if (k[0] < key[0] || (k[0] === key[0] && (k[1] < key[1] || (k[1] === key[1] && k[2] < key[2])))) [to, key] = [i, k];
  }
  if (to >= 0 && to !== tileOf(w, h) && (key[0] < (d.one.get(tileOf(w, h)) ?? 0) || (hunter && key[2] < -Math.hypot(h.x - hunter.x, h.y - hunter.y)))) {
    note(s, player, `${h.name} flees a stronger rival`);
    act(s, w, player, { type: "move", hero: h.id, to });
  }
}
