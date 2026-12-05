// The battle AI's search: a stack's possible actions (the greedy choice, a blow at each enemy it reaches from the
// nearest and the safest hex, a shot at each, a walk toward each, defending, waiting), each played on a copy of the
// battle with every stack choosing greedily (ai.ts chooseAction, the heroes' spells by aiMagic.ts chooseSpell) until
// this stack has had `depth` more turns, and again with the enemy waiting (its shooters and war machines shoot, the rest
// defend); the one whose worse playout leaves our side best standing (aiMagic.ts standing: worth by hit points and the
// blows each side stands to land) is taken.
// The owner, 2026-11-06: "the neutrals do very stupid things, not going after my shooters". The greedy choice weighs one blow;
// the search sees what the blow leads to: a walk that ends beside his Marksmen pays off two turns later.
import { hexDistance } from "./hex.ts";
import { type BattleAction, alive, applyAction, canShoot, canShootAt, controlSide, speedOf, splashTargets } from "./rules.ts";
import { stats } from "./units.ts";
import { activeUnit, areAdjacent, reachable, strikesFrom, unitHexes } from "./reach.ts";
import { type BattleState, type Side, type Unit, trialCopy } from "./state.ts";
import { SPELL } from "../spells.ts";
import { MOAT_WALK, chooseAction, moatCost, safeAdvance } from "./ai.ts";
import { insideWalls } from "./siege.ts";
import { estimating } from "./aiLook.ts";
import { chooseSpell, standing } from "./aiMagic.ts";
import { totalHp } from "./damage.ts";
import { outlook } from "./aiOutlook.ts";
/**
 * BA_LEAF=1 (off): a playout's end read by the square law in creatures killed (aiOutlook.ts) instead of the standing.
 * sim:guards the same (52.3 / 77.4 / 42.8%: the playouts already run to the battle's end, where the standing is what
 * each side has left, so a doomed side already plays for the enemy's losses), but ai:growth's end army 24.7k -> 21.6k
 * (2026-11-21): the standing's menace keeps the winner's army better.
 */
const LEAF = globalThis.process?.env?.BA_LEAF === "1";

export interface SearchOptions {
  /** The stack's own turns played out after this one (1: up to its next turn). */
  depth?: number;
  /** The most actions a playout takes. */
  steps?: number;
  /** The enemy comes on (monsters against a computer's hero play greedily): the playout against a waiting enemy is left out. */
  comes?: boolean;
  /** Our side may also hold its line: each option is played with our stacks charging and with them standing (greedyStep `stands`), the better counts. */
  line?: boolean;
}

const g0 = globalThis as { process?: { env?: Record<string, string | undefined> } };
/** BA_TRACE=1 (a probe's switch): every candidate's worth, to stderr. */
const TRACE = !!g0.process?.env?.BA_TRACE;
const TRACE2 = g0.process?.env?.BA_TRACE === "2";
const trail: string[] = [];
let searching = false;
/** Trial knobs: BA_DEPTH (the stack's own turns a playout runs to, default the battle's end), BA_STEPS (actions, 80). */
const DEPTH = Number(globalThis.process?.env?.BA_DEPTH ?? Infinity);
const STEPS = Number(globalThis.process?.env?.BA_STEPS ?? 80);

const g = globalThis as { process?: { env?: Record<string, string | undefined> } };
/** BATTLE_SEARCH=0: the guards never search (a diagnosis switch; the game always searches). */
const MODE = g.process?.env?.BATTLE_SEARCH;

/**
 * Whether `side` plays by the search: a wandering monster's or a bank's guards (no hero, no owner), against whoever
 * attacks them. (One AI, 2026-11-20: until then they searched only against a person and played greedily against a
 * computer's hero to save simulation time, so the computers had easier monster fights than the player. Speed is the
 * search's own work, never a second, weaker guard for the computers.)
 */
