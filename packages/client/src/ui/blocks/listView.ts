// A list shown a few rows at a time, as the original's lists are (the scenario list, Castle Gate's towns, the kingdom's
// rows): which row is first on screen, which one is picked, and what the keys, the wheel and the slider do to them.
// One model for every such list, so they all clamp, follow the pick and take the wheel alike; the drawing is theirs.
import type { FederatedWheelEvent } from "pixi.js";

export class ListView {
  /** The first row on screen. */
  top = 0;
  /** The picked row (-1: none). */
  chosen: number;

  readonly rows: number;
  private readonly count: () => number;

  /** `rows`: how many show at once; `count`: how many there are (read each time: the list may change). */
  constructor(rows: number, count: () => number, chosen = 0) {
    this.rows = rows;
    this.count = count;
    this.chosen = Math.min(chosen, count() - 1);
  }

  /** The furthest `top` can go. */
  get most(): number {
    return Math.max(0, this.count() - this.rows);
  }

  /** The list scrolled to `to` (clamped); true when it moved. */
  scrollTo(to: number): boolean {
    const next = Math.max(0, Math.min(this.most, to));
    if (next === this.top) return false;
    this.top = next;
    return true;
  }

  scrollBy(rows: number): boolean {
    return this.scrollTo(this.top + rows);
  }

  /** `top` back inside the list (after the list shrank). */
  clamp(): void {
    this.top = Math.max(0, Math.min(this.most, this.top));
  }

  /** Row `i` picked (clamped), the list scrolled just enough to show it; true when the pick changed. */
  choose(i: number): boolean {
    const n = this.count();
    if (!n) return false;
    const next = Math.max(0, Math.min(n - 1, i));
    const changed = next !== this.chosen;
    this.chosen = next;
    if (next < this.top) this.top = next;
    if (next >= this.top + this.rows) this.top = next - this.rows + 1;
    return changed;
  }

  /** The picked row in the middle of the screen, as a list opened on it shows it. */
  centre(): void {
    this.top = Math.max(0, Math.min(this.chosen - Math.floor(this.rows / 2), this.most));
  }

  /**
   * A key as the original's lists take it (VCMI's moveFirst / moveLast too): the arrows a row, Page Up / Down a
   * screen, Home / End the ends. True when it was one of these (the caller redraws).
   */
  key(k: string): boolean {
    const n = this.count();
    if (k === "ArrowDown" || k === "ArrowUp") this.choose(this.chosen + (k === "ArrowDown" ? 1 : -1));
    else if (k === "PageDown" || k === "PageUp") this.choose(this.chosen + (k === "PageDown" ? this.rows : -this.rows));
    else if (k === "Home") this.choose(0);
    else if (k === "End") this.choose(n - 1);
    else return false;
    return true;
  }

  /** The slider's knob, `0..length` along a track of `length` pixels (its own size taken off by the caller). */
  knobAt(length: number): number {
    return this.most ? Math.round((this.top / this.most) * length) : 0;
  }

  /** The knob dragged to `at` pixels along a track of `length`: the list follows; true when it moved. */
  fromKnob(at: number, length: number): boolean {
    return this.scrollTo(Math.round((Math.max(0, Math.min(length, at)) / length) * this.most));
  }
}

/**
 * The wheel in whole steps (rows, pages): a mouse wheel's notch is about 100 pixels, a touchpad's or a tablet's many
 * small events are summed to the same, so a swipe on a touchpad no longer flies through a list a row per event
 * (2026-11-02, "lower scroll sensitivity"). `stepPx`: the pixels a step takes (100: a step a notch).
 * Returns the steps this event makes, often 0.
 */
export function wheelSteps(stepPx = 100): (e: Pick<FederatedWheelEvent, "deltaY" | "deltaMode">) => number {
  let sum = 0;
  return (e) => {
    // (deltaMode 1: lines, about 33 pixels each.)
    sum += e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    const steps = Math.trunc(sum / stepPx);
    sum -= steps * stepPx;
    return steps;
  };
}
