// The frames round a spell's picture, for both spellbook drawings (ui/spellbook.ts, ui/mobileSpellbook.ts).
import type { School } from "@heroes/core";
import { loadDef } from "../../assets.ts";

/** The frames round a spell's picture (VCMI's CSpellWindow schoolBorders): the school's colour, and
 * frame 0-3 is the caster's mastery of it (none, basic, advanced, expert), shown by the corners. */
export const SCHOOL_BORDER: Record<School, string> = { air: "splevA.def", fire: "splevF.def", water: "splevW.def", earth: "splevE.def" };

/** Loads the four school frames (missing art leaves the pictures unframed). */
export async function loadSchoolBorders() {
  const out = {} as Record<School, Awaited<ReturnType<typeof loadDef>> | null>;
  await Promise.all((Object.keys(SCHOOL_BORDER) as School[]).map(async (sc) => (out[sc] = await loadDef(SCHOOL_BORDER[sc]).catch(() => null))));
  return out;
}
