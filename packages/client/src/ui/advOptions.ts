// The original Adventure Options window (ADVOPTS) and the puzzle map (PUZZLE).
import { ColorMatrixFilter, Container, Graphics, Rectangle, Sprite, type Texture, Ticker } from "pixi.js";
import { playSound } from "../audio.ts";
import { loadDef, loadImage, loadPng } from "../assets.ts";
import { HOTA_ARROWS } from "../map/heroSprite.ts";
import { WHITE, YELLOW } from "../text.ts";
import { resolveText } from "./gameText.ts";
import { DefButton, goldBorder, label } from "./kit.ts";
import { loadImagePlayer } from "../playerImage.ts";
import { type Modals } from "./modals.ts";
import { PUZZLES } from "../map/puzzles.ts";
import { oneHand, phoneSized, screenSize, toGame } from "./screen.ts";
import { onPinch } from "../touch.ts";
import { extra } from "../settings.ts";
import { holdTip } from "./holdTip.ts";
import { zoomSquare } from "./blocks/zoomSquare.ts";
import { tr, type Text, said } from "../i18n/index.ts";
import { SHEET_IN, SPLIT, fitSheet, sheetFoot } from "./blocks/phoneWindow.ts";
import { FRAME_PAD as P } from "./blocks/phoneFrames.ts";
import { openPage } from "./mobilePage.ts";

export type AdvOption = "world" | "puzzle" | "dig" | "info" | "replay";

/** Five icon buttons with their labels on the left of ADVOPTS, OK at the bottom right. */
export async function advOptionsWindow(modals: Modals, player: number): Promise<AdvOption | null> {
  const win = new Container();
  win.addChild(new Sprite(await loadImagePlayer("advopts.pcx", player)));
  const items: [AdvOption, string][] = [["world", "advview.def"], ["puzzle", "advpuz.def"], ["dig", "advdig.def"], ["info", "advinfo.def"], ["replay", "advturn.def"]];
  return new Promise((resolve) => {
    let close = () => {};
    const done = (v: AdvOption | null) => (close(), resolve(v));
    // Beside ADVOPTS' five boxes (their tops at 24 + 58 i; VCMI's CAdventureOptions: 24, 23 / 81 / 139...).
    items.forEach(([key, def], i) => {
      const b = new DefButton(def, 24, 23 + i * 58, player);
      b.onClick = () => done(key);
      win.addChild(b);
    });
    // In the picture's gold frame (203..266 x 313..344).
    const ok = new DefButton("iok6432.def", 203, 313);
    ok.onClick = () => done(null);
    win.addChild(ok);
    close = modals.show(win, {
      onKey: (k) => {
        if (k === "Escape" || k === "Enter") done(null);
        else if (k === "v") done("world");
        else if (k === "p") done("puzzle");
        else if (k === "d") done("dig");
        else if (k === "i") done("info");
        return true;
      },
    });
  });
}

export interface PuzzleOptions {
  faction: string;
  /** Share of the obelisks visited, 0..1. */
  ratio: number;
  /** The land and scenery around the Grail on the Grail's own level, over `frame` (map pixels): MapView.landPicture. */
  picture: (frame: Rectangle) => Promise<Texture[]>;
  /** Grail tile. */
  grail: { x: number; y: number };
  /** The map's size in tiles: the picture stays on the map, the X moving off the middle near an edge (the wiki's Obelisk). */
  mapSize?: number;
  /** The treasury and the date for the bottom bar. */
  resources?: number[];
  date?: string;
}

/**
 * The Puzzle Map on an upright phone (2026-10-27 22:26: "a scaled down desktop dialog rather than a sane vertical
 * layout"): one of phoneWindow's sheets, its name in the rim, the picture across it, OK at the foot (the logo and the
 * resource bar are the desktop screen's; the map's own strip shows the resources).
 */
