// Where stacks stand and may go on the battlefield: their hexes (wide ones two), what may stand
// where, the hexes a stack reaches this turn and the way there, who stands next to whom.
import { gatePasses, inMoat, moatHolds } from "./siege.ts";
import { kept } from "./memo.ts";
import { hasAbility } from "../creatures.ts";
import { HEX_COUNT, hexCol, hexDistance, hexRow, isPlayable, neighbourList } from "./hex.ts";
import { type BattleState, type Side, type Unit } from "./state.ts";

import { alive, controlSide, effectOf, speedOf, stats } from "./units.ts";
import { SPELL } from "../spells.ts";

/** Hazards at a hex. */
export const hazardsAt = (s: BattleState, hex: number) => (s.hazards ?? []).filter((z) => z.hexes.includes(hex));
export const isWide = (s: BattleState, u: Unit) => hasAbility(stats(s, u), "DOUBLE_WIDE");
/** Battlefields where burrowers can't dig and walk instead: a boat, an airship (both "ship"), Magic Clouds
 *  (heroes.thelazy.net Sandworm, Burrowing). */
const NO_BURROWING = new Set(["ship", "ship_to_ship", "magic_clouds"]);
export const canFly = (s: BattleState, u: Unit) => {
  const c = stats(s, u);
  return hasAbility(c, "FLYING") && !(hasAbility(c, "BURROWING") && NO_BURROWING.has(s.field));
};

/** The second hex of a wide unit standing with its head on `head`: behind it, facing the enemy. */
export function tailOf(side: Side, head: number): number {
  return side === 0 ? head - 1 : head + 1;
}

export function unitHexes(s: BattleState, u: Unit, head = u.pos): number[] {
  return isWide(s, u) ? [head, tailOf(u.side, head)] : [head];
}

export function unitAt(s: BattleState, hex: number): Unit | undefined {
  // (No lists made: asked for hex by hex in every search.)
  for (const u of s.units) if (alive(u) && (u.pos === hex || (isWide(s, u) && tailOf(u.side, u.pos) === hex))) return u;
  return undefined;
}

export function activeUnit(s: BattleState): Unit | undefined {
  return s.active === null ? undefined : s.units[s.active];
}

/** Are these hexes free for `u` (ignoring itself), on the field and in one row? */
export function canOccupy(s: BattleState, u: Unit, hexes: number[]): boolean {
  const row = hexRow(hexes[0]);
  return hexes.every((h) => {
    if (h < 0 || h >= HEX_COUNT) return false;
    if (!isPlayable(hexCol(h), hexRow(h))) return false;
    if (s.blocked.includes(h)) return false;
    if (!gatePasses(s, u.side, h)) return false;
    if (s.hazards?.some((z) => z.kind === "forceField" && z.hexes.includes(h))) return false;
    // A tail that wrapped onto another row is not adjacent.
    if (hexRow(h) !== row) return false;
    const other = unitAt(s, h);
    return !other || other.id === u.id;
  });
}

/**
 * The hexes `u` may stand on, as a table for a whole search (what canOccupy asks hex by hex: on the field, not blocked,
 * past the gate, no force field, nobody else there). One pass over the field instead of one per step: the battle AI
 * and the adventure AI's played-out fights ask for every stack's reach many times a turn.
 */
function freeFor(s: BattleState, u: Unit): Uint8Array {
  const free = new Uint8Array(HEX_COUNT);
  const field = (s.hazards ?? []).some((z) => z.kind === "forceField") ? new Set((s.hazards ?? []).filter((z) => z.kind === "forceField").flatMap((z) => z.hexes)) : undefined;
  for (let h = 0; h < HEX_COUNT; h++) free[h] = isPlayable(hexCol(h), hexRow(h)) && !field?.has(h) && gatePasses(s, u.side, h) ? 1 : 0;
  for (const h of s.blocked) if (h >= 0 && h < HEX_COUNT) free[h] = 0;
  for (const o of s.units) if (o.id !== u.id && alive(o)) for (const h of unitHexes(s, o)) if (h >= 0 && h < HEX_COUNT) free[h] = 0;
  return free;
}
const fits = (free: Uint8Array, hexes: number[]) => {
  const row = hexRow(hexes[0]);
  return hexes.every((h) => h >= 0 && h < HEX_COUNT && free[h] === 1 && hexRow(h) === row);
};

