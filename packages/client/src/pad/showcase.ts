// ☰ → Show controller (2026-11-17: "a semitransparent controller in overlay with inputs captured highlighted for
// recording showcase", a platform part): a see-through controller drawn at the page's left side, half way down (the owner 11-17: out of the way of the bottom bars), every button lit
// while it is held (the triggers filled as far as they are pulled), the sticks' knobs where they lean, the face
// buttons named as the controller in hand names them. It reads the Gamepad API itself, so it shows what the hand does
// whatever the game makes of it, and it lets every touch and click through. The switch is kept per device.
import { keepText, keptText } from "../kept.ts";
import { BUTTONS, GLYPHS, INDEX, type PadButton, padFamily } from "./buttons.ts";
import { addCss } from "../html.ts";

const KEY = "padShowcase";
let el: HTMLDivElement | null = null;
let frame = 0;

/** Whether the overlay is on (this device's choice). */
export function showcaseOn(): boolean {
  return keptText(KEY) === "1";
}

/** A controller is (or was) in hand on this page: the ☰ tile shows then, or while the overlay is on. */
export const padSeen = () => showcaseOn() || [...(navigator.getGamepads?.() ?? [])].some((p) => p?.connected);

export function setShowcase(on: boolean) {
  keepText(KEY, on ? "1" : "0");
  if (on) start();
  else stop();
}

/** At the page's start: back on if it was left on. */
export function setupShowcase() {
  if (showcaseOn()) start();
}

// The drawing, in a 320 x 200 box: where each button sits on a two-gripped pad.
const FACE: [PadButton, number, number][] = [["north", 246, 74], ["south", 246, 122], ["west", 222, 98], ["east", 270, 98]];
const ARMS: [PadButton, number, number, number, number][] = [["up", 66, 74, 16, 20], ["down", 66, 102, 16, 20], ["left", 44, 90, 20, 16], ["right", 84, 90, 20, 16]];
const SMALL: [PadButton, number, number, number, number, number][] = [
  ["l1", 38, 30, 64, 12, 6], ["r1", 218, 30, 64, 12, 6],
  ["create", 110, 52, 12, 20, 6], ["options", 198, 52, 12, 20, 6],
  ["touchpad", 128, 40, 64, 44, 8],
];
const TRIGGERS: [PadButton, number][] = [["l2", 44], ["r2", 224]];
const STICKS: [PadButton, number, number, number][] = [["l3", 116, 140, 0], ["r3", 204, 140, 2]];

function svg(family: ReturnType<typeof padFamily>): string {
  const g = GLYPHS[family];
  const part = (b: PadButton, shape: string) => `<g data-b="${b}">${shape}</g>`;
  return `<svg viewBox="0 0 320 200" xmlns="http://www.w3.org/2000/svg">
  <path class="body" d="M70 36 H250 C290 36 312 70 314 120 C316 168 300 194 276 194 C254 194 244 176 232 160 C222 148 212 146 200 146 H120 C108 146 98 148 88 160 C76 176 66 194 44 194 C20 194 4 168 6 120 C8 70 30 36 70 36 Z"/>
  ${TRIGGERS.map(([b, x]) => part(b, `<rect class="key" x="${x}" y="6" width="52" height="18" rx="7"/><rect class="fill" x="${x}" y="6" width="52" height="18" rx="7"/><text x="${x + 26}" y="19">${g[b]}</text>`)).join("")}
  ${SMALL.map(([b, x, y, w, h, r]) => part(b, `<rect class="key" x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/>${b === "l1" || b === "r1" ? `<text x="${x + w / 2}" y="${y + 10}">${g[b]}</text>` : ""}`)).join("")}
  ${ARMS.map(([b, x, y, w, h]) => part(b, `<rect class="key" x="${x}" y="${y}" width="${w}" height="${h}" rx="3"/>`)).join("")}
  ${FACE.map(([b, x, y]) => part(b, `<circle class="key" cx="${x}" cy="${y}" r="11"/><text class="face f-${family} g-${b}" x="${x}" y="${y + 5}">${g[b]}</text>`)).join("")}
  ${STICKS.map(([b, x, y]) => `<circle class="well" cx="${x}" cy="${y}" r="21"/>${part(b, `<circle class="key knob" cx="${x}" cy="${y}" r="13"/>`)}`).join("")}
</svg>`;
}

