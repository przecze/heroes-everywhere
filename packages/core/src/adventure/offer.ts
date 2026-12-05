// Creatures coming to a hero: the one step every source goes through (2026-11-20: "ensuring stack management is
// ALWAYS there on gifted creatures", "on any incoming stack event you should be able to do that").
//
// They join a stack of their kind or a free slot. When the army has no room, a player's hero gets the original's
// garrison window (GARRISON.PCX, VCMI's CGarrisonDialogQuery): the creatures in the upper row, the army below, Split
// and OK; whoever is still above at OK goes away (ui/joiners.ts). The computer decides at once: it keeps the
// strongest seven stacks. Banks and conservatories, Pandora's boxes, map events and HotA's scripts, Seer's huts,
// wandering monsters that join, map dwellings, campaign bonuses and town events with a hero in all come here
// (test: core/test/creatureOffers.test.ts walks each with a full army; it also fails on a new source that adds to an
// army by itself).

import type { AdventureState, ArmySlot, Hero } from "./types.ts";
import type { World } from "./world.ts";

type Army = (ArmySlot | null)[];

/** Puts `count` of `creature` on a stack of their kind or a free slot of `army`; false when there's neither. */
export function placeStack(army: Army, creature: number, count: number): boolean {
  const same = army.findIndex((x) => x?.creature === creature);
  if (same >= 0) {
    army[same] = { creature, count: army[same]!.count + count };
    return true;
  }
  const free = army.findIndex((x) => !x);
  if (free < 0) return false;
  army[free] = { creature, count };
  return true;
}

/**
 * Offers `count` of `creature` to hero `h`. True: they joined the army now. False: no room, so a player's hero has them
 * waiting in `h.joiners` (the garrison window opens after the action, `joinerEvents`), and the computer's has kept its
 * strongest seven stacks.
 */
export function offerCreatures(s: AdventureState, w: World, h: Hero, creature: number, count: number): boolean {
  if (!(count > 0) || creature < 0) return true;
  if (placeStack(h.army, creature, count)) return true;
  if (s.players[h.owner]?.controller === "human") {
    h.joiners ??= [null, null, null, null, null, null, null];
    // (More than seven kinds at once: no source gives that many; the eighth would go.)
    if (placeStack(h.joiners, creature, count)) h.joinersNew = true;
    else s.log.push(`${count} ${w.creatures[creature]?.plural ?? "creatures"} find no room with ${h.name} and leave.`);
    return false;
  }
  keepStrongest(w, h, creature, count);
  return false;
}

/** The computer's answer to a full army: the newcomers take the weakest stack's place when they are worth more. */
function keepStrongest(w: World, h: Hero, creature: number, count: number) {
  const worth = (a: ArmySlot) => a.count * (w.creatures[a.creature]?.aiValue ?? 0);
  let weak = -1;
  h.army.forEach((x, i) => {
    if (x && (weak < 0 || worth(x) < worth(h.army[weak]!))) weak = i;
  });
  const come = { creature, count };
  if (weak >= 0 && worth(h.army[weak]!) < worth(come)) h.army[weak] = come;
}

/**
 * The garrison windows to open: one event for each hero given creatures it had no room for since the last call (each
 * told once). The rules' entry points (an action, a battle's end) and the server's publish call it.
 */
export function joinerEvents(s: AdventureState): { e: "joiners"; hero: number }[] {
  const out: { e: "joiners"; hero: number }[] = [];
  for (const h of s.heroes) {
    if (!h.joinersNew) continue;
    delete h.joinersNew;
    if (h.joiners?.some((x) => x) && !h.removed) out.push({ e: "joiners", hero: h.id });
  }
  return out;
}
