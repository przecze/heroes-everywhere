// Playing with a controller (2026-10-27; any make since 2026-11-13). The platform's half, game-independent: the
// game hands in what each button does where (PadGame); this layer reads the controller (the Gamepad API's standard
// mapping, pad/buttons.ts), presses the game's own hotkeys and clicks, and shows what the buttons do: a glyph on each
// on-screen button a controller button stands for (EXTRAS padPrompts), in the names of the controller in hand. No bar
// of prompts along the foot (2026-11-16; Songs of Conquest's way: the glyph sits on what it presses, only while
// its button would do something). The d-pad and the left stick move a focus frame between a window's own buttons and
// slots (PadGame.targets); the focus is the cursor put on the thing, so the page's hover follows it and ✕ clicks it.
// Never a free floating cursor where there is something to highlight (2026-11-21). South clicks, west is the right
// click, east is Back; Options opens ☰, Create a voice note; a second layer under L2 held (docs/controller.md).
import { languageChanged, tr } from "../i18n/index.ts";
import { extra } from "../settings.ts";
import { track } from "../usage.ts";
import { keep, kept } from "../kept.ts";
import { menuOpen } from "../chrome/pageMenu.ts";
import { menuViewOpen } from "../chrome/menuViews.ts";
import { INDEX, PadButtons, padFamily, tilt, type PadButton, type PadFamily, type PadSnapshot } from "./buttons.ts";
import { padAway, padIsAway } from "./device.ts";
import { nextFocus, sameBox } from "./focusStep.ts";
import { barItems, drawBarInto } from "./bar.ts";
import { move, press, pressKey, release, scrollUnder, under } from "./pointer.ts";
import { type Arm, drawCarry, drawScroll, drawTabRow, glyphOf, isArm, type PadCarried } from "./glyphs.ts";
import { feedbackSend, openMenu, pageStart, pageTargets, popup, popupAnswer, voiceFeedback } from "./page.ts";
// (Its styles go in when the layer starts, setupPad: nothing of it on a page played without a controller.)
import padCss from "./pad.css?inline";
import { addCss } from "../html.ts";

export type { PadButton, PadFamily } from "./buttons.ts";
export { pressKey } from "./pointer.ts";

export interface PadBinding {
  button: PadButton;
  /** What it does, as the prompts say it (translated). */
  label: string;
  /** With L2 held (the second layer). */
  more?: boolean;
  /** The game's own hotkey it presses (KeyboardEvent.key), with Ctrl when `ctrl`. */
  key?: string;
  ctrl?: boolean;
  /** With Shift (the d-pad's hero steps: the arrows alone may scroll the map, EXTRAS arrowsScroll). */
  shift?: boolean;
  /** Or what it does itself. */
  act?: () => void;
  /** Again and again while held (the d-pad's steps). */
  repeat?: boolean;
  /** The on-screen button it stands for (PadGame.locate finds it): its glyph is drawn beside it. */
  near?: string;
  /** Where on that button the glyph sits: its top-left corner (the default), or the middle of its top edge, smaller
   * (a pane's arm: the panel's d-pad row ⬅ ⬆ ➡ on the line under the minimap, ⬇ on the info box's). */
  place?: "corner" | "edge" | "before" | "after" | "head" | "medal" | "slot";
  /** Left out of the bar (a glyph beside its button is enough). */
  quiet?: boolean;
  /** Done only once held this long (ms): a ring fills meanwhile, letting go early cancels (End turn: no accidents). */
  hold?: number;
  /**
   * The button that does it on a controller without `button` (End turn's touchpad click: the owner's DualSense on his
   * phone's Chrome shows the page 17 buttons, the touchpad not among them, 2026-11-17 "couldn't trigger the next turn").
   */
  else?: PadButton;
  /** Done by a short press; held, the button keeps its plain job (□ on a town under the aim: pressed opens it, held is the info). */
  tap?: boolean;
  /** In a hint row: it doesn't apply here (an empty place): its words stay, greyed, without the glyph (2026-11-16). */
  off?: boolean;
  /** Its glyph shows only while the focus is on what `near` names (✕ on a window's OK: it clicks what is focused). */
  onFocus?: boolean;
}

/** A row of tabs the shoulders page through (a town's building windows), drawn on the top edge of what they change. */
export interface PadTabs {
  /** The window they stand on (client px). */
  over: DOMRect;
  /** Each tab: its name, whether it is the open one, and its picture (a data address) where it has one: then the picture alone, the name its tooltip. */
  items: { label: string; on: boolean; image?: string }[];
}