let drawnFor = "";
function draw() {
  frame = requestAnimationFrame(draw);
  if (!el) return;
  const pad = [...(navigator.getGamepads?.() ?? [])].find((p) => p?.connected && p.buttons.length >= 16) ?? null;
  const family = padFamily(pad?.id ?? "");
  if (drawnFor !== family) {
    drawnFor = family;
    el.innerHTML = svg(family);
  }
  el.classList.toggle("idle", !pad);
  for (const b of BUTTONS) {
    const g = el.querySelector<SVGGElement>(`[data-b="${b}"]`);
    if (!g) continue;
    const v = pad?.buttons[INDEX[b]];
    g.classList.toggle("on", !!v?.pressed);
    if (b === "l2" || b === "r2") {
      const fill = g.querySelector<SVGRectElement>(".fill");
      fill?.setAttribute("width", String(Math.round(52 * (v?.value ?? 0))));
    }
  }
  for (const [b, x, y, axis] of STICKS) {
    const knob = el.querySelector<SVGCircleElement>(`[data-b="${b}"] .knob`);
    const ax = pad?.axes[axis] ?? 0;
    const ay = pad?.axes[axis + 1] ?? 0;
    knob?.setAttribute("cx", String(x + ax * 9));
    knob?.setAttribute("cy", String(y + ay * 9));
    knob?.classList.toggle("lean", Math.hypot(ax, ay) > 0.2);
  }
}

// (Its own look, not pad.css: the overlay is on before any button is pressed, while the layer still sleeps.)
const CSS = `
#padShowcase { position: fixed; left: 12px; top: 50%; transform: translateY(-50%); width: min(280px, 30vw); z-index: 2147483000;
  pointer-events: none; opacity: 0.8; filter: drop-shadow(0 2px 6px rgba(0,0,0,0.6)); }
#padShowcase.idle { opacity: 0.35; }
#padShowcase svg { display: block; width: 100%; height: auto; }
#padShowcase .body { fill: rgba(24, 18, 12, 0.55); stroke: rgba(222, 186, 105, 0.8); stroke-width: 2; }
#padShowcase .key { fill: rgba(60, 46, 32, 0.75); stroke: rgba(222, 186, 105, 0.7); stroke-width: 1.5; }
#padShowcase .well { fill: rgba(0, 0, 0, 0.35); stroke: rgba(222, 186, 105, 0.4); stroke-width: 1; }
#padShowcase .fill { fill: rgba(255, 214, 102, 0.85); stroke: none; }
#padShowcase text { font: bold 11px sans-serif; fill: #f3dfae; text-anchor: middle; }
#padShowcase text.face { font-size: 14px; }
#padShowcase .f-playstation.g-south { fill: #8fb4ff; } #padShowcase .f-playstation.g-east { fill: #ff7a7a; }
#padShowcase .f-playstation.g-west { fill: #f6a3dc; } #padShowcase .f-playstation.g-north { fill: #4fe0b4; }
#padShowcase .f-xbox.g-south { fill: #7fd66b; } #padShowcase .f-xbox.g-east { fill: #ff7a7a; }
#padShowcase .f-xbox.g-west { fill: #6fb3ff; } #padShowcase .f-xbox.g-north { fill: #f2d15c; }
#padShowcase .on .key, #padShowcase .key.lean { fill: rgba(255, 214, 102, 0.95); stroke: #fff6d8; }
#padShowcase .on text { fill: #2a1a08; }
`;

function start() {
  if (el) return;
  addCss(CSS, "padShowcase");
  el = document.createElement("div");
  el.id = "padShowcase";
  el.setAttribute("aria-hidden", "true");
  document.body.append(el);
  drawnFor = "";
  draw();
}

function stop() {
  cancelAnimationFrame(frame);
  el?.remove();
  el = null;
}