export function guardsSearch(s: BattleState, side: Side): boolean {
  if (MODE === "0" || estimating() || s.sides[side].hero || s.sides[side].owner !== undefined) return false;
  return !s.sides[side].thinks || s.sides[side].thinks === "search";
}

/**
 * Whether `side` is a computer's hero that searches its moves: against wandering monsters and banks' guards, in the
 * real battle (BA_HEROSEARCH=0 never; =all in the plan's fight estimates too, ten times the game's time: Mac RP22).
 * The greedy choice lost 17.6% of the army per won fight against monsters worth 20-70% of it, the search 8.8%
 * (_probe/neutral.ts, 200 fights); in whole games 21.7% against 14.6% (RP22).
 */
const HERO = g.process?.env?.BA_HEROSEARCH;
export function heroSearch(s: BattleState, side: Side): boolean {
  const own = s.sides[side];
  if (own.thinks) return own.thinks === "search" && !own.auto;
  if (HERO === "0" || (HERO !== "all" && estimating())) return false;
  if (own.controller !== "ai" || own.auto || own.owner === undefined) return false;
  // (Against guards: a hero's army. Against a player's army, hero or garrison, every army of the computer's: the
  // searcher beat the greedy choice in 33 of 40 hero battles of like armies and kept 49% of its army to 5%, probe
  // `_probe/duel.ts`, 2026-11-12. BA_HEROSEARCH=guards: only against guards, as loop 81.)
  // (One AI, 2026-11-20: from 2026-11-14 to then a computer played greedily against another computer's army (Mac RP55:
  // the mean turn 61%), so the same hero fought better against a person than against a computer. Every army is searched
  // against now; the turn's time is the search's own work to make cheaper.)
  const foe = s.sides[1 - side];
  if (!foe.hero && foe.owner === undefined) return !!own.hero;
  return HERO !== "guards";
}

/**
 * BA_SIEGE=0: a siege is read and played out as a battle in the field (as before 2026-11-26).
 * Besieging a town: a garrison all of whose stacks stand behind the walls holds them, whatever they walk inside, and
 * strikes what comes into its reach; and the besieger has no line of its own to hold, the towers shoot it wherever it
 * stands. (Carpe Diem and Strife in the Woods, 2026-11-26: the besieger played each choice out against a garrison
 * that came out to meet it in the open, so standing back by its shooters looked best turn after turn, while the
 * garrison stayed in and the towers and the keeper's spells took a fifth of its army a round. In 34 sieges of one
 * run those against a citadel or a castle at two to four times the garrison's worth were won 6 times of 11.)
 */
const SIEGE = g0.process?.env?.BA_SIEGE !== "0";
const besieging = (s: BattleState, side: Side) => SIEGE && !!s.siege && side === 0;
const garrisonHolds = (s: BattleState) => !!s.siege && s.units.every((x) => x.side !== 1 || !!x.machine || !alive(x) || insideWalls(x.pos));
/**
 * BA_BRING=0: the attacker may wait a standoff out (as before 2026-11-26).
 * A battle is the attacker's to bring: after a whole round in which nobody was hurt it neither waits nor defends
 * while it can walk or strike. A battle nobody ends is the attacker's loss (runner.ts MAX_ROUNDS), so the worst blow
 * is no worse than the wait. (Carpe Diem, 2026-11-26: 5 Water Elementals beside 6 Stone Golems, the walls and the
 * keep down, each side's playouts better off struck at than striking: both waited and defended for 95 rounds.)
 */
const BRING = g0.process?.env?.BA_BRING !== "0";
const standoff = (s: BattleState) => s.round > 2 && (s.hurt ?? 0) < s.round - 1;

/**
 * One action of whoever is up, every side by the greedy AI (a hero's spell first); false when the battle is over or stuck.
 * `holds`: that side plays the waiting game instead: its shooters and war machines shoot, everything else defends.
 */
