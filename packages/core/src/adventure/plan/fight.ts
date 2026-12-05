// The plan's sense of a fight (2026-11-11 and again 2026-11-21: "no playouts for picking up fights ... a quite
// sophisticated model with a lot of features ... we keep the performance in check ... we still allow it to make
// blunders like a human player"): the battle is set up as the real one would be (the same field, walls, towers, the
// bank's ring) on a throwaway copy, and read off as it stands at its start by the fitted predictor
// (battle/aiForesee.ts). Nothing is played, against guards, banks, rival heroes or towns.
import { plainly } from "../../battle/aiLook.ts";
import { type Foreseen, foresee } from "../../battle/aiForesee.ts";
import { FIGHT_MODEL } from "../../battle/aiForeseeModel.ts";
import { fight, siegeOf } from "../combat.ts";
import { splitMonster } from "../visit.ts";
import { mapStackRange } from "../create.ts";
import { mapData } from "../objects.ts";
import { bandLow, bandTop } from "../playerView.ts";
import { env, seatOn } from "./mind.ts";
import { perGame } from "./memo.ts";
import { army, power } from "../aiThreat.ts";
import { wallsOf } from "./danger.ts";
import type { AdventureState, AdvObject, ArmySlot, Hero } from "../types.ts";
import { type World, visitTile } from "../world.ts";

export interface Outcome {
  win: boolean;
  /** What the hero's army loses, in gold (the creatures' prices). */
  lost: number;
  /** Share of the army's worth lost (0..1). */
  share: number;
  /** Experience the win brings (the hit points of the creatures killed). */
  xp: number;
  /** What the rival's army loses, in gold, won or lost (2026-11-06: a battle is worth what it strips from the rival too). */
  dealt?: number;
  /** A foreseen win's losses when it is won (share of the army), without the chance of losing folded in. */
  clean?: number;
  /** A foreseen fight's chance to be won (aiForesee.ts), below the bar too; a played one has none. */
  p?: number;
  /** A foreseen fight below the bar: the share of the army it costs by its chances (a win's losses, a loss's all). */
  risk?: number;
  /** A foreseen fight below the bar: the experience it brings the times it is won all the same (chances). */
  gain?: number;
}

/** A creature's price in gold, its rare resources at market worth. */
export const priceOf = (w: World, creature: number) => {
  const c = w.creatures[creature];
  if (!c) return 0;
  return c.cost.reduce((a, n, r) => a + n * (r === 6 ? 1 : r === 0 || r === 2 ? 250 : 500), 0);
};
export const armyGold = (w: World, slots: readonly (ArmySlot | null)[]) => slots.reduce((a, x) => a + (x ? x.count * priceOf(w, x.creature) : 0), 0);

// Played battles, kept across days (FR_FIGHTCACHE=0: one day's): the same hero, army, skills, spells and artifacts
// against the same stacks plays the same (its dice aside). A rival hero's own army and skills are in the key too. Spell
// points by 25s: a day's regeneration doesn't make a new battle.
const ACROSS = env("FR_FIGHTCACHE") !== "0";
const manaBucket = (m: number | undefined) => (!m ? 0 : 1 + Math.floor(m / 20));
const heroKey = (h: Hero) => `${h.id}|${h.level}|${h.army.map((x) => (x ? `${x.creature}:${x.count}` : "")).join(",")}|${h.primary.join(",")}|${(h.skills ?? []).join(";")}|${(h.spells ?? []).join(",")}:${manaBucket(h.mana)}|${(h.equipped ?? []).join(",")}`;

/** The hero against these stacks (a monster's, a bank's guards, a rival's army, a town's defenders), foreseen. */
export function fightOutcome(s: AdventureState, w: World, h: Hero, stacks: ArmySlot[], object: number, bank = false, rival?: { hero?: Hero; owner: number; town?: AdvObject }): Outcome {
  const memo = perGame(w, "fights", () => ({ cache: new Map<string, Outcome>(), day: -1 }));
  const cache = memo.cache;
  if (ACROSS ? cache.size > 50000 : memo.day !== s.day) cache.clear();
  memo.day = s.day;
  const key = `${heroKey(h)}|${stacks.map((x) => `${x.creature}:${x.count}`).join(",")}|${object}|${rival ? `${rival.owner}:${rival.hero ? heroKey(rival.hero) : ""}:${rival.town ? wallsOf(rival.town) : ""}` : ""}`;
  const known = cache.get(key);
  if (known) return known;
  // (Guards too (FR_QUICKMON=0: every guard fight played): the sims' time was 55% played-out battles, most of them
  // helpers and the main army against guards far too weak or far too strong to matter, 2026-11-06 night, the owner: "these
  // sims are way too long".)
  const quick = QUICK && (rival || QUICK_MON) ? decided(w, h, stacks, rival ?? {}) : undefined;
  if (quick) {
    cache.set(key, quick);
    return quick;
  }
  const seen = foreseen(s, w, h, stacks, object, bank, rival);
  cache.set(key, seen);
  return seen;
}

