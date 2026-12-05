// The adventure map's target picker: one way for every spell aimed at a tile (Dimension Door, Scuttle Boat) to show
// where it may land before the click. HotA's picture: the map outside the reach dimmed, the reach (unexplored ground
// too: heroes.thelazy.net Dimension Door) in its own colours; the cursor and the status line say for the tile under the
// pointer whether the spell would work there, and why not (aimAt), red swords where a monster would attack on landing
// (HotA 1.3.4). A player's notes 2026-11-18 14:13 (HotA shows Dimension Door's range while casting; The owner: "yeah it is")
// and 14:13 / 15:03, 2026-11-19 19:05 / 19:29 (refused casts no picture had warned of).
import { type AdventureState, type Hero, type SpellInfo, type World, SPELL, aimRange, castRefusal, wrongGround } from "@heroes/core";
import { Container, Graphics } from "pixi.js";
import { TILE } from "./objectArt.ts";

/** What a cast at this tile would do: work (and start a fight there), or the reason it wouldn't, in the rules' words. */
export interface Aim {
  ok: boolean;
  /** Landing there wakes a monster (Dimension Door into a guard's zone, HotA 1.3.4). */
  fight: boolean;
  why: ReturnType<typeof castRefusal>;
  /** Dimension Door onto the other ground than the hero's (water from land, land from a boat): the spell would fail there. */
  wrongGround?: "water" | "land";
}

export function aimAt(s: AdventureState, w: World, h: Hero, spell: SpellInfo, tile: number): Aim {
  const why = castRefusal(s, w, h, spell, tile);
  // (Onto the other ground the spell takes nothing and fails, HotA 1.7.1: not a place to aim at either.)
  const wrong = spell.id === SPELL.DIMENSION_DOOR && wrongGround(w, h, tile);
  return { ok: !why && !wrong, fight: !why && !wrong && spell.id === SPELL.DIMENSION_DOOR && !!w.guardedBy[tile], why, ...(wrong ? { wrongGround: h.boat !== undefined ? "land" : "water" } : {}) };
}

export class TargetPicker {
  readonly layer = new Container();
  /** The level the marks are on. */
  level = -1;

  constructor() {
    this.layer.label = "panel: spell target";
    this.layer.eventMode = "none";
  }

  /**
   * HotA's own picture of the reach (the owner's shot 2026-11-20 21:04: "all outside of range grayed out just the reachable
   * square in normal colors"): the map outside the spell's reach dimmed, nothing drawn over the reach itself; whether a
   * tile in it will do is the cursor's and the status line's (aimAt). A spell with no reach (Scuttle Boat) dims nothing.
   */
  show(s: AdventureState, w: World, h: Hero, spell: SpellInfo) {
    void s;
    this.clear();
    this.level = h.z;
    this.layer.visible = true;
    const r = aimRange(h, spell.id);
    if (!r) return;
    const n = w.size;
    const [x0, y0] = [Math.max(0, r.x0), Math.max(0, r.y0)];
    const [x1, y1] = [Math.min(n - 1, r.x1) + 1, Math.min(n - 1, r.y1) + 1];
    const g = new Graphics();
    const dim = { color: 0x000000, alpha: 0.5 };
    // Above, below, left and right of the reach (a frame of four, so the reach itself is left untouched).
    // (A margin past the map's edge, so its border is dimmed too.)
    const M = 8;
    g.rect(-M * TILE, -M * TILE, (n + 2 * M) * TILE, (y0 + M) * TILE).fill(dim);
    g.rect(-M * TILE, y1 * TILE, (n + 2 * M) * TILE, (n - y1 + M) * TILE).fill(dim);
    g.rect(-M * TILE, y0 * TILE, (x0 + M) * TILE, (y1 - y0) * TILE).fill(dim);
    g.rect(x1 * TILE, y0 * TILE, (n - x1 + M) * TILE, (y1 - y0) * TILE).fill(dim);
    this.layer.addChild(g);
  }

  clear() {
    for (const c of this.layer.removeChildren()) c.destroy();
  }
}
