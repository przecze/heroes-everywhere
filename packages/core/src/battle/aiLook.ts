// The battle AI's look ahead: the greedy choice (ai.ts chooseAction) against a few others (defend, wait, stepping out of
// the enemy's reach), each played on a copy of the battle until this stack's next turn, every stack choosing greedily
// meanwhile; the one that leaves our side best off (hit points by worth, ours less theirs) is taken. Greedy alone walked
// a Tower army into 40 Gold and 20 Diamond Golems and lost 191 of 220 Master Gremlins where the owner, by hand, lost 27
// Gargoyles: his slow stacks defended, his fast ones struck and drew off, his shooters shot (Sands of Blood, day 20).
// Off by default (BATTLE_LOOK=1 on, real battles only): it helps the solo benches but ai:growth's end army fell 47.7k -> 38.4k,
// not yet understood (docs/agents/handover-ai-stage1.md). The adventure AI's fight estimates stay greedy (plainly(), fight.ts:
// ten times the cost there; FR_LOOKEST=1 looks there too).
import { hexDistance } from "./hex.ts";
import { type BattleAction, alive, applyAction, controlSide, speedOf, stats } from "./rules.ts";
import { activeUnit, reachable, unitHexes } from "./reach.ts";
import { totalHp } from "./damage.ts";
import { type BattleState, type Side, trialCopy } from "./state.ts";

const g = globalThis as { process?: { env?: Record<string, string | undefined> } };
export const LOOK = g.process?.env?.BATTLE_LOOK === "1";
/** The most actions a look plays out (a round of a full battle is 14 stacks and the heroes' spells). */
const STEPS = Number(g.process?.env?.BATTLE_LOOK_STEPS ?? 24);
const GATE = g.process?.env?.BATTLE_LOOK_GATE !== "0";
let looking = false;

/** Whether a fight estimate is being played (plainly): the cheap forms of the battle AI's own look aheads. */
export const estimating = (): boolean => looking;

/** Runs `f` with the greedy choices only (the adventure AI's many fight estimates: the look would cost them ten times). */
export function plainly<T>(f: () => T): T {
  if (looking) return f();
  looking = true;
  try {
    return f();
  } finally {
    looking = false;
  }
}

/** Our side's standing: hit points left by worth, ours less theirs. */
function material(s: BattleState, side: Side): number {
  let v = 0;
  for (const u of s.units) {
    if (!alive(u) || u.machine) continue;
    const st = stats(s, u);
    v += (controlSide(u) === side ? 1 : -1) * (totalHp(s, u) / Math.max(1, st.hp)) * st.aiValue;
  }
  return v;
}

/**
 * The greedy choice or a better one by playing on. `greedy` picks a stack's action alone; `step` plays the next
 * stack's turn (the runner's aiStep) and returns false when nobody AI-controlled is up.
 */
export function lookAhead(s: BattleState, greedy: (s: BattleState) => BattleAction, step: (s: BattleState) => boolean, anySide = false): BattleAction {
  const first = greedy(s);
  const u = activeUnit(s);
  if (looking || !u || u.machine) return first;
  const side = controlSide(u) as Side;
  // (A hero's army only: neutral guards keep the plain AI, as the game's own monsters fight.)
  if (!s.sides[side].hero && !anySide) return first;
  const enemies = s.units.filter((e) => alive(e) && controlSide(e) !== side && !e.machine);
  if (!enemies.length) return first;
  // Only near contact: an enemy that can close with this stack before its next turn, or it with them (the look costs
  // some 40 greedy choices; far apart, greedy marching is all there is).
  const mine = unitHexes(s, u);
  const gap = (e: (typeof enemies)[0]) => Math.min(...unitHexes(s, e).flatMap((x) => mine.map((h) => hexDistance(h, x))));
  if (GATE && !enemies.some((e) => gap(e) <= speedOf(s, e) + speedOf(s, u) + 2)) return first;
  const options: BattleAction[] = [first, { type: "defend", unit: u.id }];
  if (!u.waited) options.push({ type: "wait", unit: u.id });
  // Out of reach: the hex furthest from the nearest enemy, of those it reaches.
  const far = (h: number) => Math.min(...enemies.flatMap((e) => unitHexes(s, e).map((x) => hexDistance(h, x))));
  let away = -1;
  for (const h of reachable(s, u).keys()) if (h !== u.pos && (away < 0 || far(h) > far(away))) away = h;
  if (away >= 0 && far(away) > far(u.pos)) options.push({ type: "move", unit: u.id, to: away });
  const seen = new Set<string>();
  let best = first;
  let bestScore = -Infinity;
  looking = true;
  try {
    for (const a of options) {
      const key = JSON.stringify(a);
      if (seen.has(key)) continue;
      seen.add(key);
      const t = trialCopy(s);
      try {
        applyAction(t, a);
      } catch {
        continue;
      }
      for (let n = 0; n < STEPS && t.winner === null; n++) {
        const next = activeUnit(t);
        if (!next || next.id === u.id) break;
        if (!step(t)) break;
      }
      const score = material(t, side);
      if (score > bestScore + 1e-6) [best, bestScore] = [a, score];
    }
  } finally {
    looking = false;
  }
  return best;
}
