// New Game on a phone (ui/mobileNewGame.ts): the left panel's other faces, the Advanced Options (each player's colour,
// town, hero and bonus), the Random Map's options and the list of templates that fit. Drawn through the page's state
// (NewGamePage), which mobileNewGame owns.
import { PICKED } from "./blocks/palette.ts";
import { RANDOM_MAP_SIZES, rmgKey, rmgTemplateFacts, rmgTitle } from "@heroes/core";
import { Container, Graphics, Sprite, type Texture } from "pixi.js";
import { townName } from "../i18n/towns.ts";
import { loadData } from "../gameData.ts";
import { extra } from "../settings.ts";
import { pickHero, pickTown, startHeroIcon, startHeroes, startTownIcon, startTowns, tapOrHold } from "./blocks/setupBlocks.ts";
import { WHITE, YELLOW } from "../text.ts";
import { DefButton } from "./kit.ts";
import { type Modals } from "./modals.ts";
import { messageBox } from "./dialogs.ts";
import { K, panelBack } from "./blocks/menuBlocks.ts";
import { barButton, bigText, scrollList } from "./mobilePage.ts";
import { BONUS_NAMES, FLAG_LETTERS, type MapInfo, RandomMapSetup, type ScenarioChoice, SetupOptions, bonusFrame, putRandomMap, setTown, stepBonus, stepHero, stepPersonality, stepTown, stepTurn, toggleHuman } from "./newGameModel.ts";
import { turnMinutesName, setupMapInfo, personalityName } from "./newGameParts.ts";
import { adopPanel, menuCard, partTexture, slicedBox, tiledPart } from "./blocks/windowParts.ts";
import { tr, said, fmt, type Text, fallback } from "../i18n/index.ts";

import type { DefTextures } from "../assets.ts";

/** The phone's New Game page as its panels and card see it: its state (read and set through the page) and its draws. */
export interface NewGamePage {
  modals: Modals;
  maps: MapInfo[];
  heroNames: string[];
  /** The left panel's and the card's containers. */
  left: Container;
  card: Container;
  /** The left panel's and the card's rooms, the panels' top (as measured for the screen now). */
  readonly L: Room;
  readonly C: Room;
  readonly top: number;
  readonly leftW: number;
  chosen: MapInfo | undefined;
  view: "list" | "options" | "random" | "templates";
  sizeFilter: number;
  difficulty: number;
  setup: SetupOptions;
  optionsFor: (m: MapInfo) => ReturnType<SetupOptions["for"]>;
  rnd: RandomMapSetup;
  random: RandomMapSetup["o"];
  frame: (d: DefTextures, i: number) => Texture | undefined;
  art: { sizeIcons: DefTextures; victIcons: DefTextures; lossIcons: DefTextures; stars: DefTextures; vc: string[]; lc: string[] };
  panelTitle: (text: Text) => Container;
  keepScroll: <T extends { offset: () => number }>(s: T) => T;
  panelOffset: Record<string, number>;
  drawList: () => Promise<void>;
  drawCard: () => Promise<void>;
  begin: () => void;
  done: (v: ScenarioChoice | null) => void;
}
type Room = { x: number; y: number; w: number; h: number };

