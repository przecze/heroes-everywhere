// The exchange's hand and army clicks, for both its drawings (ui/exchange.ts, ui/mobileExchange.ts): the windows they
// open (split, a stack's window, the Catapult's line) around what exchangeModel.ts sends.
import { type TransferRef } from "@heroes/core";
import { stackInfo } from "./stackBreakdown.ts";
import { ArtifactHand, type HandPlace } from "./artifactHand.ts";
import { ArmyClicks } from "./armyClicks.ts";
import { splitWindow } from "./split.ts";
import { askedDismiss, stackWindow } from "./stackWindow.ts";
import { type Modals } from "./modals.ts";
import { messageBox } from "./dialogs.ts";
import { gameTexts } from "./highScores.ts";
import { fallback } from "../i18n/index.ts";
import { type ExchangeModel, type ExchangeOptions } from "./exchangeModel.ts";

/**
 * The two heroes' artifacts and stacks as the exchange moves them (any layout): the artifact in hand goes to either
 * hero (ArtifactHand), a picked stack moves, swaps, merges or splits between them (ArmyClicks), a stack's window can
 * dismiss it while the hero keeps another.
 */
export function exchangeClicks(modals: Modals, player: number, o: ExchangeOptions, m: ExchangeModel, changed: () => void): { hand: ArtifactHand; army: ArmyClicks } {
  const tref = (p: HandPlace): TransferRef => ({ who: p.who as 0 | 1, ...(p.slot !== undefined ? { slot: p.slot } : { backpack: p.backpack }) });
  const hand: ArtifactHand = new ArtifactHand({
    heroes: () => o.heroes(),
    artifacts: o.data.artifacts,
    move: (from, to) => m.moveArtifact(tref(from), tref(to)),
    catapult: async () => void messageBox(modals, (await gameTexts()).general[312] || fallback("The Catapult must be equipped."), player),
    changed,
  });
  const info = (who: number, slot: number) => {
    const h = o.heroes()[who];
    const a = h?.army[slot];
    const c = a && o.data.creatures[a.creature];
    return h && a && c ? { count: a.count, ...stackInfo(h, c, o.data, o.moraleLuck(h)) } : undefined;
  };
  const army: ArmyClicks = new ArmyClicks({
    info: (ref) => info(ref.who, ref.slot),
    armies: () => o.heroes().map((h) => h.army),
    move: (from, to, count) => m.moveArmy(from, to, count),
    split: (creature, left, right, minLeft, quick) => splitWindow(modals, player, o.data.creatures[creature], left, right, minLeft, quick),
    details: (ref) => {
      const h = o.heroes()[ref.who];
      const a = h.army[ref.slot];
      const c = a && o.data.creatures[a.creature];
      if (!a || !c) return;
      void stackWindow(modals, player, c, {
        info: info(ref.who, ref.slot)!,
        dismiss: m.dismiss(h, ref.slot),
      });
    },
    keepsOne: () => true,
    dismiss: (ref) => askedDismiss(modals, player, m.dismiss(o.heroes()[ref.who], ref.slot)),
  });
  return { hand, army };
}
