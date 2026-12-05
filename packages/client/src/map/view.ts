import type { AdventureState, Hero } from "@heroes/core";
import { TILE, tickMapAnimations, useRenderer, placeObject, placeBoat, monsterShift, drawFlipped, defPalettes, defCanvases, boatSheet, animClock, TERRAIN_DEFS, ROAD_DEFS, RIVER_DEFS, PALETTE_CYCLES, type FrameCanvas, FRAME_MS } from "./objectArt.ts";
import { HeroSprite } from "./heroSprite.ts";
import { CHUNK, Shroud } from "./shroud.ts";
import { RouteMarks, battleMark, portalLinks } from "./routeMarks.ts";
import { TargetPicker } from "./targetPicker.ts";
import { isGroundPatch, isRandomPlaceholder, maskTiles } from "@heroes/core";
import { reportError } from "../feedback/errors.ts";
import { type H3Map, type MapTile } from "@heroes/formats";
import { type Application, BufferImageSource, Container, type Rectangle, Sprite, Texture } from "pixi.js";
import { loadDef, loadDefFlagged, loadFlagOnly } from "../assets.ts";
import { steadyTick } from "../ui/frameRate.ts";
import { drawOrder } from "./drawOrder.ts";
import { townLook } from "./townLook.ts";
import { extra } from "../settings.ts";
import { type Text } from "../i18n/index.ts";


export { TILE };
/** Opening a map on a spot: the objects this many tiles around it are drawn before it shows (a screen and more). */
const NEAR = 28;
/** Ground pictures (terrain, shroud) kept beyond those needed soon, of each kind (MapView.keepGround). */
const KEEP_GROUND = 24;

/** Renders one level of a map: terrain chunks, scenery, live objects, heroes and the planned path. */
export class MapView {
  readonly root = new Container();
  private readonly terrain = new Container();
  private readonly scenery = new Container();
  /** The planned route (routeMarks.ts) and, over it, the shroud (shroud.ts). */
  private readonly route = new RouteMarks({ level: () => this.level, zoom: () => this.root.scale.x });
  private readonly shroud = new Shroud();
  /** A spell's target picker (targetPicker.ts), over the shroud: a Dimension Door may land on unexplored ground. */
  readonly aim = new TargetPicker();
  /** Whose exploration to show; -1 shows everything (map preview, spectating). */
  viewer = -1;
  /** With the shroud off (viewer -1): only the objects on this player's explored tiles (expert View Earth's terrain); -1 all. */
  objectsOf = -1;
  readonly heroSprites = new Map<number, HeroSprite>();
  private level = 0;
  /** Called once a level is on screen (show): the page's minimap and level button follow it. */
  onLevel: ((level: number) => void) | null = null;
  map: H3Map | null = null;
  private replaced = new Set<number>();

  /** `still`: a view drawn once for a picture (landPicture's other level), without the map's animations. */
  constructor(app: Application, still = false) {
    this.app = app;
    useRenderer(app.renderer);
    this.root.addChild(this.terrain, this.scenery, this.route.layer, this.shroud.layer, this.aim.layer);
    this.scenery.sortableChildren = true;
    if (still) return;
    steadyTick(app, (t) => {
      for (const h of this.heroSprites.values()) h.tick(t.deltaMS);
      tickMapAnimations(t.deltaMS);
      this.animateTerrain(Math.floor(animClock / FRAME_MS));
    });
  }

  /**
   * The puzzle map's picture of one level within `frame` (map pixels): the land and its fixed scenery as the original's
   * (heroes.thelazy.net Obelisk: "a piece of adventure map without any objects on it (roads ...)"; VCMI's
   * MapRendererPuzzleMapContext: no visitable objects, no roads or rivers; HotA keeps the magical terrains, which are
   * scenery). Always drawn by a still view of its own, never photographed from this one: the live view's owners' flags
   * (EXTRAS flagsOnTop) and objects stood in it (2026-11-18 11:47, "odd red arrows" on the puzzle).
   * The level is the Grail's, not the one on screen (2026-11-02).
   */
  async landPicture(level: number, frame: Rectangle): Promise<Texture[]> {
    if (!this.map) return [];
    const other = new MapView(this.app, true);
    other.puzzle = true;
    other.map = this.map;
    other.level = Math.max(0, Math.min(level, this.levels - 1));
    // The map's objects the game replaced (the towns, mines, monsters...) are live ones: left out.
    other.replaced = new Set(this.lastState?.replaced ?? []);
    try {
      await Promise.all([other.buildTerrain(), other.buildScenery()]);
      return other.photograph(frame, new Set());
    } finally {
      other.dispose();
    }
  }
  /** A still view for the puzzle map: no roads, rivers or visitable objects. */
  private puzzle = false;

