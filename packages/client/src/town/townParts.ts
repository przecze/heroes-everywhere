// The town windows' shared pieces: the context they get, the faction's interface, the hall's building pictures,
// a building as it stands on the town screen, a resource row.
import { type AdventureAction, type AdventureState, type AdvObject, type ArmyRef, TOWNS, type World, dateLine, fortLevel } from "@heroes/core";
import { originalWords } from "../ui/gameText.ts";
import { Container, Sprite, Texture } from "pixi.js";
import { type FrameTexture, loadDef, loadImage, loadPng, textureCanvas } from "../assets.ts";
import { WHITE } from "../text.ts";
import { label } from "../ui/kit.ts";
import { loadImagePlayer } from "../playerImage.ts";
import { type Modals } from "../ui/modals.ts";
import type { StackRef } from "../ui/armyClicks.ts";
import { TOWN_UI } from "./townUi.ts";
import { townBackground, townDef, unpatched } from "./art.ts";
import { said } from "../i18n/index.ts";

export interface TownCtx {
  modals: Modals;
  player: number;
  /** The player at the screen when that isn't the town's owner (an ally's guest, or following an ally). */
  viewer?: number;
  state: () => AdventureState;
  world: () => World;
  town: () => AdvObject;
  send: (a: AdventureAction) => void;
  listen: (fn: () => void) => () => void;
  say: (text: string) => void;
  /** Shows another of the player's towns in this screen (the Castle Gate's destination). */
  goTo?: (townId: number) => void;
}

export const faction = (o: AdvObject) => TOWNS[o.subid]?.faction ?? "castle";

/**
 * The town panel's fort picture, Recruit all's button on every layout: ITMCL's Fort, Citadel or Castle. No Fort yet:
 * the Fort's picture with the town hall's red cross (TPTHCHK frame 1, "can't be built yet") in its corner, saying there
 * is none while Recruit all still works from it (2026-11-16: "add a symbol indicating you don't have a Fort, but
 * you can press here to recruit all"; the original's own frame 3 is a blank tile that says nothing).
 */
export async function fortPicture(built: readonly number[]): Promise<Container> {
  const c = new Container();
  const fort = fortLevel(built);
  const pic = (await loadDef("itmcl.def").catch(() => null))?.get(0)?.[Math.max(0, fort - 1)];
  if (pic) c.addChild(new Sprite(pic.texture));
  if (!fort) {
    const cross = (await loadDef("tpthchk.def").catch(() => null))?.get(0)?.[1];
    if (cross) c.addChild(Object.assign(new Sprite(cross.texture), { x: (pic?.texture.width ?? 38) - cross.texture.width - 1, y: (pic?.texture.height ?? 38) - cross.texture.height - 1 }));
  }
  return c;
}

export const ui = (o: AdvObject) => TOWN_UI[faction(o)] ?? TOWN_UI.castle;

/**
 * The hall's pictures of the town's buildings, by building id. VCMI numbers the frames by its own
 * building ids, where a level's second upgrade (the Cove's Gunpowder Warehouse) is 43 + its level.
 */
