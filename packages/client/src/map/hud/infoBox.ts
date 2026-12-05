// The adventure screen's info box (VCMI's CInfoBar), 176 x 166 in the panel's lower right: the selected hero (its
// army rearranged in place) or town, else the game's status; the date and the status stepped through by clicks; the
// new day's picture; what was just picked up; the mover's crest and the hourglass while others move. The HUD
// (map/hud.ts) places `box` and tells it what is selected; everything the box shows and remembers is here.
import { hallLevel, upperArmy, type AdventureState, type CreatureStats, type Hero, allied } from "@heroes/core";
import { Container, Rectangle, Sprite, type Texture } from "pixi.js";
import { loadDef, loadImage } from "../../assets.ts";
import { tr, said, fmt, type Text, fallback } from "../../i18n/index.ts";
import { extra } from "../../settings.ts";
import { GameText, WHITE, YELLOW } from "../../text.ts";
import type { ArmyClicks } from "../../ui/armyClicks.ts";
import { gameTexts } from "../../ui/highScores.ts";
import { DefButton, helpRow } from "../../ui/kit.ts";
import { heroQuickView, townQuickView } from "../../ui/quickView.ts";
import type { FollowShown } from "../follow.ts";
import { newDayCard } from "../newDay.ts";
import { othersMove, playFrames, whoseTurn } from "./whoseTurn.ts";

/**
 * The info box's 176x166 pictures (ADSTATHR, ADSTATCS, ADSTATIN...): where the frame's leather recess has
 * them (AdvMap.pcx's leather there is the same pixels as theirs at exactly this point).
 */
const INFO = { x: 613, y: 399, w: 176, h: 166 };

/** What the box asks of the HUD it sits in, each time it draws. */
export interface InfoBoxHost {
  /** An ally's turn followed (map/follow.ts), or none. */
  follow(): FollowShown | null;
  onFollow(): void;
  /** A click on the selected hero's view (EXTRAS infoBoxHero). */
  onHero(): void;
  creatures(): CreatureStats[];
  moraleLuck(h: Hero): { morale: number; luck: number } | undefined;
  /** The selected hero's army in the box: picked stacks and their moves. */
  army(): ArmyClicks | null;
  /** The status bar's line (the box's help without a popup). */
  say(text: Text): void;
}

export class InfoBox {
  /** Where the box is drawn (the HUD puts it in its lower panel). */
  readonly box = Object.assign(new Container(), { label: "panel: selected hero or town (portrait, army)" });
  private readonly host: InfoBoxHost;
  constructor(host: InfoBoxHost) {
    this.host = host;
  }

  /** Until when the new day's animation plays in the info bar. */
  private dayUntil = 0;
  private lastInfo: [AdventureState, number, number, number, boolean] | null = null;
  /** The info bar again, as last drawn (after the army changed). */
  redraw() {
    if (this.lastInfo) void this.draw(...this.lastInfo);
  }

  /** The box stepped by clicks: the game's status, then the date, each for three seconds (VCMI's CInfoBar). */
  private statusView: "game" | "date" | null = null;
  private statusUntil = 0;
  private cycle() {
    const now = performance.now();
    const showing = now < this.statusUntil ? this.statusView : null;
    this.statusView = showing === null ? "game" : showing === "game" ? "date" : null;
    this.statusUntil = this.statusView ? now + 3000 : 0;
    this.redraw();
    if (this.statusView) {
      const until = this.statusUntil;
      setTimeout(() => until === this.statusUntil && this.redraw(), 3050);
    }
  }

  /** Until when, and what, the info bar shows of something picked up. */
  private compUntil = 0;
  private comps: { comps: { texture: Texture; caption: Text }[]; text: Text } | null = null;

  showComponents(comps: { texture: Texture; caption: Text }[], text: Text, ms = 3000) {
    this.comps = { comps, text };
    this.compUntil = performance.now() + ms;
    this.redraw();
    setTimeout(() => performance.now() >= this.compUntil && this.redraw(), ms + 50);
  }

  /** The original's new day in the info bar: NEWDAY (or NEWWEEKn on a Monday) and "Day n" / "Week n", 1.5 s. */
  showNewDay(s: AdventureState) {
    this.dayUntil = performance.now() + 1500;
    if (this.lastInfo) void this.draw(...this.lastInfo);
    setTimeout(() => this.lastInfo && void this.draw(...this.lastInfo), 1600);
    void s;
  }