function greedyStep(s: BattleState, holds: Side | null = null, stands: Side | null = null, guards = false): boolean {
  const u = activeUnit(s);
  if (!u || s.winner !== null) return false;
  const side = controlSide(u) as Side;
  // (`stands`: that side holds its line. Its shooters shoot and its hero casts as ever; a walker or flyer strikes what
  // has come into its reach, and otherwise waits for the enemy to come (then defends) instead of walking out to meet it.
  // The owner, 2026-11-11: "play battles defensively, protect your shooters and deal as much damage as you can before melee
  // contact".)
  if (side === stands && !u.machine && !canShoot(s, u) && !u.effects?.some((e) => e.spell === SPELL.BERSERK)) {
    const a = chooseAction(s);
    if (a.type !== "attack") {
      try {
        // (`guards`: once the enemy has had its turn to come and nothing is in reach, it closes up by a shooter.)
        const to = guards && u.waited ? guardHexes(s, u, reachable(s, u))[0] : undefined;
        applyAction(s, to !== undefined ? { type: "move", unit: u.id, to } : u.waited ? { type: "defend", unit: u.id } : { type: "wait", unit: u.id });
        return true;
      } catch {
        // (Refused: as the greedy choice below.)
      }
    }
  }
  if (side === holds && !u.machine && !canShoot(s, u)) {
    // (A garrison holding its walls strikes what has come into its reach: SIEGE. And so does anyone who waits for the
    // enemy to come: HOLD_STRIKES.)
    const blow = HOLD_STRIKES || (SIEGE && s.siege && side === 1) ? chooseAction(s) : null;
    if (blow?.type === "attack") {
      try {
        applyAction(s, blow);
        return true;
      } catch {
        // (Refused: it defends.)
      }
    }
    try {
      applyAction(s, { type: "defend", unit: u.id });
      return true;
    } catch {
      return false;
    }
  }
  const berserk = !!u.effects?.some((e) => e.spell === SPELL.BERSERK);
  const spell = berserk || s.cast?.[side] || !s.sides[side].hero ? null : chooseSpell(s, side, u.id, undefined, true);
  if (spell) {
    try {
      applyAction(s, spell);
      return true;
    } catch {
      (s.cast ??= [false, false])[side] = true;
    }
  }
  const a = chooseAction(s);
  try {
    applyAction(s, a);
  } catch {
    try {
      applyAction(s, { type: "defend", unit: u.id });
    } catch {
      return false;
    }
  }
  return true;
}

/** Trial BA_GUARD=1, a third way each option is played out: our walkers closing up by the shooters once the enemy has not come (flat in 20 paired games, Mac RP29, so off). `_probe/guarded.ts`, 250 won fights with shooters: army lost 10.8% from 11.4%, the shooters 7.6% from 9.1%. */
const GUARD = g.process?.env?.BA_GUARD === "1";
/** Where the walker up would stand guard: by each of its side's two best shooters, the free hex beside it nearest the enemy. */
function guardHexes(s: BattleState, u: Unit, reach: ReturnType<typeof reachable>): number[] {
  if (canShoot(s, u)) return [];
  const side = controlSide(u);
  const foes = s.units.filter((x) => alive(x) && !x.machine && controlSide(x) !== side);
  if (!foes.length) return [];
  const toFoes = (h: number) => foes.reduce((a, x) => a + hexDistance(h, x.pos), 0);
  const shooters = s.units.filter((f) => alive(f) && f.id !== u.id && !f.machine && controlSide(f) === side && canShoot(s, f)).sort((a, b) => b.count * s.creatures[b.creature].aiValue - a.count * s.creatures[a.creature].aiValue);
  const out: number[] = [];
  for (const f of shooters.slice(0, 2)) {
    if (areAdjacent(s, u, u.pos, f)) continue;
    let to = -1;
    for (const h of reach.keys()) if (areAdjacent(s, u, h, f) && (to < 0 || toFoes(h) < toFoes(to))) to = h;
    if (to >= 0) out.push(to);
  }
  return out;
}

