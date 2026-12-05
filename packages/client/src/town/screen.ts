// The original town screen: town picture with clickable buildings, the TOWNSCRN panel
// (garrison and visiting hero), and the original building windows. Layouts follow VCMI's
// CCastleInterface and friends.
//
// This file is the screen's shared state, opening and closing, keys, the pinch zoom and what is redrawn when; each
// layout is a part: scene.ts (the picture: buildings, masks, hover, click), panel.ts (the desktop's TOWNSCRN panel),
// sideButtons.ts (a tablet's big buttons beside it), phone.ts (what the phone arrangements share), phoneFrame.ts (the
// phone's frame, the default), phoneFloating.ts (EXTRAS townFloating), phoneLayout.ts (the phones' sizes, numbers
// only); heroSlot.ts (a hero's place, every layout) and barIcons.ts (the buttons' pictures).
import { wantsWarming, warm } from "../ui/warm.ts";
import { claimFKey } from "../feedback/index.ts";
import { centre, onLayout, phoneSized, screenSize, toGame } from "../ui/screen.ts";
import { onPinch } from "../touch.ts";
import {
  hallLevel,
  fortLevel,
  type AdventureAction,
  type AdventureState,
  type AdvObject,
  type ArmyRef,
  B,
  canPay,
  type World,
  buildingName,
  visitingHero, garrisonHero, upperArmy, townUpgrade, heroMoraleLuckParts, ownTowns } from "@heroes/core";
import { type Application, Container, Graphics, Sprite } from "pixi.js";
import { type GameText } from "../text.ts";
import { Modals } from "../ui/modals.ts";
import { extra } from "../settings.ts";
import { buildingClicked, buildingInfo, lastTownWindow, openTownWindow } from "./windows.ts";
import { massRecruit } from "./recruiting.ts";
import { type TownCtx, armyRef, buildingIcons } from "./townParts.ts";
import { type FrameTexture, textureCanvas } from "../assets.ts";
import { splitWindow } from "../ui/split.ts";
import { ArmyClicks } from "../ui/armyClicks.ts";
import { askedDismiss, stackWindow, upgradeText } from "../ui/stackWindow.ts";
import { type Text, said, tr, NONE } from "../i18n/index.ts";
import { steadyTick } from "../ui/frameRate.ts";
import { stackInfo } from "../ui/stackBreakdown.ts";
import { TownScene } from "./scene.ts";
import { TownPanel } from "./panel.ts";
import { TownSideButtons } from "./sideButtons.ts";
import { TownPhone } from "./phone.ts";
import { TownFrame } from "./phoneFrame.ts";
import { TownFloating } from "./phoneFloating.ts";
import { phoneLayout } from "./phoneLayout.ts";

export { preloadTown } from "./scene.ts";

