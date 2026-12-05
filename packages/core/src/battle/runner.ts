import { FLEE_EARLY, chooseAction, chooseFlight } from "./ai.ts";
import { LOOK, estimating, lookAhead } from "./aiLook.ts";
import { chooseSpell } from "./aiMagic.ts";
import { guardsSearch, heroSearch, searchAction, searchSpell } from "./aiSearch.ts";
import { type BattleAction, type BattleEvent, applyAction, canShoot, canShootAt, upcoming } from "./rules.ts";
import { alive, controlSide, speedOf, stats } from "./units.ts";
import { hexDistance } from "./hex.ts";
import { expectedDamage, totalHp } from "./damage.ts";
import { disabled } from "./units.ts";
import { castable, spellEstimate } from "./magic.ts";
import { activeUnit, unitHexes } from "./reach.ts";
import { SPELL } from "../spells.ts";
import { type BattleState, type Side, type Unit, copyBattle, trialCopy } from "./state.ts";
import { Refusal } from "../refusal.ts";

/** Hard stop for AI-vs-AI loops that never resolve (e.g. two flyers dancing). */
export const MAX_ROUNDS = 100;

/**
 * The battle AI's choices the rules turned down, by kind and reason ("shoot: ..."): each is the AI
 * and the rules disagreeing about what's allowed (the stack defends instead). The simulations list them.
 */
export const battleAiRefusals = new Map<string, number>();
const refused = (a: BattleAction, e: unknown) => {
  // (Not a Refusal: an error inside the rules, a bug; its kind leads the key.)
  const bug = e instanceof Refusal ? "" : `BUG ${e instanceof Error ? e.name : "throw"} `;
  const key = `${bug}${a.type}${a.type === "cast" ? ` ${a.spell}` : ""}: ${(e instanceof Error ? e.message : String(e)).replace(/\d+/g, "#")}`;
  battleAiRefusals.set(key, (battleAiRefusals.get(key) ?? 0) + 1);
};

import { actsByItself } from "./units.ts";
export { actsByItself };

/** One AI action if an AI-controlled unit is up; null when it's a human's turn or the battle is over. */
export function aiStep(s: BattleState): BattleEvent[] | null {
  // A player who turns on auto combat while arranging the troops (Tactics): the battle begins as it is.
  if (s.tactics && s.sides[s.tactics.side].controller === "ai") return applyAction(s, { type: "tacticsDone", unit: -1 });
  const u = activeUnit(s);
  // Berserk stacks act on their own; hypnotized ones obey the other side.
  const berserk = !!u?.effects?.some((e) => e.spell === SPELL.BERSERK);
  if (!u || (s.sides[controlSide(u)].controller !== "ai" && !actsByItself(s, u))) return null;
  if (s.round > MAX_ROUNDS) {
    s.winner = "draw";
    s.active = null;
    return [{ e: "end", winner: "draw" }];
  }
  // The hero casts first (once a round), then the creature acts.
  const side = controlSide(u);
  let spell = berserk || s.cast?.[side] || s.sides[side].controller !== "ai" ? null : SPELL_SEARCH && heroSearch(s, side) ? searchSpell(s, side, u.id) : chooseSpell(s, side, u.id);
  // (HotA's Hit & Run ban: an attacker who casts in the first round can't leave in it. In a fight already lost the
  // hero keeps its way out unless the army lasts into the second round anyway.)
  if (spell && !FLEE_EARLY && side === 0 && s.round <= 1 && s.sides[1].hero && !s.sides[0].auto && !s.sides[0].hero?.diplomat && chooseFlight(s, side) && lastChance(s, side, 2)) spell = null;
  // (A hero about to go casts only a spell that keeps it: one that turns the fight. The owner: it "casts a harmless spell, then
  // retreats".)
  if (spell && !berserk && s.sides[side].controller === "ai" && !s.sides[side].auto && chooseFlight(s, side) && (FLEE_EARLY || lastChance(s, side))) {
    const t = trialCopy(s);
    let turns = false;
    try {
      applyAction(t, spell);
      turns = !(FLEE_EARLY ? chooseFlight(t, side) : chooseFlight(t, side) && lastChance(t, side));
    } catch {
      // (Refused: no spell.)
    }
    if (!turns) spell = null;
  }
  if (spell) {
    try {
      return applyAction(s, spell);
    } catch (err) {
      refused(spell, err);
      (s.cast ??= [false, false])[side] = true;
    }
  }
  // A lost fight: the hero worth keeping retreats or surrenders (once its spell couldn't turn it);
  // never for a player on auto combat.
  const flight = berserk || s.sides[side].controller !== "ai" || s.sides[side].auto ? null : chooseFlight(s, side);
  if (flight && (FLEE_EARLY || lastChance(s, side))) {
    try {
      return applyAction(s, flight);
    } catch (err) {
      refused(flight, err);
    }
  }
  // A choice the rules refuse (a corner case the AI misjudged) must not stall the battle.
  const vsGuards = !s.sides[1 - side].hero && s.sides[1 - side].owner === undefined;
  const action = guardsSearch(s, side) ? searchAction(s) : heroSearch(s, side) ? searchAction(s, { comes: vsGuards, line: LINE }) : LOOK ? lookAhead(s, (x) => chooseAction(x), (x) => aiStep(x) !== null) : chooseAction(s);
  try {
    return applyAction(s, action);
  } catch (err) {
    if (action.type === "defend") throw err;
    refused(action, err);
    return applyAction(s, { type: "defend", unit: action.unit });
  }
}

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
/** A computer's hero against monsters: they come on (greedy); against a rival hero or town, both forms are weighed. */
const LINE = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.BA_LINE !== "0";
/** BA_SPELLSEARCH=1 (trial): the hero's spell against guards is searched as its stacks' moves are (aiSearch.ts searchSpell). */
const SPELL_SEARCH = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.BA_SPELLSEARCH === "1";
/**
 * The same question as lastChance without playing anything, for the plan's fight estimates (thousands a game): down
 * the turn order from the stack up now, every enemy stack before the next of ours strikes once per turn it has (a shot,
 * or a blow at a stack within its walk), their hero casts its best damage spell once a round; to keep ours from acting
 * they have to fell, by each turn of ours, every stack of ours whose turn has come. One of them left standing at its
 * turn and the fight goes on. (Against the look ahead, on 300 lost fights: the enemy's losses 34% of the weaker army's
 * worth against 38%, heroes lost 13 against 3; the rule before: 26% and 5.)
 */
