// The marketplace on a phone (2026-10-25: the resource cards, the one slider, no "give X for Y" sentence): the
// shared phone trading panel (ui/blocks/tradePanel.ts) with yours with your amounts, the market's with its rates (or
// the other players' flags when giving), and the deal, giving to players and back (TPMRKBU1 / BU5).
import { RESOURCE_NAMES } from "@heroes/core";
import type { Container } from "pixi.js";
import { DefButton } from "../ui/kit.ts";
import { compactAmount } from "../ui/blocks/resourceBar.ts";
import { CARD, FLAG, cardKit, cardRows, dealPart, tradeLayout } from "../ui/blocks/tradePanel.ts";
import { marketTexts } from "../ui/marketKit.ts";
import { openPage } from "../ui/mobilePage.ts";
import { tr, said } from "../i18n/index.ts";
import type { TownCtx } from "./townParts.ts";
import { MarketDeal, type MarketOptions } from "./marketModel.ts";

export async function mobileMarket(ctx: TownCtx, opts: MarketOptions = {}): Promise<void> {
  const o = ctx.town();
  const player = ctx.player;
  let unlisten = () => {};
  // Its name over it, as the desktop window's (a Trading Post's on the map).
  const page = await openPage(ctx.modals, { bare: true, title: opts.title ?? tr("Marketplace"), draw: () => redraw(), onClose: () => unlisten() });
  const [kit, texts] = await Promise.all([cardKit(player), marketTexts()]);
  const { card, flag } = kit;
  // As the original: nothing picked until the player picks (special traders start on what they trade).
  const m = new MarketDeal(ctx, o.owner, opts);
  let lots = 0;

  const draw = async () => {
    const have = ctx.state().players[o.owner].resources;
    const rate = m.rate();
    const max = m.max(rate);
    lots = Math.max(0, Math.min(lots, max));
    const pick = (side: "give" | "take", v: number) => () => {
      if (side === "give") m.give = v;
      else m.take = v;
      lots = 0;
      redraw();
    };

    // Yours: the amounts. The market's: one lot's price ("get/give", "get" for one), or the players' flags.
    const yours = cardRows([0, 1, 2, 3, 4, 5, 6].map((r) => Object.assign(card(r, compactAmount(have[r], r === 6), r === m.give, pick("give", r)), { label: `button: ${RESOURCE_NAMES[r]}` })), CARD.h);
    yours.label = "panel: your resources";
    let theirs: Container;
    if (m.mode === "players") {
      const others = m.others();
      theirs = cardRows(others.map((p) => Object.assign(flag(p.color, p.color === m.take, pick("take", p.color)), { label: `player: ${p.color}` })), FLAG.h);
      theirs.label = "panel: players";
    } else {
      const caption = (r: number) => {
        const p = m.price(r);
        return p === null ? "" : p === "na" ? texts.na : p;
      };
      theirs = cardRows([0, 1, 2, 3, 4, 5, 6].map((r) => Object.assign(card(r, said(caption(r)), r === m.take, pick("take", r)), { label: `button: for ${RESOURCE_NAMES[r]}` })), CARD.h);
      theirs.label = "panel: the market's resources";
    }

    // The deal: what goes, the handshake, what comes; the slider; Min, Max, the mode and Done.
    const toOther = opts.rate ? null : new DefButton(m.mode === "trade" ? "tpmrkbu1.def" : "tpmrkbu5.def", 0, 0, player);
    if (toOther) {
      toOther.label = m.mode === "trade" ? "button: Give to players" : "button: Trade resources";
      toOther.onClick = () => {
        m.setMode(m.mode === "trade" ? "players" : "trade");
        lots = 0;
        redraw();
      };
    }
    const { deal, height } = await dealPart({
      player,
      modals: ctx.modals,
      goes: (n) => card(m.give, m.give >= 0 && rate ? said(String(n * rate.give)) : said(""), false),
      comes: (n) => (m.take < 0 ? card(-1, said(""), false) : m.mode === "players" ? flag(m.take, false) : card(m.take, rate ? said(String(n * rate.get)) : said(""), false)),
      comesW: m.mode === "players" ? FLAG.w : CARD.w,
      topH: Math.max(CARD.h, m.mode === "players" ? FLAG.h : 0),
      max,
      lots,
      onLots: (n) => (lots = n),
      ready: !!rate && !!rate.get,
      trade: () => {
        // As the original: the deal done, nothing stays picked.
        if (!m.deal(lots, rate)) return;
        lots = 0;
        redraw();
      },
      done: () => page.close(),
      extra: toOther ?? undefined,
    });
    page.setContent(await tradeLayout("window: marketplace", player, yours, theirs, deal, height));
  };
  let drawing = Promise.resolve();
  const redraw = () => void (drawing = drawing.then(draw).catch((e) => console.error("market", e)));

  await draw();
  unlisten = ctx.listen(redraw);
  return page.show();
}