export class TownScreen {
  readonly root = new Container();
  /** The scene and the panel, zoomed together by a pinch on touch screens. */
  readonly body = new Container();
  /** Phones: what fills the screen round the picture (the frame, or the picture's blurred copy). */
  readonly back = new Container();
  /** Phones: the picture's box (a zoomed picture stays in it). */
  readonly picMask = new Graphics();
  readonly scene = new Container();
  readonly panel = new Container();
  readonly outline = new Sprite();
  readonly modals: Modals;
  readonly app: Application;
  readonly send: (a: AdventureAction) => void;
  private townId = -1;
  /** A hero portrait picked to change places: the garrison one ("up") or the visiting one ("down"). */
  heroPick: "up" | "down" | null = null;
  /** The town on screen (its object id), or -1. */
  get objectId() {
    return this.townId;
  }
  /**
   * The original's town hotkeys (VCMI's keyBindingsConfig): B the hall, F the fort, G the mage
   * guild, T the tavern, M the market, L the blacksmith, Y the shipyard, R recruiting (HotA's
   * recruit-all), Space the heroes change places. True when the key did something.
   */
  private hotkey(key: string): boolean {
    const o = this.town();
    const t = o?.town;
    if (!o || !t) return false;
    const has = (id: number) => t.built.includes(id);
    const open = (id: number) => (has(id) ? void buildingClicked(this.ctx(), id) : undefined, true);
    switch (key.toLowerCase()) {
      case "b":
        return open(B.VILLAGE_HALL + Math.max(0, hallLevel(t.built)));
      case "f":
        return open(B.FORT + Math.max(0, fortLevel(t.built) - 1));
      case "g":
        return open([4, 3, 2, 1, 0].map((k) => B.MAGE_GUILD_1 + k).find(has) ?? B.MAGE_GUILD_1);
      case "t":
        return open(B.TAVERN);
      case "m":
        return open(B.MARKETPLACE);
      case "l":
        return open(B.BLACKSMITH);
      case "y":
        return open(B.SHIPYARD);
      case "r":
        if (fortLevel(t.built)) void massRecruit(this.ctx());
        return true;
      case " ":
        this.send({ type: "swapGarrison", town: o.id });
        return true;
      // The town list's previous / next town, round the list (VCMI's CCastleInterface::keyPressed: up / down select in
      // its CTownList; The owner's note 2026-11-22).
      case "arrowup":
      case "arrowdown": {
        const s = this.state;
        const w = this.world;
        if (!s || !w) return false;
        const towns = ownTowns(s, o.owner);
        const at = towns.findIndex((x) => x.id === o.id);
        const next = towns[(at + (key === "ArrowUp" ? -1 : 1) + towns.length) % towns.length];
        if (next && next.id !== o.id) void this.show(s, w, next.id);
        return true;
      }
      // VCMI's townOpenHero / townOpenHeroExchange: the visiting hero's screen (else the garrison's), the two heroes' exchange.
      case "h":
      case "e": {
        const s = this.state;
        const w = this.world;
        if (!s || !w) return false;
        const visiting = visitingHero(s, w, o);
        const garrison = garrisonHero(s, o);
        if (key.toLowerCase() === "h" && (visiting ?? garrison)) this.onHero?.((visiting ?? garrison)!.id, this.modals);
        if (key.toLowerCase() === "e" && visiting && garrison) this.onExchange?.(garrison.id, visiting.id, this.modals);
        return true;
      }
    }
    return false;
  }

  /**
   * A controller's L1 / R1 over the town's windows (2026-11-16: "shoulder navigate between key buildings like
   * tabs", so the tavern, then the market, then building need no hunting on the picture): the next built one after
   * the window shown last, through the original's own hotkeys.
   */
  tab(step: 1 | -1) {
    const open = this.tabList();
    const at = open.findIndex((x) => x.kind === lastTownWindow);
    const from = at >= 0 ? at : step > 0 ? -1 : open.length;
    const next = open[(from + step + open.length) % open.length];
    // (In place of the window open now, which stays until this one shows: Modals.swap.)
    if (next) this.modals.swap(() => void this.hotkey(next.key));
  }

  /** Those tabs: the town's built buildings with a window of their own, in the order L1 / R1 page through them. */
  private tabList(): { kind: string; key: string; label: Text; id: number }[] {
    const t = this.town()?.town;
    if (!t) return [];
    const has = (id: number) => t.built.includes(id);
    const guild = [4, 3, 2, 1, 0].find((k) => has(B.MAGE_GUILD_1 + k)) ?? -1;
    const tabs: [string, string, Text, boolean, number][] = [
      ["hall", "b", tr("Town hall"), true, B.VILLAGE_HALL + Math.max(0, hallLevel(t.built))],
      ["fort", "f", tr("Fort"), fortLevel(t.built) > 0, B.FORT + Math.max(0, fortLevel(t.built) - 1)],
      ["mageGuild", "g", tr("Mage guild"), guild >= 0, B.MAGE_GUILD_1 + guild],
      ["market", "m", tr("Marketplace"), has(B.MARKETPLACE), B.MARKETPLACE],
      ["tavern", "t", tr("Tavern"), has(B.TAVERN), B.TAVERN],
      ["blacksmith", "l", tr("Blacksmith"), has(B.BLACKSMITH), B.BLACKSMITH],
      ["shipyard", "y", tr("Shipyard"), has(B.SHIPYARD), B.SHIPYARD],
    ];
    return tabs.filter((x) => x[3]).map(([kind, key, label, , id]) => ({ kind, key, label, id }));
  }

