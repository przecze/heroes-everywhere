// A controller's buttons as the prompts draw them (pad/index.ts): each make's own names, the d-pad's cross, the touchpad.
import { GLYPHS, type PadButton, type PadFamily } from "./buttons.ts";
import type { PadTabs } from "./index.ts";

export const ARMS = ["up", "down", "left", "right"] as const;
export type Arm = (typeof ARMS)[number];
export const isArm = (b: PadButton): b is Arm => (ARMS as readonly string[]).includes(b);

/** A button as the prompts draw it: what stands on it on the controller in hand (`of`: another make's, the catalog's). */
export const glyphOf = (b: PadButton, of: PadFamily) =>
  isArm(b) ? dpad(b) : b === "touchpad" ? TOUCHPAD : `<i class="padGlyph f-${of} g-${b}">${GLYPHS[of][b]}</i>`;
/** The touchpad's own shape, lit (2026-11-17 on End turn: "trackpad glyph integrated"), not a letter for it. */
const TOUCHPAD = `<i class="padGlyph padPad g-touchpad"><svg viewBox="0 0 30 18" width="100%" height="100%"><path d="M2 2h26l-2 11q-.6 3-3.4 3H7.4Q4.6 16 4 13z" fill="#ffd968" stroke="#5a4320" stroke-width="1.2"/></svg></i>`;
/**
 * The right stick as a stick: a cap leaning on its shaft over the round base, the R on the cap, arrows of its two ways
 * (2026-11-22: "the glyph for use your right joystick for scroll should look like a joystick ... a tilted joystick").
 */
export const STICK = `<i class="padGlyph padStick g-stick"><svg viewBox="0 0 28 28" width="100%" height="100%"><path d="M23 4l2.5 3.2h-5zM23 24l2.5-3.2h-5z" fill="#ffd968"/><ellipse cx="11" cy="22" rx="9" ry="3.6" fill="#3a2a14" stroke="#d6b05c" stroke-width="1.2"/><path d="M10 21.5L13.6 10" stroke="#8a7550" stroke-width="3.2" stroke-linecap="round"/><ellipse cx="14.5" cy="8.5" rx="7" ry="4.6" transform="rotate(-18 14.5 8.5)" fill="#4a3519" stroke="#ffd968" stroke-width="1.4"/><text x="14.5" y="11.2" text-anchor="middle" font-size="7.5" font-family="Georgia,serif" font-weight="bold" fill="#ffd968">R</text></svg></i>`;
/** A d-pad arm as Songs of Conquest draws it: the whole cross, that arm lit. */
function dpad(arm: Arm): string {
  const lit = { up: "M7 1h6v6H7z", down: "M7 13h6v6H7z", left: "M1 7h6v6H1z", right: "M13 7h6v6h-6z" }[arm];
  return `<i class="padGlyph padCross g-${arm}"><svg viewBox="0 0 20 20" width="100%" height="100%"><path d="M7 1h6v6h6v6h-6v6H7v-6H1V7h6z" fill="#6a5a44"/><path d="${lit}" fill="#ffd968"/></svg></i>`;
}

/** The tabs' row on the top edge of the window they page (PadGame.tabs), L1 and R1 at its ends. */
let tabsEl: HTMLDivElement | null = null;
export function drawTabRow(t: PadTabs | null, glyph: (b: PadButton) => string) {
  if (!tabsEl) {
    if (!t) return;
    tabsEl = document.createElement("div");
    tabsEl.id = "padTabs";
    document.body.append(tabsEl);
  }
  tabsEl.hidden = !t;
  if (!t) return;
  // (The buildings' own pictures where they have them, the phone town's buttons as tabs, the name beneath the open one only: the owner 2026-11-22 "symbols rather than words".)
  const tab = (i: PadTabs["items"][number]) =>
    i.image ? `<b class="pic${i.on ? " on" : ""}"><img src="${i.image}" alt="">${i.on ? `<span>${i.label}</span>` : ""}</b>` : `<b${i.on ? ' class="on"' : ""}>${i.label}</b>`;
  const html = `${glyph("l1")}${t.items.map(tab).join("")}${glyph("r1")}`;
  if (tabsEl.innerHTML !== html) tabsEl.innerHTML = html;
  // (On the window's top edge, as a book's tabs; inside the screen when the window reaches its top.)
  const h = tabsEl.offsetHeight;
  const x = Math.max(4, Math.min(innerWidth - tabsEl.offsetWidth - 4, t.over.left + t.over.width / 2 - tabsEl.offsetWidth / 2));
  Object.assign(tabsEl.style, { left: `${Math.round(x)}px`, top: `${Math.round(Math.max(2, t.over.top - h + 2))}px` });
}


/** What is carried (PadGame.carried: a grabbed stack, an artifact in hand), floating at the highlight's upper right corner while the original stays in its place. */
export interface PadCarried {
  /** Changes when the picture does. */
  key: string;
  /** Its size on screen, client px. */
  w: number;
  h: number;
  /** The picture's address (made once per key). */
  image(): string;
}
let carryEl: HTMLImageElement | null = null;
let carryKey = "";
export function drawCarry(c: PadCarried | null, at: DOMRect | null) {
  if (!carryEl) {
    if (!c) return;
    carryEl = document.createElement("img");
    carryEl.id = "padCarry";
    document.body.append(carryEl);
  }
  carryEl.hidden = !c || !at;
  if (!c || !at) return;
  if (carryKey !== c.key) {
    carryKey = c.key;
    // (A picture that can't be made leaves the original's own picked frame to say it.)
    try {
      carryEl.src = c.image();
    } catch {
      carryEl.removeAttribute("src");
    }
  }
  carryEl.hidden = !carryEl.getAttribute("src");
  Object.assign(carryEl.style, { width: `${Math.round(c.w)}px`, height: `${Math.round(c.h)}px`, left: `${Math.round(at.left + at.width * 0.45)}px`, top: `${Math.round(at.top - c.h * 0.45)}px` });
}

/** The right stick's sign on the scroll bar it moves (PadGame.scrolls), on the bar's middle. */
let scrollEl: HTMLSpanElement | null = null;
export function drawScroll(bar: DOMRect | null) {
  if (!scrollEl) {
    if (!bar) return;
    scrollEl = document.createElement("span");
    scrollEl.id = "padScroll";
    scrollEl.innerHTML = STICK;
    document.body.append(scrollEl);
  }
  scrollEl.hidden = !bar;
  if (bar) Object.assign(scrollEl.style, { left: `${Math.round(bar.left + bar.width / 2)}px`, top: `${Math.round(bar.top + bar.height / 2)}px` });
}
