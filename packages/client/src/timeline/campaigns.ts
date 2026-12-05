// A campaign in the saved games: one entry per play through a campaign (2026-11-23: "one item per running campaign
// with timeline going back to previous campaign maps"), whatever number of scenarios it has gone through. Each scenario is
// a game of its own (its map, its seed: timeline/model.ts); here they are put together: the games of one run, and their
// points as one tree, each scenario's start hanging from the point where the scenario before was won. Going back to a
// point puts the campaign's progress back to how it stood when that scenario began (beforeFor). No storage, no screens.
import { parseCampaignRef } from "@heroes/core";
import type { CampaignProgress } from "../campaign/session.ts";
import type { TimelineGame, TimelinePoint } from "./model.ts";

export interface CampaignRun {
  /** The run's key in the saved games ("<campaign file>~<run>"). */
  key: string;
  file: string;
  run: string;
  /** Its scenarios' games, the first begun first. */
  games: TimelineGame[];
}

/** Which campaign and scenario a game is (none: not a campaign's). */
export function campaignOf(g: Pick<TimelineGame, "mapFile" | "campaign">): { file: string; scenario: number } | null {
  if (g.campaign) return { file: g.campaign.file, scenario: g.campaign.scenario };
  return parseCampaignRef(g.mapFile);
}

/** The scenario a campaign game plays (-1: not a campaign's). */
export const scenarioOf = (g: Pick<TimelineGame, "mapFile" | "campaign">) => campaignOf(g)?.scenario ?? -1;

/**
 * The campaign games grouped by run, newest run first, and the other games as they came. A game kept before games carried
 * their campaign's run belongs to the campaign's run going on now (`progress`).
 */
export function campaignRuns(games: TimelineGame[], progress: Record<string, CampaignProgress>): { runs: CampaignRun[]; rest: TimelineGame[] } {
  const byKey = new Map<string, CampaignRun>();
  const rest: TimelineGame[] = [];
  for (const g of games) {
    const c = campaignOf(g);
    if (!c) {
      rest.push(g);
      continue;
    }
    const run = g.campaign?.run ?? progress[c.file]?.run ?? "";
    const key = `${c.file}~${run}`;
    const r = byKey.get(key) ?? { key, file: c.file, run, games: [] };
    r.games.push(g);
    byKey.set(key, r);
  }
  const runs = [...byKey.values()];
  for (const r of runs) r.games.sort((a, b) => a.createdAt - b.createdAt);
  runs.sort((a, b) => newest(b).updatedAt - newest(a).updatedAt);
  return { runs, rest };
}

/** The run's game played last. */
export const newest = (r: CampaignRun): TimelineGame => r.games.reduce((a, b) => (b.updatedAt > a.updatedAt ? b : a));

/**
 * The game a scenario's game followed on from: the scenario won before it began (its progress's `last`), the latest such
 * game begun before it; for a game kept before the progress went with it, the latest one begun before it of another
 * scenario (a scenario begun again follows the same one as its first try).
 */
export function before(r: CampaignRun, g: TimelineGame): TimelineGame | undefined {
  const earlier = r.games.filter((x) => x !== g && x.createdAt < g.createdAt);
  const want = g.campaign?.before ? g.campaign.before.last : undefined;
  if (g.campaign?.before) return want === undefined ? undefined : earlier.filter((x) => scenarioOf(x) === want).pop();
  return earlier.filter((x) => scenarioOf(x) !== scenarioOf(g)).pop();
}

/**
 * The run's points as one tree: each game's own points, and its first points hung from the game it followed on from (its
 * newest "won" point, else its newest point). Returns copies; `firsts` are each scenario's first points (their ids).
 */
export function joinPoints(r: CampaignRun, byGame: Map<string, TimelinePoint[]>): { points: TimelinePoint[]; firsts: Map<string, TimelineGame> } {
  const out: TimelinePoint[] = [];
  const firsts = new Map<string, TimelineGame>();
  for (const g of r.games) {
    const own = byGame.get(g.id) ?? [];
    const ids = new Set(own.map((p) => p.id));
    const from = before(r, g);
    const fromPts = from ? (byGame.get(from.id) ?? []) : [];
    const won = fromPts.filter((p) => p.kind === "won").sort((a, b) => b.at - a.at)[0];
    const anchor = won ?? [...fromPts].sort((a, b) => b.at - a.at)[0];
    for (const p of own) {
      const root = !p.parent || !ids.has(p.parent);
      if (root) firsts.set(p.id, g);
      const { parent: _p, ...bare } = p;
      out.push(root ? { ...bare, game: g.id, ...(anchor ? { parent: anchor.id } : {}) } : { ...p, game: g.id });
    }
  }
  return { points: out, firsts };
}

/**
 * The campaign's progress to go back to with a point of `g`: as it stood when that scenario began. A game kept before it
 * carried that: made up from the progress now, without what that scenario and the ones begun after it won.
 */
export function beforeFor(r: CampaignRun, g: TimelineGame, progress: Record<string, CampaignProgress>): CampaignProgress {
  const scenario = scenarioOf(g);
  if (g.campaign?.before) return { ...g.campaign.before, current: scenario };
  const now = progress[r.file] ?? { file: r.file, conquered: [], carried: [], difficulty: 1 };
  const chain: number[] = [];
  for (let x = before(r, g); x; x = before(r, x)) chain.unshift(scenarioOf(x));
  // (Undone: what this scenario and the ones begun after it won; a scenario won with no game kept here stays won.)
  const after = new Set(r.games.filter((x) => x.createdAt >= g.createdAt).map(scenarioOf));
  const conquered = now.conquered.filter((s) => chain.includes(s) || !after.has(s));
  const last = chain.length ? chain[chain.length - 1] : undefined;
  const carried = last === undefined ? [] : (now.pools?.[last] ?? now.carried);
  const pools = Object.fromEntries(Object.entries(now.pools ?? {}).filter(([s]) => conquered.includes(Number(s))));
  return { ...now, conquered, carried, pools, last, current: scenario, finished: false, ...(r.run ? { run: r.run } : {}) };
}
