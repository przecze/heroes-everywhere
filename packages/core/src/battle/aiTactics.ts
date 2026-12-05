// The computer's Tactics phase: which setup its troops take before the battle begins (rules.ts startBattle).
import { HEX_COUNT, hexCol, hexDistance, hexRow } from "./hex.ts";
import { advance, alive, canShoot, speedOf, stats, tacticsSpot } from "./rules.ts";
import { unitHexes } from "./reach.ts";
import { hasAbility } from "../creatures.ts";
import { LOG } from "./texts.ts";
import { setupScore } from "./aiSearch.ts";
import { estimating } from "./aiLook.ts";
import { type BattleState, type Side, copyBattle, trialCopy } from "./state.ts";

/**
 * The computer's Tactics: its foot soldiers stepped as far forward as the columns allow, so they
 * reach the enemy a turn sooner (the shooters stay back, the fliers need no help); each in its own
 * row or the nearest free one, the front-most first.
 */
export function arrangeByComputer(s: BattleState, side: Side, cols: number) {
  s.tactics = { side, cols };
  // (Each setup is played out from the battle's first turn, the enemy both coming and holding, the worse counting
  // (aiSearch.ts setupScore); the best is taken. The owner, 2026-11-21: "is ai using tactics phase smart ... if not please fix":
  // until then only "forward" was ever taken. BA_SETUP=0: forward always.)
  // (In a fight estimate (aiLook.ts plainly: the adventure AI's many playouts) forward only: each battle begun there
  // played three setups out first, a third of a late computer turn. The owner's Strife in the Woods game, day 41, 2026-11-21:
  // the three computers' turns 19.7 s on one core against 12.7 s the day before, over a minute on his phone.)
  const setups = SETUP && !estimating() ? [forwardSetup(s, side), forwardSetup(s, side, true), guardSetup(s, side), new Map(s.units.map((u) => [u.id, u.pos]))] : [forwardSetup(s, side)];
  let best = setups[0];
  if (setups.length > 1) {
    let bestScore = -Infinity;
    const seen = new Set<string>();
    for (const at of setups) {
      const key = [...at.values()].join(",");
      if (seen.has(key)) continue;
      seen.add(key);
      const t = trialCopy(s);
      t.tactics = undefined;
      for (const u of t.units) u.pos = at.get(u.id) ?? u.pos;
      advance(t, []);
      const score = setupScore(t, side);
      if (score > bestScore + 1e-6) [best, bestScore] = [at, score];
    }
  }
  for (const u of s.units) {
    const to = best.get(u.id);
    if (to === undefined || to === u.pos) continue;
    u.tacticsFrom = u.pos;
    u.pos = to;
  }
  s.tactics = undefined;
  s.log.push(LOG.ours("tactics", [s.sides[side].hero?.name ?? LOG.ours("theHero")]));
}
const SETUP = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.BA_SETUP !== "0";

/**
 * Forward: the foot soldiers stepped as far forward as the columns allow, so they reach the enemy a turn sooner (the
 * shooters stay back, the fliers need no help); each in its own row or the nearest free one, the front-most first.
 * `strike`: fliers too, and into the enemy's first reach: the fast stacks reach the enemy on their first move (the owner,
 * 2026-11-21: "putting your fast unit to the front so they can actually reach your enemies in one jump").
 */
function forwardSetup(s0: BattleState, side: Side, strike = false): Map<number, number> {
  const s = copyBattle(s0);
  const front = (h: number) => (side === 0 ? hexCol(h) : 16 - hexCol(h));
  const walkers = s.units.filter((u) => u.side === side && alive(u) && !u.machine && !canShoot(s, u) && (strike || !hasAbility(stats(s, u), "FLYING")));
  for (const u of walkers.sort((a, b) => front(b.pos) - front(a.pos))) {
    let best = u.pos;
    // (Not into the reach of their foot soldiers' first move: whoever steps in first is struck first.)
    const struck = (h: number) => s.units.some((e) => e.side !== side && alive(e) && !e.machine && !canShoot(s, e) && unitHexes(s, e).some((x) => unitHexes(s, u, h).some((m) => hexDistance(x, m) <= speedOf(s, e) + 1)));
    for (let h = 0; h < HEX_COUNT; h++) {
      if (!tacticsSpot(s, u, h) || (!strike && struck(h))) continue;
      const better = front(h) > front(best) || (front(h) === front(best) && Math.abs(hexRow(h) - hexRow(u.pos)) < Math.abs(hexRow(best) - hexRow(u.pos)));
      if (better && Math.abs(hexRow(h) - hexRow(u.pos)) <= 2) best = h;
    }
    u.pos = best;
  }
  return new Map(s.units.map((u) => [u.id, u.pos]));
}

/** Guarding: by each of the side's shooters (the most worth first) a foot soldier, on the free hex beside it toward the enemy. */
function guardSetup(s0: BattleState, side: Side): Map<number, number> {
  const s = copyBattle(s0);
  const front = (h: number) => (side === 0 ? hexCol(h) : 16 - hexCol(h));
  const mine = s.units.filter((u) => u.side === side && alive(u) && !u.machine);
  const shooters = mine.filter((u) => canShoot(s, u)).sort((a, b) => b.count * stats(s, b).aiValue - a.count * stats(s, a).aiValue);
  const walkers = mine.filter((u) => !canShoot(s, u)).sort((a, b) => b.count * stats(s, b).aiValue - a.count * stats(s, a).aiValue);
  for (const f of shooters) {
    const w = walkers.shift();
    if (!w) break;
    let to = -1;
    for (let h = 0; h < HEX_COUNT; h++) if (tacticsSpot(s, w, h) && unitHexes(s, w, h).some((x) => unitHexes(s, f).some((y) => hexDistance(x, y) === 1)) && (to < 0 || front(h) > front(to))) to = h;
    if (to >= 0) w.pos = to;
  }
  return new Map(s.units.map((u) => [u.id, u.pos]));
}