/**
 * A rival's battle as the outcomes it may have, each equally likely, for graph.ts expected() to weigh as the guards'
 * bands are: the predictor's chance to win as that share of SPREAD outcomes (a win at the losses it foresees, a loss
 * at the whole army and what it foresees felled of the rival's). Its spells, luck and morale are in the chance, not
 * in dice of ours. (With one outcome, an even fight read as won or as lost outright: drop test, Face To Face seed 2
 * x1, 2026-11-06: the main hero left the town it would hold to attack its mirror, and lost both.)
 */
const SPREAD = 20;
/**
 * PL_ATTACKBAR: the chance below which the plan does not start a battle with a rival's hero or town of its own will
 * (`bar`: every outcome lost). Priced over its outcomes alone, a siege at one chance in ten was worth the walk when
 * the prize was a rival's last town: in eight census games of 28 days (2026-11-22) main armies of 11,000 to 20,000
 * attacked towns at foreseen chances of 0.05 to 0.25 nine times and were lost five times; while fights were played out
 * such a battle read as lost outright. A player does not start the battle it expects to lose. (Not for a rival's
 * attack on us, garrison.ts: what may fall at one chance in four is still guarded.) 0.5 at first; the census of
 * 228 maps then showed 71 rival towns taken against 83 with no bar, and of its 263 sieges the 16 foreseen under 0.1
 * all lost while those at 0.2 to 0.5 were won 12 times of 27: 0.2 keeps those and cuts the hopeless.
 */
export const ATTACK_BAR = Number(env("PL_ATTACKBAR") ?? 0.2);
const BAR_DEALT = env("PL_BARDEALT") === "1";
/**
 * PL_GUARDBAR (off at 0): the main hero starts no fight with a map guard below this foreseen chance, whatever the
 * prize. For the census to try: on da113beed (228 maps, 28 days) 396 of the 570 guard and bank fights lost were
 * started at a foreseen chance under 0.6, 409 of the 570 by a seat's main hero.
 */
export const GUARD_BAR = Number(env("PL_GUARDBAR") ?? 0);
export function rivalOutcomes(s: AdventureState, w: World, h: Hero, stacks: ArmySlot[], object: number, rival: { hero?: Hero; owner: number; town?: AdvObject }, bar = 0): Outcome[] {
  const quick = QUICK ? decided(w, h, stacks, rival) : undefined;
  if (quick) return [quick];
  const memo = perGame(w, "odds", () => new Map<string, Outcome[]>());
  if (memo.size > 20000) memo.clear();
  const key = `${heroKey(h)}|${stacks.map((x) => `${x.creature}:${x.count}`).join(",")}|${object}|${rival.owner}:${rival.hero ? heroKey(rival.hero) : ""}:${rival.town ? wallsOf(rival.town) : ""}|${bar}`;
  const known = memo.get(key);
  if (known) return known;
  const f = picture(s, w, h, stacks, object, false, rival);
  const before = armyGold(w, h.army);
  const theirs = armyGold(w, stacks);
  // (Under the bar the battle is not started for what it would strip from the rival either: every outcome lost and
  // nothing dealt. Carpe Diem, 2026-11-26: Green's main army, 4,340 left after the fight at the gate, went on into
  // the walls at a foreseen 0.05 for the damage's worth alone, and was lost. PL_BARDEALT=1: the damage counted, as before.)
  const under = !!f && f.win < bar && seatOn(!BAR_DEALT, h.owner, "BARDEALT");
  const lose: Outcome = { win: false, lost: before, share: 1, xp: 0, dealt: f && !under ? theirs * f.dealt : 0, p: f?.win ?? 0 };
  const win: Outcome | undefined = f && { win: true, lost: before * f.share, share: f.share, xp: stacks.reduce((a, x) => a + x.count * (w.creatures[x.creature]?.hp ?? 0), 0), dealt: theirs, p: f.win };
  const wins = win && f!.win >= bar ? Math.round(f!.win * SPREAD) : 0;
  const outs = Array.from({ length: SPREAD }, (_, k) => (k < wins ? win! : lose));
  memo.set(key, outs);
  return outs;
}
/** PL_ODDS=0: a rival's battle won or lost by the predictor's bar, not priced over its outcomes (rivalOutcomes).
 * On since 2026-11-06 night: Darwin's Prize seed 3 day 139 (sim records), Orange's main army of 632,000 attacked a
 * rival of 430,000 on one playout's say and lost 70% of it, then the game. */
export const ODDS = env("PL_ODDS") !== "0";

/**
 * A rival's battle decided before it's played: an army under LOSE times the rival's (walls counted) loses, one over
 * WIN times wins, with losses as the square of the strength ratio (Lanchester's law for fights of many blows). Playing
 * the battle out was 55% of an 8-player game's time (2026-11-04), most of it rival heroes a main army met every step of
 * the day, far too weak or far too strong for the battle to matter (FR_QUICK=0: always played).
 */
