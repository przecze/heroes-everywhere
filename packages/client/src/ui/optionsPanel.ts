// Advanced Options in the computer's New Game window (scenarioSelect.ts), and the game's own picks, read-only, in its
// scenario information: per colour human or computer (hot seat), the computer's personality, the handicap, the
// starting town, hero and bonus with the original's arrows and right-click texts, and the turn timer under them
// (VCMI's OptionsTab). The picks and their rules are newGameModel.ts's; the touch screens draw them in mobileNewGame.ts.
import { Container, Graphics, Sprite } from "pixi.js";
import { FACTIONS, TOWNS } from "@heroes/core";
import { heroPortrait, loadDef, loadImage, townIcon } from "../assets.ts";
import { WHITE, YELLOW } from "../text.ts";
import { townName } from "../i18n/towns.ts";
import { DefButton, hoverHelp, label, withHelp } from "./kit.ts";
import { type Modals } from "./modals.ts";
import { messageBox } from "./dialogs.ts";
import { textTable } from "./gameText.ts";
import { loadData } from "../gameData.ts";
import { extra } from "../settings.ts";
import { pickHero, pickTown, startHeroes, startTowns } from "./blocks/setupBlocks.ts";
import { tr, said, type Text, fallback } from "../i18n/index.ts";
import {
  BONUS_NAMES, FLAG_LETTERS, HANDICAPS, type MapInfo, TURN_MINUTES, bonusFrame, resourceOf, setTown, setTurnStep, stepBonus, stepHandicap, stepHero, stepPersonality, stepTown, toggleHuman, turnStep,
} from "./newGameModel.ts";
import { type SetupOptions } from "./newGameModel.ts";
import { PERSONALITY_HELP, personalityName, turnMinutesName } from "./newGameParts.ts";

export interface OptionsPanelCtx {
  /** Where the panel is drawn (the window's left side, emptied first). */
  list: Container;
  /** The map and its options. */
  m: MapInfo;
  o: ReturnType<SetupOptions["for"]>;
  /** The scenario information's read-only picks, or New Game's to change. */
  mode: "new" | "load" | "save" | "info";
  /** The screen's fixed words (GENRLTXT's). */
  W: (en: string) => Text;
  heroNames: string[];
  modals: Modals;
  /** True once the window moved on (another panel, a newer draw): the images still loading are dropped. */
  stale: () => boolean;
  /** Draws the left side again after a change. */
  redraw: () => void;
}

