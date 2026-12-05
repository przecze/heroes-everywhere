// Two heroes meeting: what the exchange's buttons, keys and drags send, for both drawings of it (ui/exchange.ts on
// big screens, ui/mobileExchange.ts on phones). No drawing here; test/exchangeModel.test.ts checks the rules.
import type { AdventureAction, GameData, Hero, MoraleLuckPart, TransferRef } from "@heroes/core";

export interface ExchangeOptions {
  data: GameData;
  /** Morale and luck as the hero screen shows them. */
  moraleLuck: (h: Hero) => { morale: number; luck: number; moraleParts?: MoraleLuckPart[]; luckParts?: MoraleLuckPart[] };
  heroes: () => [Hero, Hero];
  send: (a: AdventureAction) => void;
  listen: (fn: () => void) => () => void;
  /** A click on a hero's portrait: that hero's screen. */
  openHero?: (id: number) => void;
  /** The quest log's buttons beside the portraits (VCMI's questlogButton): greyed with no entries. */
  quests?: { any: () => boolean; open: () => void };
}

/** Which side the quick exchange moves from (0 the left hero's to the right, 1 back), or both ways. */
export type QuickFrom = 0 | 1 | "swap";

/** HD mod's quick exchange: each row's three buttons, left to right, and what each one says. */
export const QUICK: Record<"army" | "artifact", [QuickFrom, string][]> = {
  army: [[0, "Move the whole army to the right (one of the weakest stays)"], ["swap", "Swap the armies"], [1, "Move the whole army to the left (one of the weakest stays)"]],
  artifact: [[0, "Move all artifacts to the right"], ["swap", "Swap the artifacts"], [1, "Move all artifacts to the left"]],
};

/** A stack's place in the exchange: the hero (0 left, 1 right) and the slot. */
export interface ArmyPlace {
  who: number;
  slot: number;
}

export function exchangeModel(o: ExchangeOptions) {
  const ids = (): [number, number] => [o.heroes()[0].id, o.heroes()[1].id];
  const side = (who: number) => who as 0 | 1;
  return {
    ids,
    /** The quick exchange: all the army or all the artifacts to one side, or swapped. */
    all(kind: "army" | "artifact", from: QuickFrom) {
      o.send({ type: "exchangeAll", heroes: ids(), kind, from });
    },
    /** An artifact from one place to another (either hero's slot or backpack). */
    moveArtifact(from: TransferRef, to: TransferRef) {
      o.send({ type: "transfer", heroes: ids(), kind: "artifact", from, to });
    },
    /** A stack (or `count` of it) onto another place, of either hero. */
    moveArmy(from: ArmyPlace, to: ArmyPlace, count?: number) {
      o.send({ type: "transfer", heroes: ids(), kind: "army", from: { who: side(from.who), slot: from.slot }, to: { who: side(to.who), slot: to.slot }, count });
    },
    /**
     * HD mod's arrow under a stack: the whole stack to the other hero, onto the same creature or the first free place;
     * the hero's last stack leaves one creature behind (a hero can't be left without an army). False: nothing moved.
     */
    stackAcross(who: 0 | 1, slot: number): boolean {
      const pair = o.heroes();
      const st = pair[who].army[slot];
      if (!st) return false;
      const other = (1 - who) as 0 | 1;
      const same = pair[other].army.findIndex((a) => a?.creature === st.creature);
      const to = same >= 0 ? same : pair[other].army.findIndex((a) => !a);
      if (to < 0) return false;
      const last = pair[who].army.filter((a) => a).length === 1;
      const count = last ? st.count - 1 : st.count;
      if (count <= 0) return false;
      o.send({ type: "transfer", heroes: ids(), kind: "army", from: { who, slot }, to: { who: other, slot: to }, count: count === st.count ? undefined : count });
      return true;
    },
    /** HD mod's keys (VCMI's exchangeArmySwap / exchangeArtifactsSwap): F10 swaps the armies, F11 the artifacts. */
    key(k: string): boolean {
      if (k === "F10") o.send({ type: "exchangeAll", heroes: ids(), kind: "army", from: "swap" });
      else if (k === "F11") o.send({ type: "exchangeAll", heroes: ids(), kind: "artifact", from: "swap" });
      else return false;
      return true;
    },
    /** Dismissing a stack from its window: only while the hero keeps another. */
    dismiss(h: Hero, slot: number): (() => void) | undefined {
      return h.army.filter((x) => x).length > 1 ? () => o.send({ type: "dismissStack", hero: h.id, slot }) : undefined;
    },
  };
}

export type ExchangeModel = ReturnType<typeof exchangeModel>;
