// The phone's battle Menu (touchLayout.ts's Menu button): the window with the bar's left-hand group (options,
// surrender, retreat, auto and quick combat) and our Undo, each named under it, and the Menu's and Undo's pictures.
import { GLYPH } from "../ui/blocks/palette.ts";
import { OFF_ALPHA } from "../ui/blocks/standing.ts";
import { Container, Graphics } from "pixi.js";
import { WHITE } from "../text.ts";
import { DefButton, blankButton, label, windowFrame } from "../ui/kit.ts";
import { type Modals } from "../ui/modals.ts";
import { screenSize } from "../ui/screen.ts";
import { said, type Text } from "../i18n/index.ts";

/** A choice of the phone's battle Menu: the original button's DEF, or ours (`def` ""; Undo's arrow); `live`: greyed when false; `shown`: left out when false. */
export type MenuItem = { name: Text; def: string; fn: () => void; live?: () => boolean; shown?: () => boolean; picture?: () => Promise<Container> };

/** The battle Menu's picture: the brown button with nine gold tiles (the game has none: "more buttons behind this"). */
export async function menuPicture(): Promise<Container> {
  const c = new Container();
  c.addChild(await blankButton(48, 36));
  const g = new Graphics();
  for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) g.rect(13 + k * 8, 7 + r * 8, 6, 6);
  c.addChild(g.fill(GLYPH));
  return c;
}

/** Undo's picture (EXTRAS battleUndo): the brown button with a gold arrow bending back (the game has no picture for it). */
export async function undoPicture(): Promise<Container> {
  const c = new Container();
  c.addChild(await blankButton(48, 36));
  c.addChild(new Graphics().arc(26, 18, 9, -Math.PI, Math.PI * 0.3).stroke({ color: GLYPH, width: 3 }).poly([12, 17, 22, 17, 17, 26]).fill(GLYPH));
  return c;
}

/** A row of the original's buttons in a window, each named under it; resolves with the one pressed (-1: Cancel). */
export async function iconChoice(modals: Modals, items: MenuItem[]): Promise<number> {
  // Upright: three to a row, as big as the width allows (2026-10-27: "this can be bigger"); sideways one row at
  // the bar's buttons x1.5. The names at a size a phone reads (they were dashes upright: 2026-11-02).
  const cols = screenSize.portrait ? Math.min(3, items.length) : items.length;
  const K = screenSize.portrait ? 2.8 : 1.5;
  const T = screenSize.portrait ? 1.9 : 1.25;
  const cell = Math.round(48 * K + (screenSize.portrait ? 24 : 36));
  const rowH = Math.round(36 * K + 8 + 2 * 16 * T + 12);
  const rows = Math.ceil(items.length / cols);
  const width = cols * cell + 40;
  const height = 34 + rows * rowH + 70;
  const win = await windowFrame(width, height, 0);
  return new Promise((resolve) => {
    let close = () => {};
    const done = (v: number) => (close(), resolve(v));
    const name = (n: Text, cx: number, y: number) => {
      // (A word longer than the cell, "automatyczna": the name smaller, so the word fits whole rather than cut.)
      const widest = Math.max(...String(n).split(/\s+/).map((w) => {
        const m = label(said(w), "medfont");
        const v = m.width;
        m.destroy();
        return v;
      }));
      const k = Math.min(T, (cell - 4) / Math.max(1, widest));
      const t = label(n, "medfont", WHITE, "center", Math.floor((cell - 4) / k));
      t.scale.set(k);
      t.position.set(cx - t.width / 2, y);
      return t;
    };
    items.forEach(({ name: n, def, live, picture }, i) => {
      const cx = 20 + (i % cols) * cell + cell / 2;
      const x = Math.round(cx - 24 * K);
      const y = 34 + Math.floor(i / cols) * rowH;
      const on = !live || live();
      const t = name(n, cx, y + 36 * K + 8);
      // The whole cell (picture and name) takes the tap.
      const hit = new Graphics().rect(cx - cell / 2, y - 4, cell, rowH).fill({ color: 0, alpha: 0.001 });
      hit.label = `button: ${n}`;
      hit.eventMode = "static";
      if (!def) {
        // Ours (Undo): its own picture, greyed with nothing to take back.
        void (picture ?? undoPicture)().then((p) => {
          p.position.set(x, y);
          p.scale.set(K);
          p.alpha = on ? 1 : OFF_ALPHA;
          if (!win.destroyed) win.addChild(p);
        });
        t.alpha = on ? 1 : OFF_ALPHA;
        hit.on("pointertap", () => on && done(i));
        win.addChild(hit, t);
        return;
      }
      const b = new DefButton(def, x, y);
      b.scale.set(K);
      b.hint = n;
      b.onClick = () => done(i);
      hit.on("pointertap", () => done(i));
      win.addChild(hit, b, t);
    });
    const cancel = new DefButton("icancel.def", Math.round(width / 2 - 33), height - 58);
    cancel.onClick = () => done(-1);
    win.addChild(cancel);
    close = modals.show(win, { onKey: (k) => (k === "Escape" ? (done(-1), true) : true) });
  });
}
