// How a battle stands to end, read off the armies without playing it: Lanchester's square law in worth. Each side's
// stacks are worth their hit points at their value; each kills enemy worth per round at its best blow (a shot while it
// has shots, a melee blow otherwise; expected damage, no dice). With a = their worth killed per our worth per round
// and b the same for them, we win when a·A² > b·B², keeping √(A² − (b/a)·B²) of our worth. The battle AI's search
// reads its short playouts' ends with it (aiSearch.ts) instead of playing every option to the battle's end: the deep
// greedy playouts were slow and took the greedy choice's habits as the future.
import { alive, canShoot, controlSide, stats } from "./rules.ts";
import { disabled, expectedDamage, totalHp } from "./damage.ts";
import type { BattleState, Side, Unit } from "./state.ts";

/** A stack's worth by the creatures in it: a wounded creature is whole again after the battle; only the killed are lost
 * (2026-11-21: "loses are actual units killed and not resurrected ... damage doesn't matter"). */
const worth = (s: BattleState, u: Unit) => Math.max(0, u.count) * stats(s, u).aiValue;

/** The enemy worth `u` kills in a round at its best blow (the blow's damage capped at the stack it lands on). */
function killRate(s: BattleState, u: Unit, foes: Unit[]): number {
  if (disabled(u)) return 0;
  const ranged = canShoot(s, u);
  let best = 0;
  for (const e of foes) {
    const { min, max } = expectedDamage(s, u, e, ranged, 0);
    const hp = totalHp(s, e);
    if (hp <= 0) continue;
    best = Math.max(best, (Math.min((min + max) / 2, hp) / stats(s, e).hp) * stats(s, e).aiValue);
  }
  return best;
}

/** Our worth less theirs at the battle's end as the square law has it (the battle over: what stands). */
export function outlook(s: BattleState, side: Side): number {
  const of = (x: number) => s.units.filter((u) => alive(u) && !u.machine && controlSide(u) === x);
  const ours = of(side);
  const theirs = of(1 - side);
  const A = ours.reduce((a, u) => a + worth(s, u), 0);
  const B = theirs.reduce((a, u) => a + worth(s, u), 0);
  if (s.winner !== null || !A || !B) return A - B;
  const ra = ours.reduce((a, u) => a + killRate(s, u, theirs), 0);
  const rb = theirs.reduce((a, u) => a + killRate(s, u, ours), 0);
  const a = ra / A;
  const b = rb / B;
  if (a <= 0 && b <= 0) return A - B;
  if (a * A * A >= b * B * B) return Math.sqrt(Math.max(0, A * A - (b / Math.max(a, 1e-9)) * B * B));
  return -Math.sqrt(Math.max(0, B * B - (a / Math.max(b, 1e-9)) * A * A));
}
