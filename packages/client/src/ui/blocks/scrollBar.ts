// The original's brown vertical scroll bar (VCMI's brown CSlider standing up: OVBUTN2.DEF's arrows, up 0-1 and down
// 2-3, and its knob, 4, over a dark track), beside a phone's `scrollList`: the arrows step it, a press on the track
// jumps there and drags on, as the knob does. At `k` times the original's pixels (16 wide); at 1 by default (2026-11-13
// 22:57 on the fort's bar at twice that: "way to big"), its track taking taps a little beyond the picture.
import { Container, Graphics, Rectangle, Sprite } from "pixi.js";
import { loadDef } from "../../assets.ts";
import { DefButton } from "../kit.ts";
import type { scrollList } from "../mobilePage.ts";
import { block } from "./block.ts";

/** What a bar moves: a `scrollList`, or a list of rows (objectList.ts) in its own units. */
export type Scrolled = Pick<ReturnType<typeof scrollList>, "range" | "offset" | "scrollTo" | "follow">;

/**
 * A scroll bar `h` high (in the list's own units) for `list`; null when the list all fits, unless `always` (a window
 * whose picture has the bar's place, as TPGATE: VCMI's CListBox keeps its slider there, the knob at the top).
 */
export async function scrollBar(list: Scrolled, h: number, k = 1, step = 60, always = false): Promise<Container | null> {
  if (list.range() <= 0 && !always) return null;
  const bar = new Container();
  block(bar, "scrollBar");
  bar.label = "panel: scroll bar";
  // (A controller's right stick moves it, its glyph on the bar: pad/ scrolls.)
  (bar as Container & { padScroll?: boolean }).padScroll = true;
  const S = 16 * k;
  const def = await loadDef("ovbutn2.def");
  const track = new Graphics().rect(2 * k, S, S - 4 * k, h - 2 * S).fill({ color: 0x000000, alpha: 0.5 });
  track.eventMode = "static";
  track.cursor = "pointer";
  // (Taps a few pixels to the left of the bar count as on it: the bar is thin for a finger.)
  const REACH = 8;
  track.hitArea = new Rectangle(-REACH, S, S + REACH, h - 2 * S);
  const up = new DefButton("ovbutn2.def", 0, 0, -1, [0, 1, 1, 1]);
  const down = new DefButton("ovbutn2.def", 0, 0, -1, [2, 3, 3, 3]);
  await Promise.all([up.ready, down.ready]);
  // (Touch screens give the arrows a finger's reach themselves: DefButton.)
  up.scale.set(k);
  down.scale.set(k);
  down.y = h - S;
  up.onClick = () => list.scrollTo(list.offset() + step);
  down.onClick = () => list.scrollTo(list.offset() - step);
  const knob = new Sprite(def.get(0)?.[4]?.texture);
  knob.scale.set(k);
  knob.eventMode = "static";
  knob.cursor = "pointer";
  const room = h - 3 * S;
  // The knob's place from the list's, and the list's from a pointer's height on the track.
  list.follow(() => (knob.y = S + Math.round((room * -list.offset()) / Math.max(1, list.range()))));
  const at = (gy: number) => {
    const ly = bar.toLocal({ x: 0, y: gy }).y - S - S / 2;
    list.scrollTo(-Math.max(0, Math.min(1, ly / room)) * list.range());
  };
  let dragging = false;
  const start = (e: { global: { y: number } }) => ((dragging = true), at(e.global.y));
  track.on("pointerdown", start);
  knob.on("pointerdown", start);
  bar.eventMode = "static";
  bar.on("globalpointermove", (e) => dragging && at(e.global.y));
  const stop = () => (dragging = false);
  bar.on("pointerup", stop);
  bar.on("pointerupoutside", stop);
  knob.on("pointerupoutside", stop);
  track.on("pointerupoutside", stop);
  bar.addChild(track, up, down, knob);
  return bar;
}
