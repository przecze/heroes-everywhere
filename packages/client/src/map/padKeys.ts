// HotA's buttons on a controller (the platform's controller layer is pad/index.ts): on each screen the
// face buttons and shoulders press the original's own hotkeys (VCMI's keyBindingsConfig, as map/input.ts, the battle's
// and the town's onKey read them), the second layer (L2 held) the rest; each names the on-screen button it stands
// for, so its glyph is drawn beside it. The buttons go by where they sit (pad/buttons.ts): south clicks, west is the
// right click (the info popups), east is Back: those three are the platform's.
import type { Application, Container } from "pixi.js";
import { DefButton } from "../ui/kit.ts";
import { tr } from "../i18n/index.ts";
import { type PadBinding, type PadGame, cursorAt, focusInto, padHighlight, pressKey } from "../pad/index.ts";
import { popupsBeside } from "../ui/blocks/popupPlace.ts";
import { screenSize } from "../ui/screen.ts";
import { Modals } from "../ui/modals.ts";
import { hexAtPoint, hexCenter } from "../battle/layout.ts";
import { AdvCursor } from "../advCursor.ts";
import { heldArtifact } from "../cursors.ts";

/** What the adventure map's page says of itself (map/input.ts sets it): where the player is, and its view to move. */
export interface MapPadHooks {
  context(): "map" | "world" | "town" | "battle" | "tactics" | "window" | "loading";
  /** The right stick over the map: the view moves (map pixels a second at full tilt, scaled by the tilt). */
  look?(x: number, y: number, dt: number): boolean;
  /** The left stick on the map: the view slides by it; where the aim stands (game px, the view's middle), or null off the map. */
  steer?(x: number, y: number, dt: number): { x: number; y: number } | null;
  /** A step of the map's zoom, in or out (the camera's own steps, as keypad + / -). */
  zoom?(d: -1 | 1): void;
  /** The selected hero's screen. */
  openHero?(): void;
  /** The town screen's root while one is open (the d-pad's focus walks its buttons). */
  town?(): Container | null;
  /** The town's next (1) or previous (-1) building window, as tabs (TownScreen.tab). */
  townTab?(step: 1 | -1): void;
  /** What stands under the map's aim is worth its info window by itself: monsters, another player's hero or town. */
  worthInfo?(clientX: number, clientY: number): boolean;
  /** The battle on screen: its field's root (hex centres are in its own px), and whose go it is when it is ours (`turn`, a new one for each go; the stack's hex), else "". */
  battle?(): { root: Container; turn: string; hex: number; standOn?(hex: number): boolean } | null;
  /**
   * The map's aim: what a click there would do (the adventure cursor's kind), whether a thing with an info window
   * stands there, and for a town of ours with a hero picked the two things to do with it.
   */
  mapAim?(clientX: number, clientY: number): { kind: number; info: boolean; town: { walkIn(): void; open(): void } | null } | null;
  /** What ✕ would do at the battle's aim, as the combat cursor there says it, and whether a stack stands there. */
  battleAim?(): { does: "move" | "attack" | "shoot" | "cast" | "heal" | null; stack: boolean } | null;
  /** Those tabs while one of them is open: each building's name, the open one marked; else null. */
  townTabs?(): { label: string; on: boolean; image?: string }[] | null;
  /** ○ on the map: a walk stopped, a spell's aim or the planned route dropped (2026-11-22: "when a movement is planned, then the natural thing for circle to do is to cancel the planned move"). */
  back?(): void;
  /** The next of our heroes on the map, all of them in the list's order and round again (2026-11-22: "L1 ... should cycle"). */
  cycleHero?(): void;
  /** The selected hero's id (-1 none): L3's glyph on its portrait in the list. */
  heroNow?(): number;
  /** The town R1 opens next (-1 none): the map's next in the cycle, or in a town screen the one after it (2026-11-22). */
  nextTown?(): number;
  /** In a town screen: R1 opens that next town. */
  openNextTown?(): void;
}
let hooks: MapPadHooks | null = null;
export function setMapPadHooks(h: MapPadHooks | null) {
  hooks = h;
}

/** The map lists' scroll arrows (map/hud.ts). */
const LIST_ARROWS = /^iam01[2-5]\.def$/;

/** The battle's d-pad (and the tactics phase's): the arms into the battle's panes. */
const battleArms = (log = true): PadBinding[] => [
  // (2026-11-17: the d-pad's arms go into the battle's panes, as on the map: ⬆ the queue, ⬅ the bar's left
  // buttons, ➡ its right ones, ⬇ the log; the left stick aims at the hexes. Each glyph on its pane's own border.)
  { button: "up", label: tr("Queue"), act: () => focusInto("queue", "right", true), near: "battle: queue end", place: "slot" },
  { button: "left", label: tr("Buttons"), act: () => focusInto("barLeft", "left"), near: "battle: strip barLeft", place: "slot" },
  { button: "right", label: tr("Buttons"), act: () => focusInto("barRight", "right"), near: "battle: strip barRight", place: "slot" },
  ...(log ? [{ button: "down", label: tr("Battle log"), act: () => focusInto("log", "down"), near: "battle: strip log", place: "slot" } as PadBinding] : []),
];


