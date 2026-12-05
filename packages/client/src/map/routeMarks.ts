// What is drawn over the map for a moment: the planned route's arrows and its end label, a battle's mark in the
// replay of the others' turns, where a portal leads.
import { Container, Graphics, Sprite, type Texture } from "pixi.js";
import { PICKED } from "../ui/blocks/palette.ts";
import { TILE } from "./objectArt.ts";
import { HOTA_ARROWS } from "./heroSprite.ts";
import { label } from "../ui/kit.ts";
import { WHITE, YELLOW } from "../text.ts";
import { loadDef } from "../assets.ts";
import { screenSize } from "../ui/screen.ts";
import { playSound } from "../audio.ts";
import { NONE, type Text } from "../i18n/index.ts";

// ADAG.DEF frame by [direction we came from][direction we leave to], each as dx+1 + 3*(dy+1)
// with "came from" measured back towards the previous tile (table from VCMI's MapRenderer).
const ARROWS = [
  [16, 17, 18, 7, 0, 19, 6, 5, 12],
  [8, 9, 18, 7, 0, 19, 6, 13, 20],
  [8, 1, 10, 7, 0, 19, 14, 21, 20],
  [24, 17, 18, 15, 0, 11, 6, 5, 4],
  [0, 0, 0, 0, 0, 0, 0, 0, 0],
  [8, 1, 2, 15, 0, 11, 22, 21, 20],
  [24, 17, 10, 23, 0, 3, 14, 5, 4],
  [24, 9, 2, 23, 0, 3, 22, 13, 4],
  [16, 1, 2, 23, 0, 3, 22, 21, 12],
];

/** What the route needs of the map view: the level on show and how far the map is zoomed. */
export interface RouteHost {
  level(): number;
  zoom(): number;
}

/** The planned route: its arrows, the cross at its end and the label under it. */
export class RouteMarks {
  readonly layer = new Container();
  /** The level the route on show was drawn on. */
  level = 0;
  private readonly host: RouteHost;
  private gen = 0;
  /** The route's tiles (hero first) and what's drawn on each, for the walk to eat up. */
  private tiles: { x: number; y: number; drawn: Container[] }[] = [];
  /** The route's end label on a touch screen, and the tile under it (kept the same size on screen as the map zooms). */
  private endLabel: { box: Container; x: number; y: number } | null = null;

  constructor(host: RouteHost) {
    this.host = host;
  }

  /**
   * Planned route with the original ADAG arrows: each tile's arrow follows the
   * way in and the way out, the goal gets a cross; frames 25+ are the red
   * "not today" variants; HotA's own arrows (the HotA Crew's, in the mod's data patch) add a darker
   * red at 50+, the later days alternating red and dark red so each day's stretch shows (`days`:
   * each tile's day, 0 today). `tiles[0]` is the hero. The step at `fight` (into a monster's guard zone: a
   * battle) and the rest of the way (the monster's cross) are red whatever the day (EXTRAS guardedRoute): green
   * after a red step read as a mistake (2026-10-26); the sword is the mouse cursor's alone.
   */
  async show(tiles: { x: number; y: number }[], today: number, endLabel?: Text, fight = -1, days?: number[], endCursor = -1) {
    const gen = ++this.gen;
    const arrows = await loadDef(HOTA_ARROWS).catch(() => loadDef("adag.def"));
    // (What the mouse pointer would have turned into at the route's end, for a touch screen: the crossed swords of a
    // battle, the boat of boarding, the anchor of landing (walk.ts planTo; The owner 2026-11-14 22:25, "anchor symbols
    // like the sword symbol we show now").)
    const swords = endCursor >= 0 && screenSize.touch ? ((await loadDef("cradvntr.def").catch(() => null))?.get(0)?.[endCursor] ?? null) : null;
    const frames = arrows.get(0) ?? [];
    if (gen !== this.gen) return;
    this.level = this.host.level();
    this.layer.visible = true;
    this.layer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.tiles = tiles.map((t) => ({ x: t.x, y: t.y, drawn: [] }));
    tiles.forEach((t, i) => {
      if (i === 0) return;
      const from = tiles[i - 1];
      const to = tiles[i + 1];
      let index = 0;
      if (to) {
        const enter = t.x - from.x + 1 + 3 * (t.y - from.y + 1);
        const leave = to.x - t.x + 1 + 3 * (to.y - t.y + 1);
        index = ARROWS[enter]?.[leave] ?? 0;
      }
      const day = days?.[i] ?? (i > today ? 1 : 0);
      const f = frames[index + (fight >= 0 && i >= fight ? 25 : day === 0 && i <= today ? 0 : frames.length >= 75 && day > 0 && day % 2 === 0 ? 50 : 25)];
      if (!f) return;
      const sp = new Sprite(f.texture);
      sp.position.set(t.x * TILE + f.x, t.y * TILE + f.y);
      this.layer.addChild(sp);
      this.tiles[i].drawn.push(sp);
      if (i === tiles.length - 1 && (endLabel || swords)) {
        const l = screenSize.touch ? this.touchLabel(endLabel ?? NONE, i <= today, t, swords?.texture) : label(endLabel!, "tiny", i <= today ? WHITE : YELLOW, "center", TILE);
        if (!screenSize.touch) l.position.set(t.x * TILE, t.y * TILE + TILE - 12);
        this.layer.addChild(l);
        this.tiles[i].drawn.push(l);
      }
    });
  }