/**
 * How the enemy is played in the guards' playouts: as it has been seen to play. Until it has shown itself (its first
 * round), both ways, the worse counting; then the way it plays: it came at us last round or this one (it comes on), or
 * it held its ground (it holds: its shooters shoot, the rest defend). Taking the worse of the two at every turn made
 * each guard wait once more, every turn: against a player who held back and shot, the searched guards took 72% of his
 * army to the greedy guards' 74% (sim:guards PLAYER=hold, 2026-11-21; The owner, "the neutrals defend too much").
 * BA_READ=0: both ways always, as before.
 */
const READ = globalThis.process?.env?.BA_READ !== "0";
/**
 * Two trials of 2026-11-27, built, off (docs/ai/journal.md; 200 guard fights each, sim:guards, the hero's army lost):
 * BA_HOLDSTRIKES=1: the waiting enemy of a playout strikes what has come beside it, as a person standing his line does,
 * where it only defends. Against such a player (PLAYER=stand) 51.8% where it was 49.0%; against one who only ever
 * defends (PLAYER=hold) 71.3% where it was 77.2%, and the last guards sit in their corner under his Ballista again
 * (test/aiSearch.test.ts, the owner's battle of 2026-11-07): each way of playing him wins against the player it is. What is
 * missing is a read of which of the two he is (BA_READ reads only whether he came).
 * BA_FORMMEAN=1: of the two ways the enemy is played, their mean counts, not the worse. 48.5% and 77.1%: nothing.
 */
const HOLD_STRIKES = globalThis.process?.env?.BA_HOLDSTRIKES === "1";
const FORM_MEAN = globalThis.process?.env?.BA_FORMMEAN === "1";
/** For probes: which sides read the enemy (null: as READ says). */
export const reading: { sides: [boolean, boolean] | null } = { sides: null };
function enemyForms(s: BattleState, side: Side, comes = false): (Side | null)[] {
  const foe = (1 - side) as Side;
  if (besieging(s, side) && garrisonHolds(s)) return [foe];
  // (`comes`: a computer's hero, which takes the enemy as coming on until it has seen otherwise. The owner's note
  // 2026-11-20T23-27-32: his slowed stacks "waiting or defending ... rather than trying to rush them to me" while he held
  // back with shooters; the hero's search had played him as coming on, always.)
  if (!(reading.sides ? reading.sides[side] : READ) || s.round < 2) return comes ? [null] : [foe, null];
  const came = s.came?.[foe] ?? -1;
  return came >= s.round - 1 ? [null] : [foe];
}
/** BA_STANDOFF=0: a playout's standoff goes on (before 2026-11-21). */
const STANDOFF = globalThis.process?.env?.BA_STANDOFF !== "0";
/** Every stack's hit points, both sides: unchanged over a round when nobody struck, shot or cast. */
function woundsOf(s: BattleState): number {
  let v = 0;
  for (const x of s.units) if (!x.machine) v += alive(x) ? totalHp(s, x) : 0;
  return v;
}

/** BA_WIDE=0: no third hex for a blow that catches more than its target (as until 2026-11-25). */
const WIDE = g.process?.env?.BA_WIDE !== "0";

