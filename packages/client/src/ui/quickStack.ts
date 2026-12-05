// The buttons for HotA's quick stack actions (the plans are in quickPlan.ts): pictures of squares, no words.
import { GLYPH, TRIM_FAINT } from "./blocks/palette.ts";
import { OFF_ALPHA } from "./blocks/standing.ts";
import { Container, Graphics } from "pixi.js";
import { blankButton } from "./kit.ts";
import { QUICK_KINDS, QUICK_NAMES, type QuickKind, type QuickOps } from "./quickPlan.ts";

/** The small pictures on the buttons (no words: stacks of squares). */
function glyph(kind: QuickKind, w: number, h: number): Graphics {
  const g = new Graphics();
  const sq = 9;
  const cell = (x: number, y: number, size = sq) => g.rect(x, y, size, size).fill({ color: GLYPH }).stroke({ color: TRIM_FAINT, width: 1 });
  const cy = h / 2 - sq / 2;
  if (kind === "half") {
    cell(w / 2 - sq - 3, cy);
    cell(w / 2 + 3, cy);
  } else if (kind === "spread") {
    for (let i = 0; i < 4; i++) cell(w / 2 - 2 * sq - 9 + i * (sq + 6), cy);
  } else if (kind === "ones") {
    // Three big "1"s (2026-11-03: a little one inside a square was barely visible and looked like the even split).
    const top = h / 2 - 9;
    for (let i = 0; i < 3; i++) {
      const x = w / 2 - 18 + i * 14;
      g.poly([x, top + 4, x + 4, top, x + 7, top, x + 7, top + 15, x + 9, top + 15, x + 9, top + 18, x, top + 18, x, top + 15, x + 3, top + 15, x + 3, top + 5, x + 1, top + 6])
        .fill({ color: GLYPH })
        .stroke({ color: TRIM_FAINT, width: 1 });
    }
  } else {
    // Two small stacks into one big one.
    cell(w / 2 - 20, cy - 8, 7);
    cell(w / 2 - 20, cy + 10, 7);
    g.poly([w / 2 - 8, cy - 1, w / 2 - 8, cy + 11, w / 2 - 1, cy + 5]).fill({ color: GLYPH });
    cell(w / 2 + 3, cy - 2, 13);
  }
  return g;
}

/** The four action buttons in a row (pictures, greyed where they make no sense); `done` after one ran. */
export async function quickStrip(ops: QuickOps, done: () => void, bw = 52, bh = 36, gap = 8): Promise<Container> {
  const row = new Container();
  // (No Upgrade all here: the owner, 2026-11-05, "confusing, let's remove it"; a stack is upgraded from its own window.)
  for (const [i, kind] of QUICK_KINDS.entries()) {
    const b = new Container();
    b.label = `button: ${QUICK_NAMES[kind]}`;
    const live = ops.can(kind);
    const [face, held] = await Promise.all([blankButton(bw, bh), blankButton(bw, bh, true)]);
    held.visible = false;
    const pic = glyph(kind, bw, bh);
    b.addChild(face, held, pic);
    // (Greyed out: the picture dims, the button stays.)
    pic.alpha = live ? 1 : OFF_ALPHA;
    b.position.set(i * (bw + gap), 0);
    b.eventMode = "static";
    b.cursor = live ? "pointer" : "default";
    (b as Container & { handGrid?: boolean }).handGrid = true;
    b.on("pointerdown", () => live && ((held.visible = true), (face.visible = false)));
    const release = () => ((held.visible = false), (face.visible = true));
    b.on("pointerup", release);
    b.on("pointerupoutside", release);
    b.on("pointertap", () => live && (ops.run(kind), done()));
    row.addChild(b);
  }
  return row;
}
