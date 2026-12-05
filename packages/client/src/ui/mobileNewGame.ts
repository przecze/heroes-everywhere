// New Game on a phone, in the original's own look rather than a web page: HotA's blue backdrop over
// the whole screen, gold letters, the original's buttons (size filters, the chess-piece difficulty,
// Begin and Back), the scenario list in rows a finger can hit, the chosen scenario's card beside it,
// and the advanced options with the original's town, hero and bonus arrows (a tap or a long press on the town or the hero
// opens HotA's grid to pick from: setupBlocks.ts, the computer's window has the same). No minimap preview (the original
// has none either). One layout for every touch screen (sideways, upright, tablet): no one-handed variant for the setup.
import { Container, Graphics, Sprite, type Texture } from "pixi.js";
import { playMusic } from "../audio.ts";
import { loadDef, loadImage, loadPng } from "../assets.ts";
import { formatIcon } from "./blocks/setupBlocks.ts";
import { WHITE, YELLOW } from "../text.ts";
import { DefButton } from "./kit.ts";
import { type Modals } from "./modals.ts";
import { K, gspButton, menuRooms, panelBack, panelBox, rowLine } from "./blocks/menuBlocks.ts";
import { bigText, pageScale, scrollList } from "./mobilePage.ts";
import { DEFAULT_DIFFICULTY, type MapInfo, RandomMapSetup, SIZES, SIZE_FILTERS, type ScenarioChoice, SetupOptions, type SortKey, firstChoice, putRandomMap, scenarioChoice, sortedMaps } from "./newGameModel.ts";
import { newGameBackdrop, setupMapInfo, textLines } from "./newGameParts.ts";
import { type NewGamePage, drawOptionsPanel, drawRandomPanel, drawTemplatesPanel } from "./newGamePanels.ts";
import { drawScenarioCard } from "./newGameCard.ts";
import { onLayout, screenSize } from "./screen.ts";
import { menuBox, menuPanel } from "./blocks/windowParts.ts";
import { tr, said, fmt, type Text } from "../i18n/index.ts";

const loadArt = () =>
  Promise.all([
    loadPng(newGameBackdrop()).catch(() => loadImage("gamselb0.pcx")),
    loadDef("scnrmpsz.def"),
    loadDef("scselc.def"),
    loadDef("scnrvict.def"),
    loadDef("scnrloss.def"),
    loadDef("scnrstar.def"),
    textLines("vcdesc.txt"),
    textLines("lcdesc.txt"),
    loadDef("gspbutt.def"),
    loadDef("scnrbeg.def"),
    loadDef("scnrback.def"),
    menuPanel(100, 100),
    menuBox(20, 20),
    ...[3, 4, 5, 6, 7].map((i) => loadDef(`gspbut${i}.def`)),
    ...["scsmbut", "scmdbut", "sclgbut", "scxlbut", "scalbut"].map((d) => loadDef(`${d}.def`)),
  ] as const);
let artLoad: ReturnType<typeof loadArt> | null = null;
/** New Game's pictures decoded ahead (the main menu does it while it's up): the screen then opens at once. */
export function warmMobileNewGame() {
  (artLoad ??= loadArt()).catch(() => (artLoad = null));
}