function wipedSoon(s: BattleState, side: Side): boolean {
  const foe = (1 - side) as Side;
  const spell = s.sides[foe].hero ? Math.max(0, ...castable(s, foe).map((sp) => spellEstimate(s, foe, sp))) : 0;
  /** The blows they have so far: a stack's turn (its first, its second), or the hero's spell (any target). */
  const blows: { e?: Unit; turn?: number; spell?: number }[] = [];
  const due: Unit[] = [];
  let cast = !!s.cast?.[foe];
  let next = false;
  /** (A stack with two turns before ours walks twice as far.) */
  const near = (e: Unit, v: Unit) => Math.min(...unitHexes(s, e).flatMap((a) => unitHexes(s, v).map((b) => hexDistance(a, b))));
  const dmg = (x: { e?: Unit; turn?: number; spell?: number }, v: Unit) => (!x.e ? x.spell! : canShoot(s, x.e) ? (canShootAt(s, x.e, v) ? expectedDamage(s, x.e, v, true, 0).max : 0) : near(x.e, v) <= speedOf(s, x.e) * x.turn! + 1 ? expectedDamage(s, x.e, v, false, 0).max : 0);
  /** Whether the blows fell every stack due: the biggest first, each by the blows that hurt it most. */
  const felled = () => {
    const used = new Set<number>();
    for (const v of [...due].sort((x, y) => totalHp(s, y) - totalHp(s, x))) {
      // (Good morale, luck and a second spell come on top: the margin.)
      let left = totalHp(s, v) / WIPE_MARGIN;
      const hits = blows.map((x, i) => ({ i, dmg: used.has(i) ? 0 : dmg(x, v) })).filter((x) => x.dmg > 0).sort((x, y) => y.dmg - x.dmg);
      for (const x of hits) {
        if (left <= 0) break;
        left -= x.dmg;
        used.add(x.i);
      }
      if (left > 0) return false;
    }
    return true;
  };
  for (const q of upcoming(s, 2 * s.units.length).slice(1)) {
    const v = s.units[q.unit];
    if (!v || !alive(v)) continue;
    if (q.nextRound && !next) {
      next = true;
      cast = false;
    }
    if (controlSide(v) !== side) {
      if (disabled(v) || (v.machine && !canShoot(s, v))) continue;
      if (spell > 0 && !cast) {
        cast = true;
        blows.push({ spell });
      }
      blows.push({ e: v, turn: 1 + blows.filter((x) => x.e === v).length });
    } else if (!v.machine && !disabled(v) && !due.includes(v)) {
      due.push(v);
      if (!felled()) return false;
    }
  }
  return due.length > 0;
}
const WIPE_MARGIN = 1.5;