export interface PadGame {
  /** Where the player is ("map", "battle", "town", "window", "menu"...): the bindings and the prompts follow it. */
  context(): string;
  bindings(context: string): PadBinding[];
  /** The right stick, each frame it's tilted (-1..1): true when the game moved its own view; else the page under the cursor scrolls. */
  look?(context: string, x: number, y: number, dt: number): boolean;
  /** What the right stick does here, for the prompts (null: nothing, left out). */
  lookLabel?(context: string): string | null;
  /** An on-screen element's rectangle in client pixels (a binding's `near`), or null while it isn't shown. */
  locate?(near: string): DOMRect | null;
  /**
   * What the d-pad's focus steps between here (client rectangles): a screen's own (`scope` null: a window, a town),
   * or a part of it entered on purpose (`scope`, focusInto: the map's panel). Null: the d-pad keeps its bindings.
   */
  targets?(context: string, scope: string | null): DOMRect[] | null;
  /**
   * Where the focus starts on what is shown now (a window's OK, so ✕ confirms at once: the owner 2026-11-16 "x always
   * confirm, circle always cancel"): `key` names what is shown (a new key, a new start), `at` the button or null.
   */
  focusStart?(context: string): { key: unknown; at: DOMRect | null };
  /** What is on top now, cheaply (the top window): a change sets the focus and the glyphs at once, not at the next check. */
  shown?(): unknown;
  /**
   * What the buttons do to the focused thing (a stack: ✕ pick, △ split, □ info; Songs of Conquest's hint row under
   * what is highlighted). Shown in a row under the focus frame; a binding with `act` or `key` is done by its button
   * before anything else, one without only says what the plain press does there. Null or empty: no row.
   */
  focusActs?(context: string, at: DOMRect): PadBinding[] | null;
  /** The screen's own status line (client px), where the hint row sits, built into it; null: under the frame. */
  hintDock?(context: string): DOMRect | null;
  /** The left stick, when the game moves its own view with it (the map: the view slides under an aim at its middle): where the cursor stands now, else null. */
  steer?(context: string, x: number, y: number, dt: number): { x: number; y: number } | null;
  /** A part of the screen (`scope`) that is left once ✕ has picked something in it (a list of things to choose from). */
  leavesOnPick?(context: string, scope: string): boolean;
  /** Something of the screen's that a click presses is under this point (a slider's arrow, though the d-pad never stops on it). */
  over?(context: string, x: number, y: number): boolean;
  /**
   * What the aim rests on is worth its info window (monsters, another player's hero or town): shown by itself after a
   * moment's rest, as the right button held, until the next stick or button (Songs of Conquest's way).
   */
  restInfo?(context: string, focused: DOMRect | null): boolean;
  /** What the buttons do at the game's own aim (a battle's hex: ✕ move, ✕ attack): the hint row under the aim. */
  aimActs?(context: string): PadBinding[] | null;
  /** What is carried (a grabbed stack, an artifact in hand): its copy floats at the highlight. */
  carried?(context: string): PadCarried | null;
  /** The scroll bar the right stick moves in what is on top (a wheel at its middle): the stick's glyph sits on it. */
  scrolls?(context: string): DOMRect | null;
  /** The tabs L1 / R1 page through here (2026-11-17: "show tabs on top that will indicate with L1, R1"), or null. */
  tabs?(context: string): PadTabs | null;
  /** The on-screen button a binding stands for (`near`) is there but greyed: the binding does nothing, no ring, no hold (2026-11-22: "the wait button is disabled, but I can still press triangle"). */
  greyed?(near: string): boolean;
  /**
   * ○ on this screen before the platform's Escape: true when the game took it (the map: a walk stopped, a spell's aim
   * or a planned route dropped, or nothing at all; never the game's menu, the owner 2026-11-22 "I don't think it makes sense
   * that the circle takes you to the game menu").
   */
  back?(context: string): boolean;
  /** The game's own menu here (the map's System options), for Options on a controller whose PS / Home button opens ☰: its button's `near`, and the act. */
  menu?(context: string): { near: string; act: () => void } | null;
  /** The focused thing shows its own highlight (a town's building lights its outline): no frame, a ✕ beside it (2026-11-22). */
  bare?(context: string, at: DOMRect): boolean;
}

/** Cursor speed at full tilt, in screens' widths a second; Fine aim (R2) slows it. */
const SPEED = 0.55;
const FINE = 0.3;

let game: PadGame | null = null;
const pos = { x: 0, y: 0 };
let cursorEl: HTMLDivElement;
let cursorImg: HTMLImageElement;
let bar: HTMLDivElement;
let badges: HTMLDivElement;
/** The controller in hand (its name as the browser gives it; "" before the first is seen) and whose names its buttons carry. */
let padId = "";
let family: PadFamily = "xbox";
let stickAt = -1e9;

/** The ☰ menu or a view over the game is up: a page of HTML, whatever the game's own screen is. */
const where = () => (menuOpen() || menuViewOpen() || popup() || document.querySelector("#feedback.open") ? "page" : (game?.context() ?? "page"));
const builtIn = (): PadBinding[] => [
  { button: "south", label: tr("Select") },
  { button: "west", label: tr("Info (hold)") },
  { button: "east", label: tr("Back") },
  // Options opens ☰ and Create a voice note, on every screen, their glyphs on ☰ and Feedback (L2 + R3 / L3 as before,
  // for a controller without them).
  // (With a PS / Home button the browser passes on, that one opens ☰ and Options the game's own menu where it has one:
  // The owner 2026-11-22, "if PS button is available, then PS button should capture the platform menu, and then menu button
  // should open the menu, the game menu".)
  gameMenu() ? { button: "options", label: tr("System options"), act: gameMenu()!.act, near: gameMenu()!.near } : { button: "options", label: tr("Menu"), act: openMenu, near: "#menuToggle" },
  // (The PS / Home button too, where the browser passes it on: ☰ open and shut, the owner 2026-11-17.)
  { button: "home", label: tr("Menu"), act: openMenu, quiet: true, ...(gameMenu() ? { near: "#menuToggle" } : {}) },
  { button: "create", label: tr("Voice feedback"), act: voiceFeedback, near: "#fbToggle" },
  { button: "r3", more: true, label: tr("Voice feedback"), act: voiceFeedback, quiet: true },
  { button: "l3", more: true, label: tr("Menu"), act: openMenu, quiet: true },
  // (Feedback's box open: north sends it, as OK answers a window; no aiming at its small tick.)
  ...(feedbackSend() ? [{ button: "north", label: tr("Send"), act: () => feedbackSend()?.click() } satisfies PadBinding] : []),
];
/** The game's menu for Options, on a controller that has a PS / Home button for ☰ (more than the standard 16). */
const gameMenu = () => (padButtons > 16 && where() !== "page" ? (game?.menu?.(where()) ?? null) : null);
function bindings(ctx: string, more: boolean): PadBinding[] {
  const own = ctx === "page" ? [] : (game?.bindings(ctx) ?? []);
  return [...builtIn().filter((b) => !!b.more === more), ...own.filter((b) => !!b.more === more)].map(onThisPad);
}
/** How many buttons the controller in hand shows the page (0: none seen yet, every button taken as there). */
let padButtons = Number(kept<unknown>("heroes.padButtons", 0)) || 0;
/** A binding on the button this controller has for it: its own, or its `else` where that one is missing. */
const onThisPad = (b: PadBinding): PadBinding => (b.else && padButtons && INDEX[b.button] >= padButtons ? { ...b, button: b.else } : b);