/** What the stack up could do: the greedy choice first. (`bring`: a standoff the attacker has to end: neither waiting, defending nor closing up by a shooter while it can shoot, strike or walk toward the enemy.) */
function candidates(s: BattleState, u: Unit, greedy: BattleAction, bring = false): BattleAction[] {
  const out: BattleAction[] = [greedy, { type: "defend", unit: u.id }];
  if (!u.waited) out.push({ type: "wait", unit: u.id });
  const enemies = s.units.filter((e) => alive(e) && e.machine !== "tower" && controlSide(e) !== controlSide(u));
  if (canShoot(s, u)) for (const e of enemies) if (canShootAt(s, u, e)) out.push({ type: "shoot", unit: u.id, target: e.id });
  const reach = reachable(s, u);
  const hexes = [u.pos, ...reach.keys()];
  const dist = (h: number) => (h === u.pos ? 0 : (reach.get(h)?.dist ?? 0));
  // (No stand in a moat is offered here: the greedy walk's own way in, priced, is the one that wades. ai.ts MOAT_WALK.)
  const wet = (h: number) => MOAT_WALK && h !== u.pos && moatCost(s, u, h) > 0;
  // How many enemies (walkers, flyers) could strike a stack standing at h next.
  const strikers = (h: number) => enemies.filter((x) => !x.machine && !canShoot(s, x) && unitHexes(s, x).some((p) => hexDistance(p, h) <= 1 + speedOf(s, x))).length;
  for (const e of enemies) {
    if (e.machine && e.machine !== "tent" && e.machine !== "cart" && e.machine !== "ballista") continue;
    const all = hexes.filter((h) => areAdjacent(s, u, h, e) && strikesFrom(s, u, h));
    const dry = all.filter((h) => !wet(h));
    const from = dry.length ? dry : all;
    if (from.length) {
      const near = from.reduce((a, h) => (dist(h) < dist(a) ? h : a));
      const safe = from.reduce((a, h) => (strikers(h) < strikers(a) || (strikers(h) === strikers(a) && dist(h) < dist(a)) ? h : a));
      out.push({ type: "attack", unit: u.id, target: e.id, from: near });
      if (safe !== near) out.push({ type: "attack", unit: u.id, target: e.id, from: safe });
      // (And the hex whose blow catches the most besides (a breath through to the stack behind, three heads, all around),
      // our own stacks there counted against it: the near and the safe hex seldom line up the second stack. A player's
      // note 2026-11-22T17-43-12: three Phoenixes struck his Centaur Captains from beside them, his Grand Elves in line
      // behind them one hex round.)
      if (WIDE && from.length > 1) {
        const caught = (h: number) => splashTargets(s, u, e, h).reduce((a, x) => a + (x.side === u.side ? -1 : 1) * x.count * stats(s, x).aiValue, 0);
        let wide = near;
        let most = caught(near);
        for (const h of from) {
          const c = caught(h);
          if (c > most || (c === most && dist(h) < dist(wide))) [wide, most] = [h, c];
        }
        if (most > 0 && wide !== near && wide !== safe) out.push({ type: "attack", unit: u.id, target: e.id, from: wide });
      }
    } else if (reach.size) {
      // Out of reach: as close to it as the stack gets this turn.
      const gap = (h: number) => Math.min(...unitHexes(s, e).flatMap((x) => unitHexes(s, u, h).map((m) => hexDistance(m, x))));
      let to = -1;
      for (const h of reach.keys()) if (!wet(h) && (to < 0 || gap(h) < gap(to) || (gap(h) === gap(to) && dist(h) < dist(to)))) to = h;
      if (to >= 0 && gap(to) < gap(u.pos)) out.push({ type: "move", unit: u.id, to });
    }
  }
  // The walk that keeps out of their blows: as near the enemy as no stack of theirs up before this one again reaches
  // (ai.ts TEMPO). The walks above go as near each enemy as the stack gets, into its reach or not.
  if (reach.size) {
    const to = safeAdvance(s, u);
    if (to !== undefined) out.push({ type: "move", unit: u.id, to });
  }
  // Guarding a shooter of ours: onto the free hex beside it that lies nearest the enemy (the way they would come at it).
  // The owner, 2026-11-11: "'move it so it protects my shooters' is in action space, right?"
  if (reach.size && !bring) for (const to of guardHexes(s, u, reach)) if (!wet(to)) out.push({ type: "move", unit: u.id, to });
  const seen = new Set<string>();
  const all = out.filter((a) => {
    const k = JSON.stringify(a);
    return !seen.has(k) && (seen.add(k), true);
  });
  const brought = bring ? all.filter((a) => a.type !== "defend" && a.type !== "wait") : all;
  return brought.length ? brought : all;
}