/** How many times the turns ahead are played before the hero stays. */
const FLEE_LOOKS = Number(env?.BA_FLEELOOKS ?? 1);
const FLEE_QUICK = env?.BA_FLEEQUICK === "1";
/**
 * Whether this is the hero's last turn to go: the hero can only retreat on a turn of its side, and what stays on the
 * field is lost either way, so a lost fight is fought on for what it still strips from the enemy (creatures, and the
 * mana their hero spends: the owner 2026-11-06 "valuing battles also by the damage they cause", 2026-11-11 "heroes retreat
 * way too often ... with still half of the army") until the enemy would finish the army before a stack of ours is up
 * again. Played ahead as both sides' computers would, the stack up now acting first, with other dice than the battle's
 * own (no foresight of the rolls), FLEE_LOOKS times: one of them without another turn of ours, and the hero goes now.
 * Unless what the army still strips from the enemy by staying to the end (the stack up acting, the blows struck back
 * at whoever comes for the rest) is worth more than the hero (BattleSideState.stake): then it fights to the end. The owner,
 * 2026-11-21, Strife in the Woods day 41: Styg, level 2, went on the Gremlins' turn in round 1 with 9 Rocs and 8
 * Cyclopes still standing: "retreated way too early ... still could cause quite some damage".
 * (`round`: without a turn of ours in that round or later.)
 */
function lastChance(s: BattleState, side: Side, round = 0): boolean {
  // (A fight estimate: reckoned, not played; and the attacker's first-round spell is cast as before.)
  if (estimating() || FLEE_QUICK) return !round && wipedSoon(s, side);
  return lastChanceLooked(s, side, round);
}
/** BA_STAY=0: the hero goes at its last chance whatever its army could still do (before 2026-11-21). */
const STAY = env?.BA_STAY !== "0";
const worthOf = (s: BattleState, side: number) => s.units.reduce((a, v) => a + (alive(v) && !v.machine && !v.summoned && controlSide(v) === side ? (totalHp(s, v) / stats(s, v).hp) * stats(s, v).aiValue : 0), 0);
function lastChanceLooked(s: BattleState, side: Side, round: number): boolean {
  for (let k = 1; k <= FLEE_LOOKS; k++) {
    // (On even dice, once: the fight as it should go. Three draws of other dice, the hero going when any one of them
    // ended the army, made it go while the fight was still even on the odds: the owner, "retreats too early, only when really
    // about to lose".)
    const t = FLEE_LOOKS === 1 ? trialCopy(s) : copyBattle(s);
    if (FLEE_LOOKS > 1) t.rng = (t.rng ^ Math.imul(k, 0x9e3779b1)) >>> 0;
    // (Auto: neither side's hero leaves in the look ahead.)
    for (const x of t.sides) (x.controller = "ai"), (x.auto = true);
    const up = t.active;
    let acted = false;
    let again = false;
    for (let i = 0; i < 300 && t.winner === null; i++) {
      const u = activeUnit(t);
      if (!u) break;
      if (acted && t.round >= round && controlSide(u) === side && !actsByItself(t, u)) {
        again = true;
        break;
      }
      if (!aiStep(t)) break;
      if (t.active !== up) acted = true;
    }
    if (again) continue;
    const stake = s.sides[side].stake;
    if (stake !== undefined && STAY && !round && worthOf(s, 1 - side) - worthOf(t, 1 - side) > stake) continue;
    return true;
  }
  return false;
}

/**
 * Auto combat played from the player's own screen: what the AI would do with the active stack of a
 * human side (a spell first, as the AI hero casts; never a retreat), checked against the rules; null
 * when no stack of that side is up. Leaves `s` as it is. The player can take over again at any turn.
 */
export function autoAction(s: BattleState, o: { spells?: boolean } = {}): BattleAction | null {
  const t = trialCopy(s);
  const u = activeUnit(t);
  if (!u || t.winner !== null) return null;
  const side = controlSide(u);
  t.sides[side].controller = "ai";
  t.sides[side].auto = true;
  const allowed = (a: BattleAction) => {
    try {
      applyAction(copyBattle(t), a);
      return true;
    } catch (err) {
      refused(a, err);
      return false;
    }
  };
  const berserk = !!u.effects?.some((e) => e.spell === SPELL.BERSERK);
  // (`spells: false`: the combat options' auto-combat Spells unchecked, the hero casts none.)
  const spell = berserk || t.cast?.[side] || o.spells === false ? null : chooseSpell(t, side, u.id);
  if (spell && allowed(spell)) return spell;
  const action = chooseAction(t);
  return allowed(action) ? action : { type: "defend", unit: action.unit };
}

/** Lets AI-controlled sides act until a human is up or the battle ends. */
export function runAi(s: BattleState): BattleEvent[] {
  const events: BattleEvent[] = [];
  for (let ev = aiStep(s); ev; ev = aiStep(s)) events.push(...ev);
  return events;
}

/** Human action followed by any AI responses. */
export function step(s: BattleState, action: BattleAction): BattleEvent[] {
  return [...applyAction(s, action), ...runAi(s)];
}