/** Draws the panel into `ctx.list`. */
export async function drawOptionsPanel(ctx: OptionsPanelCtx): Promise<void> {
  const { list, m, o, mode, W, heroNames, modals, stale } = ctx;
  const drawList = ctx.redraw;
  const help = <T extends DefButton>(b: T, row: number, ours: string): T => withHelp(b, row, ours);
  const [optBg, stars, gen0] = await Promise.all([loadImage("advoptbk.pcx"), loadDef("scnrstar.def"), textTable("genrltxt")]);
  if (stale()) return;
  list.removeChildren().forEach((c) => c.destroy({ children: true }));
  list.addChild(new Sprite(optBg));
  // (VCMI's positions are CENTER points on the tab, whose picture sits 6 below its top: 6 up here.)
  const centred = (text: Text, x: number, y: number, width: number, font: "tiny" | "smalfont" | "bigfont" = "smalfont", color: readonly [number, number, number] = WHITE) => {
    list.addChild(label(text, font, color, "center", width).centreOn(x, y - 6));
  };
  centred(W("Advanced Options"), 222, 36, 300, "bigfont", YELLOW);
  // (VCMI's OptionsTab: the column titles centred in their boxes of ADVOPTBK, two lines high.)
  centred(W("Advanced options, explained"), 220, 66, 320);
  centred(W("Player Name"), 108, 108, 100, "smalfont", YELLOW);
  centred(W("Starting Town"), 198, 108, 70, "smalfont", YELLOW);
  centred(W("Starting Hero"), 274, 108, 70, "smalfont", YELLOW);
  centred(W("Starting Bonus"), 350, 108, 70, "smalfont", YELLOW);
  // The turn timer under the rows: VCMI's blue CSlider at 55, 551 (194 wide; its arrows are in the
  // picture), the steps 1 .. 30 minutes then Unlimited, the choice's name beside it.
  centred(W("Player Turn Duration"), 222, 544, 200, "smalfont", YELLOW);
  centred((turnMinutesName(o.turnMinutes)), 319, 565, 120);
  {
    const at = turnStep(o);
    const set = (i: number) => (setTurnStep(o, i), drawList());
    const knobX = (i: number) => 55 + 16 + Math.round((i * (194 - 48)) / (TURN_MINUTES.length - 1));
    const knob = (await loadDef("scnrbsl.def")).get(0)?.[0];
    if (stale()) return;
    if (knob) list.addChild(Object.assign(new Sprite(knob.texture), { x: knobX(at), y: 551 }));
    if (mode !== "info") {
      const help = tr("{Player Turn Duration}\n\nHow long each human player's turn may last; when it runs out the turn ends.");
      const zone = (x: number, w: number, click: (lx: number) => void) => {
        const z = new Graphics().rect(0, 0, w, 16).fill({ color: 0, alpha: 0.001 });
        z.position.set(x, 551);
        z.eventMode = "static";
        z.cursor = "pointer";
        z.on("pointertap", (e) => e.button === 0 && click(z.toLocal(e.global).x));
        hoverHelp(z, () => ({ hover: tr("Player Turn Duration"), help }));
        list.addChild(z);
      };
      zone(55, 16, () => set(at - 1));
      zone(55 + 194 - 16, 16, () => set(at + 1));
      // The bar between: the step nearest the tap.
      zone(55 + 16, 194 - 32, (lx) => set(Math.round(((lx - 8) * (TURN_MINUTES.length - 1)) / (194 - 48))));
    }
  }
  /** The right-click on a town, hero or bonus box: {title}, what it is, what is picked (the game's own lines, ours without them). */
  const boxTip = (box: Container, title: number, desc: number, subtitle: string) => {
    const place = box.parent ? box : list.addChild(box);
    place.addChild(new Graphics().rect(0, 0, 58, 50).fill({ color: 0, alpha: 0.001 }));
    place.eventMode = "static";
    const t = gen0(title, said("")).trim();
    hoverHelp(place, () => ({ hover: said(subtitle.split("\n")[0]), help: said(`${t ? `{${t}}\n\n` : ""}${gen0(desc, said("")).trim()}\n\n${subtitle}`.trim()) }));
  };
  let row = 0;
  for (const [color, p] of m.players.entries()) {
    if (!p.human && !p.computer) continue;
    const y = 128 + 50 * row++ - 6;
    const pick = o.picks[color];
    const panelBg = await loadImage(`adop${FLAG_LETTERS[color]}pnl.pcx`).catch(() => null);
    if (stale()) return;
    if (panelBg) list.addChild(Object.assign(new Sprite(panelBg), { x: 54, y }));
    if (p.human && mode !== "info") {
      const flag = new DefButton(`aoflgb${FLAG_LETTERS[color]}.def`, 54 - 43, y + 2);
      help(flag, 180, tr("Human or computer: several humans take turns at this screen (hot seat)."));
      flag.onClick = () => {
        // A human colour back to the computer (one human stays), a computer's to a human.
        if (toggleHuman(m, o, color)) return void (extra("greyedWhy") && messageBox(modals, tr("One colour at least is played by a human."), color));
        drawList();
      };
      list.addChild(flag);
    }
    // A computer's personality (an addition: the original takes the map's AI tactic): the town / hero / bonus
    // boxes' own arrows at the name plate's ends step through them (a bare name read as a label: the owner, 11-02),
    // and so does a click on the name.
    if (!o.humans.includes(color) && extra("aiPersonality")) {
      const step = (dir: number) => (stepPersonality(pick, dir), drawList());
      const box = new Container({ label: `personality: ${FLAG_LETTERS[color]}` });
      box.position.set(54 + 55 - 47, y + 6);
      box.addChild(new Graphics().rect(0, 0, 94, 18).fill({ color: 0, alpha: 0.001 }));
      const editable = mode !== "info";
      box.addChild(label(personalityName(pick.personality), "smalfont", pick.personality ? YELLOW : WHITE, "center", editable ? 70 : 94).centreOn(47, 10 - 6 + 6));
      if (editable) {
        box.eventMode = "static";
        box.cursor = "pointer";
        box.on("pointertap", (e) => e.button === 0 && step(1));
      }
      hoverHelp(box, () => ({ hover: personalityName(pick.personality), help: tr(PERSONALITY_HELP) }));
      list.addChild(box);
      if (editable) {
        // (ADOPLFA / ADOPRTA are 23 high, the plate 18: shrunk to it, as small as the plate's own text.)
        const k = 18 / 23;
        const l = new DefButton("adoplfa.def", 54 + 55 - 47 + 1, y + 6);
        const r = new DefButton("adoprta.def", 54 + 55 + 47 - 1, y + 6);
        void r.ready.then(() => (r.x -= r.width));
        for (const [b, dir] of [[l, -1], [r, 1]] as const) {
          b.scale.set(k);
          b.hint = dir < 0 ? tr("Previous") : tr("Next");
          b.help = tr(PERSONALITY_HELP);
          b.onClick = () => step(dir);
          list.addChild(b);
        }
      }
    } else centred(o.humans.includes(color) ? tr("Human") : tr("Computer"), 54 + 55, y + 10 + 6, 95);
    centred(p.human ? tr("Human or CPU") : tr("CPU Only"), 54 + 28, y + 34 + 6, 45, "tiny");
    // The handicap beside it (VCMI's 55, 23, 46 x 24): a click steps No / Mild / Severe.
    {
      const box = new Container();
      box.position.set(54 + 53, y + 23);
      box.addChild(new Graphics().rect(0, 0, 50, 24).fill({ color: 0, alpha: 0.001 }));
      box.addChild(label(tr(HANDICAPS[pick.handicap ?? 0]), "tiny", WHITE, "center", 46).centreOn(25, 12));
      if (mode !== "info") {
        box.eventMode = "static";
        box.cursor = "pointer";
        box.on("pointertap", (e) => {
          if (e.button !== 0) return;
          stepHandicap(pick);
          drawList();
        });
      }
      const help = tr("{Handicap}\n\nA smaller start for this player. Mild: 15% less to start with and from each day's income; Severe: 30% less.");
      hoverHelp(box, () => ({ hover: tr(HANDICAPS[pick.handicap ?? 0]), help }));
      list.addChild(box);
    }
    // Town: only a random main town can be chosen (HotA's greyed while its content is off).
    const towns = startTowns(m, color, o);
    const allowed = towns.filter((t) => !t.why).map((t) => t.faction);
    const town = new Container({ label: `town: ${FLAG_LETTERS[color]}` });
    town.position.set(54 + 119, y + 2);
    const fi = pick.faction ? FACTIONS.indexOf(pick.faction) : -1;
    // A random town: ITPA's own picture for it (ITPRAND, the last frame), as VCMI's TOWN_RANDOM.
    const tf = fi >= 0 ? await townIcon(fi, true, false, "small") : ((await loadDef("itpa.def")).get(0)?.[38]?.texture ?? null);
    if (stale()) return;
    if (tf) town.addChild(new Sprite(tf));
    else centred(W("Random"), 54 + 119 + 24, y + 18 + 6, 48, "tiny");
    list.addChild(town);
    // (The boxes' names: VCMI's SelectedBox subtitle, a CENTER label 23, 39 into the box at 2 down.)
    centred(pick.faction ? townName(pick.faction) : tr("Random"), 54 + 142, y + 41 + 6, 70, "tiny");
    // The arrows' own texts (HELP.TXT 132 / 133, 148 / 149, 164 / 165, as VCMI's zelp) and, on the boxes,
    // the right-click window of VCMI's CPlayerOptionTooltipBox: its title, what it is, what is picked.
    const arrows = (x: number, enabled: boolean, step: (dir: number) => void, rows: [number, number]) => {
      if (!enabled || mode === "info") return;
      const l = help(new DefButton("adoplfa.def", 54 + x, y + 5), rows[0], tr("Previous"));
      l.onClick = () => (step(-1), drawList());
      const r = help(new DefButton("adoprta.def", 54 + x + 61, y + 5), rows[1], tr("Next"));
      r.onClick = () => (step(1), drawList());
      list.addChild(l, r);
    };
    // A chosen town says which creatures it brings (as the phone's list does); a random one, what random means.
    const roster = fi >= 0 ? (await loadData().catch(() => null))?.creatures : undefined;
    const brings = roster ? (TOWNS[fi]?.creatures ?? []).slice(0, 7).map(([base]) => roster[base]?.name).filter(Boolean).join(", ") : "";
    boxTip(town, pick.faction ? 80 : 103, 104, pick.faction ? `${townName(pick.faction)}${brings ? `\n${brings}` : ""}` : tr("Random"));
    arrows(107, allowed.length > 1, (dir) => stepTown(pick, allowed, dir), [132, 133]);
    // A click on the town: HotA's grid of the towns to pick from (the right button there: a town's creatures).
    if (towns.length && mode !== "info") {
      town.cursor = "pointer";
      town.on("pointertap", (e) => e.button === 0 && void pickTown(modals, towns, pick.faction, color).then((r) => r && setTown(pick, r.faction) && drawList()));
    }
    // Hero: one of the town's heroes, or random.
    const heroList = startHeroes(pick.faction, o);
    const heroes = heroList.filter((h) => !h.why).map((h) => h.hero);
    const portrait = pick.hero >= 0 ? await heroPortrait(pick.hero, "small").catch(() => null) : await loadImage("hpsrand.pcx");
    if (stale()) return;
    if (portrait) list.addChild(Object.assign(new Sprite(portrait), { x: 54 + 195, y: y + 2 }));
    const heroBox = list.addChild(new Container({ label: `hero: ${FLAG_LETTERS[color]}`, x: 54 + 195, y: y + 2 }));
    boxTip(heroBox, pick.hero >= 0 ? 77 : 101, 102, pick.hero >= 0 ? (heroNames[pick.hero] ?? fallback("Hero")) : tr("Random"));
    // A click on the hero: HotA's grid of the town's heroes (the right button there: a hero's specialty).
    if (p.chooseHero && heroList.length && mode !== "info") {
      heroBox.cursor = "pointer";
      heroBox.on("pointertap", (e) => e.button === 0 && void pickHero(modals, heroList, pick.hero, heroNames, color).then((h) => h !== null && h !== pick.hero && ((pick.hero = h), drawList())));
    }
    centred(pick.hero >= 0 ? (said(heroNames[pick.hero]) ?? fallback("Hero")) : tr("Random"), 54 + 218, y + 41 + 6, 70, "tiny");
    arrows(183, !!p.chooseHero && heroes.length > 0, (dir) => stepHero(pick, heroes, dir), [148, 149]);
    // Bonus: random, an artifact, gold or the town's resource.
    const bf = stars.get(0)?.[bonusFrame(pick.bonus, pick.faction)];
    if (bf) list.addChild(Object.assign(new Sprite(bf.texture), { x: 54 + 271, y: y + 2 }));
    centred(tr(BONUS_NAMES[pick.bonus]), 54 + 294, y + 41 + 6, 70, "tiny");
    {
      // VCMI's getTitle / getSubtitle / getDescription: gold 84 (500-1000: 87 / 92), an artifact 83 (90), the town's own resource 85 (688-695), random 86 (94).
      const res = resourceOf(pick.faction);
      const own = ({ 4: [688, 692], 5: [689, 693], 1: [690, 694], 3: [691, 695] } as Record<number, [number, number]>)[res] ?? [93, 89];
      const [title, desc, sub] = { random: [86, 94, 0], artifact: [83, 90, 0], gold: [84, 92, 87], resource: [85, own[0], own[1]] }[pick.bonus];
      boxTip(Object.assign(new Container(), { x: 54 + 271, y: y + 2 }), title, desc, sub ? gen0(sub, said("")) : tr(BONUS_NAMES[pick.bonus]));
    }
    arrows(259, true, (dir) => stepBonus(pick, dir), [164, 165]);
  }
}
