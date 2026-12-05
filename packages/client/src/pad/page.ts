// The page's own layers under a controller (pad/index.ts): ☰ and its views, Feedback, a reply's box: what the d-pad
// frames there and where the focus starts, the same for every HTML window of the platform.
import { track } from "../usage.ts";

/**
 * A box of the page's own over the game that wants an answer (a reply "From the agent"): until it has one the controller
 * is in it alone, the focus on its answer, and ○ gives that answer too (2026-11-21, a controller and no mouse:
 * "there is no way for me to close the from the agent pop-up").
 */
export const popup = () => document.querySelector<HTMLElement>(".replies");
export const popupAnswer = () => popup()?.querySelector<HTMLButtonElement>(".gotIt") ?? null;

/**
 * The page's own layers (☰ and its views, Feedback; The owner 2026-11-17 "open platform menu with dpad navi"): the d-pad
 * frames what can be pressed there and is not covered, the same for every HTML window of the platform.
 */
/** On the page's layers the focus starts on the first thing (top, then left), or where it was the last time. */
export function pageStart() {
  const answer = popupAnswer();
  if (answer) return { key: popup(), at: answer.getBoundingClientRect() };
  const first = pageTargets().sort((a, b) => a.top - b.top || a.left - b.left)[0] ?? null;
  return { key: "page", at: first };
}
export function pageTargets(): DOMRect[] {
  return (pageMemo ??= (queueMicrotask(() => (pageMemo = null)), findPageTargets())).slice();
}
/** The page's targets for this pass (a tick asks several times: the focus, its start, the hint), found once. */
let pageMemo: DOMRect[] | null = null;
function findPageTargets(): DOMRect[] {
  const out: DOMRect[] = [];
  for (const el of (popup() ?? document).querySelectorAll<HTMLElement>("button, a[href], input, select, textarea, summary, [role=button], [tabindex]:not([tabindex='-1'])")) {
    const r = el.getBoundingClientRect();
    if (r.width < 6 || r.height < 6 || r.right < 0 || r.bottom < 0 || r.left > innerWidth || r.top > innerHeight) continue;
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!top || !(top === el || el.contains(top))) continue;
    if ((el as HTMLButtonElement).disabled) continue;
    out.push(r);
  }
  return out;
}


export const openMenu = () => document.getElementById("menuToggle")?.click();
export const feedbackSend = () => document.querySelector<HTMLButtonElement>("#feedback.open form:not([hidden]) button[type=submit]");

/**
 * L2 + R3 on every screen: a voice note to Feedback (2026-10-27: with a controller notes are spoken, not typed).
 * Pressed again while it listens: sends what was said, or gives up when nothing was. Where the browser can't record,
 * Feedback's own fallback opens the box with the picture (feedback/button.ts); how often is counted (`pad:mic:*`).
 */
export function voiceFeedback() {
  const note = document.getElementById("voiceNote");
  if (note) {
    const send = note.querySelector<HTMLButtonElement>(".vnSend");
    return void (send && !send.hidden ? send : note.querySelector<HTMLButtonElement>(".vnCancel"))?.click();
  }
  if (!navigator.mediaDevices?.getUserMedia) track("pad:mic:none");
  (document.getElementById("fbVoice") ?? document.getElementById("fbToggle"))?.click();
}

