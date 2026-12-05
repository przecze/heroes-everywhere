// The original quest log (QUESTLOG.PCX, a parchment scroll): the quests the player has been
// given by Seer's Huts and Quest Guards, open ones first; the painted check mark closes it. The parchment, where the
// list and the counts stand on it and the quests' colours are this file's, for the desktop's scroll and the phone's
// (ui/mobileQuests.ts) alike.
import { Container, Graphics, Sprite, type Texture } from "pixi.js";
import type { CreatureStats } from "@heroes/core";
import { loadImage } from "../assets.ts";
import { WHITE, YELLOW } from "../text.ts";
import { FingerArea, label } from "./kit.ts";
import { type Modals } from "./modals.ts";
import { mobileQuests } from "./mobileQuests.ts";
import { phoneSized } from "./screen.ts";
import { QUESTLOG, part, tiledPart } from "./blocks/windowParts.ts";
import { tr, said, fmt, type Text } from "../i18n/index.ts";

export interface QuestEntry {
  title: Text;
  text: Text;
  done: boolean;
  /** Pictures of what the quest asks for and what it gives (VCMI's quest log shows both under the text); phones only, the scroll has no room. */
  asks?: QuestPicture[];
  gives?: QuestPicture[];
}

export interface QuestPicture {
  texture: Texture;
  caption: Text;
  /** What a held picture says (componentView's), a creature its card. */
  help?: Text;
  creature?: { c: CreatureStats; count: number };
}

const BROWN: readonly [number, number, number] = [80, 48, 24];
const GREY: readonly [number, number, number] = [130, 110, 90];

/** A quest's words on the parchment, every layout's: its title, its text (a done quest's both greyed). */
export const questColours = (done: boolean) => ({ title: done ? GREY : YELLOW, text: done ? GREY : BROWN });

/** Where the list stands on the parchment (`h` tall): inside the red lines, left of the scroll bar. */
export const questPage = (h: number) => ({ x: 36, y: 112, w: 296, h: h - QUESTLOG.h + 340 });
/** The foot's painted pieces on a parchment `h` tall: the check mark, the scroll bar's arrows, the counts' box. */
export const questFoot = (h: number) => ({
  ok: { x: 322, y: h - QUESTLOG.h + 466, w: 34, h: 36 },
  arrows: [[111, -1], [h - QUESTLOG.h + 439, 1]] as const,
  counts: { x: 36, y: h - QUESTLOG.h + 476, w: 280 },
});

/**
 * The parchment `h` tall (at least its head and foot; QUESTLOG.h is the original picture): QUESTLOG's head, its page
 * repeated down, its foot. Null without the picture.
 */
export async function questScroll(h: number): Promise<Container | null> {
  const { head, page, foot } = QUESTLOG.parts;
  const [top, mid, end] = await Promise.all([part(QUESTLOG, "head", -1), tiledPart(QUESTLOG, "page", -1, page.w, Math.max(0, h - head.h - foot.h)), part(QUESTLOG, "foot", -1)]);
  if (!top || !mid || !end) return null;
  mid.y = head.h;
  end.y = h - foot.h;
  const c = new Container();
  c.label = "quest scroll";
  c.addChild(top, mid, end);
  return c;
}

/** "3 open, 2 completed" under the list. */
export const questCounts = (quests: QuestEntry[]): Text => {
  const open = quests.filter((q) => !q.done).length;
  return quests.length ? tr("%1 open, %2 completed", open, quests.length - open) : said("");
};

/** A painted piece of the parchment that does something when tapped (its check mark, its arrows). */
export function paintedButton(r: { x: number; y: number; w: number; h: number }, tap: () => void): Graphics {
  const g = new Graphics().rect(r.x, r.y, r.w, r.h).fill({ color: 0, alpha: 0.001 });
  g.hitArea = new FingerArea(g, r.w, r.h, r.x, r.y);
  g.eventMode = "static";
  g.cursor = "pointer";
  g.on("pointertap", tap);
  return g;
}

export async function questLog(modals: Modals, quests: QuestEntry[]): Promise<void> {
  // Phones: a page of quest cards in big text.
  if (phoneSized()) return mobileQuests(modals, quests);
  const win = new Container();
  win.addChild((await questScroll(QUESTLOG.h)) ?? new Sprite(await loadImage("questlog.pcx", true)));
  const area = questPage(QUESTLOG.h);
  const foot = questFoot(QUESTLOG.h);
  const list = new Container();
  list.mask = win.addChild(new Graphics().rect(area.x, area.y, area.w, area.h).fill(0xffffff));
  win.addChild(list);
  const footer = label(said(""), "smalfont", WHITE, "center", foot.counts.w);
  footer.position.set(foot.counts.x, foot.counts.y);
  win.addChild(footer);
  let scroll = 0;
  const draw = (): void => {
    list.removeChildren().forEach((c) => c.destroy());
    let y = area.y + 4 - scroll;
    if (!quests.length) {
      const l = label(tr("You haven't been given any quests."), "medfont", BROWN, "center", 290);
      l.position.set(38, 140);
      list.addChild(l);
    }
    for (const q of quests) {
      const c = questColours(q.done);
      const title = label(fmt`${q.title}${q.done ? tr(" (completed)") : said("")}`, "medfont", c.title, "left", 290);
      title.position.set(40, y);
      list.addChild(title);
      y += title.height + 2;
      const body = label(wrap(q.text, 44), "smalfont", c.text, "left", 290);
      body.position.set(40, y);
      list.addChild(body);
      y += body.height + 14;
    }
    // No further down than the last quest's end at the frame's foot.
    const max = Math.max(0, y + scroll - area.y - 4 - (area.h - 10));
    if (scroll > max) return ((scroll = max), draw());
    footer.value = questCounts(quests);
  };
  draw();
  return new Promise((resolve) => {
    let close = () => {};
    const done = () => (close(), resolve());
    // The check mark is part of the picture.
    win.addChild(paintedButton(foot.ok, done));
    win.eventMode = "static";
    win.on("wheel", (e) => {
      scroll = Math.max(0, scroll + (e.deltaY > 0 ? 30 : -30));
      draw();
    });
    // The scroll bar's arrows, painted on the scroll.
    for (const [y, d] of foot.arrows) win.addChild(paintedButton({ x: 336, y, w: 18, h: 16 }, () => ((scroll = Math.max(0, scroll + 30 * d)), draw())));
    close = modals.show(win, {
      onKey: (k) => {
        if (k === "Escape" || k === "Enter" || k === "q") done();
        else if (k === "ArrowDown") (scroll += 30, draw());
        else if (k === "ArrowUp") (scroll = Math.max(0, scroll - 30), draw());
        return true;
      },
    });
  });
}

/** Breaks text into lines of about `width` characters (labels don't wrap by themselves). */
function wrap(text: string, width: number): Text {
  return said(text
    .split("\n")
    .map((para) => {
      const out: string[] = [];
      let line = "";
      for (const word of para.split(" ")) {
        if ((line + " " + word).trim().length > width) {
          out.push(line.trim());
          line = word;
        } else line += " " + word;
      }
      out.push(line.trim());
      return out.join("\n");
    })
    .join("\n"));
}
