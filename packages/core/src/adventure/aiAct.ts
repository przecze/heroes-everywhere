// The computer player's one way to make a move: the rules' own (applyAdventureAction), on the computer's view
// bridged to the real game (aiView.ts), written in its diary; what the rules turn down is counted, not thrown.
// Split from ai.ts (2026-11-04) so the AI's parts (aiTowns, aiThreat, aiPlaces, caretaker) reach it without ai.ts.
import { Refusal } from "../refusal.ts";
import { type AdventureAction, type AdventureEvent, applyAdventureAction } from "./rules.ts";
import type { AdventureState } from "./types.ts";
import type { World } from "./world.ts";
import { bridged } from "./aiView.ts";
import { diary, diaryAction } from "./aiDiary.ts";

/**
 * The AI's actions the rules turned down, by kind and reason ("recruit: Not enough resources.").
 * Each one is the AI and the rules disagreeing about what's allowed; the simulations list them.
 */
export const aiRefusals = new Map<string, number>();

/** The computer's answer when the rules ask before a fight (a creature bank's guards, seen on arrival): the plan's (describe.ts); yes without one. */
export const asked: { attack?: (s: AdventureState, w: World, player: number, hero: number, object: number) => boolean } = {};

export function act(s: AdventureState, w: World, player: number, action: AdventureAction): AdventureEvent[] | null {
  // (The game just ended in the middle of the turn, a town taken or a battle won: nothing more to do.)
  if (s.winner !== undefined) return null;
  try {
    // (On the computer's view, the move goes to the real game: aiView.ts.)
    const out = bridged(s, action, player) ?? applyAdventureAction(s, w, action, player);
    diaryAction(s, w, player, action);
    // (Asked before a fight, as a player is at a creature bank seen for the first time (visit.ts): the answer at once.)
    const offer = action.type === "move" ? out.find((e) => e.e === "offer" && e.kind === "attack" && e.hero === action.hero) : undefined;
    if (offer && offer.e === "offer") {
      const accept = asked.attack ? asked.attack(s, w, player, offer.hero, offer.object) : true;
      if (!accept) diary(s, player, `  looks at ${offer.object} and leaves its guards alone`);
      return [...out, ...(act(s, w, player, { type: "answerOffer", hero: offer.hero, accept }) ?? [])];
    }
    return out;
  } catch (e) {
    // (Not a Refusal: an error inside the rules, a bug; its kind leads the key.)
    const bug = e instanceof Refusal ? "" : `BUG ${e instanceof Error ? e.name : "throw"} `;
    const key = `${bug}${action.type}: ${(e instanceof Error ? e.message : String(e)).replace(/\d+/g, "#")}`;
    aiRefusals.set(key, (aiRefusals.get(key) ?? 0) + 1);
    diary(s, player, `refused: ${key}`);
    return null;
  }
}
