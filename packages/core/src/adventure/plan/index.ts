// The fresh adventure AI (2026-11-02: "start fresh"; docs/fresh-ai.md). A turn: the kingdom's morning (fresh/
// economy.ts: build by return, trade, recruit), heroes hired, then each hero's day (fresh/heroes.ts), the main hero
// first. It plays on the player's view like the classic AI (aiView.ts) and is picked per player (Player.aiEngine
// "fresh", or AI_ENGINE=fresh). playAiTurn calls it again after each battle, so every part may run twice a day.
import { hireCarrier } from "./garrison.ts";
import { type AdventureEvent, battleFor, canAct, mapHeroesOf } from "../rules.ts";
import type { AdventureState, AdvObject, Hero } from "../types.ts";
import type { World } from "../world.ts";
import { diaryOpen } from "../aiDiary.ts";
import { mergeStacks, townsSaving } from "../ai.ts";
import { armyGold } from "./fight.ts";
import { runTowns } from "./economy.ts";
import { heroDay, mainHero, makeWay, settleTown, takeTown } from "./heroes.ts";
import { comeDown } from "./townDuty.ts";
import { arrive } from "./arrive.ts";
import { countGatherers, gatherBook, hire, openWork } from "./hire.ts";
import { stepAside } from "./aside.ts";
import { type Mind, act, env, mindOf, note, remember } from "./mind.ts";
import { armyPrice } from "./needs.ts";
import { noteCampaign, noteSeen } from "./campaign.ts";
import { WIN, describeWin, winOf } from "../kingdom/win.ts";
import { leaderFor, leadersOf } from "./armies.ts";
import { describeStance, stanceOf } from "../kingdom/strategy.ts";

/** How much of a day's army price moves the kept one (1: today's alone). */
const SMOOTH = Number(env("FR_NEEDSMOOTH") ?? 0.25);
/** 0: no second hero hired first thing (it waits for the plan's gold like any other). */
const HIRE_FIRST = env("FR_HIRE1") !== "0";
/** The main hero in a town of ours: the garrison's spare troops taken, what holds the town left (once a day per town). */
function settle(s: AdventureState, w: World, player: number, m: Hero, home: AdvObject, mind: Mind, leader = false) {
  const key = `${s.day}:${home.id}`;
  // (PL_ARMIES: another leader settles in its own town as the main hero does in its own, armies.ts.)
  if (leader) {
    if ((mind.settledBy ??= {})[m.id] === key) return;
    mind.settledBy[m.id] = key;
  } else if (mind.settled === key) return;
  else mind.settled = key;
  // (Its own stacks of one creature joined first: what holds the town is then a part of a stack, not the small stack
  // that would have joined its kin. core/test/objects.test.ts, with every town held against an unseen scout.)
  mergeStacks(s, w, player, m);
  takeTown(s, w, player, m, home);
  settleTown(s, w, player, m, home);
}

