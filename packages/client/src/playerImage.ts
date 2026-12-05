// An interface picture in a player's colours (palette slots 224-255, as the original's coloured frames and windows):
// the PCX, the HD mod's BMP and the HotA mod's indexed PNG. Beside assets.ts and under every drawing file, so the
// windows' parts (ui/blocks/windowParts.ts) and the buttons (ui/kit.ts) both load through it.
import { playerPalette } from "@heroes/formats";
import { Texture } from "pixi.js";
import { fetchRes } from "./assets.ts";
import { remember } from "./net.ts";

let playersPal: Promise<Uint8Array> | null = null;
const imageCache = new Map<string, Promise<Texture>>();

/**
 * An 8-bit interface image with the player's colours (palette slots 224-255, like
 * the original's coloured frames), optionally with a transparent hole cut out.
 */
export function loadImagePlayer(name: string, player: number, hole?: { x: number; y: number; w: number; h: number }): Promise<Texture> {
  const key = `${name.toLowerCase()}#${player}#${hole ? Object.values(hole).join(",") : ""}`;
  let p = imageCache.get(key);
  if (!p) {
    playersPal ??= fetchRes("players.pal");
    p = Promise.all([fetchRes(name.toLowerCase()), playersPal]).then(([bytes, players]) => {
      if (name.toLowerCase().endsWith(".bmp")) return bmpPlayer(bytes, players, player);
      if (name.toLowerCase().endsWith(".png")) return pngPlayer(bytes, players, player);
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const size = view.getUint32(0, true);
      const width = view.getUint32(4, true);
      const height = view.getUint32(8, true);
      const n = width * height;
      const data = bytes.subarray(12);
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const img = new ImageData(width, height);
      if (size === n * 3) {
        for (let i = 0; i < n; i++) img.data.set([data[i * 3 + 2], data[i * 3 + 1], data[i * 3], 255], i * 4);
      } else {
        const raw = data.subarray(n, n + 768);
        const base = new Uint8Array(256 * 4);
        for (let i = 0; i < 256; i++) base.set([raw[i * 3], raw[i * 3 + 1], raw[i * 3 + 2], 255], i * 4);
        const pal = player >= 0 && player < 8 ? playerPalette(base, players, player) : base;
        for (let i = 0; i < n; i++) {
          const c = data[i] * 4;
          img.data.set([pal[c], pal[c + 1], pal[c + 2], 255], i * 4);
        }
      }
      if (hole) {
        for (let y = hole.y; y < hole.y + hole.h; y++) for (let x = hole.x; x < hole.x + hole.w; x++) img.data[(y * width + x) * 4 + 3] = 0;
      }
      canvas.getContext("2d")!.putImageData(img, 0, 0);
      return Texture.from(canvas);
    });
    remember(imageCache, key, p);
  }
  return p;
}

/** An indexed PNG (the HotA mod's halls, e.g. the Factory's) with the player's colours in its palette's slots 224-255. */
async function pngPlayer(bytes: Uint8Array, players: Uint8Array, player: number): Promise<Texture> {
  const out = bytes.slice();
  const v = new DataView(out.buffer);
  for (let at = 8; at + 12 <= out.length; ) {
    const n = v.getUint32(at);
    const type = String.fromCharCode(...out.subarray(at + 4, at + 8));
    if (type === "PLTE" && n === 768 && player >= 0 && player < 8) {
      const base = new Uint8Array(256 * 4);
      for (let i = 0; i < 256; i++) base.set([out[at + 8 + i * 3], out[at + 9 + i * 3], out[at + 10 + i * 3], 255], i * 4);
      const pal = playerPalette(base, players, player);
      for (let i = 0; i < 256; i++) out.set([pal[i * 4], pal[i * 4 + 1], pal[i * 4 + 2]], at + 8 + i * 3);
      v.setUint32(at + 8 + n, crc32(out.subarray(at + 4, at + 8 + n)));
    }
    at += 12 + n;
  }
  const bitmap = await createImageBitmap(new Blob([out], { type: "image/png" }));
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  return Texture.from(canvas);
}

let crcTable: Uint32Array | null = null;
function crc32(bytes: Uint8Array): number {
  crcTable ??= Uint32Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  let c = 0xffffffff;
  for (const b of bytes) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** An 8-bit BMP (e.g. HD mod's windows) with the player's colours in place of the palette's. */
function bmpPlayer(bytes: Uint8Array, players: Uint8Array, player: number): Texture {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const offset = v.getUint32(10, true);
  const header = v.getUint32(14, true);
  const width = v.getInt32(18, true);
  const rawH = v.getInt32(22, true);
  const height = Math.abs(rawH);
  const base = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) {
    const at = 14 + header + i * 4;
    base.set([bytes[at + 2], bytes[at + 1], bytes[at], 255], i * 4);
  }
  const pal = player >= 0 && player < 8 ? playerPalette(base, players, player) : base;
  const stride = (width + 3) & ~3;
  const img = new ImageData(width, height);
  for (let y = 0; y < height; y++) {
    const row = offset + (rawH > 0 ? height - 1 - y : y) * stride;
    for (let x = 0; x < width; x++) {
      const c = bytes[row + x] * 4;
      img.data.set([pal[c], pal[c + 1], pal[c + 2], 255], (y * width + x) * 4);
    }
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")!.putImageData(img, 0, 0);
  return Texture.from(canvas);
}