export const QUICK = env("FR_QUICK") !== "0";
const QUICK_MON = env("FR_QUICKMON") !== "0";
const LOSE = 0.4;
const WIN = 4;
const QUICK_TOWERS = env("PL_QUICKTOWERS") === "1";
function decided(w: World, h: Hero, stacks: ArmySlot[], rival: { hero?: Hero; town?: AdvObject }): Outcome | undefined {
  const ours = power(w, h);
  const walls = rival.town?.town ? wallsOf(rival.town) : 1;
  const theirs = (rival.hero ? power(w, { ...rival.hero, army: stacks }) : army(w, stacks)) * walls;
  if (ours <= 0) return undefined;
  const before = armyGold(w, h.army);
  if (ours < LOSE * theirs) return { win: false, lost: before, share: 1, xp: 0 };
  // (Not against a town's towers: they shoot the same whatever stands behind the walls, and a small army loses to them
  // and the moat alone; the forecast counts them (aiForesee.ts towerShare). Strife in the Woods day 13, 2026-11-26:
  // 15,000 of Gargoyles, Naga Queens and Giants "won outright" against 30 Gnoll Marauders in a Fortress with a Castle,
  // and were shot down in five rounds without reaching one. PL_QUICKTOWERS=1: decided all the same, as before.)
  const towers = seatOn(!QUICK_TOWERS, h.owner, "QUICKTOWERS") && !!rival.town?.town && (siegeOf(rival.town)?.level ?? 0) >= 2;
  if (ours > WIN * theirs && !towers) {
    const share = (theirs / ours) ** 2;
    return { win: true, lost: before * share, share, xp: stacks.reduce((a, x) => a + (x ? x.count * (w.creatures[x.creature]?.hp ?? 0) : 0), 0), dealt: armyGold(w, stacks) };
  }
  return undefined;
}

/**
 * A fight read off the two sides as they would stand at its start, nothing played (2026-11-11: the computer
 * "never simulates the full fight, but uses some learned heuristics ... And then there is a fight. It actually has to
 * fight it"): the fitted chance to win, the losses of a win and what a lost fight fells of the other side
 * (battle/aiForesee.ts, learned from the battles the computer really fights, its searched moves and spells, against
 * monsters, banks, rival heroes and towns). The model is sometimes wrong, as a player's eye is: those are the
 * computer's blunders.
 */
const FORESEE_WIN = Number(env("FR_FORESEEWIN") ?? 0.7);
const FORESEE_DICE = env("FR_FORESEEDICE") === "day";
function picture(s: AdventureState, w: World, h: Hero, stacks: ArmySlot[], object: number, bank: boolean, rival?: { hero?: Hero; owner: number; town?: AdvObject }): Foreseen | undefined {
  try {
    // (The field is set up on the fight's own dice, not the day's: the same army against the same guard is foreseen
    // alike every day. On the day's dice the obstacles moved a fight at the bar across it from one morning to the
    // next. The owner's Province seat, seed 1, 2026-11-12, days 29-35: 35 Mages by the gate home were passable on the odd
    // days and not on the even ones, the road home to 25,000 of waiting troops opened and closed, and the main army
    // turned back for a chest each time. FR_FORESEEDICE=day: as before.)
    const copy = { ...s, battles: { ...s.battles }, log: [] as string[], rng: FORESEE_DICE ? s.rng : (Math.imul(object + 1, 2654435761) ^ Math.imul(h.id + 1, 40503) ^ Math.imul((rival?.hero?.id ?? -1) + 1, 97)) >>> 0 } as AdventureState;
    const stacksNow = stacks.filter((x) => x && x.count > 0).map((x) => ({ creature: x.creature, count: x.count }));
    if (rival) {
      // (A copy of the rival hero: the battle setup adds a town's bonuses to the defender's own numbers.)
      const e = rival.hero ? (structuredClone(rival.hero) as Hero) : undefined;
      plainly(() => fight(copy, w, h, { name: "rival", stacks: stacksNow, owner: rival.owner, hero: e }, rival.town ? rival.town.id : -1, e?.id, rival.town ? siegeOf(rival.town) : undefined, false, rival.town));
    } else plainly(() => fight(copy, w, h, { name: "guards", stacks: stacksNow }, object, undefined, undefined, bank));
    return foresee(FIGHT_MODEL, copy.battles[h.owner]!.battle);
  } catch {
    // (A battle the copy can't set up: treated as lost.)
    return undefined;
  }
}
/** Taken when the chance is FORESEE_WIN or better, at the losses expected over both ends (a lost fight costs the army). */
function foreseen(s: AdventureState, w: World, h: Hero, stacks: ArmySlot[], object: number, bank: boolean, rival?: { hero?: Hero; owner: number; town?: AdvObject }): Outcome {
  const before = armyGold(w, h.army);
  const f = picture(s, w, h, stacks, object, bank, rival);
  if (!f) return { win: false, lost: before, share: 1, xp: 0 };
  const theirs = armyGold(w, stacks);
  const xp = stacks.reduce((a, x) => a + x.count * (w.creatures[x.creature]?.hp ?? 0), 0);
  if (f.win < FORESEE_WIN) return { win: false, lost: before, share: 1, xp: 0, dealt: rival ? theirs * f.dealt : undefined, p: f.win, risk: f.win * f.share + (1 - f.win), clean: f.share, gain: xp };
  const share = f.win * f.share + (1 - f.win);
  return { win: true, p: f.win, clean: f.share, lost: before * share, share, xp, dealt: theirs };
}