  /** The game's status in the info box (VCMI's VisibleGameStatusInfo): towns by hall, allies' and enemies' flags. */
  private async gameStatus(c: Container, s: AdventureState, me: number) {
    c.addChild(new Sprite(await loadImage("adstatin.pcx")));
    const [halls, flags, texts] = await Promise.all([loadDef("itmtl.def"), loadDef("itgflags.def"), gameTexts()]);
    const count = [0, 0, 0, 0];
    for (const o of s.objects) {
      if (!o.town || o.removed || o.owner !== me) continue;
      const level = hallLevel(o.town!.built);
      if (level >= 0) count[level]++;
    }
    count.forEach((n, i) => {
      const f = halls.get(0)?.[i];
      if (f) c.addChild(Object.assign(new Sprite(f.texture), { x: 6 + 42 * i, y: 11 }));
      if (!n) return;
      const l = new GameText("smalfont", [...WHITE] as [number, number, number], "center", 40);
      l.value = said(String(n));
      // (VCMI's VisibleGameStatusInfo: CENTER labels on 26 + 42 per hall, 64.)
      l.centreOn(26 + 42 * i, 64);
      c.addChild(l);
    });
    const players = s.players.filter((p) => p.alive).map((p) => p.color);
    const rows: [string, number[], number][] = [
      [texts.general[390] || fallback("Allies"), players.filter((p) => p === me || allied(s, me, p)), 106],
      [texts.general[391] || fallback("Enemies"), players.filter((p) => p !== me && !allied(s, me, p)), 136],
    ];
    for (const [name, who, y] of rows) {
      const l = new GameText("smalfont", [...WHITE] as [number, number, number]);
      l.value = fmt`${said(name)}:`;
      l.position.set(10, y);
      c.addChild(l);
      let x = 10 + l.width + 4;
      for (const p of who) {
        const f = flags.get(0)?.[p];
        if (!f) continue;
        c.addChild(Object.assign(new Sprite(f.texture), { x, y: y - 4 }));
        x += f.texture.width;
      }
    }
  }

  /**
   * The date in the info box (VCMI's VisibleDateInfo): the day's own picture (NEWDAY, or NEWWEEKn
   * on the first day of a week) and "Day n" / "Week n" over it, in the game's own words.
   */
  private async dateView(c: Container, s: AdventureState, anim: (frames: { texture: Texture; x?: number; y?: number }[], x: number, y: number, ms: number, once?: boolean) => Sprite) {
    const card = newDayCard(s.day);
    const [frames, texts] = await Promise.all([
      loadDef(card.def)
        .catch(() => loadDef("newday.def"))
        .then((d) => (d.get(0) ?? []) as { texture: Texture }[]),
      gameTexts(),
    ]);
    c.addChild(anim(frames, 1, 0, 180, true));
    // (Centred on the box's middle, 31 down, as a CENTER label.)
    const txt = new GameText("medfont", [...WHITE] as [number, number, number]);
    txt.value = fmt`${card.newWeek ? texts.general[63] || fallback("Week") : texts.general[64] || fallback("Day")} ${card.n}`;
    txt.centreOn(Math.floor(INFO.w / 2), 31);
    c.addChild(txt);
  }

