// The objective: the chance of winning the game, the one currency the kingdom's decisions are valued in (the owner,
// 2026-11-06, catalog AI58-60: "when the enemy has you 3-1 in towns you lose long term, so you should rush; someone
// is always pushing, the games resolve; a town delayed is a town someone else takes; the value of gold changes with
// the situation and is logarithmic"). Before, every decision was priced in gold (the plan engine's goals), with no
// growth gap, no clock and no third taker: nobody rushed and games were decided by accident.
//
// The model: each kingdom still in has a strength today (its armies in gold, as far as we know them) and an income
// (what its towns make a day, in the same gold); at the horizon its strength is army + income x days, and our chance
// of winning is our share of the strengths, squared (Lanchester: two armies' fight goes by the square of their
// strengths). A change is worth the chance it moves: our army or income up or down, a rival's down, a rival gone, or
// simply days passing (the one with the lesser income loses chance by waiting; the one with more gains it). The
// derivatives give what a gold of army, a gold a day of income or a gold in the purse is worth right now, and
// everything the hero's day prices (graph.ts Gives) is put on that scale, in gold of army at today's rate.
//
// Fair: it reads the view (aiView.ts): rivals' heroes as last seen, their towns as remembered (plan/mind.ts towns),
// and a rival nothing is known of as our own mirror.
import { allied } from "../rules.ts";
import { type AdventureState, type AdvObject, type ArmySlot, Obj } from "../types.ts";
import type { World } from "../world.ts";
import { armyGold } from "../plan/fight.ts";
import { env, mindOf, seatOn } from "../plan/mind.ts";
import { isLastTown, townGrowthWeek, townMakes } from "../plan/rivals.ts";
import { perGame } from "../plan/memo.ts";
import { dwellingId, townIncome } from "../town.ts";
import { TOWNS } from "../../townData.ts";

/** PL_WIN=0: decisions priced in gold as before (the plan engine's goals, the campaign's expected gain). */
export const WIN = env("PL_WIN") !== "0";
/** The horizon the strengths are projected to (days). */
const HORIZON = Number(env("PL_HORIZON") ?? 42);
/** The exponent of a kingdom's strength in its share (2: Lanchester's square law). */
const BETA = Number(env("PL_WINBETA") ?? 2);
/** Weeks of a town's making townMakes counts (rivals.ts FR_TOWNWEEKS): its daily income is that over the days. */
const WEEKS = Number(env("FR_TOWNWEEKS") ?? 4);
/** PL_FINISH=1: see takeDelta. */
const FINISH = env("PL_FINISH") === "1";
/**
 * PL_KEPT=14 (trial of 2026-11-27, off: 0): a rival's town taken counts for the days towns taken are kept, not for
 * the whole horizon. The model gave a capture its income for all of HORIZON (42 days), ours and no longer the
 * rival's; recorded games say it changes hands again long before. A Viking We Shall Go, six computers at Hard, seed
 * 1, days 20 to 122 (sim/_probe/held.ts): of 89 towns taken from rivals 31% were lost again within a week, 61%
 * within two, 81% within four, the median kept 11 days; with one Capitol a kingdom 49 / 71 / 93% of 104, median 7;
 * in two replays from day 62 with the troop rules 67% and 63% within two weeks (the Mac's census of 202 on Shadow
 * Valleys, sim-data jobs/RP43: 61%). In that game whose army was the larger made no difference (the takers leading
 * the map's strongest army lost 8 of 11 and 17 of 21 within two weeks); in the whole game with PL_ONECAPITOL and
 * PL_SEVEN it did (kept a median 13 days by takers leading the larger army, 6 by takers under half the largest
 * rival army). So four kingdoms traded 58 towns in 60 days at a worth
 * of 300,000 to 450,000 each, a day's walk away, while the troops that would have doubled a main army stood four
 * days off at 50,000 a day (Spain, day 115 of a replay: 115,000 led, 757,000 in four home towns).
 * A rival's last town is not scaled: with it the rival is gone, and gone stays. By the seat: PL_OFF_KEPT.
 * Replayed from day 62 to 121 (2026-11-27): at 14 alone, with PL_SWAP and PL_HIREAT, and with PL_FINISH, PL_KEEPWAR=4
 * and PL_WARDAYS=7 too, nobody was out in any of the three; 42 to 48 towns taken (58 unchanged), kept a median 9 to
 * 12 days. A quieter game, not a more decisive one: no fix by itself.
 */
