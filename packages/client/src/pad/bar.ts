// The controller's prompts as one bar (pad/index.ts): no longer along the foot of the game (2026-11-16), kept for
// the UI catalog's picture of what each screen binds.
import { tr } from "../i18n/index.ts";
import type { PadButton } from "./buttons.ts";
import { STICK } from "./glyphs.ts";
import type { PadBinding, PadGame } from "./index.ts";
import { addCss } from "../html.ts";

/** The bar's items for a screen (`more`: L2 held): what `g`'s buttons do there, the platform's (`builtIn`) first. */
export function barItems(ctx: string, more: boolean, g: PadGame | null, builtIn: () => PadBinding[], glyph: (b: PadButton) => string): string {
  const of = (m: boolean) => [...builtIn().filter((b) => !!b.more === m), ...(ctx === "page" ? [] : (g?.bindings(ctx) ?? [])).filter((b) => !!b.more === m)];
  const list = of(more).filter((b) => !b.quiet);
  // The d-pad's four as one item when they walk / step together.
  const items: string[] = [];
  const pads = list.filter((b) => ["up", "down", "left", "right"].includes(b.button));
  const same = pads.length === 4 && pads.every((b) => b.label === pads[0].label);
  for (const b of list) {
    if (same && pads.includes(b)) {
      if (b === pads[0]) items.push(`<span class="padItem"><i class="padGlyph g-dpad">✚</i>${b.label}</span>`);
      continue;
    }
    items.push(`<span class="padItem">${glyph(b.button)}${b.hold ? tr("%1 (hold)", b.label) : b.label}</span>`);
  }
  const look = ctx === "page" ? tr("Scroll") : g?.lookLabel ? g.lookLabel(ctx) : tr("Scroll");
  const sticks = look ? `<span class="padItem">${STICK}${look}</span>` : "";
  // (L2's layer named only where it holds something.)
  const deeper = of(true).length > 0;
  // (Fine aim waits on L2's bar where there is one: one line on the map's.)
  const fine = `<span class="padItem">${glyph("r2")}${tr("Fine aim")}</span>`;
  const tail = more ? `<span class="padItem padNow">${glyph("l2")}${tr("held")}</span>${fine}` : deeper ? `<span class="padItem">${glyph("l2")}${tr("More")}</span>` : fine;
  return `${sticks}${items.join("")}${tail}`;
}

/** The bar drawn into another document (the UI catalog's frame), with the layer's styles. */
export function drawBarInto(doc: Document, html: string, more: boolean, css: string) {
  addCss(css, "padBar", doc);
  const el = doc.createElement("div");
  el.id = "padBar";
  el.innerHTML = html;
  doc.body.append(el);
  if (more) doc.body.classList.add("padMore");
}