/** A player's row in the Advanced Options (windowParts' adopPanel): its marble over `w` x `h`, its boxes where asked. */
async function playerRow(letter: string, w: number, h: number, boxes: (readonly [number, number, number, number, "name" | "handicap" | "caption"])[]): Promise<Container | null> {
  const pic = adopPanel(letter);
  const [ground, ...cuts] = await Promise.all([tiledPart(pic, "ground", -1, w, h), ...boxes.map(([, , , , n]) => partTexture(pic, n, -1))]);
  if (!ground || cuts.some((t) => !t)) return null;
  const c = new Container({ label: "player row" });
  c.addChild(ground);
  boxes.forEach(([x, y, bw, bh], i) => c.addChild(Object.assign(slicedBox(cuts[i]!, bw, bh, 2), { x, y })));
  return c;
}
// ---- advanced options: colour, town (with its creatures), hero and bonus per player ------------
export async function drawOptionsPanel(ng: NewGamePage) {
  const m = ng.chosen;
  if (!m) return;
  const o = ng.optionsFor(m);
  ng.left.addChild(Object.assign(panelBack(ng.L.w, ng.L.h), { x: ng.L.x, y: ng.L.y }));
  ng.left.addChild(ng.panelTitle(tr("Advanced Options")));
  const listTop = ng.top + 52;
  const area = { x: 18, y: listTop, w: ng.leftW - 20, h: ng.L.y + ng.L.h - listTop - 12 };
  const content = new Container();
  // A row a player: the flag with who plays it, then the town, hero and bonus boxes (no handicap here: the owner, its
  // No / Mild / Severe said nothing and took a row; the computer's window keeps the original's box).
  const rowH = 104;
  const rowW = Math.max(area.w - 8, 624);
  // The town, hero and bonus columns evenly spaced across the row after the flag's (the owner 11-03: the hero's sat
  // nearer the bonus than the town); a column is 124 wide, its right arrow at 104 from its left.
  const colStep = Math.floor((rowW - 4 - 124 - 124) / 2);
  const [tx, hx, bx] = [124, 124 + colStep, 124 + 2 * colStep];
  let n = 0;
  for (const [color, p] of m.players.entries()) {
    if (!p.human && !p.computer) continue;
    const pick = o.picks[color];
    const row = new Container();
    row.y = n++ * rowH;
    content.addChild(row);
    // The player's row of the original (ADOP?PNL, in its colour): its marble, the box for who plays it, a caption
    // box under the town's, hero's and bonus's names; without the picture, a dark box.
    const back = new Container({ label: "player row" });
    row.addChild(back);
    // (As wide as the row's pieces at least: a narrow phone shrinks the rows as a whole, the colour to the bonus's arrow.)
    void playerRow(FLAG_LETTERS[color], rowW, rowH - 8, [[0, 70, 120, 26, "name"], ...[tx, hx, bx].map((cx) => [cx, 60, 124, 28, "caption"] as const)]).then((r) => !back.destroyed && back.addChild(r ?? new Graphics().rect(0, 0, rowW, rowH - 8).fill({ color: 0x000000, alpha: 0.35 })));
    // Colour: its flag; a tap turns it human or computer (hot seat). A colour only the computer may play says so.
    const flag = new DefButton(`aoflgb${FLAG_LETTERS[color]}.def`, 8, 4);
    flag.hint = tr("Human or computer");
    flag.scale.set(K);
    const turnHuman = () => {
      const no = toggleHuman(m, o, color);
      if (no) return void (extra("greyedWhy") && messageBox(ng.modals, no === "computerOnly" ? tr("Only the computer can play this colour on this map.") : tr("One colour at least is played by a human."), color));
      void ng.drawList();
    };
    flag.onClick = turnHuman;
    row.addChild(flag);
    // Who plays it, under the flag: a tap there turns it too; a computer's personality (an addition) is stepped by its own tap.
    const personal = !o.humans.includes(color) && extra("aiPersonality");
    row.addChild(Object.assign(bigText(o.humans.includes(color) ? tr("Human") : personal ? personalityName(pick.personality) : tr("Computer"), "medfont", personal && pick.personality ? YELLOW : WHITE, 1.25, { w: 110 }), { x: 6, y: 73 }));
    const who = new Graphics().rect(0, 70, 120, 26).fill({ color: 0, alpha: 0.001 });
    who.label = `button: who plays ${FLAG_LETTERS[color]}`;
    tapOrHold(who, personal ? () => (stepPersonality(pick, 1), void ng.drawList()) : turnHuman);
    row.addChild(who);
    const arrows = (x: number, enabled: boolean, step: (dir: number) => void) => {
      if (!enabled) return;
      const l = new DefButton("adoplfa.def", x, 18);
      const r = new DefButton("adoprta.def", x + 104, 18);
      for (const [b, dir] of [[l, -1], [r, 1]] as const) {
        b.scale.set(K);
        b.onClick = () => (step(dir), void ng.drawList());
        row.addChild(b);
      }
    };
    /** A box (town, hero): its picture and name; a tap or a long press opens its picker (`open`, none: fixed). */
    const box = async (x: number, what: string, pic: Promise<Texture | null>, name: Text, open?: () => void) => {
      const b = new Container({ label: `${what}: ${FLAG_LETTERS[color]}` });
      b.addChild(new Graphics().rect(x + 14, 4, 96, 86).fill({ color: 0, alpha: 0.001 }));
      const t = await pic;
      if (t) b.addChild(Object.assign(new Sprite(t), { x: x + 26, y: 10, scale: { x: K, y: K } }));
      b.addChild(Object.assign(bigText(name, "medfont", WHITE, 1.25, { w: 124, center: true }), { x, y: 62 }));
      if (open) tapOrHold(b, open);
      row.addChild(b);
    };
    // Town: its picture (Random's own), its name; HotA's towns greyed in the picker while HotA's content is off.
    const towns = startTowns(m, color, o);
    const allowed = towns.filter((t) => !t.why).map((t) => t.faction);
    await box(tx, "town", startTownIcon(pick.faction), pick.faction ? townName(pick.faction) : tr("Random"), towns.length ? () => void pickTown(ng.modals, towns, pick.faction, color).then((r) => r && setTown(pick, r.faction) && void ng.drawList()) : undefined); // i18n-ok (a label)
    arrows(tx, allowed.length > 1, (dir) => stepTown(pick, allowed, dir));
    // Hero: one of the town's, or random.
    const heroList = p.chooseHero ? startHeroes(pick.faction, o) : [];
    const heroes = heroList.filter((h) => !h.why).map((h) => h.hero);
    await box(hx, "hero", startHeroIcon(pick.hero), pick.hero >= 0 ? (said(ng.heroNames[pick.hero]) ?? fallback("Hero")) : tr("Random"), heroList.length ? () => void pickHero(ng.modals, heroList, pick.hero, ng.heroNames, color).then((h) => h !== null && h !== pick.hero && ((pick.hero = h), void ng.drawList())) : undefined); // i18n-ok (a label)
    arrows(hx, heroes.length > 0, (dir) => stepHero(pick, heroes, dir));
    // Bonus.
    const bf = ng.frame(ng.art.stars, bonusFrame(pick.bonus, pick.faction));
    if (bf) row.addChild(Object.assign(new Sprite(bf), { x: bx + 26, y: 10, scale: { x: K, y: K } }));
    row.addChild(Object.assign(bigText(tr(BONUS_NAMES[pick.bonus]), "medfont", WHITE, 1.25, { w: 124, center: true }), { x: bx, y: 62 }));
    arrows(bx, true, (dir) => stepBonus(pick, dir));
  }
  // The Player Turn Duration under the players: arrows step through 1 .. 30 minutes and Unlimited.
  {
    const row = new Container();
    row.y = n * rowH;
    content.addChild(row);
    row.addChild(Object.assign(bigText(tr("Player Turn Duration"), "medfont", YELLOW, 1.25, { w: 240 }), { x: 6, y: 18 }));
    row.addChild(Object.assign(bigText((turnMinutesName(o.turnMinutes)), "medfont", WHITE, 1.25, { w: 124, center: true }), { x: 300, y: 18 }));
    for (const [def, x, dir] of [["adoplfa.def", 300 - 40, -1], ["adoprta.def", 300 + 124 + 8, 1]] as const) {
      const b = new DefButton(def, x, 10);
      b.scale.set(K);
      b.onClick = () => (stepTurn(o, dir), void ng.drawList());
      row.addChild(b);
    }
  }
  // Wider than the panel (a narrow phone): the rows as a whole a little smaller.
  if (content.width > area.w) content.scale.set(area.w / content.width);
  ng.left.addChild(ng.keepScroll(scrollList(content, area, ng.panelOffset[ng.view] ?? 0)).view);
}

