// Teams: who is whose ally. A leaf (types only), so the rules, the armies and the towns can all ask it.
import type { AdventureState } from "./types.ts";

/** The same player, or two on the same team: who may enter a town, use a shipyard, be given troops. */
export function friendly(s: AdventureState, a: number, b: number): boolean {
  return a === b || allied(s, a, b);
}

/** Two different players on the same team. */
export function allied(s: AdventureState, a: number, b: number): boolean {
  const ta = s.players[a]?.team;
  return a !== b && ta !== undefined && ta === s.players[b]?.team;
}

/** What a guest in an ally's town is told who reaches for what is the owner's alone. */
export const ALLYS_TOWN = "This is your ally's town: only its owner builds, recruits and hires here.";