// --- the controller, read each frame ---

const buttons = new PadButtons();
/** No controller (unplugged, asleep): every button it held is let go. */
const NONE: PadSnapshot = { buttons: [], axes: [] };
/** The click and the right click held through us. */
let clickHeld = false;
let infoHeld = false;
let layer = false;
let lastFrame = 0;

function readPad(): Gamepad | null {
  const pads = navigator.getGamepads?.() ?? [];
  for (const p of pads) if (p && p.connected && p.buttons.length >= 16) return p;
  return null;
}

function run(b: PadBinding) {
  track(`pad:${b.more ? "L2+" : ""}${b.button}:${b.key ?? b.label}`);
  if (b.act) b.act();
  else if (b.key) pressKey(b.key, b.ctrl, b.shift);
  // (What it changed shows in the next frame: the tab row's open tab, a glyph's place.)
  requestAnimationFrame(refresh);
}

function down(btn: PadButton, now: number) {
  if (btn === "l2") return setLayer(true);
  if (focused) drawHint();
  const own = !layer && (focused || (aimed && !scope)) ? acts.find((x) => x.button === btn && !x.off && (x.key || x.act)) : undefined;
  if (own?.tap) return void (tapping = { b: own, btn, at: now });
  if (own) {
    run(own);
    if (own.repeat) buttons.repeat(btn, now);
    return;
  }
  if (!layer && btn === "south") {
    // (The cursor on nothing: ✕ is the window's answer still, its focus back on the OK.)
    const ok = answerAt();
    if (ok) setFocus(ok);
    // (A button that wants ✕ held, Begin: the ring, while the focus is on it.)
    const slow = focused && bindings(where(), false).find((x) => x.button === "south" && x.hold && x.act && x.near);
    const at = slow && game?.locate?.(slow.near!);
    if (slow && at && same(at, focused!)) return void (holding = { b: slow, btn, at: now });
    clickHeld = true;
    return press(pos.x, pos.y, 0);
  }
  // (□ is the right click, the original's info, unless the screen gives it a job of its own: the town's recruit all.)
  if (!layer && btn === "west" && !bindings(where(), layer).some((x) => x.button === "west" && (x.key || x.act))) {
    infoHeld = true;
    return press(pos.x, pos.y, 2);
  }
  if (!layer && btn === "east") {
    // (Out of a part of the screen entered on purpose first, one level at a time: Songs of Conquest's ○.)
    if (scope) return leaveFocus();
    const answer = popupAnswer();
    if (answer) return answer.click();
    if (game?.back?.(where())) return;
    return pressKey("Escape");
  }
  // (A window's own use of an arm, the split window's slider, comes before the focus; inside a part entered on purpose the focus wins.)
  const armBound = !scope && bindings(where(), layer).some((x) => x.button === btn && (x.key || x.act));
  if (!layer && isArm(btn) && !armBound && stepFocus(btn)) return void buttons.repeat(btn, now);
  const b = bindings(where(), layer).find((x) => x.button === btn && (x.key || x.act));
  if (!b) return;
  // (Its button on screen greyed: nothing, as a click on it would do.)
  if (b.near && !b.near.startsWith("#") && game?.greyed?.(b.near)) return;
  if (b.hold) return void (holding = { b, btn, at: now });
  run(b);
  if (b.repeat) buttons.repeat(btn, now);
}

/**
 * The button ✕ answers the screen with (a window's OK: the binding with `near` and `onFocus`) while the cursor is on
 * nothing else that can be pressed: a stick brushed by a thumb took the focus off the OK, the glyphs went and ✕ did
 * nothing until the cursor was steered back onto the button (2026-11-21: "annoying every time").
 */
function answerAt(): DOMRect | null {
  if (focused || scope) return null;
  const ctx = where();
  const b = bindings(ctx, false).find((x) => x.button === "south" && x.onFocus && x.near);
  const r = (b && game?.locate?.(b.near!)) || null;
  if (!r || game?.over?.(ctx, pos.x, pos.y)) return null;
  return r;
}

