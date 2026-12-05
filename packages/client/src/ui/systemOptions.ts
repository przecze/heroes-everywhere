// The original System Options window (SYSOPBCK), opened: on a desktop as the original's, on a phone as its page.
// What is in it: systemOptionsParts.ts.
import { type Modals } from "./modals.ts";
import { said, type Text } from "../i18n/index.ts";
import { phoneSized } from "./screen.ts";
import { mobileSystemOptions } from "./mobileOptions.ts";
import { type SystemActions, buildSystemOptions } from "./systemOptionsParts.ts";

/** `onHint`: where the rollover texts go (the adventure map's status bar under the window). */
export async function systemOptions(modals: Modals, player: number, actions: SystemActions, onHint: (text: Text) => void = () => {}): Promise<void> {
  // Phones: the same window's parts, bigger, laid out afresh over the whole screen.
  if (phoneSized()) return mobileSystemOptions(modals, player, actions);
  let close = () => {};
  let resolve = () => {};
  const done = new Promise<void>((r) => (resolve = r));
  const finish = (fn: () => void = () => {}) => {
    onHint(said(""));
    close();
    resolve();
    fn();
  };
  const { win, buttons } = await buildSystemOptions(player, actions, onHint, finish);
  // The buttons' own letters (VCMI's settingsLoadGame... : L, S, R, M, Q), Esc / Enter Return.
  const letters: Record<string, () => void> = { l: buttons.load, s: buttons.save, r: buttons.restart, m: buttons.mainMenu, q: buttons.quit };
  close = modals.show(win, { onKey: (k) => (k === "Escape" || k === "Enter" ? finish() : letters[k.toLowerCase()]?.(), true) });
  return done;
}
