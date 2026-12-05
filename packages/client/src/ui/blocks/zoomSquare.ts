// The + and − of a zoomable view on a touch screen (2026-10-27: "smaller squares, golden plus minus"): the map's
// rail (map/hud/rail.ts) and the upright Puzzle Map (ui/advOptions.ts) draw them alike. Beyond HotA: EXTRAS zoomButtons.
import { GLYPH } from "./palette.ts";
import { Container, Graphics, Rectangle } from "pixi.js";
import { GOLD as GOLD_TRIM } from "./menuBlocks.ts";

/** A gold + (`inward`) or − on a dark square `s` across, taking a finger's square `finger` round it. */
export function zoomSquare(inward: boolean, s: number, finger: number): Container {
  const gold = GLYPH;
  const b = new Container();
  const g = new Graphics();
  g.roundRect(0, 0, s, s, 4).fill({ color: 0x1a0f06, alpha: 0.9 }).stroke({ color: 0x000000, width: 3, alpha: 0.6 }).roundRect(0, 0, s, s, 4).stroke({ color: GOLD_TRIM, width: 2 });
  const l = Math.round(s * 0.5);
  const t = Math.max(4, Math.round(l / 5));
  g.rect(Math.round((s - l) / 2), Math.round((s - t) / 2), l, t).fill(gold);
  if (inward) g.rect(Math.round((s - t) / 2), Math.round((s - l) / 2), t, l).fill(gold);
  b.addChild(g);
  b.eventMode = "static";
  b.cursor = "pointer";
  b.label = `button: ${inward ? "zoom in" : "zoom out"}`;
  b.hitArea = new Rectangle(Math.min(0, (s - finger) / 2), Math.min(0, (s - finger) / 2), Math.max(s, finger), Math.max(s, finger));
  return b;
}