/** How many outcomes a foreseen fight is spread over by its chance (chances). */
const CHANCES = 10;
/**
 * A foreseen fight as the outcomes it may have, by its chance: so many wins at the losses of a win, the rest lost with
 * the whole army. For the main hero's pricing (describe.ts fightValue): a fight at three chances in four is not a win
 * that costs a quarter of the army, it is the army and the hero gone one time in four, and the kingdom's chance weighs
 * that as it weighs a lost siege. (No fight is played to find out, the owner 2026-11-21; before, close calls were: with the
 * mean alone ai:growth lost the main hero to guards in 16% of games.)
 */
export function chances(w: World, h: Hero, outs: Outcome[], lift?: (p: number) => number): Outcome[] {
  const before = armyGold(w, h.army);
  if (!seatOn(BAND_ODDS, h.owner, "BANDODDS"))
    return outs.flatMap((o) => {
      if (!o.win || o.p === undefined || o.clean === undefined || o.p >= 0.995) return [o];
      const wins = Math.round(o.p * CHANCES);
      const win: Outcome = { ...o, lost: before * o.clean, share: o.clean };
      const lose: Outcome = { win: false, lost: before, share: 1, xp: 0, p: o.p };
      return Array.from({ length: CHANCES }, (_, k) => (k < wins ? win : lose));
    });
  return outs.flatMap((o) => {
    // (Not foreseen, so no chance of its own: decided by strength alone, a guard that joins, a count past the first
    // one lost. As it stands, at the same weight as the others.)
    if (o.p === undefined || o.clean === undefined) return Array.from({ length: CHANCES }, () => o);
    // (`lift`: the chance as it would be with a larger army, describe.ts PL_WAIT.)
    const wins = Math.round((lift ? lift(o.p) : o.p) * CHANCES);
    const win: Outcome = { ...o, win: true, lost: before * o.clean, share: o.clean, xp: o.win ? o.xp : (o.gain ?? 0), dealt: o.win ? o.dealt : undefined };
    const lose: Outcome = { win: false, lost: before, share: 1, xp: 0, p: o.p, dealt: o.win ? undefined : o.dealt };
    return Array.from({ length: CHANCES }, (_, k) => (k < wins ? win : lose));
  });
}
/**
 * PL_BANDODDS (0: as before 2026-11-26): every count of the band a guard is seen by weighs the same in a fight's
 * price, each by its own chance. Before, only a count won at a chance short of sure was spread over its CHANCES
 * outcomes; a count lost, one won for sure and one read between the band's ends stayed one outcome each, and the price
 * is the mean over outcomes: a guard beaten at one count of four at 0.75 and lost at three was priced as eight wins in
 * thirteen, 62%, where its chance is 19%. On the 16 maps of tools/ai/bench (28 days, 60 seats, 2026-11-26) 29% of the
 * guard fights were started under the 0.7 bar the plan means to hold, 45 were lost, 24 main armies fell to guards and
 * 21 more won at over 40% of the army. A count under the bar counts by its chance as well (it was a loss outright, a
 * cliff at 0.7), and the counts between a won first and a lost last are all looked at, not given up at the first loss.
 */
const BAND_ODDS = env("PL_BANDODDS") !== "0";

/**
 * The hero against a monster on the map. Its count is known only by its band ("a pack", 20-49): the fight is played for
 * counts spread over the band (its bottom, a third, two thirds, its top; The owner, 2026-11-03: "simulate a couple of
 * scenarios") and taken as a win when at least SCEN_WINS of them are won, its losses the mean over all of them (a lost
 * one costs the whole army). Before, only the band's top was played (the owner's Key to Victory replayed: the main hero,
 * level 4, went for a pack of 18 Wargs counted as 15 and was lost), and a pack of 23 Pixies was fought as 49: in the owner's
 * Province seat the New AI beat 4 guards in 37 days to his 25. Off by default (FR_SCEN=1 turns it on): from his seat it beat 37 guards in 4 games to 20, but from the first seat it reached level 10 in 0 of 8 games to 2.
 */
const SCEN = env("FR_SCEN") === "1";
const SCEN_WINS = Number(env("FR_SCENWIN") ?? 3);
/** PL_COMPLIANT=0: a guard the map made compliant is priced as a fight like any other (before 2026-11-21). */
const COMPLIANT = env("PL_COMPLIANT") !== "0";
/**
 * A guard the map-maker made compliant (the editor's first disposition: it joins whoever comes, visit.ts reactionTo)
 * and that the hero has room for: no fight, its creatures the hero's. The map's own setting, which a scenario tells
 * its player in words; a rolled mood is never read. Long Live the Queen 2 (Guardian Angels), 2026-11-21: three
 * Angels set to join stood on the only way to the scenario's first town, a day off; the computer in the person's
 * seat priced each as a fight it would lose, never went, and was out with the week.
 */
export function joins(w: World, h: Hero, o: AdvObject): boolean {
  if (!COMPLIANT || o.type !== 54) return false;
  const data = mapData(w, o);
  const compliant = data.aggression !== undefined ? Number(data.aggression) <= -4 : data.character !== undefined && Number(data.character) === 0;
  if (!compliant || data.noJoin || data.joinOnlyForMoney || Number(data.joiningPercentage ?? 100) <= 0) return false;
  return h.army.some((x) => !x || x.creature === o.subid);
}
const JOINED: Outcome = { win: true, lost: 0, share: 0, xp: 0, p: 1 };

