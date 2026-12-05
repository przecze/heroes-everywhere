// Where the d-pad's focus goes next (pad/index.ts stepFocus), page-free so it is unit-tested (test/pad.test.ts).
// The nearest row (or column) that way first, then the nearest thing on it (2026-11-22 on the town hall's rows of
// four, three, three, four: "any move down is interpreted as jumping all the way to the fourth row", "up, down takes you
// to the closest row and the closest element on this row"). A thing is that way when its near edge is past the focus's
// middle, so a wide row beside the focus (the scenario list's rows under its column heads) is not "left" of it.

/** A box in client px (a DOMRect, or anything shaped like one). */
export interface FocusBox {
  left: number;
  top: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}
export type FocusArm = "up" | "down" | "left" | "right";

export const sameBox = (a: FocusBox, b: FocusBox) => Math.abs(a.left - b.left) < 3 && Math.abs(a.top - b.top) < 3 && Math.abs(a.width - b.width) < 3 && Math.abs(a.height - b.height) < 3;

/** The target the focus steps to from `from` (or from the point fx, fy with no focus) toward `arm`; null: nothing that way. */
export function nextFocus<T extends FocusBox>(list: readonly T[], from: FocusBox | null, fx: number, fy: number, arm: FocusArm): T | null {
  const [ux, uy] = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[arm];
  const along = (r: FocusBox) => (r.left + r.width / 2 - fx) * ux + (r.top + r.height / 2 - fy) * uy;
  const across = (r: FocusBox) => Math.abs((r.left + r.width / 2 - fx) * uy) + Math.abs((r.top + r.height / 2 - fy) * ux);
  // (Its near edge past the focus's middle; the centre past it where nothing is, things overlapping.)
  const past = (r: FocusBox) => (ux > 0 ? r.left >= fx - 2 : ux < 0 ? r.right <= fx + 2 : uy > 0 ? r.top >= fy - 2 : r.bottom <= fy + 2);
  const ahead = list.filter((r) => !(from && sameBox(r, from)) && along(r) > 4);
  const pastWay = ahead.some(past) ? ahead.filter(past) : ahead;
  // (What shares the focus's band across first, its own row going sideways, its column up and down; the nearest row
  // of all only where nothing does.)
  const lo = from ? (ux ? from.top : from.left) : ux ? fy : fx;
  const hi = from ? (ux ? from.bottom : from.right) : ux ? fy : fx;
  const band = (r: FocusBox) => (ux ? r.top < hi && r.bottom > lo : r.left < hi && r.right > lo);
  const way = pastWay.some(band) ? pastWay.filter(band) : pastWay;
  if (way.length) {
    const near = Math.min(...way.map(along));
    // (The nearest row: what lies within half a thing's depth of the nearest one.)
    const first = way.find((r) => along(r) === near)!;
    const depth = Math.max(8, (ux ? first.width : first.height) / 2);
    const row = way.filter((r) => along(r) <= near + depth);
    return row.reduce((a, b) => (across(b) < across(a) || (across(b) === across(a) && along(b) < along(a)) ? b : a));
  }
  // (Nothing that way from the cursor: the nearest of all, so the first press always lands somewhere.)
  if (from) return null;
  let best: T | null = null;
  let score = Infinity;
  for (const r of list) {
    const d = Math.hypot(r.left + r.width / 2 - fx, r.top + r.height / 2 - fy);
    if (d < score) (score = d), (best = r);
  }
  return best;
}
