// The New AI's goal graph (design: "New AI: the goal graph", docs/fresh-ai.md). Every step a hero can take is
// described by what it brings, in quantities (describe.ts: resources, a mine's daily output, experience, troops, what a
// way through opens, a town, a rival beaten, the shroud seen), and the kingdom's goals price those quantities in one
// currency, gold-equivalent now:
//
//   the plan    (economy.ts: the towns' next buildings) prices resources, more while it is short of one;
//   the level   (the main hero's) prices experience;
//   the army    prices troops gained and lost;
//   the reach   prices what a guard, a gate or a boat opens and the shroud seen;
//   the towns   price a town taken or held;
//   the rivals  price a rival hero beaten;
//   the places  price what the older tables (aiPlaces.ts) still give as one number.
//
// A step's worth is the sum over the goals it serves, and its reasons are those parts, largest first (the AI diary
// prints them). So a new provider of something a goal needs (a sulfur mine the shroud reveals while the plan waits on
// sulfur) moves up by itself, with no rule written for it: its price comes from the goal.
import { XP_MAIN, XP_OTHER } from "../xpWorth.ts";
import type { AdventureState, Hero } from "../types.ts";
import type { World } from "../world.ts";
import type { PathNode } from "../movement.ts";
import type { Danger } from "./danger.ts";
import { env } from "./mind.ts";

/** What a step brings (a descriptor's answer). All optional; troops and losses in gold (the creatures' prices). */
export interface Gives {
  /** Resources taken at once. */
  res?: number[];
  /** A day's resources from a mine flagged (counted for MINE_DAYS). */
  daily?: number[];
  /** Experience. */
  xp?: number;
  /** Troops lost on the way in (a fight's). */
  lost?: number;
  /** Troops gained: a garrison taken, a dwelling's creatures, a load brought to the main hero. */
  troops?: number;
  /** What a way through opens beyond (unlock.ts), gold-equivalent. */
  opens?: number;
  /** A town taken, or one of ours held. */
  town?: number;
  /** A rival hero beaten: its army and the kill. */
  rival?: number;
  /** Unexplored tiles seen. */
  sight?: number;
  /** Primary skills gained: attack, defense, power, knowledge (a shrine's, an artifact's). */
  primary?: number[];
  /** Artifacts, skills and spells, already in gold for the hero who gets them (things.ts prices them by the goals). */
  gear?: number;
  /** Spell points. */
  mana?: number;
  /** Movement points today (or this week: the Stables'). */
  move?: number;
  /** Luck and morale until the next battle. */
  boost?: number;
  /** Gold-equivalent from the older tables (aiPlaces.ts), not yet broken into quantities. */
  worth?: number;
  /** What it does for the map's special victory (victory.ts), gold-equivalent. */
  victory?: number;
}

/** The goals' prices for one hero today. */
export interface Goals {
  /** The plan's price of each resource (gold 6). */
  res: number[];
  /** A point of experience. */
  xp: number;
  /** A gold of troops lost. */
  loss: number;
  /** An unexplored tile seen. */
  sight: number;
  /** Days a mine's output counts for. */
  mineDays: number;
  /** What the plan is saving for (the reason given for resources). */
  plan?: string;
  /** A point of each primary skill (attack, defense, power, knowledge) for this hero: a share of the army it leads. */
  prim: number[];
  /** A spell point. */
  mana: number;
  /** A movement point. */
  move: number;
  /** A point of luck or morale for the next battle. */
  boost: number;
}

/** What the hero's own strength is (for the primary skills it gains): its army in gold, a spellbook. */
export interface Bearer {
  army: number;
  book: boolean;
  maxMovement: number;
}

export { XP_MAIN, XP_OTHER };
/** Gold a lost creature costs, per gold of its price. */
export const LOSS = Number(env("FR_LOSS") ?? 1);
/** Days a mine is counted for. */
export const MINE_DAYS = Number(env("FR_MINEDAYS") ?? 25);
/** Worth of an unexplored tile seen. */
export const FOG = Number(env("FR_FOG") ?? 10);

