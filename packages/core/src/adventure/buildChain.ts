import { type Requirement } from "../townData.ts";
import { B, fullRequirement, meets, townInfo } from "./town.ts";
import { type AdvObject } from "./types.ts";

/** The buildings a town still needs for `id`, in an order they can go up (bases and requirements first); null if never.
 * Both computer engines plan their builds with it, so a rule of what needs what lives in `fullRequirement` alone. */
export function chainTo(o: AdvObject, id: number, have = new Set(o.town!.built), out: number[] = [], depth = 0): number[] | null {
  const info = townInfo(o);
  const b = info?.buildings[id];
  if (!b || depth > 12) return null;
  if (have.has(id)) return out;
  if (o.town!.forbidden?.includes(id) || b.key.startsWith("extra") || b.key === "ship" || id === B.GRAIL || id === B.SHIPYARD) return null;
  if (b.upgrades !== null && !have.has(b.upgrades) && !chainTo(o, b.upgrades, have, out, depth + 1)) return null;
  const need = (r: Requirement | null): boolean => {
    if (r === null || meets(r, have)) return true;
    if (typeof r === "number") return !!chainTo(o, r, have, out, depth + 1);
    const [op, ...rest] = r;
    if (op === "none") return true;
    if (op === "any") return rest.some((x) => need(x as Requirement));
    return rest.every((x) => need(x as Requirement));
  };
  // Through what stands too: a map's dwelling without its Fort leaves the next dwelling waiting for the Fort.
  if (!need(fullRequirement(info, id))) return null;
  if (!have.has(id)) (have.add(id), out.push(id));
  return out;
}
