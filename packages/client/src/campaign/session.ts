// A campaign's state as the pages hand it on (kept in this browser, localStorage, the progress on the server too): each campaign's progress, the scenario
// the map page is to start next, the campaign to open again after a scenario, and the campaign set shown last. One
// place for the four keys, each read and written guarded (no storage: nothing kept, nothing breaks).
import type { CarriedHero } from "@heroes/core";
import { cloudCampaigns, pushCampaigns } from "../cloudSaves.ts";
import { forget, keep, keepText, kept, keptText } from "../kept.ts";
import { parseCampaignRef } from "@heroes/core";
import type { CampaignMark } from "../timeline/model.ts";

/** One campaign in progress (or finished) in this browser. */
export interface CampaignProgress {
  file: string;
  conquered: number[];
  /** The heroes of the last scenario won, whole (older progress: already cut to what that scenario kept). */
  carried: CarriedHero[];
  /** Each won scenario's heroes, whole, strongest first (a bonus can bring an earlier scenario's). */
  pools?: Record<number, CarriedHero[]>;
  /** Every hero carried so far, as last seen (placeholders by name). */
  heroes?: CarriedHero[];
  /** The scenario won last. */
  last?: number;
  difficulty: number;
  /** The scenario being played and its bonus. */
  current?: number;
  bonus?: number;
  finished?: boolean;
  /** HotA's script variables the scenarios won hand on, by name. */
  vars?: Record<string, number>;
  /** When it last changed (ms; the newer of two devices' wins: mergeProgress). */
  at?: number;
  /** This play through the campaign (a new one when it is begun again after being won): its games are one row in Load. */
  run?: string;
}

const KEY = "heroes.campaigns";
export function loadProgress(): Record<string, CampaignProgress> {
  return kept<Record<string, CampaignProgress>>(KEY, {});
}
/** A campaign's progress changed: kept here, and sent to the server for the other devices (cloudSaves.ts). */
export function saveProgress(p: CampaignProgress) {
  const all = loadProgress();
  all[p.file] = { ...p, at: Date.now(), run: p.run ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` };
  keep(KEY, all);
  pushCampaigns(all);
}

/**
 * Two devices' progress as one: each campaign as it was changed last (`at`; progress from before it was kept: the one
 * further on, more scenarios won).
 */
export function mergeProgress(a: Record<string, CampaignProgress>, b: Record<string, CampaignProgress>): Record<string, CampaignProgress> {
  const out = { ...a };
  for (const [file, p] of Object.entries(b)) {
    const q = out[file];
    if (!q || (p.at ?? 0) > (q.at ?? 0) || ((p.at ?? 0) === (q.at ?? 0) && p.conquered.length > q.conquered.length)) out[file] = p;
  }
  return out;
}

/**
 * The progress made on the other devices taken in (the campaign screen opening, a scenario ending): the server's and
 * this browser's merged, kept here, and sent back when this one had something the server didn't. Offline or with no
 * answer soon: this browser's alone, as before.
 */
export async function syncProgress(timeoutMs?: number): Promise<Record<string, CampaignProgress>> {
  const theirs = await cloudCampaigns(timeoutMs);
  const mine = loadProgress();
  if (!theirs || typeof theirs !== "object") return mine;
  const all = mergeProgress(mine, theirs as Record<string, CampaignProgress>);
  keep(KEY, all);
  if (JSON.stringify(all) !== JSON.stringify(theirs)) pushCampaigns(all);
  return all;
}

/**
 * A campaign scenario's game, as its timeline entry is made (timeline/store.ts): the campaign, the scenario, the run and
 * the progress as it stands at the scenario's start (what going back to this scenario puts the campaign back to).
 */
export function campaignMark(mapFile: string): CampaignMark | undefined {
  const ref = parseCampaignRef(mapFile);
  if (!ref) return undefined;
  const before = loadProgress()[ref.file];
  return { file: ref.file, scenario: ref.scenario, ...(before?.run ? { run: before.run } : {}), ...(before ? { before } : {}) };
}

/**
 * Going back to a point of a campaign scenario (Load, the campaign's timeline): the campaign's progress as it was when
 * that scenario began, playing it again (what was won after it is undone, as the original's campaign save holds it).
 */
export function rollBackTo(before: CampaignProgress) {
  saveProgress(before);
}

/** What the map page should start next: a campaign scenario with its start options. */
export const PENDING = "heroes.campaign.pending";

/** After a scenario not yet won through: the campaign the campaign screen opens on (map/start.ts writes it). */
const OPEN = "heroes.campaign.open";
export function reopenCampaign(file: string) {
  // (No storage: the campaign screen opens on the set.)
  keepText(OPEN, file);
}
/** The campaign to open, once (it's forgotten as it's read). */
export function takeReopened(): string | null {
  const file = keptText(OPEN);
  if (file) forget(OPEN);
  return file;
}

/** The campaign set the screens show (0 the Restoration of Erathia's .. 3 HotA's): the one chosen last. */
const SET = "heroes.campaignSet";
export function campaignSet(): number {
  return Number(keptText(SET) ?? 0) || 0;
}
export function chooseCampaignSet(set: number) {
  // (No storage: the screens show the first set.)
  keepText(SET, String(set));
}

/** The scenario the map page starts next, with its start options (the campaign screen's Begin). */
export function startNext(pending: unknown) {
  // (No storage: the map page has nothing to start.)
  keep(PENDING, pending);
}