  /** The terrain and scenery layers rendered into textures over `frame`, without `leaveOut`, put back as they were. */
  private photograph(frame: Rectangle, leaveOut: Set<Container>): Texture[] {
    // (The chunks the picture covers drawn, even far off screen; the next scroll lets them go again.)
    const S = CHUNK * TILE;
    this.drawChunks((c) => c.cx * S < frame.right && (c.cx + 1) * S > frame.x && c.cy * S < frame.bottom && (c.cy + 1) * S > frame.y, () => true);
    const terrainShown = this.terrainChunks.map((c) => c.sprite.visible);
    for (const c of this.terrainChunks) c.sprite.visible = !!c.canvas;
    try {
      return this.photographLayers(frame, leaveOut);
    } finally {
      this.terrainChunks.forEach((c, i) => (c.sprite.visible = terrainShown[i]));
    }
  }

  private photographLayers(frame: Rectangle, leaveOut: Set<Container>): Texture[] {
    return [this.terrain, this.scenery].map((layer) => {
      const saved = { x: layer.x, y: layer.y, scale: layer.scale.x };
      const shown = layer.children.map((c) => c.visible);
      layer.children.forEach((c) => (c.visible = !leaveOut.has(c)));
      layer.position.set(0, 0);
      layer.scale.set(1);
      const tex = this.app.renderer.generateTexture({ target: layer, frame });
      layer.position.set(saved.x, saved.y);
      layer.scale.set(saved.scale);
      layer.children.forEach((c, i) => (c.visible = shown[i]));
      return tex;
    });
  }

  /** A still view's pictures let go (the objects' DEF frames are shared and stay). */
  private dispose() {
    if (this.idlePainting) clearTimeout(this.idlePainting);
    for (const c of this.terrainChunks) this.dropChunk(c);
    this.shroud.clear();
    for (const c of this.scenery.removeChildren()) c.destroy();
    for (const c of this.terrain.removeChildren()) c.destroy();
    this.terrainChunks = [];
    this.root.destroy();
  }

  /** The part of the map on screen (tiles), for culling. */
  private shown: { x: number; y: number; w: number; h: number } | null = null;

  /**
   * Hides what lies off screen: a big map holds thousands of object sprites (Barren Lands: 12,000),
   * and drawing them all made every frame, and the opponents' turns, crawl. Run on every camera
   * move and after each update (which adds sprites).
   */
  cull(view: { x: number; y: number; w: number; h: number }) {
    this.shown = view;
    this.recull();
    this.route.fit();
  }

  private recull() {
    const v = this.shown;
    if (!v) return;
    // (A sprite's position is its picture's top left; objects reach up to 8 tiles wide and 6 tall, plus a margin.)
    const left = (v.x - 9) * TILE;
    const top = (v.y - 7) * TILE;
    const right = (v.x + v.w + 2) * TILE;
    const bottom = (v.y + v.h + 2) * TILE;
    // (Heroes stay: few, and one walking in from off screen must show on its way.)
    for (const c of this.scenery.children) if (!(c instanceof HeroSprite)) c.visible = c.x < right && c.x > left && c.y < bottom && c.y > top;
    this.keepGround();
  }

  get levels() {
    return this.map?.levels ?? 1;
  }

  get currentLevel() {
    return this.level;
  }

  tile(x: number, y: number, z = this.level): MapTile | undefined {
    const m = this.map;
    if (!m || x < 0 || y < 0 || x >= m.size || y >= m.size) return undefined;
    return m.tiles[(z * m.size + y) * m.size + x];
  }

  /**
   * Map preview, or a game when `state` is given (its objects replace the map's interactive ones).
   * With `focus` (the tile the view opens on), what's around it is drawn first and `show` resolves
   * then; the rest of the level's objects come in just after (a big map took seconds more).
   */
  async show(map: H3Map, level = 0, state?: AdventureState, focus?: { x: number; y: number }) {
    // An update still drawing would keep placing the sprites this clears away.
    await this.updating;
    const gen = ++this.showGen;
    this.near = focus ? (x: number, y: number) => Math.abs(x - focus.x) <= NEAR && Math.abs(y - focus.y) <= NEAR : null;
    this.map = map;
    this.level = level;
    // A planned route belongs to the level it was drawn on (it stayed over the underground: the owner's note 2026-11-06).
    this.route.layer.visible = level === this.route.level;
    this.aim.layer.visible = level === this.aim.level;
    this.replaced = new Set(state?.replaced ?? []);
    for (const c of this.scenery.removeChildren()) c.destroy();
    // The terrain's and shroud's pictures are their own (the objects' are shared DEF frames).
    for (const c of this.terrainChunks) this.dropChunk(c);
    for (const c of this.terrain.removeChildren()) c.destroy();
    this.shroud.clear();
    this.heroSprites.clear();
    this.terrainChunks = [];
    this.terrainStep = -1;
    const near = this.near;
    await Promise.all([this.buildTerrain(), this.buildScenery(near ?? undefined)]);
    if (state) await this.update(state);
    // Whoever shows the level (a teleport's selectHero, a town picked in the list, the level button, a replay) gets the
    // minimap and the level button along (2026-11-22: out of a Subterranean Gate the minimap stayed underground).
    if (gen === this.showGen) this.onLevel?.(level);
    if (!near) return;
    // The rest (the far scenery, and the far objects with the latest state) when drawRest() says
    // the screen is up, or in a few seconds.
    this.near = null;
    let started = false;
    this.rest = () => {
      if (started) return;
      started = true;
      this.rest = null;
      void (async () => {
        await this.buildScenery((x, y) => !near(x, y), gen);
        if (gen !== this.showGen) return;
        this.reorder();
        if (this.lastState) await this.update(this.lastState);
      })().catch(() => {});
    };
    setTimeout(() => this.drawRest(), 5000);
  }
  private rest: (() => void) | null = null;
  /** The opened map is on screen: the rest of its level's objects now. */
  drawRest() {
    this.rest?.();
  }
  /** Bumped by each show(): scenery still loading for an earlier one is dropped. */
  private showGen = 0;
  /** While the view opens on a spot: which tiles count as near it (only those are drawn yet). */
  private near: ((x: number, y: number) => boolean) | null = null;
  private lastState: AdventureState | null = null;

