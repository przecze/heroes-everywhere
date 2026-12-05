// The battle's touch layout, what is read there: the message with the lines before it and the turn's stack (beside the
// field, sideways) and the reading room under the field (upright: the turn's line, the last blows or the stack picked).
// Where each goes is touchLayout.ts's; here are the pictures, kept from one draw to the next.
import { Container, Graphics, Sprite } from "pixi.js";
import { creaturePortrait } from "../assets.ts";
import { type GameText, WHITE, YELLOW } from "../text.ts";
import { label } from "../ui/kit.ts";
import { phoneSized } from "../ui/screen.ts";
import { SCREEN_W } from "./layout.ts";
import { tr, said, fmt, type Text } from "../i18n/index.ts";
import type { TurnCard } from "./touchLayout.ts";

/** The log's older lines: dimmer than the newest. */
const OLDER = [205, 190, 160] as const;

/** What a draw shows: the message, the battle's lines (newest first), auto combat's line, a tap that opens the whole log. */
interface Shown {
  hint: Text;
  log: Text[];
  autoOn: boolean;
  onOpenLog: (() => void) | null;
}

export class Reading {
  /** A room's ground, `w` x `h` (touchLayout.ts backing). */
  private readonly backing: (w: number, h: number) => Container;
  constructor(backing: (w: number, h: number) => Container) {
    this.backing = backing;
  }

  /**
   * The message's pictures kept from one draw to the next (2026-11-03: each pad move redrew the whole
   * reading room, every log line and the leather made again as new pictures, 0.2-0.7 s a move and the heap filling up
   * till the browser stopped to clear it). A label is drawn once for its words, colour and width; the rest is reused.
   */
  private kept = new Map<string, Container>();
  private keptNow = new Map<string, number>();
  private usedNow = new Set<string>();
  private keep<T extends Container>(key: string, make: () => T): T {
    // (The same words twice in one draw, a stack waiting two turns running: each its own.)
    const n = this.keptNow.get(key) ?? 0;
    this.keptNow.set(key, n + 1);
    const k = `${key}\u0002${n}`;
    let c = this.kept.get(k) as T | undefined;
    if (!c || c.destroyed) this.kept.set(k, (c = make()));
    this.usedNow.add(k);
    return c;
  }
  /** A label of the message, kept (keep()). */
  private keptLabel(t: Text, color: readonly [number, number, number], width: number): GameText {
    return this.keep(`${String(t)}\u0001${color.join()}\u0001${width}`, () => label(t, "medfont", color, "left", width));
  }

  /** The kept pictures forgotten (their boxes were destroyed with the layer). */
  forget() {
    this.kept.clear();
  }

  /** One draw: the `old` box goes, `make` builds the new one (side() or upright(), or nothing) out of the kept pictures. */
  draw(old: Container | null, make: () => Container | null): Container | null {
    // The kept pictures come out of the old box before it goes; the ones this draw doesn't use go after it.
    for (const c of this.kept.values()) if (!c.destroyed) c.parent?.removeChild(c);
    old?.destroy({ children: true });
    this.keptNow.clear();
    this.usedNow.clear();
    try {
      return make();
    } finally {
      for (const [k, c] of this.kept) {
        if (this.usedNow.has(k)) continue;
        this.kept.delete(k);
        if (!c.destroyed) c.destroy({ children: true });
      }
    }
  }