  /** The tab row while one of those windows is up (a controller draws it on the window's top edge), else null. */
  tabs(): { label: string; on: boolean; image?: string }[] | null {
    if (!this.modals.open || !openTownWindow) return null;
    const list = this.tabList();
    if (!list.some((x) => x.kind === openTownWindow)) return null;
    const pic = this.tabPicture();
    return list.map((x) => ({ label: x.label, on: x.kind === openTownWindow, image: pic(x.id) }));
  }
  /**
   * The tabs' pictures: each building's own from the hall's icons (2026-11-22: "make the tabs on top a bit
   * prettier ... use symbols rather than words"), made once per town; none until they have loaded.
   */
  private tabPictures: { town: number; urls: Map<number, string | undefined>; icon: ((id: number) => FrameTexture | undefined) | null } | null = null;
  private tabPicture(): (id: number) => string | undefined {
    const o = this.town();
    if (!o) return () => undefined;
    if (this.tabPictures?.town !== o.id) {
      const own: NonNullable<typeof this.tabPictures> = { town: o.id, urls: new Map(), icon: null };
      this.tabPictures = own;
      void buildingIcons(o).then((f) => void (own.icon = f)).catch(() => {});
    }
    const p = this.tabPictures;
    return (id) => {
      if (!p.icon) return undefined;
      if (!p.urls.has(id)) {
        const t = p.icon(id)?.texture;
        p.urls.set(id, t ? textureCanvas(t).toDataURL() : undefined);
      }
      return p.urls.get(id);
    };
  }

  /** The town on screen, as the last state has it. */
  town(): AdvObject | undefined {
    return this.townId >= 0 ? this.state?.objects[this.townId] : undefined;
  }
  private builtKey = "";
  state: AdventureState | null = null;
  world: World | null = null;
  /** The desktop panel's status bar (panel.ts). */
  status: GameText | null = null;
  /** Garrison (0) and visiting hero (1): picked stacks, moves, splits. */
  readonly army = new ArmyClicks({
    armies: () => {
      const o = this.town();
      if (!o || !this.state || !this.world) return [];
      return [upperArmy(this.state, o), visitingHero(this.state, this.world, o)?.army ?? []];
    },
    move: (from, to, count) => this.send({ type: "moveStack", town: this.townId, from: armyRef(from), to: armyRef(to), count }),
    split: (creature, left, right, minLeft, quick) => (this.world ? splitWindow(this.modals, Math.max(0, this.town()?.owner ?? 0), this.world.creatures[creature], left, right, minLeft, quick) : Promise.resolve(null)),
    details: (ref) => {
      const o = this.town();
      if (o) void this.stackWindow(o, armyRef(ref));
    },
    info: (ref) => {
      const o = this.town();
      return o ? this.stackInfoOf(o, armyRef(ref))?.info : undefined;
    },
    // The visiting hero, and a garrison hero, can't be left without an army.
    keepsOne: (who) => who === 1 || (!!this.state && !!this.town() && !!garrisonHero(this.state, this.town()!)),
    dismiss: (ref) => askedDismiss(this.modals, Math.max(0, this.town()?.owner ?? 0), this.dismissOf(armyRef(ref))),
  });
  /** Windows that want to redraw when the state changes (the marketplace). */
  private listeners = new Set<() => void>();
  /** The town screen closed (the town's object id). */
  onClose: ((townId: number) => void) | null = null;
  /** A hero's screen over the town (a click on the picked portrait, H), in the town's window layer. */
  onHero: ((heroId: number, modals: Modals) => void) | null = null;
  /** The player at the screen (the town may be an ally's). */
  viewer: (() => number) | null = null;
  /** The two heroes' exchange window (E, as the original's town). */
  onExchange: ((a: number, b: number, modals: Modals) => void) | null = null;

  // The parts.
  private readonly picture = new TownScene(this, {
    clicked: (id) => void buildingClicked(this.ctx(), id),
    info: (id) => void buildingInfo(this.ctx(), id, true),
  });
  private readonly desktop = new TownPanel(this);
  private readonly side = new TownSideButtons(this);
  readonly phone = new TownPhone(this);
  readonly frame = new TownFrame(this);
  readonly floating = new TownFloating(this);

