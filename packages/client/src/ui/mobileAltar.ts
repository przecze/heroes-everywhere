// The Altar of Sacrifice (and HotA's Altar of Mana) on a phone: the original window's parts as the phone trading
// panel (ui/blocks/tradePanel.ts) lays them out, each framed and titled with the original's words: what the hero
// offers (the stacks through the shared stack row, or the artifacts), the altar with what's on it and what it's
// worth, and the deal: the experience to the next level and on the altar, the slider for the picked stack, All
// (or Fill / Backpack), Sacrifice, OK. Upright one over the other; sideways the deal at the thumb. The artifacts stand
// in the artifact page's own boxes, their worth on its strips (ALTRART2), the numbers in the pages' number boxes and the
// slider in its box (ALTARMON).
import { explain } from "./dialogs.ts";
import { Container, Graphics, Sprite } from "pixi.js";
import { creaturePortrait, loadDef } from "../assets.ts";
import { tr, type Text, said, fmt } from "../i18n/index.ts";
import { WHITE, YELLOW } from "../text.ts";
import { AltarDeal, type AltarOptions, type AltarWords } from "./altarModel.ts";
import { artifactHold } from "./artifactHold.ts";
import { PORTRAIT, StackGrid } from "./blocks/stackGrid.ts";
import { Slider } from "./blocks/slider.ts";
import { GAP, PANEL_W, rowPlaces, tradeLayout } from "./blocks/tradePanel.ts";
import { DefButton, label } from "./kit.ts";
import { type Modals } from "./modals.ts";
import { openPage } from "./mobilePage.ts";
import { infoCard } from "./stackWindow.ts";
import { ALTARMON, ALTRART2, partTexture, slicedBox } from "./blocks/windowParts.ts";

/** A stack's place: the portrait and its count under it (medfont). */
const STACK_H = PORTRAIT.large.h + 17;
/** An artifact's place: ARTIFACT.DEF's 44 x 44 in a sunken square, its worth under it. */
const ART = { w: 48, h: 48, step: 62, rowH: 70 };