export function againstMonster(s: AdventureState, w: World, h: Hero, o: AdvObject, bands = SCEN): Outcome {
  if (joins(w, h, o)) return JOINED;
  const top = o.amount === undefined ? undefined : bandTop(o.amount);
  if (o.amount === undefined || !bands || top === o.amount) return fightOutcome(s, w, h, splitMonster(s, w, h, o.amount === undefined ? o : { ...o, amount: top }), o.id);
  const low = bandLow(top!);
  const counts = [...new Set([low, low + Math.round((top! - low) / 3), low + Math.round((2 * (top! - low)) / 3), top!])];
  const outs = counts.map((n) => fightOutcome(s, w, h, splitMonster(s, w, h, { ...o, amount: n }), o.id));
  const wins = outs.filter((x) => x.win);
  const mean = (f: (x: Outcome) => number) => outs.reduce((a, x) => a + f(x), 0) / outs.length;
  return { win: wins.length >= Math.min(SCEN_WINS, outs.length), lost: mean((x) => x.lost), share: mean((x) => x.share), xp: wins.length ? wins.reduce((a, x) => a + x.xp, 0) / wins.length : 0 };
}

/**
 * The hero against a guard by strength alone, no battle played: won with more strength than the guard's (its band's
 * top), at losses by the square of the strength ratio (Lanchester, as `decided`), for guards too far off to be worth
 * playing today (heroes.ts FAR_PLAY).
 */
export function quickGuard(w: World, h: Hero, o: AdvObject): Outcome {
  if (joins(w, h, o)) return JOINED;
  const ours = power(w, h);
  const top = o.amount === undefined ? undefined : bandTop(o.amount);
  const theirs = (top ?? 1) * (w.creatures[o.subid]?.aiValue ?? 0);
  const before = armyGold(w, h.army);
  if (ours <= theirs) return { win: false, lost: before, share: 1, xp: 0 };
  const share = (theirs / ours) ** 2;
  return { win: true, lost: before * share, share, xp: (top ?? 1) * (w.creatures[o.subid]?.hp ?? 0), dealt: (top ?? 1) * priceOf(w, o.subid) };
}

/**
 * The hero against a monster on the map, played at counts spread through the band it is seen by (its bottom, a third,
 * two thirds, its top; one count when it is known exactly): the outcomes the fight may have, equally likely.
 */
export function monsterOutcomes(s: AdventureState, w: World, h: Hero, o: AdvObject): Outcome[] {
  if (joins(w, h, o)) return [JOINED];
  const top = o.amount === undefined ? undefined : bandTop(o.amount);
  if (o.amount === undefined || top === o.amount) return [fightOutcome(s, w, h, splitMonster(s, w, h, o), o.id)];
  const low = bandLow(top!);
  const counts = [...new Set([low, low + Math.round((top! - low) / 3), low + Math.round((2 * (top! - low)) / 3), top!])];
  const outs = countOutcomes(s, w, h, o, counts);
  if (!seatOn(BAND_PRIOR, h.owner, "BANDPRIOR") || outs.length !== counts.length) return outs;
  // (Each count as often as counts near it are met: the outcomes stay equally likely for everything that reads them.)
  const weights = bandWeights(counts, mapStackRange(w.creatures[o.subid]), Math.floor((s.day - 1) / 7));
  return outs.flatMap((x, k) => Array.from({ length: Math.max(1, Math.round(weights[k] * BAND_PARTS)) }, () => x));
}
/**
 * PL_BANDPRIOR=1 (off after its games, below: every count of a band as likely as another): where in its band a guard's
 * count lies. A player is shown "a pack" for 20 to 49, and the plan priced the fight at four counts spread over the
 * band, a quarter each. But a stack the map leaves random is drawn from its creature's own range (CRTRAITS and the
 * HotA mod, create.ts mapStackRange: 16 to 30 Wolf Riders, 12 to 20 Iron Golems, 8 to 16 Sea Witches) and grows a
 * tenth a week, so a pack of Wolf Riders in the first week is 20 to 30, never 49, while "lots" of Iron Golems are
 * never 10. Only a count the map's maker set may lie anywhere. The 228 bundled maps on day 1 (26,457 guards,
 * packages/sim/src/_probe/monstercounts.ts): four counts in five lie in their creature's range; of the packs 56% are
 * nearest the band's lowest count and 5% nearest its highest; and in tools/ai/bench (16 maps, 28 days) the guard fights
 * the plan gave 0.7 to 0.9 were won 55 times of 56. A fight priced at a count that is never there is a fight not
 * taken: 5 guard fights a seat in four weeks, the main hero at level 7 where a person's is at 9 to 12.
 * So each count weighs by how likely a count near it is (it stands for the counts nearer to it than to the next):
 * with the chance the stack was left random, the creature's range as grown by now where it meets the band; else the
 * whole band evenly. That chance is Bayes' from the share of the range that shows as this band (a range that barely
 * reaches the band makes a set count the likelier reading) against SET, the share of stacks whose count is set (one
 * in five on those maps), and SET_BAND, the chance a set count falls in a given band.
 * Its games (2026-11-26, 16 maps x 28 days, three seeds, the same seat with and without, 180 seats each): power at the
 * end -893 [90%: -5,538 .. +3,765], fights lost to guards a seat +0.06 [+0.01 .. +0.11]; with every seat on it 11
 * guard fights lost against 5, 9 of them by day 14 against 1, 7 of them the main hero's against 2, armies -11% on day
 * 7 and -10% on day 14. The counts are read truer and the play is worse: a count taken for low that is high costs the
 * army, one taken for high that is low costs a day, and the price of a main army lost in the second week is not yet
 * in the fight's value (ROADMAP). Off until it is.
 */
