// New Game on a phone (ui/mobileNewGame.ts): the chosen scenario's card, its name, description, conditions, difficulty,
// the HotA content and rules row, and the buttons (Advanced Options, Begin, Back). Drawn through the page (NewGamePage).
import { Container, Sprite } from "pixi.js";
import { extra } from "../settings.ts";
import { hotaContentCheck, rulesScroll, setHotaContent } from "./blocks/setupBlocks.ts";
import { WHITE, YELLOW } from "../text.ts";
import { DefButton, helpRow, loadButtonHelp } from "./kit.ts";
import { K, panelBack, panelBox } from "./blocks/menuBlocks.ts";
import { aiMapNote } from "../aiMaps.ts";
import { aiMapLine } from "./blocks/aiMapLine.ts";
import { barButton, bigText, scrollList } from "./mobilePage.ts";
import { RATINGS, SIZES, hotaLock } from "./newGameModel.ts";
import { difficultyNames } from "./newGameParts.ts";
import { tr, said, fmt } from "../i18n/index.ts";

import type { NewGamePage } from "./newGamePanels.ts";
// ---- the card: name, description, conditions, difficulty, and the buttons ----------------------
export async function drawScenarioCard(ng: NewGamePage) {
  ng.card.removeChildren().forEach((c) => c.destroy({ children: true }));
  const m = ng.chosen;
  ng.card.addChild(Object.assign(panelBack(ng.C.w, ng.C.h), { x: ng.C.x, y: ng.C.y }));
  if (!m) return;
  const x = ng.C.x + 14;
  const w = ng.C.w - 28;
  const top = ng.C.y;
  const sz = ng.frame(ng.art.sizeIcons, SIZES[m.size]?.[1] ?? 0);
  if (sz) ng.card.addChild(Object.assign(new Sprite(sz), { x: x + w - 40, y: top + 10, scale: { x: 1.25, y: 1.25 } }));
  const name = bigText(said(m.name) || said(m.file), "bigfont", YELLOW, 1.25, { wrap: w - 50 });
  name.position.set(x, top + 10);
  ng.card.addChild(name);
  // The buttons along the foot: Advanced options (a toggle), Begin, Back.
  const footH = 36 * K + 12;
  const footY = ng.C.y + ng.C.h - footH;
  // Advanced Options / Show Scenarios: a finger-high button in two lines (the owner: the original's thin bar was
  // hard to hit and its letters small), right of the chess pieces, or a row of its own when the card is narrow.
  const piecesW = 5 * 34 * K;
  const advRoom = w - piecesW - 12;
  const beside = advRoom >= 150;
  const advText = ng.view === "options" ? tr("Show Scenarios") : tr("Advanced Options");
  // (Drawn at 1.25: the medium font at a size a phone reads.)
  const adv = await barButton(advText, beside ? Math.min(advRoom, 230) : Math.min(w, 300), Math.round(32 * K), () => {
    ng.view = ng.view === "options" ? "list" : "options";
    void ng.drawList();
    void ng.drawCard();
  });
  adv.label = `button: ${ng.view === "options" ? "Show Scenarios" : "Advanced Options"}`;
  const advRow = beside ? 0 : Math.round(adv.height) + 10;
  // Difficulty: the original's five chess pieces, the chosen one pressed, with the rating.
  const diffY = footY - 32 * K - 34 - advRow;
  ng.card.addChild(Object.assign(bigText(tr(`Difficulty: %1 (%2%)`, (await difficultyNames())[ng.difficulty], RATINGS[ng.difficulty]), "medfont", YELLOW, 1.25, { w }), { x, y: diffY - 26 }));
  // (A long press shows the piece's meaning, HELP.TXT 24-28 as the original's right click; The owner 2026-11-02.)
  await loadButtonHelp().catch(() => {});
  let piecesRight = x + piecesW - 4 * K;
  for (let i = 0; i < 5; i++) {
    const b = new DefButton(`gspbut${i + 3}.def`, x + i * 34 * K, diffY, -1, i === ng.difficulty ? [1, 1, 2, 3] : [0, 1, 2, 3]);
    b.scale.set(K);
    b.label = `button: ng.difficulty ${i + 1}`;
    const row = helpRow(24 + i);
    if (row) ((b.hint = row.hover), (b.help = row.help));
    b.onClick = () => ((ng.difficulty = i), void ng.drawCard());
    ng.card.addChild(b);
    if (i === 4) piecesRight = await b.ready.then(() => b.x + b.width, () => piecesRight);
  }
  // The conditions stay in view above the difficulty (a long description pushed the Loss line out of the card);
  // the description between them and the name is what's dragged when long.
  const conds = new Container();
  let cy = 0;
  for (const [icons, idx, lines, title] of [
    [ng.art.victIcons, m.victory < 0 ? 11 : m.victory, ng.art.vc[m.victory + 1], "Victory"],
    [ng.art.lossIcons, m.loss < 0 ? 3 : m.loss, ng.art.lc[m.loss + 1], "Loss"],
  ] as const) {
    const icon = ng.frame(icons, idx);
    if (icon) conds.addChild(Object.assign(new Sprite(icon), { x: 0, y: cy, scale: { x: 1.25, y: 1.25 } }));
    const t = bigText(fmt`${tr(title)}: ${said(lines) ?? said("")}`, "medfont", WHITE, 1.25, { wrap: w - 56 });
    t.position.set(48, cy + 4);
    conds.addChild(t);
    cy += Math.max(44, t.height + 12);
  }
  // HotA content and the game rules (additions, EXTRAS gameRules): one row above the difficulty, in sight whatever
  // the left panel shows: the horn's check (locked on for a map made with HotA's content) and the blue scroll.
  let rulesH = 0;
  if (extra("gameRules")) {
    const o = ng.setup.peek(m);
    const changed = () => (ng.view === "options" && void ng.drawList(), void ng.drawCard());
    const [hota, rules] = await Promise.all([
      hotaContentCheck(ng.modals, !o.noHota, hotaLock(m), (on) => (setHotaContent(ng.optionsFor(m), on), changed()), 1.25, "medfont"),
      rulesScroll(ng.modals, ng.optionsFor(m), changed, 1.25, "medfont"),
    ]);
    rulesH = Math.max(hota.height, rules.height) + 10;
    const row = new Container({ label: "content and rules" });
    rules.position.set(Math.max(Math.round(hota.width) + 16, w - Math.round(rules.width)), Math.round((rulesH - 4 - rules.height) / 2));
    hota.position.set(0, Math.round((rulesH - 4 - hota.height) / 2));
    row.addChild(hota, rules);
    if (row.width > w) row.scale.set(w / row.width);
    row.position.set(x, diffY - 30 - rulesH);
    ng.card.addChild(row);
  }
  const condsY = diffY - 34 - rulesH - cy;
  conds.position.set(x, condsY);
  ng.card.addChild(conds);
  const body = new Container();
  // How the computer plays this map (an addition, EXTRAS aiMapNote): the description's first line, in sight before
  // any dragging (under a long description it was never seen); a tap tells what the test games saw.
  const note = await aiMapNote(m.file);
  if (note) body.addChild(aiMapLine(ng.modals, note, { font: "medfont", k: 1.25, whole: true, wrap: w - 8 }));
  body.addChild(Object.assign(bigText(said(m.description) || tr("No description."), "medfont", WHITE, 1.25, { wrap: w - 8 }), { y: note ? Math.round(body.height) + 8 : 0 }));
  const bodyTop = top + 14 + name.height + 10;
  ng.card.addChild(scrollList(body, { x, y: bodyTop, w, h: Math.max(40, condsY - 6 - bodyTop) }).view);
  // The card's recessed boxes, as GSELPOP1's: the name's, the description's, the conditions', the pieces'.
  const boxes = [
    [top + 6, bodyTop - 4],
    [bodyTop - 2, condsY - 4],
    [condsY - 2, condsY + cy - 4],
  ].filter(([a, b]) => b - a >= 12).map(([a, b]) => Object.assign(panelBox(w + 12, b - a), { x: x - 6, y: a }));
  // (The pieces' box as wide as the pieces themselves: it ran past the last one.)
  boxes.push(Object.assign(panelBox(Math.round(piecesRight - x) + 8, 32 * K + 8), { x: x - 4, y: diffY - 4 }));
  ng.card.addChildAt(new Container({ children: boxes, label: "boxes" }), 1);
  const beginBtn = new DefButton("scnrbeg.def", 0, 0);
  beginBtn.onClick = ng.begin;
  const backBtn = new DefButton("scnrback.def", 0, 0);
  backBtn.onClick = () => (ng.view !== "list" ? ((ng.view = "list"), void ng.drawList(), void ng.drawCard()) : ng.done(null));
  if (beside) adv.position.set(x + w - adv.width, diffY + Math.round((32 * K - adv.height) / 2));
  else adv.position.set(x + Math.round((w - adv.width) / 2), footY - advRow + 2);
  ng.card.addChild(adv);
  let bx = x;
  for (const b of [beginBtn, backBtn]) {
    b.scale.set(K);
    await b.ready;
    b.position.set(bx, footY + 6);
    bx += b.width + 10;
    ng.card.addChild(b);
  }
  // Too wide for a narrow card: the row a little smaller.
  const rowW = bx - 10 - x;
  if (rowW > w) for (const b of [beginBtn, backBtn]) (b.scale.set((K * w) / rowW), (b.x = x + ((b.x - x) * w) / rowW));
}