  private async buildTerrain() {
    const m = this.map!;
    const z = this.level;
    // Load every terrain/river/road sheet this level uses.
    const used = new Set<string>();
    for (let i = z * m.size * m.size; i < (z + 1) * m.size * m.size; i++) {
      const t = m.tiles[i];
      used.add(TERRAIN_DEFS[t.terrain] ?? "");
      used.add(RIVER_DEFS[t.river] ?? "");
      used.add(ROAD_DEFS[t.road] ?? "");
    }
    used.delete("");
    const sheets = new Map<string, FrameCanvas[]>();
    await Promise.all([...used].map(async (n) => sheets.set(n, await defCanvases(n))));

    // Every chunk has its place; its picture is drawn only while it is on screen or near it (drawChunks).
    this.sheets = sheets;
    const chunks = Math.ceil(m.size / CHUNK);
    for (let cy = 0; cy < chunks; cy++) {
      for (let cx = 0; cx < chunks; cx++) {
        let animated = false;
        for (let ty = 0; ty < CHUNK && !animated; ty++)
          for (let tx = 0; tx < CHUNK && !animated; tx++) {
            const t = this.tile(cx * CHUNK + tx, cy * CHUNK + ty);
            animated = !!t && (!!PALETTE_CYCLES[t.terrain] || (!!t.river && !!PALETTE_CYCLES[16 + t.river]));
          }
        const sprite = new Sprite(Texture.EMPTY);
        sprite.position.set(cx * CHUNK * TILE, cy * CHUNK * TILE);
        sprite.visible = false;
        this.terrain.addChild(sprite);
        this.terrainChunks.push({ cx, cy, canvas: null, sprite, seen: 0, animated, anim: null, used: 0 });
      }
    }
    // What the screen shows; a view not placed yet: around the spot it opens on (the camera's first move culls),
    // or all of it (a still view drawn for a picture).
    const near = this.near;
    if (this.shown) this.recull();
    else if (near) this.drawChunks((c) => near((c.cx + 0.5) * CHUNK, (c.cy + 0.5) * CHUNK) || [0, 1].some((dx) => [0, 1].some((dy) => near((c.cx + dx) * CHUNK, (c.cy + dy) * CHUNK))), () => true);
    else this.drawChunks(() => true);
  }

  /**
   * The chunks `wanted` says are needed drawn, the others (far off screen) let go: a big map's whole level was
   * kept drawn, 512 x 512 pixels a chunk twice over (the canvas and the GPU's copy), 80 to 160 of them on an XL map,
   * on a phone that also has to hold a battle (2026-11-02). Drawing one again is a few milliseconds.
   */
  private drawChunks(wanted: (c: { cx: number; cy: number }) => boolean, keep: (c: { cx: number; cy: number }) => boolean = wanted) {
    for (const c of this.terrainChunks) {
      if (c.sprite.destroyed) continue;
      if (!c.canvas && wanted(c)) {
        this.paintTerrain(c);
      } else if (c.canvas && !keep(c)) this.dropChunk(c);
    }
  }

  /** A chunk's picture painted and handed to the GPU's texture. */
  private paintTerrain(c: (typeof this.terrainChunks)[number]) {
    c.canvas = this.paintChunk(c.cx, c.cy);
    c.sprite.texture = Texture.from(c.canvas);
  }

  /** A chunk's picture let go (its canvas emptied too: the page keeps 2D canvases' pixels in its own memory). */
  private dropChunk(c: (typeof this.terrainChunks)[number]) {
    this.stillTerrain(c);
    if (!c.canvas) return;
    if (!c.sprite.destroyed) {
      const t = c.sprite.texture;
      c.sprite.texture = Texture.EMPTY;
      t.destroy(true);
    }
    c.canvas.width = c.canvas.height = 0;
    c.canvas = null;
  }

