// Games are never lost on the server. The timelines (timelineApi.ts) are how people play, and the AI's
// work starts from them (docs/human-plays.md), so:
//   - a finished game is copied, point by point, into the human-games archive as its points arrive
//     (saves/human-games/<player>/<game>/), and nothing here ever removes it from there;
//   - a game taken off a player's list (DELETE from a device, or a prune by hand) is moved into
//     saves/removed-games/<player>/<game>/, never deleted;
//   - a prune (pruneGames, tools/saves/prune.ts) refuses finished games and games past a day limit.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync } from "node:fs";
import { resolve } from "node:path";
import { savesDir } from "./paths.ts";

/** Whose timelines a folder holds: the owner ("" sub), a player or a preview. */
const player = (sub: string) => sub || "owner";
/** Finished games, kept for good. */
export const humanGamesDir = (sub = "") => resolve(savesDir(), "human-games", player(sub));
/** Games taken off a list: out of sight, still on disk. */
export const removedGamesDir = (sub = "") => resolve(savesDir(), "removed-games", player(sub));

interface Entry {
  over?: boolean;
  day?: number;
  updatedAt?: number;
}
const entryOf = (dir: string): Entry | null => {
  try {
    return (JSON.parse(readFileSync(resolve(dir, "index.json"), "utf8")) as { game?: Entry }).game ?? null;
  } catch {
    return null;
  }
};
export const isFinished = (dir: string) => !!entryOf(dir)?.over;

/**
 * A finished game's folder copied into the human-games archive. Files already there are left as they are
 * (a point never changes once made); the index is refreshed so new points are listed.
 */
export function keepFinished(dir: string, game: string, sub = ""): boolean {
  if (!isFinished(dir)) return false;
  const to = resolve(humanGamesDir(sub), game);
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(dir)) {
    if (name.endsWith(".tmp")) continue;
    const target = resolve(to, name);
    if (name === "index.json" || !existsSync(target)) cpSync(resolve(dir, name), target);
  }
  return true;
}

/** Every finished game in a timeline folder into the archive, once per folder a run (games finished before the archive existed). */
const swept = new Set<string>();
export function keepAllFinished(root: string, sub = "") {
  if (swept.has(root) || !existsSync(root)) return;
  swept.add(root);
  for (const game of readdirSync(root)) if (!game.startsWith(".")) keepFinished(resolve(root, game), game, sub);
}

/** Every player's finished games into the archive (the owner's, each player's, each preview's), once a run. */
let sweptAll = false;
export function sweepAllFinished() {
  if (sweptAll) return;
  sweptAll = true;
  const saves = savesDir();
  if (!existsSync(saves)) return;
  keepAllFinished(resolve(saves, "timeline"));
  for (const sub of readdirSync(saves)) if (/^(tester|preview)-/.test(sub)) keepAllFinished(resolve(saves, sub, "timeline"), sub);
}

/** A game's folder moved out of the list into removed-games (a finished game also into human-games first). */
export function archiveGame(dir: string, game: string, sub = ""): string | null {
  if (!existsSync(dir)) return null;
  keepFinished(dir, game, sub);
  const base = removedGamesDir(sub);
  mkdirSync(base, { recursive: true });
  // The same game removed again (played on after being removed): both copies kept.
  let to = resolve(base, game);
  if (existsSync(to)) to = resolve(base, `${game}@${Date.now().toString(36)}`);
  renameSync(dir, to);
  return to;
}

export interface PruneOptions {
  /** Only games that never got past this day may go. */
  maxDay: number;
  /** Only games not played for this long (ms). Default a day. */
  idleMs?: number;
  /** Only list what would go. */
  dryRun?: boolean;
  now?: number;
}
export interface PruneResult {
  removed: string[];
  /** Kept, and why. */
  kept: { game: string; why: string }[];
}

/**
 * Short, abandoned games taken off a player's list (timeline folder `root`): moved to removed-games, their
 * names returned for the list's .deleted.json. Finished games are never taken, whatever their length.
 */
export function pruneGames(root: string, sub: string, opts: PruneOptions): PruneResult {
  const out: PruneResult = { removed: [], kept: [] };
  if (!existsSync(root)) return out;
  const now = opts.now ?? Date.now();
  const idle = opts.idleMs ?? 24 * 3600_000;
  for (const game of readdirSync(root).sort()) {
    if (game.startsWith(".")) continue;
    const dir = resolve(root, game);
    const e = entryOf(dir);
    if (!e) continue;
    if (e.over) {
      keepFinished(dir, game, sub);
      out.kept.push({ game, why: "finished" });
    } else if ((e.day ?? 0) > opts.maxDay) out.kept.push({ game, why: `day ${e.day}` });
    else if (now - (e.updatedAt ?? 0) < idle) out.kept.push({ game, why: "played lately" });
    else {
      if (!opts.dryRun) archiveGame(dir, game, sub);
      out.removed.push(game);
    }
  }
  return out;
}
