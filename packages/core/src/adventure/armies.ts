// Armies and artifacts changing hands: the garrison windows (towns and map garrisons), the exchange
// window between two heroes and its "move all", and creatures waiting to join.

import { Refusal } from "../refusal.ts";
import { COMBOS, SLOT, SLOT_COUNT, SPELL_SCROLL, initEquipment, moveArtifact, releaseCombo, scrollSpell } from "./artifacts.ts";
import { mapData, mapGarrisonArmy } from "./objects.ts";
import type { AdventureAction, AdventureEvent, ArmyRef } from "./rules.ts";
import { ALLYS_TOWN, allied, friendly } from "./teams.ts";
import { garrisonHero, visitingHero } from "./town.ts";
import { type AdventureState, type AdvObject, type ArmySlot, type Hero, Obj } from "./types.ts";
import { type World, tileSpan } from "./world.ts";

/** What a player is told who reaches for an ally's troops or artifacts. */
export const ALLY_GIVES_ONLY = "You can give troops and artifacts to an ally, but not take them.";

/** What a player is told who gives orders to an ally's hero (its screen opened from the exchange, a town's rows). */
export const ALLYS_HERO = "This is your ally's hero.";

/**
 * Whether `player` may move something from an army (or a hero's artifacts) of `from`'s to one of `to`'s, the one rule
 * for every window where allies' things lie side by side (two heroes meeting, an ally's town with a guest in its
 * gate): one's own to one's own freely; one's own to an ally's as a gift, so never a swap, which would take
 * something back (heroes.thelazy.net Allies: "A hero may give troops and artifacts to an ally he meets but cannot
 * take them", "drop off troops into the garrison but can not take them back"); an ally's are never moved, not even
 * rearranged. Refuses otherwise.
 */
export function gives(s: AdventureState, player: number, from: number, to: number, swaps: boolean) {
  if (from === player && to === player) return;
  if (from !== player || !friendly(s, to, player) || swaps) throw new Refusal(ALLY_GIVES_ONLY);
}

/**
 * The town's owner's own hero in the gate. An ally's hero standing there is a guest (heroes.thelazy.net Allies: it
 * learns the guild's spells, may buy a spellbook, upgrade its own troops and leave troops in the garrison, no more):
 * nothing the owner does in the town reaches it: no change of places with the garrison's hero, no recruits or
 * garrison troops into its army, nothing bought for it.
 */
export function ownVisitor(s: AdventureState, w: World, o: AdvObject): Hero | undefined {
  const h = visitingHero(s, w, o);
  return h && h.owner === o.owner ? h : undefined;
}

/**
 * Why the rules would refuse this action because of whose things it touches (an ally's troops or artifacts taken, the
 * owner's business in an ally's town), for the interface to say instead of sending it; undefined when that isn't it.
 */
export function allyRefusal(s: AdventureState, w: World, action: AdventureAction, player: number): string | undefined {
  const differ = (a?: ArmySlot | null, b?: ArmySlot | null) => !!a && !!b && a.creature !== b.creature;
  try {
    if (action.type === "transfer" || action.type === "exchangeAll") {
      const pair = action.heroes.map((id) => s.heroes[id]);
      if (pair.some((h) => !h) || pair.every((h) => h.owner === player) || !pair.every((h) => friendly(s, h.owner, player))) return undefined;
      if (action.type === "exchangeAll") gives(s, player, pair[action.from === "swap" ? 0 : action.from].owner, pair[action.from === "swap" ? 1 : 1 - action.from].owner, action.from === "swap");
      else {
        const [src, dst] = [pair[action.from.who], pair[action.to.who]];
        const swaps = action.kind === "army" ? differ(src.army[action.from.slot ?? -1], dst.army[action.to.slot ?? -1]) : src !== dst && action.to.slot !== undefined && (dst.equipped?.[action.to.slot] ?? -1) >= 0;
        gives(s, player, src.owner, dst.owner, swaps);
      }
      return undefined;
    }
    const theirs = "hero" in action && typeof action.hero === "number" ? s.heroes[action.hero] : undefined;
    if (theirs && allied(s, theirs.owner, player)) return ALLYS_HERO;
    const o = "town" in action && typeof action.town === "number" ? s.objects[action.town] : undefined;
    if (!o || o.owner < 0 || !allied(s, o.owner, player)) return undefined;
    const hero = visitingHero(s, w, o);
    if (action.type === "moveStack") {
      if (hero?.owner !== player) return ALLYS_TOWN;
      const row = (r: ArmyRef) => (r.who === "garrison" ? (o.town ? upperOf(s, o) : mapGarrisonArmy(w, o)) : hero.army);
      gives(s, player, action.from.who === "garrison" ? o.owner : player, action.to.who === "garrison" ? o.owner : player, differ(row(action.from)[action.from.slot], row(action.to)[action.to.slot]));
      return undefined;
    }
    if (!o.town) return undefined;
    if (action.type === "upgradeInTown" && action.who === "hero" && hero?.owner === player) return undefined;
    // (Hired in an ally's tavern as in one's own, rules.ts cannotHire: only the gate must be free.)
    if (action.type === "hireHero") return hero ? "A hero is standing in the town gate." : undefined;
    return action.type === "castleGate" || action.type === "townGate" || action.type === "castSpell" ? undefined : ALLYS_TOWN;
  } catch (e) {
    if (e instanceof Refusal) return e.message;
    throw e;
  }
}
const upperOf = (s: AdventureState, o: AdvObject) => garrisonHero(s, o)?.army ?? o.town!.garrison;