/** A binding held to be done (`hold`), since `at`; the ring shows how far. */
let holding: { b: PadBinding; btn: PadButton; at: number } | null = null;
let tapping: { b: PadBinding; btn: PadButton; at: number } | null = null;
let ring: HTMLDivElement | null = null;
function drawHold(now: number) {
  // (A tap's button still down after a quarter second: held, its plain job, the right click.)
  if (tapping && now - tapping.at > 250) (tapping = null), (infoHeld = true), press(pos.x, pos.y, 2);
  if (!holding) return void (ring && (ring.hidden = true));
  const p = Math.min(1, (now - holding.at) / (holding.b.hold ?? 1));
  if (p >= 1) {
    const b = holding.b;
    holding = null;
    if (ring) ring.hidden = true;
    return run(b);
  }
  if (!ring) {
    ring = document.createElement("div");
    ring.id = "padHold";
    document.body.append(ring);
  }
  // Around the button it stands for, else over the bar's item.
  const r = (holding.b.near && (holding.b.near.startsWith("#") ? document.querySelector(holding.b.near)?.getBoundingClientRect() : game?.locate?.(holding.b.near))) || null;
  if (!r) return;
  const size = Math.max(r.width, r.height) + 18;
  Object.assign(ring.style, { left: `${r.left + r.width / 2 - size / 2}px`, top: `${r.top + r.height / 2 - size / 2}px`, width: `${size}px`, height: `${size}px` });
  // (A custom property only through setProperty.)
  ring.style.setProperty("--p", `${Math.round(p * 360)}deg`);
  ring.hidden = false;
}

function up(btn: PadButton) {
  if (holding?.btn === btn) holding = null;
  if (tapping?.btn === btn) run(tapping.b), (tapping = null);
  if (btn === "l2") return setLayer(false);
  if (btn === "south" && clickHeld) {
    clickHeld = false;
    release(pos.x, pos.y, 0);
    // (A pane entered to pick one thing, a hero or a town in the map's lists, a button: picked, back to the screen.)
    if (scope && game?.leavesOnPick?.(where(), scope)) leaveFocus();
  }
  if (btn === "west" && infoHeld) (infoHeld = false), release(pos.x, pos.y, 2);
}

function setLayer(on: boolean) {
  if (layer === on) return;
  layer = on;
  document.body.classList.toggle("padMore", on);
  drawBar(true);
}

let shownLast: unknown = null;
let ctxLast = "";
let settleAt = 0;
/** The prompts and the focus brought up to date with the screen (each quarter second, and when the screen changes). */
const refresh = () => void (padIsAway() || restHeld || (drawBar(), checkFocus(), drawBadges(), drawTabs()));

function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - (lastFrame || now)) / 1000);
  lastFrame = now;
  const pad = readPad();
  if (pad && pad.id !== padId) {
    if (!padId) document.body.classList.add("padLive");
    padId = pad.id;
    padButtons = pad.buttons.length;
    // (Kept: after a reload the browser hides the controller until its next press, and End turn showed the touchpad
    // this one doesn't have until then, the owner 2026-11-21.)
    keep("heroes.padButtons", String(padButtons));
    family = padFamily(pad.id);
    track(`pad:api:${pad.mapping || "raw"}:${pad.buttons.length}:${pad.id.slice(0, 48)}`);
    drawBar(true);
  }
  for (const e of buttons.step(pad ?? NONE, now)) {
    drives(true);
    if (e.type === "down") unrest(true), down(e.button, now);
    else if (e.type === "up") up(e.button);
    else {
      if (!layer && isArm(e.button) && stepFocus(e.button)) continue;
      const r = bindings(where(), layer).find((x) => x.button === e.button && x.repeat);
      if (r) run(r);
    }
  }
  drawHold(now);
  // (An info window up, opened by □ or by the aim at rest: the frame and the hint row step back, never drawn over it,
  // The owner 2026-11-22 "the highlight square still rendered over the pop-up".)
  document.body.classList.toggle("padInfo", restHeld || infoHeld);
  // (A window opened or closed, ☰ or a screen changed: its focus and glyphs now, then once more as it settles, rather
  // than at the next quarter-second check.)
  const onTop = game?.shown?.() ?? null;
  const ctxNow = where();
  if (onTop !== shownLast || ctxNow !== ctxLast) {
    shownLast = onTop;
    ctxLast = ctxNow;
    settleAt = now + 120;
    // (After this pass: what it measured before the change is let go first.)
    queueMicrotask(refresh);
  } else if (settleAt && now >= settleAt) (settleAt = 0), refresh();
  if (!pad) return;
  const lx = tilt(pad.axes[0]);
  const ly = tilt(pad.axes[1]);
  if (lx || ly) drives(true);
  const ctx = where();
  // A part of the screen entered on purpose (the map's panel): the stick steps the focus as the d-pad does.
  // A part of the screen entered with the d-pad is left as soon as the stick leans: the stick is the map's (the
  // battlefield's), the d-pad the panes'. (The stick stepped the pane's focus instead, and with a town picked in the
  // list the map could not be looked at any more: the owner 2026-11-21 "I cannot move the cursor around".)
  if (scope && (lx || ly)) leaveFocus();
  if (scope) {
    // (in the pane: the d-pad steps)
  } else if (game?.steer && (lx || ly || ctx !== steeredIn || slid || (aimed && now - hoverAt > 400))) {
    steeredIn = ctx;
    const at = game.steer(ctx, lx, ly, dt);
    // (The game's aim gone, a window or a screen over it: the cursor goes with it, rather than hanging over the hero
    // screen, the owner 2026-11-22 "cursor still hanging here in the middle of hero panel".)
    if (aimed && !at && cursorShown) showCursor(false);
    aimed = !!at;
    if (at) {
      // The aim stands still and the map moves under it: what it is over changes with every slide (and with a hero
      // walking by), so the page hears a move while the stick is held, once more as it stops, and now and then at
      // rest. (Only "when the aim moved" left the cursor's shape and the status line frozen: the owner 2026-11-21.)
      const due = lx || ly ? now - hoverAt > 50 : slid || now - hoverAt > 400;
      slid = !!(lx || ly);
      if (at.x !== pos.x || at.y !== pos.y || !cursorShown || due) {
        hoverAt = now;
        pos.x = at.x;
        pos.y = at.y;
        move(pos.x, pos.y, (clickHeld ? 1 : 0) | (infoHeld || restHeld ? 2 : 0));
        showCursor(true);
        // (What the aim is over now, once the hover has said so.)
        if (game.aimActs) requestAnimationFrame(drawHint);
      }
    } else stick(lx, ly, dt, now);
  } else stick(lx, ly, dt, now);
  rest(now, ctx, !!(lx || ly));
  const rx = tilt(pad.axes[2]);
  const ry = tilt(pad.axes[3]);
  if (rx || ry) {
    if (!game?.look?.(ctx, rx, ry, dt)) scrollUnder(mid(game?.scrolls?.(ctx)) ?? pos, rx, ry, dt);
  } else game?.look?.(ctx, 0, 0, dt);
}