  /**
   * On a touch screen the tiny font under the cross was a few pixels high: there the label is the
   * HUD's medium font at 1.5x whatever the zoom, on a dark plate, just under the cross.
   */
  private touchLabel(text: Text, today: boolean, t: { x: number; y: number }, swords?: Texture): Container {
    const box = new Container();
    box.label = swords ? "route end label: with what the click does" : "route end label";
    const l = label(text, "medfont", today ? WHITE : YELLOW);
    // A battle at the end: the attack cursor's crossed swords before the number, as tall as the text (no pointer to
    // turn into swords on a touch screen; The owner 2026-11-02 12:17, EXTRAS routeFightSword).
    const sh = Math.max(16, Math.ceil(l.height));
    const sw = swords ? new Sprite(swords) : null;
    if (sw) sw.scale.set(sh / Math.max(1, swords!.height));
    const gap = sw && text ? 3 : 0;
    const inner = (sw ? Math.ceil(sw.width) + gap : 0) + Math.ceil(l.width);
    const w = inner + 8;
    const h = Math.max(Math.ceil(l.height), sw ? sh : 0) + 2;
    box.addChild(new Graphics().roundRect(-w / 2, 0, w, h, 4).fill({ color: 0x000000, alpha: 0.6 }));
    if (sw) {
      sw.position.set(-Math.round(inner / 2), 1);
      box.addChild(sw);
    }
    l.position.set(-Math.round(inner / 2) + (sw ? Math.ceil(sw.width) + gap : 0), 1 + Math.round((h - 2 - l.height) / 2));
    box.addChild(l);
    this.endLabel = { box, x: t.x, y: t.y };
    this.fit();
    return box;
  }

  /** The end label kept its size on screen (after the map zoomed or moved). */
  fit() {
    const p = this.endLabel;
    if (!p || p.box.destroyed) return void (this.endLabel = null);
    const k = 1.5 / (this.host.zoom() || 1);
    p.box.scale.set(k);
    p.box.position.set((p.x + 0.5) * TILE, (p.y + 1) * TILE - 6);
  }

  /** The hero walking the route reached (x, y): the arrows up to there go, as in the original. */
  pass(x: number, y: number) {
    const at = this.tiles.findIndex((t) => t.x === x && t.y === y);
    if (at < 0) return;
    for (const t of this.tiles.splice(0, at + 1)) for (const d of t.drawn) d.destroy({ children: true });
  }
}

/**
 * A battle fought on a tile, as a picture: a flash and the crossed swords (the adventure cursor's) swelling and
 * shaking over the tile, green rim for a battle our side won, red for one it lost. Used by the replay of the others'
 * turns. Drawn in `root` just under `above` (the shroud).
 */