export async function buildingIcons(o: AdvObject): Promise<(id: number) => FrameTexture | undefined> {
  const info = TOWNS[o.subid];
  const icons = await townDef(ui(o).buildingsIcons.toLowerCase().replace(/\.def$/, "")).catch(() => null);
  // A HotA building in a classic town (the Conflux's Vault of Ashes) has no picture in the classic
  // hall's DEF: it gets its view on the town screen instead.
  const views = new Map<number, FrameTexture>();
  if (!/^hota\//i.test(ui(o).buildingsIcons))
    for (const [id, b] of Object.entries(info?.buildings ?? {})) if (/^hota\//i.test(b.def)) {
      const view = await townView(info.background, b).catch(() => null);
      if (view) views.set(Number(id), view);
    }
  return (id) => {
    const up2 = /^dwellingUp2Lvl(\d)$/.exec(info?.buildings[id]?.key ?? "");
    return views.get(id) ?? icons?.get(0)?.[up2 ? 43 + Number(up2[1]) : id];
  };
}

/** A hall-sized picture (150 x 70) of a building as it stands on the town screen, its scenery around it. */
async function townView(background: string, b: { def: string; x: number; y: number }): Promise<FrameTexture | null> {
  const [bg, def] = await Promise.all([townBackground(background), townDef(b.def)]);
  const f = def.get(0)?.[0];
  const canvasOf = textureCanvas;
  if (!f) return null;
  const W = 150;
  const H = 70;
  // The building's box with a margin, widened to the hall picture's shape.
  const pad = 12;
  let [x, y, w, h] = [b.x + f.x - pad, b.y + f.y - pad, f.texture.width + 2 * pad, f.texture.height + 2 * pad];
  if (w / h < W / H) (x -= (h * (W / H) - w) / 2), (w = h * (W / H));
  else (y -= (w * (H / W) - h) / 2), (h = w * (H / W));
  // Kept on the scenery.
  x = Math.max(0, Math.min(x, bg.width - w));
  y = Math.max(0, Math.min(y, bg.height - h));
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext("2d")!;
  const k = W / w;
  c.drawImage(canvasOf(bg), -x * k, -y * k, bg.width * k, bg.height * k);
  c.drawImage(canvasOf(f.texture), (b.x + f.x - x) * k, (b.y + f.y - y) * k, f.texture.width * k, f.texture.height * k);
  return { texture: Texture.from(canvas), x: 0, y: 0, fullWidth: W, fullHeight: H };
}

/** Loads a town image named in the faction config (.bmp names are .pcx in the archives; HotA ones are PNGs). */
export function townImage(name: string, player = -1, colorKey = false): Promise<Texture> {
  // The HotA towns name their guild picture without an extension ("hota/cove/town/mageguild") and
  // the base game's TPMAGE as "TPMAGE.png", which only the archives have (as a .pcx).
  if (!/\.[a-z]+$/i.test(name)) name += ".png";
  if (name.toLowerCase().endsWith(".png")) {
    const png = player >= 0 ? loadImagePlayer(name.toLowerCase(), player) : loadPng(name.toLowerCase(), colorKey);
    const base = unpatched(name) ?? (name.includes("/") ? null : name.slice(0, -4));
    return base ? png.catch(() => townImage(`${base}.pcx`, player)) : png;
  }
  const base = name.toLowerCase().replace(/\.(bmp|pcx)$/, "");
  return player >= 0 ? loadImagePlayer(`${base}.pcx`, player) : loadImage(`${base}.pcx`);
}

/**
 * The bottom bar of the full-screen town windows (hall, fort): KRESBAR in the player's colour over
 * the window's own bottom edge, amounts centred under the icons and the date on the right
 * (VCMI's CMinorResDataBar). The background's bar shows through otherwise, with its icons in
 * the player's colour and the amounts off their places.
 */
export async function resourceRow(win: Container, res: number[], player: number, day: number) {
  const bar = await loadImagePlayer("kresbar.pcx", Math.max(0, player)).catch(() => null);
  const h = bar?.height ?? 22;
  if (bar) win.addChild(Object.assign(new Sprite(bar), { x: 7, y: 575 }));
  res.forEach((r, i) => {
    const l = label(said(String(r)), "smalfont", WHITE, "center", 70);
    l.centreOn(7 + 50 + 76 * i, 575 + Math.floor(h / 2));
    win.addChild(l);
  });
  // GENRLTXT 62-64: the original's words for the date (as the adventure map's bar).
  const words = await originalWords("genrltxt", { Month: 62, Week: 63, Day: 64 });
  const date = label(said(dateLine(day, ": ", [words("Month"), words("Week"), words("Day")])), "smalfont", WHITE, "center", 240);
  date.centreOn(7 + 545 + Math.floor(((bar?.width ?? 785) - 545) / 2), 575 + Math.floor(h / 2));
  win.addChild(date);
}

/** The town's army places as the shared clicks number them: the garrison 0, the visiting hero 1. */
export function armyRef(r: StackRef): ArmyRef {
  return { who: r.who === 0 ? "garrison" : "hero", slot: r.slot };
}
