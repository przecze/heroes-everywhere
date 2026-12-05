// The University's strips by standing (blocks/standing.ts), for both its drawings: one place loads the pictures and
// makes the sprite, so a window can't pick a colour of its own.
import { ColorMatrixFilter, Sprite, type Texture } from "pixi.js";
import { loadImage } from "../../assets.ts";
import { UNIVERSITY_STRIP, type Standing } from "./standing.ts";

export interface UniversityStrips {
  /** A new strip for this standing (null without the game's pictures). */
  make(st: Standing): Sprite | null;
  /** A strip's size (0 without the pictures). */
  width: number;
  height: number;
}

export async function universityStrips(): Promise<UniversityStrips> {
  const files = [...new Set(Object.values(UNIVERSITY_STRIP).map((s) => s.file))];
  const loaded = new Map<string, Texture | null>(await Promise.all(files.map(async (f) => [f, await loadImage(f).catch(() => null)] as const)));
  const any = [...loaded.values()].find((t) => t);
  return {
    width: any?.width ?? 0,
    height: any?.height ?? 0,
    make(st) {
      const { file, grey } = UNIVERSITY_STRIP[st];
      const t = loaded.get(file);
      if (!t) return null;
      const sp = new Sprite(t);
      if (grey) {
        const f = new ColorMatrixFilter();
        f.desaturate();
        sp.filters = [f];
      }
      return sp;
    },
  };
}
