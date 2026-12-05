// The quest log on a phone: the original's parchment (questLog.ts questScroll), as tall as the screen has room for and
// as wide as the phone upright, its quests in big text one under the other (open ones first, as the log has them),
// dragged up and down, with the pictures of what each asks and gives; the counts in the foot's box and the painted
// check mark that closes it, as the desktop's.
import { SHEET_NAME, SHEET_TEXT, phoneRoom, placeSideways } from "./blocks/phoneWindow.ts";
import { Container, Graphics, Sprite } from "pixi.js";
import { WHITE } from "../text.ts";
import { type Modals } from "./modals.ts";
import { explainHeld } from "./dialogs.ts";
import { screenPlayer } from "./creatureInfo.ts";
import { type QuestEntry, type QuestPicture, paintedButton, questColours, questCounts, questFoot, questPage, questScroll } from "./questLog.ts";
import { bigText, openPage, scrollList } from "./mobilePage.ts";
import { QUESTLOG } from "./blocks/windowParts.ts";
import { screenSize } from "./screen.ts";
import { tr, said, fmt, type Text } from "../i18n/index.ts";

/** Sideways the parchment no bigger than this (its words are big enough there at the sheets' size). */
const SIDEWAYS_K = 1.1;
/** The shortest parchment: its head and foot with a little of the page between. */
const SHORTEST = QUESTLOG.parts.head.h + QUESTLOG.parts.foot.h + 20;

export async function mobileQuests(modals: Modals, quests: QuestEntry[]): Promise<void> {
  // The parchment is the window (no leather round it).
  const page = await openPage(modals, { bare: true, ownWindow: true, draw: () => draw() });
  // Drawn again when the layout changes (the phone turned).
  const draw = async () => {
    const { W, H, top, band } = phoneRoom();
    const up = screenSize.portrait;
    const k = up ? (W - 8) / QUESTLOG.w : Math.min(SIDEWAYS_K, (H - 8 - band) / SHORTEST);
    // How tall the parchment may be, and how tall its quests want it.
    const room = Math.floor((up ? H - top - 6 : H - 8 - band) / k);
    const inner = questPage(QUESTLOG.h);
    const list = questList(quests, inner.w);
    const h = Math.max(SHORTEST, Math.min(room, Math.max(QUESTLOG.h, QUESTLOG.h - inner.h + list.height + 16)));
    const root = new Container();
    const scroll = await questScroll(h);
    if (scroll) root.addChild(scroll);
    else root.addChild(new Graphics().rect(0, 0, QUESTLOG.w, h).fill(0x8c6b4a));
    const area = questPage(h);
    const listed = scrollList(list, { x: area.x, y: area.y + 4, w: area.w, h: area.h - 8 });
    root.addChild(listed.view);
    const foot = questFoot(h);
    const counts = bigText(questCounts(quests), "medfont", WHITE, SHEET_TEXT, { w: foot.counts.w, center: true });
    counts.position.set(foot.counts.x, foot.counts.y - 3);
    root.addChild(counts, paintedButton(foot.ok, () => page.close()));
    // The painted arrows move the list a quarter of the page.
    const nudge = (d: number) => listed.view.emit("wheel", { deltaY: d * area.h * 0.25 } as never);
    for (const [y, d] of foot.arrows) root.addChild(paintedButton({ x: 336, y, w: 18, h: 16 }, () => nudge(d)));
    if (up) {
      root.scale.set(k);
      root.position.set(Math.round((W - QUESTLOG.w * k) / 2), Math.round(top + (H - top - h * k) / 2));
    } else placeSideways(root, QUESTLOG.w, h, k);
    page.setContent(root);
  };
  await draw();
  return page.show();
}

/** The quests one under the other, `w` wide: each one's title, text and pictures in its colours on the parchment. */
function questList(quests: QuestEntry[], w: number): Container {
  const content = new Container();
  let y = 0;
  if (!quests.length) content.addChild(bigText(tr("You haven't been given any quests."), "medfont", questColours(false).text, SHEET_NAME, { wrap: w }));
  for (const q of quests) {
    const c = questColours(q.done);
    const title = bigText(fmt`${q.title}${q.done ? tr(" (completed)") : said("")}`, "medfont", c.title, SHEET_NAME, { wrap: w - 4 });
    title.position.set(2, y);
    y += title.height + 2;
    const body = bigText(q.text, "medfont", c.text, SHEET_TEXT, { wrap: w - 4 });
    body.position.set(2, y);
    y += body.height + 6;
    content.addChild(title, body);
    // Required, then Reward, one under the other.
    for (const [label, row] of [[tr("Required"), q.asks], [tr("Reward"), q.gives]] as const) {
      if (!row?.length) continue;
      const r = pictureRow(label, row, w - 4, q.done);
      r.position.set(2, y);
      content.addChild(r);
      y += r.height + 6;
    }
    y += 14;
  }
  return content;
}

/** A label and the quest's pictures along a row (the original's 82 px icons, captions centred under them), wrapping when they don't fit. */
function pictureRow(label: Text, row: QuestPicture[], width: number, done: boolean): Container {
  const out = new Container();
  const tag = bigText(label, "medfont", questColours(done).title, SHEET_TEXT);
  out.addChild(tag);
  const cell = Math.floor(width / 2);
  let x = 0;
  let y = tag.height + 4;
  let lineH = 0;
  for (const p of row) {
    if (x && x + cell > width) ((x = 0), (y += lineH + 6), (lineH = 0));
    const icon = new Sprite(p.texture);
    icon.alpha = done ? 0.6 : 1;
    icon.position.set(x + (cell - icon.width) / 2, y);
    const cap = bigText(p.caption, "medfont", questColours(done).text, SHEET_TEXT, { w: cell - 8, center: true });
    cap.position.set(x + 4, y + icon.height + 2);
    // Each picture explains itself held, as a message's (a creature its card, an artifact its text).
    explainHeld(icon, p, screenPlayer());
    out.addChild(icon, cap);
    x += cell;
    lineH = Math.max(lineH, icon.height + 2 + cap.height);
  }
  return out;
}