/**
 * The best action for the stack up, by playing each candidate out (see the head of the file). The greedy choice when
 * there's nothing to weigh (a war machine, a berserk stack) or while a playout itself asks.
 */
export function searchAction(s: BattleState, o: SearchOptions = {}): BattleAction {
  const greedy = chooseAction(s);
  const u = activeUnit(s);
  if (searching || !u || u.machine || u.effects?.some((e) => e.spell === SPELL.BERSERK)) return greedy;
  const side = controlSide(u) as Side;
  if (!s.units.some((e) => alive(e) && !e.machine && controlSide(e) !== side)) return greedy;
  const depth = o.depth ?? DEPTH;
  const steps = o.steps ?? STEPS;
  let best = greedy;
  let bestScore = -Infinity;
  searching = true;
  try {
    for (const a of candidates(s, u, greedy, BRING && side === 0 && standoff(s))) {
      const t = trialCopy(s);
      try {
        applyAction(t, a);
      } catch {
        continue;
      }
      // Played out twice: against an enemy who comes on (greedy, as the AI would), and against one who waits behind
      // shooters and war machines; the worse of the two counts. (2026-11-07: the last Water Elementals went to the
      // side and defended, counting on his stacks to come to them, while he defended and his Ballista picked them off.)
      let score = -Infinity;
      for (const form of o.line && !besieging(s, side) ? (GUARD ? [0, 1, 2] : [0, 1]) : [0]) {
        const stands = form ? side : null;
        let worst = Infinity;
        let sum = 0;
        const forms = enemyForms(s, side, !!o.comes || form > 0);
        for (const holds of forms) {
          const p = trialCopy(t);
          let turns = 0;
          // (A round in which no one is hurt ends the waiting: both sides come from then on. A battle can't be waited
          // out, so a playout in which both sides hold their line must not end as if the standoff kept everything:
          // standing still forever outscored a win that cost more than the enemy was worth, and both sides defended for
          // a hundred rounds, 60 Archangels against 25 Haspids at the Ancient Altar (objects.test.ts, 2026-11-21; The owner:
          // "the neutrals defend too much"). Waiting now is weighed as the fight it only puts off.)
          let round = p.round;
          let hurt = woundsOf(p);
          let still = false;
          for (let n = 0; n < steps && p.winner === null; n++) {
            const next = activeUnit(p);
            if (!next) break;
            if (next.id === u.id && ++turns >= depth) break;
            if (p.round !== round) {
              const now = woundsOf(p);
              if (now === hurt && STANDOFF) still = true;
              [round, hurt] = [p.round, now];
            }
            const was = next.pos;
            const logged = p.log.length;
            if (!greedyStep(p, still ? null : holds, still ? null : stands, form === 2)) break;
            if (TRACE2) trail.push(`r${round}${still ? "~" : ""} ${next.side ? "D" : "A"}#${next.id} ${p.creatures[next.creature]?.name}x${next.count} ${was}>${next.pos}${next.waited && !next.acted ? " waits" : ""}${next.defending ? " defends" : ""} ${p.log.slice(logged).map((l) => (typeof l === "string" ? l : `${(l as { t: number }).t}:${JSON.stringify((l as { a?: unknown }).a ?? "").slice(0, 60)}${(l as { then?: unknown }).then ? "+" + JSON.stringify((l as { then?: unknown }).then).slice(0, 70) : ""}`)).join(" ")}`);
          }
          if (TRACE2) console.error(`        playout ${JSON.stringify(a)} form ${form} holds ${holds}: standing ${Math.round(standing(p, side))} winner ${p.winner}\n          ${trail.join("\n          ")}`), (trail.length = 0);
          const end = LEAF ? outlook(p, side) : standing(p, side);
          worst = Math.min(worst, end);
          sum += end;
        }
        score = Math.max(score, FORM_MEAN ? sum / forms.length : worst);
      }
      if (TRACE) console.error(`      [search r${s.round} ${s.creatures[u.creature]?.name} x${u.count} @${u.pos}] ${JSON.stringify(a)} -> ${Math.round(score)}`);
      if (score > bestScore + 1e-6) [best, bestScore] = [a, score];
    }
  } finally {
    searching = false;
  }
  return best;
}