const KEPT = Number(env("PL_KEPT") ?? 0);

/** A kingdom as we know it: its armies today and what its towns make a day, both in gold. */
export interface Kingdom {
  player: number;
  army: number;
  income: number;
  /** Nothing of it seen: reckoned as our mirror. */
  mirror?: boolean;
}

/** A change to weigh: ours, a rival's, and days gone by. */
export interface Delta {
  /** Our army, gold. */
  army?: number;
  /** Our income, gold a day. */
  income?: number;
  /** A rival. */
  rival?: number;
  /** Its army, gold. */
  rivalArmy?: number;
  /** Its income, gold a day. */
  rivalIncome?: number;
  /** The rival's last town taken: its income gone and no growth; its field army stays, it has a week to take a town
   * back (Darwin's Prize seed 2, 2026-11-06, objective run: Red took Green's last town with its last 43,000 and
   * Green's 142,000 in the field took Red's home six days later). */
  gone?: boolean;
  /** PL_FINISH: the share of the rival's whole strength a town taken costs it (1 / the towns it has left). */
  rivalShare?: number;
  /** Days passed first: every kingdom grows by its income. */
  days?: number;
}

export interface Win {
  me: Kingdom;
  rivals: Kingdom[];
  /** Our chance today. */
  p: number;
  /** The chance after a change. */
  after: (d: Delta) => number;
  /** A change's worth in gold of army at today's rate (the chance it moves over what a gold of army moves). */
  value: (d: Delta) => number;
  /** What a gold of army moves the chance by (the unit everything is valued in). */
  dArmy: number;
  /** What a gold a day of income is worth, in gold of army. */
  incomeWorth: number;
  /** What a gold in the purse is worth, in gold of army: what it turns into (troops when they wait unbought, else the
   * towns' building, which is income at the plan's pace). */
  goldWorth: number;
}

/** PL_GOLDMIN: the least a gold in the purse is worth in gold of army (it builds, and buildings make income). */
const GOLD_MIN = Number(env("PL_GOLDMIN") ?? 0.4);
/** PL_WINGROWTH=1: a town's gold counts at GOLD_MIN at the horizon, only its creature growth as army (OFF). */
const GROWTH = env("PL_WINGROWTH") === "1";

/**
 * What a town makes a day in army (townMakes over its weeks: gold and growth alike). PL_WINGROWTH=1: the growth
 * bought at the creatures' prices, and the gold at GOLD_MIN (gold beyond the dwellings' growth builds, and buildings
 * pay back slowly). Golems Aplenty seed 4 day 9, 2026-11-07: Blue's main army of 6,550 took a one-in-four fight with
 * fifteen Diamond Golems and lost; its strength at the horizon was 4,000 of army and 55,000 of income, most of it
 * gold no dwelling could turn into troops, so the army was a tenth of the kingdom and the gamble cheap; Blue was out
 * on day 25. Tried: the fight still priced at +4,700 (the way beyond at 36,000 against 6,550 of army), and the Fly
 * A/B (16 games each): 0 wins against 4, 15 eliminations against 20, army crashes 23 against 30: the careful kingdom
 * conquers less. Off.
 */
export const townDaily = (s: AdventureState, w: World, o: AdvObject) => (GROWTH ? townGrowthWeek(s, w, o) / 7 + GOLD_MIN * townIncome(o)[6] : townMakes(s, w, o) / (WEEKS * 7));

/** The kingdom this player knows itself to be. */
function myself(s: AdventureState, w: World, player: number): Kingdom {
  let army = 0;
  let income = 0;
  for (const h of s.heroes) if (!h.removed && h.owner === player) army += armyGold(w, h.army);
  for (const o of s.objects) {
    if (!o.town || o.removed || o.owner !== player) continue;
    army += armyGold(w, o.town.garrison);
    income += townDaily(s, w, o);
  }
  return { player, army, income };
}

