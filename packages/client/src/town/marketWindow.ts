// The Marketplace (and a Trading Post's, the Warlock's Lab's): the original's window, after VCMI's CMarketWindow;
// phones: town/mobileMarket.ts; the deal: town/marketModel.ts.
import { explain } from "../ui/dialogs.ts";
import { type TownCtx } from "./townParts.ts";
import { PLAYER_NAMES } from "@heroes/core";
import { gameLines, englishLine } from "../ui/gameText.ts";
import { phoneSized } from "../ui/screen.ts";
import { mobileMarket } from "./mobileMarket.ts";
import { MarketDeal, type MarketOptions } from "./marketModel.ts";
import { Slider } from "../ui/blocks/slider.ts";
import { RESOURCE_SHOWCASE, RESOURCE_SLOT, centredText, fill, frameSprite, marketTexts, resourcePanel, selectionFrame, showcase, traderText } from "../ui/marketKit.ts";
import { Container, Graphics, Sprite } from "pixi.js";
import { loadDef } from "../assets.ts";
import { WHITE, YELLOW } from "../text.ts";
import { DefButton } from "../ui/kit.ts";
import { loadImagePlayer } from "../playerImage.ts";
import { tr, said, type Text, NONE } from "../i18n/index.ts";
import { resourceName } from "../ui/resourceNames.ts";

/**
 * The marketplace (TPMRKRES) laid out as VCMI's CMarketResources: your resources on the left, the
 * market's on the right with their rates for the one you give, the trader's words top right, the two
 * picked under the panels with the amounts, the slider, Max and the deal button. A Trading Post on the
 * map uses it with five marketplaces' rates.
 */