/**
 * A point of attack or defense is worth this share of the army it leads (HotA: 5% damage dealt or 2.5% taken per
 * point of difference, about 3% of the fights' outcome), kept for HOLD times its size (the army grows; the point
 * stays). Power and knowledge for a hero who casts: half that (the spells' damage and the mana for them); for one
 * with no spellbook, a tenth.
 */
export const PRIM = (env("FR_PRIM") ?? "0.03,0.03,0.015,0.01").split(",").map(Number);
export const HOLD = Number(env("FR_HOLD") ?? 1.5);
/** A day of the main hero's walking (gold), of another hero's: the movement points' price. */
export const DAY_MAIN = Number(env("FR_DAYMAIN") ?? 2500);
export const DAY_OTHER = Number(env("FR_DAYOTHER") ?? 600);
/** A point of luck or morale in the next battle: this share of the army (a sixth of one stack's blows doubled or a turn more). */
export const BOOST = Number(env("FR_BOOST") ?? 0.02);

export function goalsFor(main: boolean, worth: number[], plan?: string, hero?: Bearer): Goals {
  const army = hero?.army ?? 0;
  const book = hero?.book ?? false;
  const prim = PRIM.map((k, i) => (main ? 1 : 0.2) * army * HOLD * k * (i < 2 ? 1 : book ? 1 : 0.1));
  const move = (main ? DAY_MAIN : DAY_OTHER) / Math.max(1000, hero?.maxMovement ?? 1500);
  return { res: worth, xp: main ? XP_MAIN : XP_OTHER, loss: LOSS, sight: FOG, mineDays: MINE_DAYS, plan, prim, mana: book ? (main ? 10 : 3) : 0, move, boost: main ? BOOST * army : 0 };
}

/** A fight's own part: the experience less the troops it costs. */
export const fightPart = (g: Goals, x: Gives) => (x.xp ?? 0) * g.xp - (x.lost ?? 0) * g.loss;

/** What a lost fight costs besides the army: the hero to hire again, the days to bring it back (FR_STAKE). */
export const STAKE = Number(env("FR_STAKE") ?? 5000);

/**
 * A fight's worth over the outcomes it may have (fight.ts: the counts its band allows, equally likely): a win brings
 * its experience less its losses, and the prize (what the guard keeps us from); a loss costs the stake (the army, at
 * the price of troops lost, and the hero's way back). Weighed as a player weighs a risk, by the share of the kingdom it
 * puts at stake (the certainty equivalent of the kingdom's worth `wealth` under a logarithmic utility, the Kelly
 * criterion's): a sure fight is worth its mean, a one-in-four chance of losing the army that is half the kingdom is
 * worth taking only for a prize as big as the kingdom. Without `wealth`, the plain mean.
 */
export function expected(g: Goals, outs: { win: boolean; xp: number; lost: number; dealt?: number }[], prize: number, stake: number, wealth?: number, damage = 0): number {
  const n = Math.max(1, outs.length);
  // (`damage`: what a gold of the rival's army lost is worth to us, won or lost: the owner, 2026-11-06, "valuing battles also
  // by the damage they cause", a losing siege that strips the rival for the next army's attack.)
  const gain = (o: { win: boolean; xp: number; lost: number; dealt?: number }) => (o.win ? fightPart(g, o) + prize : -stake) + (o.dealt ?? 0) * damage;
  if (!wealth) return outs.reduce((a, o) => a + gain(o), 0) / n;
  const W = Math.max(wealth, stake * 1.05);
  const u = outs.reduce((a, o) => a + Math.log(Math.max(0.01, 1 + gain(o) / W)), 0) / n;
  return W * (Math.exp(u) - 1);
}