export function planTurn(s: AdventureState, w: World, player: number): AdventureEvent[] {
  const events: AdventureEvent[] = [];
  w.refresh(s);
  const mind = mindOf(s, player);
  remember(s, player, mind);
  const stop = () => s.winner !== undefined || !!battleFor(s, player) || !canAct(s, player);
  diaryOpen(s, player, `fresh: gold ${s.players[player].resources[6]}, heroes ${mapHeroesOf(s, player).map((h) => `${h.name} L${h.level} ${Math.round(armyGold(w, h.army))}`).join(", ")}`);
  // (The heroes up in garrisons with nothing left to hold them there: down before the morning counts the heroes it has.)
  for (const [h, o] of comeDown(s, w, player)) arrive(s, w, player, h, { e: "town", hero: h.id, object: o.id }, mainHero(s, w, player, mind));
  if (mind.townsDay !== s.day) {
    mind.townsDay = s.day;
    // The main hero at home in the morning: the garrison joins it before the day's recruits.
    const m = mainHero(s, w, player, mind);
    const home = m && w.visitBy[w.index(m.x, m.y, m.z)] ? s.objects[w.visitBy[w.index(m.x, m.y, m.z)] - 1] : undefined;
    // (A second hero first thing, as a player hires one on day 1: it gathers while the main hero fights.)
    if (HIRE_FIRST && mapHeroesOf(s, player).length < 2) hire(s, w, player, 0, undefined, m);
    gatherBook(mind);
    // The army's worth from the map (needs.ts), smoothed over the days: a guard coming into reach or falling doesn't
    // swing the plan from halls to troops and back (the owner's Key to Victory replayed: 0.3 to 2.9 a point from one day to
    // the next, and the City Hall two days late).
    const before = mind.armyEma ?? 0;
    mind.armyPrice = undefined;
    const today = armyPrice(s, w, player, m, mind) ?? 0;
    mind.armyEma = before + SMOOTH * (today - before);
    mind.armyPrice = mind.armyEma > 0.01 ? mind.armyEma : undefined;
    // (What the map's victory asks to save, a Quest Guard's price or the gold to gather, the towns leave: ai.ts townsSaving.)
    hireCarrier(s, w, player, mind.saving ?? 0);
    townsSaving(s, w, player, () => runTowns(s, w, player, mind));
    if (m && home?.town && home.owner === player) settle(s, w, player, m, home, mind);
    hire(s, w, player, mind.saving ?? 0, mind, m);
    countGatherers(s, player, mind, mainHero(s, w, player, mind));
    // (The purse once the towns and the hires have spent: what the heroes bring in by the evening is measured from it.)
    mind.resAfter = [...s.players[player].resources];
  }
  const main = mainHero(s, w, player, mind);
  // (A town taken today: settled now, as on a morning. The turn goes on after the siege with the morning done, and the
  // main hero walked off the town it had just taken, bare: Darwin's Prize, seed 1, 2026-11-06, retaken six days later.)
  const under = main && w.visitBy[w.index(main.x, main.y, main.z)] ? s.objects[w.visitBy[w.index(main.x, main.y, main.z)] - 1] : undefined;
  if (main && under?.town && under.owner === player) settle(s, w, player, main, under, mind);
  const leaders = leadersOf(s, w, player, mind, main);
  for (const l of leaders.slice(1)) {
    const at = w.visitBy[w.index(l.x, l.y, l.z)] ? s.objects[w.visitBy[w.index(l.x, l.y, l.z)] - 1] : undefined;
    if (at?.town && at.owner === player && l.garrison === undefined) settle(s, w, player, l, at, mind, true);
  }
  noteSeen(s, w, player, mind);
  if (WIN && (env("FR_DEBUG") || env("PL_CAMPAIGN") === "show")) note(s, player, `  ${describeWin(winOf(s, w, player))}`);
  const stance = stanceOf(s, w, player);
  if (stance && (env("FR_DEBUG") || env("PL_CAMPAIGN") === "show")) note(s, player, `  ${describeStance(stance)}`);
  noteCampaign(s, w, player, main);
  makeWay(s, w, player, main);
  stepAside(s, w, player, main);
  const heroes = mapHeroesOf(s, player).filter((h) => !h.asleep && h.garrison === undefined);
  // (The leaders' days first, the main hero's first of all: armies.ts.)
  const rank = (h: Hero) => { const k = leaders.findIndex((l) => l.id === h.id); return k < 0 ? leaders.length : k; };
  heroes.sort((a, b) => rank(a) - rank(b));
  const claimed = new Set<number>();
  for (let k = 0; k < heroes.length; k++) {
    if (stop()) return events;
    events.push(...heroDay(s, w, player, heroes[k], mind, leaderFor(s, w, heroes[k], leaders), claimed, stop));
    // (A hero that waited up in a garrison for the gate, hire.ts HIRE_GATE: down once it is free, its day after this one's.)
    if (!stop()) for (const [h, o] of comeDown(s, w, player)) (arrive(s, w, player, h, { e: "town", hero: h.id, object: o.id }, leaderFor(s, w, h, leaders)), heroes.includes(h) || h.asleep || heroes.push(h));
  }
  if (stop()) return events;
  openWork(s, w, player, mind);
  // What the heroes picked up today (piles, chests, mines' first day...), kept as a running mean (forecast.ts counts it as income).
  if (mind.resAfter && mind.intakeDay !== s.day) {
    const res = s.players[player].resources;
    mind.intake = (mind.intake ?? [0, 0, 0, 0, 0, 0, 0]).map((n, r) => n + Math.max(0, res[r] - mind.resAfter![r]));
    mind.intakeDays = (mind.intakeDays ?? 0) + 1;
    mind.intakeDay = s.day;
  }
  events.push(...(act(s, w, player, { type: "endTurn" }) ?? []));
  return events;
}
