// What the New AI remembers between calls lives with its game (the World), never in the module: one process plays
// many games (multiplayer rooms on the server, a simulation's games one after another), and a cache keyed by hero ids
// or days alone carried one game's battles and maps into the next (architecture audit, 2026-11-04).
import type { World } from "../world.ts";

const games = new WeakMap<object, Map<string, unknown>>();

/** This game's `name` store, made on first use. */
export function perGame<T>(w: World, name: string, make: () => T): T {
  // (The AI plays on a world made for its view each turn, aiView.ts, a copy that keeps `game`.)
  const game = w.game;
  let m = games.get(game);
  if (!m) games.set(game, (m = new Map()));
  if (!m.has(name)) m.set(name, make());
  return m.get(name) as T;
}