  constructor(app: Application, _host: HTMLElement, send: (a: AdventureAction) => void) {
    this.app = app;
    this.send = send;
    this.body.addChild(this.scene, this.outline, this.panel);
    this.root.addChild(this.back, this.body, this.touch, this.picMask);
    // Touch screens: two fingers zoom into the town (1x to 2.5x) and move it about.
    let last: { x: number; y: number } | null = null;
    onPinch(
      (ratio, cx, cy) => {
        const p = this.root.toLocal(toGame(cx, cy));
        const base = this.baseView();
        const z = Math.max(base.k, Math.min(2.5 * base.k, this.body.scale.x * ratio));
        const from = last ?? p;
        const lx = (from.x - this.body.x) / this.body.scale.x;
        const ly = (from.y - this.body.y) / this.body.scale.y;
        this.body.scale.set(z);
        this.body.position.set(z === base.k ? base.x : p.x - lx * z, z === base.k ? base.y : p.y - ly * z);
        last = p;
      },
      () => ((last = null), this.stopGlide()),
      () => this.open && !this.modals.open,
    );
    onLayout(() => {
      this.resetView();
      if (this.state && this.townId >= 0) void this.drawTouch();
    });
    this.root.visible = false;
    this.root.zIndex = 500;
    centre(this.root);
    this.modals = new Modals(app);
    steadyTick(app, this.picture.tick);
    window.addEventListener("keydown", (e) => {
      if (!this.open || this.modals.open) return;
      if (e.target instanceof Element && e.target.closest("textarea, input, select")) return;
      if (e.key === "Escape" || e.key === "Enter") {
        e.preventDefault();
        this.close();
      } else if (e.shiftKey && (e.key === "F" || e.code === "KeyF")) return; // Shift+F: Feedback (feedback/keys.ts)
      else if (!e.ctrlKey && !e.metaKey && !e.altKey && (this.army.quickKey(e.key) || this.hotkey(e.key))) e.preventDefault();
    });
    // F is the Fort here, as the original: Feedback is Shift+F on this screen.
    claimFKey(() => this.open && !this.modals.open);
  }

  get open() {
    return this.root.visible;
  }

  async show(s: AdventureState, w: World, townId: number) {
    this.townId = townId;
    this.root.visible = true;
    this.resetView();
    this.army.selected = null;
    // Dev: click a building by id from the console / scripts.
    // (A name works too: the first building whose name starts with it, the UI catalog's way to open a page.)
    if (import.meta.env.DEV)
      Object.assign(window, {
        __townClick: (id: number | string) => {
          const o = this.state?.objects[this.townId];
          const hit = typeof id === "number" ? id : this.picture.hits.find((h) => this.world && o && buildingName(this.world, o, h.id).toLowerCase().startsWith(id.toLowerCase()))?.id;
          return this.open && hit !== undefined ? buildingClicked(this.ctx(), hit) : undefined;
        },
      });
    // (Drawn before it is shown, its new pictures sent to the graphics card a few a frame, ui/warm.ts: a town's first
    // opening stalled a slow device for the frame that sent them all, the owner 2026-11-21 on his phone.)
    this.root.renderable = false;
    try {
      await this.render(s, w);
      if (this.open && wantsWarming(this.app, this.root)) await warm(this.app, this.root, 1500);
    } finally {
      this.root.renderable = true;
    }
  }
  /** Opens building `id`'s window as a click on it would (the UI catalog's views of the towns' windows). */
  openBuilding(id: number) {
    return buildingClicked(this.ctx(), id);
  }

  close() {
    if (!this.open) return;
    this.stopGlide();
    this.root.visible = false;
    const id = this.townId;
    this.townId = -1;
    this.listeners.clear();
    this.onClose?.(id);
  }

  /** Called with every state update while open. */
  async render(s: AdventureState, w: World) {
    this.state = s;
    this.world = w;
    const o = s.objects[this.townId];
    if (!o?.town || o.owner < 0) return this.close();
    const key = `${o.subid}:${o.town.built.join(",")}:${o.owner}`;
    if (key !== this.builtKey) {
      this.builtKey = key;
      await this.picture.draw(o);
    }
    await this.desktop.draw(s, w, o);
    await this.drawTouch();
    for (const l of this.listeners) l();
  }

