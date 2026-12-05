// The Marketplace's deal (and a Trading Post's, the Warlock's Lab's), for both its drawings (town/windows.ts marketWindow,
// the original's window; town/mobileMarket.ts, phones): what is picked, the rate, how many lots at most, each resource's
// price, the deal sent. No drawing here; test/marketModel.test.ts checks it.
import { type AdventureAction, type AdventureState, marketCount, tradeRate } from "@heroes/core";
import type { Text } from "../i18n/index.ts";

/** One lot: how much goes, how much comes. */
export type Rate = { give: number; get: number };

export interface MarketOptions {
  title?: Text;
  /** At least this many marketplaces count (a Trading Post's rates). */
  minMarkets?: number;
  /** A special trader's own rates (the Warlock's Lab); null: not traded there. */
  rate?: (from: number, to: number) => Rate | null;
}

export class MarketDeal {
  /** Trading resources, or giving them to another player (only where it's a plain marketplace). */
  mode: "trade" | "players" = "trade";
  /** The resource given (-1 none). Special traders start on something they trade (the Warlock's Lab: mercury for sulfur). */
  give: number;
  /** The resource taken, or the player given to (-1 none). */
  take: number;
  private game: { state: () => AdventureState; send: (a: AdventureAction) => void };
  private owner: number;
  private opts: MarketOptions;
  constructor(game: { state: () => AdventureState; send: (a: AdventureAction) => void }, owner: number, opts: MarketOptions) {
    this.game = game;
    this.owner = owner;
    this.opts = opts;
    this.give = opts.rate ? 1 : -1;
    this.take = opts.rate ? 3 : -1;
  }
  /** One lot of `a` for `b` (giving to a player: one for one). */
  rateOf(a: number, b: number): Rate | null {
    if (this.mode === "players") return { give: 1, get: 1 };
    const markets = Math.max(marketCount(this.game.state(), this.owner), this.opts.minMarkets ?? 0);
    return this.opts.rate ? this.opts.rate(a, b) : tradeRate(markets, a, b);
  }
  /** The rate of what is picked now, or null (nothing, or the same resource twice). */
  rate(): Rate | null {
    return this.give >= 0 && this.take >= 0 && (this.mode === "players" || this.give !== this.take) ? this.rateOf(this.give, this.take) : null;
  }
  /** The most lots the treasury pays for at `rate`. */
  max(rate: Rate | null): number {
    return rate && rate.get ? Math.floor(this.game.state().players[this.owner].resources[this.give] / rate.give) : 0;
  }
  /** The market's price of `r` for what is given: "get/give" ("get" for one), "na" where it isn't traded, null with nothing given. */
  price(r: number): string | "na" | null {
    if (this.give < 0) return null;
    const x = r === this.give ? null : this.rateOf(this.give, r);
    if (!x || !x.get) return "na";
    return x.give === 1 ? String(x.get) : `${x.get}/${x.give}`;
  }
  /** The other players still in the game (giving's flags). */
  others() {
    return this.game.state().players.filter((p) => p.alive && p.color !== this.owner);
  }
  /** The deal: `lots` at `rate` (as drawn); as the original, nothing stays picked after it (but at special traders). */
  deal(lots: number, rate: Rate | null): boolean {
    if (!rate || lots <= 0) return false;
    if (this.mode === "players") this.game.send({ type: "giveResources", to: this.take, resource: this.give, amount: lots });
    else this.game.send({ type: "trade", from: this.give, to: this.take, lots });
    if (!this.opts.rate) this.give = this.take = -1;
    return true;
  }
  /** Trading or giving: nothing picked. */
  setMode(m: "trade" | "players") {
    this.mode = m;
    this.give = this.take = -1;
  }
}
