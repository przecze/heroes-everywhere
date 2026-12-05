// A drawing's pictures put on the graphics card before it is shown, a little each frame. A picture first reaches the
// card in the frame that first draws it; a window of many (a hero's screen, a town's hall) sent them all in one frame,
// and on a phone driving a TV that one frame took most of a second with nothing moving (2026-11-17 and
// 11-19 on his S22: "views appeared with delay", "pressing something and seeing no feedback"; one frame 899 ms
// uploading 111 MB). Spread over a few frames the cursor and the sound go on, and the window comes up whole.
import type { Application, Container, TextureSource } from "pixi.js";

/** Sent in a frame at most (pixels; a full-screen background is about half of it). */
const PER_FRAME = 1_200_000;
/** Fewer than this to send: not worth a frame's wait, the first draw takes them. */
const WORTH = 600_000;

type Drawn = Container & { texture?: { source?: TextureSource } | null; textures?: ({ source?: TextureSource } | { texture?: { source?: TextureSource } })[] };

/** The pictures under `root` that are not on the card yet. */
function cold(app: Application, root: Container): TextureSource[] {
  const uid = (app.renderer as unknown as { uid: number }).uid;
  const out = new Set<TextureSource>();
  const take = (s: TextureSource | undefined) => {
    // (Only a picture with pixels of its own: what the game draws into is made on the card already.)
    if (!s || s.destroyed || !s.resource || (s as unknown as { _gpuData?: Record<number, unknown> })._gpuData?.[uid]) return;
    out.add(s);
  };
  const walk = (c: Drawn) => {
    if (c.destroyed) return;
    take(c.texture?.source);
    // (An animation's frames: plain textures, or `{ texture, time }`.)
    if (Array.isArray(c.textures)) for (const t of c.textures) take("texture" in t ? t.texture?.source : (t as { source?: TextureSource }).source);
    for (const k of c.children) walk(k as Drawn);
  };
  walk(root as Drawn);
  return [...out];
}

const pixels = (s: TextureSource) => s.pixelWidth * s.pixelHeight;

/**
 * Whether `root` has enough new pictures that it should wait for `warm` before it shows.
 */
export function wantsWarming(app: Application, root: Container): boolean {
  let px = 0;
  for (const s of cold(app, root)) if ((px += pixels(s)) >= WORTH) return true;
  return false;
}

/** `root`'s new pictures sent to the card over the next frames; resolves when all are there (or after `maxMs`). */
export function warm(app: Application, root: Container, maxMs = 2000): Promise<void> {
  const list = cold(app, root);
  if (!list.length) return Promise.resolve();
  // (The probes read how much was sent ahead.)
  if (import.meta.env.DEV) (window as unknown as { __warmed?: number[] }).__warmed = [...((window as unknown as { __warmed?: number[] }).__warmed ?? []), list.reduce((n, s) => n + pixels(s), 0)];
  const until = performance.now() + maxMs;
  const textures = (app.renderer as unknown as { texture: { initSource(s: TextureSource): void } }).texture;
  return new Promise((resolve) => {
    const frame = () => {
      let sent = 0;
      while (list.length && sent < PER_FRAME) {
        const s = list.pop()!;
        if (s.destroyed) continue;
        try {
          textures.initSource(s);
        } catch {
          // (the first draw sends it, as before)
        }
        sent += pixels(s);
      }
      if (!list.length || performance.now() > until || root.destroyed) return resolve();
      requestAnimationFrame(frame);
    };
    frame();
  });
}