// ---- random map ---------------------------------------------------------------------------
export async function drawRandomPanel(ng: NewGamePage) {
  ng.left.addChild(Object.assign(panelBack(ng.L.w, ng.L.h), { x: ng.L.x, y: ng.L.y }));
  ng.left.addChild(ng.panelTitle(tr("Random Map")));
  const content = new Container();
  let y = 0;
  // Each option on the original's card (RANMAPBK's): its title in the band, its buttons in the room under it.
  const cardW = Math.max(ng.leftW - 24, 420);
  const BAND = 30;
  const card = (h: number) => {
    const c = new Container({ label: "option card" });
    void menuCard(cardW, h, BAND).then((p) => !c.destroyed && c.addChild(p ?? new Graphics().rect(0, 0, cardW, h).fill({ color: 0x08122b }).stroke({ color: 0x5a6b9c, width: 1 })));
    content.addChild(Object.assign(c, { y }));
  };
  const title = (text: Text) => content.addChild(Object.assign(bigText(text, "medfont", YELLOW, 1.25, { w: cardW - 20 }), { x: 10, y: y + 5 }));
  // The original's toggles: pressed while chosen, greyed when this map can't have it (`set` null).
  const defRow = async (text: Text, toggles: [def: string, on: boolean, set: (() => void) | null][], pitch: number) => {
    const h = BAND + 32 * K + 14;
    card(h);
    title(text);
    for (const [k, [def, on, set]] of toggles.entries()) {
      const b = new DefButton(`${def}.def`, 8 + k * pitch * K, y + BAND + 6, -1, on ? [1, 1, 1, 3] : [0, 1, 1, 3]);
      b.scale.set(K);
      if (set) b.onClick = () => (set(), void ng.drawList());
      else b.disabled = true;
      content.addChild(b);
    }
    y += h + 8;
  };
  // The additions (no button of the original's says them): the scenario screen's word bars, the chosen one in yellow.
  const row = async (text: Text, choices: [string, () => boolean, () => void][], w = 64) => {
    const h = BAND + 34 * 1.25 + 14;
    card(h);
    title(text);
    for (const [k, [word, on, set]] of choices.entries()) {
      const b = await barButton(said(word), w * 1.25, 34 * 1.25, () => (set(), void ng.drawList()), false);
      b.position.set(8 + k * (w + 8) * 1.25, y + BAND + 6);
      if (on()) b.addChild(new Graphics().rect(0, 0, w * 1.25, 34 * 1.25).stroke({ color: PICKED, width: 2 }));
      content.addChild(b);
    }
    y += h + 8;
  };
  const max = ng.rnd.max;
  // Map size with the underground beside it, as the original's.
  await defRow(tr("Map Size"), [
    ...RANDOM_MAP_SIZES.map((n, i): [string, boolean, () => void] => [["ransizs", "ransizm", "ransizl", "ransizx"][i], ng.random.size === n, () => ng.rnd.setSize(n)]),
    ["ranundr", !!ng.random.underground, () => ng.rnd.setUnderground(!ng.random.underground)],
  ], 47);
  await defRow(tr("Players"), [2, 3, 4, 5, 6, 7, 8].map((n): [string, boolean, (() => void) | null] => [`rannum${n}`, ng.random.players === n, n <= max ? () => ng.rnd.setPlayers(n) : null]), 32);
  await defRow(tr("Humans"), Array.from({ length: 8 }, (_, i): [string, boolean, (() => void) | null] => [`rannum${i + 1}`, ng.random.humans === i + 1, i < ng.random.players ? () => ng.rnd.setHumans(i + 1) : null]), 32);
  // Teams (the original's two rows): the computers' among themselves, the humans' among themselves; fewer teams than players.
  const computers = ng.rnd.computers;
  const teamRow = (n: number, get: () => number, set: (k: number) => void) => Array.from({ length: 8 }, (_, k): [string, boolean, (() => void) | null] => [`rannum${k}`, get() === k, ng.rnd.canTeams(k, n) ? () => set(k) : null]);
  if (computers >= 2) await defRow(tr("Computer teams"), teamRow(computers, () => ng.random.compTeams ?? 0, (k) => ng.rnd.setCompTeams(k)), 32);
  if (ng.random.humans >= 2) await defRow(tr("Human teams"), teamRow(ng.random.humans, () => ng.random.teams ?? 0, (k) => ng.rnd.setTeams(k)), 32);
  await defRow(tr("Water"), ["rannone", "rannorm", "ranisld"].map((def, i): [string, boolean, () => void] => [def, ng.rnd.water === i, () => ng.rnd.setWater(i)]), 85);
  await defRow(tr("Monsters"), ["ranweak", "rannorm", "ranstrg"].map((def, i): [string, boolean, () => void] => [def, ng.random.monsters === i, () => ng.rnd.setMonsters(i)]), 85);
  // The computers' personality (an addition): one wide button, a tap steps on.
  if (extra("aiPersonality") && ng.random.players > ng.random.humans) await row(tr("Computers"), [[personalityName(ng.random.ai, "Standard"), () => !!ng.random.ai, () => ng.rnd.stepAi(1)]], 150);
  // The kinds of road (an addition, VCMI's): each on or off, none of them a map without roads.
  if (extra("rmgRoads")) {
    await row(tr("Roads"), ["Dirt", "Gravel", "Cobble"].map((name, k) => [name, () => !!(ng.rnd.roads & (1 << k)), () => ng.rnd.toggleRoad(k)]), 64);
  }
  // The template (an addition: the original picks one that fits): the arrows step through those that fit.
  const templates = extra("rmgTemplate") ? ((await loadData().catch(() => null))?.rmgTemplates ?? []) : [];
  if (ng.rnd.fitting(templates).length) {
    const chosenT = ng.rnd.template(templates);
    const h = BAND + 34 * 1.25 + 14;
    card(h);
    title(tr("Template"));
    y += BAND + 6;
    for (const [k, dir] of [[0, -1], [1, 1]] as const) {
      // The Advanced Options' own left / right arrows.
      const b = new DefButton(dir < 0 ? "adoplfa.def" : "adoprta.def", 8 + k * 300, y);
      b.scale.set(K);
      b.onClick = () => (ng.rnd.stepTemplate(templates, dir), void ng.drawList());
      content.addChild(b);
    }
    // (Its name opens the list of them.)
    const name = Object.assign(bigText(chosenT ? said(rmgTitle(chosenT)) : tr("Random"), "medfont", WHITE, 1.25, { w: 220, center: true }), { x: 84, y: y + 8 });
    const hit = new Graphics().rect(84, y, 220, 42).fill({ color: 0, alpha: 0.001 });
    hit.eventMode = "static";
    hit.cursor = "pointer";
    hit.on("pointertap", () => ((ng.view = "templates"), void ng.drawList()));
    content.addChild(name, hit);
    y += h - BAND - 6 + 8;
  }
  // Show Random Maps (the original's RANSHOW): the map made and shown at the top of the list.
  const make = new DefButton("ranshow.def", 0, y);
  make.label = "button: Show Random Maps";
  make.onClick = async () => {
    const info = await setupMapInfo(ng.rnd);
    putRandomMap(ng.maps, info);
    ng.chosen = info;
    ng.sizeFilter = 0;
    ng.view = "list";
    void ng.drawList();
    void ng.drawCard();
  };
  // (As wide as the cards.)
  make.scale.set(Math.min(K, cardW / 337));
  content.addChild(make);
  const area = { x: 20, y: ng.top + 52, w: ng.leftW - 24, h: ng.L.y + ng.L.h - ng.top - 60 };
  if (content.width > area.w) content.scale.set(area.w / content.width);
  ng.left.addChild(ng.keepScroll(scrollList(content, area, ng.panelOffset[ng.view] ?? 0)).view);
}