/** The garrison window of a town (or a map garrison): a stack moved, split, merged or swapped between the garrison and the visiting hero. */
export function moveStack(s: AdventureState, w: World, player: number, action: Extract<AdventureAction, { type: "moveStack" }>): AdventureEvent[] {
  const o = s.objects[action.town];
  if (o && (o.type === Obj.GARRISON || o.type === Obj.GARRISON2 || o.type === Obj.MINE || o.type === 220)) return moveMapGarrison(s, w, player, o, action);
  const hero = o?.town ? visitingHero(s, w, o) : undefined;
  // (The town's owner, or an ally whose hero is the guest in its gate.)
  if (!o?.town || (o.owner !== player && !(hero?.owner === player && o.owner >= 0 && friendly(s, o.owner, player)))) throw new Refusal("not your town");
  const above = garrisonHero(s, o);
  const ownerOf = (r: ArmyRef) => (r.who === "garrison" ? o.owner : (hero?.owner ?? o.owner));
  // Work on copies; commit only a valid result (the upper row is the garrison hero's army, if any).
  const garrison = [...(above ? above.army : o.town.garrison)];
  const heroArmy = hero ? [...hero.army] : undefined;
  const armyOf = (r: ArmyRef) => (r.who === "garrison" ? garrison : heroArmy);
  const a = armyOf(action.from);
  const b = armyOf(action.to);
  if (!a || !b) throw new Refusal("no hero in town");
  if (!moveStackBetween(a, action.from.slot, b, action.to.slot, action.count, (swaps) => gives(s, player, ownerOf(action.from), ownerOf(action.to), swaps))) return [];
  // A hero can't walk out with no army (nor stay in the garrison without one).
  if (heroArmy && heroArmy.every((x) => !x)) throw new Refusal("a hero needs at least one stack");
  if (above && garrison.every((x) => !x)) throw new Refusal("a hero needs at least one stack");
  if (above) above.army = garrison;
  else o.town.garrison = garrison;
  if (hero && heroArmy) hero.army = heroArmy;
  return [];
}

