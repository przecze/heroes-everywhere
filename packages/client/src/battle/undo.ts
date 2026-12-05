// Undo in a battle (an addition: EXTRAS battleUndo): the battle back to just before the last decision a player made
// (a misclick on a trackpad: the owner 2026-11-02). What the server would take back, the question before it is taken, the
// line once it is, and the word about it the first time it is offered. The view (view.ts) only says when the battle
// was updated, rewound and drawn.
import type { UndoMove } from "@heroes/server";
import { Container, Sprite } from "pixi.js";
import { loadDef } from "../assets.ts";
import { fmt, tr } from "../i18n/index.ts";
import { firstTime } from "../once.ts";
import { extra } from "../settings.ts";
import { YES_NO, messageBox } from "../ui/dialogs.ts";
import { textButton } from "../ui/kit.ts";
import { menuPicture, undoPicture } from "./touchMenu.ts";
import { undoWords } from "./undoWords.ts";
import type { BattleView } from "./view.ts";

export class BattleUndo {
  /** The decision of this battle the server would take back (its last update said so), or none. */
  move: UndoMove | null = null;
  /** Asks the server to take the last decision back (set by the screen that opened the battle; none when watching). */
  send: (() => void) | null = null;
  /** The battle has just been taken back: said in the log once it is drawn again. */
  private undone = false;
  /** (Asked once a page: the storage can be read only once it's there.) */
  private static told = false;

  private readonly v: BattleView;
  constructor(v: BattleView) {
    this.v = v;
  }

  /** Is Undo offered here at all (the switch on, a game that can take it)? */
  offered(): boolean {
    return extra("battleUndo") && !!this.send;
  }

  /** Can the last decision be taken back now (one kept, the battle on)? */
  able(): boolean {
    return this.offered() && !!this.move && !!this.v.state && this.v.state.winner === null && !this.v.result;
  }

  /**
   * The last decision taken back, after asking. Two players in the battle: the other one is asked first. False when
   * there is nothing to take back.
   */
  take(): boolean {
    if (!this.able()) return false;
    if (this.v.casting) this.v.cancelCasting();
    this.v.input.dropAiming();
    void this.ask();
    return true;
  }

  /** The battle went back to before a decision (the view drew it afresh). */
  rewound() {
    this.undone = true;
  }

  /** The battle as the server has it is on screen: the line about a move taken back, the first word about Undo. */
  drawn() {
    if (this.undone && this.v.state) (this.undone = false), this.v.setHint(tr("The last move is undone"));
    // The first battle with Undo there: a word about it, once (2026-11-02: players coming back wouldn't know).
    if (this.v.awaitingMe && this.offered()) void this.tell();
  }

  /** "Undo the last move? Pikemen attacked the Goblins": asked first (a second misclick shouldn't undo a good move). */
  private async ask() {
    const v = this.v;
    const s = v.state!;
    const move = this.move!;
    const a = await messageBox(v.modals, fmt`${tr("Undo the last move?")}\n\n${undoWords(s, move)}`, v.myOwner(), { buttons: YES_NO });
    // (The battle moved on while asking: that move is the one to take back now, asked again.)
    if (a !== "yes" || this.move !== move || !this.able()) return;
    this.send!();
    // Two players at two screens: the other one agrees first.
    const shared = v.viewer !== undefined && s.sides.every((x) => x.controller === "human" && x.owner !== undefined && x.owner >= 0);
    v.setHint(shared ? tr("Asked the other player to agree to undo the last move") : tr("Undoing the last move..."));
  }

  /** Once on this device: what Undo is and where (the first battle where it's offered, at our first turn). */
  private async tell() {
    const v = this.v;
    if (BattleUndo.told) return;
    BattleUndo.told = true;
    // (After any window that's up, the touchpad's tips say: never two at once.)
    while (v.modals.open && !v.root.destroyed) await new Promise((r) => setTimeout(r, 400));
    if (v.root.destroyed) return;
    if (!firstTime("undoTold")) return;
    const owner = v.myOwner();
    // Only where it is and what it looks like (2026-11-02 19:26: not the whole flow): the two buttons to press, pictured.
    const menu = !!v.touch.menu?.visible && v.touch.layer.visible;
    const tiles = menu ? await menuPicture() : null;
    const tilesTexture = tiles ? v.app.renderer.generateTexture({ target: tiles, resolution: 2 }) : null;
    tiles?.destroy({ children: true });
    const options = tilesTexture ?? (await loadDef("icm003.def").catch(() => null))?.get(0)?.[0]?.texture;
    const undo = menu ? await undoPicture() : await textButton(tr("Undo"), 80, 25, () => {}, "medfont");
    // The way there as one picture (2026-11-03 10:27): the first button, the original's gold arrow, the second.
    const path = new Container();
    const first = options ? new Sprite(options) : null;
    const arrowTexture = (await loadDef("adoprta.def").catch(() => null))?.get(0)?.[0]?.texture ?? null;
    const arrow = arrowTexture ? new Sprite(arrowTexture) : null;
    let x = 0;
    for (const piece of [first, arrow, undo]) if (piece) (piece.x = x), (x += piece.width + 10), path.addChild(piece);
    const h = Math.max(...path.children.map((c) => c.height));
    for (const c of path.children) c.y = Math.round((h - c.height) / 2);
    const undoTexture = v.app.renderer.generateTexture({ target: path, resolution: 2 });
    path.destroy({ children: true });
    const caption = options ? fmt`${menu ? tr("Menu") : tr("Combat Options")} > ${tr("Undo")}` : tr("Undo");
    const components = [{ texture: undoTexture, caption }];
    // The owner's tone (2026-11-03 10:27): a slip is normal, here is the way back.
    const text = menu ? tr("Finger slipped? Don't worry: you can take back your last move any time with Undo.") : tr("Mouse slipped, or the touchpad had a hiccup? Don't worry: you can take back your last move any time with Undo (or Ctrl+Z).");
    await messageBox(v.modals, fmt`{${tr("Mistake?")}}\n\n${text}`, owner, { components });
    undoTexture.destroy(true);
    tilesTexture?.destroy(true);
  }
}
