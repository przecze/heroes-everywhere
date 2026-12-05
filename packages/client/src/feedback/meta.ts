// Release build: no notes, so nothing to describe them with; a page's context is kept and never read.
let pageMeta: () => Record<string, unknown> = () => ({});
export function setFeedbackMeta(fn: () => Record<string, unknown>): () => Record<string, unknown> {
  const was = pageMeta;
  pageMeta = fn;
  return was;
}
export function viewFrame(): Window | null {
  return null;
}
export function meta(): Record<string, unknown> {
  return {};
}
