// The original "New Game" scenario selection screen: the scenario list (SCSELBCK) on the left,
// the scenario card (GSELPOP1) with name, description, victory and loss conditions, allies and
// enemies, and the difficulty buttons on the right. Layout after VCMI's SelectionTab / InfoCard.
// The same window loads and saves games (saved games listed, SCNRLOD / SCNRSAV, a name strip).
// Its setup state and rules are newGameModel.ts's (the touch screens' New Game, mobileNewGame.ts, draws the same); its
// left side's other panels are their own parts: Advanced Options optionsPanel.ts, Random Map randomMapPanel.ts; the saved
// games' list (this device's, the other devices') saveList.ts, shared with the touch screens' mobileScenarios.ts.
import type { PadBinding } from "../pad/index.ts";
import { Container, Graphics, Sprite, Texture } from "pixi.js";
import { loadDef, loadImage, loadPng } from "../assets.ts";
import { WHITE, YELLOW } from "../text.ts";
import { DefButton, helpRow, label, loadButtonHelp, withHelp } from "./kit.ts";
import { type Modals } from "./modals.ts";
import { textPopup } from "./dialogs.ts";
import { originalWords } from "./gameText.ts";
import { loadData } from "../gameData.ts";
import { extra } from "../settings.ts";
import { aiMapNote } from "../aiMaps.ts";
import { aiMapLine } from "./blocks/aiMapLine.ts";
import { formatIcon, hotaContentCheck, rulesScroll, setHotaContent } from "./blocks/setupBlocks.ts";
import { tr, said, fmt, type Text } from "../i18n/index.ts";
import { ListView, wheelSteps } from "./blocks/listView.ts";
import { rowSwipe } from "./blocks/rowSwipe.ts";
import { randomMapPanel } from "./randomMapPanel.ts";
import { drawOptionsPanel } from "./optionsPanel.ts";
import { SaveList } from "./saveList.ts";
import {
  DEFAULT_DIFFICULTY, type InfoPicks, type MapInfo, RATINGS, type ScenarioChoice, SetupOptions, SIZES, SIZE_FILTERS, type SortKey, firstChoice, hotaLock, keptOnTop,
  putRandomMap, scenarioChoice, sortedMaps,
} from "./newGameModel.ts";
import { difficultyNames, newGameBackdrop, textLines } from "./newGameParts.ts";

const ROWS_ALL = 18;