  /** One 16 x 16-tile chunk of the level's ground: terrain, rivers, roads. */
  private paintChunk(cx: number, cy: number): HTMLCanvasElement {
    const sheets = this.sheets;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = CHUNK * TILE;
    const ctx = canvas.getContext("2d")!;
    // Three passes so later layers aren't painted over by the next row's terrain.
    // Roads sit half a tile lower than their tile, so the row above the chunk spills in too.
    for (const layer of this.puzzle ? (["terrain"] as const) : (["terrain", "river", "road"] as const)) {
      for (let ty = layer === "road" ? -1 : 0; ty < CHUNK; ty++) {
        for (let tx = 0; tx < CHUNK; tx++) {
          const t = this.tile(cx * CHUNK + tx, cy * CHUNK + ty);
          if (!t) continue;
          const px = tx * TILE;
          const py = ty * TILE;
          if (layer === "terrain") drawFlipped(ctx, sheets.get(TERRAIN_DEFS[t.terrain])?.[t.view], px, py, !!(t.flags & 1), !!(t.flags & 2));
          else if (layer === "river" && t.river) drawFlipped(ctx, sheets.get(RIVER_DEFS[t.river])?.[t.riverDir], px, py, !!(t.flags & 4), !!(t.flags & 8));
          else if (layer === "road" && t.road) drawFlipped(ctx, sheets.get(ROAD_DEFS[t.road])?.[t.roadDir], px, py + TILE / 2, !!(t.flags & 16), !!(t.flags & 32));
        }
      }
    }
    return canvas;
  }

  private app: Application;
  private sheets = new Map<string, FrameCanvas[]>();
  /** The terrain's 16x16-tile pictures; the flowing ones (water, lava, rivers) keep their cycling pixels while seen. */
  private terrainChunks: {
    cx: number;
    cy: number;
    /** Its picture, while it is drawn (null: far off screen, let go). */
    canvas: HTMLCanvasElement | null;
    sprite: Sprite;
    /** When it was last on screen (keepGround's count). */
    seen: number;
    animated: boolean;
    /** `cycling`: each cycling pixel as its offset | (kind << 8 | palette index) << 18. */
    anim: { texture: Texture; px: Uint32Array; cycling: Uint32Array } | null;
    used: number;
  }[] = [];
  private terrainStep = -1;

  /** Each run of a cycling palette moved `step` places, as packed RGBA by (kind << 8 | index). */
  private cycleLut(step: number) {
    const lut = new Uint32Array(21 * 256);
    for (const [k, runs] of Object.entries(PALETTE_CYCLES)) {
      const kind = Number(k);
      const pal = defPalettes.get(kind >= 16 ? RIVER_DEFS[kind - 16] : TERRAIN_DEFS[kind]);
      if (!pal) continue;
      for (const [start, n] of runs)
        for (let i = 0; i < n; i++) {
          const o = (start + ((i + step) % n)) * 4;
          lut[(kind << 8) | (start + i)] = (pal[o] | (pal[o + 1] << 8) | (pal[o + 2] << 16) | (255 << 24)) >>> 0;
        }
    }
    return lut;
  }

  /** Which pixels of a chunk show a cycling palette entry: drawn as buildTerrain draws, later layers covering earlier ones. */
  private cyclingPixels(cx: number, cy: number) {
    const S = CHUNK * TILE;
    const keys = new Uint16Array(S * S);
    const cycles = new Map<number, Uint8Array>();
    for (const [k, runs] of Object.entries(PALETTE_CYCLES)) {
      const on = new Uint8Array(256);
      for (const [start, n] of runs) on.fill(1, start, start + n);
      cycles.set(Number(k), on);
    }
    const put = (f: FrameCanvas | undefined, px: number, py: number, flipX: boolean, flipY: boolean, kind: number) => {
      if (!f?.pixels || !f.width) return;
      const w = f.width;
      const h = f.pixels.length / w;
      const on = cycles.get(kind);
      for (let v = 0; v < h; v++) {
        const Y = flipY ? py + TILE - 1 - (f.y + v) : py + f.y + v;
        if (Y < 0 || Y >= S) continue;
        for (let u = 0; u < w; u++) {
          const idx = f.pixels[v * w + u];
          if (!idx) continue;
          const X = flipX ? px + TILE - 1 - (f.x + u) : px + f.x + u;
          if (X < 0 || X >= S) continue;
          keys[Y * S + X] = on?.[idx] ? (kind << 8) | idx : 0;
        }
      }
    };
    for (const layer of ["terrain", "river", "road"] as const)
      for (let ty = layer === "road" ? -1 : 0; ty < CHUNK; ty++)
        for (let tx = 0; tx < CHUNK; tx++) {
          const t = this.tile(cx * CHUNK + tx, cy * CHUNK + ty);
          if (!t) continue;
          const px = tx * TILE;
          const py = ty * TILE;
          if (layer === "terrain") put(this.sheets.get(TERRAIN_DEFS[t.terrain])?.[t.view], px, py, !!(t.flags & 1), !!(t.flags & 2), t.terrain);
          else if (layer === "river" && t.river) put(this.sheets.get(RIVER_DEFS[t.river])?.[t.riverDir], px, py, !!(t.flags & 4), !!(t.flags & 8), 16 + t.river);
          else if (layer === "road" && t.road) put(this.sheets.get(ROAD_DEFS[t.road])?.[t.roadDir], px, py + TILE / 2, !!(t.flags & 16), !!(t.flags & 32), -1);
        }
    let n = 0;
    for (let i = 0; i < keys.length; i++) if (keys[i]) n++;
    const cycling = new Uint32Array(n);
    for (let i = 0, j = 0; i < keys.length; i++) if (keys[i]) cycling[j++] = (i | (keys[i] << 18)) >>> 0;
    return cycling;
  }

