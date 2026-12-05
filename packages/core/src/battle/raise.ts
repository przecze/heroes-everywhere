// What a raising cast would bring back, for the status line before the click (2026-11-18T12-09-12:
// "Resurrection should say on the bar how many units it raises (and HP) out of how many killed so far"; The owner,
// 2026-11-21: the resurrection previews go with the battle cluster). Played on a copy of the battle by the rules
// themselves, so the preview and the cast can never disagree (one source of truth, the owner 2026-11-01): Resurrection,
// Animate Dead and Sacrifice from the hero's book, the Archangels' resurrection, the Pit Lords' Raise Demons.
import { totalHp } from "./damage.ts";
import { type BattleAction, applyAction } from "./rules.ts";
import { type BattleState, copyBattle } from "./state.ts";

export interface RaiseForecast {
  /** The stack that rises (its id; its creature as it will be: Demons from a Pit Lord's corpse). */
  unit: number;
  creature: number;
  /** Creatures back on their feet. */
  raised: number;
  /** Health given back (a fallen stack: the whole of what rises). */
  hp: number;
  /** How many of that stack had fallen so far. */
  fallen: number;
}

/** The stack `action` (a hero's cast or a creature's) would raise, or null: nothing rises, or the rules refuse it. */
export function raiseForecast(s: BattleState, action: BattleAction): RaiseForecast | null {
  if (action.type !== "cast" && action.type !== "creatureCast") return null;
  const t = copyBattle(s);
  try {
    applyAction(t, action);
  } catch {
    return null;
  }
  let best: RaiseForecast | null = null;
  for (const before of s.units) {
    const after = t.units[before.id];
    if (!after || after.count <= 0) continue;
    const changed = after.creature !== before.creature;
    const raised = changed ? after.count : after.count - before.count;
    if (raised <= 0) continue;
    const hp = totalHp(t, after) - (changed ? 0 : totalHp(s, before));
    const fallen = changed ? before.initialCount : before.initialCount - before.count;
    if (!best || hp > best.hp) best = { unit: before.id, creature: after.creature, raised, hp, fallen };
  }
  return best;
}