  /** Sideways: the message in a room `room` wide at text size `k`, the lines before it, then whose turn it is (`card`). */
  side(o: Shown & { card: TurnCard | null; room: number; k: number }): Container {
    const { room, k } = o;
    const width = Math.floor((room - 16) / k);
    const t = this.keptLabel(o.hint, WHITE, width);
    t.scale.set(k);
    t.position.set(8, 10);
    const box = new Container();
    let h = t.height + 18;
    // The lines before it, dimmer (EXTRAS battleLog: words, more than one; a tap opens the whole log).
    if (phoneSized() && o.onOpenLog) {
      const shown = String(o.hint);
      for (const l of o.log.filter((x) => !shown.includes(String(x).split("\n")[0])).slice(0, 2)) {
        const older = this.keptLabel(l, OLDER, width);
        older.scale.set(k);
        older.position.set(8, h - 6);
        box.addChild(older);
        h += older.height + 2;
      }
      const open = o.onOpenLog;
      const tap = new Graphics().rect(0, 0, room, h).fill({ color: 0, alpha: 0.001 });
      tap.label = "button: Battle log";
      tap.eventMode = "static";
      tap.on("pointertap", () => open());
      box.addChild(tap);
    }
    if (o.autoOn) {
      const a = this.keptLabel(tr("Auto combat: tap the field to stop."), YELLOW, width);
      a.scale.set(k);
      a.position.set(8, h - 4);
      box.addChild(a);
      h = a.y + a.height + 10;
    }
    // Whose turn it is, readable: the portrait with the count and name beside it, the stack's
    // numbers in this battle under them across the whole width.
    // (Under auto combat the AI moves them: no card, room for the line on how to take over.)
    const c = o.autoOn ? null : o.card;
    if (c) {
      const card = new Container();
      card.position.set(8, h);
      const head = label(fmt`${c.count} ${c.count === 1 ? said(c.creature.name) : said(c.creature.plural)}`, "medfont", YELLOW, "left", Math.floor((room - 72) / k));
      head.scale.set(k);
      head.position.set(54, Math.max(0, Math.round((48 - head.height) / 2)));
      const nums = label(said(c.numbers.replace("\n", "   ")), "medfont", WHITE, "left", width);
      nums.scale.set(k);
      nums.position.set(0, Math.max(50, head.height + 4));
      card.addChild(head, nums);
      void creaturePortrait(c.creature, "small").then((tex) => tex && !card.destroyed && card.addChild(Object.assign(new Sprite(tex), { width: 48, height: 48 })));
      h += nums.y + nums.height + 10;
      box.addChild(card);
    }
    box.addChildAt(this.keep(`backing ${room}x${Math.round(h)}`, () => this.backing(room, h)), 0);
    box.addChild(t);
    return box;
  }

  /**
   * Upright: the reading room between the field and the touchpad, `h` high and `W` wide to write in: the turn's line,
   * then the stack picked from a portrait (its card and what a second tap does) or the last blows, newest first.
   */
  upright(o: Shown & { picked: { card: TurnCard; note: Text } | null; W: number; h: number }): Container {
    const { W, h } = o;
    const k = 1.5;
    const box = new Container();
    box.addChild(this.keep(`backing ${SCREEN_W}x${h}`, () => this.backing(SCREEN_W, h)));
    let y = 6;
    const line = (t: Text, color: readonly [number, number, number]) => {
      const l = this.keptLabel(t, color, Math.floor((W - 24) / k));
      l.scale.set(k);
      l.position.set(12, y);
      box.addChild(l);
      y += l.height + 6;
    };
    const p = o.picked;
    if (p) {
      const c = p.card;
      const head = label(fmt`${c.count} ${c.count === 1 ? said(c.creature.name) : said(c.creature.plural)}`, "medfont", YELLOW, "left", Math.floor((W - 100) / k));
      head.scale.set(1.75);
      head.position.set(84, y + Math.max(0, Math.round((64 - head.height) / 2)));
      const pic = new Container();
      pic.position.set(12, y);
      void creaturePortrait(c.creature, "small").then((tex) => tex && !pic.destroyed && pic.addChild(Object.assign(new Sprite(tex), { width: 64, height: 64 })));
      box.addChild(pic, head);
      y += 72;
      line(said(c.numbers.replace("\n", "   ")), WHITE);
      if (p.note) line(p.note, YELLOW);
    } else {
      if (o.hint && !o.log.length) line(o.hint, WHITE);
      else if (o.hint) line(said(o.hint.split("\n")[0]), WHITE);
      if (o.autoOn) line(tr("Auto combat: tap the field to stop."), YELLOW);
      // The blows at the foot, near the thumb, the newest lowest (the owner); older ones above as they fit.
      let bottom = h - 6;
      // (Up to the first that doesn't fit: the lines above it are older still.)
      for (const [i, e] of o.log.entries()) {
        const r = this.keptLabel(e, i ? OLDER : WHITE, Math.floor((W - 24) / k));
        r.scale.set(k);
        if (bottom - r.height < y) break;
        bottom -= r.height;
        r.position.set(12, bottom);
        bottom -= 8;
        box.addChild(r);
      }
      // A tap on the lines: the whole battle's log (EXTRAS battleLog).
      const open = o.onOpenLog;
      if (open) {
        const tap = new Graphics().rect(0, 0, W, h).fill({ color: 0, alpha: 0.001 });
        tap.label = "button: Battle log";
        tap.eventMode = "static";
        tap.on("pointertap", () => open());
        box.addChild(tap);
      }
    }
    return box;
  }
}