/**
 * The controller is what the player has in hand now: the mouse's own pointer is put away (2026-11-17: "the
 * leftover mouse cursor left hanging somewhere" beside ours), until a real mouse moves again.
 */
let driving = false;
/** When the controller last did something. */
let padAt = 0;
function drives(on: boolean) {
  if (on) (padAt = performance.now()), padAway(false);
  if (driving === on) return;
  driving = on;
  document.body.classList.toggle("padDrives", on);
}

/** The game holds the aim itself (the map's middle): no ring round it, the cursor's shape says what it is over (2026-11-21: "I don't think I like the yellow circle"). */
let aimed = false;

/**
 * The aim at rest on something worth a look (PadGame.restInfo): its info window by itself after a moment, the right
 * button held for the player, let go at the next stick or button. (2026-11-21: only a stack's rough size in the
 * status line, "I have no idea how to make these pop up"; Songs of Conquest shows it as you hover.)
 */
let restAt = Infinity;
let restHeld = false;
function rest(now: number, ctx: string, moving: boolean) {
  // (Held until the stick or a button, whatever the window it opened does to the screen under it.)
  if (moving) restAt = now;
  if (restHeld || moving) return void (moving && unrest());
  // (The same for the highlight at rest on a thing with an info window, an artifact, a skill, a stack: "each
  // highlighted thing shows its pop-up", the owner's notes of 2026-11-16.)
  if (!(focused || (aimed && !scope)) || ctx === "page") return;
  if (now - restAt < 600 || clickHeld || infoHeld || holding || tapping || !extra("padRestInfo") || !game?.restInfo?.(ctx, focused)) return;
  restHeld = true;
  press(pos.x, pos.y, 2);
}
/** (`pressed`: by a button, which acts on the thing: no window again until the aim has moved.) */
function unrest(pressed = false) {
  if (pressed) restAt = Infinity;
  if (restHeld) (restHeld = false), release(pos.x, pos.y, 2);
}

/** When the page last heard where the game's aim is, and whether the stick was sliding the view then. */
let hoverAt = 0;
let slid = false;
/** The context the game's left stick last saw (a new one puts the cursor where the game wants it). */
let steeredIn = "";

/**
 * The left stick off the game's own aim: it steps the focus as the d-pad does, a step a lean and on at the d-pad's pace
 * while held, wherever the screen has things to focus (2026-11-21: "left joystick should never be a floating
 * cursor", "a discrete highlight cursor"). A free cursor only where a screen gives the focus nothing.
 */
let stickNext = 0;
function stick(lx: number, ly: number, dt: number, now: number) {
  if (!lx && !ly) return void (stickNext = 0);
  if (!targetsNow()) return freeCursor(lx, ly, dt, now);
  if (Math.hypot(Math.sqrt(Math.abs(lx)), Math.sqrt(Math.abs(ly))) < 0.3 || now < stickNext) return; // (`tilt` squares the lean)
  stickNext = now + (stickNext ? 130 : 300);
  stepFocus(Math.abs(lx) > Math.abs(ly) ? (lx < 0 ? "left" : "right") : ly < 0 ? "up" : "down");
}

/** The left stick moving the cursor of ours freely (R2 held: slowly, to aim at something small). */
function freeCursor(lx: number, ly: number, dt: number, now: number) {
  stickAt = now;
  const k = SPEED * innerWidth * dt * (buttons.held("r2") ? FINE : 1);
  pos.x = Math.max(0, Math.min(innerWidth - 1, pos.x + lx * k));
  pos.y = Math.max(0, Math.min(innerHeight - 1, pos.y + ly * k));
  move(pos.x, pos.y, (clickHeld ? 1 : 0) | (infoHeld ? 2 : 0));
  showCursor(true);
  // (The stick took the cursor off the focused thing; a brush of the stick that leaves it on the thing changes nothing.)
  if (focused && !(pos.x >= focused.left && pos.x <= focused.right && pos.y >= focused.top && pos.y <= focused.bottom)) setFocus(null);
}

// --- the d-pad's focus: a frame on one of the screen's own buttons, the cursor on it ---

/** A part of the screen entered on purpose (focusInto), left with ○; null: the screen's own focus, if it has one. */
let scope: string | null = null;
let focused: DOMRect | null = null;
let focusEl: HTMLDivElement | null = null;

const targetsNow = (): DOMRect[] | null => (where() === "page" ? pageTargets() : (game?.targets?.(where(), scope) ?? null));