export async function mobileAltar(modals: Modals, player: number, o: AltarOptions, words: AltarWords): Promise<void> {
  let unlisten = () => {};
  const page = await openPage(modals, { bare: true, draw: () => redraw(), onClose: () => unlisten() });
  const arts = (await loadDef("artifact.def")).get(0) ?? [];
  const card = infoCard(modals, player, o.creatures, () => o.hero().army);
  const deal = new AltarDeal(o);
  // The original's boxes (each a part with a 1-px bevel), drawn at twice its pixels.
  const [slotT, worthT, valueT, sliderT] = await Promise.all([partTexture(ALTRART2, "slot", player), partTexture(ALTRART2, "worth", player), partTexture(o.evil ? ALTARMON : ALTRART2, "value", player), partTexture(ALTARMON, "sliderBox", player)]);
  const boxed = (t: typeof slotT, w: number, h: number, name: string): Container | null => {
    if (!t) return null;
    const b = slicedBox(t, Math.round(w / 2), Math.round(h / 2), 1, name);
    b.scale.set(2);
    return b;
  };

  const titled = (title: Text, body: Container, sub?: Text) => {
    const c = new Container();
    const t = label(title, "bigfont", YELLOW, "center", PANEL_W);
    c.addChild(t);
    let y = t.height + 6;
    if (sub) {
      const s = label(sub, "medfont", WHITE, "center", PANEL_W);
      s.y = y;
      c.addChild(s);
      y += s.height + 8;
    }
    body.y = y;
    c.addChild(body);
    return c;
  };
  const sunken = (w: number, h: number) => new Graphics().rect(0, 0, w, h).fill({ color: 0x000000, alpha: 0.55 }).rect(0.5, 0.5, w - 1, h - 1).stroke({ color: 0x6b5a3a, width: 1 });
  /** Artifact places five a row, centred; each tap does `tap`, a long press shows its text; `caption`: under it. */
  const artGrid = (ids: number[], places: number, tap: (k: number) => void, caption?: (id: number) => Text) => {
    const g = new Container();
    const n = Math.max(places, ids.length);
    const left = Math.round((PANEL_W - 5 * ART.step + (ART.step - ART.w)) / 2);
    for (let k = 0; k < n; k++) {
      const slot = new Container();
      slot.position.set(left + (k % 5) * ART.step, Math.floor(k / 5) * ART.rowH);
      slot.addChild(boxed(slotT, ART.w, ART.w, "part: slot") ?? sunken(ART.w, ART.w));
      const id = ids[k];
      if (id !== undefined && arts[id]) {
        slot.addChild(Object.assign(new Sprite(arts[id].texture), { x: 2, y: 2 }));
        slot.eventMode = "static";
        slot.cursor = "pointer";
        slot.on("pointertap", (e) => e.button !== 2 && tap(k));
        artifactHold(slot, player, o, id, o.hero());
        if (caption) {
          const strip = boxed(worthT, ART.w + 8, 18, "part: worth");
          if (strip) slot.addChild(Object.assign(strip, { x: -4, y: ART.w + 1 }));
          slot.addChild(label(caption(id), "medfont", WHITE, "center", ART.step).centreOn(ART.w / 2, ART.w + 10));
        }
      }
      g.addChild(slot);
    }
    return g;
  };

  const draw = async () => {
    const h = o.hero();
    let xp = 0;
    let yours: Container;
    let theirs: Container;
    const dealPanel = new Container();
    dealPanel.label = "panel: deal";
    let y = 0;
    if (o.evil) {
      const a = deal.chosen >= 0 ? h.army[deal.chosen] : null;
      if (!a) deal.chosen = -1;
      const mine = new StackGrid(
        { size: "large", at: rowPlaces(7, PORTRAIT.large.w, STACK_H), count: "below", countFont: "medfont", frames: true },
        { creatures: o.creatures, onTap: (i) => ((deal.chosen = i), redraw()), picked: () => deal.chosen, card },
      );
      const altar = new StackGrid(
        { size: "large", at: rowPlaces(7, PORTRAIT.large.w, STACK_H), count: "below", countFont: "medfont", frames: true },
        { creatures: o.creatures, onTap: (i) => ((deal.chosen = i), redraw()), picked: () => deal.chosen, card, countText: (i, n) => said(`${n} (${Math.floor(n * deal.worth(h.army[i]?.creature ?? 0))})`) },
      );
      const { left, offered } = deal.stacks();
      await Promise.all([mine.set(left), altar.set(offered)]);
      xp += deal.creaturesWorth();
      yours = titled(said(words.troops), mine);
      theirs = titled(o.mana ? tr("Altar of Mana") : said(words.altar), altar, o.mana ? tr("Sacrifice creatures for spell points.") : said(words.how));
      // The picked stack and how many of it go on the altar (the shared slider).
      if (a) {
        const tex = await creaturePortrait(o.creatures[a.creature], "large");
        if (tex) dealPanel.addChild(Object.assign(new Sprite(tex), { x: 0, y }));
        dealPanel.addChild(Object.assign(label(tr("%1 on the altar", deal.offered.get(deal.chosen) ?? 0), "medfont", WHITE, "left", PANEL_W - 70), { x: 70, y: y + 22 }));
        y += PORTRAIT.large.h + GAP;
      }
      const slider = new Slider(PANEL_W);
      await slider.ready;
      const sbox = boxed(sliderT, PANEL_W + 8, 22, "part: sliderBox");
      if (sbox) dealPanel.addChild(Object.assign(sbox, { x: -4, y: y - 3 }));
      slider.position.set(0, y);
      slider.range(a ? a.count : 0, a ? (deal.offered.get(deal.chosen) ?? 0) : 0);
      slider.block(!a);
      slider.onChange = (v) => deal.setCount(v) && redraw();
      dealPanel.addChild(slider);
      y += 16 + GAP;
    } else {
      const { held, bag } = deal.artifactsLeft();
      const offer = [...held, ...bag].filter((id) => id >= 0 && o.artifactXp(id) > 0);
      yours = titled(tr("Artifacts"), artGrid(offer, 10, (k) => (deal.onAltar.push(offer[k]), redraw()), (id: number) => said(String(o.artifactXp(id)))));
      theirs = titled(said(words.altar), artGrid(deal.onAltar, 10, (k) => (deal.takeBack(k), redraw()), (id: number) => said(String(o.artifactXp(id)))), tr("Tap an artifact to put it on the altar or take it back."));
      xp += deal.artifactsWorth();
    }
    // Experience to the next level and on the altar (or the Altar of Mana's spell points).
    const line = (name: Text, value: Text) => {
      const n = label(name, "medfont", YELLOW, "left", PANEL_W - 90);
      const v = label(value, "bigfont", WHITE, "center", 84);
      n.position.set(0, y);
      v.position.set(PANEL_W - 84, y + Math.max(0, (n.height - v.height) / 2));
      // The number in the page's own box.
      const box = boxed(valueT, 84, Math.round(v.height) + 8, "part: value");
      if (box) dealPanel.addChild(Object.assign(box, { x: PANEL_W - 84, y: v.y - 4 }));
      dealPanel.addChild(n, v);
      y += Math.max(n.height, v.height) + 6;
    };
    if (o.mana) {
      line(tr("Spell points (up to 4x)"), fmt`${o.mana.current()} / ${o.mana.cap()}`);
      line(tr("Spell points on altar"), said(String(Math.floor(xp))));
    } else {
      line(said(words.toNext), said(String(Math.max(0, o.toNextLevel()))));
      line(said(words.onAltar), said(String(Math.floor(xp))));
    }
    y += GAP - 6;
    // The original's buttons: All / Fill (and Backpack), Sacrifice, OK.
    const sacrifice = new DefButton("altsacr.def", 0, 0, player);
    const all = new DefButton(o.evil ? "altarmy.def" : "altfill.def", 0, 0, player);
    const backpack = o.evil ? null : new DefButton("altembk.def", 0, 0, player);
    const ok = new DefButton("iok6432.def", 0, 0, player);
    await Promise.all([sacrifice.ready, all.ready, backpack?.ready, ok.ready]);
    sacrifice.label = "button: Sacrifice";
    sacrifice.disabled = xp <= 0;
    explain(sacrifice, modals, player, () => (o.evil ? tr("Pick a stack and move the slider first.") : tr("Put an artifact on the altar first.")));
    sacrifice.onClick = () => deal.sacrifice();
    all.onClick = () => (deal.all(), redraw());
    if (backpack) backpack.onClick = () => (deal.backpack(), redraw());
    ok.onClick = () => page.close();
    let x = 0;
    for (const b of [all, backpack]) if (b) (b.position.set(x, y), dealPanel.addChild(b), (x += b.width + 6));
    sacrifice.position.set(Math.round((PANEL_W - sacrifice.width) / 2 + (backpack ? 30 : 0)), y);
    ok.position.set(PANEL_W - ok.width, y);
    dealPanel.addChild(sacrifice, ok);
    const height = y + Math.max(sacrifice.height, ok.height);
    page.setContent(await tradeLayout("window: Altar of Sacrifice", player, yours, theirs, dealPanel, height));
  };
  let drawing = Promise.resolve();
  const redraw = () => void (drawing = drawing.then(draw).catch((e) => console.error("altar", e)));

  await draw();
  unlisten = o.listen(() => {
    deal.reset();
    redraw();
  });
  return page.show();
}