const BAND_PRIOR = env("PL_BANDPRIOR") === "1";
const [SET, SET_BAND] = [Number(env("PL_BANDSET") ?? 0.2), 0.3];
/** How many outcomes a band's counts are spread over by their weights; every count at least one, so that none is out of sight. */
const BAND_PARTS = 20;
export function bandWeights(counts: number[], range: [number, number], weeks: number): number[] {
  const [low, top] = [counts[0], counts[counts.length - 1]];
  const grown = (n: number) => Math.floor(n * 1.1 ** weeks);
  const [from, to] = [Math.max(low, grown(range[0])), Math.min(top, grown(range[1]))];
  const span = (k: number) => [k ? (counts[k - 1] + counts[k]) / 2 : low - 0.5, k < counts.length - 1 ? (counts[k] + counts[k + 1]) / 2 : top + 0.5];
  const part = (k: number, a: number, b: number) => Math.max(0, Math.min(span(k)[1], b + 0.5) - Math.max(span(k)[0], a - 0.5)) / (b - a + 1);
  const shows = to >= from ? (to - from + 1) / Math.max(1, grown(range[1]) - grown(range[0]) + 1) : 0;
  const random = ((1 - SET) * shows) / ((1 - SET) * shows + SET * SET_BAND);
  return counts.map((_c, k) => (random > 0 ? random * part(k, from, to) : 0) + (1 - random) * part(k, low, top));
}
/** The fight at each of a band's counts (monsterOutcomes). */
function countOutcomes(s: AdventureState, w: World, h: Hero, o: AdvObject, counts: number[]): Outcome[] {
  const play = (k: number) => fightOutcome(s, w, h, splitMonster(s, w, h, { ...o, amount: counts[k] }), o.id);
  const odds = seatOn(BAND_ODDS, h.owner, "BANDODDS");
  if (!ENDS || counts.length < 3) return ascending(counts.length, play, armyGold(w, h.army), !odds);
  // (The band's ends played, its middle read between them when both ends are won: two fights for four. FR_BANDENDS=0:
  // all four played, the lowest first.)
  const first = play(0);
  if (!first.win) return odds ? ascending(counts.length, (k) => (k === 0 ? first : play(k)), armyGold(w, h.army), false) : counts.map((_c, k) => (k ? { win: false, lost: armyGold(w, h.army), share: 1, xp: 0 } : first));
  const last = play(counts.length - 1);
  if (!last.win) return ascending(counts.length, (k) => (k === 0 ? first : k === counts.length - 1 ? last : play(k)), armyGold(w, h.army), !odds);
  const mid = (k: number): Outcome => {
    const f = (counts[k] - counts[0]) / (counts[counts.length - 1] - counts[0]);
    const at = (a: number, b: number) => a + (b - a) * f;
    const out: Outcome = { win: true, lost: at(first.lost, last.lost), share: at(first.share, last.share), xp: at(first.xp, last.xp), dealt: at(first.dealt ?? 0, last.dealt ?? 0) };
    // (Its chance and a win's losses read between the ends' as well: PL_BANDODDS.)
    if (odds && first.p !== undefined && last.p !== undefined && first.clean !== undefined && last.clean !== undefined) (out.p = at(first.p, last.p)), (out.clean = at(first.clean, last.clean));
    return out;
  };
  return counts.map((_c, k) => (k === 0 ? first : k === counts.length - 1 ? last : mid(k)));
}
const ENDS = env("FR_BANDENDS") !== "0";

/**
 * Outcomes over rising counts, played from the fewest: once one is lost, the larger counts are lost too and aren't
 * played (FR_MONO=0 plays them all). A lost fight costs the whole army.
 */
const MONO = env("FR_MONO") !== "0";
function ascending(n: number, play: (k: number) => Outcome, whole: number, mono = true): Outcome[] {
  const out: Outcome[] = [];
  for (let k = 0; k < n; k++) {
    if (MONO && mono && k && !out[k - 1].win) out.push({ win: false, lost: whole, share: 1, xp: 0 });
    else out.push(play(k));
  }
  return out;
}