/** A rival as we know it: its heroes as last seen (the view keeps them), its towns as seen or remembered. */
function rivalOf(s: AdventureState, w: World, player: number, rival: number, me: Kingdom): Kingdom {
  let army = 0;
  let income = 0;
  let known = 0;
  for (const h of s.heroes) if (!h.removed && h.owner === rival && h.garrison === undefined) (army += armyGold(w, h.army)), known++;
  const towns = mindOf(s, player).towns ?? {};
  const seen = new Set<number>();
  for (const [key, m] of Object.entries(towns)) {
    if (m.owner !== rival) continue;
    const o = s.objects[Number(key)];
    if (!o?.town || o.removed) continue;
    seen.add(o.id);
    army += m.stacks.reduce((a, x) => a + x.count * (w.creatures[x.creature]?.aiValue ?? 0), 0);
    income += townDaily(s, w, o);
    known++;
  }
  for (const o of s.objects) {
    if (!o.town || o.removed || o.owner !== rival || seen.has(o.id) || o.type !== Obj.TOWN) continue;
    // (In sight now and not yet in the mind's copy: the morning's noteSeen runs after the view opens.)
    army += armyGold(w, o.town.garrison);
    income += townDaily(s, w, o);
    known++;
  }
  // (Nothing seen of it: our own mirror. A rival still in has a town; none seen, it makes what one of ours does. One
  // known townless makes nothing, and its army is all it has.)
  const townless = s.players[rival]?.townlessSince !== undefined;
  if (!known) return townless ? { player: rival, army: me.army, income: 0, mirror: true } : { player: rival, army: me.army, income: me.income, mirror: true };
  if (townless) income = 0;
  else if (!seen.size && !s.objects.some((o) => o.town && !o.removed && o.owner === rival)) income += me.income / Math.max(1, s.objects.filter((o) => o.town && !o.removed && o.owner === player).length);
  return { player: rival, army, income };
}

/** The chance of winning, from the kingdoms' strengths at the horizon. */
function chance(me: Kingdom, rivals: Kingdom[], d: Delta = {}): number {
  const days = d.days ?? 0;
  const at = (army: number, income: number) => Math.max(0, army + income * days) + Math.max(0, income) * HORIZON;
  const mine = Math.pow(Math.max(1, at(me.army + (d.army ?? 0), me.income + (d.income ?? 0))), BETA);
  let all = mine;
  for (const r of rivals) {
    const own = r.player === d.rival;
    const income = own && d.gone ? 0 : r.income + (own ? d.rivalIncome ?? 0 : 0);
    const keep = own && d.rivalShare ? Math.max(0, 1 - d.rivalShare) : 1;
    all += Math.pow(Math.max(1, at((r.army + (own ? d.rivalArmy ?? 0 : 0)) * keep, income)), BETA);
  }
  return mine / all;
}


/** Today's objective for this player (once a day). */
export function winOf(s: AdventureState, w: World, player: number): Win {
  const memo = perGame(w, "win", () => new Map<number, { day: number; key: string; win: Win }>());
  const me = myself(s, w, player);
  const key = `${s.day}:${Math.round(me.army)}:${Math.round(me.income)}`;
  const known = memo.get(player);
  if (known && known.day === s.day && known.key === key) return known.win;
  const rivals: Kingdom[] = [];
  for (const p of s.players) if (p.alive && p.color !== player && !allied(s, p.color, player)) rivals.push(rivalOf(s, w, player, p.color, me));
  const p = chance(me, rivals);
  const after = (d: Delta) => chance(me, rivals, d);
  const eps = Math.max(100, 0.01 * (me.army + me.income * HORIZON));
  const dArmy = Math.max(1e-12, (after({ army: eps }) - p) / eps);
  const value = (d: Delta) => (after(d) - p) / dArmy;
  const incomeWorth = (after({ income: 1 }) - p) / dArmy;
  // (Gold buys troops when creatures wait unbought in our towns (what the gold is short of), else it builds: a building
  // is income, paid back over the plan's weeks; between GOLD_MIN and one gold of army.)
  let unbought = 0;
  for (const o of s.objects) {
    if (!o.town || o.removed || o.owner !== player) continue;
    const info = TOWNS[o.subid];
    if (!info) continue;
    for (let l = 0; l < info.creatures.length; l++) {
      const n = o.town.available[l] ?? 0;
      if (n <= 0 || !o.town.built.includes(dwellingId(l))) continue;
      const c = info.creatures[l][1] !== undefined && o.town.built.includes(dwellingId(l, true)) ? info.creatures[l][1] : info.creatures[l][0];
      unbought += n * (w.creatures[c]?.aiValue ?? 0);
    }
  }
  const gold = s.players[player].resources[6];
  const goldWorth = Math.max(GOLD_MIN, Math.min(1, gold > 0 ? unbought / gold : 1));
  const win: Win = { me, rivals, p, after, value, dArmy, incomeWorth, goldWorth };
  memo.set(player, { day: s.day, key, win });
  return win;
}