  private baseView() {
    if (!phoneSized()) return { k: 1, x: 0, y: 0 };
    const l = phoneLayout();
    return { k: l.k, x: l.picX, y: l.picY };
  }
  /**
   * Phones: the view that shows a box of the picture (the scene's pixels) big in the picture's box, the picture still
   * covering the whole box (a new building's moment, scene.ts).
   */
  viewOf(r: { x: number; y: number; width: number; height: number }) {
    const base = this.baseView();
    const W = 800 * base.k;
    const H = 374 * base.k;
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
    const k = clamp(Math.min((0.7 * W) / r.width, (0.7 * H) / r.height), base.k, 2.2 * base.k);
    return {
      k,
      x: Math.round(clamp(base.x + W / 2 - (r.x + r.width / 2) * k, base.x + W - 800 * k, base.x)),
      y: Math.round(clamp(base.y + H / 2 - (r.y + r.height / 2) * k, base.y + H - 374 * k, base.y)),
    };
  }
  /** The view now (the picture's zoom and place). */
  view() {
    return { k: this.body.scale.x, x: this.body.x, y: this.body.y };
  }
  private glideGen = 0;
  /** A glide under way stops where it is (a finger took the picture, the layout changed, the town closed). */
  stopGlide() {
    this.glideGen++;
  }
  /**
   * The picture glides to a view over `ms`, eased in and out. Resolves true when it got there, false when it was
   * stopped on the way (stopGlide).
   */
  glide(to: { k: number; x: number; y: number }, ms: number): Promise<boolean> {
    const gen = ++this.glideGen;
    const from = this.view();
    let t = 0;
    return new Promise((resolve) => {
      const step = (tk: { deltaMS: number }) => {
        if (gen !== this.glideGen || this.root.destroyed || !this.open) {
          this.app.ticker.remove(step);
          return resolve(false);
        }
        t = Math.min(ms, t + tk.deltaMS);
        const u = t / ms;
        const e = u * u * (3 - 2 * u);
        const k = from.k + (to.k - from.k) * e;
        this.body.scale.set(k);
        this.body.position.set(from.x + (to.x - from.x) * e, from.y + (to.y - from.y) * e);
        if (t < ms) return;
        this.app.ticker.remove(step);
        resolve(true);
      };
      this.app.ticker.add(step);
    });
  }
  private resetView() {
    this.stopGlide();
    const v = this.baseView();
    this.body.scale.set(v.k);
    this.body.position.set(v.x, v.y);
    this.panel.visible = v.k === 1 && !phoneSized();
    this.back.visible = phoneSized();
    this.body.mask = phoneSized() ? this.picMask : null;
    // (No longer a mask, its white box would draw itself over the town, as after a phone's layout gives way to a
    // desktop's: emptied; the phone's layout draws it again.)
    if (!phoneSized()) this.picMask.clear();
  }

  /** Touch layout: big buttons for the town's main buildings left of the screen, towns and leave right. */
  touch = new Container();
  /** The one of `touch` on screen (a phone's town is drawn whole off screen, then swapped in). */
  touchShown = this.touch;
  private touchGen = 0;
  private touchKey = "";
  /** The touch buttons' draw under way (one at a time: drawTouch). */
  private touchDrawing: Promise<void> = Promise.resolve();
  /**
   * The touch buttons (phones: the whole frame), drawn again. One draw at a time: a draw fills `this.touch` (and the
   * backdrop, the picture's box) as it goes, so a second one started meanwhile (the phone turned while the town was
   * being drawn) took the first one's pieces too (2026-10-26: the sideways town's panels left on the upright
   * screen, no picture). The newest waits for the one drawing; the ones between are dropped.
   */
  async drawTouch() {
    const gen = ++this.touchGen;
    await this.touchDrawing;
    if (gen !== this.touchGen || this.root.destroyed) return;
    let done = () => {};
    this.touchDrawing = new Promise<void>((r) => (done = r));
    try {
      await this.drawTouchNow();
    } finally {
      done();
    }
  }

  /**
   * What the touch layouts show, as one key: they are drawn again only when it changes (the town, the heroes and
   * the picked one, the picked stack, the layout, the treasury, what is built, the resources; on phones the armies
   * and the creatures to recruit too).
   */
  private touchDrawKey(): string {
    const s = this.state;
    const o = s?.objects[this.townId];
    const room = screenSize.ox;
    // Redrawn when anything shown changes (on phones the armies and the creatures to recruit too).
    const shown = o?.town && s && this.world && phoneSized() ? JSON.stringify([upperArmy(s, o), garrisonHero(s, o)?.type, visitingHero(s, this.world, o)?.type, visitingHero(s, this.world, o)?.army, o.town.available]) : "";
    const pair = o && s && this.world ? `${garrisonHero(s, o)?.id}/${visitingHero(s, this.world, o)?.id}` : "";
    return `${pair}:${this.heroPick}:${JSON.stringify(this.army.selected)}:${extra("townFloating")}:${room}:${screenSize.css}:${screenSize.touch}:${phoneSized()}:${this.phone.treasuryOpen}:${this.townId}:${o?.town?.built.join(",")}:${o ? s?.players[o.owner]?.resources.join(",") : ""}:${shown}`;
  }