async function puzzleSheet(modals: Modals, pic: Container, W: number, H: number, title: Text): Promise<void> {
  const ok = new DefButton("iok6432.def", 0, 0);
  await ok.ready;
  let stopPinch = () => {};
  const shell = await openPage(modals, { bare: true, title, onClose: () => stopPinch(), keys: (k) => (k === "Enter" ? (shell.close(), true) : k === "+" || k === "=" ? (zoomBy(1.5), true) : k === "-" ? (zoomBy(1 / 1.5), true) : false) });
  const root = new Container();
  root.label = "window: puzzle map";
  const k = SHEET_IN / W;
  // The picture in a frame of its own: two fingers (and + / −) zoom it up to 4x, a finger drags it about (the owner's note
  // 2026-11-04 21:48); at 1x it fills the frame as before.
  const frame = new Container();
  frame.label = "picture frame: puzzle map";
  frame.position.set(P, P);
  const VW = W * k;
  const VH = H * k;
  const inner = new Container();
  inner.addChild(Object.assign(pic, { x: -7, y: -7 }));
  inner.scale.set(k);
  frame.addChild(inner);
  frame.mask = frame.addChild(new Graphics().rect(0, 0, VW, VH).fill(0xffffff));
  frame.eventMode = "static";
  frame.hitArea = new Rectangle(0, 0, VW, VH);
  root.addChild(frame);
  const MAX = 4;
  const clamp = () => {
    const s = inner.scale.x;
    inner.x = Math.min(0, Math.max(VW - W * s, inner.x));
    inner.y = Math.min(0, Math.max(VH - H * s, inner.y));
  };
  /** Zoom by `ratio` about the frame's point `at` (its middle by default): that point stays put. */
  const zoomAt = (ratio: number, at = { x: VW / 2, y: VH / 2 }) => {
    if (frame.destroyed) return;
    const s0 = inner.scale.x;
    const s1 = Math.max(k, Math.min(k * MAX, s0 * ratio));
    inner.position.set(at.x - ((at.x - inner.x) * s1) / s0, at.y - ((at.y - inner.y) * s1) / s0);
    inner.scale.set(s1);
    clamp();
  };
  const zoomBy = (ratio: number) => zoomAt(ratio);
  stopPinch = onPinch(
    (ratio, cx, cy) => zoomAt(ratio, frame.toLocal(toGame(cx, cy))),
    undefined,
    () => !frame.destroyed && !!frame.parent,
  );
  // One finger drags the zoomed picture.
  let from: { x: number; y: number } | null = null;
  frame.on("pointerdown", (e) => (from = frame.toLocal(e.global)));
  frame.on("globalpointermove", (e) => {
    if (!from) return;
    const p = frame.toLocal(e.global);
    inner.position.set(inner.x + p.x - from.x, inner.y + p.y - from.y);
    from = p;
    clamp();
  });
  const up = () => (from = null);
  frame.on("pointerup", up);
  frame.on("pointerupoutside", up);
  ok.onClick = () => shell.close();
  const foot: Container[] = [];
  if (extra("zoomButtons")) {
    const zs = 30;
    const finger = Math.ceil(46 / (screenSize.css * 1.6));
    const zi = zoomSquare(true, zs, finger);
    const zo = zoomSquare(false, zs, finger);
    zi.on("pointertap", () => zoomBy(1.5));
    zo.on("pointertap", () => zoomBy(1 / 1.5));
    holdTip(zi, () => tr("Zoom in: the puzzle bigger (two fingers pinch too)."));
    holdTip(zo, () => tr("Zoom out: the whole puzzle again."));
    const pair = new Container();
    zo.x = zs + 12;
    pair.addChild(zi, zo);
    foot.push(pair);
  }
  const end = sheetFoot(root, [...foot, ok], P + Math.round(VH) + SPLIT);
  fitSheet(root, end + P, { middle: true });
  shell.setContent(root);
  return shell.show();
}

