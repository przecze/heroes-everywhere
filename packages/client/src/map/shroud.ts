// The shroud over a map level and the map's frame: what goes on each tile and the 16 x 16-tile pictures of it.
// Which pictures are kept painted is the map view's business (MapView.keepGround, with the terrain's).
import { Container, Sprite, Texture } from "pixi.js";
import { TILE, drawFlipped, defCanvases, type FrameCanvas } from "./objectArt.ts";

/** Tiles per side of a ground picture (terrain and shroud alike). */
export const CHUNK = 16;

// The shroud's edge pieces by which neighbours are explored (VCMI's MapRenderer visBitmaps);
// ids past TSHRE's own frames are mirrored (left-right) copies of FOG_ROTATIONS.
const FOG_ROTATIONS = [22, 15, 2, 13, 12, 16, 28, 17, 20, 19, 7, 24, 26, 25, 30, 32, 27];
// prettier-ignore
const FOG_BITMAPS = [
  -1, 34, 4, 4, 22, 23, 4, 4, 36, 36, 38, 38, 47, 47, 38, 38, 3, 25, 12, 12, 3, 25, 12, 12, 9, 9, 6, 6, 9, 9, 6, 6,
  35, 39, 48, 48, 41, 43, 48, 48, 36, 36, 38, 38, 47, 47, 38, 38, 26, 49, 28, 28, 26, 49, 28, 28, 9, 9, 6, 6, 9, 9, 6, 6,
  0, 45, 29, 29, 24, 33, 29, 29, 37, 37, 7, 7, 50, 50, 7, 7, 13, 27, 44, 44, 13, 27, 44, 44, 8, 8, 10, 10, 8, 8, 10, 10,
  0, 45, 29, 29, 24, 33, 29, 29, 37, 37, 7, 7, 50, 50, 7, 7, 13, 27, 44, 44, 13, 27, 44, 44, 8, 8, 10, 10, 8, 8, 10, 10,
  15, 17, 30, 30, 16, 19, 30, 30, 46, 46, 40, 40, 32, 32, 40, 40, 2, 25, 12, 12, 2, 25, 12, 12, 9, 9, 6, 6, 9, 9, 6, 6,
  18, 42, 31, 31, 20, 21, 31, 31, 46, 46, 40, 40, 32, 32, 40, 40, 26, 49, 28, 28, 26, 49, 28, 28, 9, 9, 6, 6, 9, 9, 6, 6,
  0, 45, 29, 29, 24, 33, 29, 29, 37, 37, 7, 7, 50, 50, 7, 7, 13, 27, 44, 44, 13, 27, 44, 44, 8, 8, 10, 10, 8, 8, 10, 10,
  0, 45, 29, 29, 24, 33, 29, 29, 37, 37, 7, 7, 50, 50, 7, 7, 13, 27, 44, 44, 13, 27, 44, 44, 8, 8, 10, 10, 8, 8, 10, 10,
];

/** A 16 x 16-tile piece of the shroud: what goes on each tile (Shroud.cells), and its picture while near the screen. */
export interface FogChunk {
  cx: number;
  cy: number;
  canvas: HTMLCanvasElement | null;
  sprite: Sprite;
  /** What it should show, and what its picture shows ("" none). */
  sig: string;
  painted: string;
  cells: string[];
  covered: boolean;
  empty: boolean;
  /** When it was last on screen (MapView.keepGround's count). */
  seen: number;
}

/**
 * The shroud and the map's frame, painted into 16x16-tile canvases that are redrawn only when
 * they change: EDG outside the map, TSHRC over unexplored land, TSHRE edges where it meets explored
 * land (picked by VCMI's neighbour table; ids past TSHRE's own frames are mirrored copies).
 */
export class Shroud {
  readonly layer = new Container();
  readonly chunks = new Map<string, FogChunk>();
  private art: { full: FrameCanvas[]; edge: FrameCanvas[]; border: FrameCanvas[] } | null = null;

  /** Its pictures are loaded (nothing is worked out or painted before). */
  get ready() {
    return !!this.art;
  }

  async load() {
    this.art ??= await Promise.all([defCanvases("tshrc"), defCanvases("tshre"), defCanvases("edg")]).then(([full, edge, border]) => ({ full, edge, border }));
  }

  /** Is this chunk all unexplored (nobody sees the ground under it)? */
  covered(cx: number, cy: number) {
    return !!this.chunks.get(`${cx},${cy}`)?.covered;
  }