/** Each goal's part of a step's worth, in a fixed order (the fight first). */
export function parts(g: Goals, x: Gives): [string, number][] {
  const out: [string, number][] = [];
  if (x.xp || x.lost) out.push(["level", fightPart(g, x)]);
  if (x.res) out.push([g.plan ? `plan (${g.plan})` : "plan", x.res.reduce((a, n, r) => a + n * g.res[r], 0)]);
  if (x.daily) out.push([g.plan ? `plan (${g.plan})` : "plan", x.daily.reduce((a, n, r) => a + n * g.res[r] * g.mineDays, 0)]);
  if (x.primary) out.push(["skills", x.primary.reduce((a, n, i) => a + n * g.prim[i], 0)]);
  if (x.gear) out.push(["gear", x.gear]);
  if (x.mana) out.push(["skills", x.mana * g.mana]);
  if (x.move) out.push(["reach", x.move * g.move]);
  if (x.boost) out.push(["army", x.boost * g.boost]);
  if (x.worth) out.push(["places", x.worth]);
  if (x.troops) out.push(["army", x.troops]);
  if (x.town) out.push(["towns", x.town]);
  if (x.opens) out.push(["reach", x.opens]);
  if (x.rival) out.push(["rivals", x.rival]);
  if (x.sight) out.push(["reach", x.sight * g.sight]);
  if (x.victory) out.push(["victory", x.victory]);
  return out;
}

/** A step's worth: the sum of its goals' parts. */
export const price = (g: Goals, x: Gives) => parts(g, x).reduce((a, [, v]) => a + v, 0);

/** The step's reasons, largest first ("level 2400, plan (capitol) 900"). */
export function reasons(g: Goals, x: Gives): string {
  const by = new Map<string, number>();
  for (const [k, v] of parts(g, x)) by.set(k, (by.get(k) ?? 0) + v);
  return [...by].filter(([, v]) => Math.round(v)).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).map(([k, v]) => `${k} ${Math.round(v)}`).join(", ");
}

/** One hero's look at the map today (heroes.ts builds it for every step of the day). */
export interface Look {
  s: AdventureState;
  w: World;
  h: Hero;
  main: boolean;
  mainHero?: Hero;
  worth: number[];
  goals: Goals;
  /** Tiles other heroes of ours are headed for. */
  claimed: Set<number>;
  /** Fight values by guard id. */
  guards: Map<number, number>;
  danger: Danger;
  /** The hero's strength (power). */
  mine: number;
  /** Rival heroes it would attack. */
  attacks: Set<number>;
  /** Towns of ours that call the main hero home (town id -> worth of holding it). */
  calls: Map<number, number>;
  /** The town the main hero keeps within reach of today (heroes.ts heroDay): its call is a leash, not the town step's worth. */
  leashed?: number;
  /** Today's routes and the guards they pass (set once the routes are walked). */
  routes?: Map<number, PathNode>;
  through?: (i: number) => boolean;
  /** At sea: the landing tiles today's routes go on from (unlock.ts ashore); a walk to beyond one goes to it first. */
  landings?: Set<number>;
  /** Ashore: the boats (and a yard's boat spot) the routes sail from (unlock.ts voyage); a walk to beyond one goes to it first. */
  boardings?: Set<number>;
  /** A boat spot the routes sail from once a boat is ordered -> the yard of ours (its gate is a boarding too). */
  yards?: Map<number, number>;
  /** The shore tile the routes sail from by Summon Boat (unlock.ts voyage): cast there, the boat boarded. */
  summon?: number;
  /** The main hero: the tiles the other heroes are already bound for (a courier on its way to a town's troops). */
  ferry?: Set<number>;
  /** The kingdom's worth (heroes' armies, garrisons, resources, a week's income): what a fight's risk is weighed against. */
  wealth?: number;
  /** Holding a town: the walk (movement points) it is back at the gate from by tonight (heroes.ts heroDay). */
  backToday?: number;
  /** The main hero found nothing worth the walk: its own errands count (the troops at home or with a helper). */
  idle?: boolean;
}
