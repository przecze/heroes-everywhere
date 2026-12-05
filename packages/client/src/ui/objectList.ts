// The original's list of places to pick from (TPGATE: the Castle Gate's towns, Town Portal's
// destinations), laid out as VCMI's CObjectListWindow: a title (and the building's or spell's
// picture under it), a line saying what to do, nine rows of 25 pixels with the picked one framed
// (TPGATES), OK and Cancel. A click picks a row, a double click (or Enter) goes; a finger drags the rows.
import { Container, Graphics, Sprite, type Texture } from "pixi.js";
import { loadImage } from "../assets.ts";
import { WHITE, YELLOW } from "../text.ts";
import { ListView, wheelSteps } from "./blocks/listView.ts";
import { rowSwipe } from "./blocks/rowSwipe.ts";
import { scrollBar } from "./blocks/scrollBar.ts";
import { DefButton, label } from "./kit.ts";
import { loadImagePlayer } from "../playerImage.ts";
import { type Modals } from "./modals.ts";
import { said, type Text } from "../i18n/index.ts";

export interface ObjectListOptions {
  title: Text;
  description: Text;
  items: string[];
  /** Shown centred under the title (the Castle Gate's building icon). */
  picture?: Texture | null;
  /** Rows listed but not to be gone to now, in yellow (HotA's Town Portal: a town with a hero in its gate). */
  closed?: boolean[];
  /** A row picked (HotA's Town Portal lights the town on the minimap). */
  onChoose?: (row: number) => void;
}

const ROWS = 9;
const ROW_H = 25;
const LIST = { x: 14, y: 151 };

/** Resolves with the picked row, or -1 when cancelled. */
export async function objectListWindow(modals: Modals, player: number, o: ObjectListOptions): Promise<number> {
  const win = new Container();
  win.addChild(new Sprite(await loadImagePlayer("tpgate.pcx", Math.max(0, player))));
  const frame = await loadImage("tpgates.pcx").catch(() => null);
  // (VCMI's CENTER labels: the title on 152, 27, the line under it on 145, 133; each row's name on its frame's middle.)
  const title = label(o.title, "bigfont", YELLOW).centreOn(152, o.picture ? 27 : 51);
  win.addChild(title);
  if (o.picture) win.addChild(Object.assign(new Sprite(o.picture), { x: Math.round(152 - o.picture.width / 2), y: Math.round(75 - o.picture.height / 2) }));
  const descr = label(o.description, "smalfont", WHITE).centreOn(145, 133);
  win.addChild(descr);
  const rows = new Container();
  win.addChild(rows);
  // (Which row is first and which is picked, the keys and the wheel: blocks/listView.ts, as the other lists.)
  const open = (i: number) => i >= 0 && !o.closed?.[i];
  const first = o.items.findIndex((_, i) => open(i));
  const v = new ListView(ROWS, () => o.items.length, o.items.length ? Math.max(0, first) : -1);
  const wheel = wheelSteps();
  return new Promise((resolve) => {
    let close = () => {};
    const done = (v: number) => (close(), resolve(v));
    let lastTap = { row: -1, at: 0 };
    /** The slider's knob follows the rows (set once the slider is up). */
    let moved = () => {};
    const draw = () => {
      rows.removeChildren().forEach((c) => c.destroy({ children: true }));
      v.clamp();
      moved();
      // (OK greyed on a closed row.)
      ok.disabled = !open(v.chosen);
      for (let i = 0; i < ROWS && v.top + i < o.items.length; i++) {
        const index = v.top + i;
        const row = new Container();
        row.position.set(LIST.x, LIST.y + i * ROW_H);
        const w = frame?.width ?? 256;
        const h = frame?.height ?? 22;
        row.addChild(new Graphics().rect(0, 0, w, h).fill({ color: 0, alpha: 0.001 }));
        if (index === v.chosen && frame) row.addChild(new Sprite(frame));
        const t = label(said(o.items[index]), "smalfont", open(index) ? WHITE : YELLOW).centreOn(Math.floor(w / 2), Math.floor(h / 2));
        t.fit(w - 8);
        row.addChild(t);
        row.eventMode = "static";
        row.cursor = "pointer";
        row.on("pointertap", () => {
          if (swipe.moved()) return;
          const now = performance.now();
          if (lastTap.row === index && now - lastTap.at < 400 && open(index)) return done(index);
          lastTap = { row: index, at: now };
          v.choose(index);
          o.onChoose?.(index);
          draw();
        });
        rows.addChild(row);
      }
    };
    // A finger drags the rows (more than nine places: Town Portal late in a game).
    const swipe = rowSwipe(rows, ROW_H, () => v.top, (t) => v.scrollTo(t) && draw());
    // (OK and Cancel first: the rows grey OK as they're drawn.)
    const ok = new DefButton("iokay.def", 15, 402, player);
    ok.onClick = () => open(v.chosen) && done(v.chosen);
    const cancel = new DefButton("icancel.def", 228, 402, player);
    cancel.onClick = () => done(-1);
    draw();
    if (v.chosen >= 0) o.onChoose?.(v.chosen);
    // The brown slider in the picture's dark strip right of the rows (VCMI's CListBox: 262, -32 from the list, 256
    // long), in rows: its arrows step one, its knob and track go anywhere.
    void scrollBar(
      {
        range: () => Math.max(0, o.items.length - ROWS),
        offset: () => -v.top,
        scrollTo: (to) => v.scrollTo(Math.round(-to)) && draw(),
        follow: (f) => ((moved = f), f()),
      },
      256,
      1,
      1,
      true,
    ).then((bar) => bar && win.addChild(Object.assign(bar, { x: LIST.x + 262, y: LIST.y - 32 })));
    win.eventMode = "static";
    win.on("wheel", (e) => v.scrollBy(wheel(e)) && draw());
    win.addChild(ok, cancel);
    close = modals.show(win, {
      onKey: (k) => {
        if (k === "Enter") ok.onClick();
        else if (k === "Escape") cancel.onClick();
        else if (v.key(k)) (o.onChoose?.(v.chosen), draw());
        return true;
      },
    });
  });
}
