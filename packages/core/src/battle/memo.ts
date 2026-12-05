// Answers about one battle state that stays as it is, worked out once: the battle AI asks the same questions many times
// over while it weighs a choice (a stack's damage against another, the hexes a stack reaches), most of the search's
// time (2026-11-21 profile: chooseAction 74% of the guards' search, expectedDamage and reachable half of that). Only
// inside `still(s, f)`, a stretch in which nothing changes `s` (the greedy choice, a standing's count: their trials
// are played on copies). Any other state, or the same one outside the stretch, is worked out afresh. Pure speed: every
// choice is the same as without it.
import type { BattleState } from "./state.ts";

interface Scope {
  s: BattleState;
  damage: Map<number, { min: number; max: number }>;
  reach: Map<number, Map<number, { dist: number; prev: number }>>;
}
let scope: Scope | null = null;

/** Runs `f`, in which `s` is not changed, with its answers kept. */
export function still<T>(s: BattleState, f: () => T): T {
  if (scope?.s === s) return f();
  const prev = scope;
  scope = { s, damage: new Map(), reach: new Map() };
  try {
    return f();
  } finally {
    scope = prev;
  }
}

/** The kept answers for `s`, while it is held still. */
export const kept = (s: BattleState): Scope | null => (scope !== null && scope.s === s ? scope : null);
