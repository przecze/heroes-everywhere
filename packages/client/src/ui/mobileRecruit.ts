// The recruit window on phones (2026-11-06 19:40): an upright sheet with one-line prices, big counts, a big
// slider and big Max / Recruit / Cancel; sideways two columns, the controls on the thumb's side. recruit.ts opens it.
import { explain } from "./dialogs.ts";
import { PICKED } from "./blocks/palette.ts";
import { type CreatureStats, affordableCount } from "@heroes/core";
import { Container, Graphics, Sprite } from "pixi.js";
import { creatureHold } from "./stackWindow.ts";
import { loadDef } from "../assets.ts";
import { GameText, WHITE, YELLOW } from "../text.ts";
import { DefButton } from "./kit.ts";
import { type Modals } from "./modals.ts";
import { Slider } from "./blocks/slider.ts";
import { tr, said, type Text } from "../i18n/index.ts";
import { oneHand, screenSize } from "./screen.ts";
import { bigText, openPage } from "./mobilePage.ts";
import { SHEET_IN, SHEET_NAME, SHEET_TEXT, SPLIT, fitSheet, placeSideways, sheetFoot, sidewaysScale, splitLine } from "./blocks/phoneWindow.ts";
import { FRAME_PAD as P } from "./blocks/phoneFrames.ts";
import type { RecruitChoice } from "./recruit.ts";
import { creatureCard } from "./creaturePic.ts";
import { TPRCRT, sunkenBox } from "./blocks/windowParts.ts";

/**
 * A price on one line for the phone window: each resource's small picture (SMALRES, gold first) and its amount in the
 * medium font at `k`, side by side, `w` wide and centred in it.
 */
async function priceLine(cost: number[], times: number, k: number, color: readonly [number, number, number], w: number, name?: Text): Promise<Container> {
  const line = new Container();
  line.label = "picture: price";
  const icons = (await loadDef("smalres.def").catch(() => null))?.get(0) ?? [];
  const used = cost.map((n, i) => [i, n * times]).filter(([, n]) => n > 0).reverse();
  if (!used.length) used.push([6, 0]);
  let x = 0;
  // Its name before it on the same line (the price per troop: a line saved for the counts and the slider).
  if (name) {
    const head = bigText(name, "medfont", YELLOW, k);
    line.addChild(head);
    x += head.width + 12;
  }
  const ik = k * 1.2;
  for (const [res, n] of used) {
    const amount = bigText(said(String(n)), "medfont", color, k);
    const f = icons[res];
    if (f) {
      const icon = Object.assign(new Sprite(f.texture), { x, y: Math.round((amount.height - f.texture.height * ik) / 2) });
      icon.scale.set(ik);
      line.addChild(icon);
      x += Math.round(f.texture.width * ik) + 4;
    }
    amount.position.set(x, 0);
    line.addChild(amount);
    x += amount.width + 14;
  }
  line.x = Math.round((w - (x - 14)) / 2);
  const box = new Container();
  box.addChild(line);
  return box;
}

/**
 * The recruit window on a phone (2026-11-06 19:40: "the price per unit and total presented differently, on
 * top, on bottom ... then you get a lot of width to make the slider and buttons and counts bigger"):
 * one of phoneWindow's sheets, its title in the rim. Top to bottom: the creature cards (a tap picks, a hold shows the
 * creature), the price per troop on one line under them, the two counts (available, to recruit) big, the slider across
 * the whole window at a finger's size, the total on one line, then Max, Recruit and Cancel along the foot. Sideways
 * the cards and the price per troop at one side, the counts, slider, total and buttons at the thumb's.
 * The counts and the two prices stand on the original window's own sunken boxes (windowParts' TPRCRT), bigger.
 */
