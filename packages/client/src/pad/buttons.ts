// A controller's buttons and sticks as the layer reads them (pad/index.ts), with no page in it: the buttons named by
// where they sit (the Gamepad API's standard mapping, the same on every make), each make's own names for them (the
// prompts' glyphs), a press told from a hold, a held button's repeats, and a stick's tilt past its dead zone.
// Tested in test/pad.test.ts.

/** A button by its place: the four face buttons by compass point, the shoulders, the sticks' clicks, the d-pad. */
export type PadButton = "south" | "east" | "west" | "north" | "l1" | "r1" | "l2" | "r2" | "l3" | "r3" | "up" | "down" | "left" | "right" | "create" | "options" | "touchpad" | "home";

/**
 * The standard mapping's button indices: 8 is Create / Share / View / Minus ("create"), 9 Options / Menu / Plus
 * ("options"), 17 a DualSense's touchpad click (2026-11-16 on his S22's Chrome: all three reach the page). 16 Home
 * (PS / Xbox / Home) opens ☰ where the system lets it through to the page (2026-11-17); where it keeps it, nothing
 * comes and Options does the same.
 */
export const INDEX: Record<PadButton, number> = { south: 0, east: 1, west: 2, north: 3, l1: 4, r1: 5, l2: 6, r2: 7, create: 8, options: 9, l3: 10, r3: 11, up: 12, down: 13, left: 14, right: 15, home: 16, touchpad: 17 };
export const BUTTONS = Object.keys(INDEX) as PadButton[];

/** Whose names the buttons carry: a PlayStation's shapes, a Nintendo's letters (A at the right), else an Xbox's. */
export type PadFamily = "playstation" | "nintendo" | "xbox";

/** A controller's make from the name the browser gives it (`Gamepad.id`: a product name, or "Vendor: 054c Product: 0ce6"). */
export function padFamily(id: string): PadFamily {
  if (/dualsense|dualshock|playstation|\bps[345]\b|054c/i.test(id)) return "playstation";
  if (/nintendo|switch|joy-?con|pro controller|057e/i.test(id)) return "nintendo";
  return "xbox";
}

const SHARED = { up: "▲", down: "▼", left: "◀", right: "▶" } as const;
/** What stands on each button, by make. */
export const GLYPHS: Record<PadFamily, Record<PadButton, string>> = {
  playstation: { south: "✕", east: "○", west: "□", north: "△", l1: "L1", r1: "R1", l2: "L2", r2: "R2", l3: "L3", r3: "R3", create: "◫", options: "≡", touchpad: "▭", home: "PS", ...SHARED },
  xbox: { south: "A", east: "B", west: "X", north: "Y", l1: "LB", r1: "RB", l2: "LT", r2: "RT", l3: "LS", r3: "RS", create: "⧉", options: "≡", touchpad: "▭", home: "⊛", ...SHARED },
  nintendo: { south: "B", east: "A", west: "Y", north: "X", l1: "L", r1: "R", l2: "ZL", r2: "ZR", l3: "LS", r3: "RS", create: "−", options: "+", touchpad: "▭", home: "⌂", ...SHARED },
};

/** What the layer reads of a controller each frame (a `Gamepad`, or a test's). */
export interface PadSnapshot {
  readonly buttons: ArrayLike<{ readonly pressed: boolean; readonly value: number } | undefined>;
  readonly axes: ArrayLike<number>;
}

export interface PadEvent {
  type: "down" | "up" | "repeat";
  button: PadButton;
}

/** A held button's first repeat comes after this long (ms), the next ones this often. */
export const REPEAT_FIRST = 380;
export const REPEAT_NEXT = 110;

/**
 * The buttons from frame to frame: `step` tells which went down or up since the last one and which held ones are due
 * to repeat (only those armed with `repeat`, the d-pad's steps).
 */
export class PadButtons {
  private readonly was = new Map<PadButton, boolean>();
  private readonly repeats = new Map<PadButton, number>();

  held(button: PadButton): boolean {
    return !!this.was.get(button);
  }

  /** From `now`, `button` repeats while it stays down. */
  repeat(button: PadButton, now: number) {
    this.repeats.set(button, now + REPEAT_FIRST);
  }

  step(pad: PadSnapshot, now: number): PadEvent[] {
    const out: PadEvent[] = [];
    for (const button of BUTTONS) {
      const b = pad.buttons[INDEX[button]];
      // (A trigger is a button once it is past half way.)
      const on = !!b && (b.pressed || b.value > 0.5);
      const before = this.held(button);
      this.was.set(button, on);
      if (on && !before) out.push({ type: "down", button });
      else if (!on && before) {
        this.repeats.delete(button);
        out.push({ type: "up", button });
      } else if (on) {
        const due = this.repeats.get(button);
        if (due !== undefined && now >= due) {
          this.repeats.set(button, now + REPEAT_NEXT);
          out.push({ type: "repeat", button });
        }
      }
    }
    return out;
  }
}

/** A stick's dead zone (worn sticks rest a little off the middle). */
export const DEAD = 0.18;
/** An axis as the cursor takes it: nothing inside the dead zone, then gently at first and fast at full tilt. */
export function tilt(v: number | undefined, dead = DEAD): number {
  const a = Math.abs(v ?? 0);
  return a < dead ? 0 : Math.sign(v!) * ((a - dead) / (1 - dead)) ** 2;
}
