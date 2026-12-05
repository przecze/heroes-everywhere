// The computer's Random Map panel in the New Game window (scenarioSelect.ts): the original's RANMAPBK rows (size, players,
// teams, water, monsters, each with Random) and, as additions, the template list and the roads. Its choices and their
// limits are newGameModel.ts's RandomMapSetup; the touch screens draw the same in mobileNewGame.ts.
import { PICKED } from "./blocks/palette.ts";
import { Container, Graphics, Sprite, type Texture } from "pixi.js";
import { RANDOM_MAP_SIZES, type RmgTemplate, rmgIndex, rmgTemplateFacts, rmgTitle } from "@heroes/core";
import { loadImage } from "../assets.ts";
import { WHITE, YELLOW } from "../text.ts";
import { barButton } from "./mobilePage.ts";
import { DefButton, hoverHelp, label, withHelp } from "./kit.ts";
import { resolveText } from "./gameText.ts";
import { extra } from "../settings.ts";
import { tr, said, fmt, type Text } from "../i18n/index.ts";
import { type MapInfo, RandomMapSetup, SIZES } from "./newGameModel.ts";
import { RANDOM_AI_HELP, personalityName, setupMapInfo } from "./newGameParts.ts";

export interface RandomMapPanel {
  /** The panel as now set (null: a newer draw took over meanwhile). */
  draw(): Promise<Container | null>;
  /** The template list open (in the panel's place). */
  readonly picking: boolean;
  /** The random map as now set (its card: Begin on the panel starts it). */
  current(): Promise<MapInfo>;
  /** The template list scrolled by rows (the wheel). */
  scroll(rows: number): void;
  /** Back from the template list to the panel: true when it was open. */
  back(): boolean;
}

/**
 * The panel: `redraw` draws the window's left side again after a change, `made` takes the map made (Show Random Maps:
 * the map put at the top of the scenario list, where Begin and the advanced options take it as any map).
 */