/** The puzzle map: the terrain around the Grail under the faction's pieces; obelisks take pieces away. */
export async function puzzleWindow(modals: Modals, player: number, o: PuzzleOptions): Promise<void> {
  // As it opens, the obelisk's sound (VCMI's CPuzzleWindow); the button, the P key and the world view all come here.
  void playSound("OBELISK");
  const win = new Container();
  // The picture (the map under the pieces) on a layer of its own: upright it is the window (puzzleSheet).
  const pic = new Container();
  pic.label = "picture: puzzle map";
  const upright = phoneSized() && screenSize.portrait;
  if (!upright) win.addChild(new Sprite(await loadImagePlayer("puzzle.pcx", player)));
  win.addChild(pic);
  // A picture of the map, centred on the Grail, filling PUZZLE.PCX's hole (7..600 x 7..552; the
  // pieces tile 592 x 544 of it from 8, 8, so a pixel of the map shows round them).
  const W = 594;
  const H = 546;
  // The view isn't centred on the Grail: its marker "can appear in any of 25 tiles of the central 5x5 square", and the
  // picture stays on the map near an edge (heroes.thelazy.net Obelisk). The shift is the Grail's own (the same each
  // time the puzzle opens), not drawn anew.
  const shift = (a: number, b: number) => (((a * 7 + b * 13) % 5) + 5) % 5 - 2;
  const [cx, cy] = [o.grail.x + shift(o.grail.x, o.grail.y), o.grail.y + shift(o.grail.y, o.grail.x)];
  const side = (o.mapSize ?? 0) * 32;
  const keep = (v: number, room: number) => (side > room ? Math.max(0, Math.min(v, side - room)) : v);
  const frame = new Rectangle(keep(cx * 32 + 16 - W / 2, W), keep(cy * 32 + 16 - H / 2, H), W, H);
  pic.addChild(new Graphics().rect(7, 7, W, H).fill(0x000000));
  // The whole map shows, not only what the adventure view had on screen, and neither fog nor any object one
  // visits: the original's puzzle map is "a colorless piece of adventure map without any objects on it (roads ...)"
  // (heroes.thelazy.net Obelisk; HotA keeps the magical terrains), on the Grail's level.
  const grey = new ColorMatrixFilter();
  grey.desaturate();
  const land = new Container();
  land.filters = [grey];
  pic.addChild(land);
  for (const tex of await o.picture(frame)) land.addChild(Object.assign(new Sprite(tex), { x: 7, y: 7 }));
  // The Grail's marker: the route's end cross (ADAG, HotA's own arrows where the files have them: "the grail marker
  // changed its appearance and was shifted one pixel left"), grey with the map, as the wiki's pictures of both.
  const cross = (await loadDef(HOTA_ARROWS).catch(() => loadDef("adag.def")).catch(() => null))?.get(0)?.[0];
  if (cross) land.addChild(Object.assign(new Sprite(cross.texture), { x: 7 + o.grail.x * 32 + cross.x - frame.x, y: 7 + o.grail.y * 32 + cross.y - frame.y }));
  // The pieces: those the obelisks uncovered (index up to 48 x the share visited, VCMI's whenUncovered
  // <= PUZZLE_MAP_PIECES * ratio) dissolve as the window opens, the rest stay.
  const puzzle = PUZZLES[o.faction] ?? PUZZLES.castle;
  const fading: Sprite[] = [];
  await Promise.all(
    puzzle.pieces.map(async (p, i) => {
      const name = `${puzzle.prefix}${String(i).padStart(2, "0")}`;
      // (HotA's own towns' pieces are the mod's PNGs, which keep the original's cyan for see-through: keyed out, as
      // the PCX pieces' is. A player's note 2026-11-06 11:12: a Bulwark puzzle drawn with cyan round every piece.)
      const tex = await (name.includes("/") ? loadPng(`${name.toLowerCase()}.png`, true) : loadImage(`${name.toLowerCase()}.pcx`)).catch(() => null);
      if (!tex) return;
      const piece = pic.addChild(Object.assign(new Sprite(tex), { x: p.x + 1, y: p.y }));
      if (p.index <= 48 * o.ratio) fading.push(piece);
    }),
  );
  // (VCMI's CPuzzleWindow: 2 of 255 alpha a frame, about two seconds.)
  if (fading.length) {
    const fade = (t: Ticker) => {
      const a = win.destroyed ? 0 : Math.max(0, fading[0].alpha - (2 / 255) * t.deltaTime);
      if (!win.destroyed) for (const f of fading) f.alpha = a;
      if (a <= 0) Ticker.shared.remove(fade);
    };
    Ticker.shared.add(fade);
  }
  if (upright) return puzzleSheet(modals, pic, W, H, (await resolveText({ file: "genrltxt", id: 463 })) ?? tr("Puzzle Map"));
  const logo = await loadImage("puzzlogo.pcx").catch(() => null);
  if (logo) win.addChild(Object.assign(new Sprite(logo), { x: 607, y: 3 }));
  // "Puzzle Map" under the logo (VCMI's CPuzzleWindow: GENRLTXT 463, big font, yellow, centred on 700, 95).
  win.addChild(label((await resolveText({ file: "genrltxt", id: 463 })) ?? tr("Puzzle Map"), "bigfont", YELLOW).centreOn(700, 95));
  // The resource bar along the bottom, as VCMI's CPuzzleWindow (ARESBAR at 3,575; amounts 85 apart from 32).
  if (o.resources) {
    const bar = await loadImagePlayer("aresbar.pcx", player).catch(() => null);
    if (bar) win.addChild(Object.assign(new Sprite(bar), { x: 3, y: 575 }));
    // Phones: the bigger font, filling the bar's height (the small one can't be read there).
    const phone = phoneSized();
    const amount = (text: Text, x: number, room: number) => {
      const l = label(text, phone ? "medfont" : "smalfont", WHITE);
      if (phone) {
        // (Upright the screen is 800 across a phone's width: bigger, to the bar's full height.)
        l.scale.set(screenSize.portrait ? 26 / l.height : Math.min(1.25, 21 / l.height));
        if (l.width > room) l.scale.x = room / (l.width / l.scale.x);
      }
      l.position.set(x, phone ? Math.min(575 + Math.round((24 - l.height) / 2), 600 - l.height) : 575 + 4);
      win.addChild(l);
    };
    o.resources.forEach((n, i) => amount(said(String(n)), 3 + 32 + 85 * i, 50));
    if (o.date) amount(said(o.date), 3 + 619, 172);
  }
  return new Promise((resolve) => {
    let close = () => {};
    const ok = goldBorder(new DefButton("iok6432.def", 670, 538));
    ok.onClick = () => (close(), resolve());
    // One-handed: the big Close beside the window (kit.ts, on the thumb's side) does what it does.
    if (oneHand()) (ok as DefButton & { handMirror?: boolean }).handMirror = true;
    win.addChild(ok);
    // (The whole game screen as the original; one-handed placed by the window list instead, away from the thumb with its OK at it.)
    close = modals.show(win, { ...(oneHand() ? {} : { x: 0, y: 0 }), onKey: (k) => (k === "Escape" || k === "Enter" ? (close(), resolve(), true) : true) });
  });
}
