// A level gained, on a phone: the original window's own pieces (LVLUPBKG, ui/blocks/townWindowParts.ts) laid out
// bigger (2026-11-13: "reproduce the original desktop view with components and styles and then use same
// components and styles to build the phone version just different scaling layout and ergonomics"). The windows' rim
// round its leather; its title on the title strip; the portrait in its box between the two medals; "is now a level"
// and the primary skill gained on the strips under them, its picture in its box; the skills on offer as the desktop's
// (ui/skillOffer.ts) at 1.5x, the picked one's text under them; OK in its black recess at the foot's right.
// Upright everything in the original's order, top to bottom; sideways the hero's half at the left, the choice at the
// right. A tap picks, a tap on the picked one learns it, a long press shows its text. The window grows to the screen
// as every small window does, its OK at the thumb's side one-handed (Modals.show).
import { type Hero, LEVEL_NAMES, SKILL_NAMES } from "@heroes/core";
import { Container, Sprite, type Texture } from "pixi.js";
import { heroPortrait, loadDef } from "../assets.ts";
import { WHITE, YELLOW } from "../text.ts";
import { tr, said, fmt, fallback, type Text } from "../i18n/index.ts";
import { DefButton, label } from "./kit.ts";
import { type Modals } from "./modals.ts";
import { infoArea, explain } from "./dialogs.ts";
import { heroClassName, resolveText, skillBody, textTable } from "./gameText.ts";
import { leatherWindow } from "./blocks/phoneFrames.ts";
import { heroPortraitHold } from "./heroPortraitHold.ts";
import { LVLUPBKG, part, sunkenBox } from "./blocks/windowParts.ts";
import { screenSize } from "./screen.ts";
import { skillOffer } from "./skillOffer.ts";

// i18n-keys
const PRIMARY = ["Attack", "Defense", "Spell Power", "Knowledge"];

/** The rim (14) and a little leather inside it. */
const P = 22;
/** The original's boxes, medals and pictures this much bigger. */
const K = 1.25;
/** The skills' pictures (SECSKILL 44 x 44) this much bigger. */
const ICON_K = 1.5;
const GAP = 10;
const STRIP_H = 32;

