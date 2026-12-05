// A hero on the adventure map (its class's sprite, its flag, its boat), for the map view (map/view.ts).
import { TILE, boatSheet, boatFlags, HERO_GROUP, FRAME_MS } from "./objectArt.ts";
import type { Hero } from "@heroes/core";
import { AIRSHIP, HERO_CLASSES } from "@heroes/core";
import { Container, Sprite } from "pixi.js";
import { type DefTextures, loadDef } from "../assets.ts";

/** HotA's route arrows (75 frames: today green, then red and dark red by turns), from the mod's data patch. */
export const HOTA_ARROWS = "mods/heroes3datapatch/mods/arrow/content/sprites/adag.def";

/** A hero on the map: class sprite plus the owner's waving flag. */
export class HeroSprite extends Container {
  private readonly body = new Sprite();
  private readonly flag = new Sprite();
  private frames: DefTextures | null = null;
  private flags: DefTextures | null = null;
  private t = 0;
  dir = 3;
  walking = false;
  /** The row it stands on, for the draw order. */
  tileY = 0;

  constructor() {
    super();
    this.addChild(this.flag, this.body);
  }

  /** What the sprite shows: the hero on foot, or the boat type they sail. */
  look = "";

  /** A sailing hero is drawn as their boat with a colour flag (ABF letters run Red..Pink). */
  async load(h: Hero, boatType?: number) {
    this.look = boatType === undefined ? "foot" : `boat${boatType}`;
    [this.frames, this.flags] = await Promise.all(
      boatType === undefined
        ? [loadDef(`${HERO_CLASSES[h.heroClass].mapDef}.def`), loadDef(`af0${h.owner}.def`)]
        : [boatSheet(boatType), boatFlags(boatType, h.owner)],
    );
    // The airship's flag hangs in front of its balloon (behind it, it hides when the ship faces up).
    this.setChildIndex(this.flag, boatType === AIRSHIP ? 1 : 0);
    this.dir = h.dir;
    this.apply();
  }

  /** Pixels walked so far: the walking pictures step on every 4 px, eight to a tile as in the original. */
  private walked = 0;

  /** Tile the hero stands on (sprite extends a tile right and one up). */
  placeAt(x: number, y: number) {
    const px = (x - 1) * TILE;
    const py = (y - 1) * TILE;
    if (this.walking) this.walked += Math.max(Math.abs(px - this.position.x), Math.abs(py - this.position.y));
    else this.walked = 0;
    this.position.set(px, py);
    this.apply();
  }

  tick(ms: number) {
    this.t += ms;
    this.apply();
  }

  private apply() {
    if (!this.frames || !this.flags) return;
    const g = HERO_GROUP[this.dir] + (this.walking ? 5 : 0);
    const mirror = this.dir >= 5;
    const body = this.frames.get(g) ?? [];
    const flag = this.flags.get(g) ?? [];
    // Standing: one picture and the flag waving on the map's 180 ms tick; walking: legs and flag
    // move with the distance covered (VCMI's MapRendererAdventureMovingContext).
    const k = this.walking ? Math.floor(this.walked / 4) : Math.floor(this.t / FRAME_MS);
    for (const [sprite, frames] of [[this.body, body], [this.flag, flag]] as const) {
      const f = frames[k % Math.max(1, frames.length)];
      if (!f) continue;
      sprite.texture = f.texture;
      sprite.scale.x = mirror ? -1 : 1;
      // (Sheets taller than the usual 96x64, the airship's 96x128, stand on the same bottom edge.)
      sprite.position.set(mirror ? f.fullWidth - f.x : f.x, f.y + 64 - f.fullHeight);
    }
  }
}