export function padBindings(ctx: string): PadBinding[] {
  switch (ctx) {
    case "map":
      // (Songs of Conquest's map, the owner 2026-11-16: End turn on the touchpad, pressed on purpose and held; the d-pad's
      // arms enter the panes of the panel, never act.)
      return [
        // (A controller whose touchpad the browser doesn't pass on, the owner's on his phone: △ held, free on the map.)
        { button: "touchpad", else: "north", label: tr("End turn"), key: "e", near: "iam001.def", hold: 600 },
        // (Every hero of ours in the list's order, round again: the original's H skips those with no moves left, which
        // left a controller no way back to them, the owner 2026-11-22.)
        { button: "l1", label: tr("Next hero"), ...(hooks?.cycleHero ? { act: hooks.cycleHero } : { key: "h" }), near: "iam000.def" },
        // (R1's glyph on the portrait of the town it opens, the owner 2026-11-22: "show a hint on it, right over the portrait of the town that it would open".)
        { button: "r1", label: tr("Next town"), key: "t", ...nextTownNear() },
        // (The arms' glyphs on the panes they open: Songs of Conquest's d-pad cross with that arm lit. The owner 2026-11-16:
        // ⬅ the heroes, ➡ the towns, ⬆ the panel's buttons, ⬇ the selected hero's units. Each in its pane's own frame,
        // no words, the owner 2026-11-17: a cross in the band under the panel, each arm by the part it enters.)
        { button: "left", label: tr("Heroes"), act: () => focusInto("heroes", "down"), near: "panel: band left", place: "slot" },
        { button: "right", label: tr("Towns"), act: () => focusInto("towns", "down"), near: "panel: band right", place: "slot" },
        { button: "up", label: tr("Buttons"), act: () => focusInto("buttons", "right"), near: "panel: band middle", place: "slot" },
        { button: "down", label: tr("Army"), act: () => focusInto("units", "right"), near: "panel: info box top", place: "slot" },
        // (Its glyph on the selected hero's portrait in the list, the owner 2026-11-22: "a difficult story to get to the description of the current hero".)
        { button: "l3", label: tr("Hero screen"), act: () => hooks?.openHero?.(), ...((hooks?.heroNow?.() ?? -1) >= 0 ? { near: `hero: ${hooks!.heroNow!()}` } : {}) },
        { button: "r3", label: tr("World view"), key: "v" },
        { button: "south", more: true, label: tr("Cast a spell"), key: "c", near: "iam007.def" },
        { button: "west", more: true, label: tr("Kingdom overview"), key: "k", near: "panel: minimap foot", place: "slot" },
        { button: "north", more: true, label: tr("Quest log"), key: "q", near: "iam004.def" },
        { button: "east", more: true, label: tr("System options"), key: "o", near: "iam009.def" },
        { button: "l1", more: true, label: tr("Move hero"), key: "m", near: "iam006.def" },
        { button: "r1", more: true, label: tr("Surface / underground"), key: "u", near: "iam010.def" },
        { button: "up", more: true, label: tr("Adventure options"), key: "a", near: "iam008.def" },
        { button: "down", more: true, label: tr("Dig"), key: "d" },
        { button: "left", more: true, label: tr("Puzzle map"), key: "p" },
        { button: "right", more: true, label: tr("Scenario information"), key: "i" },
      ];
    case "world":
      return [{ button: "north", label: tr("Close"), key: "Enter" }];
    case "tactics":
      return [
        // (Tactics, the owner 2026-11-17 "show tactics and describe controls": as a battle, the stick aims at a hex, ✕ puts the
        // stack there; △ held starts the battle, a big step on purpose; R1 the next stack.)
        { button: "north", label: tr("Start the battle"), key: "Enter", near: "button: Start battle", hold: 600 },
        { button: "r1", label: tr("Next stack"), key: " ", near: "button: Next stack" },
        ...battleArms(false),
      ];
    case "battle":
      return [
        // (A hold, as Songs of Conquest's, the owner's notes of 2026-11-16: a stack's go given away by a slip of the thumb.)
        { button: "north", label: tr("Wait"), key: "w", near: "button: Wait", hold: 350 },
        // (A hold too: defending gives the stack's go away as waiting does, the owner 2026-11-22.)
        { button: "r1", label: tr("Defend"), key: "d", near: "button: Defend", hold: 350 },
        { button: "l1", label: tr("Cast a spell"), key: "c", near: "button: Cast a spell" },
        ...battleArms(),
        { button: "up", more: true, label: tr("Battle log"), key: "ArrowUp", quiet: true },
        { button: "down", more: true, label: tr("Battle log"), key: "ArrowDown", quiet: true },
        { button: "south", more: true, label: tr("Auto combat"), key: "a", near: "button: Auto combat" },
        { button: "north", more: true, label: tr("Quick combat"), key: "q" },
        { button: "west", more: true, label: tr("Retreat"), key: "r", near: "button: Retreat" },
        { button: "r1", more: true, label: tr("Surrender"), key: "s", near: "button: Surrender" },
      ];
    case "town":
      return [
        // (2026-11-16: △ and □ on the panel's own hall and fort icons, which build and recruit when clicked.)
        { button: "north", label: tr("Town hall"), key: "b", near: "button: Town hall" },
        { button: "west", label: tr("Recruit all"), key: "r", near: "button: Recruit all" },
        { button: "l1", label: tr("Fort"), key: "f" },
        // (R1 the next of our towns, its glyph on that town in the list at the right, the owner 2026-11-22.)
        ...(hooks?.openNextTown && (hooks.nextTown?.() ?? -1) >= 0 ? [{ button: "r1", label: tr("Next town"), act: hooks.openNextTown, ...nextTownNear() } as PadBinding] : []),
        { button: "south", more: true, label: tr("Mage guild"), key: "g" },
        { button: "north", more: true, label: tr("Tavern"), key: "t" },
        { button: "west", more: true, label: tr("Marketplace"), key: "m" },
        { button: "l1", more: true, label: tr("Blacksmith"), key: "l" },
        { button: "r1", more: true, label: tr("Hero screen"), key: "h" },
        { button: "up", more: true, label: tr("Swap the heroes"), key: " " },
      ];
    case "window":
      // (✕ confirms: the focus starts on the window's OK, hotaPad's focusStart, its frame says so; ○ cancels, its
      // glyph on the window's Cancel. ○ itself is the platform's Escape: this binding only places the glyph.)
      return [
        // (What the window's own components say the buttons do: a slider's steps and ends, the split window's quick splits.)
        ...componentKeys(),
        // (✕ on the button the focus starts on, while it is there; The owner 2026-11-17: "the deny button was annotated with
        // circle, but the confirm button was not annotated with X".)
        { button: "south", label: tr("OK"), near: "answer: confirm", quiet: true, onFocus: true },
        { button: "east", label: tr("Cancel"), near: "answer: cancel", quiet: true },
        // (Over a town: L1 / R1 page through its buildings' windows, the owner 2026-11-16.)
        ...(hooks?.town?.() ? ([-1, 1] as const).map((d): PadBinding => ({ button: d < 0 ? "l1" : "r1", label: d < 0 ? tr("Previous building") : tr("Next building"), act: () => void townTab(d) })) : []),
      ];
    default:
      return [];
  }
}