/** Resolves with the chosen offer (index into `offer`; 0 when there's nothing to choose). */
export async function levelUpCard(modals: Modals, h: Hero, level: number, primary: number, offer: [number, number][], player: number, onHero?: () => void): Promise<number> {
  const [portrait, pskil, icons, bodies, lev, cls, priName] = await Promise.all([
    heroPortrait(h).catch(() => null),
    loadDef("pskil42.def").then((d) => d.get(0)?.[primary]?.texture).catch(() => undefined),
    loadDef("secskill.def").then((d) => d.get(0) ?? []).catch(() => []),
    Promise.all(offer.map(([id, lvl]) => skillBody(id, lvl))),
    textTable("skilllev"),
    heroClassName(h.heroClass, h),
    resolveText({ file: "priskill", id: primary }),
  ]);
  const names = await Promise.all(offer.map(async ([id]) => (await resolveText({ file: "sstraits", id }))?.trim() || SKILL_NAMES[id]));
  // GENRLTXT 444 / 445: the original's two lines (the desktop's).
  const gained = (await resolveText({ file: "genrltxt", id: 444, args: [h.name] })) ?? fallback(`${h.name} has gained a level.`);
  const levelLine = (await resolveText({ file: "genrltxt", id: 445, args: [h.name, level, cls] })) ?? tr(`Level %1 %2`, level, cls);
  const gain = fmt`${priName?.trim() || tr(PRIMARY[primary])} +1`;
  const orText = ((await resolveText({ file: "genrltxt", id: 4 })) ?? tr("or")).trim();

  const upright = screenSize.portrait;
  const W = upright ? 440 : 700;
  // Sideways: the hero's half (LW) and the choice's (from RX).
  const LW = upright ? W - 2 * P : 300;
  const RX = upright ? P : P + LW + 16;
  const RW = W - P - RX;

  let chosen = offer.length === 1 ? 0 : -1;
  const win = new Container();
  win.label = "window: level up";
  const body = new Container();
  const at = <T extends Container>(c: T | null, x: number, y: number): T | null => (c ? body.addChild(Object.assign(c, { x: Math.round(x), y: Math.round(y) })) : null);

  /** One of the window's strips (the title's, 341 x 25) `w` wide with `text` in it; its height. */
  const strip = async (text: Text, x: number, y: number, w: number, color: typeof WHITE | typeof YELLOW = WHITE): Promise<number> => {
    const t = label(text, "medfont", color, "center", w - 12);
    const sh = Math.max(STRIP_H, Math.ceil(t.height) + 12);
    at(await sunkenBox(LVLUPBKG, "strip", player, w, sh, K), x, y);
    at(t, x + 6, y + Math.round((sh - t.height) / 2));
    return sh;
  };

  // ---- the title, across the top
  let y = P;
  y += (await strip(gained, P, y, W - 2 * P)) + GAP;

  // ---- the hero's half: the portrait between the medals, the level, the primary skill gained
  let ly = y;
  const pw = Math.round(LVLUPBKG.parts.portrait.w * K);
  const ph = Math.round(LVLUPBKG.parts.portrait.h * K);
  const mid = P + LW / 2;
  at(await sunkenBox(LVLUPBKG, "portrait", player, pw, ph, K), mid - pw / 2, ly);
  if (portrait) {
    const pic = new Sprite(portrait);
    pic.label = "picture: hero";
    pic.scale.set(K);
    heroPortraitHold(pic, onHero);
    at(pic, mid - (portrait.width * K) / 2, ly + (ph - portrait.height * K) / 2);
  }
  const mw = Math.round(LVLUPBKG.parts.medal.w * K);
  const mh = Math.round(LVLUPBKG.parts.medal.h * K);
  const reach = Math.min(Math.round(107 * K), LW / 2 - mw / 2);
  for (const side of [-1, 1]) {
    const medal = await part(LVLUPBKG, "medal", player, mw, mh);
    if (medal) medal.label = "picture: medal";
    at(medal, mid + side * reach - mw / 2, ly);
  }
  ly += ph + GAP;
  ly += (await strip(levelLine, P, ly, LW)) + GAP;
  const bw = Math.round(LVLUPBKG.parts.primary.w * K);
  at(await sunkenBox(LVLUPBKG, "primary", player, bw, bw, K), mid - bw / 2, ly);
  if (pskil) {
    const s = new Sprite(pskil);
    s.label = "picture: primary skill";
    s.scale.set(K);
    // Held (or tapped): what the skill gained does (ARRAYTXT, as the hero screen's).
    infoArea(modals, s, player, () => resolveText({ file: "arraytxt", id: 2 + primary }));
    at(s, mid - (pskil.width * K) / 2, ly + (bw - pskil.height * K) / 2);
  }
  ly += bw + 8;
  ly += await strip(gain, P, ly, LW, YELLOW);

  // ---- the choice: the skills on offer, the picked one's text, OK
  let ry = upright ? ly + GAP + 4 : y;
  const text = label(said(""), "medfont", WHITE, "center", RW);
  let pick = (_: number) => {};
  if (offer.length) {
    const row = skillOffer({
      offer,
      icons: offer.map(([id, lvl]) => (icons[id * 3 + 2 + lvl]?.texture as Texture | undefined) ?? undefined),
      names: offer.map(([, lvl], i) => fmt`${lev(lvl - 1, said(LEVEL_NAMES[lvl]))}\n${said(names[i])}`),
      or: said(orText),
      w: RW,
      k: ICON_K,
      font: "medfont",
      player,
      chosen,
      tapped: (i) => (chosen === i ? done() : pick(i)),
    });
    at(row.root, RX, ry);
    pick = (i) => {
      chosen = i;
      row.pick(i);
      show();
    };
    ry += Math.ceil(row.root.height) + 8;
  }
  // (As tall as the longest text, so the window doesn't jump as the pick changes.)
  const tallest = Math.max(
    18,
    ...[...bodies, tr("Choose a skill to learn:")].map((b) => {
      const t = label(b ?? said(""), "medfont", WHITE, "center", RW);
      const v = t.height;
      t.destroy();
      return v;
    }),
  );
  at(text, RX, ry);
  if (offer.length) ry += tallest + GAP;

  // OK in the original's black recess, at the foot's right.
  const ok = new DefButton("iokay.def", 0, 0);
  const obw = Math.round(LVLUPBKG.parts.okBox.w * K);
  const obh = Math.round(LVLUPBKG.parts.okBox.h * K);
  const foot = upright ? ry : Math.max(ry, ly - obh);
  const box = at(await part(LVLUPBKG, "okBox", player, obw, obh), W - P - obw, foot);
  if (box) box.label = "part: OK's recess";
  await ok.ready;
  ok.scale.set(K);
  at(ok, W - P - obw + (obw - ok.width) / 2, foot + (obh - ok.height) / 2);
  const H = Math.round(foot + obh + P);

  const show = () => {
    text.value = !offer.length ? said("") : chosen < 0 ? tr("Choose a skill to learn:") : (bodies[chosen] ?? said(""));
    text.tint = chosen < 0 ? 0xe8d070 : 0xffffff;
    ok.disabled = !!offer.length && chosen < 0;
    explain(ok, modals, player, () => tr("Choose a skill to learn:"));
  };
  let close = () => {};
  let resolve = (_: number) => {};
  const done = () => {
    if (offer.length && chosen < 0) return;
    close();
    resolve(Math.max(0, chosen));
  };
  ok.onClick = done;

  // The window: the windows' leather in their rim (LVLUPBKG's own).
  win.addChild(await leatherWindow(W, H, player));
  win.addChild(body);
  show();
  return new Promise((r) => {
    resolve = r;
    close = modals.show(win, {
      onKey: (key) => {
        if (key === "Enter") done();
        else if (key === "ArrowLeft" || key === "1") pick(0);
        else if ((key === "ArrowRight" || key === "2") && offer.length > 1) pick(1);
        // (Escape doesn't skip the choice: the original's window has no Cancel.)
        return true;
      },
    });
  });
}