  /** One terrain animation tick: the flowing chunks on screen get the palette's next step. */
  private animateTerrain(step: number) {
    if (step === this.terrainStep || !this.map) return;
    this.terrainStep = step;
    for (let c: Container | null = this.root; c; c = c.parent) if (!c.visible) return;
    const flowing = this.terrainChunks.filter((c) => c.animated && c.canvas && !c.sprite.destroyed);
    if (!flowing.length) return;
    const a = this.root.toLocal({ x: 0, y: 0 });
    const b = this.root.toLocal({ x: this.app.screen.width, y: this.app.screen.height });
    const S = CHUNK * TILE;
    let lut: Uint32Array | null = null;
    for (const c of flowing) {
      const x0 = c.cx * S;
      const y0 = c.cy * S;
      if (x0 >= Math.max(a.x, b.x) || x0 + S <= Math.min(a.x, b.x) || y0 >= Math.max(a.y, b.y) || y0 + S <= Math.min(a.y, b.y)) continue;
      // Under the shroud nobody sees it flow.
      if (this.shroud.covered(c.cx, c.cy)) continue;
      lut ??= this.cycleLut(step);
      if (!c.anim) {
        // The pixels go to the GPU straight from a buffer (no canvas round trip each tick).
        const data = c.canvas!.getContext("2d")!.getImageData(0, 0, S, S).data;
        const texture = new Texture({ source: new BufferImageSource({ resource: data, width: S, height: S }) });
        c.anim = { texture, px: new Uint32Array(data.buffer), cycling: this.cyclingPixels(c.cx, c.cy) };
        c.sprite.texture = texture;
      }
      c.used = step;
      const { texture, px, cycling } = c.anim;
      for (let j = 0; j < cycling.length; j++) px[cycling[j] & 0x3ffff] = lut[cycling[j] >>> 18];
      texture.source.update();
    }
    // Only the chunks seen lately keep their pixels (a big sea would hold a lot).
    const kept = flowing.filter((c) => c.anim).sort((p, q) => q.used - p.used);
    for (const c of kept.slice(16)) this.stillTerrain(c);
  }

  /** A flowing chunk back to its still picture, its cycling pixels let go. */
  private stillTerrain(c: (typeof this.terrainChunks)[number]) {
    if (!c.anim) return;
    if (!c.sprite.destroyed) c.sprite.texture = c.canvas ? Texture.from(c.canvas) : Texture.EMPTY;
    c.anim.texture.destroy(true);
    c.anim = null;
  }

  /**
   * Draw order as in the original (VCMI's compareObjectBlitOrder): ground-level objects first, then
   * the rest; heroes on top of their row. Within a group z() is only a first guess (row, then the
   * map's own order); reorder() puts the standing objects in their final order.
   */
  private static z(flat: boolean, x: number, y: number, tie: number) {
    return (flat ? 0 : 1_000_000_000) + y * 100_000 + (x === 999 ? 99_999 : Math.min(99_998, tie));
  }

  /** Where each standing object is and which tiles it blocks, for reorder(). */
  private readonly placed = new Map<Sprite, { y: number; tie: number; blocked: Set<number>; box: [number, number, number, number] }>();
  /** By row: the highest rank among standing objects up to that row (heroes go just above it). */
  private rowRank: number[] = [];

  private place(sp: Sprite, x: number, y: number, mask: number[], tie: number) {
    const blocked = new Set<number>();
    let [x0, y0, x1, y1] = [x, y, x, y];
    for (const { dx, dy } of maskTiles(mask, 0)) {
      blocked.add((y + dy) * 1024 + x + dx);
      [x0, y0, x1, y1] = [Math.min(x0, x + dx), Math.min(y0, y + dy), Math.max(x1, x + dx), Math.max(y1, y + dy)];
    }
    this.placed.set(sp, { y, tie, blocked, box: [x0, y0, x1, y1] });
    sp.once("destroyed", () => this.placed.delete(sp));
  }

  /**
   * VCMI's rule, found by experimenting with H3 maps: when one object's blocked tiles stand right
   * above the other's (A's tile + 1 row is B's), the one more often below is drawn on top; only
   * then the row, then the map's order. A tree beside a mill no longer covers it.
   * (A sort with that as its comparator isn't an order: a tree a row lower than the Mystic Garden
   * but above a pine that stands over the garden made a ring, and the sort put the tree over the
   * gardener's head (2026-10-31 19:47). So the "above" pairs are kept as they are
   * and the rest goes by row then map order: each next object is the first by row of those with
   * nothing still to draw under them.)
   */
  private reorder() {
    const items = [...this.placed].filter(([sp]) => !sp.destroyed && sp.zIndex >= 1_000_000_000);
    const order = drawOrder(items.map(([, it]) => it));
    const sorted = order.map((i) => items[i]);
    this.rowRank = [];
    sorted.forEach(([sp, it], rank) => {
      sp.zIndex = 1_000_000_000 + rank * 2;
      this.rowRank[it.y] = Math.max(this.rowRank[it.y] ?? 0, rank);
    });
    for (let y = 1; y < this.rowRank.length; y++) this.rowRank[y] = Math.max(this.rowRank[y] ?? 0, this.rowRank[y - 1] ?? 0);
    for (const hs of this.heroSprites.values()) hs.zIndex = this.heroZ(hs.tileY);
  }