/** Can `u` stand with its head on `head`, ignoring itself? */
export function canStand(s: BattleState, u: Unit, head: number): boolean {
  return canOccupy(s, u, unitHexes(s, u, head));
}

/**
 * Does the unit fly back to `start` after striking from `from`? Harpies do, when the hex is still
 * theirs to stand on (HotA's alternate action, "stay", keeps them where they struck from).
 */
export function fliesBack(s: BattleState, u: Unit, from: number, start = u.pos): boolean {
  return from !== start && hasAbility(stats(s, u), "RETURN_AFTER_STRIKE") && canStand(s, u, start);
}

/**
 * Head hexes reachable this turn, with the step count and the previous hex
 * for path reconstruction. Flyers ignore what's in between.
 *
 * Wide units can turn around for free, so they're searched as (front hex,
 * facing) pairs; positions are reported in the unit's normal facing (the
 * same two hexes), which is how the state stores them.
 */
export function reachable(s: BattleState, u: Unit, steps?: number): Map<number, { dist: number; prev: number }> {
  const memo = steps === undefined ? kept(s) : null;
  if (!memo) return reachableNow(s, u, steps);
  let out = memo.reach.get(u.id);
  if (!out) memo.reach.set(u.id, (out = reachableNow(s, u)));
  return new Map(out);
}
function reachableNow(s: BattleState, u: Unit, steps?: number): Map<number, { dist: number; prev: number }> {
  // (`steps`: as far as that, whatever the stack's speed: the tactics phase's walk to its new place.)
  const speed = u.machine || bound(s, u) ? 0 : (steps ?? speedOf(s, u));
  const out = new Map<number, { dist: number; prev: number }>();
  out.set(u.pos, { dist: 0, prev: -1 });
  if (!speed) return out;
  const free = freeFor(s, u);
  const wide = isWide(s, u);
  if (canFly(s, u)) {
    for (let h = 0; h < HEX_COUNT; h++) {
      const d = hexDistance(u.pos, h);
      if (d > 0 && d <= speed && fits(free, wide ? [h, tailOf(u.side, h)] : [h])) out.set(h, { dist: d, prev: u.pos });
    }
    return out;
  }
  if (wide) return reachableWide(s, u, speed, out, free);
  const sandy = (s.hazards ?? []).some((z) => z.kind === "quicksand");
  let frontier = [u.pos];
  for (let d = 1; d <= speed && frontier.length; d++) {
    const next: number[] = [];
    for (const h of frontier) {
      for (const n of neighbourList(h)) {
        if (out.has(n) || n < 0 || n >= HEX_COUNT || free[n] !== 1) continue;
        out.set(n, { dist: d, prev: h });
        // Anyone wading into the moat stops there (defenders too, heroes.thelazy.net Moat), as does anyone in the enemy's quicksand.
        const sand = sandy && hazardsAt(s, n).some((z) => z.kind === "quicksand" && (z.neutral || z.side !== u.side));
        if ((!inMoat(s, n) || !moatHolds(s, u)) && !sand) next.push(n);
      }
    }
    frontier = next;
  }
  return out;
}