export async function mobileRecruit(modals: Modals, player: number, title: Text | ((c: CreatureStats) => Text), choices: RecruitChoice[], resources: number[], fits?: (creature: number) => boolean): Promise<{ index: number; count: number } | null> {
  const titleOf = (i: number) => (typeof title === "function" ? title(choices[i].creature) : title);
  let sel = 0;
  let count = 0;
  const maxFor = (i: number) => {
    const ch = choices[i];
    return fits && !fits(ch.creature.id) ? 0 : affordableCount(ch.cost, resources, ch.available);
  };
  let result: { index: number; count: number } | null = null;
  const take = () => count > 0 && ((result = { index: sel, count }), shell.close());
  let refresh: () => Promise<void> = async () => {};
  const set = (v: number) => ((count = Math.max(0, Math.min(v, maxFor(sel)))), void refresh());
  const select = (i: number) => {
    sel = i;
    count = maxFor(i);
    void refresh();
  };
  const shell = await openPage(modals, {
    bare: true,
    title: titleOf(0),
    draw: () => void draw(),
    keys: (key) => {
      if (key === "Enter") return void take(), true;
      if (key === "Escape") return shell.close(), true;
      if (key === "ArrowLeft") set(count - 1);
      else if (key === "ArrowRight") set(count + 1);
      else if (key === "m" || key === "End") set(maxFor(sel));
      else if (key === "Home") set(0);
      else if (key === "Tab" && choices.length > 1) select((sel + 1) % choices.length);
      return true;
    },
  });

  const draw = async () => {
    const upright = screenSize.portrait;
    const IN = upright ? SHEET_IN : 280;
    const root = new Container();
    root.label = "window: recruit";

    // The cards, side by side; a tap picks one, a hold shows the creature.
    const cards = await Promise.all(choices.map((ch) => creatureCard(ch.creature)));
    const row = new Container();
    row.label = "panel: creatures to recruit";
    const frames: Graphics[] = [];
    cards.forEach((card, i) => {
      card.position.set(i * 104 + 1, 1);
      const frame = new Graphics().rect(-1, -1, 102, 132).stroke({ color: PICKED, width: 2 });
      frames.push(frame);
      card.addChild(frame);
      card.eventMode = "static";
      card.cursor = "pointer";
      card.on("pointertap", (e) => e.button !== 2 && select(i));
      creatureHold(card, modals, player, choices[i].creature, () => ({ count: choices[i].available }));
      row.addChild(card);
    });

    // The counts: available and to recruit, each its name over its number, big.
    const countCol = async (name: Text) => {
      const c = new Container();
      const head = bigText(name, "medfont", YELLOW, SHEET_TEXT, { w: IN / 2 - 8, center: true });
      const n = bigText(said("0"), "bigfont", WHITE, 1.5, { w: IN / 2 - 8, center: true });
      n.position.set(0, head.height + 6);
      // (The original's count box under the number.)
      const box = await sunkenBox(TPRCRT, "count", player, IN / 2 - 24, Math.round(n.height) + 8);
      if (box) c.addChild(Object.assign(box, { x: 8, y: head.height + 2 }));
      c.addChild(head, n);
      return { c, n };
    };
    const [avail, want] = await Promise.all([countCol(tr("Available")), countCol(tr("Recruit"))]);
    avail.c.label = "text: available";
    want.c.label = "text: to recruit";

    // The slider across the window, at a finger's size.
    const SK = 1.7;
    const slider = new Slider(Math.floor(IN / SK));
    slider.scale.set(SK);
    await slider.ready;
    slider.onChange = (v) => ((count = v), void refresh());

    const maxB = new DefButton("ircbtns.def", 0, 0);
    maxB.onClick = () => set(maxFor(sel));
    const buy = new DefButton("iby6432.def", 0, 0);
    buy.onClick = take;
    explain(buy, modals, player, () => (choices[sel].available <= 0 ? tr("No creatures to recruit.") : fits && !fits(choices[sel].creature.id) ? tr("There's no room in the army for them.") : maxFor(sel) <= 0 ? tr("Not enough resources.") : null));
    const cancel = new DefButton("icn6432.def", 0, 0);
    cancel.onClick = () => shell.close();
    await Promise.all([maxB.ready, buy.ready, cancel.ready]);
    const bk = Math.min(1.6, (IN - 16) / (maxB.width + buy.width + cancel.width));

    const totalHead = bigText(tr("Total Cost"), "medfont", YELLOW, SHEET_TEXT, { w: IN, center: true });
    const perBox = new Container();
    const totalBox = new Container();
    perBox.label = "picture: cost per troop";
    totalBox.label = "picture: total cost";
    // (Each price on the original's box: the per-troop line on a title's plate, the total on a price's.)
    const [perBack, totalBack] = await Promise.all([sunkenBox(TPRCRT, "plate", player, IN - 8, 34), sunkenBox(TPRCRT, "price", player, IN - 8, 38)]);

    // The column of controls from y (x0 its left), its end.
    const controls = (x0: number, y: number) => {
      avail.c.position.set(x0 + 4, y);
      want.c.position.set(x0 + IN / 2 + 4, y);
      y += avail.c.height + 10;
      slider.position.set(x0 + Math.round((IN - slider.width) / 2), y);
      y += Math.round(slider.height) + 14;
      totalHead.position.set(x0, y);
      y += totalHead.height + 2;
      y += 4;
      if (totalBack) root.addChild(Object.assign(totalBack, { x: x0 + 4, y: y - 6 }));
      totalBox.position.set(x0, y);
      y += 28 + 14;
      root.addChild(avail.c, want.c, slider, totalHead, totalBox);
      return sheetFoot(root, [maxB, buy, cancel], y, bk, x0, IN);
    };
    // The cards over the price per troop, from y; its end.
    const creatures = (x0: number, y: number) => {
      // (Three cards, the War Machine Factory's, sideways: a little smaller to fit the side.)
      row.scale.set(Math.min(1, IN / row.width));
      row.position.set(x0 + Math.round((IN - row.width) / 2), y);
      y += Math.round(132 * row.scale.y) + 10;
      y += 4;
      if (perBack) root.addChild(Object.assign(perBack, { x: x0 + 4, y: y - 6 }));
      perBox.position.set(x0, y);
      root.addChild(row, perBox);
      return y + 30;
    };

    refresh = async () => {
      const ch = choices[sel];
      const max = maxFor(sel);
      count = Math.max(0, Math.min(count, max));
      frames.forEach((f, i) => (f.visible = i === sel));
      // The title in the rim names the picked creature (HotA's "Recruit Halberdiers", then "Recruit Pikemen").
      const head = root.parent?.children.find((c) => c.label?.startsWith("title:"));
      if (head instanceof GameText) (head.value = titleOf(sel)), (head.label = `title: ${titleOf(sel)}`);
      buy.disabled = count <= 0;
      maxB.disabled = count >= max;
      avail.n.value = said(String(ch.available - count));
      want.n.value = said(String(count));
      slider.range(max, count);
      const [per, total] = await Promise.all([priceLine(ch.cost, 1, SHEET_TEXT, WHITE, IN, tr("Cost Per Troop")), priceLine(ch.cost, count, SHEET_NAME, WHITE, IN)]);
      if (root.destroyed) return;
      perBox.removeChildren().forEach((c) => c.destroy({ children: true }));
      totalBox.removeChildren().forEach((c) => c.destroy({ children: true }));
      perBox.addChild(per);
      totalBox.addChild(total);
    };
    await refresh();

    if (upright) {
      let y = creatures(P, P);
      y += 8;
      splitLine(root, P, y, IN);
      y = controls(P, y + SPLIT + 4);
      fitSheet(root, y + P);
    } else {
      const thumbLeft = oneHand() === "left";
      const cx = thumbLeft ? P + IN + SPLIT : P;
      const kx = thumbLeft ? P : P + IN + SPLIT;
      const a = creatures(cx, P);
      const b = controls(kx, P);
      const h = Math.max(a, b) - P;
      splitLine(root, P + IN, P, h, true);
      const dw = 2 * IN + 2 * P + SPLIT;
      const dh = h + 2 * P;
      placeSideways(root, dw, dh, sidewaysScale(dw, dh, P), P);
    }
    shell.setContent(root);
    void refresh();
  };
  // As the desktop's: the slider starts at the most the treasury buys.
  count = maxFor(0);
  await draw();
  await shell.show();
  return result;
}