/** The same for stacks seen by their bands (a garrison's), all at the same point of their bands. */
export function bandedOutcomes(s: AdventureState, w: World, h: Hero, stacks: ArmySlot[], object: number): Outcome[] {
  if (!stacks.some((x) => bandTop(x.count) !== x.count)) return [fightOutcome(s, w, h, stacks, object)];
  const at = (q: number) => stacks.map((x) => {
    const top = bandTop(x.count);
    if (top === x.count) return { ...x };
    const low = bandLow(top);
    return { ...x, count: Math.round(low + q * (top - low)) };
  });
  const qs = [0, 1 / 3, 2 / 3, 1];
  return ascending(qs.length, (k) => fightOutcome(s, w, h, at(qs[k]), object), armyGold(w, h.army), !seatOn(BAND_ODDS, h.owner, "BANDODDS"));
}

/**
 * The hero against stacks a player sees only by their bands (a garrison's: "Elementals, lots"), played for counts
 * spread over the bands (all stacks at the bottom, a third, two thirds, the top) and won when 3 of the 4 are: a break
 * risked when it most likely goes well (2026-11-03, Province: three stacks of 25 Elementals shown as "lots").
 * Losses are the mean, a lost one costing the whole army. Stacks whose counts aren't a band's middle are exact.
 */
export function againstBanded(s: AdventureState, w: World, h: Hero, stacks: ArmySlot[], object: number): Outcome {
  if (!stacks.some((x) => bandTop(x.count) !== x.count)) return fightOutcome(s, w, h, stacks, object);
  const at = (q: number) => stacks.map((x) => {
    const top = bandTop(x.count);
    if (top === x.count) return { ...x };
    const low = bandLow(top);
    return { ...x, count: Math.round(low + q * (top - low)) };
  });
  const outs = [0, 1 / 3, 2 / 3, 1].map((q) => fightOutcome(s, w, h, at(q), object));
  const wins = outs.filter((x) => x.win);
  const mean = (f: (x: Outcome) => number) => outs.reduce((a, x) => a + f(x), 0) / outs.length;
  return { win: wins.length >= 3, lost: mean((x) => x.lost), share: mean((x) => x.share), xp: wins.length ? wins.reduce((a, x) => a + x.xp, 0) / wins.length : 0 };
}

/** The hero attacking a rival hero in the field. */
export const againstHero = (s: AdventureState, w: World, h: Hero, e: Hero): Outcome => fightOutcome(s, w, h, e.army.filter((x): x is ArmySlot => !!x), -1, false, { hero: e, owner: e.owner });

/** The hero laying siege to a town (its garrison hero, or its garrison, behind its walls). */
export function againstTown(s: AdventureState, w: World, h: Hero, o: AdvObject, keeper?: Hero): Outcome {
  const stacks = siegeStacks(s, w, o, keeper);
  if (!stacks.length) return { win: true, lost: 0, share: 0, xp: 0 };
  // (A hero in the gate and one up: the two battles in turn, townOutcomes; taken at FORESEE_WIN on the chance of both.)
  const two = gateAndUp(s, w, o, keeper, h.owner);
  if (two) {
    const live = (a: (ArmySlot | null)[]) => a.filter((x): x is ArmySlot => !!x && x.count > 0);
    const before = armyGold(w, h.army);
    const a = fightOutcome(s, w, h, live(two[0].army), -1, false, { hero: two[0], owner: two[0].owner });
    if (!a.win) return a;
    const ca = a.clean ?? a.share;
    const b = fightOutcome(s, w, after(h, ca), live(two[1].army), o.id, false, { hero: two[1], owner: two[1].owner, town: o });
    const p = (a.p ?? 1) * (b.p ?? (b.win ? 1 : 0));
    const clean = 1 - (1 - ca) * (1 - (b.clean ?? b.share));
    const xp = a.xp + (b.win ? b.xp : (b.gain ?? 0));
    const dealt = (a.dealt ?? 0) + (b.dealt ?? 0);
    if (!b.win || p < FORESEE_WIN) return { win: false, lost: before, share: 1, xp: 0, dealt, p, risk: p * clean + (1 - p), clean, gain: xp };
    const share = p * clean + (1 - p);
    return { win: true, p, clean, lost: before * share, share, xp, dealt };
  }
  return fightOutcome(s, w, h, stacks, o.id, false, { hero: keeper, owner: o.owner, town: o });
}

/**
 * What a siege of town `o` meets, as the battle itself composes it (combat.ts): a garrison hero's army; a visiting hero's
 * army with the garrison's troops joined to it, the strongest first, swapped in for weaker stacks of its own when full
 * (mergeGarrisonOnSiege); with no hero, the garrison. (Before, a visiting keeper's own army alone: Darwin's Prize seed
 * 2 day 87, 2026-11-06, objective run: a level-1 hero with 127,000 besieged a town held by a hero of 110,000 and a
 * garrison of 39,000; the playouts, against the hero's army alone, won 4 of 4 at a third lost, and the siege lost
 * everything in 16 rounds.)
 */