/** R1's glyph on the town it opens, where that town shows in a list (map/hud.ts, town/panel.ts label them "town: ID"). */
const nextTownNear = (): { near?: string } => {
  const id = hooks?.nextTown?.() ?? -1;
  return id >= 0 ? { near: `town: ${id}` } : {};
};

/** The `padKeys` of the top window and the components shown in it (the first of each button wins). */
function componentKeys(): PadBinding[] {
  const win = Modals.topWindow();
  if (!win) return [];
  const out: PadBinding[] = [];
  const visit = (c: Container) => {
    if (c.destroyed || !c.visible) return;
    const f = (c as Container & { padKeys?: () => PadBinding[] }).padKeys;
    if (typeof f === "function") for (const b of f.call(c)) if (!out.some((x) => x.button === b.button)) out.push(b);
    for (const ch of c.children) visit(ch as Container);
  };
  visit(win);
  return out;
}

/**
 * The town's next building window in place of the one open, which stays until the next has shown (TownScreen.tab,
 * Modals.swap): the town is never seen between them (2026-11-17: "it disappears, and then another one appears a
 * second later. That's bad"). Over another window in the town (a hero's screen): that one closed first, as ○ would.
 */
function townTab(d: 1 | -1) {
  if (!hooks?.townTabs?.()) for (let i = 0; i < 8 && Modals.topWindow(); i++) pressKey("Escape");
  hooks?.townTab?.(d);
}

/** What the right stick does on each screen, for the prompts. */
export const padLookLabel = (ctx: string) => (ctx === "map" || ctx === "world" ? tr("Look around") : ctx === "battle" || ctx === "tactics" || ctx === "loading" ? null : tr("Scroll"));