/** The objective in the diary (FR_DEBUG or PL_CAMPAIGN=show). */
export function describeWin(win: Win): string {
  const k = (x: Kingdom) => `${x.player}: ${Math.round(x.army / 1000)}k +${Math.round(x.income)}/d${x.mirror ? " (mirror)" : ""}`;
  return `win ${win.p.toFixed(2)} (${k(win.me)} vs ${win.rivals.map(k).join(", ")}); income x${win.incomeWorth.toFixed(0)}, gold x${win.goldWorth.toFixed(2)}, a week ${Math.round(win.value({ days: 7 }))}`;
}

/** Taking town `o` from its owner (a rival's: the income changes hands; its last town: the rival is gone). */
export function takeDelta(s: AdventureState, w: World, player: number, o: AdvObject): Delta {
  const inc = townDaily(s, w, o);
  const d: Delta = { income: inc };
  if (o.owner >= 0 && o.owner !== player && !allied(s, o.owner, player)) {
    d.rival = o.owner;
    d.rivalIncome = -inc;
    const last = isLastTown(s, player, o.owner);
    const left = s.objects.filter((x) => !x.removed && x.town && x.owner === o.owner).length;
    if (last) d.gone = true;
    else if (seatOn(KEPT > 0, player, "KEPT")) {
      // (Its income ours for the days it is kept, and the rival's again after.)
      const share = Math.min(1, KEPT / HORIZON);
      [d.income, d.rivalIncome] = [inc * share, -inc * share];
    }
    if (seatOn(FINISH, player, "FINISH") && left > 0) d.rivalShare = (!last && seatOn(KEPT > 0, player, "KEPT") ? Math.min(1, KEPT / HORIZON) : 1) / Math.max(left, last ? 1 : 2);
  }
  return d;
}

/** Losing town `o` of ours to rival `by`. */
export function loseDelta(s: AdventureState, w: World, o: AdvObject, by: number): Delta {
  const inc = townDaily(s, w, o);
  return { income: -inc, army: -armyGold(w, o.town!.garrison), rival: by, rivalIncome: inc };
}

/** A rival hero's army beaten. */
export function beatDelta(w: World, e: { owner: number; army: (ArmySlot | null)[] }): Delta {
  return { rival: e.owner, rivalArmy: -armyGold(w, e.army) };
}

/**
 * Beating rival hero `e`, and with a rival's strongest army the towns of ours it would go on to take (PL_ARMYTHREAT=0:
 * the army alone). Recorded games (sim-data jobs/RP58, 32 Shadow Valleys games at Hard, from the
 * morning a leader's chance is 0.9): a rival's strongest army takes 0.02 towns of the leader's a week at under a quarter
 * of the leader's main army, 0.18 at a quarter to a half, 0.46 above (90% of the leader's towns lost fall to it); with it
 * beaten the rival is out within a week 89% of the time, with a town of its taken while that army lives 31%, and half
 * of those cost the leader a town. The model counted that army as its gold alone: Shadow Valleys seed 2, day 85, Red's
 * main army priced Blue's (160,000, two and a half days off, won at 27% lost) at 40,000 against a town at 547,000, and
 * Blue retook Red's towns five times in 45 days. So its worth includes those towns' income, ours kept and not the
 * rival's: a town lost in week k is gone for the rest of the horizon.
 */
