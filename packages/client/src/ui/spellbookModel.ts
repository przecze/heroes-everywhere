// The spellbook's rules, for both its drawings (ui/spellbook.ts, the book; ui/mobileSpellbook.ts, phones): which spells a
// tab and page show and in what order, the frame round each, what a tap does, the tab and page remembered, a spell
// hotkey's pick. No drawing here; test/spellbookModel.test.ts checks it.
import type { School, SpellInfo } from "@heroes/core";
import { tr, type Text } from "../i18n/index.ts";

export interface SpellbookOptions {
  spells: SpellInfo[];
  mana: number;
  /** Which spells are combat spells (others are adventure spells). */
  isCombat: (sp: SpellInfo) => boolean;
  /** Start on the combat or the adventure spells. */
  combat: boolean;
  cost: (sp: SpellInfo) => number;
  /** Mastery text ("Basic"...) for the level line. */
  mastery: (sp: SpellInfo) => number;
  /** The caster's mastery of one school (picks which school's frame a many-school spell gets). */
  schoolLevel?: (sp: SpellInfo, school: School) => number;
  /** Why it can't be cast now (shown when clicked), or null. */
  blocked: (sp: SpellInfo) => Text | null;
  /** A spell of the other kind (a battle spell on the map, a map spell in a battle): a click shows its description, not a refusal (VCMI's SpellArea::clickPressed). */
  wrongKind?: (sp: SpellInfo) => boolean;
  /** Right-click: the spell's description. */
  describe: (sp: SpellInfo) => Text;
  onMessage: (text: Text) => void;
  /** A spell hotkey pressed (spellHotkeys.ts): this spell picked without opening the book, or refused with the book's reason. */
  pick?: number;
}

/** Tab frames in SPELTAB.DEF and the order of the click areas on the right edge. */
export const TAB_FRAME: (School | "all")[] = ["air", "fire", "water", "earth", "all"];
export const TAB_AREA: [School | "all", number][] = [["air", 0], ["earth", 57], ["fire", 116], ["water", 176], ["all", 236]];
export const SCHOOL_PICTURE: Record<School, number> = { air: 0, fire: 1, water: 2, earth: 3 };

/** Which school's frame a spell gets and in what mastery: the open school's tab, or (on the
 * "all" tab) the first of its schools in which the caster has the best mastery (VCMI's getSpellSchoolLevel). */
export function spellBorder(o: Pick<SpellbookOptions, "mastery" | "schoolLevel">, sp: SpellInfo, tab: School | "all"): [School, number] | null {
  const level = Math.max(0, Math.min(3, o.mastery(sp)));
  if (tab !== "all") return [tab, level];
  if (!sp.schools.length) return null;
  const level1 = o.schoolLevel;
  const best = level1 ? sp.schools.find((sc) => level1(sp, sc) >= level) : undefined;
  return [best ?? sp.schools[0], level];
}

/** SKILLLEV.TXT's short forms (lines 4-6), for the level line "1st lev/Exp". */
export const MASTERY_SHORT = ["", "Bas", "Adv", "Exp"];

/** VCMI's SpellSchool order (ANY -1): which way a page turns when the school changes, and the order spells with equal levels sort in. */
export const SCHOOL_RANK: Record<School | "all", number> = { all: -1, air: 0, fire: 1, water: 2, earth: 3 };

/** The tab and page the book was closed on, one each for the map and the battle (VCMI's spellbookLastTab / Page). */
export const lastOpen: Record<"map" | "battle", { school: School | "all"; page: number }> = { map: { school: "all", page: 0 }, battle: { school: "all", page: 0 } };

/** VCMI's SpellbookSpellSorter: level, then the schools in their order (a spell of an earlier school first), then the name. */
export function bookOrder(a: SpellInfo, b: SpellInfo): number {
  if (a.level !== b.level) return a.level - b.level;
  for (const sc of ["air", "fire", "water", "earth"] as School[]) {
    const x = a.schools.includes(sc);
    if (x !== b.schools.includes(sc)) return x ? -1 : 1;
  }
  return a.name.localeCompare(b.name);
}

/** The spells a tab shows (combat or adventure ones, of one school or all), in the book's order. */
export function bookSpells(o: Pick<SpellbookOptions, "spells" | "isCombat">, combat: boolean, school: School | "all"): SpellInfo[] {
  return o.spells.filter((sp) => o.isCombat(sp) === combat && (school === "all" || sp.schools.includes(school))).sort(bookOrder);
}

/** The castable spells of a kind, in the book's order (the touch layout's quick buttons). */
export function readySpells(o: Pick<SpellbookOptions, "spells" | "isCombat" | "blocked">, combat: boolean): SpellInfo[] {
  return o.spells.filter((sp) => o.isCombat(sp) === combat && !o.blocked(sp)).sort(bookOrder);
}

/** Which way the page turns going from one tab to another (VCMI selectSchool: left for a later school, right for an earlier one). */
export function turnTo(from: School | "all", to: School | "all"): -1 | 1 {
  return SCHOOL_RANK[from] < SCHOOL_RANK[to] ? -1 : 1;
}

/** A tap on a spell: what to say instead of casting it (a spell of the other kind: its description; one that can't
 * be cast now: why, `blocked` as it was when drawn), or null to cast it. */
export function tapSays(o: Pick<SpellbookOptions, "wrongKind" | "describe">, sp: SpellInfo, blocked: Text | null): Text | null {
  if (o.wrongKind?.(sp)) return o.describe(sp);
  return blocked || null;
}

/** A spell hotkey (the book not opened): the spell, or null with the reason said (`onMessage`). */
export function hotkeyPick(o: SpellbookOptions, id: number): SpellInfo | null {
  const sp = o.spells.find((x) => x.id === id);
  const why = !sp ? tr("The hero doesn't know that spell.") : o.blocked(sp);
  if (why) return void o.onMessage(why), null;
  return sp ?? null;
}