export async function battleMark(root: Container, above: Container, x: number, y: number, won: boolean, ms = 1500) {
  const tex = (await loadDef("cradvntr.def").catch(() => null))?.get(0)?.[5];
  const mark = new Container();
  const cx = (x + 0.5) * TILE;
  const cy = (y + 0.5) * TILE;
  const ring = new Graphics();
  mark.addChild(ring);
  const sword = tex ? new Sprite(tex) : null;
  if (sword) (sword.anchor.set(0.5), mark.addChild(sword));
  mark.position.set(cx, cy);
  root.addChildAt(mark, root.getChildIndex(above));
  void playSound("BATTLE");
  const start = performance.now();
  await new Promise<void>((done) => {
    const step = () => {
      const t = Math.min(1, (performance.now() - start) / ms);
      const pulse = 1 + 0.25 * Math.sin(t * Math.PI * 7);
      ring.clear().circle(0, 0, TILE * (0.5 + 2.2 * t)).stroke({ width: 3, color: won ? 0x66ff66 : 0xff5544, alpha: 1 - t });
      if (sword) (sword.scale.set(3.6 * pulse), (sword.rotation = 0.12 * Math.sin(t * Math.PI * 11)), (sword.alpha = t > 0.8 ? (1 - t) / 0.2 : 1));
      if (t < 1) requestAnimationFrame(step);
      else done();
    };
    step();
  });
  mark.destroy({ children: true });
}

/**
 * Where a portal leads (EXTRAS portalLinks): from its entrance, a line to each exit or entrance found on this level,
 * a ring round each pulsing, the next exit in turn gold with an arrow over it. Until the returned function clears it.
 * Drawn in `root` just over `under` (the shroud).
 */
export function portalLinks(root: Container, under: Container, from: { x: number; y: number }, to: { x: number; y: number; next?: boolean; back?: boolean }[]): () => void {
  const layer = new Container();
  const lines = new Graphics();
  const rings = new Graphics();
  layer.addChild(lines, rings);
  root.addChildAt(layer, root.getChildIndex(under) + 1);
  const c = (p: { x: number; y: number }) => ({ x: (p.x + 0.5) * TILE, y: (p.y + 0.5) * TILE });
  const a = c(from);
  const start = performance.now();
  let alive = true;
  const step = () => {
    if (!alive) return;
    const t = (performance.now() - start) / 1000;
    // The lines draw out from the portal over a fifth of a second, then the rings breathe.
    const grow = Math.min(1, t / 0.2);
    lines.clear();
    rings.clear();
    for (const p of to) {
      const b = c(p);
      const colour = p.next ? PICKED : p.back ? 0x9fd0ff : 0xffffff;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      // Dashes marching from the portal to the exit (from the entrance to the exit when it leads here).
      const dash = 14, gap = 10, phase = ((t * 40) % (dash + gap)) * (p.back ? -1 : 1);
      for (let d = phase - (dash + gap); d < len * grow; d += dash + gap) {
        const s0 = Math.max(0, d), s1 = Math.min(len * grow, d + dash);
        if (s1 <= s0) continue;
        lines.moveTo(a.x + ((b.x - a.x) * s0) / len, a.y + ((b.y - a.y) * s0) / len).lineTo(a.x + ((b.x - a.x) * s1) / len, a.y + ((b.y - a.y) * s1) / len);
      }
      lines.stroke({ width: p.next ? 5 : 3, color: colour, alpha: 0.85 });
      if (grow < 1) continue;
      const pulse = 0.5 + 0.5 * Math.sin(t * 5);
      rings.circle(b.x, b.y, TILE * (0.9 + 0.25 * pulse)).stroke({ width: p.next ? 5 : 3, color: colour, alpha: 0.6 + 0.4 * pulse });
      if (p.next) rings.poly([b.x - 12, b.y - TILE * 1.6 - 10 * pulse, b.x + 12, b.y - TILE * 1.6 - 10 * pulse, b.x, b.y - TILE * 1.1 - 10 * pulse]).fill({ color: colour });
    }
    rings.circle(a.x, a.y, TILE * 0.9).stroke({ width: 3, color: PICKED, alpha: 0.9 });
    requestAnimationFrame(step);
  };
  step();
  return () => {
    alive = false;
    layer.destroy({ children: true });
  };
}
