// Casting on the adventure map: the hero's spellbook, then for Town Portal the original's town list
// (TPGATE, JKTEXT 40 / 41). A spell aimed at a tile (Dimension Door, Scuttle Boat) is handed back
// to wait for the map click; any other is cast at once.
import { spellText } from "../ui/spellText.ts";
import { type Hero, type SpellInfo, TARGETED, castRefusal, heroMastery, heroSchoolLevel, heroSpellEstimate, heroSpells, portalChoices, visitTile } from "@heroes/core";
import { loadDef } from "../assets.ts";
import { resolveText, textTable } from "../ui/gameText.ts";
import { messageBox as dialog, YES_NO } from "../ui/dialogs.ts";
import { extra } from "../settings.ts";
import { objectListWindow } from "../ui/objectList.ts";
import { spellbookWindow } from "../ui/spellbook.ts";
import { type AdvContext, colorOf } from "./context.ts";
import { tr, rulesText, type Text, fallback } from "../i18n/index.ts";

/** A spell waiting for its map click. */
export type Aiming = { hero: number; spell: number; name: string };

/** `pick`: a spell hotkey's spell (spellHotkeys.ts), cast without opening the book. */
export async function castWindow(ctx: AdvContext, h: Hero, pick?: number): Promise<Aiming | null> {
  const { modals, data } = ctx;
  const player = colorOf(ctx);
  if (!h.spells) return void dialog(modals, tr(`%1 has no spellbook.`, h.name), player), null;
  const s = ctx.state();
  const w = ctx.world();
  const spells = (heroSpells(h, data.spells ?? []) ?? []).map((id) => data.spells?.[id]).filter((x): x is SpellInfo => !!x);
  // Why each adventure spell can't be cast now, in the original's words (GENRLTXT) when it has them.
  const reasons = new Map<number, Text>();
  await Promise.all(
    spells.map(async (x) => {
      const why = x.id < 10 ? castRefusal(s, w, h, x) : null;
      if (why) reasons.set(x.id, (why.ref ? await resolveText(why.ref) : null) ?? rulesText(why.text, "cast"));
    }),
  );
  // The right-click adds what a damage spell would do (GENRLTXT 343, as VCMI's SpellArea).
  const gen = await textTable("genrltxt");
  const estimate = (x: SpellInfo) => {
    const n = heroSpellEstimate(w, h, x);
    return n ? gen(343, tr(`\nDoes %1 points of damage.`, n), n) : "";
  };
  const sp = await spellbookWindow(modals, player, {
    pick,
    spells,
    mana: h.mana ?? 0,
    combat: false,
    isCombat: (x) => x.id >= 10,
    cost: (x) => x.cost[heroMastery(w, h, x)],
    mastery: (x) => heroMastery(w, h, x),
    schoolLevel: (_x, sc) => heroSchoolLevel(w, h, sc),
    wrongKind: (x) => x.id >= 10,
    blocked: (x) => (x.id >= 10 ? tr("That spell can only be cast in battle.") : (reasons.get(x.id) ?? null)),
    describe: (x) => spellText(x, heroMastery(w, h, x), estimate(x)),
    onMessage: (t) => void dialog(modals, t, player),
  });
  if (!sp) return null;
  if (TARGETED.has(sp.id)) return { hero: h.id, spell: sp.id, name: sp.name };
  let target: number | undefined;
  if (sp.id === 9) {
    // Every allied town, those it can't reach now in yellow, the one picked lit on the minimap (HotA; A player's note
    // 2026-11-18 15:02). Below Advanced the spell goes to the nearest town, no list.
    const m = heroMastery(w, h, sp);
    const choices = portalChoices(s, w, h, m);
    if (m >= 2 && choices.length > 1) {
      const at = (i: number) => {
        const g = visitTile(w, choices[i].town);
        return g < 0 ? null : { x: g % w.size, y: Math.floor(g / w.size) % w.size, z: Math.floor(g / (w.size * w.size)) };
      };
      // The original's list (TPGATE, JKTEXT 40 / 41) with the spell's picture.
      const i = await objectListWindow(modals, player, {
        title: (await resolveText({ file: "jktext", id: 40 })) ?? fallback("Town Portal"),
        description: (await resolveText({ file: "jktext", id: 41 })) ?? fallback("Select a town to go to."),
        items: choices.map((c) => c.town.name ?? fallback("Town")),
        closed: choices.map((c) => !c.open),
        onChoose: (row) => ctx.markMinimap?.(at(row)),
        picture: (await loadDef("spellscr.def").catch(() => null))?.get(0)?.[sp.id]?.texture,
      });
      ctx.markMinimap?.(null);
      if (i < 0) return null;
      target = choices[i].town.id;
    } else if (extra("portalConfirm")) {
      // No list to pick from (below Advanced, or one town): the town it will go to, lit on the minimap, and a question
      // before the spell points go (EXTRAS portalConfirm; A player, 2026-11-24).
      const to = choices.find((c) => c.open);
      if (to) {
        const g = visitTile(w, to.town);
        if (g >= 0) ctx.markMinimap?.({ x: g % w.size, y: Math.floor(g / w.size) % w.size, z: Math.floor(g / (w.size * w.size)) });
        const answer = await dialog(modals, tr("%1 will go to %2. Cast %3?", h.name, to.town.name ?? fallback("Town"), sp.name), player, { buttons: YES_NO });
        ctx.markMinimap?.(null);
        if (answer !== "yes") return null;
        target = to.town.id;
      }
    }
  }
  ctx.send({ type: "castSpell", hero: h.id, spell: sp.id, target });
  return null;
}
