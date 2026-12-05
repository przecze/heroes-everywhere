// How well the computer players play each bundled map (an addition, EXTRAS aiMapNote; The owner, 2026-11-13: "would be nice
// to know on which maps you can expect good ai behavior ... in the new game menu, around description"). The grades
// come from the AI's census of the bundled maps, a generated file (aiMaps.json: the AI work owns it and its
// generator); this is the one place that turns an entry into words, for every layout's card. A map without an entry,
// or the switch off: nothing.
import { type Text, tr } from "./i18n/index.ts";
import { extra } from "./settings.ts";

export type AiGrade = "good" | "slow" | "weak";
export interface AiMapEntry {
  grade: AiGrade;
  /** The day the computer took its first rival town (null: none by the census's last day). */
  firstTown: number | null;
  /** Players out by the census's last day, of `players`. */
  out: number;
  players: number;
  /** Why it is weak here (only with "weak"). */
  reason?: string;
}
export interface AiMaps {
  census: { date: string; commit: string; difficulty: number; days: number; seeds: number[] };
  maps: Record<string, AiMapEntry>;
}

export interface AiMapNote {
  grade: AiGrade;
  /** The few words beside the description's heading (the desktop card: the rest on a click or a held press). */
  short: Text;
  /** The one line for the card. */
  line: Text;
  /** What the census saw, for a second line or a held press (none: nothing worth telling). */
  detail?: Text;
}

/** A weak map's reason in words, by its key (a key not known here adds nothing). */
const reasonText = (reason: string | undefined): Text | undefined =>
  reason === "portal-pocket"
    ? tr("one-way portals")
    : reason === "sea"
      ? tr("sea crossings")
      : reason === "unseen-rival"
        ? tr("rivals it does not find")
        : reason === "blocked"
          ? tr("blocked roads")
          : reason === "stuck-hero"
            ? tr("heroes that get stuck")
            : undefined;

/** The note for a map's entry (pure: the tests' way in). */
export function aiMapNoteOf(e: AiMapEntry | undefined, days: number): AiMapNote | null {
  if (!e || !["good", "slow", "weak"].includes(e.grade)) return null;
  const why = e.grade === "weak" ? reasonText(e.reason) : undefined;
  const line =
    e.grade === "good"
      ? tr("Computer players: play well on this map")
      : e.grade === "slow"
        ? tr("Computer players: slow to attack on this map")
        : why
          ? tr("Computer players: weak on this map (%1)", why)
          : tr("Computer players: weak on this map");
  const detail = typeof e.firstTown === "number" ? tr("In test games they took their first rival town around day %1.", e.firstTown) : days > 0 ? tr("In test games they took no rival town in %1 days.", days) : undefined;
  const short = e.grade === "good" ? tr("Computer: plays well") : e.grade === "slow" ? tr("Computer: slow to attack") : tr("Computer: weak here");
  return { grade: e.grade, short, line, ...(detail ? { detail } : {}) };
}

let loaded: Promise<AiMaps | null> | undefined;
const census = () => (loaded ??= import("./aiMaps.json").then((m) => m.default as unknown as AiMaps, () => null));

/** The note for the map file `file` as the map list names it (none: no entry, or the switch is off). */
export async function aiMapNote(file: string): Promise<AiMapNote | null> {
  if (!extra("aiMapNote")) return null;
  const data = await census();
  return data ? aiMapNoteOf(data.maps[file], data.census.days) : null;
}