export async function mobileNewGame(modals: Modals, given: MapInfo[], current: string | undefined, heroNames: string[], overMenu = false): Promise<ScenarioChoice | null> {
  // (The list's order, the picks and the random map: newGameModel.ts, as the computer's window has them.)
  const maps = [...given];
  const [bg, sizeIcons, , victIcons, lossIcons, stars, vc, lc] = await (artLoad ??= loadArt()).catch((e) => ((artLoad = null), Promise.reject(e)));
  const frame = (d: typeof sizeIcons, i: number): Texture | undefined => d.get(0)?.[i]?.texture;
  const win = new Container();
  const page = new Container();
  win.addChild(page);
  const back = new Sprite(bg);
  // Over the main menu: its own picture stays behind the panels, as HotA's (the owner: the same backdrop as the menu's).
  back.visible = !overMenu;
  page.addChild(back);

  let sizeFilter = 0;
  /** The list's order (the original's column headers, an addition on phones: the owner 2026-11-02); a second tap turns it round. */
  let sortBy: SortKey = "name";
  let sortDown = false;
  let view: "list" | "options" | "random" | "templates" = "list";
  let difficulty = DEFAULT_DIFFICULTY;
  // (Nothing played yet: the first ordinary map, not an advanced start, so a newcomer's Begin starts on day 1.)
  let chosen: MapInfo | undefined = ((l) => l[firstChoice(l, current)])(sortedMaps(maps, { sizeFilter, sortBy }));
  const setup = new SetupOptions();
  const optionsFor = (m: MapInfo) => setup.for(m);
  const rnd = new RandomMapSetup();
  const random = rnd.o;

  // Left: the list (or the options / random map); right: the card. Clear of the page's corner buttons.
  // Upright (a tall screen): the list above the card instead of beside it.
  let top = 70;
  let L = { x: 0, y: 0, w: 0, h: 0 };
  let C = L;
  let leftW = 0;
  /** The layout for the screen now (again when the phone turns). */
  const measure = () => {
    ({ top, L, C } = menuRooms(page, back));
    leftW = L.w;
  };
  measure();
  const left = new Container();
  const card = new Container();
  page.addChild(left, card);

  let resolveIt: (v: ScenarioChoice | null) => void = () => {};
  let close = () => {};
  const done = (v: ScenarioChoice | null) => (close(), resolveIt(v));
  const begin = () => chosen && done(scenarioChoice(chosen, difficulty, setup.touched(chosen)));

  /** A panel's title: centred at its top, as the original's, clear of the rim's filigree corners. */
  const panelTitle = (text: Text) => {
    const t = bigText(text, "bigfont", YELLOW, 1.25, { w: leftW - 96 });
    t.position.set(L.x + Math.round((L.w - t.width) / 2), top + 10);
    return t;
  };

  // ---- the scenario list ------------------------------------------------------------------
  let listOffset = 0;
  let listScroller: { offset: () => number } | null = null;
  // The Advanced Options' and Random Map's panels stay scrolled where they were as a tap redraws them.
  const panelOffset: Record<string, number> = {};
  let panelScroller: { view: string; offset: () => number } | null = null;
  const keepScroll = <T extends { offset: () => number },>(s: T) => ((panelScroller = { view, offset: s.offset }), s);
  const drawList = async () => {
    if (listScroller) listOffset = listScroller.offset();
    listScroller = null;
    if (panelScroller) panelOffset[panelScroller.view] = view === panelScroller.view ? panelScroller.offset() : 0;
    panelScroller = null;
    left.removeChildren().forEach((c) => c.destroy({ children: true }));
    if (view === "options") return drawOptions();
    if (view === "random") return drawRandom();
    if (view === "templates") return drawTemplates();
    left.addChild(Object.assign(panelBack(L.w, L.h), { x: L.x, y: L.y }));
    // The original's size filters (S, M, L, XL, All), the chosen one pressed; Random map beside them.
    const filters = new Container();
    filters.position.set(20, top + 10);
    ["scsmbut", "scmdbut", "sclgbut", "scxlbut", "scalbut"].forEach((d, i) => {
      const size = SIZE_FILTERS[i];
      const b = new DefButton(`${d}.def`, i * 47 * K, 0, -1, size === sizeFilter ? [1, 1, 2, 3] : [0, 1, 2, 3]);
      b.scale.set(K);
      b.label = `button: ${["View all small maps", "View all medium maps", "View all large maps", "View all extra large maps", "View all maps"][i]}`;
      b.onClick = () => ((sizeFilter = size), (listScroller = null), (listOffset = 0), void drawList());
      filters.addChild(b);
    });
    const randomBtn = await gspButton(tr("Random Map"), () => ((view = "random"), void drawList()));
    randomBtn.scale.set(K);
    randomBtn.position.set(5 * 47 * K + 8, 0);
    filters.addChild(randomBtn);
    // (Inside the panel's rim.)
    if (filters.width > leftW - 32) filters.scale.set((leftW - 32) / filters.width);
    left.addChild(filters);
    // The rows: players, size, format, name, victory and loss, as the original's columns. A finger high (the page
    // shrinks on a small phone) and no more (the owner: tighter rows, more maps in sight); each piece in the row's middle.
    const rowH = Math.max(42, Math.ceil(36 / (screenSize.css * pageScale())));
    // The original's column headers over the columns: a tap sorts by that column, again the other way round.
    const iconsW = 2 * 36 + 8;
    const colW = leftW - 20 - 8;
    const nameW = colW - 136 - iconsW - 12;
    const header = new Container({ label: "list headers" });
    const headH = 30;
    const cols: [string, number, number, typeof sortBy][] = [["scbutt1", 0, 50, "players"], ["scbutt2", 52, 32, "size"], ["scbutcp", 86, 46, "format"], ["scbutt3", 136, nameW, "name"], ["scbutt4", colW - iconsW, 36, "victory"], ["scbutt5", colW - 36, 36, "loss"]];
    await Promise.all(
      cols.map(async ([d, x, w, by]) => {
        const b = new DefButton(`${d}.def`, 0, 0, -1, by === sortBy ? [1, 1, 2, 3] : [0, 1, 2, 3]);
        b.label = `button: sort by ${by}`;
        b.onClick = () => ((sortDown = sortBy === by ? !sortDown : false), (sortBy = by), (listScroller = null), (listOffset = 0), void drawList());
        await b.ready;
        if (b.destroyed) return;
        const k = Math.min(w / Math.max(1, b.width), headH / Math.max(1, b.height));
        b.scale.set(k);
        b.position.set(x + Math.round((w - b.width) / 2), Math.round((headH - b.height) / 2));
        header.addChild(b);
      }),
    );
    header.position.set(20, top + 10 + filters.height + 8);
    left.addChild(header);
    const listTop = top + 10 + filters.height + 8 + headH + 6;
    const area = { x: 20, y: listTop, w: leftW - 20, h: L.y + L.h - listTop - 12 };
    // The rows in the list's recessed box, as the original's grid (inside the panel's rim).
    left.addChild(Object.assign(panelBox(leftW - 16, area.h + 4), { x: L.x + 8, y: area.y - 2 }));
    const content = new Container();
    const shown = sortedMaps(maps, { sizeFilter, sortBy, down: sortDown });
    // The whole list's height from the start (the scroller measures it), its rows drawn as below.
    content.addChild(new Graphics().rect(0, 0, 1, shown.length * rowH).fill({ color: 0, alpha: 0.001 }));
    const rows = new Map<MapInfo, Container>();
    const makeRow = (m: MapInfo, i: number) => {
      const row = new Container();
      row.y = i * rowH;
      const on = m === chosen;
      // The chosen row says so by its yellow letters, as the original's list (no bar); the list's grid line under each.
      row.addChild(new Graphics().rect(0, 0, area.w - 8, rowH).fill({ color: 0, alpha: 0.001 }));
      row.addChild(Object.assign(rowLine(area.w - 8), { y: rowH - 2 }));
      const color = on ? YELLOW : WHITE;
      const mid = (c: Container, x: number) => Object.assign(c, { x, y: Math.round((rowH - 2 - c.height) / 2) });
      const humans = m.players.filter((p) => p.human).length;
      const total = m.players.filter((p) => p.human || p.computer).length;
      row.addChild(mid(bigText(fmt`${humans}/${total}`, "medfont", color, 1.25, { w: 44 }), 6));
      row.addChild(mid(bigText(said(SIZES[m.size]?.[0]) ?? said("C"), "medfont", color, 1.25, { w: 30 }), 56));
      // (Its format: SCSELC's, HotA's horn for a HotA map.)
      void formatIcon(m).then((t) => t && !row.destroyed && row.addChild(mid(Object.assign(new Sprite(t), { scale: { x: 1.25, y: 1.25 } }), 86)));
      // (A gap before the icons, nameW: a long name squeezed to it never touches them.)
      row.addChild(mid(bigText(m.title ?? (said(m.name) || said(m.file.replace(/\.h3m$/i, ""))), "bigfont", color, 1, { w: nameW }), 136));
      const v = frame(victIcons, m.victory < 0 ? 11 : m.victory);
      if (v) row.addChild(mid(Object.assign(new Sprite(v), { scale: { x: 1.15, y: 1.15 } }), area.w - 8 - iconsW));
      const l = frame(lossIcons, m.loss < 0 ? 3 : m.loss);
      if (l) row.addChild(mid(Object.assign(new Sprite(l), { scale: { x: 1.15, y: 1.15 } }), area.w - 8 - 36));
      row.label = `row: ${m.title ?? (m.name || m.file)}`;
      row.eventMode = "static";
      row.cursor = "pointer";
      row.on("pointertap", () => {
        if (scroller.moved()) return;
        // A tap on the chosen one begins it, as a double click does in the original.
        if (chosen === m) return begin();
        const before = chosen;
        chosen = m;
        // Only the two rows change (drawing the whole list again took a phone a third of a second).
        redraw(before);
        redraw(m);
        void drawCard();
      });
      return row;
    };
    const place = (m: MapInfo) => {
      const i = shown.indexOf(m);
      if (i < 0 || rows.has(m)) return;
      const row = makeRow(m, i);
      rows.set(m, row);
      content.addChild(row);
    };
    const redraw = (m: MapInfo | undefined) => {
      const old = m && rows.get(m);
      if (!m || !old || old.destroyed) return;
      rows.delete(m);
      place(m);
      old.destroy({ children: true });
    };
    // The rows in sight first (the list shows at once), the rest a few at a time after.
    const first = Math.max(0, Math.floor(-listOffset / rowH) - 1);
    const inSight = Math.ceil(area.h / rowH) + 2;
    for (const m of shown.slice(first, first + inSight)) place(m);
    const rest = shown.filter((m) => !rows.has(m));
    const more = () => {
      if (content.destroyed) return;
      for (const m of rest.splice(0, 12)) place(m);
      if (rest.length) setTimeout(more, 0);
    };
    setTimeout(more, 0);
    // Opened at the top (the advanced starts first); after that the list stays where the finger left it.
    const scroller = scrollList(content, area, listOffset);
    listScroller = scroller;
    left.addChild(scroller.view);
  };

  // ---- the panels (newGamePanels.ts) and the card (newGameCard.ts), drawn through the page ----------
  const drawOptions = () => drawOptionsPanel(ng);
  // The Random Map panel open, the card is the random map as now set (a player's note 2026-11-06 09:28: the options
  // seemed to do nothing while the card still showed the scenario picked before): each change makes its map anew at
  // the list's top, chosen, so Begin starts it, as the original's Begin on its Random Map tab does.
  let previewGen = 0;
  const previewRandom = async () => {
    const gen = ++previewGen;
    const info = await setupMapInfo(rnd);
    if (gen !== previewGen || view !== "random") return;
    putRandomMap(maps, info);
    chosen = info;
    void drawCard();
  };
  const drawRandom = () => (void previewRandom(), drawRandomPanel(ng));
  const drawTemplates = () => drawTemplatesPanel(ng);
  const drawCard = () => drawScenarioCard(ng);
  const ng: NewGamePage = {
    modals, maps, heroNames, left, card, setup, optionsFor, rnd, random, frame, panelTitle, keepScroll, panelOffset, drawList, drawCard, begin, done,
    art: { sizeIcons, victIcons, lossIcons, stars, vc, lc },
    get L() { return L; },
    get C() { return C; },
    get top() { return top; },
    get leftW() { return leftW; },
    get chosen() { return chosen; },
    set chosen(v) { chosen = v; },
    get view() { return view; },
    set view(v) { view = v; },
    get sizeFilter() { return sizeFilter; },
    set sizeFilter(v) { sizeFilter = v; },
    get difficulty() { return difficulty; },
    set difficulty(v) { difficulty = v; },
  };

  // The main menu's theme, as on the original's New Game screen (it carries on from the menu).
  playMusic("MAINMENU.MP3");
  await Promise.all([drawList(), drawCard()]);
  // The phone turned: laid out again, as it was.
  let first = true;
  const stopLayout = onLayout(() => {
    if (first || win.destroyed) return void (first = false);
    measure();
    void Promise.all([drawList(), drawCard()]);
  });
  return new Promise((resolve) => {
    resolveIt = (v) => (stopLayout(), resolve(v));
    close = modals.show(win, {
      x: () => -screenSize.ox,
      y: () => -screenSize.oy,
      own: true,
      onKey: (k) => {
        if (k === "Escape") done(null);
        else if (k === "Enter") begin();
        else return false;
        return true;
      },
    });
  });
}
