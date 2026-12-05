// The original combat options window (COMOPBCK), opened by the battle bar's options button: on a desktop as the
// original's, on a phone as its page. What is in it: optionsParts.ts.
import { type Modals } from "../ui/modals.ts";
import { phoneSized } from "../ui/screen.ts";
import { mobileBattleOptions } from "../ui/mobileOptions.ts";
import { said, type Text } from "../i18n/index.ts";
import { type UndoOffer, buildBattleOptions } from "./optionsParts.ts";

/** `onHint`: where the rollover texts go (the battle's console under the window). */
export async function battleOptionsWindow(modals: Modals, player: number, onHint: (text: Text) => void = () => {}, undo?: UndoOffer): Promise<void> {
  // Phones: the same window's parts, bigger, laid out afresh over the whole screen.
  if (phoneSized()) return mobileBattleOptions(modals, player, undo);
  let close = () => {};
  let resolve = () => {};
  const closed = new Promise<void>((r) => (resolve = r));
  const done = () => (onHint(said("")), close(), resolve());
  const { win } = await buildBattleOptions(player, onHint, done, undefined, undo);
  close = modals.show(win, { onKey: (k) => (k === "Escape" || k === "Enter" ? done() : undefined, true) });
  return closed;
}
