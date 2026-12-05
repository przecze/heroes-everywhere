// The page's one HTML escaper, for text put in markup or in an attribute (double- or single-quoted): the five
// characters that matter, by their names. (The server's own is http.ts escapeHtml.) Before 11-05 nine files kept
// their own, some missing a quote or ">", which an attribute or a stray ">" in a name could break.
const NAMED: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (t: string): string => t.replace(/[&<>"']/g, (c) => NAMED[c]);

const added = new WeakMap<Document, Set<string>>();
/**
 * A stylesheet made in code, for `doc` (another document: the catalog's frames), once per `key`. A constructed sheet
 * (CSSOM), not a <style> element: the page's Content-Security-Policy allows no inline style (securityHeaders.ts, since
 * 2026-11-25), and CSSOM is outside it. Nor does any markup carry a style="…" attribute: a class, or a value set in
 * code (el.style.x = …, `setStyles`).
 */
export function addCss(css: string, key: string, doc: Document = document) {
  const seen = added.get(doc) ?? new Set();
  added.set(doc, seen);
  if (seen.has(key)) return;
  seen.add(key);
  const sheet = new (doc.defaultView ?? window).CSSStyleSheet();
  sheet.replaceSync(css);
  doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
}

/** Sizes the markup holds as numbers, set in code (no style attribute, see `addCss`): `data-w="40"` a width in
 *  percent (a bar's fill), `data-flex="3"` a share of its row. Call it on what was just filled with innerHTML. */
export function applySizes(root: ParentNode) {
  root.querySelectorAll<HTMLElement>("[data-w]").forEach((e) => (e.style.width = `${Number(e.dataset.w) || 0}%`));
  root.querySelectorAll<HTMLElement>("[data-flex]").forEach((e) => (e.style.flex = String(Number(e.dataset.flex) || 0)));
}
