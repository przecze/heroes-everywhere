// Recruiting in a town: one dwelling level's own window (recruitLevel) and HotA's Recruit all (massRecruit). Asked by
// a clicked dwelling (windows.ts), the fort's list, the creature pictures and the Recruit buttons of every layout.
import { type TownCtx } from "./townParts.ts";
import { recruitOffers, townTakes, levelCount } from "@heroes/core";
import { textTable } from "../ui/gameText.ts";
import { extra } from "../settings.ts";
import { messageBox } from "../ui/dialogs.ts";
import { recruitWindow } from "../ui/recruit.ts";
import { massRecruitWindow } from "../ui/massRecruit.ts";
import { tr } from "../i18n/index.ts";

/** HotA's recruit-all window: every built dwelling's best creature, counts preset to what the treasury buys. */
/**
 * HotA's Recruit all window. EXTRAS oneRecruitWindow (2026-10-26: one recruit window, no dwelling's own): `only`
 * a dwelling level, opened from that dwelling (or the creature's picture) with its creature counted to the most it
 * buys; none, from the fort's button, with the most of all, the strongest first.
 */
export async function massRecruit(ctx: TownCtx, only?: number) {
  const s = ctx.state();
  const w = ctx.world();
  const o = ctx.town();
  const t = o.town!;
  // Each level's best offer (the Cove's Sea Dogs first, as the dwelling's own window); the one asked for even with
  // none left this week.
  // One recruit window: every built dwelling, none left too (2026-10-26: the window with its zeros, not a message).
  const one = extra("oneRecruitWindow");
  const levels = Array.from({ length: levelCount(o) }, (_, l) => l).filter((l) => recruitOffers(o, l).length && (one || t.available[l] > 0 || l === only));
  if (!levels.length) return void messageBox(ctx.modals, tr("There are no creatures to recruit this week."), ctx.player);
  const offers = levels.map((l) => recruitOffers(o, l));
  const choices = levels.map((l, i) => {
    const c = w.creatures[offers[i][0].creature];
    return { creature: c, available: t.available[l], cost: c.cost, alts: offers[i].map((x) => w.creatures[x.creature]) };
  });
  const preset = !one ? undefined : only === undefined ? ("all" as const) : levels.indexOf(only);
  const picks = await massRecruitWindow(ctx.modals, ctx.player, tr("Recruit Creatures"), choices, s.players[o.owner].resources, preset, (ids) => townTakes(s, w, o, ids));
  picks?.forEach(({ count, pick }, i) => {
    const best = offers[i][pick];
    if (count > 0 && best) ctx.send({ type: "recruit", town: o.id, level: levels[i], upgraded: best.upgraded, count, ...(best.second ? { second: true } : {}) });
  });
}

/**
 * The recruit window for one dwelling level: the basic creature and, if built, the upgrade. Its own window on every
 * layout, from the dwelling, the fort's list or the phone town's creatures (2026-10-30: "show the recruitment
 * dialog for this unit only, not shared"; Recruit all only from the fort's button).
 */
export async function recruitLevel(ctx: TownCtx, level: number) {
  const s = ctx.state();
  const w = ctx.world();
  const o = ctx.town();
  const t = o.town!;
  // (HotA's second upgrade, the Cove's Sea Dogs, first: the best on offer.)
  const offers = recruitOffers(o, level);
  if (!offers.length) return;
  const choices = offers.map(({ creature }) => ({ creature: w.creatures[creature], available: t.available[level], cost: w.creatures[creature].cost }));
  const tc = await textTable("tcommand");
  const r = await recruitWindow(ctx.modals, ctx.player, (c) => tc(21, tr(`Recruit %1`, c.plural), c.plural), choices, s.players[o.owner].resources, (id) => townTakes(s, w, o, [id]));
  const pick = r && offers[r.index];
  if (pick) ctx.send({ type: "recruit", town: o.id, level, upgraded: pick.upgraded, count: r.count, ...(pick.second ? { second: true } : {}) });
}