/** Steps the focus toward `arm` (which thing: pad/focusStep.ts); false where the d-pad has no focus to move (its bindings then). */
function stepFocus(arm: PadButton): boolean {
  const list = targetsNow();
  if (!list) return false;
  if (!list.length) return true;
  const from = focused && list.some((r) => same(r, focused!)) ? focused : null;
  const fx = from ? from.left + from.width / 2 : pos.x;
  const fy = from ? from.top + from.height / 2 : pos.y;
  const best = nextFocus(list, from, fx, fy, arm as Arm);
  if (best) setFocus(best);
  // (Nothing further that way: a list under the focus scrolls on by a wheel's notch, at once, and the focus stays where
  // it is, on the row that came: the owner 2026-11-21 on the map's hero list, "as soon as I'm at the bottom one and press once
  // again, I would expect it to scroll". The right stick scrolls too.)
  else if (scope && (arm === "left" || arm === "right")) {
    // (Sideways off a pane's edge: into the pane that arm opens from the screen itself, the hero list to the buttons
    // to the town list, with no ○ between.)
    const next = bindings(where(), false).find((x) => x.button === arm && x.act);
    if (next) leaveFocus(), run(next);
  } else if (from && (arm === "up" || arm === "down")) {
    under(fx, fy).dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, clientX: fx, clientY: fy, deltaY: arm === "down" ? 100 : -100 }));
    move(fx, fy, 0);
  }
  return true;
}

const same = sameBox;

/** (`start`: where a window's focus starts, not a step of the player's: no info window by itself there, the owner 2026-11-22 on the level-up window, "you always get a pop-up no matter what you do covering. You cannot just look at the dialogue".) */
function setFocus(r: DOMRect | null, start = false) {
  focused = r;
  restAt = start ? Infinity : performance.now();
  if (!focusEl) {
    if (!r) return;
    focusEl = document.createElement("div");
    focusEl.id = "padFocus";
    document.body.append(focusEl);
  }
  focusEl.hidden = !r;
  if (!r) return void drawHint();
  if (startKey) {
    remembered.set(startKey, r);
    if (remembered.size > 20) remembered.delete(remembered.keys().next().value);
  }
  Object.assign(focusEl.style, { left: `${r.left - 4}px`, top: `${r.top - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px` });
  // (A thing that lights itself, a town's building: no frame round it, ✕'s glyph beside it.)
  const bare = !!game?.bare?.(where(), r);
  focusEl.classList.toggle("bare", bare);
  const inner = bare && prompts() ? glyph("south") : "";
  if (focusEl.innerHTML !== inner) focusEl.innerHTML = inner;
  // The cursor on it: the page's hover follows (a lit button, the status line), and ✕ clicks it.
  pos.x = r.left + r.width / 2;
  pos.y = r.top + r.height / 2;
  move(pos.x, pos.y, 0);
  showCursor(false);
  requestAnimationFrame(() => (drawHint(), drawBadges()));
}

/** Into a part of the screen (the map's panel, `scope` as PadGame.targets knows it), its first target toward `arm`. */
export function focusInto(into: string, arm: PadButton = "right", first = false) {
  scope = into;
  setFocus(null);
  const list = targetsNow();
  if (!list?.length) return void (scope = null);
  // (`first`: the part's first in its own order, the battle queue's stack whose turn it is.)
  if (first) setFocus(list[0]);
  else stepFocus(arm);
}

function leaveFocus() {
  scope = null;
  setFocus(null);
  steeredIn = "";
}

/** Keeps the focus honest: a window that closed, a screen that changed, takes it away. */
let startKey: unknown = null;
let startPending = false;
/** The focus each window had last (by its focusStart key). */
const remembered = new Map<unknown, DOMRect>();
function checkFocus() {
  const start = scope ? null : where() === "page" ? pageStart() : (game?.focusStart?.(where()) ?? null);
  // (A window may show before its OK can be found, still hidden while it settles: the start waits for it.)
  if (start && (start.key !== startKey || (startPending && start.at))) {
    startKey = start.key;
    // (Back on a window left for another, the split window over the hero screen: the focus where it was.)
    const was = remembered.get(start.key);
    const at = was && (targetsNow() ?? []).find((r) => same(r, was));
    startPending = !at && !start.at;
    if (at || start.at) setFocus(at || start.at, true);
  } else if (!start) (startKey = null), (startPending = false);
  const list = targetsNow();
  if (scope && (!list || !list.length)) return leaveFocus();
  if (focused && !(list ?? []).some((r) => same(r, focused!))) {
    // (A window still settling when it opened: its OK moved since, the focus follows it rather than vanishing.)
    const again = start?.at && start.key === startKey && (list ?? []).find((r) => same(r, start.at!));
    setFocus(again || null, true);
  }
  drawHint();
}

