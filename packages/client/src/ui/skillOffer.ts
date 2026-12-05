// The level-up window's skills on offer (one drawing for the desktop's LVLUPBKG and the phone's window, the owner 2026-11-13:
// "use same components and styles to build the phone version"): the pictures side by side with "or" (GENRLTXT 4)
// between them, the picked one in VCMI's CSelectableComponent's bright yellow frame, the level and name under each.
// A tap picks, a tap on the picked one learns it; the right button or a long press shows the skill's text.
import { PICKED } from "./blocks/palette.ts";
import { LEVEL_NAMES, SKILL_NAMES } from "@heroes/core";
import { Container, Graphics, Sprite, type Texture } from "pixi.js";
import { WHITE } from "../text.ts";
import { fmt, said, type Text } from "../i18n/index.ts";
import { label } from "./kit.ts";
import { skillHelp } from "./skillHelp.ts";

export interface SkillOffer {
  root: Container;
  /** Frames the `i`th skill (-1: none). */
  pick(i: number): void;
}

/**
 * The offer across `w` (its pictures' tops at 0): pictures `k` times SECSKILL's 44, names in `font` under them; the
 * desktop's are 1 and smalfont, the phone's bigger in medfont.
 */
export function skillOffer(o: {
  offer: [number, number][];
  icons: (Texture | undefined)[];
  /** Each skill's level and name as shown (two lines). */
  names: Text[];
  or: Text;
  w: number;
  k: number;
  font: "smalfont" | "medfont";
  player: number;
  chosen: number;
  tapped: (i: number) => void;
}): SkillOffer {
  const root = new Container();
  root.label = "skills on offer";
  const S = Math.round(44 * o.k);
  const slot = o.w / Math.max(1, o.offer.length);
  const line = Math.max(1, Math.round(o.k));
  // (Even and whole: a centred line at half a pixel smears the bitmap font.)
  const lw = 2 * Math.floor((slot - 8) / 2);
  const frames: Graphics[] = [];
  o.offer.forEach(([id, lvl], i) => {
    const c = new Container();
    c.label = `skill: ${LEVEL_NAMES[lvl]} ${SKILL_NAMES[id]}`;
    c.position.set(Math.round(slot * i + (slot - S) / 2), 0);
    // (Its whole column takes the tap, the name too.)
    c.addChild(new Graphics().rect(-(slot - S) / 2 + 2, -4, slot - 4, S + 50 * o.k).fill({ color: 0, alpha: 0.001 }));
    const t = o.icons[i];
    if (t) c.addChild(Object.assign(new Sprite(t), { width: S, height: S }));
    const sel = new Graphics().rect(-line / 2 - (line - 1), -line / 2 - (line - 1), S + 2 * line - 1, S + 2 * line - 1).stroke({ color: PICKED, width: line });
    sel.visible = i === o.chosen;
    frames.push(sel);
    c.addChild(sel);
    const name = label(o.names[i] ?? fmt`${said(LEVEL_NAMES[lvl])}\n${said(SKILL_NAMES[id])}`, o.font, WHITE, "center", lw);
    name.position.set(Math.round(S / 2 - lw / 2), S + 6);
    c.addChild(name);
    c.eventMode = "static";
    c.cursor = "pointer";
    skillHelp(c, o.player, id, lvl);
    c.on("pointertap", (e) => {
      if (e.button === 0) o.tapped(i);
    });
    root.addChild(c);
    // "or" between the choices, level with the pictures' middle (VCMI's CComponentBox).
    if (i > 0) {
      const or = label(o.or, o.font === "smalfont" ? "medfont" : o.font, WHITE, "center", 60);
      or.position.set(Math.round(slot * i - 30), Math.round(S / 2 - 8));
      root.addChild(or);
    }
  });
  return { root, pick: (i) => frames.forEach((g, k) => (g.visible = k === i)) };
}