/** HotA's "move all" between two heroes side by side: every stack (the weakest keeps one creature) or every artifact, one way or swapped. */
export function exchangeAll(s: AdventureState, w: World, player: number, action: Extract<AdventureAction, { type: "exchangeAll" }>): AdventureEvent[] {
  if (!Array.isArray(action.heroes)) throw new Refusal("not your heroes");
  const pair = action.heroes.map((id) => s.heroes[id]);
  const [a, b] = pair;
  if (!a || !b || a === b || a.removed || b.removed || !pair.some((h) => h.owner === player) || !pair.every((h) => friendly(s, h.owner, player))) throw new Refusal("not your heroes");
  if (a.z !== b.z || tileSpan(a, b) > 1) throw new Refusal("the heroes must be side by side");
  // (With an ally's hero: everything of ours to them, never theirs to us nor a swap.)
  if (action.from === "swap") gives(s, player, a.owner, b.owner, a.owner !== b.owner);
  else gives(s, player, pair[action.from].owner, pair[1 - action.from].owner, false);
  if (action.kind === "army") {
    if (action.from === "swap") [a.army, b.army] = [b.army, a.army];
    else {
      const src = pair[action.from];
      const dst = pair[1 - action.from];
      const from = [...src.army];
      const to = [...dst.army];
      // The weakest stack keeps one creature behind, so the hero isn't left without an army.
      const strength = (x: { creature: number }) => w.creatures[x.creature]?.aiValue ?? 0;
      const filled = from.map((x, i) => (x ? i : -1)).filter((i) => i >= 0);
      const keep = filled.sort((i, j) => strength(from[i]!) - strength(from[j]!) || from[i]!.count - from[j]!.count)[0];
      for (let i = 0; i < 7; i++) {
        const st = from[i];
        if (!st) continue;
        const n = i === keep ? st.count - 1 : st.count;
        if (n <= 0) continue;
        const same = to.findIndex((x) => x?.creature === st.creature);
        const slot = same >= 0 ? same : to.findIndex((x) => !x);
        if (slot < 0) continue;
        to[slot] = { creature: st.creature, count: (to[slot]?.count ?? 0) + n };
        from[i] = n === st.count ? null : { creature: st.creature, count: st.count - n };
      }
      src.army = from;
      dst.army = to;
    }
  } else if (action.from === "swap") {
    initEquipment(a);
    initEquipment(b);
    // Everything worn (the spellbooks and catapults stay) and the backpacks change hands, combinations with their locks.
    for (let slot = 0; slot < SLOT_COUNT; slot++) {
      if (slot === SLOT.SPELLBOOK || slot === SLOT.MACH4) continue;
      [a.equipped![slot], b.equipped![slot]] = [b.equipped![slot], a.equipped![slot]];
    }
    [a.combos, b.combos] = [b.combos, a.combos];
    [a.backpack, b.backpack] = [b.backpack ?? [], a.backpack ?? []];
    // (The scrolls' spells with them: everything that can be a scroll changed hands, in the same order.)
    [a.scrolls, b.scrolls] = [b.scrolls, a.scrolls];
  } else {
    initEquipment(a);
    initEquipment(b);
    const src = pair[action.from];
    const dst = pair[1 - action.from];
    // The scrolls' spells go along: those worn where the same slot is free stay worn, the rest follow the backpack.
    const mine = { worn: new Map<number, number | undefined>(), bag: [] as (number | undefined)[] };
    const theirs = { worn: new Map<number, number | undefined>(), bag: [] as (number | undefined)[] };
    dst.equipped!.forEach((x, slot) => x === SPELL_SCROLL && mine.worn.set(slot, scrollSpell(dst, { slot })));
    (dst.backpack ?? []).forEach((x, backpack) => x === SPELL_SCROLL && mine.bag.push(scrollSpell(dst, { backpack })));
    src.equipped!.forEach((x, slot) => {
      if (x !== SPELL_SCROLL) return;
      if (dst.equipped![slot] === -1) theirs.worn.set(slot, scrollSpell(src, { slot }));
      else theirs.bag.push(scrollSpell(src, { slot }));
    });
    (src.backpack ?? []).forEach((x, backpack) => x === SPELL_SCROLL && theirs.bag.push(scrollSpell(src, { backpack })));
    const worn = [...mine.worn, ...theirs.worn].sort((x, y) => x[0] - y[0]).map((x) => x[1]);
    dst.scrolls = [...worn, ...mine.bag, ...theirs.bag].filter((x): x is number => x !== undefined);
    src.scrolls = [];
    for (let slot = 0; slot < SLOT_COUNT; slot++) {
      const art = src.equipped![slot];
      if (slot === SLOT.SPELLBOOK || slot === SLOT.MACH4 || art === undefined || art < 0) continue;
      if (COMBOS[art]) releaseCombo(src, slot);
      src.equipped![slot] = -1;
      // Worn in the same place when it's free (combinations go to the backpack).
      if (!COMBOS[art] && dst.equipped![slot] === -1) dst.equipped![slot] = art;
      else (dst.backpack ??= []).push(art);
    }
    (dst.backpack ??= []).push(...(src.backpack ?? []));
    src.backpack = [];
  }
  return [];
}

/** The exchange window (or a hero's own screen): one stack or artifact between two heroes side by side. */
export function transfer(s: AdventureState, w: World, player: number, action: Extract<AdventureAction, { type: "transfer" }>): AdventureEvent[] {
  if (!Array.isArray(action.heroes)) throw new Refusal("not your heroes");
  const pair = action.heroes.map((id) => s.heroes[id]);
  const [a, b] = pair;
  if (!a || !b || a.removed || b.removed || !pair.some((h) => h.owner === player) || !pair.every((h) => friendly(s, h.owner, player))) throw new Refusal("not your heroes");
  if (a.z !== b.z || tileSpan(a, b) > 1) throw new Refusal("the heroes must be side by side");
  // The same hero twice: rearranging its own army (hero screen).
  const same = a === b;
  const src = pair[action.from.who];
  const dst = pair[action.to.who];
  if (action.kind === "army") {
    const armies = same ? [[...a.army]] : [[...a.army], [...b.army]];
    const from = armies[same ? 0 : action.from.who];
    const to = armies[same ? 0 : action.to.who];
    if (!moveStackBetween(from, action.from.slot ?? -1, to, action.to.slot ?? -1, action.count, (swaps) => gives(s, player, src.owner, dst.owner, swaps))) return [];
    if (armies.some((army) => army.every((x) => !x))) throw new Refusal("a hero needs at least one stack");
    if (same) a.army = armies[0];
    else [a.army, b.army] = armies;
    return [];
  }
  // Artifacts: between worn slots and backpacks of either hero.
  // (Onto a slot where the other hero wears something, the two change places: with an ally that would take theirs.)
  const worn = action.to.slot !== undefined ? (dst.equipped?.[action.to.slot] ?? -1) : -1;
  gives(s, player, src.owner, dst.owner, src !== dst && worn >= 0);
  moveArtifact(w.data.artifacts, src, action.from, dst, action.to);
  return [];
}