// (PL_ARMYTHREAT=0: the army alone. On since 2026-11-27: seats with it against seats without, 16 maps to day 56, two
// seeds, 60 seats each: towns +0.27 [90%: -0.07 .. +0.68] and +0.58 [+0.24 .. +0.93], rival towns taken 98 against 80 and
// 106 against 75, lost again within a week 32% against 34% and 25% against 35%, fights against players won +1.17
// [+0.66 .. +1.63] on the second seed, main heroes lost 35 against 33 and 53 against 56. RP59 on 2026-11-13 had found no
// gain: a leader's towns fell behind its back, which what holds a town has mended since. By the seat: PL_OFF_ARMYTHREAT.)
const ARMY_THREAT = env("PL_ARMYTHREAT") !== "0";
/**
 * PL_BEATOPENS=f (off): beating a rival's strongest army also opens its towns: they are reckoned to fall one a week
 * over the horizon, by f, as ours are reckoned lost to it. Viking seed 1 from day 62 (2026-11-28): four kingdoms' main
 * armies of 150k to 400k met in battle 4 to 8 times in 60 days and took each other's empty towns in turn, half of
 * them taken back by the loser within days; recorded games (war.ts, jobs/RP58): with a rival's strongest army beaten
 * the rival was out within a week 89% of the time. Only the defence (our towns it would take) was priced.
 */
const BEAT_OPENS = Number(env("PL_BEATOPENS") ?? 0);
const takesAWeek = (ratio: number) => (ratio < 0.25 ? 0.02 : ratio < 0.5 ? 0.18 : 0.46);
/** How far the kingdom leads, 0 at an even chance to 1 at 0.9: those rates were measured against a leader; what an even
 * rival's army does to an even kingdom's towns is not in them. (the owner's Brave New World game, day 20-21, 2026-10-31,
 * core/test/aiEvenRivals.test.ts: priced in full, Teal's even army rode out for his.) */
const leading = (s: AdventureState, w: World, player: number, rival?: number) => Math.min(1, Math.max(0, ((pairLead(s, w, player, rival) ?? winOf(s, w, player).p) - 0.5) / 0.4));
/**
 * PL_PAIRLEAD=0: off, as before 2026-11-27. The lead is the kingdom's over the rival whose army it is, the two
 * of them alone (their strengths at the horizon, as the chance is made; with one rival that is the chance itself),
 * not its chance against the whole field. With five rivals nobody's chance passes one in two before the last weeks,
 * so the army threat above never spoke where most games are played. Arrogance, Purple, day 25 (2026-11-27,
 * tools/ai/bench): Moandor, 34,600, held its town with Red's strongest army, Arlach's 15,800, seven tiles off;
 * beating it at a foreseen 0.99 for a seventh of its own troops was worth 5,115, less than the Learning Stone it
 * went for. Sixteen maps to day 28 (`_probe/standoff.ts`): a rival's army of 3,000 or more and at most 0.6 of the
 * main army's stood within eight tiles of it on 48 mornings, and was gone by the next on 6.
 * Seats with it and PL_SORTIETODAY (plan/hold.ts: without that one the hero that holds a town walks out for a rival
 * days off, core/test/aiStandoff.test.ts) against seats without, 16 maps to day 56, two seeds, 120 seats each
 * (2026-11-27): attacks on players 617 (won 551) against 449 (won 396), fights against rival heroes won +1.38 [90%:
 * +0.77 .. +1.96] a seat and lost +0.07 [-0.08 .. +0.24], towns taken from rivals 191 against 159, the main hero's
 * level +0.86 [+0.07 .. +1.68], power +6,718 [-12,027 .. +26,178], towns +0.12 [-0.14 .. +0.37], seats out 36
 * against 37; the seeds agree. The growth check passes (the median army at the end 24,869 against 27,426 among its
 * own kind, 22,729 against 23,229 against the raider; towns lost unchanged). Alone by seat, the same two seeds: as
 * many attacks (626 against 487) and as strong (power +8,510 [-11,035 .. +28,753], towns +0.12), but fights against
 * rival heroes lost +0.19 [+0.05 .. +0.32] and the best army -7,560 [-16,257 .. +1,186]: the sortie rule is its
 * guard. With the band reading and the caller's rule on top the four were no stronger than none (docs/ai/journal.md
 * of the date). By the seat: PL_OFF_PAIRLEAD.
 */