  /** Info bar: the selected hero (or town), else the date; the hourglass while others move. */
  async draw(s: AdventureState, me: number, selected: number, selectedTown: number, myTurn: boolean) {
    this.lastInfo = [s, me, selected, selectedTown, myTurn];
    // (Each drawing waits for its pictures; one begun earlier must not land on top of a later one: the hero's view,
    // begun as the step ended, came in after the pile just picked up and hid it until the next step. A player 2026-11-21.)
    const turn = ++this.drawing;
    const c = new Container();
    c.position.set(INFO.x, INFO.y);
    const h: Hero | undefined = s.heroes[selected];
    const t = selectedTown >= 0 ? s.objects[selectedTown] : undefined;
    const anim = playFrames;
    if (myTurn && this.comps && performance.now() < this.compUntil) {
      // Something picked up (VCMI's VisibleComponentInfo): ADSTATOT, the line, up to two pictures with captions.
      const { comps, text } = this.comps;
      c.addChild(Object.assign(new Sprite(await loadImage("adstatot.pcx")), { x: 0, y: 0 }));
      let top = 8;
      if (text) {
        const line = new GameText("smalfont", [...WHITE] as [number, number, number], "center", INFO.w - 16);
        line.value = text;
        line.position.set(8, top);
        c.addChild(line);
        top += line.height + 4;
      }
      const shown = comps.slice(0, 2);
      const slot = INFO.w / Math.max(1, shown.length);
      shown.forEach((p, i) => {
        const pic = new Sprite(p.texture);
        const k = Math.min(1, 80 / p.texture.width, (INFO.h - top - 20) / p.texture.height);
        pic.scale.set(k);
        pic.position.set(Math.round(i * slot + (slot - pic.width) / 2), top + Math.round((INFO.h - top - 20 - pic.height) / 2));
        c.addChild(pic);
        const cap = new GameText("smalfont", [...WHITE] as [number, number, number], "center", slot);
        cap.value = p.caption;
        cap.position.set(i * slot, INFO.h - 18);
        c.addChild(cap);
      });
    } else if (myTurn && this.statusView === "game" && performance.now() < this.statusUntil) {
      await this.gameStatus(c, s, me);
    } else if (myTurn && performance.now() < this.dayUntil) {
      await this.dateView(c, s, anim);
    } else if (othersMove(s, me, myTurn)) {
      // Others' turn: the mover's crest and the hourglass (hud/whoseTurn.ts). Not once the game is over: the box keeps
      // the hero, town or date under the victory message.
      c.addChild(new Sprite(await loadImage("adstatnx.pcx")));
      const { crest, glass } = await whoseTurn(s, me);
      if (crest) c.addChild(crest).position.set(20, 51);
      c.addChild(glass).position.set(99, 51);
      // Beyond the original (allies' turns, map/follow.ts): what the ally followed is doing, and a
      // click lets go of following (a free camera) or takes it up again.
      const f = this.host.follow();
      if (f) {
        const line = (value: Text, y: number, color: readonly [number, number, number]) => {
          const t = new GameText("smalfont", [...color] as [number, number, number], "center", INFO.w - 12);
          t.value = value;
          t.position.set(6, y);
          c.addChild(t);
        };
        if (f.caption) line(f.caption, 114, WHITE);
        line(f.following ? tr("Following") : tr("Click to follow"), 140, f.following ? WHITE : YELLOW);
        c.label = "button: Follow allies' turns";
        c.cursor = "pointer";
        c.on("pointertap", () => this.host.onFollow());
      }
    } else if (h && !h.removed && h.owner === me && selectedTown < 0 && !(this.statusView === "date" && performance.now() < this.statusUntil)) {
      // The selected hero (VCMI's CInteractableHeroTooltip): as the right-click view, and its army can be rearranged here.
      const army = this.host.army();
      const tip = await heroQuickView(h, me, this.host.creatures(), null, { background: "adstathr.pcx", margin: false, moraleLuck: this.host.moraleLuck(h), army: army ? { clicks: army, changed: () => this.redraw() } : undefined });
      // Beyond the original: a click anywhere but the army opens the hero screen (the original's
      // own click steps through the box's views, which is what the classic interface keeps).
      if (extra("infoBoxHero")) {
        tip.eventMode = "static";
        tip.cursor = "pointer";
        tip.hitArea = new Rectangle(0, 0, INFO.w, INFO.h);
        tip.on("pointertap", () => this.host.onHero());
      }
      c.addChild(tip);
    } else if (t?.town && !(this.statusView === "date" && performance.now() < this.statusUntil)) {
      // (Our own town: its upper row can be rearranged here, as the hero's army above.)
      const army = t.owner === me ? this.host.army() : null;
      c.addChild(await townQuickView(t, me, this.host.creatures(), upperArmy(s, t), { background: "adstatcs.pcx", margin: false, army: army ? { clicks: army, changed: () => this.redraw() } : undefined }));
    } else if (this.statusView === "date" && performance.now() < this.statusUntil) {
      // The date, as the click cycle's second step: the day's own picture and its number
      // (VCMI's VisibleDateInfo, the same view a new day shows).
      await this.dateView(c, s, anim);
    } else {
      // Nothing selected: the game's status, as VCMI's CInfoBar::showSelection does.
      await this.gameStatus(c, s, me);
    }
    // A click on the box (but the hero's, which opens the hero screen) steps through the game's
    // status and the date, as VCMI's CInfoBar. The box always takes the pointer, so a right-click
    // anywhere in it (even over the hero view) reaches the help below.
    c.eventMode = "static";
    c.hitArea = new Rectangle(0, 0, INFO.w, INFO.h);
    if (myTurn && !c.children.some((x) => x.eventMode === "static")) {
      c.cursor = "pointer";
      c.on("pointertap", () => this.cycle());
    }
    // Right-click: the original's own help for the status window (HELP.TXT 292), in a popup while held.
    c.on("rightdown", async (e) => {
      const text = helpRow(292)?.help || (await gameTexts()).general[109] || tr("The info box: the selected hero or town, the date, or what was just found.");
      if (DefButton.showHelp) DefButton.showHelp(text, e.global.x, e.global.y);
      else this.host.say(text);
    });
    if (turn !== this.drawing) return c.destroy({ children: true });
    this.box.removeChildren().forEach((x) => x.destroy({ children: true }));
    this.box.addChild(c);
  }
  /** The count of drawings begun: only the latest one is put up. */
  private drawing = 0;
}