  /**
   * A walking hero's row for the draw order, step by step (the state has its new place only once
   * the walk is over): the lower of the two tiles it is between, so it passes in front of what
   * stands on the row it walks down into and goes behind what it walks up past.
   */
  walkRow(id: number, y: number) {
    const hs = this.heroSprites.get(id);
    if (!hs || hs.destroyed) return;
    hs.tileY = y;
    hs.zIndex = this.heroZ(y);
  }

  /** A hero: above every standing object of its row and the rows above. */
  private heroZ(y: number) {
    const r = this.rowRank[Math.min(y, this.rowRank.length - 1)];
    return r === undefined ? MapView.z(false, 999, y, 0) : 1_000_000_000 + r * 2 + 1;
  }

  private async buildScenery(only?: (x: number, y: number) => boolean, gen = this.showGen) {
    const m = this.map!;
    await Promise.all(
      m.objects.map(async (o, i) => {
        if (o.z !== this.level || this.replaced.has(i) || (only && !only(o.x, o.y))) return;
        const t = m.templates[o.template];
        if (this.puzzle && t.visitMask.some((b) => b)) return;
        const frames = await loadDef(t.def).catch(() => null);
        if (gen !== this.showGen) return;
        const s = frames && placeObject(frames, o.x, o.y);
        if (!s) return;
        // A patch of magic ground is ground: under every other flat thing, whichever row it is anchored to (a Gem Pond
        // on Cursed Ground lay under the patch whose corner was three rows lower: a player 2026-11-19).
        const patch = isGroundPatch(o.id, t.def);
        s.zIndex = patch ? MapView.z(true, o.x, o.y, i) - 500_000_000 : MapView.z(!!t.printPriority, o.x, o.y, i);
        if (!t.printPriority && !patch) this.place(s, o.x, o.y, t.blockMask, i);
        this.scenery.addChild(s);
      }),
    );
    this.reorder();
  }

  /** Each object's sprite and the look it was drawn with (kept while that stays: a big map has thousands). */
  private dynamic = new Map<number, { look: string; sprite: Sprite }>();

  /** The shroud worked out for the viewer's explored tiles, then painted where the view wants it (shroud.ts). */
  private drawFog(s: AdventureState) {
    if (!this.map || !this.shroud.ready) return;
    this.shroud.cells(this.map.size, this.level, this.viewer >= 0 ? s.players[this.viewer]?.revealed : undefined);
    this.paintFog();
  }


  /** The shroud painted: before the camera's first move around the spot the view opens on (else all of it), then as keepGround says. */
  private paintFog() {
    if (!this.shroud.ready) return;
    if (this.shown) return this.keepGround();
    const opening = this.near;
    const C = CHUNK;
    for (const chunk of this.shroud.chunks.values()) {
      if (chunk.sprite.destroyed) continue;
      const wanted = !chunk.empty && (!opening || [0, 0.5, 1].some((dx) => [0, 0.5, 1].some((dy) => opening((chunk.cx + dx) * C, (chunk.cy + dy) * C))));
      if (!wanted) this.shroud.drop(chunk);
      else if (chunk.painted !== chunk.sig) this.shroud.paint(chunk);
      chunk.sprite.visible = wanted;
    }
  }

  /**
   * Which pictures of the ground (terrain and shroud, 16 x 16 tiles, 512 x 512 pixels each) are kept. All of them
   * were, a whole XL map's worth twice over (some 450, the GPU's copies as well once seen; The owner's phone held 80 on
   * the GPU under every battle, 2026-11-02). Now: what the screen shows is painted at once; around it, around each
   * of the player's heroes and towns (where the hero and town lists jump to: the owner, "instant jumps we want") and the
   * ones seen last are kept, up to KEEP_GROUND of each kind beyond those; the ones still missing are painted in idle
   * moments (about 10 ms each on a phone), so a jump finds them ready. A chunk with no shroud has no picture.
   */
  private keepGround() {
    const v = this.shown;
    if (!v || !this.map) return;
    const tick = ++this.seenTick;
    const inBox = (c: { cx: number; cy: number }, x0: number, y0: number, x1: number, y1: number) =>
      c.cx + 1 > x0 / CHUNK && c.cx < x1 / CHUNK && c.cy + 1 > y0 / CHUNK && c.cy < y1 / CHUNK;
    const onScreen = (c: { cx: number; cy: number }) => inBox(c, v.x, v.y, v.x + v.w, v.y + v.h);
    const hw = v.w / 2 + 2;
    const hh = v.h / 2 + 2;
    const homes = this.homes;
    this.soon = (c) => inBox(c, v.x - CHUNK, v.y - CHUNK, v.x + v.w + CHUNK, v.y + v.h + CHUNK) || homes.some((h) => inBox(c, h.x - hw, h.y - hh, h.x + hw, h.y + hh));
    for (const c of this.terrainChunks) {
      if (c.sprite.destroyed) continue;
      const on = onScreen(c);
      if (on) {
        if (!c.canvas) this.paintTerrain(c);
        c.seen = tick;
      }
      c.sprite.visible = on;
    }
    for (const f of this.shroud.chunks.values()) {
      if (f.sprite.destroyed) continue;
      if (f.empty) {
        this.shroud.drop(f);
        continue;
      }
      const on = onScreen(f);
      if (on) {
        if (f.painted !== f.sig) this.shroud.paint(f);
        f.seen = tick;
      }
      f.sprite.visible = on;
    }
    // Beyond what's needed soon, the ones seen longest ago go first.
    const soon = this.soon;
    const extra = <T extends { cx: number; cy: number; canvas: HTMLCanvasElement | null; seen: number }>(all: Iterable<T>) =>
      [...all].filter((c) => c.canvas && !soon(c)).sort((a, b) => b.seen - a.seen).slice(KEEP_GROUND);
    for (const c of extra(this.terrainChunks)) this.dropChunk(c);
    for (const f of extra(this.shroud.chunks.values())) this.shroud.drop(f);
    this.paintSoon();
  }
  private seenTick = 0;
  /** The chunks wanted ready (around the screen, the player's heroes and towns); set by keepGround. */
  private soon: (c: { cx: number; cy: number }) => boolean = () => false;
  /** The player's heroes and towns on this level (tiles), from the last update. */
  private homes: { x: number; y: number }[] = [];
  private idlePainting: ReturnType<typeof setTimeout> | null = null;

