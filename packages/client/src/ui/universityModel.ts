// The University's (and the Seafaring Academy's, the Conflux's Magic University's) rules, for both its drawings
// (ui/markets.ts, the original's window; ui/mobileUniversity.ts, phones): the price, the price in words, the hero's level
// of a skill, how a skill's tile stands. No drawing here; test/universityModel.test.ts checks it.
import { type Hero, UNIVERSITY_COST, canPay } from "@heroes/core";
import type { Texture } from "pixi.js";
import { lang, tr, said, type Text } from "../i18n/index.ts";
import { resourceAmount } from "./resourceNames.ts";
import type { Standing } from "./blocks/standing.ts";

export interface UniversityOptions {
  hero: () => Hero;
  gold: () => number;
  skills: number[];
  learn: (skill: number) => void;
  /** Why the hero can't learn it here, gold aside (core cannotLearnSkill); null when they can. */
  why: (skill: number) => string | null;
  listen: (fn: () => void) => () => void;
  /** HotA's Seafaring Academy: three skills, which it also improves. */
  academy?: boolean;
  /** The Conflux's Magic University: its name, picture, the treasury and each school's price (gold and a resource). */
  town?: { title: Text; picture?: Texture; resources: () => number[]; cost: (skill: number) => number[] };
}

/** What learning `skill` costs (seven resources) and whether the player has it. */
export function universityPrice(o: UniversityOptions, skill: number): { cost: number[]; afford: boolean } {
  const cost = o.town?.cost(skill) ?? [0, 0, 0, 0, 0, 0, UNIVERSITY_COST];
  const have = o.town?.resources() ?? [0, 0, 0, 0, 0, 0, o.gold()];
  return { cost, afford: canPay(cost, have) };
}

/** The price in words: "2000 gold and 5 gems". */
export function priceWords(cost: number[]): Text {
  const parts = cost.map((n, i) => (n ? resourceAmount(i, n, true) : "")).filter(Boolean).reverse();
  // ("Złoto: 2000, Klejnoty: 5": no "and" between the name-first amounts.)
  return parts.length > 1 && lang() === "en" ? tr("%1 and %2", parts.slice(0, -1).join(", "), parts[parts.length - 1]) : said(parts.join(", "));
}

/** The hero's level of a skill (0 none). */
export function skillLevel(h: Hero, skill: number): number {
  return h.skills?.find(([k]) => k === skill)?.[1] ?? 0;
}

/** The level a tile teaches: Basic (the original shows Basic under every skill, even one the hero has); only HotA's
 * Seafaring Academy improves a skill the hero has. */
export function taughtLevel(o: UniversityOptions, level: number): number {
  return o.academy ? Math.min(3, level + 1) : 1;
}

/** How a skill tile stands (its strips' colour is blocks/standing.ts's): the hero already has it and can't learn more
 * of it here; it can be learnt; it could be but for the price; this hero can't learn it here at all. The original
 * (VCMI's CUniversityWindow::CItem::state) knows the first two and one red for the rest. */
export function skillStanding(o: UniversityOptions, skill: number, level: number): Standing {
  const blocked = !!o.why(skill);
  return blocked ? (level > 0 ? "have" : "never") : universityPrice(o, skill).afford ? "can" : "notNow";
}
