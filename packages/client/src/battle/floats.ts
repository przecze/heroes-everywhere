// What a blow did, floating up over the stack and fading (a small addition to the original, EXTRAS floatNumbers:
// damage, the creatures killed, life given back) and a shooter's arrows left (EXTRAS battleCues).
import type { BattleView } from "./view.ts";
import { extra } from "../settings.ts";
import { type Unit, stats, unitHexes } from "@heroes/core";
import { phoneSized, screenSize } from "../ui/screen.ts";
import { Container, Graphics, Sprite, type Texture } from "pixi.js";
import { label } from "../ui/kit.ts";
import * as pace from "./anim/pace.ts";
import { creaturePortrait, loadImage } from "../assets.ts";
import { SCREEN_W, hexCenter, CROP_X, CROP_W } from "./layout.ts";
import { CMNUMWIN, plateStrip } from "../ui/blocks/windowParts.ts";
import { quick } from "../speed.ts";
import { fmt, type Text } from "../i18n/index.ts";

export class FloatNumbers {
  private readonly v: BattleView;
  constructor(v: BattleView) {
    this.v = v;
  }

  /** The damage numbers still floating up. */
  private floats: Container[] = [];


  /**
   * Where something `w` wide floating over the field starts, kept whole on the part of the field shown (upright the
   * field's sides are cut off: a kill's numbers over a stack at the edge spilled off the screen, the owner 2026-10-27).
   */
  private onField(x: number, w: number): number {
    const [lo, hi] = screenSize.portrait ? [CROP_X, CROP_X + CROP_W] : [0, SCREEN_W];
    return Math.round(Math.max(lo + 2, Math.min(hi - 2 - w, x)));
  }

  /** Touch: "5/12" with an arrow floats over a shooter as it fires, red on the last arrow. */
  async shots(u: Unit, max: number, shotsNow: number) {
    if (!extra("battleCues") || !this.v.state || quick) return;
    const left = Math.max(0, shotsNow);
    const hexes = unitHexes(this.v.state, u);
    const a = hexCenter(hexes[0]);
    const b = hexCenter(hexes[hexes.length - 1]);
    const k = phoneSized() || screenSize.touch ? 1.5 : 1;
    const plate = await loadImage(CMNUMWIN.file).catch(() => null);
    if (!this.v.state || this.v.root.destroyed) return;
    const box = new Container();
    const l = label(fmt`${left}/${max}`, "medfont", left <= 1 ? [255, 110, 100] : [255, 230, 150]);
    l.scale.set(k);
    const arrow = new Graphics().poly([0, 6, 11, 6, 11, 3, 17, 7, 11, 11, 11, 8, 0, 8]).fill(left <= 1 ? 0xff6e64 : 0xffe696);
    arrow.scale.set(k);
    arrow.position.set(0, 1 * k);
    l.x = 20 * k;
    const w = l.x + l.width;
    // On the count box's plate (CMNUMWIN), as the blows' numbers.
    if (plate) box.addChild(Object.assign(plateStrip(plate, w + 8, 18 * k + 4), { x: -4, y: -2 }));
    box.addChild(arrow, l);
    const x0 = this.onField((a.x + b.x) / 2 - w / 2, w);
    const y0 = Math.min(a.y, b.y) - 56;
    box.position.set(x0, y0);
    this.v.queueLayer.addChild(box);
    void this.v.fx.tween(pace.FLOAT_MS, (t) => {
      box.y = y0 - 22 * t;
      box.alpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
    }).then(() => box.destroy({ children: true }));
  }

  /**
   * What a blow did, floating over the stack: on the count box's own plate (CMNUMWIN, stretched), the damage
   * dealt in red, the healing in green, and the troops lost as the creature's own small portrait and a minus.
   */
  async over(u: Unit, damage: number, killed: number, healed = 0, raised = 0) {
    if (!extra("floatNumbers")) return;
    if (!this.v.state || quick || (!damage && !killed && !healed && !raised)) return;
    const hexes = unitHexes(this.v.state, u);
    const a = hexCenter(hexes[0]);
    const b = hexCenter(hexes[hexes.length - 1]);
    const [plate, icon] = await Promise.all([loadImage(CMNUMWIN.file), killed || raised ? creaturePortrait(stats(this.v.state, u), "small") : null]);
    const k = phoneSized() ? 1.5 : 1;
    const box = new Container();
    let x = 0;
    const h = 18 * k;
    const add = (t: Text, color: readonly [number, number, number], tint: number, pic?: Texture | null) => {
      const l = label(t, "medfont", color);
      l.scale.set(k);
      const pw = pic ? Math.round(h) + 2 : 0;
      const w = Math.ceil(l.width) + 10 * k + pw;
      box.addChild(Object.assign(plateStrip(plate, w, h, tint), { x }));
      if (pic) {
        const ps = new Sprite(pic);
        ps.scale.set((h - 2) / Math.max(pic.width, pic.height));
        ps.position.set(x + 2, 1);
        box.addChild(ps);
      }
      l.x = x + pw + 5 * k;
      l.y = Math.round((h - l.height) / 2);
      box.addChild(l);
      x += w + 3 * k;
    };
    if (healed) add(fmt`+${healed}`, [255, 255, 255], 0x33ff33);
    if (damage) add(fmt`-${damage}`, [255, 255, 255], 0xff3333);
    if (killed) add(fmt`-${killed}`, [255, 255, 255], 0x9933ff, icon);
    // How many rose again (a vampire's drain, a phoenix's rebirth): the creature beside the count.
    if (raised) add(fmt`+${raised}`, [255, 255, 255], 0x33ff33, icon);
    x -= 3 * k;
    const x0 = this.onField((a.x + b.x) / 2 - x / 2, x);
    let y0 = Math.min(a.y, b.y) - 70;
    // Stacks hit by the same blow side by side: each one's numbers stacked above the other's.
    const live = this.floats.filter((f) => !f.destroyed);
    for (let moved = true; moved; ) {
      moved = false;
      for (const f of live) {
        if (x0 < f.x + f.width && f.x < x0 + x && y0 < f.y + h && f.y < y0 + h) {
          y0 = f.y - h - 2;
          moved = true;
        }
      }
    }
    box.position.set(x0, y0);
    this.v.queueLayer.addChild(box);
    this.floats = [...live, box];
    void this.v.fx.tween(pace.FLOAT_MS, (t) => {
      box.y = y0 - 28 * t;
      box.alpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
    }).then(() => box.destroy({ children: true }));
  }
}