  /** The chunks wanted soon and not painted yet, a few at a time between frames. */
  private paintSoon() {
    if (this.idlePainting) return;
    this.idlePainting = setTimeout(() => {
      this.idlePainting = null;
      if (this.root.destroyed || !this.shown) return;
      const until = performance.now() + 8;
      const soon = this.soon;
      for (const c of this.terrainChunks) {
        if (performance.now() > until) return this.paintSoon();
        if (!c.canvas && !c.sprite.destroyed && soon(c)) this.paintTerrain(c);
      }
      if (!this.shroud.ready) return;
      for (const f of this.shroud.chunks.values()) {
        if (performance.now() > until) return this.paintSoon();
        if (!f.empty && f.painted !== f.sig && !f.sprite.destroyed && soon(f)) this.shroud.paint(f);
      }
    }, 60);
  }

  private updating: Promise<void> = Promise.resolve();

  /** Just the shroud, e.g. while a hero walks (it only redraws what changed). */
  redrawFog(s: AdventureState) {
    if (this.shroud.ready) this.drawFog(s);
  }

  /** Rebuilds the game's objects and heroes from a state update. Calls run one after another. */
  update(s: AdventureState): Promise<void> {
    this.lastState = s;
    // Where the hero and town lists jump to: their ground kept painted (keepGround).
    const me = this.viewer;
    this.homes =
      me < 0
        ? []
        : [...s.heroes.filter((h) => h.owner === me && !h.removed && h.z === this.level), ...s.objects.filter((o) => o.town && o.owner === me && !o.removed && o.z === this.level)].map((p) => ({ x: p.x, y: p.y }));
    this.updating = this.updating
      .then(() => this.doUpdate(s))
      .then(() => this.recull())
      .catch((err) => console.error("map update failed", err));
    return this.updating;
  }