/** Creatures that offered to join but found no room: moved between them and the hero's army. */
export function moveJoiners(s: AdventureState, w: World, player: number, action: Extract<AdventureAction, { type: "moveJoiners" }>): AdventureEvent[] {
  const h = s.heroes[action.hero];
  if (h?.owner !== player || !h.joiners) throw new Refusal("no creatures waiting to join");
  const armies = { joiners: [...h.joiners], hero: [...h.army] };
  const a = armies[action.from.who];
  const b = armies[action.to.who];
  if (!a || !b) throw new Refusal("nothing to move");
  if (!moveStackBetween(a, action.from.slot, b, action.to.slot, action.count)) return [];
  if (armies.hero.every((x) => !x)) throw new Refusal("a hero needs at least one stack");
  h.joiners = armies.joiners;
  h.army = armies.hero;
  return [];
}

/** A map garrison whose troops the map made unremovable: they take troops but give none back. */
export function garrisonKeepsTroops(w: World, o: AdvObject): boolean {
  return mapData(w, o).removable === false;
}

/**
 * The garrison window of a map garrison: stacks between it and the hero standing in it. A garrison
 * whose troops the map made unremovable takes troops but gives none back.
 */
function moveMapGarrison(s: AdventureState, w: World, player: number, o: AdvObject, action: { from: ArmyRef; to: ArmyRef; count?: number }): AdventureEvent[] {
  const hero = visitingHero(s, w, o);
  // (The garrison's owner with a hero of theirs in it, or an ally whose hero stands there: that one only gives.)
  if (o.owner !== player && !(hero?.owner === player && o.owner >= 0 && friendly(s, o.owner, player))) throw new Refusal("not your garrison");
  if (hero && hero.owner !== player) throw new Refusal("not your hero");
  if (!hero) throw new Refusal("no hero in the garrison");
  const ownerOf = (r: ArmyRef) => (r.who === "garrison" ? o.owner : player);
  const garrison = [...mapGarrisonArmy(w, o)];
  const heroArmy = [...hero.army];
  const a = action.from.who === "garrison" ? garrison : heroArmy;
  const b = action.to.who === "garrison" ? garrison : heroArmy;
  const stays = garrisonKeepsTroops(w, o);
  const moved = moveStackBetween(a, action.from.slot, b, action.to.slot, action.count, (swaps) => {
    gives(s, player, ownerOf(action.from), ownerOf(action.to), swaps);
    if (stays && a !== b && (a === garrison || swaps)) throw new Refusal("These troops can't leave the garrison.");
  });
  if (!moved) return [];
  if (heroArmy.every((x) => !x)) throw new Refusal("a hero needs at least one stack");
  o.army = garrison;
  hero.army = heroArmy;
  return [];
}

/**
 * Moves `count` creatures (the whole stack when undefined) from slot `from` of army `a` to slot `to` of
 * army `b` (the same army or another; callers pass copies and keep them once all is valid): onto an
 * empty slot or the same creature they join, onto another creature the two stacks swap (whole stacks
 * only). `check` may refuse (told whether it's a swap) before anything changes. False: the same slot,
 * nothing to do.
 */
function moveStackBetween(a: (ArmySlot | null)[], from: number, b: (ArmySlot | null)[], to: number, count?: number, check?: (swaps: boolean) => void): boolean {
  const stack = a[from];
  if (!stack || to < 0 || to > 6) throw new Refusal("nothing to move");
  if (a === b && from === to) return false;
  const there = b[to];
  const n = count ?? stack.count;
  if (!Number.isInteger(n) || n <= 0 || n > stack.count) throw new Refusal("bad count");
  const swaps = !!there && there.creature !== stack.creature;
  if (swaps && count !== undefined) throw new Refusal("can only split into an empty slot or the same creature");
  check?.(swaps);
  if (swaps) [a[from], b[to]] = [there, stack];
  else {
    b[to] = { creature: stack.creature, count: (there?.count ?? 0) + n };
    a[from] = n === stack.count ? null : { creature: stack.creature, count: stack.count - n };
  }
  return true;
}