// ---- the templates that fit (an addition): Random first, a tap takes one -------------------
export async function drawTemplatesPanel(ng: NewGamePage) {
  ng.left.addChild(Object.assign(panelBack(ng.L.w, ng.L.h), { x: ng.L.x, y: ng.L.y }));
  ng.left.addChild(ng.panelTitle(tr("Select a Template")));
  const templates = (await loadData().catch(() => null))?.rmgTemplates ?? [];
  const fitting = ng.rnd.fitting(templates);
  const content = new Container();
  const rowH = 52;
  for (const [i, t] of [undefined, ...fitting].entries()) {
    const key = t ? rmgKey(templates, t) : undefined;
    const color = key === ng.rnd.templateKey ? YELLOW : WHITE;
    const row = new Container();
    row.y = i * rowH;
    row.addChild(new Graphics().rect(0, 0, 420, rowH - 4).fill({ color: 0, alpha: 0.001 }));
    const facts = t ? rmgTemplateFacts(t) : null;
    row.addChild(Object.assign(bigText(t ? said(rmgTitle(t)) : tr("Random (one that fits)"), "medfont", color, 1.25, { w: 250 }), { x: 6, y: 12 }));
    if (facts) row.addChild(Object.assign(bigText(fmt`${said(facts.sizes)}, ${said(facts.players)}`, "medfont", color, 1.25, { w: 150 }), { x: 270, y: 12 }));
    row.eventMode = "static";
    row.cursor = "pointer";
    row.on("pointertap", () => ((ng.rnd.templateKey = key), (ng.view = "random"), void ng.drawList()));
    content.addChild(row);
  }
  const back = await barButton(tr("Back"), 160, 40, () => ((ng.view = "random"), void ng.drawList()));
  back.position.set(0, (fitting.length + 1) * rowH + 6);
  content.addChild(back);
  const area = { x: 20, y: ng.top + 52, w: ng.leftW - 24, h: ng.L.y + ng.L.h - ng.top - 60 };
  if (content.width > area.w) content.scale.set(area.w / content.width);
  ng.left.addChild(scrollList(content, area).view);
}