  /**
   * What every tile of a level (`n` tiles a side) shows, by the explored `bits` (none: all explored, only the map's
   * frame is drawn); the chunks whose tiles changed get a new `sig`, to be painted when the view wants them.
   */
  cells(n: number, level: number, bits: ArrayLike<number> | undefined) {
    if (!this.art) return;
    const { full } = this.art;
    const base = level * n * n;
    // Off the map counts as unexplored (else the shroud frays along the map's edge).
    const seen = (x: number, y: number) => x >= 0 && y >= 0 && x < n && y < n && (!bits || !!((bits[(base + y * n + x) >> 5] >>> ((base + y * n + x) & 31)) & 1));
    // What goes on a tile: "b<i>" border frame, "f<i>" full shroud, "e<i>" edge, "" nothing.
    const art = (x: number, y: number): string => {
      if (x < 0 || y < 0 || x >= n || y >= n) {
        if (x < -1 || x > n || y < -1 || y > n) return `b${(Math.abs(x) % 4) + 4 * (Math.abs(y) % 4)}`;
        if (x === -1 && y === -1) return "b16";
        if (x === n && y === -1) return "b17";
        if (x === n && y === n) return "b18";
        if (x === -1 && y === n) return "b19";
        if (y === -1) return `b${20 + (x % 4)}`;
        if (x === n) return `b${24 + (y % 4)}`;
        if (y === n) return `b${28 + (x % 4)}`;
        return `b${32 + (y % 4)}`;
      }
      if (seen(x, y)) return "";
      const d1 = seen(x, y + 1), d3 = seen(x - 1, y), d4 = seen(x + 1, y), d6 = seen(x, y - 1);
      const d0 = d1 || d3 || seen(x - 1, y + 1);
      const d2 = d1 || d4 || seen(x + 1, y + 1);
      const d5 = d3 || d6 || seen(x - 1, y - 1);
      const d7 = d4 || d6 || seen(x + 1, y - 1);
      const id = FOG_BITMAPS[+d0 | (+d1 << 1) | (+d2 << 2) | (+d3 << 3) | (+d4 << 4) | (+d5 << 5) | (+d6 << 6) | (+d7 << 7)];
      // A stable pseudo-random full-shroud frame per tile, as VCMI does.
      return id >= 0 ? `e${id}` : `f${(Math.floor(((x * 997) ^ (y * 1009)) / 101) >>> 0) % Math.max(1, full.length)}`;
    };
    const C = CHUNK;
    const lo = -1;
    const hi = Math.ceil(n / C);
    const live = new Set<string>();
    for (let cy = lo; cy <= hi; cy++)
      for (let cx = lo; cx <= hi; cx++) {
        const key = `${cx},${cy}`;
        live.add(key);
        const cells: string[] = [];
        for (let y = 0; y < C; y++) for (let x = 0; x < C; x++) cells.push(art(cx * C + x, cy * C + y));
        const sig = cells.join(",");
        let chunk = this.chunks.get(key);
        if (!chunk) {
          const sprite = new Sprite(Texture.EMPTY);
          sprite.position.set(cx * C * TILE, cy * C * TILE);
          sprite.visible = false;
          this.layer.addChild(sprite);
          chunk = { cx, cy, canvas: null, sprite, sig: "", painted: "", cells: [], covered: false, empty: true, seen: 0 };
          this.chunks.set(key, chunk);
        }
        if (chunk.sig === sig) continue;
        chunk.sig = sig;
        chunk.cells = cells;
        chunk.covered = cells.every((c) => c[0] === "f");
        chunk.empty = cells.every((c) => !c);
      }
    for (const [key, chunk] of this.chunks)
      if (!live.has(key)) {
        this.drop(chunk);
        chunk.sprite.destroy();
        this.chunks.delete(key);
      }
  }

  /** One shroud chunk painted as its cells say. */
  paint(chunk: FogChunk) {
    const { full, edge, border } = this.art!;
    const C = CHUNK;
    if (!chunk.canvas) {
      chunk.canvas = document.createElement("canvas");
      chunk.canvas.width = chunk.canvas.height = C * TILE;
      chunk.sprite.texture = Texture.from(chunk.canvas);
    }
    const ctx = chunk.canvas.getContext("2d")!;
    ctx.clearRect(0, 0, C * TILE, C * TILE);
    chunk.cells.forEach((c, k) => {
      if (!c) return;
      const px = (k % C) * TILE;
      const py = Math.floor(k / C) * TILE;
      const id = Number(c.slice(1));
      if (c[0] === "b") drawFlipped(ctx, border[id], px, py, false, false);
      else if (c[0] === "f") drawFlipped(ctx, full[id], px, py, false, false);
      else if (id < edge.length) drawFlipped(ctx, edge[id], px, py, false, false);
      // VCMI's "verticalFlip" mirrors across the vertical axis: left-right.
      else drawFlipped(ctx, edge[FOG_ROTATIONS[id - edge.length]], px, py, true, false);
    });
    chunk.sprite.texture.source.update();
    chunk.painted = chunk.sig;
  }

  /** A shroud chunk's picture let go (painted again when the screen comes near). */
  drop(chunk: FogChunk) {
    if (!chunk.sprite.destroyed) chunk.sprite.visible = false;
    if (!chunk.canvas) return;
    if (!chunk.sprite.destroyed) {
      const t = chunk.sprite.texture;
      chunk.sprite.texture = Texture.EMPTY;
      t.destroy(true);
    }
    chunk.canvas.width = chunk.canvas.height = 0;
    chunk.canvas = null;
    chunk.painted = "";
  }

  /** Every chunk and its picture gone (another map or level is shown). */
  clear() {
    for (const c of this.chunks.values()) this.drop(c);
    for (const c of this.layer.removeChildren()) c.destroy();
    this.chunks.clear();
  }
}
