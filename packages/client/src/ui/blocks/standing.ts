// How a thing on offer stands for the player, and the one colour each standing has everywhere (the original's own:
// the Town Hall's TPTHBAR, the University's UNIV strips; The owner 2026-11-11: "colour semantics should be fixed in code").
// A window's model answers with a Standing; only this file turns one into a colour, a frame or a picture's name.

/** `have`: built, known, owned. `can`: can be had now. `notNow`: time, gold or another step will settle it.
 * `never`: not here, not for this hero, not on this map. */
export type Standing = "have" | "can" | "notNow" | "never";

export const STANDING_COLOUR: Record<Standing, "gold" | "green" | "red" | "grey"> = { have: "gold", can: "green", notNow: "red", never: "grey" };

/** The colours as paint, where the game's own pictures are missing (stand-in art). */
export const STANDING_PAINT: Record<Standing, number> = { have: 0xb08a2e, can: 0x2e7d32, notNow: 0x9b2a2a, never: 0x555555 };

/** TPTHBAR.DEF's frame (the Town Hall's bar under a tile): gold, green, red, grey. */
export const HALL_BAR_FRAME: Record<Standing, number> = { have: 0, can: 1, notNow: 2, never: 3 };

/** The University's strips. The original has no grey one (it shows red for a skill the hero can never learn here):
 * `never` is the red strip drawn without its colour. */
export const UNIVERSITY_STRIP: Record<Standing, { file: string; grey?: boolean }> = {
  have: { file: "univgold.pcx" },
  can: { file: "univgren.pcx" },
  notNow: { file: "univred.pcx" },
  never: { file: "univred.pcx", grey: true },
};

/** How faint a thing that can't be pressed or had right now is drawn (a picture, a button, a number), everywhere. */
export const OFF_ALPHA = 0.5;

/** The text of a thing that is over or out of reach (a finished quest, a choice not on offer), on the dark panels. */
export const OFF_TEXT = [150, 150, 150] as const;

/** The tint of a plate or box under a thing that can't be pressed right now. */
export const OFF_TINT = 0x707070;