/** HotA's half of controller play: the bindings, the map's view on the right stick, the on-screen buttons found. */
export function hotaPad(app: Application): PadGame {
  // An on-screen button by its art (a DefButton's .def) or its label ("button: Wait"): the last one found is kept while it's shown.
  const found = new Map<string, { at: number; c: Container | null }>();
  const shown = (c: Container) => {
    if (c.destroyed || !c.visible) return false;
    for (let p: Container | null = c; p; p = p.parent) if (!p.visible || p.alpha === 0) return false;
    return c.parent !== null;
  };
  const find = (near: string): Container | null => once(`find:${near}`, () => {
    const visit = (c: Container): Container | null => {
      if (!c.visible || c.alpha === 0) return null;
      if ((c instanceof DefButton && c.def === near) || c.label === near || (c as Container & { padRef?: string }).padRef === near) return c;
      for (const k of c.children) {
        const r = visit(k as Container);
        if (r) return r;
      }
      return null;
    };
    return visit(app.stage);
  });
  /**
   * Found once per pass: the prompts' check asks for the same things many times over (the focus, its start, each glyph's
   * place, the battle's parts for every glyph of its strip), and each answer walked the whole stage measuring boxes,
   * four times a second (2026-11-21: slow views, a choppy cursor with the controller). A pass is one run of code:
   * the next one (a frame, a press) looks again.
   */
  const memo = new Map<unknown, unknown>();
  const once = <T>(key: unknown, make: () => T): T => {
    if (!memo.size) queueMicrotask(() => memo.clear());
    if (!memo.has(key)) memo.set(key, make());
    return memo.get(key) as T;
  };
  const canvasK = () =>
    once("canvas", () => {
      const r = app.canvas.getBoundingClientRect();
      return { r, k: r.width / screenSize.w };
    });
  /** A Pixi object's box in client px (a button's tap box where it has one). */
  const rectOf = (c: Container): DOMRect => {
    const b = c instanceof DefButton ? (c.tapBounds() ?? c.getBounds()) : c.getBounds();
    const { r, k } = canvasK();
    return new DOMRect(r.left + b.x * k, r.top + b.y * k, b.width * k, b.height * k);
  };
  /** What a click lands on under `root`: its buttons, slots, portraits (the things with a pointer of their own), shown and live. */
  /** What each target last found stands for (focusActs reads its `padActs`). */
  const hits = new Map<string, Container>();
  const rectKey = (r: DOMRect) => `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}`;
  const clickables = (root: Container, keep: (r: DOMRect) => boolean = () => true): DOMRect[] => {
    const out = allClickables(root).filter(keep);
    // A box holding a smaller clickable is the smaller one's frame, not a target of its own.
    return out.filter((a) => !out.some((b) => b !== a && b.width * b.height * 2.5 < a.width * a.height && b.left >= a.left - 1 && b.right <= a.right + 1 && b.top >= a.top - 1 && b.bottom <= a.bottom + 1));
  };
  /** Every clickable under `root`, measured once per pass. */
  const allClickables = (root: Container, driven = false): DOMRect[] => once(driven ? `driven:${root.uid}` : root, () => {
    const { r: cv } = canvasK();
    const out: DOMRect[] = [];
    const visit = (c: Container) => {
      if (c.destroyed || !c.visible || c.alpha === 0) return;
      // (What a controller's own buttons drive, a slider, a box to type in: no stop for the d-pad's focus, which stays
      // on the window's OK so ✕ confirms: the owner 2026-11-21 on the split window, "shouldn't be selectable with highlight".)
      if (!driven && (c as Container & { padDriven?: boolean }).padDriven) return;
      const live = c.eventMode === "static" || c.eventMode === "dynamic";
      if (live && (c instanceof DefButton ? !c.disabled : c.cursor === "pointer" || c.listenerCount("pointertap") + c.listenerCount("pointerdown") + c.listenerCount("pointerup") + c.listenerCount("click") > 0)) {
        const r = rectOf(c);
        // (Not the window's whole back, nor a sliver; on the canvas.)
        // (A list's own scroll arrows are no stop for the d-pad: the list scrolls on at its ends by itself, the owner
        // 2026-11-21 "they should be left here only as a decoration".)
        if (c instanceof DefButton && LIST_ARROWS.test(c.def)) return;
        if (r.width >= 8 && r.height >= 8 && r.width * r.height < cv.width * cv.height * 0.3 && r.right > cv.left && r.left < cv.right && r.bottom > cv.top && r.top < cv.bottom) out.push(r), hits.set(rectKey(r), c);
      }
      if (c.interactiveChildren === false) return;
      for (const k of c.children) visit(k as Container);
    };
    visit(root);
    return out;
  });
  /** The battle's panes for the d-pad (2026-11-17): the queue's cells, the bar's buttons left and right of the log, the log's own. */
  const battleParts = () => once("battle", () => {
    const { r } = canvasK();
    const k = canvasK().k;
    const mid = r.left + r.width / 2;
    // (The bar ends where the controller's strip starts, when the battle has one under it.)
    const strip = find("panel: controller strip");
    const foot = strip && shown(strip) ? rectOf(strip).top : r.bottom;
    const bar = clickables(app.stage, (b) => b.top >= foot - 50 * k && b.bottom <= foot + 2);
    const cx = (b: DOMRect) => b.left + b.width / 2;
    const queue: DOMRect[] = [];
    const visit = (c: Container) => {
      if (c.destroyed || !c.visible) return;
      if (c.label === "queue cell") return void queue.push(rectOf(c));
      for (const ch of c.children) visit(ch as Container);
    };
    visit(app.stage);
    return {
      queue,
      barLeft: bar.filter((b) => cx(b) < mid - r.width * 0.25),
      barRight: bar.filter((b) => cx(b) > mid + r.width * 0.25),
      log: bar.filter((b) => Math.abs(cx(b) - mid) <= r.width * 0.25),
    };
  });
  /** Top to bottom, then left to right. */
  const reading = (list: DOMRect[]) => list.slice().sort((a, b) => (Math.abs(a.top - b.top) > 6 ? a.top - b.top : a.left - b.left));
  /** The window's button that answers it (ui/kit.ts DefButton.answers), shown; greyed or not. */
  const answer = (win: Container, what: "confirm" | "cancel"): Container | null =>
    once(`answer:${what}`, () => {
      // (Any button may say what it answers, `answers`: a DefButton by its art, a window's own picture of a button by
      // hand, the battle's result. The defeat window's OK had no glyph and ✕ did nothing: the owner 2026-11-21.)
      let hit: Container | null = null;
      const visit = (c: Container) => {
        if (hit || c.destroyed || !c.visible) return;
        if ((c as Container & { answers?: string | null }).answers === what) return void (hit = c);
        for (const k of c.children) visit(k as Container);
      };
      visit(win);
      return hit;
    });
  const greyed = (c: Container) => c instanceof DefButton && c.disabled;
  const union = (list: DOMRect[]) => (list.length ? list.reduce((a, b) => new DOMRect(Math.min(a.left, b.left), Math.min(a.top, b.top), Math.max(a.right, b.right) - Math.min(a.left, b.left), Math.max(a.bottom, b.bottom) - Math.min(a.top, b.top))) : null);
  /**
   * The battle's aim: a hex, stepped one at a time by the left stick (2026-11-21: "shouldn't be a floating cursor.
   * It should be a discrete cursor highlighting the hexes", as his Songs of Conquest notes of 2026-11-16 said: "hex by
   * hex, snapping"). It starts on our stack at each of its goes. The side an attack comes from is the hex the aim came
   * from: the cursor leans toward it, where the original's sword follows the pointer (2026-11-22: "you plan a move
   * to a hex, and then ... you move the cursor to the hex with the enemy. This is understood as ... attacking the enemy
   * from the direction of previous hex"; the right stick's lean it replaces lost its side as the thumb went to ✕).
   */
  let aimHex = -1;
  let cameFrom = -1;
  let aimTurn = "";
  let stepAt = 0;
  let zig = false;
  const battleAim = (x: number, y: number) => {
    const b = hooks?.battle?.();
    if (!b) return null;
    if (b.turn && b.turn !== aimTurn) (aimTurn = b.turn), (aimHex = b.hex), (cameFrom = -1);
    if (aimHex < 0) aimHex = b.hex >= 0 ? b.hex : 93;
    const now = performance.now();
    // (The lean as the stick gives it: `tilt` squares each axis, which bends a diagonal toward the nearer axis.)
    x = Math.sign(x) * Math.sqrt(Math.abs(x));
    y = Math.sign(y) * Math.sqrt(Math.abs(y));
    const lean = Math.min(1, Math.hypot(x, y));
    if (lean < 0.3) stepAt = 0;
    else if (now >= stepAt) {
      // (The first step at once, the next after a short pause, then the faster the further the stick leans: across the
      // field in about a second at full tilt, the owner 2026-11-22 "sensitivity for left joystick should definitely be higher".)
      stepAt = now + (stepAt ? 150 - 100 * lean : 220);
      // Six neighbours, sixty degrees apart; straight up or down zigzags between the two above or below.
      const deg = (Math.atan2(y, x) * 180) / Math.PI;
      let k = Math.round(deg / 60);
      if (Math.abs(Math.abs(deg) - 90) < 15) k = Math.sign(deg) * ((zig = !zig) ? 1 : 2);
      const c = hexCenter(aimHex);
      const to = hexAtPoint(c.x + Math.cos((k * Math.PI) / 3) * 44, c.y + Math.sign(Math.sin((k * Math.PI) / 3)) * (k % 3 ? 42 : 0));
      if (to >= 0 && to !== aimHex) (cameFrom = aimHex), (aimHex = to);
    }
    const at = hexCenter(aimHex);
    // (A third of the way toward the hex it came from: inside this hex, on that side. Where the stack can't stand
    // there (another stack, a wall, out of its reach), toward the neighbour it can stand on nearest that way: an
    // attack always has a side ✕ can take, never a dead click, 2026-11-24.)
    const ring = [0, 1, 2, 3, 4, 5].map((k) => hexAtPoint(at.x + Math.cos((k * Math.PI) / 3) * 44, at.y + Math.sign(Math.sin((k * Math.PI) / 3)) * (k % 3 ? 42 : 0))).filter((h) => h >= 0);
    const stands = ring.filter((h) => b.standOn?.(h) ?? true);
    const toward = cameFrom >= 0 ? hexCenter(cameFrom) : null;
    const side = toward && (stands.includes(cameFrom) ? cameFrom : stands.sort((p, q) => Math.hypot(hexCenter(p).x - toward.x, hexCenter(p).y - toward.y) - Math.hypot(hexCenter(q).x - toward.x, hexCenter(q).y - toward.y))[0]);
    const from = side !== null && side !== undefined && side >= 0 ? hexCenter(side) : null;
    const g = b.root.toGlobal(from ? { x: at.x + (from.x - at.x) * 0.33, y: at.y + (from.y - at.y) * 0.33 } : at);
    const { r, k } = canvasK();
    return { x: r.left + g.x * k, y: r.top + g.y * k };
  };
  let zoomAt = 0;
  /** The town picture's buildings as the d-pad's targets (their own outline lights: no frame round them). */
  const spotKeys = new Set<string>();
  // A pop-up opens beside what the controller has highlighted (ui/blocks/popupPlace.ts), in canvas pixels.
  popupsBeside(() => {
    const h = padHighlight();
    if (!h) return null;
    const { r, k } = canvasK();
    return { x: (h.left - r.left) / k, y: (h.top - r.top) / k, w: h.width / k, h: h.height / k };
  });
  return {
    // (A page without a map, the main menu and its New Game / Load windows: a window when one is up, else its own buttons.)
    context: () => (document.body.classList.contains("menuPage") || !hooks ? (Modals.topWindow() ? "window" : "menu") : hooks.context()),
    bindings: padBindings,
    lookLabel: padLookLabel,
    look: (ctx, x, y, dt) => {
      // (Nothing in a battle: the attack's side is where the aim came from.)
      if (ctx === "battle" || ctx === "tactics") return true;
      if (ctx === "map") {
        // Forward and back zoom the map, a step at a time (Songs of Conquest's right stick, the owner 2026-11-16).
        const now = performance.now();
        if (Math.abs(y) > 0.35 && Math.abs(y) > Math.abs(x) && now > zoomAt) {
          zoomAt = now + 320;
          hooks?.zoom?.(y < 0 ? 1 : -1);
        }
        if (Math.abs(y) <= 0.35) zoomAt = 0;
        return true;
      }
      return ctx === "world" && !!hooks?.look?.(x, y, dt);
    },
    shown: () => Modals.topWindow(),
    focusStart(ctx) {
      // (The main menu: its first button, so ✕ starts at once and the d-pad walks the column.)
      // (Keyed by that button: another list of the menu, New Game's, starts on its own first.)
      if (ctx === "menu") {
        const at = reading(clickables(app.stage))[0] ?? null;
        return { key: `menu: ${(at && hits.get(rectKey(at))?.label) ?? ""}`, at };
      }
      // A window opened: its OK (or its only button) takes the focus, so ✕ confirms and ○ cancels.
      if (ctx !== "window") return { key: ctx, at: null };
      const win = Modals.topWindow();
      if (!win) return { key: null, at: null };
      const ok = answer(win, "confirm");
      if (ok && !greyed(ok)) return { key: win, at: rectOf(ok) };
      // (An OK still greyed wants something chosen first, the level-up's skill: the focus starts on the window's first
      // choice. A window with one thing to press and no OK by name: that one.)
      const all = clickables(win);
      return { key: win, at: ok || all.length === 1 ? (reading(all)[0] ?? null) : null };
    },
    steer(ctx, x, y, dt) {
      if (ctx === "battle" || ctx === "tactics") return battleAim(x, y);
      if (ctx !== "map" || !hooks?.steer) return null;
      const at = hooks.steer(x, y, dt);
      if (!at) return null;
      const { r, k } = canvasK();
      return { x: r.left + at.x * k, y: r.top + at.y * k };
    },
    targets(ctx, scope) {
      if ((ctx === "battle" || ctx === "tactics") && scope) return battleParts()[scope as keyof ReturnType<typeof battleParts>] ?? null;
      if (ctx === "map" && scope) {
        // The adventure panel's parts (2026-11-16): each arm enters its own; the buttons are the rest of the panel.
        const part = (label: string) => find(label);
        const pane = { heroes: "panel: hero list", towns: "panel: town list", units: "panel: info box" }[scope];
        if (pane) {
          const c = part(pane);
          return c && shown(c) ? clickables(c) : null;
        }
        if (scope === "buttons") {
          const { r, k } = canvasK();
          const edge = r.left + 601 * k;
          const others = ["panel: hero list", "panel: town list", "panel: info box", "panel: minimap"].map(part).filter((c): c is Container => !!c && shown(c)).map(rectOf);
          const inside = (a: DOMRect, b: DOMRect) => a.left >= b.left - 1 && a.right <= b.right + 1 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1;
          return clickables(app.stage, (b) => b.left >= edge && !others.some((o) => inside(b, o)));
        }
      }
      if (scope) return null;
      if (ctx === "menu") return clickables(app.stage);
      if (ctx === "window") {
        const win = Modals.topWindow();
        return win ? clickables(win) : null;
      }
      if (ctx === "town") {
        const t = hooks?.town?.();
        if (!t) return null;
        // The town picture's buildings too (town/scene.ts padSpot: a point of each that shows), so the d-pad walks the
        // town as the mouse does: the hover lights the original's outline and names it, ✕ opens it.
        const { r, k } = canvasK();
        const spots: DOMRect[] = [];
        spotKeys.clear();
        const visit = (c: Container) => {
          const spot = (c as Container & { padSpot?: { x: number; y: number } }).padSpot;
          if (spot && c.parent && shown(c)) {
            const g = c.parent.toGlobal(spot);
            const box = new DOMRect(r.left + g.x * k - 14 * k, r.top + g.y * k - 14 * k, 28 * k, 28 * k);
            spots.push(box);
            spotKeys.add(rectKey(box));
          }
          for (const ch of c.children) visit(ch as Container);
        };
        visit(t);
        return [...clickables(t), ...spots];
      }
      return null;
    },
    bare: (ctx, at) => ctx === "town" && spotKeys.has(rectKey(at)),
    greyed(near) {
      if (near.startsWith("answer: ") || near.includes("|") || near.startsWith("panel: ") || near.startsWith("battle: ")) return false;
      const c = find(near);
      return !!c && c instanceof DefButton && c.disabled && shown(c);
    },
    back(ctx) {
      if (ctx !== "map" || !hooks?.back) return false;
      hooks.back();
      return true;
    },
    menu: (ctx) => (ctx === "map" ? { near: "iam009.def", act: () => pressKey("o") } : null),
    over(ctx, x, y) {
      const root = ctx === "window" ? Modals.topWindow() : null;
      return !!root && allClickables(root, true).some((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom);
    },
    aimActs(ctx) {
      // (Under the aimed hex, the owner's notes of 2026-11-16: "right under it a hint says ✕ move", over an enemy ✕ attack;
      // the full window stays on □ held, the original's right click.)
      if (ctx === "map") {
        // (The map's aim, in the status line: what ✕ does to the thing there. A town of ours with a hero picked: ✕
        // plans the walk in from any of its tiles, □ pressed opens it, held it is the info still; The owner's notes of
        // 2026-11-16: no hunting for the gate's tile, where one tile off opens the town and leaves the hero outside.)
        const m = hooks?.mapAim?.(cursorAt().x, cursorAt().y);
        if (!m) return null;
        if (m.town) return [{ button: "south", label: tr("Walk in"), act: m.town.walkIn }, { button: "west", label: tr("Open the town"), act: m.town.open, tap: true }];
        const K = AdvCursor;
        const word = m.kind === K.Move ? tr("Go here") : m.kind === K.Attack ? tr("Attack") : m.kind === K.Visit || m.kind === K.SailVisit ? tr("Visit") : m.kind === K.Exchange ? tr("Meet") : m.kind === K.Sail ? tr("Sail") : m.kind === K.Disembark ? tr("Land") : m.kind === K.Town ? tr("Open the town") : null;
        return [...(word ? [{ button: "south", label: word } as PadBinding] : []), ...(m.info ? [{ button: "west", label: tr("Info") } as PadBinding] : [])];
      }
      const a = ctx === "battle" ? hooks?.battleAim?.() : null;
      if (!a) return null;
      const does = { move: tr("Go here"), attack: tr("Attack"), shoot: tr("Shoot"), cast: tr("Cast a spell"), heal: tr("Heal") };
      return [...(a.does ? [{ button: "south", label: does[a.does] } as PadBinding] : []), ...(a.stack ? [{ button: "west", label: tr("Info") } as PadBinding] : [])];
    },
    restInfo(ctx, at) {
      if (!at) return ctx === "map" && !!hooks?.worthInfo?.(cursorAt().x, cursorAt().y);
      // (The highlight: what is no plain button, a slot, a skill, an artifact, a stack's place; a button's own help
      // stays on □ held.)
      const c = hits.get(rectKey(at));
      if (!c || c.destroyed || c instanceof DefButton || (c as Container & { answers?: unknown }).answers != null || !(ctx === "window" || ctx === "town" || ctx === "map")) return false;
      // (A thing may say it has nothing worth showing by itself, `padInfo` false: a hall's building, whose window ✕
      // opens anyway, the owner 2026-11-22 "very little gain from it popping up by itself"; and what says □'s info doesn't
      // apply, an empty army place, whose right click reached the box behind it, "something that should never pop up".)
      for (let p: Container | null = c; p; p = p.parent) {
        const own = (p as Container & { padInfo?: boolean | (() => boolean) }).padInfo;
        if (own !== undefined) return typeof own === "function" ? own() : own;
      }
      return !this.focusActs!(ctx, at)?.some((b) => b.button === "west" && b.off);
    },
    hintDock(ctx) {
      // The status line of what is on top: a window's, the town's, the map's (labelled "status bar: ...").
      const root = ctx === "window" ? Modals.topWindow() : ctx === "town" ? (hooks?.town?.() ?? null) : ctx === "map" ? app.stage : null;
      if (!root) return null;
      let found: DOMRect | null = null;
      const visit = (c: Container) => {
        if (found || c.destroyed || !c.visible) return;
        if (c.label?.startsWith("status bar") && c.parent) {
          const w = (c as Container & { boxWidth?: number }).boxWidth;
          if (w) {
            const { r, k } = canvasK();
            const g = c.parent.toGlobal(c.position);
            found = new DOMRect(r.left + g.x * k, r.top + (g.y - 3) * k, w * k, 19 * k);
          } else found = rectOf(c);
          return;
        }
        // (Not into another window over the map: only the map's own line.)
        if (ctx === "map" && c !== root && Modals.topWindow() === c) return;
        for (const ch of c.children) visit(ch as Container);
      };
      visit(root);
      return found;
    },
    focusActs(_ctx, at) {
      // (A component says what the buttons do to it, `padActs`, as the army's places: ui/armyClicks.ts padActs.)
      for (let c: Container | null = hits.get(rectKey(at)) ?? null; c; c = c.parent) {
        const f = (c as Container & { padActs?: () => PadBinding[] }).padActs;
        if (f && !c.destroyed) return f();
      }
      return null;
    },
    // (The map's lists and buttons are entered to pick one thing; the army's places and a battle's panes are worked in.)
    leavesOnPick: (ctx, scope) => ctx === "map" && scope !== "units",
    carried(ctx) {
      // (An artifact in hand is the mouse's cursor, which a controller has put away; a grabbed stack keeps its place
      // and frame: either floats at the highlight, the owner's Songs of Conquest notes 2026-11-16 20:57.)
      const k = canvasK().k;
      const art = heldArtifact();
      if (art) return { key: `artifact ${art.id}`, w: art.w * k, h: art.h * k, image: art.image };
      if (ctx === "battle" || ctx === "tactics") return null;
      for (const c of hits.values()) {
        if (c.destroyed || !(c as Container & { padLifted?: () => boolean }).padLifted?.() || !shown(c)) continue;
        const r = rectOf(c);
        return { key: `stack ${c.uid}`, w: r.width, h: r.height, image: () => (app.renderer.extract.canvas(c) as HTMLCanvasElement).toDataURL() };
      }
      return null;
    },
    scrolls(ctx) {
      // (A scroll bar of the window on top, marked `padScroll` by what draws it: the wheel lands on it and rises to its list.)
      const root = Modals.topWindow() ?? (ctx === "town" ? hooks?.town?.() : ctx === "menu" ? app.stage : null);
      if (!root) return null;
      return once(`scrolls:${root.uid}`, () => {
        let found: DOMRect | null = null;
        const visit = (c: Container) => {
          if (found || c.destroyed || !c.visible) return;
          if ((c as Container & { padScroll?: boolean }).padScroll) return void (found = rectOf(c));
          for (const k of c.children) visit(k as Container);
        };
        visit(root);
        return found;
      });
    },
    tabs(ctx) {
      const items = ctx === "window" ? (hooks?.townTabs?.() ?? null) : null;
      const win = items && Modals.topWindow();
      if (!items || !win) return null;
      // (The window itself, not the layer round it that holds the taps beside it.)
      const body = win.children[win.children.length - 1] as Container | undefined;
      return body ? { over: rectOf(body), items } : null;
    },
    locate(near) {
      if (near.startsWith("answer: ")) {
        const win = Modals.topWindow();
        const b = win && answer(win, near.slice(8) as "confirm" | "cancel");
        return b && shown(b) && !greyed(b) ? rectOf(b) : null;
      }
      // (One of several: the first shown, "icancel.def|icn6432.def".)
      if (near.includes("|")) {
        for (const n of near.split("|")) {
          const r = this.locate!(n);
          if (r) return r;
        }
        return null;
      }
      if (near.startsWith("panel: band ") || near === "panel: info box top") {
        // (The four arms as the panel's own cross, the owner 2026-11-17: ⬅ ⬆ ➡ in the band made for them on top of the three
        // columns under the minimap, each over its column; ⬇ on the info box's top border, the army inside it.)
        const band = find("panel: controller band");
        if (!band || !shown(band)) return this.locate!({ "panel: band left": "panel: hero list head", "panel: band right": "panel: town list head", "panel: band middle": "panel: minimap foot" }[near] ?? "panel: info box");
        const b = rectOf(band);
        if (near === "panel: info box top") {
          const box = this.locate!("panel: info box");
          return box && new DOMRect(box.left, box.top - b.height / 2, box.width, b.height);
        }
        const col = this.locate!({ "panel: band left": "panel: hero list", "panel: band right": "panel: town list" }[near] ?? "panel: buttons");
        return col ? new DOMRect(col.left, b.top, col.width, b.height) : null;
      }
      if (near.startsWith("battle: strip ")) {
        // (Under what it presses, in the strip made for the glyphs under the battle's bar: view.ts padStrip.)
        const strip = find("panel: controller strip");
        const what = near.slice(14);
        const m = /^(\w+)#(\d+)$/.exec(what);
        const parts = battleParts() as Record<string, DOMRect[]>;
        const t = what.startsWith("button: ") ? this.locate!(what) : m ? (parts[m[1]]?.slice().sort((a, b) => a.left - b.left)[Number(m[2])] ?? null) : union(parts[what] ?? []);
        if (!t) return null;
        if (!strip || !shown(strip)) return t;
        const sr = rectOf(strip);
        return new DOMRect(t.left, sr.top, t.width, sr.height);
      }
      if (near === "battle: queue end") {
        const u = union(battleParts().queue);
        return u && new DOMRect(u.right + 4, u.top, u.height, u.height);
      }
      if (near.startsWith("battle: ")) {
        const part = battleParts()[near.slice(8) as keyof ReturnType<typeof battleParts>];
        const u = part && union(part);
        // (The queue's glyph on its lower border, the others on their top one: the border they share with the field.)
        return u && near === "battle: queue" ? new DOMRect(u.left, u.bottom, u.width, 0.01) : u;
      }
      // (A pane's head: its top 16 game px, the scroll arrow's band; the minimap's foot: the S medallion under it.)
      const part = /^(.*) (head|foot)$/.exec(near);
      if (part) {
        const box = this.locate!(part[1]);
        if (!box) return null;
        const g = canvasK().k;
        // (A list's head is its scroll-up arrow's place, greyed or not: the arrow's own box.)
        const arrow = part[2] === "head" ? find(part[1] === "panel: hero list" ? "iam012.def" : "iam014.def") : null;
        if (arrow && shown(arrow)) return rectOf(arrow);
        return part[2] === "head" ? new DOMRect(box.left, box.top, box.width, 16 * g) : new DOMRect(box.left + box.width / 2 - 9 * g, box.bottom + 8 * g - 9 * g, 18 * g, 18 * g);
      }
      if (near === "panel: buttons") {
        // (The panel's buttons have no box of their own: their top row's two.)
        const a = this.locate!("iam002.def"), b = this.locate!("iam003.def");
        return a && b ? new DOMRect(a.left, a.top, b.right - a.left, a.height) : (a ?? b);
      }
      const now = performance.now();
      let f = found.get(near);
      if (!f || (f.c && !shown(f.c)) || (!f.c && now - f.at > 1000)) found.set(near, (f = { at: now, c: find(near) }));
      const c = f.c;
      // (A greyed button gets no glyph: one that shows always does something.)
      if (!c || !shown(c) || (c instanceof DefButton && c.disabled)) return null;
      const b = c instanceof DefButton ? (c.tapBounds() ?? c.getBounds()) : c.getBounds();
      const r = app.canvas.getBoundingClientRect();
      const k = r.width / screenSize.w;
      return new DOMRect(r.left + b.x * k, r.top + b.y * k, b.width * k, b.height * k);
    },
  };
}
