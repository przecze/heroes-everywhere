// The hero screen's rules, for both its drawings (ui/heroScreen.ts, the original's HEROSCR4; ui/mobileHero.ts, phones):
// the options, where the artifacts sit, what its buttons and keys send. No drawing here; test/heroModel.test.ts checks it.
import { type AdventureAction, type ArtifactRef, type GameData, type Hero, type MoraleLuckPart, SKILLS } from "@heroes/core";
import type { Text } from "../i18n/index.ts";
import type { StackWindowOptions } from "./stackWindow.ts";

/** The hero window's artifacts panel sits at (-65, -8) from the window (VCMI's CHeroWindow): SLOT_POS and the backpack are the panel's own coordinates. */
export const ARTS = { x: -65, y: -8 };
/**
 * Where each slot sits, in the rules' order (core SLOT: MISC5 13, the four machines 14-17, the spellbook 18). VCMI's
 * list counts the machines from 13 and MISC5 last, so taken as it was it put the fifth misc where the Ballista goes,
 * each machine one place along, the Catapult on the book's place and the book on the fifth misc's (a player's note
 * 2026-11-16). The original's places: the machines down the right (Ballista left of the Ammo Cart, then the First Aid
 * Tent, the Catapult), the book bottom right, the fifth misc bottom left.
 */
export const SLOT_POS = [
  [509, 30], [568, 242], [509, 80], [383, 69], [562, 184], [509, 131], [431, 69], [610, 184], [515, 295],
  [383, 143], [399, 193], [415, 244], [431, 295], [381, 295], [564, 30], [610, 30], [610, 76], [610, 122], [610, 310],
];

export interface HeroScreenOptions {
  data: GameData;
  /** Latest version of the hero (after actions). */
  hero: () => Hero;
  send: (a: AdventureAction) => void;
  /** Called when the state changes, to redraw. */
  listen: (fn: () => void) => () => void;
  /** The player's heroes, for the column of portraits that switches between them. */
  heroes?: () => Hero[];
  /** The quest log (its button). */
  questLog?: () => void;
  /** Morale and luck as the battle would count them, with what they're made of (the right-click texts). */
  moraleLuck: (h: Hero) => { morale: number; luck: number; moraleParts?: MoraleLuckPart[]; luckParts?: MoraleLuckPart[] };
  /** A click on the spellbook: the book (its adventure spells). */
  spellbook?: (h: Hero) => void;
  /** Whether the hero may be dismissed (not your last hero without a town, nor at sea): else the button is greyed, as VCMI's CHeroWindow. */
  canDismiss?: (h: Hero) => boolean;
  /** Why not, said by a tap on the greyed Dismiss (EXTRAS greyedWhy). */
  dismissWhy?: (h: Hero) => Text | null;
  /** A stack's upgrade wherever the hero stands (a specialist's own: Gelu's Sharpshooters), for its window's Upgrade. */
  upgrade?: (h: Hero, slot: number) => StackWindowOptions["upgrade"];
}

/** An artifact's place as the hand holds it: a slot, or a backpack place. */
export function artifactPlace(p: { slot?: number; backpack?: number }): ArtifactRef {
  return p.slot !== undefined ? { slot: p.slot } : { backpack: p.backpack! };
}

/** Whether the hero has Tactics (its button and key B show only then). */
export function hasTactics(h: Hero): boolean {
  return (h.skills ?? []).some(([id]) => id === SKILLS.indexOf("tactics"));
}

/** What the hero screen sends (either drawing). */
export function heroSends(o: Pick<HeroScreenOptions, "send">) {
  return {
    /** An artifact from one place of the hero's to another. */
    equip: (h: Hero, from: { slot?: number; backpack?: number }, to: { slot?: number; backpack?: number }) => o.send({ type: "equip", hero: h.id, from: artifactPlace(from), to: artifactPlace(to) }),
    /** Tight or loose formation. */
    formation: (h: Hero, tight: boolean) => o.send({ type: "heroSettings", hero: h.id, tight }),
    /** Tactics on or off (the button turns it the other way). */
    tactics: (h: Hero) => o.send({ type: "heroSettings", hero: h.id, tactics: !!h.noTactics }),
    /** The hero dismissed (asked first by the drawing). */
    dismiss: (h: Hero) => o.send({ type: "dismiss", hero: h.id }),
  };
}

/** Whether the Dismiss button is live (VCMI's CHeroWindow greys it for the last hero without a town, at sea). */
export function dismissable(o: Pick<HeroScreenOptions, "canDismiss">, h: Hero): boolean {
  return o.canDismiss ? o.canDismiss(h) : true;
}