/** What the buttons do to the focused thing (PadGame.focusActs), and its row under the focus frame. */
let acts: PadBinding[] = [];
let hintEl: HTMLDivElement | null = null;
function drawHint() {
  // (The focused thing's, or with no focus the game's own aim's: a box of a hex's size round the cursor.)
  const at = focused ?? (aimed && !scope ? new DOMRect(pos.x - 30, pos.y - 34, 60, 68) : null);
  acts = (focused ? game?.focusActs?.(where(), focused) : at && game?.aimActs?.(where())) || [];
  drawCarry((prompts() && where() !== "page" && game?.carried?.(where())) || null, at);
  const html = prompts() && at ? acts.map((b) => (b.off ? `<span class="off"><b>${b.label}</b></span>` : `<span>${glyph(b.button)}<b>${b.label}</b></span>`)).join("") : "";
  if (!hintEl) {
    if (!html) return;
    hintEl = document.createElement("div");
    hintEl.id = "padHint";
    document.body.append(hintEl);
  }
  hintEl.hidden = !html;
  if (!html || !at) return;
  if (hintEl.innerHTML !== html) hintEl.innerHTML = html;
  // (In the screen's own status line, at its right end, when it has one: the owner 2026-11-17 "visually integrated"; else
  // under the frame, or over it near the screen's foot, kept on screen sideways.)
  const dock = game?.hintDock?.(where()) ?? null;
  hintEl.classList.toggle("docked", !!dock);
  let x: number, y: number;
  if (dock) {
    x = dock.right - hintEl.offsetWidth - 6;
    y = dock.top + (dock.height - hintEl.offsetHeight) / 2;
  } else {
    const below = at.bottom + 8 + hintEl.offsetHeight < innerHeight;
    x = Math.max(4, Math.min(innerWidth - hintEl.offsetWidth - 4, at.left + at.width / 2 - hintEl.offsetWidth / 2));
    y = below ? at.bottom + 8 : at.top - 8 - hintEl.offsetHeight;
  }
  Object.assign(hintEl.style, { left: `${Math.round(x)}px`, top: `${Math.round(y)}px` });
}

const drawTabs = () => (drawTabRow((prompts() && where() !== "page" && game?.tabs?.(where())) || null, glyph), drawScroll((prompts() && where() !== "page" && game?.scrolls?.(where())) || null));
const mid = (r?: DOMRect | null) => r && { x: r.left + r.width / 2, y: r.top + r.height / 2 };

/**
 * What the controller has highlighted (client px): the focus frame's thing, or a box round the game's aim; null while
 * the controller isn't what the player has in hand. A pop-up opens beside it, never over it (2026-11-22: "the
 * tooltip should be shown to the side ... and not over the item that is highlighted").
 */
export function padHighlight(): DOMRect | null {
  if (!driving || padIsAway()) return null;
  return focused ?? (aimed && !scope ? new DOMRect(pos.x - 30, pos.y - 34, 60, 68) : null);
}

/** Where the cursor of ours stands (client px). */
export const cursorAt = () => ({ x: pos.x, y: pos.y });
/** Puts the cursor of ours at (x, y) client px (a game's aim: the attack side in a battle). */
export function setCursor(x: number, y: number) {
  pos.x = Math.max(0, Math.min(innerWidth - 1, x));
  pos.y = Math.max(0, Math.min(innerHeight - 1, y));
  move(pos.x, pos.y, 0);
  showCursor(true);
}

// --- the cursor of ours: the picture the page's own cursor has at that spot ---

const ARROW =
  "data:image/svg+xml," +
  encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="26" height="34" viewBox="0 0 26 34"><path d="M1 1 L1 28 L8 21 L13 32 L18 30 L13 19 L23 19 Z" fill="#f0d27a" stroke="#000" stroke-width="2"/></svg>');
let cursorShown = false;
let pictureAt = 0;
function showCursor(on: boolean) {
  if (on !== cursorShown) cursorEl.hidden = !(cursorShown = on);
  cursorEl.style.transform = `translate(${Math.round(pos.x)}px, ${Math.round(pos.y)}px)`;
  const now = performance.now();
  if (on && now - pictureAt > 90) {
    pictureAt = now;
    // (The game's canvas carries its cursor itself, else it is the game's arrow; never the computed style: the
    // mouse's pointer is put away while the controller drives, body.padDrives.)
    const el = under(pos.x, pos.y);
    const css = (el instanceof HTMLCanvasElement && el.style.cursor) || document.documentElement.style.getPropertyValue("--hota-cursor");
    const m = /url\(["']?([^"')]+)["']?\)\s*(\d+)?\s*(\d+)?/.exec(css);
    const src = m ? m[1] : ARROW;
    if (cursorImg.getAttribute("src") !== src) cursorImg.src = src;
    cursorImg.style.transform = m ? `translate(${-(+(m[2] ?? 0))}px, ${-(+(m[3] ?? 0))}px)` : "";
  }
}

// --- the prompts: the bar along the foot, and glyphs beside the buttons on screen ---

/** A button in the names of the controller in hand (`of`: another make's, the catalog's). */
export const glyph = (b: PadButton, of: PadFamily = family) => glyphOf(b, of);
const prompts = () => extra("padPrompts");

let drawn = "";
function drawBar(force = false) {
  if (!bar) return;
  // (No bar along the foot any more: barHtml stays for the UI catalog's picture of what each screen binds.)
  bar.hidden = true;
  if (!prompts()) return void (badges.hidden = true);
  const ctx = where();
  const key = `${ctx}|${layer}|${family}`;
  if (key === drawn && !force) return;
  drawn = key;
  bar.innerHTML = barHtml(ctx, layer, game);
}

/** The bar's items for a screen (pad/bar.ts), the platform's three first. */
export const barHtml = (ctx: string, more: boolean, g: PadGame | null) => barItems(ctx, more, g, builtIn, glyph);
/** The bar drawn into another document (the UI catalog's frame), with its own styles. */
export const previewBar = (doc: Document, ctx: string, more: boolean, g: PadGame) => drawBarInto(doc, barHtml(ctx, more, g), more, padCss);