const PAIR_LEAD = env("PL_PAIRLEAD") !== "0";
function pairLead(s: AdventureState, w: World, player: number, rival: number | undefined): number | undefined {
  if (rival === undefined || !seatOn(PAIR_LEAD, player, "PAIRLEAD")) return undefined;
  const win = winOf(s, w, player);
  const r = win.rivals.find((k) => k.player === rival);
  if (!r) return undefined;
  const at = (k: Kingdom) => Math.pow(Math.max(1, Math.max(0, k.army) + Math.max(0, k.income) * HORIZON), BETA);
  return at(win.me) / (at(win.me) + at(r));
}
/** Whether `e` leads its kingdom's strongest army in the field (as far as we see them); false with PL_ARMYTHREAT=0. */
export const leadsStrongest = (s: AdventureState, w: World, player: number, e: { id: number; owner: number; army: (ArmySlot | null)[] }) =>
  seatOn(ARMY_THREAT, player, "ARMYTHREAT") && armyGold(w, e.army) > 0 && leading(s, w, player, e.owner) > 0 && !s.heroes.some((h) => !h.removed && h.owner === e.owner && h.id !== e.id && armyGold(w, h.army) > armyGold(w, e.army));
export function beatsDelta(s: AdventureState, w: World, player: number, e: { id?: number; owner: number; army: (ArmySlot | null)[] }): Delta {
  const d = beatDelta(w, e);
  if (!seatOn(ARMY_THREAT, player, "ARMYTHREAT")) return d;
  const mine = armyGold(w, e.army);
  let [strongest, main, towns, income] = [0, 0, 0, 0];
  for (const h of s.heroes) {
    if (h.removed) continue;
    if (h.owner === e.owner && h.id !== e.id) strongest = Math.max(strongest, armyGold(w, h.army));
    if (h.owner === player) main = Math.max(main, armyGold(w, h.army));
  }
  if (mine < strongest || mine <= 0) return d;
  for (const o of s.objects) if (o.town && !o.removed && o.owner === player) (towns++, (income += townDaily(s, w, o)));
  if (!towns) return d;
  // (Town-days lost over the horizon at that rate: a town a week from now is lost for the horizon less a week, and so on.)
  let days = 0;
  for (let k = 7; k < HORIZON; k += 7) days += HORIZON - k;
  const inc = (leading(s, w, player, e.owner) * Math.min(towns, (takesAWeek(mine / Math.max(1, main)) * days) / HORIZON) * income) / towns;
  let [theirs, theirIncome] = [0, 0];
  if (seatOn(BEAT_OPENS > 0, player, "BEATOPENS")) for (const o of s.objects) if (o.town && !o.removed && o.owner === e.owner) (theirs++, (theirIncome += townDaily(s, w, o)));
  const opens = theirs ? (BEAT_OPENS * Math.min(theirs, days / HORIZON) * theirIncome) / theirs : 0;
  return both(d, { income: inc + opens, rival: e.owner, rivalIncome: -inc - opens });
}

/** Two changes to the same rival as one (ours add up). */
export function both(a: Delta, b: Delta): Delta {
  return { army: (a.army ?? 0) + (b.army ?? 0), income: (a.income ?? 0) + (b.income ?? 0), rival: a.rival ?? b.rival, rivalArmy: (a.rivalArmy ?? 0) + (b.rivalArmy ?? 0), rivalIncome: (a.rivalIncome ?? 0) + (b.rivalIncome ?? 0), gone: a.gone || b.gone, rivalShare: a.rivalShare ?? b.rivalShare, days: a.days ?? b.days };
}