export function randomMapPanel(deps: { templates: RmgTemplate[]; listBg: Texture; redraw: () => void; made: (info: MapInfo) => void }): RandomMapPanel {
  const rnd = new RandomMapSetup();
  const random = rnd.o;
  const randomPick = rnd.pick;
  const templates = deps.templates;
  const drawList = deps.redraw;
  const help = <T extends DefButton>(b: T, row: number, ours: string): T => withHelp(b, row, ours);
  const fitting = () => rnd.fitting(templates);
  const templateName = () => {
    const t = rnd.template(templates);
    return t ? rmgTitle(t) : "Random";
  };
  let picking = false;
  let pickTop = 0;
  let randomBusy = false;
  let randomDraw = 0;
  /**
   * The original's Random Map panel (RANMAPBK, VCMI's randomMapTab): size and the underground
   * level, then rows of toggles for the players who may be human, their teams, the computer-only
   * players and their teams, the water and the monsters, each with Random. A row's teams number
   * fewer than its players (more are greyed).
   */
  const drawRandomClassic = async (box: Container) => {
    const ids = [738, 739, 752, 753, 754, 755, 756, 757, 758];
    const [back, ...texts] = await Promise.all([loadImage("ranmapbk.pcx").catch(() => deps.listBg), ...ids.map((id) => resolveText({ file: "genrltxt", id }).catch(() => null))]);
    box.addChild(new Sprite(back));
    const t = (id: number, english: string): Text => texts[ids.indexOf(id)]?.trim() || tr(english);
    const text = (s: Text, font: "bigfont" | "smalfont", color: readonly [number, number, number], x: number, y: number, align: "left" | "center" = "center") => {
      // (VCMI's randomMapTab: CENTER points or TOPLEFT corners ("left"), the panel's picture 6 below
      // the tab's top, so 6 up here.)
      const l = label(s, font, color, align, align === "center" ? 360 : undefined);
      if (align === "center") l.centreOn(x, y - 6);
      else l.position.set(x, y - 6);
      box.addChild(l);
    };
    text(t(738, "Random Map"), "bigfont", YELLOW, 222, 36);
    // The template (an addition: the original picks one that fits) in the subtitle's place: a click steps on, a right-click back.
    if (extra("rmgTemplate") && templates.length) {
      const line = label(tr(`Template: %1`, templateName()), "smalfont", fitting().length ? YELLOW : WHITE, "center", 360).centreOn(222, 56 - 6);
      line.eventMode = "static";
      line.cursor = "pointer";
      line.on("pointertap", () => ((picking = true), drawList()));
      box.addChild(line);
    } else text(t(739, "Choose the options for a random map"), "smalfont", WHITE, 222, 56);
    text(t(752, "Map Size"), "smalfont", WHITE, 104, 97);
    /** A toggle: pressed while chosen, greyed when this generator can't make it. */
    // `row`: the button's HELP.TXT row (198-252, VCMI's randomMapTab).
    const toggle = (def: string, x: number, y: number, on: boolean, set: (() => void) | null, hint: string, row: number) => {
      // (As VCMI's imageOrder [0, 1, 1, 3]: a greyed one looks pressed, as the chosen one.)
      const b = help(new DefButton(`${def}.def`, x, y - 6, -1, on ? [1, 1, 1, 3] : [0, 1, 1, 3]), row, hint);
      if (set) b.onClick = () => (set(), drawList());
      else b.disabled = true;
      box.addChild(b);
    };
    RANDOM_MAP_SIZES.forEach((n, i) =>
      toggle(["ransizs", "ransizm", "ransizl", "ransizx"][i], 158 + 47 * i, 81, random.size === n, () => rnd.setSize(n), `${["Small", "Medium", "Large", "Extra large"][i]} map (${n}x${n}).`, 198 + i),
    );
    toggle("ranundr", 346, 81, !!random.underground, () => rnd.setUnderground(!random.underground), "An underground level, joined by Subterranean Gates.", 202);
    const rows = [753, 754, 755, 756, 757, 758];
    const titles = ["Human or Computer Players", "Human or Computer Teams", "Computer Only Players", "Computer Only Teams", "Water Content", "Monster Strength"];
    rows.forEach((id, k) => text(t(id, titles[k]), "smalfont", WHITE, 68, [133, 199, 265, 331, 398, 465][k], "left"));
    const computers = rnd.computers;
    // Who may be human (1-8), then the computer-only players (0-7); the map holds `max` in all.
    for (let n = 1; n <= 8; n++)
      toggle(`rannum${n}`, 67 + 32 * (n - 1), 153, random.humans === n && !randomPick.humans, rnd.canHumans(n) ? () => rnd.setHumansKeepingComputers(n) : null, `${n} player${n > 1 ? "s" : ""} who may be human.`, 203 + n);
    toggle("ranrand", 67 + 256, 153, randomPick.humans, () => (randomPick.humans = true), "Any number of players who may be human.", 212);
    // Teams of the players who may be human (VCMI's teamCount): 0 each alone, up to one fewer than them.
    for (let n = 0; n <= 7; n++)
      toggle(`rannum${n}`, 67 + 32 * n, 219, (random.teams ?? 0) === n && !randomPick.teams, rnd.canTeams(n, random.humans) ? () => rnd.setTeams(n) : null, n === 0 ? "No teams among the players who may be human." : `The players who may be human in ${n} team${n > 1 ? "s" : ""}.`, 214 + n);
    toggle("ranrand", 67 + 256, 219, randomPick.teams, () => (randomPick.teams = true), "Teams among the players who may be human at random.", 222);
    for (let n = 0; n <= 7; n++)
      toggle(`rannum${n}`, 67 + 32 * n, 285, computers === n && !randomPick.computers, rnd.canComputers(n) ? () => rnd.setComputers(n) : null, `${n} computer-only player${n === 1 ? "" : "s"}.`, 224 + n);
    toggle("ranrand", 67 + 256, 285, randomPick.computers, () => (randomPick.computers = true), "Any number of computer-only players.", 232);
    // The computers' teams (VCMI's compOnlyTeamCount): each on its own, or up to one fewer teams than them.
    for (let n = 0; n <= 6; n++)
      toggle(`rannum${n}`, 67 + 32 * n, 351, (random.compTeams ?? 0) === n && !randomPick.compTeams, rnd.canTeams(n, computers) ? () => rnd.setCompTeams(n) : null, n === 0 ? "No teams among the computers." : n === 1 ? "The computers all on one team." : `The computers in ${n} teams.`, 234 + n);
    toggle("ranrand", 67 + 256, 351, randomPick.compTeams, () => (randomPick.compTeams = true), "Computer teams at random.", 241);
    const water = rnd.water;
    ["rannone", "rannorm", "ranisld"].forEach((def, i) =>
      toggle(def, 67 + 85 * i, 419, water === i && !randomPick.water, () => rnd.setWater(i), ["No water.", "Normal water: a sea along the map's edge (from the template), or without one a lake in the middle.", "Islands: the sea between every zone."][i], 243 + i),
    );
    toggle("ranrand", 67 + 256, 419, randomPick.water, () => (randomPick.water = true), "Water at random.", 246);
    ["ranweak", "rannorm", "ranstrg"].forEach((def, i) =>
      toggle(def, 67 + 85 * i, 485, random.monsters === i && !randomPick.monsters, () => rnd.setMonsters(i), `${["Weak", "Normal", "Strong"][i]} monsters.`, 248 + i),
    );
    toggle("ranrand", 67 + 256, 485, randomPick.monsters, () => (randomPick.monsters = true), "Monsters at random.", 251);
    // Show Random Maps: the map made and shown at the top of the list.
    const show = new DefButton("ranshow.def", 54, 535 - 6);
    help(show, 252, "Make the map and show it in the list.");
    show.onClick = () => void makeRandom();
    box.addChild(show);
    // The computers' personality (an addition): on the computer-only players' title line, at its right, between
    // Advanced Options' arrows (a bare line read as a label: the owner, 11-02); a click on the name steps on too.
    if (extra("aiPersonality")) {
      const step = (dir: number) => (rnd.stepAi(dir), drawList());
      const hover = () => ({ hover: tr("Computers: %1", personalityName(random.ai, "Standard")), help: tr(RANDOM_AI_HELP) });
      // (ADOPLFA / ADOPRTA shrunk to the title line, 18 high; the name between them, 80 wide, ending at 372.)
      const k = 18 / 23;
      const nameX = 372 - 12 - 80;
      const name = new Container({ label: "personality: random map", x: nameX, y: 265 - 6 - 2 });
      name.addChild(new Graphics().rect(0, 0, 80, 18).fill({ color: 0, alpha: 0.001 }));
      name.addChild(label(personalityName(random.ai, "Standard"), "smalfont", random.ai ? YELLOW : WHITE, "center", 80).centreOn(40, 9));
      name.eventMode = "static";
      name.cursor = "pointer";
      name.on("pointertap", (e) => e.button === 0 && step(1));
      hoverHelp(name, hover);
      box.addChild(name);
      for (const [def, dir, x] of [["adoplfa.def", -1, nameX - 12], ["adoprta.def", 1, nameX + 80]] as const) {
        const b = new DefButton(def, x, 265 - 6 - 2);
        b.scale.set(k);
        b.hint = dir < 0 ? tr("Previous") : tr("Next");
        b.help = tr(RANDOM_AI_HELP);
        b.onClick = () => step(dir);
        box.addChild(b);
      }
    }
  };
  /**
   * The templates that fit the map as set (an addition: the original picks one at random), listed
   * as the scenarios are: players, sizes and name, Random first; a click takes one. Under them the
   * kinds of road the map may have (an addition, VCMI's).
   */
  const drawTemplates = async (box: Container) => {
    box.addChild(new Sprite(deps.listBg));
    const font = "smalfont";
    // (The scenario list's picture and places: its rows of 25 and its columns.)
    const [rowH, rows] = [25, 16];
    box.addChild(label(tr("Select a Template"), "medfont", YELLOW).centreOn(205, 28));
    box.addChild(label(tr("Map Sizes"), "smalfont", YELLOW).centreOn(87, 62));
    // The size filters choose the map's size here (All greyed: a map has one).
    ["scsmbut", "scmdbut", "sclgbut", "scxlbut", "scalbut"].forEach((d, i) => {
      const size = RANDOM_MAP_SIZES[i];
      const b = new DefButton(`${d}.def`, 158 + 47 * i, 46, -1, size === random.size || !size ? [1, 1, 2, 3] : [0, 1, 2, 3]);
      if (size) {
        b.hint = tr(`%1 map: the templates for it.`, ["Small", "Medium", "Large", "Extra large"][i]);
        b.onClick = () => (rnd.setSize(size), drawList());
      } else b.disabled = true;
      box.addChild(b);
    });
    const keys = rnd.templateKeys(templates);
    pickTop = Math.max(0, Math.min(keys.length - rows, pickTop));
    for (let i = 0; i < rows && pickTop + i < keys.length; i++) {
      const key = keys[pickTop + i];
      const t = key ? rmgIndex(templates).get(key) : undefined;
      const color = key === rnd.templateKey ? YELLOW : WHITE;
      const row = new Container();
      row.position.set(24, 117 + i * rowH);
      row.addChild(new Graphics().rect(0, 0, 340, rowH - 1).fill({ color: 0, alpha: 0.001 }));
      const facts = t ? rmgTemplateFacts(t) : null;
      const mid = Math.round(rowH / 2);
      // Players and size in the list's first columns; the name, with the sizes it makes, in the name's.
      if (facts) row.addChild(label(said(facts.players), font, color).centreOn(8 + 6, mid), label(said(SIZES[random.size]?.[0]) ?? said(""), font, color).centreOn(41 + 6, mid));
      const full = t ? fmt`${said(rmgTitle(t))} (${said(facts!.sizes)})` : tr("Random: one that fits, as the original");
      let name = label(full, font, color);
      for (let n = full.length - 1; name.width > 250 && n > 0; n--) (name.destroy(), (name = label(said(full.slice(0, n) + "..."), font, color)));
      row.addChild(name.centreOn(t ? 184 + 6 : 170, mid));
      row.eventMode = "static";
      row.cursor = "pointer";
      row.on("pointertap", () => ((rnd.templateKey = key), (picking = false), drawList()));
      box.addChild(row);
    }
    // More than fit: the scenario list's arrows beside them (and the wheel).
    if (keys.length > rows) {
      const up = new DefButton("scnrbup.def", 372, 86);
      up.onClick = () => ((pickTop = Math.max(0, pickTop - rows + 1)), drawList());
      const down = new DefButton("scnrbdn.def", 372, 86 + 480 - 16);
      down.onClick = () => ((pickTop += rows - 1), drawList());
      box.addChild(up, down);
    }
    if (extra("rmgRoads")) {
      const y = 117 + rows * rowH + 10;
      box.addChild(Object.assign(label(tr("Roads"), font, YELLOW), { x: 30, y: y + 4 }));
      const kinds = rnd.roads;
      const [h, ws, xs] = [24, [56, 64, 100], [84, 148, 220]];
      for (const [k, name] of ["Dirt", "Gravel", "Cobblestone"].entries()) {
        const b = await barButton(tr(name), ws[k], h, () => (rnd.toggleRoad(k), drawList()), false, font, 1);
        b.position.set(xs[k], y);
        if (kinds & (1 << k)) b.addChild(new Graphics().rect(0, 0, ws[k], h).stroke({ color: PICKED, width: 2 }));
        box.addChild(b);
      }
      if (!kinds) box.addChild(Object.assign(label(tr("none: no roads"), font, WHITE), { x: xs[2] + ws[2] + 8, y: y + 4 }));
    }
  };
  const makeRandom = async () => {
    if (randomBusy) return;
    randomBusy = true;
    try {
      deps.made(await setupMapInfo(rnd));
    } finally {
      randomBusy = false;
    }
  };
  return {
    async draw() {
      const my = ++randomDraw;
      const box = new Container();
      if (picking) await drawTemplates(box);
      else await drawRandomClassic(box);
      // A newer draw (a quick second click) wins.
      return my === randomDraw ? box : (box.destroy({ children: true }), null);
    },
    current: () => setupMapInfo(rnd),
    get picking() {
      return picking;
    },
    scroll(rows: number) {
      pickTop = Math.max(0, pickTop + rows);
      drawList();
    },
    back() {
      if (!picking) return false;
      picking = false;
      drawList();
      return true;
    },
  };
}