  private async doUpdate(s: AdventureState) {
    await this.shroud.load();
    this.drawFog(s);
    // (The whole terrain shown by expert View Earth: what lies on unexplored ground stays hidden.)
    const bits = this.objectsOf >= 0 ? s.players[this.objectsOf]?.revealed : undefined;
    const n = this.map?.size ?? s.size;
    const known = (x: number, y: number, z: number) => {
      const i = (z * n + y) * n + x;
      return !bits?.length || (x >= 0 && y >= 0 && x < n && y < n && !!((bits[i >> 5] >>> (i & 31)) & 1));
    };
    const sprites: Sprite[] = [];
    const kept = new Map<number, { look: string; sprite: Sprite }>();
    const near = this.near;
    await Promise.all(
      s.objects.map(async (o) => {
        // Events are invisible, as in the original.
        if (o.removed || o.carriedBy !== undefined || o.z !== this.level || o.type === 26) return;
        // (Opening on a spot: the far ones come in the next update.)
        if (near && !near(o.x, o.y)) return;
        if (bits && ![...maskTiles(o.block, 0), ...maskTiles(o.visit, 1)].some((t) => known(o.x + t.dx, o.y + t.dy, o.z))) return;
        // (A town shows what is built in it: village, walls, Capitol; the map file's picture if that one won't load.)
        const def = townLook(o) ?? o.def;
        const look = `${def}|${o.owner}|${o.x},${o.y}|${o.type}:${o.subid}|${o.dir}|${o.flat}|${extra("flagsOnTop")}`;
        const had = this.dynamic.get(o.id);
        if (had && had.look === look && !had.sprite.destroyed) {
          kept.set(o.id, had);
          return;
        }
        const boat = o.type === 8 && o.dir !== undefined ? await boatSheet(o.subid).catch(() => null) : null;
        const frames = boat ?? (await loadDefFlagged(def, o.owner).catch(() => (def === o.def ? null : loadDefFlagged(o.def, o.owner).catch(() => null))));
        // An object the map can't show as itself (a random one left unresolved, art that won't load) files a note of its own,
        // as a crash does (2026-11-07: a dwelling stood as the editor's placeholder).
        if (isRandomPlaceholder(o.type) || !frames) reportError("client", `map object shown wrong: ${!frames ? "no art" : "random placeholder"} ${o.type}/${o.subid} ${def} at ${o.x},${o.y},${o.z} on ${s.mapFile}`);
        const sp = frames && (boat ? placeBoat(boat, o.dir!, o.x, o.y) : placeObject(frames, o.x + monsterShift(o, frames), o.y));
        if (!sp) return;
        sp.zIndex = MapView.z(o.flat, o.x, o.y, o.id);
        if (!o.flat) this.place(sp, o.x, o.y, o.block, 100_000 + o.id);
        // An owned object's flag once more over everything standing (a mountain a row lower hid the Crystal Cavern's;
        // The owner, 2026-11-02 17:19; EXTRAS flagsOnTop): its flag pixels alone, waving with it.
        const flagFrames = !boat && extra("flagsOnTop") ? await loadFlagOnly(def, o.owner).catch(() => loadFlagOnly(o.def, o.owner).catch(() => null)) : null;
        const flag = flagFrames ? placeObject(flagFrames, o.x, o.y) : null;
        if (flag) ((flag.zIndex = 3_000_000_000 + o.id), (flag.label = "owner's flag"), sprites.push(flag), sp.once("destroyed", () => flag.destroy()));
        kept.set(o.id, { look, sprite: sp });
        sprites.push(sp);
      }),
    );
    for (const [id, old] of this.dynamic) if (kept.get(id) !== old) old.sprite.destroy();
    this.dynamic = kept;
    for (const sp of sprites) this.scenery.addChild(sp);

    for (const h of s.heroes) {
      let hs = this.heroSprites.get(h.id);
      // Removed, on the other level, or inside a town's garrison: not on the map.
      if (h.removed || h.z !== this.level || h.garrison !== undefined || !known(h.x, h.y, h.z)) {
        if (hs) {
          hs.destroy();
          this.heroSprites.delete(h.id);
        }
        continue;
      }
      if (!hs) {
        // Register before loading so a concurrent update can't create a second one.
        hs = new HeroSprite();
        this.heroSprites.set(h.id, hs);
        this.scenery.addChild(hs);
        await hs.load(h, h.boat !== undefined ? s.objects[h.boat]?.subid : undefined);
      }
      if (hs.destroyed) continue;
      // Boarded or came ashore: switch between hero and boat pictures.
      const look = h.boat !== undefined ? `boat${s.objects[h.boat]?.subid}` : "foot";
      if (hs.look !== look) await hs.load(h, h.boat !== undefined ? s.objects[h.boat]?.subid : undefined);
      hs.dir = h.dir;
      hs.placeAt(h.x, h.y);
      hs.tileY = h.y;
    }
    // Above every object on its row, so a hero in a town gate stands in front of the town.
    this.reorder();
  }

  /**
   * A hero with no picture yet (standing where the land is still covered, inside a town, or hired a moment ago) who is
   * about to walk where we see: its picture, set on (x, y), for the walk to move (the computer's heroes came out of the
   * dark or out of their town unseen, their walk never played).
   */
  async heroEntering(s: AdventureState, h: Hero, x: number, y: number): Promise<HeroSprite | undefined> {
    if (h.removed || this.heroSprites.has(h.id)) return this.heroSprites.get(h.id);
    const hs = new HeroSprite();
    this.heroSprites.set(h.id, hs);
    this.scenery.addChild(hs);
    await hs.load(h, h.boat !== undefined ? s.objects[h.boat]?.subid : undefined);
    if (hs.destroyed) return undefined;
    hs.dir = h.dir;
    hs.placeAt(x, y);
    hs.tileY = y;
    this.reorder();
    return hs;
  }

  /** The planned route (routeMarks.ts): `tiles[0]` is the hero; `endCursor`: the adventure cursor its end shows on a touch screen. */
  showPath(tiles: { x: number; y: number }[], today: number, endLabel?: Text, fight = -1, days?: number[], endCursor = -1) {
    return this.route.show(tiles, today, endLabel, fight, days, endCursor);
  }

  /** The hero walking the route reached (x, y): the arrows up to there go, as in the original. */
  passPath(x: number, y: number) {
    this.route.pass(x, y);
  }

  /** A battle fought on a tile, as a picture (the replay of the others' turns). */
  battleMark(x: number, y: number, won: boolean, ms = 1500) {
    return battleMark(this.root, this.shroud.layer, x, y, won, ms);
  }

  /** Where a portal leads (EXTRAS portalLinks), until the returned function clears it. */
  portalLinks(from: { x: number; y: number }, to: { x: number; y: number; next?: boolean; back?: boolean }[]): () => void {
    return portalLinks(this.root, this.shroud.layer, from, to);
  }
}

