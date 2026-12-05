// Whether this tab is played with a controller (pad/index.ts): the one place that says so. On at the controller's
// first button press (the browser's `gamepadconnected`, which it fires only once a button is pressed on the page:
// a pad merely plugged in leaves the page as it was), or with `?pad=1` in the address (kept for the tab); `?pad=0`
// keeps it off for the tab. The owner 2026-11-16, playing on a phone over HDMI: nothing happened without the address switch.

const KEY = "heroes.pad";

let forced = false;
let refused = false;
try {
  const q = new URLSearchParams(location.search).get("pad");
  if (q === "1" || q === "0") sessionStorage.setItem(KEY, q);
  forced = sessionStorage.getItem(KEY) === "1";
  refused = sessionStorage.getItem(KEY) === "0";
} catch {
  // no storage (a sandboxed frame): only the first press turns it on
}

/** Played with a controller: its layer runs, the desktop layout whatever the pointer, the prompts' bar has its room. */
export const padWanted = (): boolean => forced && !away;

/**
 * The controller put down for the mouse or the keyboard (pad/index.ts putDown), picked up again at its next press: the
 * page is laid out again each time (the desktop's own layout without the controller's band and big bar, and back).
 */
let away = false;
export const padIsAway = () => away;
export function padAway(on: boolean) {
  if (away === on) return;
  away = on;
  document.body.classList.toggle("padAway", on);
  window.dispatchEvent(new Event("resize"));
}

/** `start` runs once: now if it's already wanted, else at the controller's first button press (not with `?pad=0`). */
export function whenPadWanted(start: () => void) {
  if (forced) return start();
  if (refused || typeof window === "undefined") return;
  const on = () => {
    if (forced) return;
    forced = true;
    window.removeEventListener("gamepadconnected", on);
    try {
      sessionStorage.setItem(KEY, "1");
    } catch {
      // the tab only
    }
    start();
    // Laid out again: the desktop layout and the prompts' bar's room (ui/screen.ts reads padWanted on a layout).
    window.dispatchEvent(new Event("resize"));
  };
  window.addEventListener("gamepadconnected", on);
  // A pad pressed before this page listened (the browser shows it to getGamepads already).
  if (navigator.getGamepads?.().some((p) => p?.connected)) on();
}