  private async drawTouchNow() {
    const s = this.state;
    const o = s?.objects[this.townId];
    const key = this.touchDrawKey();
    if (key === this.touchKey) return;
    this.touchKey = key;
    // Phones: the frame drawn whole off screen and swapped in at once (2026-10-26: "for a moment I saw the black
    // background version"), the old one shown meanwhile.
    if (s && o?.town && screenSize.touch && phoneSized()) return this.phone.drawWhole(o.owner);
    this.touch.removeChildren().forEach((c) => c.destroy({ children: true }));
    if (!s || !o?.town || !screenSize.touch) return;
    await this.side.draw(s, o);
  }

  ctx(): TownCtx {
    return {
      modals: this.modals,
      player: Math.max(0, this.state?.objects[this.townId]?.owner ?? 0),
      viewer: this.viewer?.(),
      state: () => this.state!,
      world: () => this.world!,
      town: () => this.state!.objects[this.townId],
      send: this.send,
      listen: (fn) => {
        this.listeners.add(fn);
        return () => this.listeners.delete(fn);
      },
      say: (t) => this.setStatus(said(t)),
      goTo: (id) => this.state && this.world && void this.show(this.state, this.world, id),
    };
  }

  setStatus(text: Text) {
    if (this.status) this.status.value = text;
    // (For the help-text probe.)
    if (import.meta.env.DEV) Object.assign(window, { __status: text });
  }

  /** A stack of the garrison or the visiting hero, and what its window and pop-up show (its hero's numbers). */
  private stackInfoOf(o: AdvObject, ref: ArmyRef) {
    const s = this.state;
    const w = this.world;
    if (!s || !w) return null;
    const hero = visitingHero(s, w, o);
    const stack = (ref.who === "garrison" ? upperArmy(s, o) : hero?.army)?.[ref.slot];
    const c = stack && w.creatures[stack.creature];
    if (!stack || !c) return null;
    const owner = ref.who === "hero" ? hero : garrisonHero(s, o);
    return { hero, c, info: { count: stack.count, ...(owner ? stackInfo(owner, c, w.data, heroMoraleLuckParts(s, w, owner)) : {}) } };
  }

  /** A stack's window: the creature card, and Upgrade with its price when this town (or the hero's specialty) allows. */
  private async stackWindow(o: AdvObject, ref: ArmyRef) {
    const s = this.state;
    const w = this.world;
    const st = this.stackInfoOf(o, ref);
    if (!s || !w || !st) return;
    const { hero, c, info } = st;
    const player = Math.max(0, o.owner);
    const up = townUpgrade(s, w, o, ref.who, ref.slot);
    const to = up?.to;
    const cost = up?.cost ?? null;
    // (The hero in the gate pays for its own stacks: an ally's guest from its own player's gold.)
    const res = s.players[ref.who === "hero" ? (hero?.owner ?? o.owner) : o.owner]?.resources ?? [];
    const afford = !!cost && canPay(cost, res);
    const priceText = cost ? upgradeText(w.creatures[to!], cost) : NONE;
    await stackWindow(this.modals, player, c, {
      info,
      upgrade: cost ? { text: priceText, cost, afford, apply: () => this.send({ type: "upgradeInTown", town: o.id, who: ref.who, slot: ref.slot }) } : undefined,
      dismiss: this.dismissOf(ref),
    });
  }

  /** Dismissing a stack of the town's rows: a hero's last stack stays (the garrison's may all go). */
  private dismissOf(ref: ArmyRef): (() => void) | undefined {
    const o = this.town();
    if (!o || !this.state || !this.world) return undefined;
    const hero = visitingHero(this.state, this.world, o);
    const army = ref.who === "garrison" ? upperArmy(this.state, o) : (hero?.army ?? []);
    const owner = ref.who === "hero" ? hero : garrisonHero(this.state, o);
    if (!army[ref.slot] || (owner && army.filter((a) => a).length <= 1)) return undefined;
    return () => this.send(owner ? { type: "dismissStack", hero: owner.id, slot: ref.slot } : { type: "dismissStack", town: o.id, slot: ref.slot });
  }
}
