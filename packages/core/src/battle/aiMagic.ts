// The battle AI's spellcasting: try every castable spell on every sensible target, keep the best.
import { COMBAT_SPELLS, SPELL, SUMMONED, type School, type SpellInfo } from "../spells.ts";
import { still } from "./memo.ts";
import { HEX_COUNT, hexCol, neighbours } from "./hex.ts";
import { affects, canTeleport, castSpell, castable, mastery, obstacleAt, placeHexes, sacrificeable, spellCost, spellDamage, spellTargets, summonCount } from "./magic.ts";
import { type BattleAction, alive, applyAction, canShoot, controlSide, speedOf, stats } from "./rules.ts";
import { canFly, unitHexes } from "./reach.ts";
import { disabled, expectedDamage, isLiving, totalHp } from "./damage.ts";
import { hexDistance } from "./hex.ts";
import { type BattleState, type Side, type Unit, trialCopy } from "./state.ts";

const value = (s: BattleState, u: Unit) => u.count * stats(s, u).aiValue;

/** The four Protections and the school each one guards against. */
export const PROTECTS: Record<number, School> = { [SPELL.PROT_AIR]: "air", [SPELL.PROT_FIRE]: "fire", [SPELL.PROT_WATER]: "water", [SPELL.PROT_EARTH]: "earth" };

/**
 * What a Protection on `t` is worth: half of what the enemy hero's worst spell of that school
 * would do to it (nothing when the enemy has shown no such spell, or it can't touch the stack anyway).
 * Only what a player would know: the spells the enemy hero has cast in this battle (the log shows
 * them) and its spell points (its card in battle shows them), never its spellbook (2026-10-31).
 */
export function protectionWorth(s: BattleState, t: Unit, school: School): number {
  const foe = (1 - t.side) as Side;
  const hero = s.sides[foe].hero;
  let worst = 0;
  for (const id of new Set(s.castLog?.[foe] ?? [])) {
    const sp = s.spells?.[id];
    if (!sp || !COMBAT_SPELLS[sp.id]?.damage || !sp.schools.includes(school) || spellCost(s, foe, sp) > (hero?.mana ?? 0) || !affects(s, sp, t)) continue;
    const dmg = Math.min(spellDamage(s, foe, sp, t), totalHp(s, t));
    worst = Math.max(worst, (dmg / stats(s, t).hp) * stats(s, t).aiValue);
  }
  return worst * 0.5;
}

/** Rough worth of the spell's effect on one unit, from the caster's side (negative when it hurts us). */
function effectWorth(s: BattleState, side: Side, spell: SpellInfo, u: Unit): number {
  const def = COMBAT_SPELLS[spell.id];
  // War machines take some spells (War machine), but the standing below doesn't count them: never a reason to cast.
  if (u.machine) return 0;
  const sign = u.side === side ? 1 : -1;
  if (def.damage) {
    const dmg = Math.min(spellDamage(s, side, spell, u), totalHp(s, u));
    return -sign * (dmg / stats(s, u).hp) * stats(s, u).aiValue;
  }
  switch (spell.id) {
    case SPELL.CURE:
    case SPELL.RESURRECTION:
    case SPELL.ANIMATE_DEAD: {
      const sp = s.sides[side].hero?.primary[2] ?? 0;
      const heal = Math.max(0, spell.power * sp + spell.effect[mastery(s, side, spell)]);
      const missing = u.initialCount * stats(s, u).hp - totalHp(s, u);
      return missing > 0 && heal > 0 ? (Math.min(missing, heal) / stats(s, u).hp) * stats(s, u).aiValue * 0.8 : 0;
    }
    case SPELL.DISPEL: {
      // Worth what it takes away: the enemy's blessings, our own stacks' curses (a spell for a
      // friend is a blessing, for an enemy a curse), less our blessings and their curses that go
      // too (expert Dispel clears every stack). Disrupting Ray stays.
      let net = 0;
      for (const e of u.effects ?? []) {
        if (e.spell === SPELL.DISRUPTING_RAY) continue;
        const who = COMBAT_SPELLS[e.spell]?.who;
        if (who === (u.side === side ? "enemy" : "friend")) net++;
        else if (who === (u.side === side ? "friend" : "enemy")) net--;
      }
      return net * value(s, u) * 0.15;
    }
    case SPELL.CLONE:
      return value(s, u) * 0.3;
  }
  if (u.effects?.some((e) => e.spell === spell.id)) return 0;
  // A Protection: what it saves the stack from the enemy hero's spells of its school (nothing when the enemy has none
  // it can cast: the owner's note 2026-10-27 18:26, the AI cast Protection from Earth against a hero with no earth spell).
  if (PROTECTS[spell.id]) return u.side === side ? protectionWorth(s, u, PROTECTS[spell.id]) : 0;
  // Buffs on our best stacks, debuffs on theirs: a fifth of the stack's worth. (Blind or Paralyze on a stack our melee
  // strikes next: woken by the first blow, half of it: menace's WAKES.)
  const woken = WAKING.has(spell.id) && u.side !== side && struckSoon(s, u, s.units.filter((x) => controlSide(x) === side));
  return value(s, u) * 0.2 * (woken ? WAKES : 1);
}

