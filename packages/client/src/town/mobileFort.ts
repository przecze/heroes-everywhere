// The Fort on a phone (2026-11-13: the same components and styles as the desktop's, only scaled, laid out and
// handled for a phone): the desktop fort's own level panel (town/fortPanel.ts's blocks on TPCASTL7's cuts) in a list a
// finger drags. Sideways the whole panel, two to a row, about as big as on the desktop; upright one to a row, as wide
// as the sheet leaves beside the original's brown scroll bar (the owner picked it over a narrow panel of the creature and
// numbers alone, 2026-11-13). A tap on a built level recruits (and comes
// back to the fort, redrawn), a held finger shows the creature's window (the original's right click). Exit at the foot.
import { Container, Rectangle } from "pixi.js";
import { DefButton } from "../ui/kit.ts";
import { type Modals } from "../ui/modals.ts";
import { SHEET_IN, fitSheet, phoneRoom, placeSideways, sheetRoom } from "../ui/blocks/phoneWindow.ts";
import { screenSize } from "../ui/screen.ts";
import { FRAME_PAD as P } from "../ui/blocks/phoneFrames.ts";
import { TPCASTL7, part } from "../ui/blocks/windowParts.ts";
import { openPage, scrollList } from "../ui/mobilePage.ts";
import { creatureHold } from "../ui/stackWindow.ts";
import { scrollBar } from "../ui/blocks/scrollBar.ts";
import { said, type Text } from "../i18n/index.ts";
import { FORT_PANEL, type FortLevel, fortBlocks, fortPanelArt } from "./fortPanel.ts";

export interface FortSheet {
  player: number;
  /** The fort's name over the window (Citadel). */
  title: string;
  /** The levels as the town has them now (asked again after each recruiting). */
  levels: () => FortLevel[];
  /** "Available: " in the game's words. */
  available: Text;
  recruit: (level: number) => Promise<void>;
  onClose: () => void;
}

const GAP = 6;

export async function mobileFort(modals: Modals, f: FortSheet): Promise<() => void> {
  const exit = new DefButton("tpmage1.def", 0, 0, f.player);
  const [art] = await Promise.all([fortPanelArt(), exit.ready]);
  let busy = false;
  let turn = 0;
  let list: ReturnType<typeof scrollList> | null = null;
  let shell: Awaited<ReturnType<typeof openPage>> | null = null;
  const cutOf = (name: keyof typeof TPCASTL7.parts) => part(TPCASTL7, name, f.player);

  /** A level's panel, the desktop's whole one, at the original's pixels. */
  const panel = async (l: FortLevel): Promise<Container> => {
    const r = new Container();
    r.label = `panel: fort level ${l.level + 1}`;
    const blocks = await fortBlocks(l, art, f.available);
    const back = await cutOf("level");
    if (back) r.addChild(back);
    r.addChild(blocks.dwelling, blocks.creature, blocks.stats);
    const [w, h] = [FORT_PANEL.w, FORT_PANEL.h];
    r.hitArea = new Rectangle(0, 0, w, h);
    r.eventMode = "static";
    // Held: the creature's window, built or not (the original's right click on a level).
    creatureHold(r, modals, f.player, l.creature, () => ({ count: l.available }));
    if (l.built) {
      r.cursor = "pointer";
      // (Once: a second tap while the recruit window loads would open another, stale, over it. Not the tap a drag ends with.)
      r.on("pointertap", (e) => {
        if (busy || e.button === 2 || list?.moved()) return;
        busy = true;
        void f.recruit(l.level).finally(() => ((busy = false), void draw()));
      });
    }
    return r;
  };

  const draw = async () => {
    const mine = ++turn;
    const upright = screenSize.portrait;
    const panels = await Promise.all(f.levels().map((l) => panel(l)));
    // (Drawn again meanwhile, a recruiting or the phone turned: the later one stands.)
    if (mine !== turn) return;
    const root = new Container();
    root.label = "window: fort";
    const content = new Container();
    const keep = list?.offset() ?? 0;
    exit.scale.set(1.1);
    if (upright) {
      // One whole panel to a row (2026-11-13: "cramped but original feel"), as wide as the sheet leaves beside
      // the scroll bar ("can we squeeze a scroll bar in there").
      // (The bar at the original's own size, 16 wide: twice that was "way to big", the owner 2026-11-13 22:57.)
      const BAR = 16;
      const k = (SHEET_IN - BAR - GAP) / FORT_PANEL.w;
      const step = Math.round(FORT_PANEL.h * k) + GAP;
      panels.forEach((r, i) => {
        r.scale.set(k);
        r.y = i * step;
        content.addChild(r);
      });
      const all = panels.length * step - GAP;
      // As tall as the sheet may be, the list dragged (or scrolled by the bar) where the levels don't all fit.
      const h = Math.min(all, sheetRoom() - 2 * P - exit.height - GAP);
      list = scrollList(content, { x: P, y: P, w: SHEET_IN - BAR - GAP, h }, keep);
      const bar = await scrollBar(list, h, BAR / 16);
      if (mine !== turn) return;
      if (bar) bar.position.set(P + SHEET_IN - BAR, P);
      exit.position.set(P + SHEET_IN - exit.width, P + h + GAP);
      root.addChild(list.view, exit);
      if (bar) root.addChild(bar);
      fitSheet(root, P + h + GAP + exit.height + P);
    } else {
      // Sideways: the whole panels two to a row, as wide as the room left of the navigation bar.
      const colW = FORT_PANEL.w + GAP;
      panels.forEach((r, i) => {
        r.position.set((i & 1) * colW, (i >> 1) * (FORT_PANEL.h + GAP));
        content.addChild(r);
      });
      const w = 2 * colW - GAP;
      const all = Math.ceil(panels.length / 2) * (FORT_PANEL.h + GAP) - GAP;
      // (Exit beside the list at its foot, the thumb's side: the list keeps the window's whole height.)
      const dw = w + GAP + exit.width + 2 * P;
      const { H, top, room } = phoneRoom();
      const k = Math.min(1.25, room / dw);
      const h = Math.min(all, Math.floor((H - top - 4) / k) - P);
      list = scrollList(content, { x: P, y: P, w, h }, keep);
      exit.position.set(P + w + GAP, P + h - exit.height);
      root.addChild(list.view, exit);
      placeSideways(root, dw, P + h + P, k, P);
    }
    shell?.setContent(root);
  };
  shell = await openPage(modals, { bare: true, title: said(f.title), onClose: f.onClose, draw: () => void draw() });
  exit.onClick = () => shell?.close();
  await draw();
  void shell.show();
  return () => shell?.close();
}