/**
 * A Tactics setup's worth for `side`, on the battle as it would begin (rules.ts arrangeByComputer): played out by both
 * sides' greedy choices, the enemy coming on and holding its ground (the worse counting; a round in which no one is hurt
 * ends the waiting, as in searchAction), read as the battle's end.
 */
export function setupScore(t: BattleState, side: Side): number {
  const was = searching;
  searching = true;
  let worst = Infinity;
  try {
    for (const holds of [(1 - side) as Side, null]) {
      const p = trialCopy(t);
      let round = p.round;
      let hurt = woundsOf(p);
      let still = false;
      for (let n = 0; n < STEPS && p.winner === null; n++) {
        if (p.round !== round) {
          const now = woundsOf(p);
          if (now === hurt) still = true;
          [round, hurt] = [p.round, now];
        }
        if (!greedyStep(p, still ? null : holds)) break;
      }
      worst = Math.min(worst, LEAF ? outlook(p, side) : standing(p, side));
    }
  } finally {
    searching = was;
  }
  return worst;
}

/** How many casts the hero's search plays out besides holding the spell. */
const SPELL_OPTIONS = 3;
/** What a spell point left at the battle's end counts for, in the standing's worth: little, so that a cast has to change something. */
const MANA_LEFT = 10;

/**
 * The hero's spell by the same search as its stacks' moves: the likeliest casts (aiMagic.ts chooseSpell's own shortlist)
 * and holding the spell for now, each played to the battle's end; the army left decides, a spell point kept counting a
 * little. Holding is asked again when the next stack is up, so the cast waits for its moment (the enemy in reach of a
 * ball, a stack worth blinding once it has come close). Before, the spell was the one that changed the standing most at
 * once, cast on the round's first turn.
 */
export function searchSpell(s: BattleState, side: Side, unit: number): BattleAction | null {
  const options: { action: BattleAction; score: number }[] = [];
  const greedy = chooseSpell(s, side, unit, options);
  if (searching || !options.length) return greedy;
  const top = options.sort((a, b) => b.score - a.score).slice(0, SPELL_OPTIONS).map((x) => x.action);
  if (greedy && !top.includes(greedy)) top[top.length - 1] = greedy;
  let best: BattleAction | null = null;
  let bestScore = -Infinity;
  const forms = enemyForms(s, side, !s.sides[1 - side].hero && s.sides[1 - side].owner === undefined);
  searching = true;
  try {
    for (const a of [null, ...top]) {
      const base = trialCopy(s);
      try {
        // (Holding: the stack up acts with no cast before it; the hero may still cast on a later turn of the round.)
        applyAction(base, a ?? chooseAction(base));
      } catch {
        continue;
      }
      let worst = Infinity;
      let sum = 0;
      for (const holds of forms) {
        const t = forms.length > 1 ? trialCopy(base) : base;
        let round = t.round;
        let hurt = woundsOf(t);
        let still = false;
        for (let n = 0; n < 80 && t.winner === null; n++) {
          if (t.round !== round) {
            const now = woundsOf(t);
            if (now === hurt && STANDOFF) still = true;
            [round, hurt] = [t.round, now];
          }
          if (!greedyStep(t, still ? null : holds)) break;
        }
        const end = standing(t, side) + MANA_LEFT * (t.sides[side].hero?.mana ?? 0);
        worst = Math.min(worst, end);
        sum += end;
      }
      const score = FORM_MEAN ? sum / forms.length : worst;
      if (score > bestScore + 1e-6) [best, bestScore] = [a, score];
    }
  } finally {
    searching = false;
  }
  return best;
}
