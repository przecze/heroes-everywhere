// The controller's cursor as the page feels it (pad/index.ts): the mouse events a click, a hold and a move would
// send at a point, and the game's hotkeys as the keyboard would press them. Nothing of the controller itself here.

/** The element under the cursor (ours never is: it lets the pointer through). */
export const under = (x: number, y: number) => document.elementFromPoint(x, y) ?? document.body;

/** A mouse event of ours at the cursor, as the browser would send it. */
function fire(type: string, x: number, y: number, button: number, buttons: number, el: Element = under(x, y)) {
  const init: PointerEventInit = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, screenX: x, screenY: y, button, buttons, pointerId: 1, pointerType: "mouse", isPrimary: true, view: window };
  el.dispatchEvent(type.startsWith("pointer") ? new PointerEvent(type, init) : new MouseEvent(type, init));
  return el;
}
const mask = (button: number) => (button === 2 ? 2 : 1);
export function press(x: number, y: number, button: number) {
  fire("pointerdown", x, y, button, mask(button));
  const el = fire("mousedown", x, y, button, mask(button));
  // (A text field or a list takes the focus as under a mouse.)
  const focusable = el.closest<HTMLElement>("input, textarea, select, button, [tabindex]");
  if (focusable) focusable.focus();
}
export function release(x: number, y: number, button: number) {
  fire("pointerup", x, y, button, 0);
  fire("mouseup", x, y, button, 0);
  fire(button === 2 ? "contextmenu" : "click", x, y, button, 0);
}
export function move(x: number, y: number, buttons: number) {
  // (One look under the cursor for both events: each look can make the browser lay the page out.)
  const el = under(x, y);
  fire("pointermove", x, y, 0, buttons, el);
  fire("mousemove", x, y, 0, buttons, el);
}

const CODES: Record<string, string> = { Escape: "Escape", Enter: "Enter", " ": "Space", ArrowUp: "ArrowUp", ArrowDown: "ArrowDown", ArrowLeft: "ArrowLeft", ArrowRight: "ArrowRight", Tab: "Tab" };
/** The game's own hotkey, as the keyboard would press it (to the focused text field when one has it: the game skips it there). */
export function pressKey(key: string, ctrl = false, shift = false) {
  const code = CODES[key] ?? (/^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : /^[0-9]$/.test(key) ? `Digit${key}` : key);
  const init: KeyboardEventInit = { key, code, bubbles: true, cancelable: true, composed: true, ctrlKey: ctrl, shiftKey: shift };
  const target = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : document.body;
  target.dispatchEvent(new KeyboardEvent("keydown", init));
  target.dispatchEvent(new KeyboardEvent("keyup", init));
}

/** The right stick over HTML: the nearest scrolling box under the cursor scrolls (else a wheel at the cursor, for the canvas). */
export function scrollUnder(pos: { x: number; y: number }, x: number, y: number, dt: number) {
  const dy = y * 1400 * dt;
  const dx = x * 1400 * dt;
  for (let el: Element | null = under(pos.x, pos.y); el; el = el.parentElement) {
    const s = getComputedStyle(el);
    if ((el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(s.overflowY)) || (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(s.overflowX))) {
      el.scrollBy(dx, dy);
      return;
    }
  }
  under(pos.x, pos.y).dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, clientX: pos.x, clientY: pos.y, deltaX: dx, deltaY: dy }));
}

