// How the computer plays a map, drawn (aiMaps.ts has the words): a dot in the grade's colour and the text after it.
// One drawing for the desktop card (the short words beside "Scenario Description:", the rest on a click or a held
// press) and the phone's card (the whole line above the description; a tap tells what the test games saw).
import { Container, Graphics } from "pixi.js";
import type { AiGrade, AiMapNote } from "../../aiMaps.ts";
import { fmt } from "../../i18n/index.ts";
import { WHITE } from "../../text.ts";
import { infoArea } from "../dialogs.ts";
import { label } from "../kit.ts";
import type { Modals } from "../modals.ts";
import { type Standing, STANDING_PAINT } from "./standing.ts";

/** A grade as a standing, for its colour: well = can (green), slow = have (gold), weak = not now (red). */
const GRADE: Record<AiGrade, Standing> = { good: "can", slow: "have", weak: "notNow" };

/**
 * The note as a row: the dot, then `whole` ? the line (wrapped at `wrap`) : the short words. `k` scales it (a phone's
 * 1.25). A click, a tap or a held press on it tells the whole of it, with what the test games saw.
 */
export function aiMapLine(modals: Modals, note: AiMapNote, o: { font: "smalfont" | "medfont"; k?: number; whole?: boolean; wrap?: number }): Container {
  const k = o.k ?? 1;
  const row = new Container({ label: `ai map note: ${note.grade}` });
  const r = o.font === "smalfont" ? 4 : 5;
  const text = label(o.whole ? note.line : note.short, o.font, WHITE, "left", o.wrap ? Math.floor((o.wrap - (2 * r + 5) * k) / k) : undefined);
  text.position.set(2 * r + 5, 0);
  row.addChild(new Graphics().circle(r, r + (o.font === "smalfont" ? 2 : 3), r).fill(STANDING_PAINT[GRADE[note.grade]]).stroke({ width: 1, color: 0x000000, alpha: 0.6 }), text);
  row.scale.set(k);
  infoArea(modals, row, 0, () => (note.detail ? fmt`${note.line}\n\n${note.detail}` : note.line));
  return row;
}
