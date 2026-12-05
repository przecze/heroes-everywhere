// What a device is told once (a first-time window, a hint, a walkthrough): every such thing remembers itself here,
// under one name each. Before this, five of them kept their own localStorage key in their own file, each its own
// way; "a returning player" (whatsnew.ts onboarded) and the browser probes each listed the keys they knew of by
// hand, so a new one (the tactics hint, the Undo note) came up over a probe's taps and over a returning player's game.
// A new first-time thing adds its line to ONCE and asks `firstTime`; nothing else changes.

import { keepText, keptText } from "./kept.ts";
/** Each thing told once, and the key it is remembered under (kept as they were: devices in use have them). */
export const ONCE = {
  /** The welcome walkthrough (welcome.ts). */
  welcomed: "heroes.welcomed",
  /** The turn-the-screen note (ui/turn.ts). */
  turnNote: "heroes.turnNoteSeen",
  /** The first tactics phase explains itself (battle/bar.ts). */
  tacticsHint: "heroes.tacticsHint",
  /** What Undo is and where (battle/view.ts). */
  undoTold: "heroes.undoTold",
  /** The battle touchpad's window with its moving demo (battle/touchPad.ts). */
  padTutorial: "heroes.padTutorial2",
  /** The touchpad was used: its ghost thumb no longer shows (battle/touchLayout.ts). */
  padUsed: "heroes.padUsed",
} as const;
export type Once = keyof typeof ONCE;

/** Was it told on this device already? (No storage: never, so it is told each time.) */
export function told(what: Once): boolean {
  return !!keptText(ONCE[what]);
}

/** Remembers it as told. */
export function tell(what: Once) {
  keepText(ONCE[what], "1");
}

/** True the first time on this device, and remembered from then on. */
export function firstTime(what: Once): boolean {
  if (told(what)) return false;
  tell(what);
  return true;
}

/** Storage as a device has it that was told everything (a returning player, a probe that wants no first-time window). */
export const allTold = (): Record<string, string> => Object.fromEntries(Object.values(ONCE).map((k) => [k, "1"]));
