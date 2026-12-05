// The colours we draw with ourselves (lines, frames, glyphs, marks), by what each means. The original's own art needs
// none of this; these are for the plates, cards and marks around it. A drawing names the meaning, never the number
// (2026-11-11: "colour semantics should be fixed in code"; the same rule as blocks/standing.ts, which holds the
// colours of have / can / not now / never). Text colours are text.ts's WHITE and YELLOW.

/** The gold line: round a plate or a card, between a window's parts, a slider's knob. */
export const TRIM = 0xc9a046;
/** The same line where it should hardly show (a number's box, a strip's edge). */
export const TRIM_FAINT = 0x7a5d30;
/** The original's selection frame: the one picked of several (a hero, a creature, a skill, a spell, a bonus). */
export const PICKED = 0xffff00;
/** Battle: where the finger aims, the loupe, whose turn it is. */
export const AIM = 0xffd34a;
/** A glyph we draw ourselves (an arrow, a spinner, the quick-stack squares): the text's yellow. */
export const GLYPH = 0xe5d77b;
/** Lit: the active stack's own hexes, a button held down, the wall part aimed at. */
export const LIT = 0xffe070;
/** Battle: what the blow would hit. */
export const THREAT = 0xff4030;
/** Today on the week's strip; the piece being arranged on the HUD. */
export const BRIGHT = 0xffe78c;
