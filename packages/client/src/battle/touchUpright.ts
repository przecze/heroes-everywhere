// Upright battle (touchLayout.ts layoutUpright): the band over the field, as one of the original's windows (the owner,
// 2026-10-27: "use borders and ornaments"): the windows' leather in their rim (the double gold line, the player's
// colour, the knots), each commanding hero's portrait in the result window's portrait box at its end, a gold line
// between it and who moves next. A side with no hero (monsters, a town's guards) has no box: the queue takes its room.
import { Container, Graphics, Sprite, type Texture, TilingSprite } from "pixi.js";
import { extra } from "../settings.ts";
import { CPRESULT, RIM } from "../ui/blocks/windowParts.ts";
import { phoneFrame } from "../ui/blocks/phoneFrames.ts";
import { GOLD as GOLD_TRIM } from "../ui/blocks/menuBlocks.ts";
import { cutoutTop } from "../ui/screen.ts";
import { SCREEN_W } from "./layout.ts";
import { queueCell } from "./queueCell.ts";
import type { QueueRow } from "./touchLayout.ts";

/** Upright: the band over the field for the heroes and who moves next (canvas pixels; the screen is 800 across). */
export const UPRIGHT_TOP = 126;
/** Upright: where the field starts on the canvas: the band under a camera's (the punch hole sat over the middle of who
 * moves next: the owner, 2026-11-03). */
export const uprightFieldTop = () => UPRIGHT_TOP + cutoutTop();

export interface UprightBand {
  /** Still the band's latest draw (its rim comes in later, only onto the draw it was for). */
  alive: () => boolean;
  /** The player watching (the rim's colour). */
  player: number;
  /** The windows' leather (DIBOXBCK) and the result window's portrait box (CPRESULT's); null: the stand-ins. */
  ground: Texture | null;
  portraitBox: Texture | null;
  /** The commanding heroes' portraits (null: no hero on that side), and the sides' flag colours. */
  heroFaces: ({ tex: Texture; onTap: () => void } | null)[];
  sideFlags: [number, number];
  /** Who moves next, and the stack picked (white-framed). */
  queueRows: QueueRow[];
  picked: number | undefined;
  onStackTap: (unit: number) => void;
}

/** Fills `t` (placed at the band's top, 6 pixels in) with the band. */
export function fillUprightBand(t: Container, o: UprightBand) {
  // (In t: the band from -6 to UPRIGHT_TOP - 6.)
  const y0 = -6;
  // (Under a camera's band the ground goes on up to the screen's top: the band's own pieces start under it.)
  const cut = cutoutTop();
  t.addChild(o.ground ? Object.assign(new TilingSprite({ texture: o.ground, width: SCREEN_W, height: UPRIGHT_TOP + cut }), { y: y0 - cut }) : new Graphics().rect(0, y0 - cut, SCREEN_W, UPRIGHT_TOP + cut).fill(0x3a2814));
  void phoneFrame(SCREEN_W, UPRIGHT_TOP, o.player).then((rim) => {
    if (!o.alive()) return rim.destroy({ children: true });
    rim.y = y0;
    t.addChildAt(rim, 1);
  });
  // Inside the rim, a few pixels clear of it.
  const inX = RIM + 6;
  const inY = y0 + RIM + 4;
  const H = UPRIGHT_TOP - 2 * RIM - 8;
  const box = CPRESULT.parts.portrait;
  const kb = o.portraitBox ? H / box.h : 0;
  const faceW = o.portraitBox ? Math.round(58 * kb) : Math.round((H * 58) / 64);
  const faceH = o.portraitBox ? Math.round(64 * kb) : H;
  const outer = o.portraitBox ? Math.round(box.w * kb) : faceW + 4;
  let x0 = inX;
  let x1 = SCREEN_W - inX;
  for (const side of [0, 1] as const) {
    const f = o.heroFaces[side];
    if (!f) continue;
    const bx = side === 0 ? inX : SCREEN_W - inX - outer;
    const x = o.portraitBox ? bx + Math.round(6 * kb) : bx + 2;
    const y = inY + (o.portraitBox ? Math.round(6 * kb) : 0);
    if (o.portraitBox) t.addChild(Object.assign(new Sprite(o.portraitBox), { x: bx, y: inY, width: outer, height: H, label: "part: portrait" }));
    else t.addChild(new Graphics().rect(x - 2, inY - 2, faceW + 4, H + 4).fill(o.sideFlags[side]));
    const pic = Object.assign(new Sprite(f.tex), { x, y, width: faceW, height: faceH });
    pic.eventMode = "static";
    pic.cursor = "pointer";
    pic.label = `button: ${side === 0 ? "left" : "right"} hero`;
    pic.on("pointertap", f.onTap);
    // Held, the same (a hold is "rightdown", touch.ts; The owner's note 2026-10-30: in the tactics phase it did nothing).
    pic.on("rightdown", f.onTap);
    t.addChild(pic);
    // The thin gold line between the portrait and the queue (the windows' trim between parts).
    const lx = side === 0 ? bx + outer + 8 : bx - 10;
    t.addChild(new Graphics().rect(lx, inY + 2, 2, H - 4).fill(GOLD_TRIM));
    if (side === 0) x0 = lx + 10;
    else x1 = lx - 8;
  }
  // Who moves next, left to right, as many as fit between the heroes: small cells (the owner: smaller, more of them),
  // the first (whose turn it is) a size up in a gold frame.
  const cell = 50;
  const big = Math.min(76, H);
  const gap = 3;
  const room = x1 - x0;
  const n = Math.max(0, 1 + Math.floor((room - big - gap) / (cell + gap)));
  const shownRows = o.queueRows.slice(0, n);
  const used = shownRows.length ? big + (shownRows.length - 1) * (cell + gap) + (shownRows.length > 1 ? gap : 0) : 0;
  let x = x0 + Math.round((room - used) / 2);
  const H0 = inY;
  shownRows.forEach((r, i) => {
    const current = i === 0 && !r.nextRound && extra("battleCues");
    const size = current ? big : cell;
    const c = new Container();
    c.position.set(x, H0 + Math.round((H - size) / 2));
    x += size + gap + (current ? gap : 0);
    // The queue's own cell (queueCell.ts), as on every layout: the stack to move gold-framed, the one picked white.
    c.addChild(queueCell({ portrait: r.portrait, count: r.count, flag: r.flag, size, current, picked: o.picked === r.unit, nextRound: r.nextRound }));
    c.eventMode = "static";
    c.cursor = "pointer";
    c.label = `button: ${r.count} ${r.count === 1 ? r.creature.name : r.creature.plural}`;
    c.on("pointertap", () => o.onStackTap(r.unit));
    t.addChild(c);
  });
}