/**
 * What one stack's next blow (or shot) is worth against the other: not capped at what's left of it,
 * or a spell that thins the enemy would seem to blunt our own blows.
 */
function blowValue(s: BattleState, a: Unit, d: Unit, ranged: boolean): number {
  const { min, max } = expectedDamage(s, a, d, ranged, 0);
  return ((min + max) / 2 / stats(s, d).hp) * stats(s, d).aiValue;
}
/**
 * Blows weighed on one battle state (`base`), kept while a spell is chosen on it: the standing of each copy with a spell
 * cast asks for every stack's blow at every enemy again, and all but the few stacks the cast touched stand as they did. A blow's worth is read off the two stacks themselves and the battle's fixed parts (the heroes, the
 * ground, the walls: aroundAlike), never off a third stack (damage.ts expectedDamage), so a pair untouched on the copy is
 * worth what it was on `base`. The same numbers, weighed once: a searched battle with spells to choose from spent 60% of
 * its time here (the quick starts' first days, 2026-11-13: 608 s -> 500 s, the games' ends identical; nothing gained in
 * a late game's battles, where the stacks' own moves cost the time, nor for the few blows ai.ts plays out, so not kept
 * there). BA_BLOWCHECK=1 weighs every kept blow again and throws on a difference.
 */
interface Blows {
  base: BattleState;
  /** By attacker, target and shot or blow. */
  kept: Map<number, number>;
}
const blowsOf = (base: BattleState): Blows => ({ base, kept: new Map() });
const BLOW_CHECK = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.BA_BLOWCHECK === "1";
/** Plain data alike (a unit and its copy). */
function alike(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!alike(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  let n = 0;
  for (const k in a) {
    if (!alike((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false;
    n++;
  }
  for (const k in b) if ((b as Record<string, unknown>)[k] !== undefined) n--;
  return n === 0;
}
/** The battle's parts no blow's worth reads: its stacks apart (compared one by one), the log and dice, whose turn it is, what the heroes have cast. */
const NOT_AROUND = new Set(["units", "log", "creatures", "spells", "rng", "picture", "active", "round", "winner", "cast", "castLog"]);
/** Everything a blow's worth may read besides the two stacks is as on `base`: all of the battle but the parts above and the spell points the heroes have left. */
function aroundAlike(s: BattleState, base: BattleState): boolean {
  const [a, b] = [s as unknown as Record<string, unknown>, base as unknown as Record<string, unknown>];
  for (const k in a) if (!NOT_AROUND.has(k) && k !== "sides" && !alike(a[k], b[k])) return false;
  for (const k in b) if (!NOT_AROUND.has(k) && !(k in a) && b[k] !== undefined) return false;
  for (const i of [0, 1]) {
    const [x, y] = [s.sides[i] as unknown as Record<string, unknown>, base.sides[i] as unknown as Record<string, unknown>];
    for (const k in x) if (k !== "hero" && !alike(x[k], y[k])) return false;
    for (const k in y) if (!(k in x) && y[k] !== undefined) return false;
    const [h, g] = [x.hero as Record<string, unknown> | undefined, y.hero as Record<string, unknown> | undefined];
    if (!h || !g) {
      if (h !== g) return false;
      continue;
    }
    for (const k in h) if (k !== "mana" && !alike(h[k], g[k])) return false;
    for (const k in g) if (!(k in h) && g[k] !== undefined) return false;
  }
  return true;
}
/** Which stacks of `s` stand as on the blows' battle (all when it is that battle; none when the battle around them differs). */
function untouched(s: BattleState, blows: Blows): boolean[] | undefined {
  if (s === blows.base) return s.units.map(() => true);
  if (!aroundAlike(s, blows.base)) return undefined;
  return s.units.map((u, i) => alike(u, blows.base.units[i]));
}

/** How a stack stands to hurt the other side next: its best blow (a shooter's shot), less for a walker nowhere near; nothing while it can't act. */
/**
 * The share of its menace a blinded, paralysed or petrified stack keeps when the enemy's hand-to-hand fighters reach it
 * next: the first blow wakes it (rules.ts strike). Counted as none, the spell seemed as good on a stack in the thick of
 * the melee, soon struck awake, as on the shooters at the back (2026-11-20T23-27-32: "casting blind ... but
 * why not on my shooters").
 */
const WAKES = 0.5;
const WAKING = new Set<number>([SPELL.BLIND, SPELL.PARALYZE, SPELL.STONE_GAZE]);
/** Whether one of `foes`' hand-to-hand fighters reaches `u` on its next turn (and so would strike it awake). */
function struckSoon(s: BattleState, u: Unit, foes: Unit[]): boolean {
  return foes.some((e) => alive(e) && !e.machine && !disabled(e) && !canShoot(s, e) && (canFly(s, e) || unitHexes(s, e).some((h) => unitHexes(s, u).some((x) => hexDistance(x, h) <= speedOf(s, e) + 1))));
}
function menace(s: BattleState, u: Unit, foes: Unit[], blows?: Blows, same?: boolean[]): number {
  if (u.effects?.some((e) => e.spell === SPELL.BERSERK) || !foes.length) return 0;
  if (disabled(u)) {
    if (!u.effects?.some((e) => WAKING.has(e.spell))) return 0;
    return struckSoon(s, u, foes) ? WAKES * menaceAwake(s, u, foes, blows, same) : 0;
  }
  return menaceAwake(s, u, foes, blows, same);
}
function menaceAwake(s: BattleState, u: Unit, foes: Unit[], blows?: Blows, same?: boolean[]): number {
  const ranged = canShoot(s, u);
  let best = 0;
  for (const e of foes) {
    if (!blows || !same || !same[u.id] || !same[e.id]) {
      best = Math.max(best, blowValue(s, u, e, ranged));
      continue;
    }
    const key = (u.id * 4096 + e.id) * 2 + (ranged ? 1 : 0);
    let v = blows.kept.get(key);
    if (v === undefined) blows.kept.set(key, (v = blowValue(s, u, e, ranged)));
    else if (BLOW_CHECK && v !== blowValue(s, u, e, ranged)) throw new Error(`a kept blow differs: ${u.id} at ${e.id}, ${v} against ${blowValue(s, u, e, ranged)}`);
    best = Math.max(best, v);
  }
  if (ranged || canFly(s, u)) return best;
  const near = foes.some((e) => unitHexes(s, e).some((h) => unitHexes(s, u).some((x) => hexDistance(x, h) <= speedOf(s, u) + 1)));
  return near ? best : best * 0.6;
}
/**
 * The side's standing: what its stacks are worth against the other's, and the blows each stands
 * to land next (a blinded or slowed stack lands fewer, a blessed one more, a hypnotized one for the
 * other side). A spell is worth what it changes of this. `blows`: the blows kept for the battle this one is or copies.
 */
export function standing(s: BattleState, side: Side, before: BattleState = s, blows?: Blows): number {
  return still(s, () => standingNow(s, side, before, blows));
}
function standingNow(s: BattleState, side: Side, before: BattleState, blows?: Blows): number {
  const live = s.units.filter((u) => alive(u) && !u.machine);
  // (Blows are weighed against the stacks standing before the spell, fallen ones too: one that kills a stack mustn't seem to leave our blows nothing to land on.)
  const targets = s.units.filter((u) => !u.machine && (before.units[u.id] ? alive(before.units[u.id]) : alive(u)));
  const owner = (e: Unit) => controlSide(before.units[e.id] ?? e);
  const same = blows && untouched(s, blows);
  let v = 0;
  for (const u of live) {
    const by = controlSide(u);
    const sign = by === side ? 1 : -1;
    // (By its hit points: a wound healed counts, as a creature raised does.)
    v += sign * (totalHp(s, u) / stats(s, u).hp) * stats(s, u).aiValue;
    v += sign * MENACE * menace(s, u, targets.filter((e) => owner(e) !== by), blows, same);
  }
  return v;
}
/** How many blows' worth a stack's menace counts for (a spell lasts a few rounds; a blow lands once). */
const MENACE = 1.5;
/** A spell's worth, played out on a copy of the battle: the standing after against before. */
function castWorth(s: BattleState, side: Side, action: Extract<BattleAction, { type: "cast" }>, before: number, blows?: Blows): number {
  const t = trialCopy(s);
  try {
    castSpell(t, side, action.spell, action.target, [], action.dest);
  } catch {
    return -Infinity;
  }
  return standing(t, side, s, blows) - before;
}

/** A stack's action, played out on a copy of the battle: the standing after it, for the side that acts (−Infinity when refused). */
export function actionWorth(s: BattleState, side: Side, action: BattleAction): number {
  const t = trialCopy(s);
  try {
    applyAction(t, action);
  } catch {
    return -Infinity;
  }
  return standing(t, side, s);
}

/** The best spell to cast now, or null if nothing is worth the mana. `fast`: inside search rollouts, score only the top 2 rough candidates via `castWorth`. */
export function chooseSpell(s: BattleState, side: Side, unit: number, options?: { action: BattleAction; score: number }[], fast = false): BattleAction | null {
  let best: BattleAction | null = null;
  let bestScore = 0;
  const hexes = new Set<number>();
  for (const u of s.units) if (alive(u)) for (const h of [u.pos, ...neighbours(u.pos)]) hexes.add(h);
  const tried: { action: Extract<BattleAction, { type: "cast" }>; floor: number; rough: number }[] = [];
  const worthOf = (x: number) => s.units.filter((u) => alive(u) && !u.machine && controlSide(u) === x).reduce((a, u) => a + value(s, u), 0);
  // A fight won already: the enemy left is worth under a twentieth of ours.
  const trivial = worthOf(1 - side) < 0.05 * worthOf(side);
  // (Won already: the mana is kept for a fight that needs it.)
  if (trivial) return null;
  for (const spell of castable(s, side)) {
    const def = COMBAT_SPELLS[spell.id];
    if (def.shape === "obstacle") {
      // Remove Obstacle: one between the two sides, with foot soldiers of ours that have to walk round it.
      const m = mastery(s, side, spell);
      const walkers = s.units.filter((u) => alive(u) && u.side === side && !u.machine && !stats(s, u).abilities.some((a) => a.type === "FLYING" || a.type === "SHOOTER"));
      const foes = s.units.filter((u) => alive(u) && u.side !== side && !u.machine);
      if (!walkers.length || !foes.length) continue;
      const cols = [...walkers, ...foes].map((u) => hexCol(u.pos));
      const [lo, hi] = [Math.min(...cols), Math.max(...cols)];
      const worth = walkers.reduce((a, u) => a + value(s, u), 0) * 0.02;
      if (worth <= bestScore) continue;
      for (let hex = 0; hex < HEX_COUNT; hex++) {
        const c = hexCol(hex);
        if (c <= lo || c >= hi || obstacleAt(s, hex, m) < 0) continue;
        [best, bestScore] = [{ type: "cast", unit, spell: spell.id, target: hex }, worth];
        break;
      }
      continue;
    }
    if (def.shape === "teleport") {
      // A slow melee stack of ours, nowhere near the enemy, next to their best stack (shooters most).
      const foes = s.units.filter((u) => alive(u) && u.side !== side && !u.machine);
      const nearFoe = (u: Unit) => foes.some((f) => unitHexes(s, f).some((h) => neighbours(u.pos).includes(h)));
      for (const u of s.units) {
        // (One the spell can take: spellTargets says, as castSpell does; at a siege some it can't.)
        if (!alive(u) || u.side !== side || u.machine || nearFoe(u) || !spellTargets(s, side, spell, u.pos).length) continue;
        const a = stats(s, u).abilities;
        if (a.some((x) => x.type === "SHOOTER" || x.type === "FLYING")) continue;
        for (const f of foes) {
          const shooter = stats(s, f).abilities.some((x) => x.type === "SHOOTER");
          const score = Math.min(value(s, u), value(s, f)) * (shooter ? 0.35 : 0.15);
          if (score <= bestScore) continue;
          const dest = neighbours(f.pos).find((h) => canTeleport(s, u, h, mastery(s, side, spell)));
          if (dest !== undefined) [best, bestScore] = [{ type: "cast", unit, spell: spell.id, target: u.pos, dest }, score];
        }
      }
      continue;
    }
    if (def.shape === "sacrifice") {
      // A fallen stack of ours brought back with a living one given up: worth it when what comes
      // back is worth more than what goes.
      for (const dead of s.units) {
        if (alive(dead) || dead.side !== side || dead.summoned || dead.machine || !isLiving(stats(s, dead))) continue;
        for (const victim of s.units) {
          if (!sacrificeable(s, side, victim, dead)) continue;
          const back = Math.min(((s.sides[side].hero?.primary[2] ?? 0) + stats(s, victim).hp + spell.effect[mastery(s, side, spell)]) * victim.count, dead.initialCount * stats(s, dead).hp);
          const score = (back / stats(s, dead).hp) * stats(s, dead).aiValue - value(s, victim);
          if (score > bestScore) [best, bestScore] = [{ type: "cast", unit, spell: spell.id, target: dead.pos, dest: victim.pos }, score];
        }
      }
      continue;
    }
    // Battlefield spells: worth it when enemy foot soldiers still have to walk to us.
    if (def.shape === "field" || def.shape === "place") {
      const walkers = s.units.filter((u) => alive(u) && u.side !== side && !u.machine && !stats(s, u).abilities.some((a) => a.type === "FLYING" || a.type === "SHOOTER"));
      const ourShooters = s.units.filter((u) => alive(u) && u.side === side && stats(s, u).abilities.some((a) => a.type === "SHOOTER")).length;
      const worth = walkers.reduce((a, u) => a + value(s, u), 0);
      if (spell.id === SPELL.EARTHQUAKE) {
        // Besieging with the walls still up and foot soldiers of ours to get through them.
        const up = !!s.siege && side === 0 && (["bottomWall", "belowGate", "overGate", "upperWall"] as const).some((p) => (s.siege!.walls[p] ?? 0) > 0);
        const ours = s.units.filter((u) => alive(u) && u.side === side && !u.machine && !stats(s, u).abilities.some((a) => a.type === "FLYING" || a.type === "SHOOTER"));
        const score = up ? ours.reduce((a, u) => a + value(s, u), 0) * 0.08 : 0;
        if (score > bestScore) [best, bestScore] = [{ type: "cast", unit, spell: spell.id, target: 0 }, score];
        continue;
      }
      if (!walkers.length) continue;
      if (def.shape === "field") {
        // Quicksand slows them into our shooters; Land Mines hurt them on the way.
        const score = worth * (spell.id === SPELL.LAND_MINE ? 0.12 : ourShooters ? 0.1 : 0.04);
        if (score > bestScore) [best, bestScore] = [{ type: "cast", unit, spell: spell.id, target: 0 }, score];
        continue;
      }
      // Fire Wall / Force Field: in front of the nearest walker, between it and us.
      const m = mastery(s, side, spell);
      const dir = side === 0 ? -1 : 1;
      for (const u of walkers) {
        const col = hexCol(u.pos) + dir;
        if (col < 1 || col > 15) continue;
        const hex = u.pos + dir;
        if (!placeHexes(s, side, hex, m).length) continue;
        const score = value(s, u) * (spell.id === SPELL.FIRE_WALL ? 0.15 : ourShooters ? 0.12 : 0.03);
        if (score > bestScore) [best, bestScore] = [{ type: "cast", unit, spell: spell.id, target: hex }, score];
      }
      continue;
    }
    if (def.shape === "summon") {
      const c = s.creatures[SUMMONED[spell.id]];
      const n = c ? summonCount(s, side, spell, c, mastery(s, side, spell)) : 0;
      if (c && n > 0) tried.push({ action: { type: "cast", unit, spell: spell.id, target: 0 }, floor: 0, rough: n * c.aiValue });
      continue;
    }
    // The likeliest targets by a rough worth, then each played out (castWorth).
    const revive = spell.id === SPELL.RESURRECTION || spell.id === SPELL.ANIMATE_DEAD;
    const candidates =
      def.shape === "single" || def.shape === "chain" || def.shape === "all"
        ? [...new Set(s.units.filter((u) => alive(u) || (revive && u.side === side && !u.machine && !u.summoned && !u.sacrificed)).map((u) => u.pos))]
        : [...hexes];
    const rough: [number, number][] = [];
    for (const hex of candidates) {
      const targets = spellTargets(s, side, spell, hex);
      if (!targets.length) continue;
      const score = targets.reduce((a, u) => a + effectWorth(s, side, spell, u), 0);
      if (score > 0) rough.push([score, hex]);
      if (def.shape === "all") break;
    }
    rough.sort((x, y) => y[0] - x[0]);
    for (const [r, hex] of rough.slice(0, fast ? 2 : 4)) {
      // (What the copy can't show (luck and morale, a shield against blows to come, a protection for later spells) a little of the rough worth stands for, in a fight that isn't won already.)
      tried.push({ action: { type: "cast", unit, spell: spell.id, target: hex }, floor: def.damage || trivial ? 0 : r * 0.25, rough: r });
    }
  }
  if (tried.length) {
    const pick = fast && tried.length > 2 ? tried.sort((a, b) => b.rough - a.rough).slice(0, 2) : tried;
    const blows = blowsOf(s);
    const before = standing(s, side, s, blows);
    for (const item of pick) {
      const score = castWorth(s, side, item.action, before, blows) + item.floor;
      if (score > -Infinity) options?.push({ action: item.action, score });
      if (score > bestScore) [best, bestScore] = [item.action, score];
    }
  }
  // (`options`: every cast weighed, for a search to play out (aiSearch.ts searchSpell); the choice itself among them.)
  if (best && options && !options.some((x) => x.action === best)) options.push({ action: best, score: bestScore });
  return best;
}
