// Fast mode for agents (and impatient players): no animation waits. On with "?agent=1" in the
// address, or localStorage "heroes.fast" = "1". Quick combat turns it on (and the sounds off) for
// the rest of one battle.
import { keptText } from "./kept.ts";
const fromUrl = new URLSearchParams(location.search).has("agent");
const stored = keptText("heroes.fast") === "1";
const base = fromUrl || stored;

export let fast = base;
/** Quick combat under way: no waits and no sounds. */
export let quick = false;

export function setQuick(on: boolean) {
  quick = on;
  fast = on || base;
}