export async function marketWindow(ctx: TownCtx, opts: MarketOptions = {}) {
  // Phones: a page of big tiles (the original window is too small to read there).
  if (phoneSized()) return mobileMarket(ctx, opts);
  const o = ctx.town();
  const win = new Container();
  const bg = new Sprite(await loadImagePlayer("tpmrkres.pcx", ctx.player));
  win.addChild(bg);
  const icons = (await loadDef("resource.def")).get(0) ?? [];
  const { kingdom, available, na, browse, bargain, unit, units, offerResources } = await marketTexts();
  // (Each line with its blanks: they are filled below.)
  const line = async (id: number) => (await gameLines("genrltxt"))[id] || englishLine("genrltxt", id);
  // The "transfer resources" mode (VCMI's CTransferResources): to whom, the lines GENRLTXT 165-169.
  const [giveTo, giveMore, giveBrowse, players] = await Promise.all([
    line(165),
    line(166),
    line(167),
    line(169),
  ]);
  const crests = (await loadDef("crest58.def").catch(() => null))?.get(0) ?? [];
  // Giving has its own background (TPMRKPTS: the players' slots on the right).
  const backs = { trade: bg.texture, players: await loadImagePlayer("tpmrkpts.pcx", ctx.player).catch(() => bg.texture) };
  const m = new MarketDeal(ctx, o.owner, opts);
  const rightTitle = centredText(available, "smalfont", WHITE, 445, 148);
  win.addChild(centredText(opts.title ?? tr("Marketplace"), "bigfont", YELLOW, 299, 27), centredText(kingdom, "smalfont", WHITE, 156, 148), rightTitle);
  const layer = new Container();
  win.addChild(layer);
  // (Special traders start on something they trade; otherwise nothing is picked until the player picks, as in the original.)
  let dealt = false;
  // The shared slider (ui/blocks/slider.ts) where VCMI's CSlider sits.
  const slider = new Slider(137);
  slider.position.set(230, 489);
  const maxB = new DefButton("ircbtns.def", 228, 520);
  const deal = new DefButton("tpmrkb.def", 306, 520);
  const done = new DefButton("iok6432.def", 516, 520);
  const status = centredText(said(""), "smalfont", WHITE, bg.width / 2, bg.height - 17);
  win.addChild(slider, maxB, deal, done, status);
  for (const b of [maxB, deal, done]) b.onHint = (t) => (status.value = t);
  let rateNow: { give: number; get: number } | null = null;
  /** The two showcases and the trader's words follow the slider without redrawing the panels. */
  const showcases = new Container();
  win.addChild(showcases);
  const showAmounts = () => {
    showcases.removeChildren().forEach((c) => c.destroy({ children: true }));
    if (m.give < 0 || m.take < 0 || (m.mode === "trade" && m.give === m.take) || !rateNow) return;
    const n = slider.value;
    const [lx, ly] = RESOURCE_SHOWCASE;
    showcases.addChild(showcase(39 + lx, 182 + ly, frameSprite(icons[m.give], RESOURCE_SLOT.image[0], RESOURCE_SLOT.image[1]), said(String(n * rateNow.give))));
    if (m.mode === "players") showcases.addChild(showcase(416, 450, frameSprite(crests[m.take], 0, 0), tr(PLAYER_NAMES[m.take]) ?? "", [29, 76]));
    else showcases.addChild(showcase(327 + lx, 182 + ly, frameSprite(icons[m.take], RESOURCE_SLOT.image[0], RESOURCE_SLOT.image[1]), said(String(n * rateNow.get))));
  };
  const draw = () => {
    const have = ctx.state().players[o.owner].resources;
    layer.removeChildren().forEach((c) => c.destroy({ children: true }));
    rateNow = m.rate();
    const pickGive = (r: number) => ((m.give = r), (dealt = false), slider.set(0, false), draw());
    const pickTake = (r: number) => ((m.take = r), (dealt = false), slider.set(0, false), draw());
    layer.addChild(resourcePanel(39, 182, { icons, caption: (r) => said(String(have[r])), selected: m.give, pick: pickGive }));
    // The market's side: what one lot of each brings for the resource given ("get/give"; "get" when one is given).
    const caption = (r: number): Text => {
      const p = m.price(r);
      return p === null ? NONE : p === "na" ? na : said(p);
    };
    const plural = (n: number) => (n === 1 ? unit : units);
    let words: Text = dealt ? bargain : browse;
    if (m.mode === "players") {
      // The other players still in the game, each under their flag (VCMI's PlayersPanel at 333, 84).
      const others = m.others();
      others.forEach((p, i) => {
        const [sx, sy] = [[0, 0], [83, 0], [166, 0], [0, 118], [83, 118], [166, 118], [83, 236]][i] ?? [0, 0];
        const slot = new Container();
        slot.position.set(333 + sx, 84 + sy);
        slot.addChild(new Graphics().rect(0, 0, 58, 64).fill({ color: 0, alpha: 0.001 }));
        const f = frameSprite(crests[p.color], 0, 0);
        if (f) slot.addChild(f);
        slot.addChild(centredText(tr(PLAYER_NAMES[p.color]) ?? "", "smalfont", WHITE, 29, 76));
        if (m.take === p.color) slot.addChild(selectionFrame(58, 64));
        slot.eventMode = "static";
        slot.cursor = "pointer";
        slot.on("pointertap", () => pickTake(p.color));
        layer.addChild(slot);
      });
      words = m.take >= 0 && m.give >= 0 ? fill(giveTo, [resourceName(m.give), tr(PLAYER_NAMES[m.take]) ?? ""]) : dealt ? said(giveMore) : said(giveBrowse);
    } else {
      layer.addChild(resourcePanel(327, 182, { icons, caption, selected: m.take, pick: pickTake }));
      if (rateNow && rateNow.get) words = fill(offerResources, [rateNow.get, plural(rateNow.get), resourceName(m.take), rateNow.give, plural(rateNow.give), resourceName(m.give)]);
    }
    bg.texture = backs[m.mode];
    rightTitle.value = m.mode === "players" ? said(players) : available;
    // Centred on its point as the left title (a plain y put its top there, 8 px low).
    rightTitle.centreOn(445, m.mode === "players" ? 56 : 148);
    layer.addChild(traderText(words, m.mode === "players"));
    const max = m.max(rateNow);
    slider.range(max);
    const blocked = !rateNow || !rateNow.get;
    slider.block(blocked);
    maxB.disabled = blocked || !max;
    deal.disabled = blocked || slider.value <= 0;
    explain(maxB, ctx.modals, ctx.player, () => (blocked ? tr("Pick two different resources.") : tr("Not enough resources.")));
    explain(deal, ctx.modals, ctx.player, () => (blocked ? tr("Pick two different resources.") : tr("Move the slider to pick how many.")));
    showAmounts();
  };
  slider.onChange = () => {
    deal.disabled = !rateNow || slider.value <= 0;
    showAmounts();
  };
  maxB.onClick = () => slider.toMax();
  deal.onClick = () => {
    const lots = slider.value;
    // As the original: the deal done, nothing stays picked and the trader says so.
    if (!m.deal(lots, rateNow)) return;
    dealt = true;
    slider.set(0, false);
  };
  // The mode buttons down the left (VCMI's createChangeModeButtons at 18, 520): give resources to
  // another player (TPMRKBU1), and back to trading resources (TPMRKBU5). Not at special traders.
  if (!opts.rate) {
    const toPlayers = new DefButton("tpmrkbu1.def", 18, 520);
    const toTrade = new DefButton("tpmrkbu5.def", 18, 520);
    toTrade.visible = false;
    const switchTo = (to: "trade" | "players") => {
      m.setMode(to);
      dealt = false;
      slider.set(0, false);
      toPlayers.visible = to === "trade";
      toTrade.visible = to === "players";
      draw();
    };
    toPlayers.hint = tr("Send resources to another player");
    toTrade.hint = tr("Trade resources");
    for (const b of [toPlayers, toTrade]) b.onHint = (t) => (status.value = t);
    toPlayers.onClick = () => switchTo("players");
    toTrade.onClick = () => switchTo("trade");
    win.addChild(toPlayers, toTrade);
  }
  draw();
  const unlisten = ctx.listen(draw);
  win.once("destroyed", unlisten); // (taken down with the others, not by Done: the town's changes stop drawing it)
  return new Promise<void>((resolve) => {
    let close = () => {};
    done.onClick = () => (unlisten(), close(), resolve());
    close = ctx.modals.show(win, {
      onKey: (k) => {
        // The original's keys (VCMI's): M the most, Space the deal, the arrows one lot less or more.
        if (k === "Escape" || k === "Enter") done.onClick();
        else if (k === "m") maxB.onClick();
        else if (k === " ") deal.onClick();
        else if (k === "ArrowLeft") slider.step(-1);
        else if (k === "ArrowRight") slider.step(1);
        return true;
      },
    });
  });
}

// ---- Shipyard ---------------------------------------------------------------
