// The adventure map's object art for the map view (map/view.ts): terrain, river and road sheets, DEF frames as canvases
// (with the palette's cycling colours), the animated objects' clock, objects, monsters and boats placed on their tiles.
import { AIRSHIP, visitOffset } from "@heroes/core";
import { decodeDef, indexedToRgba } from "@heroes/formats";
import { Container, Rectangle, type Renderer, Sprite, type Texture } from "pixi.js";
import { type DefTextures, fetchRes, loadDef, loadFrameCanvases } from "../assets.ts";

/** A map tile's size in pixels. */
export const TILE = 32;

// Indexed by the map's terrain / river / road ids.
export const TERRAIN_DEFS = ["dirttl", "sandtl", "grastl", "snowtl", "swmptl", "rougtl", "subbtl", "lavatl", "watrtl", "rocktl", "hota/highlands/tiles", "hota/wasteland/tiles"];
export const RIVER_DEFS = ["", "clrrvr", "icyrvr", "mudrvr", "lavrvr"];
export const ROAD_DEFS = ["", "dirtrd", "gravrd", "cobbrd"];

export type FrameCanvas = { canvas: HTMLCanvasElement; x: number; y: number; pixels?: Uint8Array; width?: number };

/**
 * Water, lava and three of the rivers flow by palette cycling, as in the original (VCMI's
 * terrains.json / rivers.json paletteAnimation): every 180 ms tick each run of palette entries
 * moves one place. Indexed by the map's terrain id (lava 7, water 8) and river id + 16.
 * Water's second run stops at 254: the original's 14 would cycle the unused black entry 255 in.
 */
export const PALETTE_CYCLES: Record<number, [number, number][]> = {
  7: [[246, 9]],
  8: [[229, 12], [242, 13]],
  17: [[183, 12], [195, 6]],
  19: [[228, 12], [183, 6], [240, 6]],
  20: [[240, 9]],
};
export const defPalettes = new Map<string, Uint8Array>();

const canvasCache = new Map<string, Promise<FrameCanvas[]>>();

/** Group-0 frames of a DEF as canvases, for compositing terrain chunks. */
export function defCanvases(name: string): Promise<FrameCanvas[]> {
  let p = canvasCache.get(name);
  if (!p) {
    // (HotA's own terrains, named by path, are only in the mod: no .def to ask for first.)
    p = (name.includes("/") ? Promise.reject(new Error("mod")) : fetchRes(`${name}.def`))
      .catch(async () => {
        // HotA terrains come as JSON + PNG frames.
        const groups = await loadFrameCanvases(name);
        return (groups.get(0) ?? []).map((canvas) => ({ canvas, x: 0, y: 0 }));
      })
      .then((bytes) => {
        if (!(bytes instanceof Uint8Array)) return bytes;
        const def = decodeDef(bytes);
        defPalettes.set(name, def.palette);
        return (def.groups.get(0) ?? []).map((f) => {
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, f.width);
          canvas.height = Math.max(1, f.height);
          if (f.width && f.height) {
            const rgba = indexedToRgba(f.pixels, def.palette);
            canvas.getContext("2d")!.putImageData(new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, f.width, f.height), 0, 0);
          }
          return { canvas, x: f.x, y: f.y, pixels: f.pixels, width: f.width };
        });
      })
      .catch(() => []);
    canvasCache.set(name, p);
  }
  return p;
}

export function drawFlipped(ctx: CanvasRenderingContext2D, f: FrameCanvas | undefined, px: number, py: number, flipX: boolean, flipY: boolean) {
  if (!f) return;
  ctx.save();
  ctx.translate(px + (flipX ? TILE : 0), py + (flipY ? TILE : 0));
  ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
  ctx.drawImage(f.canvas, f.x, f.y);
  ctx.restore();
}

/** Map objects that animate (windmills, campfires, flags...): all step through their frames together. */
const animated = new Set<{ sprite: Sprite; frames: Frames; x: number; y: number }>();
export const FRAME_MS = 180;
export let animClock = 0;

/** Advances every animated map object; frames are trimmed, so each one has its own offset. */
export function tickMapAnimations(ms: number) {
  animClock += ms;
  const step = Math.floor(animClock / FRAME_MS);
  for (const a of animated) {
    if (a.sprite.destroyed) {
      animated.delete(a);
      continue;
    }
    // (Off screen: culled, nothing to draw; it takes up the clock's frame when it comes back.)
    if (!a.sprite.visible) continue;
    const f = a.frames[step % a.frames.length];
    if (a.sprite.texture === f.texture) continue;
    a.sprite.texture = f.texture;
    a.sprite.position.set(a.x - f.fullWidth + f.x, a.y - f.fullHeight + f.y);
  }
}

type Frames = NonNullable<ReturnType<DefTextures["get"]>>;
let renderer: Renderer | undefined;
/** The renderer that draws the animated objects' frames on one shared box (map/view.ts sets it). */
export const useRenderer = (r: Renderer) => (renderer = r);
const evened = new WeakMap<Frames, Frames>();