function reachableWide(s: BattleState, u: Unit, speed: number, out: Map<number, { dist: number; prev: number }>, free: Uint8Array) {
  const sandy = (s.hazards ?? []).some((z) => z.kind === "quicksand");
  // (The hexes it stands on when its turn begins never stop it: a stack in the moat walks out of it, its tail still in
  // the water for the first step. VCMI's ReachabilityInfo knownAccessible; A player, 2026-11-19T18-40-19: two-hex
  // stacks couldn't leave the moat. And the moat holds the defenders only where moatHolds says, as for one-hex stacks.)
  const start = unitHexes(s, u);
  const holds = moatHolds(s, u);
  const stuck = (x: number) => !start.includes(x) && ((holds && inMoat(s, x)) || (sandy && hazardsAt(s, x).some((z) => z.kind === "quicksand" && (z.neutral || z.side !== u.side))));
  // facing 0 = tail on the left, 1 = tail on the right.
  const tail = (h: number, f: number) => (f === 0 ? h - 1 : h + 1);
  // Normal-facing head for the pair of hexes a node covers.
  const key = (h: number, f: number) => (u.side === 0 ? Math.max(h, tail(h, f)) : Math.min(h, tail(h, f)));
  // (A node is head * 2 + facing; the distances and the deque in typed arrays: this search runs for every wide
  // stack's every look at the field, many thousand times a simulated day.)
  const dist = new Int32Array(HEX_COUNT * 2).fill(0x7fffffff);
  const startF = u.side === 0 ? 0 : 1;
  // 0-1 BFS: turning around is free, a step costs one. A ring buffer: unshift is a step back of the head.
  const SIZE = 1 << 13;
  const MASK = SIZE - 1;
  const deque = new Int32Array(SIZE);
  let head = 0;
  let end = 0;
  deque[end++] = u.pos * 2 + startF;
  dist[u.pos * 2 + startF] = 0;
  const visit = (here: number, nh: number, nf: number, nd: number, cost: number) => {
    if (nd > speed || nh < 0 || nh >= HEX_COUNT || dist[nh * 2 + nf] <= nd) return;
    const t = tail(nh, nf);
    if (t < 0 || t >= HEX_COUNT || free[nh] !== 1 || free[t] !== 1 || hexRow(t) !== hexRow(nh)) return;
    dist[nh * 2 + nf] = nd;
    const k = key(nh, nf);
    const was = out.get(k);
    if (!was || was.dist > nd) out.set(k, { dist: nd, prev: k === here ? out.get(here)?.prev ?? -1 : here });
    if (cost === 0) deque[(head = (head - 1) & MASK)] = nh * 2 + nf;
    else deque[end++ & MASK] = nh * 2 + nf, (end &= MASK);
  };
  while (head !== (end & MASK)) {
    const n = deque[head];
    head = (head + 1) & MASK;
    const h = n >> 1;
    const f = n & 1;
    const d = dist[n];
    if (d > 0 && (stuck(h) || stuck(tail(h, f)))) continue;
    const here = key(h, f);
    visit(here, tail(h, f), 1 - f, d, 0);
    for (const nb of neighbourList(h)) visit(here, nb, f, d + 1, 1);
  }
  return out;
}

/**
 * Can `u` strike from `h` this turn? Not a walker from a moat hex it would wade into: the moat stops it there for the
 * round (VCMI's battleCanAttackFromHex: "if the movement ends in an obstacle, check if the obstacle allows attacking
 * from that position"; heroes.thelazy.net Moat: "forced to stop on the moat for the rest of the round"). A stack
 * already standing in it strikes from where it stands, and a flyer lands and strikes. (2026-11-17T13-46-13:
 * "a unit entering the moat shouldn't be able to attack in the same turn".) The enemy's quicksand, hidden from the
 * walker's side, stops the blow as it is walked into (rules.ts "attack").
 */
export function strikesFrom(s: BattleState, u: Unit, h: number): boolean {
  if (h === u.pos || !s.siege?.moat || canFly(s, u) || !moatHolds(s, u)) return true;
  const start = unitHexes(s, u);
  return !unitHexes(s, u, h).some((x) => inMoat(s, x) && !start.includes(x));
}

export function pathTo(reach: Map<number, { dist: number; prev: number }>, to: number): number[] {
  const path: number[] = [];
  for (let h = to; h !== -1; h = reach.get(h)!.prev) path.unshift(h);
  return path;
}

export function areAdjacent(s: BattleState, a: Unit, aHead: number, b: Unit): boolean {
  // (Hex by hex, no lists made: the battle AI asks it for every stand it weighs.)
  const a2 = isWide(s, a) ? tailOf(a.side, aHead) : null;
  const b2 = isWide(s, b) ? tailOf(b.side, b.pos) : null;
  const near = (h: number) => hexDistance(h, b.pos) === 1 || (b2 !== null && hexDistance(h, b2) === 1);
  return near(aHead) || (a2 !== null && near(a2));
}

/**
 * An enemy beside this stack that keeps it from shooting. Not a hypnotized stack: it blocks no shooters, while a
 * hypnotized shooter is still blocked by its old side (heroes.thelazy.net Hypnotize).
 */
export function enemyAdjacent(s: BattleState, u: Unit): boolean {
  return s.units.some((e) => alive(e) && controlSide(e) !== controlSide(u) && !e.machine && !effectOf(e, SPELL.HYPNOTIZE) && areAdjacent(s, u, u.pos, e));
}

/** Held by Dendroids: can't move while the one that bound it lives and stays next to it. */
export function bound(s: BattleState, u: Unit): boolean {
  const e = effectOf(u, SPELL.BIND);
  const by = e && s.units[e.value];
  return !!by && alive(by) && areAdjacent(s, u, u.pos, by);
}