/**
 * A fight's worth over its outcomes (fight.ts), in gold of army: each win brings the prize and costs the troops lost,
 * each loss costs the whole army (`army`, gold) and strips the rival of what it dealt; all after `days` of growth, over
 * what waiting those days leaves. `hero`: what the hero itself is worth beyond its army (heroStake), lost with it. The chance moved exactly, not the gold summed: a kingdom behind loses little chance
 * by losing its army, one ahead loses much (the underdog's gamble is cheap, the leader's dear).
 */
export function fightWorth(win: Win, outs: { win: boolean; lost: number; dealt?: number; xp?: number }[], prize: Delta, army: number, days = 0, xpWorth = 0, hero = 0, townless = false): number {
  const n = Math.max(1, outs.length);
  const base = win.after({ days });
  let v = 0;
  // (`townless`: a kingdom without a town has a week to take one, and only its army to take it with: an army lost is
  // its share of the whole chance gone, whatever the kingdom's gold. Festival of Life 4, 2026-11-21: Kilgor, townless,
  // fought Orcs for experience at even odds on day 2 and was out; the model had priced the army as a small part of a
  // kingdom of 20,000 gold.)
  const all = townless ? (base / win.dArmy) * Math.min(1, army / Math.max(army, win.me.army, 1)) : 0;
  for (const o of outs) {
    if (!o.win && townless) { v -= Math.max(all, army + hero); continue; }
    const d = o.win ? both(prize, { army: -o.lost, rivalArmy: -(o.dealt ?? 0), rival: prize.rival }) : { army: -army - hero, rival: prize.rival, rivalArmy: -(o.dealt ?? 0) };
    v += (win.after({ ...d, days }) - base) / win.dArmy + (o.win ? (o.xp ?? 0) * xpWorth : 0);
  }
  return v / n;
}

/** The same at given odds, with no outcomes played: the win at no loss, the loss of the whole army. */
export function oddsWorth(win: Win, odds: number, prize: Delta, army: number, days = 0): number {
  const base = win.after({ days });
  return (odds * (win.after({ ...prize, days }) - base) + (1 - odds) * (win.after({ army: -army, days }) - base)) / win.dArmy;
}

/** PL_HEROSTAKE=1: a lost fight costs the hero too, not only its army (tried 2026-11-07, Fly op2s0/op2s1, 36 games each: eliminations 22 -> 18, first rival town 27.5 -> 29, army crashes 92 -> 76, Capitol a day sooner on Chasing and Carpe Diem; conquers less, off then. On since 2026-11-12, loop 94: the owner's second Key to Victory replay, day 5, the level-3 main hero with its whole 2,100 fought 35 Halfling Grenadiers it beat on 2 of 4 counts for the 4,000 they opened, fell, and the kingdom stood at 44 to 3,000 of army until day 21; with the hero at stake it waited a day, went with 4,900 and stood at level 8 on day 26. Off again the same night: the Mac's 32 pairs from day 8 to 60 (sim-data jobs/RP42): main heroes lost before day 30 8 against 3, best hero level on Shadow Valleys 7.5 against 8.7, median army 189,000 against 239,000; the first rival town six days sooner there, no more towns or players out. PL_HEROSTAKE=1: on). */
const HERO_STAKE = env("PL_HEROSTAKE") === "1";
/**
 * What a hero is worth beyond its army, in gold of army: the experience it carries at the price a fight's experience
 * is bought at (graph.ts goals.xp), and the tavern's 2,500 to put another on the map, at the gold's worth. Beaten, the
 * hero goes back to the tavern with all of it. The owner's Carpe Diem seat, day 3 (2026-11-07): the level-3 main hero with
 * 2,500 of troops fought fifteen Sea Dogs it beat on 1 of 4 counts for what they opened (37,800): only the troops were
 * at stake; it was beaten, a new hero was hired the next day, and the Capitol came on day 15 against the owner's day 8.
 */
export function heroStake(win: Win, experience: number, xpWorth: number): number {
  return seatOn(HERO_STAKE, win.me.player, "HEROSTAKE") ? experience * xpWorth + 2500 * win.goldWorth : 0;
}