/**
 * An animation's frames redrawn on one box, the smallest that holds them all. Trimmed, each frame had its own offset,
 * and at a zoom between whole steps the corners of each frame's picture round to the screen's pixels differently: the
 * still parts (the Hut of the Magi's walls) bobbed a pixel up and down as the smoke moved (2026-11-07
 * 14:19 and 14:20: gone when zoomed out to 1:1).
 */
function evenFrames(all: Frames): Frames {
  if (!renderer || all.length < 2) return all;
  let out = evened.get(all);
  if (out) return out;
  const w = (t: Texture) => t.frame.width;
  const h = (t: Texture) => t.frame.height;
  const x0 = Math.min(...all.map((f) => f.x));
  const y0 = Math.min(...all.map((f) => f.y));
  const x1 = Math.max(...all.map((f) => f.x + w(f.texture)));
  const y1 = Math.max(...all.map((f) => f.y + h(f.texture)));
  if (all.every((f) => f.x === x0 && f.y === y0 && w(f.texture) === x1 - x0 && h(f.texture) === y1 - y0)) out = all;
  else {
    const box = new Rectangle(0, 0, x1 - x0, y1 - y0);
    out = all.map((f) => {
      const holder = new Container();
      holder.addChild(Object.assign(new Sprite(f.texture), { x: f.x - x0, y: f.y - y0 }));
      const texture = renderer!.generateTexture({ target: holder, frame: box, resolution: 1 });
      holder.destroy({ children: true });
      return { ...f, texture, x: x0, y: y0 };
    });
  }
  evened.set(all, out);
  return out;
}

/** Places a DEF with its bottom-right tile at (x, y), animated when it has more than one frame. */
export function placeObject(frames: DefTextures, x: number, y: number): Sprite | null {
  const all = evenFrames(frames.get(0) ?? []);
  const f = all[0];
  if (!f) return null;
  const s = new Sprite(f.texture);
  s.position.set((x + 1) * TILE - f.fullWidth + f.x, (y + 1) * TILE - f.fullHeight + f.y);
  s.cullable = true;
  if (all.length > 1) animated.add({ sprite: s, frames: all, x: (x + 1) * TILE, y: (y + 1) * TILE });
  return s;
}

/**
 * A monster stands on its visitable tile. HotA's maps place many with the template that visits one tile left of the
 * anchor (mask 191) and draw them from HotA's own 96-wide pictures, the creature one tile further left; HotA.lod can't be
 * read by name, so the original 64-wide picture is drawn instead and must move left with the tile, or the creature
 * shows a tile right of where it is fought and tapped (2026-11-02). A 96-wide picture (the HotA mod's) is right as it is.
 */
export function monsterShift(o: { type: number; visit: number[] }, frames: DefTextures): number {
  if (o.type !== 54) return 0;
  const f = frames.get(0)?.[0];
  const dx = visitOffset(o.visit)?.[0] ?? 0;
  return f && dx < 0 && f.fullWidth <= 64 ? dx : 0;
}

/** Hero sprite groups: 0-4 standing and 5-9 walking, for up..down; left-facing ones are mirrored. */
export const HERO_GROUP = [0, 1, 2, 3, 4, 3, 2, 1];

/**
 * An empty boat facing the way its hero left it (VCMI draws boats from the boat type's own
 * AB0x_ sheet by direction; the map's AVXBOAT pictures are its right-facing frame).
 */
export function placeBoat(frames: DefTextures, dir: number, x: number, y: number): Sprite | null {
  const f = frames.get(HERO_GROUP[dir] ?? 2)?.[0];
  if (!f) return null;
  const s = new Sprite(f.texture);
  const left = (x + 1) * TILE - f.fullWidth;
  if (dir >= 5) s.scale.x = -1;
  s.position.set(left + (dir >= 5 ? f.fullWidth - f.x : f.x), (y + 1) * TILE - f.fullHeight + f.y);
  s.cullable = true;
  return s;
}

/** A boat type's sheet by direction (AB0x_; HotA's airship's from the mod; the Bulwark's longboat is AB07_006 there). */
export const boatSheet = (boatType: number) => loadDef(boatType === AIRSHIP ? "airship/aair00.def" : boatType === 6 ? "ab07_006.def" : `ab0${boatType + 1}_.def`);
/** Its flags in a player's colour (the letters run Red..Pink). HotA's own boats (Cove, neutral, Conflux, Bulwark) fly the first boat's flags (the mod's boats.json). */
export function boatFlags(boatType: number, owner: number) {
  const colour = "lgrdbpwk"[owner] ?? "l";
  return loadDef(boatType === AIRSHIP ? `airship/aairf00${colour}.def` : `abf0${boatType <= 2 ? boatType + 1 : 1}${colour}.def`);
}
