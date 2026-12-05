// The phone windows' frames: the windows' rim round leather or the owner's colour. Under both the pages
// (ui/mobilePage.ts) and the fits that place a window on one (phoneWindow.ts).
import { Container, TilingSprite } from "pixi.js";
import { loadImage } from "../../assets.ts";
import { windowFrame } from "../kit.ts";
import { advOrnate } from "./advFrame.ts";
import { TOWNSCRN, tiledPart, windowRim } from "./windowParts.ts";
import { block } from "./block.ts";

/** The ornate frame's own scale on a phone (thinner than the desktop's) and the room it takes round a part. */
export const FRAME_K = 0.6;
export const FRAME_PAD = 20;

/** The phone windows' and pages' frame over `fw` x `fh` (its outside): the windows' rim, the minimap's ornament only without the picture. */
export async function phoneFrame(fw: number, fh: number, player: number): Promise<Container> {
  return (await windowRim(fw, fh, player)) ?? (await advOrnate(fw, fh, player, FRAME_K));
}

/**
 * A small phone window of its own (the battle's hero popup): the windows' leather (DIBOXBCK) in that rim, as the
 * pages are; the desktop's dialog frame without the pictures.
 */
export async function leatherWindow(w: number, h: number, player: number): Promise<Container> {
  const [leather, rim] = await Promise.all([loadImage("diboxbck.pcx").catch(() => null), windowRim(w, h, player)]);
  if (!leather || !rim) return windowFrame(w, h, player);
  const c = new Container();
  c.addChild(new TilingSprite({ texture: leather, width: w, height: h }), rim);
  return block(c, "leatherWindow");
}

/**
 * A phone screen's panel as the desktop's town panel (TOWNSCRN): the owner's colour inside the windows' rim with its
 * knots, for a screen of panels whose places (slots, boxes) are leather, as the desktop's are.
 */
export async function colourWindow(w: number, h: number, player: number): Promise<Container> {
  const [ground, rim] = await Promise.all([tiledPart(TOWNSCRN, "colour", player, w, h), windowRim(w, h, player)]);
  if (!ground || !rim) return leatherWindow(w, h, player);
  const c = new Container();
  c.addChild(ground, rim);
  return block(c, "colourWindow");
}