export async function scenarioSelect(modals: Modals, maps: MapInfo[], current?: string, heroNames: string[] = [], mode: "new" | "load" | "save" | "info" = "new", saveName = "", cardFallback?: MapInfo, infoDifficulty = 1, infoPicks?: InfoPicks, overMenu = false): Promise<ScenarioChoice | null> {
  const ROWS = mode === "save" ? ROWS_ALL - 2 : ROWS_ALL;
  let typed = saveName;
  // The buttons' rollover and right-click texts are HELP.TXT's (VCMI's zelp numbers); ours without it.
  await loadButtonHelp().catch(() => {});
  const help = <T extends DefButton>(b: T, row: number, ours: string): T => withHelp(b, row, ours);
  // The screen's fixed words as the game's files have them (GENRLTXT, VCMI's numbers: HotA's own file
  // reads "Map Rating:", "Difficulty Level", "Score" where SoD's had "Map Diff:"...).
  const W = await originalWords("genrltxt", {
    "Advanced Options": 515, "Advanced options, explained": 516, "Player Name": 517,
    "Starting Town": 518, "Starting Hero": 519, "Starting Bonus": 520, "Player Turn Duration": 521, Random: 522,
    "Scenario Name:": 495, "Scenario Description:": 496, "Victory Condition:": 497, "Loss Condition:": 498, Allies: 390, Enemies: 391,
    "Map Diff:": 494, "Player Difficulty:": 492, "Rating:": 218, "Map Sizes": 510, "Show Advanced Options": 501, "Show Available Scenarios": 500, "Random Map": 740,
  });
  // The list's title (ARRAYTXT 229-231).
  const A = await originalWords("arraytxt", { "Select a Scenario to Play": 229, "Select a Saved Game to Load": 230, "Select a Saved Game": 231 });
  const diffNames = await difficultyNames();
  const win = new Container();
  const [bg, card, listBg, sizeIcons, victIcons, lossIcons, flags, vc, lc] = await Promise.all([
    // HotA's nine backgrounds (one a day), else the original's.
    overMenu || mode === "info" ? Promise.resolve(Texture.EMPTY) : loadPng(newGameBackdrop()).catch(() => loadImage("gamselb0.pcx")),
    loadImage("gselpop1.pcx"),
    loadImage("scselbck.pcx"),
    loadDef("scnrmpsz.def"),
    loadDef("scnrvict.def"),
    loadDef("scnrloss.def"),
    loadDef("itgflags.def"),
    textLines("vcdesc.txt"),
    textLines("lcdesc.txt"),
  ]);
  // Opened from the main menu, the window's pieces sit over the menu's own picture (as HotA's New
  // Game over its main menu, the music going on), and the game's scenario information over the
  // adventure map (VCMI's CScenarioInfoScreen has no picture of its own); elsewhere HotA's backdrop behind them.
  win.addChild(overMenu || mode === "info" ? new Graphics().rect(0, 0, 800, 600).fill({ color: 0, alpha: 0.001 }) : new Sprite(bg));
  const frame = (d: typeof sizeIcons, i: number) => d.get(0)?.[i]?.texture;
  // Size filter (0 = all) and sort column, as the original's toggle and header buttons.
  let sizeFilter = 0;
  const SIZE_DEFS = ["scsmbut", "scmdbut", "sclgbut", "scxlbut", "scalbut"];
  const filterBy = (size: number) => {
    sizeFilter = size;
    resort(sorted[view.chosen]?.file);
    drawList();
    drawCard();
  };
  let sortBy: SortKey = "name";
  const sorted: MapInfo[] = [];
  const resort = (keep?: string) => {
    // (Loading: this device's games, as the original's list; other devices' behind their button: saveList.ts.)
    sorted.splice(0, sorted.length, ...sortedMaps(maps, { sizeFilter, sortBy }, (m) => !saves || saves.shows(m)));
    view.chosen = firstChoice(sorted, keep);
    view.centre();
  };
  // (Which row is first and which is picked, the keys, the wheel and the slider: blocks/listView.ts.)
  const view = new ListView(ROWS, () => sorted.length);
  const wheel = wheelSteps(33);
  /** Loading or saving: the saved games, this device's and the others' (none for New Game and the scenario's information). */
  const saves = mode === "load" || mode === "save" ? new SaveList(maps, mode) : null;
  resort(current);
  // Opened with the advanced starts in sight (the map played last stays chosen, further down).
  if (sorted.some((m) => keptOnTop(m.file))) view.top = 0;
  // Scenario information (I): the game's own difficulty, not to be changed.
  let difficulty = mode === "info" ? infoDifficulty : DEFAULT_DIFFICULTY;
  /** Left side: the scenario list, the advanced options, or nothing. */
  // (Scenario information shows the game's own picks, read-only, as VCMI's CScenarioInfoScreen.)
  let panel: "list" | "options" | "random" | "none" = mode === "info" ? (infoPicks ? "options" : "none") : "list";
  // Advanced options per colour, reset when another scenario is picked.
  // Hot seat: several colours may be human, taking turns at this one screen.
  const setup = new SetupOptions(mode === "info" && infoPicks && current ? { file: current, humans: [infoPicks.human], ...infoPicks } : undefined);
  const optionsFor = (m: MapInfo) => setup.for(m);

  // ---- scenario list ---------------------------------------------------------
  const list = new Container();
  list.position.set(0, 6);
  win.addChild(list);
  /** Bumped by every redraw: an older one still loading images stops instead of drawing twice. */
  let drawGen = 0;
  const drawList = () => {
    const gen = ++drawGen;
    list.removeChildren().forEach((c) => c.destroy({ children: true }));
    if (panel === "options") return void drawOptions();
    if (panel === "random") return void drawRandom();
    if (panel !== "list") return;
    list.addChild(new Sprite(listBg));
    // (VCMI's SelectionTab: the title and "Map Sizes" CENTER labels on their points.)
    // (EXTRAS asyncGames: Load Game is where games with friends are carried on too, so it says so.)
    const title = mode === "load" && extra("asyncGames") ? tr("Your games") : A(mode === "load" ? "Select a Saved Game to Load" : mode === "save" ? "Select a Saved Game" : "Select a Scenario to Play");
    const head = label(title, "medfont", YELLOW).centreOn(205, 28);
    list.addChild(head);
    list.addChild(label(W("Map Sizes"), "smalfont", YELLOW).centreOn(87, 62));
    // Size filters (S, M, L, XL, All): the chosen one stays pressed.
    SIZE_DEFS.forEach((d, i) => {
      const size = SIZE_FILTERS[i];
      // (VCMI's SelectionTab places these from the list's picture, SCSELBCK, which has them drawn in.)
      const b = new DefButton(`${d}.def`, 158 + 47 * i, 46, -1, size === sizeFilter ? [1, 1, 2, 3] : [0, 1, 2, 3]);
      help(b, 54 + i, size ? `Show only ${["small", "medium", "large", "extra large"][i]} maps.` : "Show all maps.");
      b.onClick = () => filterBy(size);
      list.addChild(b);
    });
    // Column headers sort the list.
    ([["scbutt1", 23, "players"], ["scbutt2", 55, "size"], ["scbutcp", 88, "format"], ["scbutt3", 121, "name"], ["scbutt4", 306, "victory"], ["scbutt5", 339, "loss"]] as const).forEach(([d, x, by], i) => {
      const b = help(new DefButton(`${d}.def`, x, 86), 107 + i, `Sort by ${by}.`);
      b.onClick = () => {
        sortBy = by;
        resort(sorted[view.chosen]?.file);
        drawList();
        drawCard();
      };
      list.addChild(b);
    });
    for (let i = 0; i < ROWS && view.top + i < sorted.length; i++) {
      const m = sorted[view.top + i];
      const y = 123 + i * 25 - 6;
      const color = view.top + i === view.chosen ? YELLOW : WHITE;
      const row = new Container();
      row.position.set(24, y);
      row.addChild(new Graphics().rect(0, 0, 350, 24).fill({ color: 0, alpha: 0.001 }));
      const humans = m.players.filter((p) => p.human).length;
      const total = m.players.filter((p) => p.human || p.computer).length;
      // (VCMI's ListItem at 30, 129 + 25 * i: CENTER labels on 8, 41 and 184 from there, the icons 12 above.)
      const players = label(fmt`${humans}/${total}`, "smalfont", color).centreOn(8 + 6, 12);
      const size = label(said(SIZES[m.size]?.[0]) ?? said("C"), "smalfont", color).centreOn(41 + 6, 12);
      // One line, clipped to the column.
      const full = m.title ?? (said(m.name) || said(m.file.replace(/\.h3m$/i, "")));
      let name = label(full, "smalfont", color, "center", 185);
      for (let n = full.length - 1; name.height > 16 && n > 0; n--) {
        name.destroy();
        name = label(said(full.slice(0, n) + "..."), "smalfont", color, "center", 185);
      }
      // (One line: the label's own width, centred on the column's point.)
      const cut = name.value;
      name.destroy();
      name = label(cut, "smalfont", color).centreOn(184 + 6, 12);
      row.addChild(players, size, name);
      // (Its format: SCSELC's, HotA's horn for a HotA map.)
      void formatIcon(m).then((fmt) => fmt && !row.destroyed && gen === drawGen && row.addChild(Object.assign(new Sprite(fmt), { x: 59 + 6 - Math.max(0, Math.round((fmt.width - 25) / 2)), y: 0 })));
      const v = frame(victIcons, m.victory < 0 ? 11 : m.victory);
      if (v) row.addChild(Object.assign(new Sprite(v), { x: 277 + 6, y: 0 }));
      const l = frame(lossIcons, m.loss < 0 ? 3 : m.loss);
      if (l) row.addChild(Object.assign(new Sprite(l), { x: 310 + 6, y: 0 }));
      row.label = `row: ${full}`;
      row.eventMode = "static";
      row.cursor = "pointer";
      const at = view.top + i;
      row.on("pointertap", () => {
        if (swipe.moved()) return;
        if (view.chosen === at) return finish();
        view.choose(at);
        if (mode === "save") typed = sorted[at].title ?? typed;
        drawList();
        drawCard();
      });
      // Right button held: the map's name and file (VCMI's CMapOverview, without its picture and author), as the original's popups.
      if (mode !== "save") row.on("rightdown", (e) => void textPopup(/\.h3m$/i.test(m.file) ? fmt`${m.title ?? said(m.name)}\n${said(m.file)}` : (m.title ?? said(m.name)), 0, e.global.x, e.global.y));
      list.addChild(row);
    }
    // The slider beside the rows (VCMI's blue CSlider at 372, 86: the arrows, the knob between).
    const length = mode === "save" ? 430 : 480;
    const most = view.most;
    const up = new DefButton("scnrbup.def", 372, 86);
    up.onClick = () => scrollTo(view.top - 1);
    const down = new DefButton("scnrbdn.def", 372, 86 + length - 16);
    down.onClick = () => scrollTo(view.top + 1);
    const track = new Graphics().rect(372, 86 + 16, 16, length - 32).fill({ color: 0, alpha: 0.001 });
    track.eventMode = "static";
    (track as Container & { padScroll?: boolean }).padScroll = most > 0;
    track.on("pointerdown", (e) => {
      const y = list.toLocal(e.global).y;
      scrollTo(y < knobY() ? view.top - ROWS : view.top + ROWS);
    });
    const knobY = () => 86 + 16 + view.knobAt(length - 48);
    list.addChild(track, up, down);
    if (most) {
      void loadDef("scnrbsl.def").then((d) => {
        const f = d.get(0)?.[0];
        if (!f || list.destroyed || gen !== drawGen) return;
        const knob = Object.assign(new Sprite(f.texture), { x: 372, y: knobY(), eventMode: "static" as const, cursor: "pointer" });
        knob.on("pointerdown", (e) => {
          e.stopPropagation();
          knobDrag = { length };
        });
        list.addChild(knob);
      });
    }
    // Saving: the name strip under the list.
    if (mode === "save") {
      void loadImage("gsstrip.pcx").then((strip) => {
        if (panel !== "list" || list.destroyed) return;
        list.addChildAt(Object.assign(new Sprite(strip), { x: 0, y: 514 }), 1);
      });
      nameText = label(said(typed + "_"), "smalfont", WHITE, "center", 350);
      nameText.position.set(32, 539 + 4);
      list.addChild(nameText);
    }
  };
  let nameText: ReturnType<typeof label> | null = null;
  // ---- advanced options -------------------------------------------------------
  // (optionsPanel.ts: the picks per colour and the turn timer.)
  const drawOptions = async () => {
    const gen = drawGen;
    const m = sorted[view.chosen];
    if (!m) return;
    await drawOptionsPanel({ list, m, o: optionsFor(m), mode, W, heroNames, modals, stale: () => panel !== "options" || gen !== drawGen, redraw: () => drawList() });
  };

  /** The list scrolled to a row (the slider's arrows, its bar, its knob). */
  const scrollTo = (to: number) => view.scrollTo(to) && drawList();
  /** The slider's knob held: the list follows the pointer. */
  let knobDrag: { length: number } | null = null;
  list.eventMode = "static";
  // The wheel: three rows a mouse wheel's notch (about 100 pixels), a touchpad's or tablet's many small events summed
  // to the same (each event was three rows: far too fast there; The owner 2026-11-02 "lower scroll sensitivity").
  list.on("wheel", (e) => {
    const rows = wheel(e);
    if (!rows) return;
    if (panel === "random" && rndPanel.picking) return rndPanel.scroll(rows);
    if (view.scrollBy(rows)) drawList();
  });
  list.on("globalpointermove", (e) => {
    if (!knobDrag) return;
    if (e.buttons === 0) return void (knobDrag = null);
    if (view.fromKnob(list.toLocal(e.global).y - (86 + 16 + 8), knobDrag.length - 48)) drawList();
  });
  // Touch: drag the list up and down, a row per row's height.
  const swipe = rowSwipe(list, 25, () => view.top, scrollTo);
  const endKnob = () => (knobDrag = null);
  list.on("pointerup", endKnob);
  list.on("pointerupoutside", endKnob);

  // ---- scenario card ---------------------------------------------------------
  const cardBox = new Container();
  cardBox.position.set(393, 6);
  win.addChild(cardBox);
  /** Bumped by every card drawn: an older one's pieces still loading are dropped. */
  let cardGen = 0;
  const drawCard = () => {
    cardGen++;
    cardBox.removeChildren().forEach((c) => c.destroy({ children: true }));
    cardBox.addChild(new Sprite(card));
    // Saving with no saves yet: the card shows the game being saved.
    const m = sorted[view.chosen] ?? cardFallback;
    if (!m) return;
    const put = (text: Text, x: number, y: number, font: "smalfont" | "medfont" | "bigfont" = "smalfont", color: readonly [number, number, number] = YELLOW, width?: number) => {
      const t = label(text, font, color, "left", width);
      t.position.set(x, y);
      cardBox.addChild(t);
      return t;
    };
    // (VCMI's InfoCard: the headings are TOPLEFT labels, their tops at these points, 5-6 px under
    // the frames of GSELPOP1; the difficulty and rating values CENTER labels.)
    put(W("Scenario Name:"), 26, 22);
    // One line beside the size icon: a long name ("Archmage (random M, 3 players)") in the smaller
    // font, cut short with "..." if even that runs over.
    const title = said(m.name) || said(m.file);
    const lineOf = (font: "bigfont" | "medfont") => {
      const t = label(said("X"), font, YELLOW);
      const h = t.height;
      t.destroy();
      return h;
    };
    let nameText = label(title, "bigfont", YELLOW, "left", 280);
    let dy = 0;
    if (nameText.height > lineOf("bigfont") * 1.5) {
      nameText.destroy();
      nameText = label(title, "medfont", YELLOW, "left", 280);
      const medLine = lineOf("medfont");
      for (let n = title.length - 1; nameText.height > medLine * 1.5 && n > 0; n--) {
        nameText.destroy();
        nameText = label(said(title.slice(0, n).trimEnd() + "..."), "medfont", YELLOW, "left", 280);
      }
      dy = 4;
    }
    nameText.position.set(26, 39 + dy);
    cardBox.addChild(nameText);
    const sz = frame(sizeIcons, SIZES[m.size]?.[1] ?? 0);
    if (sz) cardBox.addChild(Object.assign(new Sprite(sz), { x: 313, y: 25 }));
    // HotA content and the game rules (additions, EXTRAS gameRules): beside the scenario and random map bars, on the
    // card of the game about to begin: the horn's check (locked on for a map made with HotA's content), the blue scroll.
    if (mode === "new" && extra("gameRules")) {
      const gen = cardGen;
      const o = setup.peek(m);
      const changed = () => (panel === "options" && drawList(), drawCard());
      void Promise.all([
        hotaContentCheck(modals, !o.noHota, hotaLock(m), (on) => (setHotaContent(optionsFor(m), on), changed()), 0.75),
        rulesScroll(modals, optionsFor(m), changed, 0.75),
      ]).then(([hota, rules]) => {
        if (gen !== cardGen || cardBox.destroyed) return void (hota.destroy({ children: true }), rules.destroy({ children: true }));
        hota.position.set(224, 78);
        rules.position.set(224, 101);
        cardBox.addChild(hota, rules);
      });
    }
    const heading = put(W("Scenario Description:"), 26, 132);
    // How the computer plays this map (an addition, EXTRAS aiMapNote): beside the heading, at the box's right edge.
    if (mode === "new") {
      const gen = cardGen;
      void aiMapNote(m.file).then((note) => {
        if (!note || gen !== cardGen || cardBox.destroyed) return;
        const row = aiMapLine(modals, note, { font: "smalfont" });
        row.position.set(Math.max(26 + heading.width + 10, 346 - Math.ceil(row.width)), 132);
        cardBox.addChild(row);
      });
    }
    put(said(m.description), 26, 149, "smalfont", WHITE, 320);
    put(W("Victory Condition:"), 26, 283);
    const v = frame(victIcons, m.victory < 0 ? 11 : m.victory);
    if (v) cardBox.addChild(Object.assign(new Sprite(v), { x: 24, y: 302 }));
    put(said(vc[m.victory + 1]) ?? said(""), 60, 307, "smalfont", WHITE, 290);
    put(W("Loss Condition:"), 26, 339);
    const l = frame(lossIcons, m.loss < 0 ? 3 : m.loss);
    if (l) cardBox.addChild(Object.assign(new Sprite(l), { x: 24, y: 359 }));
    put(said(lc[m.loss + 1]) ?? said(""), 60, 366, "smalfont", WHITE, 290);
    // Allies and enemies of the first human-playable colour.
    const me = Math.max(0, m.players.findIndex((p) => p.human));
    const team = m.players[me]?.team;
    const active = m.players.map((p, i) => (p.human || p.computer ? i : -1)).filter((i) => i >= 0 && i !== me);
    const allies = active.filter((i) => team !== undefined && m.players[i].team === team);
    const enemies = active.filter((i) => !allies.includes(i));
    // (VCMI's CFlagBox at 24, 400: white labels, the flags side by side 5 px after them.)
    const al = put(fmt`${W("Allies")}:`, 24, 400, "smalfont", WHITE);
    const flag = (p: number, x: number) => {
      const f = flags.get(0)?.[p];
      if (f) cardBox.addChild(Object.assign(new Sprite(f.texture), { x: x + f.x, y: 400 + f.y }));
      return f?.fullWidth ?? 12;
    };
    let fx = 24 + al.width + 5;
    for (const p of [me, ...allies]) fx += flag(p, fx);
    const en = put(fmt`${W("Enemies")}:`, 157, 400, "smalfont", WHITE);
    fx = 157 + en.width + 5;
    for (const p of enemies) fx += flag(p, fx);
    // (Their tops on the 17 px strip of GSELPOP1 at 430, as the labels fill it.)
    put(W("Map Diff:"), 33, 430);
    put(W("Player Difficulty:"), 133, 430);
    put(W("Rating:"), 290, 430);
    const md = label(said(diffNames[m.difficulty]) ?? said(diffNames[1]), "smalfont", WHITE).centreOn(62, 472);
    const rating = label(fmt`${RATINGS[difficulty]}%`, "smalfont", WHITE).centreOn(311, 472);
    cardBox.addChild(md, rating);
    // Difficulty: five toggle buttons; the chosen one stays pressed.
    for (let i = 0; i < 5; i++) {
      const b = new DefButton(`gspbut${i + 3}.def`, 110 + i * 32, 450, -1, i === difficulty ? [1, 1, 2, 3] : [0, 1, 2, 3]);
      b.hint = tr(`%1: %2% rating`, diffNames[i], RATINGS[i]);
      // (The right click: the piece's meaning, HELP.TXT 24-28.)
      const row = helpRow(24 + i);
      if (row) b.help = row.help;
      b.onClick = () => {
        if (mode === "info") return;
        difficulty = i;
        drawCard();
      };
      cardBox.addChild(b);
    }
  };
  drawList();
  drawCard();

  // ---- random map ------------------------------------------------------------
  // (randomMapPanel.ts; a map made goes to the top of the list, the only random one there: the advanced starts stay.)
  const rndPanel = randomMapPanel({
    templates: (await loadData().catch(() => null))?.rmgTemplates ?? [],
    listBg,
    redraw: () => (drawList(), void previewRandom()),
    made: (info) => {
      putRandomMap(maps, info);
      sizeFilter = 0;
      panel = "list";
      resort(info.file);
      drawList();
      drawCard();
    },
  });
  // The panel open, the card is the random map as now set (a player's note 2026-11-06 09:28: the options seemed to do
  // nothing while the card still showed the scenario picked before): each change makes its map anew at the list's
  // top, chosen, so Begin starts it, as the original's Begin on its Random Map tab does.
  let previewGen = 0;
  const previewRandom = async () => {
    const gen = ++previewGen;
    if (panel !== "random") return;
    const info = await rndPanel.current();
    if (gen !== previewGen || panel !== "random") return;
    putRandomMap(maps, info);
    resort(info.file);
    drawCard();
  };
  const drawRandom = async () => {
    const box = await rndPanel.draw();
    // (The list may have moved on meanwhile.)
    if (box && panel === "random") list.addChild(box);
    else box?.destroy({ children: true });
  };

  // ---- buttons ---------------------------------------------------------------
  let close = () => {};
  let resolveIt: (v: ScenarioChoice | null) => void = () => {};
  const finish = () => {
    const m = sorted[view.chosen];
    if (mode === "save" ? !typed.trim() : !m) return;
    close();
    resolveIt(m ? scenarioChoice(m, difficulty, setup.touched(m), typed.trim()) : { name: typed.trim(), file: "", difficulty });
  };
  const toggle = new DefButton("gspbutt.def", 411, 80);
  help(toggle, 45, "Show or hide the available scenarios.");
  toggle.onClick = () => {
    panel = panel === "list" ? "none" : "list";
    drawList();
  };
  const randomButton = new DefButton("gspbutt.def", 411, 105);
  help(randomButton, 47, "Make a random map: its size, players and monster strength.");
  randomButton.onClick = () => {
    // (From the template list: back to the Random Map panel.)
    if (panel === "random" && rndPanel.back()) return;
    panel = panel === "random" ? "list" : "random";
    drawList();
    void previewRandom();
  };
  const rText = label(W("Random Map"), "smalfont", WHITE, "center", 200);
  rText.position.set(411 + 2, 105 + 4);
  rText.eventMode = "none";
  const advanced = new DefButton("gspbutt.def", 411, 510);
  help(advanced, 46, "Show or hide the advanced options: colour, town, hero and bonus.");
  advanced.onClick = () => {
    panel = panel === "options" ? "none" : "options";
    drawList();
  };
  const aText = label(W("Show Advanced Options"), "smalfont", WHITE, "center", 200);
  aText.position.set(411 + 2, 510 + 4);
  aText.eventMode = "none";
  const tText = label(W("Show Available Scenarios"), "smalfont", WHITE, "center", 200);
  tText.position.set(411 + 2, 80 + 4);
  tText.eventMode = "none";
  const begin = new DefButton(mode === "load" ? "scnrlod.def" : mode === "save" ? "scnrsav.def" : "scnrbeg.def", 411, 535);
  if (mode === "load") begin.hint = tr("Load the selected game.");
  else help(begin, mode === "save" ? 102 : 103, mode === "save" ? "Save the game under this name." : "Begin the scenario.");
  begin.onClick = finish;
  // (A controller: beginning a game is ✕ held, a ring filling round the button, the owner's notes of 2026-11-16.)
  if (mode !== "load" && mode !== "save")
    (win as Container & { padKeys?: () => PadBinding[] }).padKeys = () => [
      { button: "south", label: tr("Begin"), hold: 500, act: () => begin.onClick(), near: "scnrbeg.def", quiet: true, onFocus: true },
      // (□ pressed steps the size filter, its glyph on the filter that is on: Songs of Conquest's filter bar on □.)
      ...(panel === "list" ? [{ button: "west", label: tr("Map sizes"), tap: true, quiet: true, near: `${SIZE_DEFS[SIZE_FILTERS.indexOf(sizeFilter)]}.def`, act: () => filterBy(SIZE_FILTERS[(SIZE_FILTERS.indexOf(sizeFilter) + 1) % SIZE_FILTERS.length]) } as PadBinding] : []),
    ];
  const back = new DefButton("scnrback.def", 581, 535);
  help(back, 105, "Back.");
  back.onClick = () => {
    close();
    resolveIt(null);
  };
  // Scenario information: the card and Back (VCMI's CScenarioInfoScreen).
  if (mode === "info") {
    back.position.set(584, 535);
    win.addChild(back);
  } else win.addChild(toggle, tText, begin, back);
  if (mode === "new") win.addChild(advanced, aText, randomButton, rText);
  // Loading with games from other devices too: a bar (in the Random Map one's place) switches the list.
  if (saves?.switchable) {
    const others = new DefButton("gspbutt.def", 411, 105);
    others.hint = tr("Show your games from other devices, or this device's again.");
    const oText = label(said(""), "smalfont", WHITE, "center", 200);
    oText.position.set(411 + 2, 105 + 4);
    oText.eventMode = "none";
    const name = () => (oText.value = saves.showOthers ? tr("Show This Device's Games") : tr("Show Other Devices' Games"));
    name();
    others.onClick = () => {
      saves.toggle();
      name();
      shortName();
      panel = "list";
      resort();
      drawList();
      drawCard();
    };
    win.addChild(others, oText);
  }
  // Loading: the short games left early (saveList.ts) behind a bar of their own, in Advanced Options' place.
  const shortText = label(said(""), "smalfont", WHITE, "center", 200);
  const shortButton = new DefButton("gspbutt.def", 411, 510);
  const shortName = () => {
    const n = saves?.shortCount() ?? 0;
    shortButton.visible = shortText.visible = n > 0;
    shortText.value = saves?.showShort ? tr("Show Games Being Played") : tr(`Show Short Games (%1)`, n);
  };
  if (saves?.mode === "load" && saves.short.size) {
    shortButton.hint = tr("Show the games left within their first days (a quick try, a test), or the games being played again.");
    shortButton.label = "button: short games";
    shortText.position.set(411 + 2, 510 + 4);
    shortText.eventMode = "none";
    shortName();
    shortButton.onClick = () => {
      saves.toggleShort();
      shortName();
      panel = "list";
      resort();
      drawList();
      drawCard();
    };
    win.addChild(shortButton, shortText);
  }
  const lobbyKey = (k: string): boolean => {
    if (k === (mode === "new" ? "b" : "l")) return (finish(), true);
    if (mode !== "new") return false;
    if (k === "s") return (toggle.onClick?.(), true);
    if (k === "r") return (randomButton.onClick?.(), true);
    if (k === "a") return (advanced.onClick?.(), true);
    return false;
  };
  return new Promise((resolve) => {
    resolveIt = resolve;
    close = modals.show(win, {
      onKey: (k) => {
        if (k === "Escape") back.onClick();
        else if (k === "Enter") finish();
        else if (view.key(k)) {
          drawList();
          drawCard();
        } else if (mode !== "save" && mode !== "info" && lobbyKey(k.toLowerCase())) {
          // (VCMI's lobby keys: B begins a new game, L a load, S the scenario list, R the random map, A the advanced options.)
        } else if (mode === "save" && (k === "Backspace" || (k.length === 1 && typed.length < 40))) {
          typed = k === "Backspace" ? typed.slice(0, -1) : typed + k;
          if (nameText) nameText.value = said(typed + "_");
        } else return false;
        return true;
      },
    });
  });
}