export function siegeStacks(s: AdventureState, w: World, o: AdvObject, keeper?: Hero): ArmySlot[] {
  const live = (a: (ArmySlot | null)[]) => a.filter((x): x is ArmySlot => !!x && x.count > 0);
  if (!keeper) return live(o.town!.garrison);
  if (keeper.garrison === o.id || s.heroes.some((x) => !x.removed && x.garrison === o.id)) return live(keeper.army);
  const army: (ArmySlot | null)[] = keeper.army.map((x) => (x && x.count > 0 ? { ...x } : null));
  const worth = (a: ArmySlot) => a.count * (w.creatures[a.creature]?.aiValue ?? 0);
  for (const a of live(o.town!.garrison).sort((x, y) => worth(y) - worth(x))) {
    const same = army.findIndex((x) => x?.creature === a.creature);
    const free = army.findIndex((x) => !x);
    if (same >= 0) army[same]!.count += a.count;
    else if (free >= 0) army[free] = { ...a };
    else {
      let weak = -1;
      army.forEach((x, k) => {
        if (x && worth(x) < worth(a) && (weak < 0 || worth(x) < worth(army[weak]!))) weak = k;
      });
      if (weak >= 0) army[weak] = { ...a };
    }
  }
  return live(army);
}

/** PL_TWOFIGHTS=0: a town with a hero in its gate and another up in its garrison is one siege of the stronger of the two (as before 2026-11-26). */
const TWO_FIGHTS = env("PL_TWOFIGHTS") !== "0";
/**
 * The two heroes a town is fought for against, when one stands in its gate (or is home by then: `keeper`,
 * defenders.ts) and another is up in its garrison: the one in the gate first, before the walls, then the one up behind
 * them (combat.ts fightHero and siege: two battles, the town falling with the second).
 */
export function gateAndUp(s: AdventureState, w: World, o: AdvObject, keeper: Hero | undefined, by: number): [Hero, Hero] | undefined {
  if (!seatOn(TWO_FIGHTS, by, "TWOFIGHTS")) return undefined;
  const up = s.heroes.find((x) => !x.removed && x.garrison === o.id);
  if (!up) return undefined;
  const gate = visitTile(w, o);
  const guest = keeper && keeper.id !== up.id ? keeper : s.heroes.find((x) => !x.removed && x.owner === o.owner && x.garrison === undefined && w.index(x.x, x.y, x.z) === gate);
  return guest && guest.army.some((x) => x && x.count > 0) ? [guest, up] : undefined;
}
/** The hero with what a won fight leaves of its army (each stack by the share lost, one creature at least). */
const after = (h: Hero, share: number): Hero => ({ ...h, army: h.army.map((x) => (x && x.count > 0 ? { ...x, count: Math.max(1, Math.round(x.count * (1 - share))) } : x)) });

/**
 * A rival's town over its outcomes, as rivalOutcomes gives a single battle's: held by a hero in the gate and one up,
 * the two battles in turn, the second with what the first leaves (the chance their product, the bar on that); else
 * the one siege of what holds it (siegeStacks). Carpe Diem, 2026-11-26: Green's main army of 8,815 was sent at a town
 * at a foreseen 0.45, the chance of a siege of the hero in the gate alone; it beat that hero before the walls at half
 * its army, and the hero up in the garrison, behind them, took the rest.
 */
export function townOutcomes(s: AdventureState, w: World, h: Hero, o: AdvObject, keeper: Hero | undefined, bar = 0): Outcome[] {
  const live = (a: (ArmySlot | null)[]) => a.filter((x): x is ArmySlot => !!x && x.count > 0);
  const two = gateAndUp(s, w, o, keeper, h.owner);
  if (!two) return rivalOutcomes(s, w, h, siegeStacks(s, w, o, keeper), o.id, { hero: keeper, owner: o.owner, town: o }, bar);
  const [guest, up] = two;
  const a = rivalOutcomes(s, w, h, live(guest.army), -1, { hero: guest, owner: guest.owner });
  const wonA = a.find((x) => x.win);
  const lostA = a.find((x) => !x.win);
  const before = armyGold(w, h.army);
  const pA = a.filter((x) => x.win).length / Math.max(1, a.length);
  const b = wonA ? rivalOutcomes(s, w, after(h, wonA.share), live(up.army), o.id, { hero: up, owner: up.owner, town: o }) : [];
  const wonB = b.find((x) => x.win);
  const lostB = b.find((x) => !x.win);
  const pB = b.filter((x) => x.win).length / Math.max(1, b.length);
  const p = pA * pB;
  const under = p < bar && seatOn(!BAR_DEALT, h.owner, "BARDEALT");
  const wins = wonA && wonB && p >= bar ? Math.round(p * SPREAD) : 0;
  const atB = wonA ? Math.min(SPREAD - wins, Math.round(pA * (1 - pB) * SPREAD)) : 0;
  const win: Outcome | undefined = wonA && wonB ? { win: true, lost: wonA.lost + wonB.lost, share: Math.min(1, (wonA.lost + wonB.lost) / Math.max(1, before)), xp: wonA.xp + wonB.xp, dealt: (wonA.dealt ?? 0) + (wonB.dealt ?? 0), p } : undefined;
  const loseB: Outcome = { win: false, lost: before, share: 1, xp: 0, dealt: under ? 0 : (wonA?.dealt ?? 0) + (lostB?.dealt ?? 0), p };
  const loseA: Outcome = { win: false, lost: before, share: 1, xp: 0, dealt: under ? 0 : (lostA?.dealt ?? 0), p };
  return Array.from({ length: SPREAD }, (_, k) => (k < wins ? win! : k < wins + atB ? loseB : loseA));
}
