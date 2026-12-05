// The battle's touch layout as numbers (touchLayout.ts draws it): where the field goes and how big, and where the
// buttons go, for each layout: sideways (the field in the middle, or compact, or one-handed), the one-handed row
// under the touchpad, compact's grid, and upright's rows under the field. Pure: the screen comes in as numbers, so
// each layout can be checked without a page (test/touchGeometry.test.ts).
import { BAR_Y, SCREEN_H, SCREEN_W } from "./layout.ts";

/** The field's last hexes end here (x 58-741): past it there's only the enemy hero, which may lie under the navigation bar. */
export const HEX_RIGHT = 745;
/** One-handed: the least room on the far side for the message and the queue (else the message goes over the field's top, and no queue). */
export const FAR_ROOM = 160;

/** The screen as the sideways layouts see it (canvas pixels). */
export interface SideScreen {
  /** The canvas's width, and the room left of a centred 800-wide field. */
  w: number;
  ox: number;
  touch: boolean;
  portrait: boolean;
  /** A phone-sized touch screen (screen.ts phoneSized). */
  phone: boolean;
  /** The thumb's side (one-handed, sideways), else null. */
  hand: "left" | "right" | null;
  /** A finger's least target (screen.ts fingerPx). */
  finger: number;
  /** Android's navigation bar on the right (screen.ts navBarRight). */
  navBar: number;
  /** The page's own corner buttons (screen.ts pageButtons), or null. */
  page: { left: number; right: number; bottom: number } | null;
}

/**
 * A sideways phone whose room right of the field, less the navigation bar, can't take a column of
 * finger-sized buttons (732 CSS pixels wide and less): the field moves right, as far as keeps its
 * hexes clear of the bar, and everything to press goes in the left-hand column, under the message.
 */
export function isCompact(s: SideScreen): boolean {
  if (!s.touch || !s.phone || s.portrait || s.hand) return false;
  return s.ox - s.navBar < (48 * s.finger) / 36 + 16;
}

/** One-handed: how far down the canvas the field starts (under the page's buttons); else 0. */
export function fieldTop(s: SideScreen): number {
  if (!s.hand) return 0;
  return s.page ? s.page.bottom + 4 : 0;
}

/**
 * Sideways phones: how big the field is drawn (view.ts). Compact, all of it, the heroes too, sits
 * between the left-hand column (clear of the page's buttons: menu, full screen, Feedback) and the
 * navigation bar; one-handed, under the page's buttons; 1 when it fits as it is.
 */
export function fieldScale(s: SideScreen): number {
  // One-handed the page's buttons share the top with the message (they covered a hero): the field
  // starts under them, drawn smaller (the thumb plays it with the touchpad).
  // (Phones show the field down to the bar's top only.)
  if (s.hand) return Math.min(1, (SCREEN_H - fieldTop(s)) / BAR_Y);
  if (!isCompact(s)) return 1;
  const { ox, w } = s;
  const left = Math.max(Math.min(2 * ox, w - s.navBar - HEX_RIGHT), s.page ? s.page.left + 6 : 0);
  return Math.min(1, (w - s.navBar - left) / SCREEN_W);
}

/** Where the field's left edge goes on the canvas (landscape): the middle, or right of a wide left-hand column (compact). */
export function fieldX(s: SideScreen): number {
  const { ox, w } = s;
  // One-handed on the right: the field moves left until a finger-sized column fits beside the bar.
  if (s.hand === "right") {
    // (Room on the left too narrow for the message and the queue: none, the field at the edge.)
    const x = Math.max(0, Math.min(ox, w - SCREEN_W * fieldScale(s) - s.navBar - (48 * s.finger) / 36 - 16));
    return x < FAR_ROOM ? 0 : x;
  }
  if (!isCompact(s)) return ox;
  const k = fieldScale(s);
  return k < 1 ? w - s.navBar - SCREEN_W * k : Math.max(ox, Math.min(2 * ox, w - s.navBar - HEX_RIGHT));
}

/**
 * The right-hand group in rows along the bottom of the touchpad's side (one-handed, or the pad held in both hands):
 * as few rows as keep them finger-sized, `avail` the room's width. Each button's place, `cx` the room's middle.
 */
export function thumbRow(n: number, avail: number): { k: number; at: (i: number, cx: number) => { x: number; y: number } } {
  const fit = (cols: number) => Math.min(2, (avail - (cols - 1) * 8) / (cols * 48));
  let cols = n;
  while (cols > 1 && fit(cols) < 1.2 && Math.ceil(n / (cols - 1)) * (36 * fit(cols - 1) + 8) <= BAR_Y * 0.45) cols--;
  const k = fit(cols);
  const rows = Math.ceil(n / cols);
  const rowW = cols * 48 * k + (cols - 1) * 8;
  return {
    k,
    at: (i, cx) => ({ x: cx - rowW / 2 + (i % cols) * (48 * k + 8), y: BAR_Y - (rows - Math.floor(i / cols)) * (36 * k + 8) }),
  };
}

/** Compact: the grid of `n` buttons (48x36 each) at the foot of the left-hand column `w` wide; `x0` its left edge. */
export function compactGrid(n: number, w: number): { k: number; top: number; at: (i: number, x0: number) => { x: number; y: number } } {
  const GAP = 8;
  const cols = n > 1 ? 2 : 1;
  const k = Math.min(2.4, (w - 16 - (cols - 1) * GAP) / cols / 48);
  const rows = Math.ceil(n / cols);
  const cellW = 48 * k;
  const cellH = 36 * k;
  const top = SCREEN_H - 8 - rows * cellH - (rows - 1) * GAP;
  const gridW = cols * cellW + (cols - 1) * GAP;
  return { k, top, at: (i, x0) => ({ x: x0 + (w - gridW) / 2 + (i % cols) * (cellW + GAP), y: top + Math.floor(i / cols) * (cellH + GAP) }) };
}

/**
 * Upright, from the foot up (2026-10-27: the buttons at the bottom are good; the magnifier above the pad, below
 * the field): the row of buttons (`natural` wide and `tallest` high at scale 1), the touchpad over them (the thumb's
 * sweep), and between the pad and the field the reading room, where the magnifier comes up while aiming. `foot`: the
 * lowest the row may reach, `fieldBottom`: the field's foot (this layer's pixels).
 */
export function uprightRows(o: { natural: number; tallest: number; finger: number; foot: number; fieldBottom: number }) {
  const k = Math.min(Math.max(2, o.finger / o.tallest), (SCREEN_W - 16) / Math.max(1, o.natural));
  const rowH = o.tallest * k;
  const rowY = Math.round(o.foot - rowH);
  const room = rowY - o.fieldBottom - 3 * 12;
  // The pad a thumb's sweep; the reading room keeps at least the magnifier's size.
  const padH = Math.round(Math.max(110, Math.min(190, room - Math.max(190, room * 0.45))));
  const padY = rowY - 12 - padH;
  return { k, rowY, rowX: Math.round((SCREEN_W - o.natural * k) / 2), pad: { x: 12, y: padY, w: SCREEN_W - 24, h: padH }, readTop: o.fieldBottom + 10, readBottom: padY - 10 };
}