function drawBadges() {
  if (!badges || !prompts() || !game?.locate) return void (badges && (badges.hidden = true));
  badges.hidden = false;
  const out: { place: string; glyph: string; style: Partial<CSSStyleDeclaration> }[] = [];
  for (const b of bindings(where(), layer)) {
    if (!b.near) continue;
    const r = b.near.startsWith("#") ? (document.querySelector(b.near)?.getBoundingClientRect() ?? null) : game.locate(b.near);
    if (!r || r.width < 4) continue;
    if (b.onFocus && !(focused ? same(r, focused) : !!answerAt())) continue;
    // Set into the thing it presses (2026-11-17: "visually integrated", not stuck on top): corner, a small coin in
    // its lower right corner, inside; head, the whole box is a pane's head and the coin sits in its middle on the
    // pane's own backing (the list's top, where its scroll arrow was); edge, on the middle of its top border, as the
    // frame's own gems; medal, over a round ornament of the frame (the minimap's S); before / after, beside it (a slider's arrows, too small to hold one).
    const place = b.place ?? "corner";
    const inset = Math.max(2, Math.round(r.height * 0.06));
    const x = place === "edge" || place === "head" || place === "medal" || place === "slot" ? r.left + r.width / 2 : place === "after" ? r.right + 2 : place === "before" ? r.left - 2 : r.right - inset;
    const y = place === "before" || place === "after" || place === "head" || place === "medal" || place === "slot" ? r.top + r.height / 2 : place === "edge" ? r.top : r.bottom - inset;
    // (slot: a place made for it in the layout, the battle's strip, the map panel's band: centred, as big as it holds.)
    const slot = place === "slot";
    // (corner: set into the button it presses, sized from it, the owner 2026-11-17 "integrate glyph into it": about two fifths
    // of the button's height, never so small a TV can't show it.)
    const size = place === "head" ? { width: `${Math.round(r.width)}px`, height: `${Math.round(r.height)}px` } : slot ? { fontSize: `${Math.round((r.height * 0.78) / 1.45)}px` } : place === "corner" ? { fontSize: `${Math.round(Math.max(12, Math.min(34, r.height * 0.36)))}px` } : {};
    out.push({ place, glyph: glyph(b.button), style: { left: `${Math.round(x)}px`, top: `${Math.round(y)}px`, ...size } });
  }
  const key = JSON.stringify(out); // (placed in code: no style attribute under the page's policy, html.ts addCss)
  if (badges.dataset.key === key) return;
  badges.dataset.key = key;
  badges.replaceChildren(
    ...out.map((o) => {
      const s = Object.assign(document.createElement("span"), { className: `padBadge ${o.place}`, innerHTML: o.glyph });
      return (Object.assign(s.style, o.style), s);
    }),
  );
}

/**
 * The mouse or the keyboard taken up: the controller is put down, and the page is the desktop's again, its layout and
 * its controls, until the controller's next press (2026-11-21 on his Mac: "no way to switch back to desktop").
 */
let mouseAt = 0;
let mouseRun = 0;
function putDown() {
  if (padIsAway() || performance.now() - padAt < 500) return;
  unrest();
  setFocus(null);
  scope = null;
  showCursor(false);
  drives(false);
  padAway(true);
}

let started = false;
/** Controller play from now on, the game's buttons from `g` (once; a later page's game replaces the bindings). */
export function setupPad(g: PadGame) {
  game = g;
  if (started) return void drawBar(true);
  started = true;
  document.body.classList.add("padOn");
  addCss(padCss, "pad");
  pos.x = innerWidth / 2;
  pos.y = innerHeight / 2;
  cursorEl = document.createElement("div");
  cursorEl.id = "padCursor";
  cursorEl.hidden = true;
  cursorImg = document.createElement("img");
  cursorImg.alt = "";
  cursorEl.append(cursorImg);
  bar = document.createElement("div");
  bar.id = "padBar";
  badges = document.createElement("div");
  badges.id = "padBadges";
  document.body.append(bar, badges, cursorEl);
  // A real mouse: ours follows it and steps aside.
  window.addEventListener(
    "pointermove",
    (e) => {
      if (!e.isTrusted || e.pointerType !== "mouse") return;
      // (A move of nothing, as the browser sends under a resting pointer when the page changes, takes nothing over.)
      if (Math.abs(e.movementX) + Math.abs(e.movementY) < 1 && driving) return;
      pos.x = e.clientX;
      pos.y = e.clientY;
      if (performance.now() - stickAt > 300) showCursor(false), drives(false);
      // (A mouse really moved, not brushed: a hand's width within a second.)
      const now = performance.now();
      if (now - mouseAt > 1000) mouseRun = 0;
      mouseAt = now;
      if ((mouseRun += Math.abs(e.movementX) + Math.abs(e.movementY)) > 160) putDown();
    },
    true,
  );
  window.addEventListener("pointerdown", (e) => e.isTrusted && e.pointerType === "mouse" && putDown(), true);
  // (A key of the keyboard's, not one the system makes of a controller's button, as a phone does of the d-pad: those
  // come with the button itself.)
  window.addEventListener("keydown", (e) => e.isTrusted && setTimeout(() => performance.now() - padAt > 500 && putDown(), 150), true);
  languageChanged.add(() => drawBar(true));
  setInterval(refresh, 250);
  // The page's shape keeps the bar's room: the game lays out again above it.
  drawBar(true);
  dispatchEvent(new Event("resize"));
  requestAnimationFrame(frame);
  track("pad:on");
  // (The probes put the cursor somewhere at once.)
  if (import.meta.env.DEV) Object.assign(window, { __padPos: () => ({ ...pos }), __padWhere: () => [where(), game?.context(), scope], __padTargets: () => targetsNow()?.map((r) => [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]), __padFocused: () => focused && [Math.round(focused.left), Math.round(focused.top)], __padAt: (x: number, y: number) => ((pos.x = x), (pos.y = y), move(x, y, 0), showCursor(true)) });
}
