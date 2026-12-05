// The visits to the places a hero calls at on the map (visit.ts's table of visits by object kind): the weekly
// producers, shrines and schools, the teleports and whirlpools, markets and services, the Huts of the Magi and the
// obelisks, keys and border guards, graves and quests. Out of visit.ts (2026-11-04).
// Heroes visiting what's on the map: towns, dwellings, mines, banks, shrines, chests, monsters,
// rewards and offers (rules.ts applies the actions that lead here).
import { visitRewardable } from "./rewardable.ts";
import { randInt } from "../rng.ts";
import { mapData, sawEmpty } from "./objects.ts";
import { type Quest, activeQuest, questComponents, questDone, questRewardComponents, questExpired, questPay, questRef, questReward, questStepDone, questText, seerName } from "./quests.ts";
import { hasBonus } from "./artifacts.ts";
import { type AdvObject, type AdventureState, type ArmySlot, type Component, type Hero, Obj, RESOURCE_NAMES } from "./types.ts";
import { type World, exitPassable, heroSight, reveal, revealFrom, teleportExits, visitTile } from "./world.ts";
export { exitPassable };
import { attackHero, gainExperience, gainSkill } from "./combat.ts";
import { offerCreatures } from "./offer.ts";
import { type AdventureEvent, PRIMARY_NAMES, PRIMARY_SHRINES, SHRINE_NAMES, friendly, week } from "./rules.ts";
import { blackMarketStock, universityOffer } from "./trades.ts";
import { runScript, scriptedQuest } from "./scripts.ts";
import { lineText } from "../gameLines.ts";

import { type Visit, portalTurn, rewardCtx, stepOnto, trainAt, training } from "./visit.ts";

/** 55, 112, 109: Mystical Garden: 5 gems or 500 gold, weekly Windmill: 3-6 of a rare resource, weekly */
export function visitWeekly({ s, h, o, p }: Visit): AdventureEvent[] {
  // Water Wheel: 500 gold in the first week, then 1000, weekly
  const name = o.type === 55 ? "Mystical Garden" : o.type === 112 ? "Windmill" : "Water Wheel";
  // The original's lines: [given, nothing this week].
  const [given, empty] = o.type === 55 ? [92, 93] : o.type === 112 ? [170, 169] : [164, 165];
  if (o.visitedWeek === week(s)) {
    sawEmpty(o, h.owner);
    return [{ e: "visit", hero: h.id, object: o.id, message: lineText({ file: "advevent", id: empty }), text: { file: "advevent", id: empty } }];
  }
  o.visitedWeek = week(s);
  o.weekVisitor = h.owner;
  o.weekSeen = undefined;
  let res = 6;
  let amount = s.day > 7 ? 1000 : 500;
  if (o.type === 55) [res, amount] = randInt(s, 0, 1) ? [5, 5] : [6, 500];
  if (o.type === 112) [res, amount] = [[1, 2, 3, 4, 5][randInt(s, 0, 4)], randInt(s, 3, 6)];
  p.resources[res] += amount;
  s.log.push(`${h.name} visits the ${name}: ${amount} ${RESOURCE_NAMES[res]}.`);
  return [
    { e: "pickup", hero: h.id, object: o.id, resource: res, amount },
    { e: "visit", hero: h.id, object: o.id, message: lineText({ file: "advevent", id: given }), text: { file: "advevent", id: given }, components: [{ kind: "resource", id: res, amount }] },
  ];
}

/** 32, 51, 23, 61 */
export function visitPrimaryShrine({ s, h, o }: Visit): AdventureEvent[] {
  const [skill, n] = PRIMARY_SHRINES[o.type];
  const name = SHRINE_NAMES[o.type];
  // The original's lines: Garden of Revelation, Mercenary Camp, Marletto Tower, Star Axis.
  const [given, seen] = ({ 32: [59, 60], 51: [80, 81], 23: [39, 40], 61: [100, 101] } as Record<number, [number, number]>)[o.type];
  if (o.visitors?.includes(h.id)) return [{ e: "visit", hero: h.id, object: o.id, message: lineText({ file: "advevent", id: seen }), text: { file: "advevent", id: seen } }];
  (o.visitors ??= []).push(h.id);
  h.primary[skill] += n;
  s.log.push(`${h.name} visits the ${name}: +${n} ${PRIMARY_NAMES[skill]}.`);
  return [{ e: "visit", hero: h.id, object: o.id, message: lineText({ file: "advevent", id: given }), text: { file: "advevent", id: given }, components: [{ kind: "primary", id: skill, amount: n }] }];
}

/** 100 */
export function visitLearningStone({ s, w, h, o }: Visit): AdventureEvent[] {
  // Learning Stone: +1000 experience once per hero
  if (o.visitors?.includes(h.id)) return [{ e: "visit", hero: h.id, object: o.id, message: lineText({ file: "advevent", id: 144 }), text: { file: "advevent", id: 144 } }];
  (o.visitors ??= []).push(h.id);
  const before = h.experience;
  const notes = gainExperience(s, w, h, 1000);
  return [{ e: "visit", hero: h.id, object: o.id, message: [`Learning Stone: ${h.name} gains 1000 experience.`, ...notes].join(" "), text: { file: "advevent", id: 143 }, components: [{ kind: "experience", amount: h.experience - before }] }];
}

/** 4, 47, 107 */
export function visitTraining({ s, h, o, p }: Visit): AdventureEvent[] {
  // Arena: +2 Attack or Defense, free. Schools of Magic / War: 1000 gold for +1 Power/Knowledge or Attack/Defense.
  // The hero takes the weaker of the two skills (choosing comes with the original dialog).
  const { skills: [a, b], cost } = training(o);
  // The original's lines (ADVEVENT): the offer, already trained here, no gold for the fee.
  const [offerLine, doneLine, poorLine] = o.type === 4 ? [0, 1, 1] : o.type === 47 ? [71, 72, 73] : [158, 159, 160];
  if (o.visitors?.includes(h.id)) return [{ e: "visit", hero: h.id, object: o.id, message: lineText({ file: "advevent", id: doneLine }), text: { file: "advevent", id: doneLine } }];
  if (p.resources[6] < cost) return [{ e: "visit", hero: h.id, object: o.id, message: lineText({ file: "advevent", id: poorLine }), text: { file: "advevent", id: poorLine } }];
  // A human picks with the original two-icon dialog; the AI takes the weaker skill.
  if (s.players[h.owner]?.controller === "human") {
    h.offer = { object: o.id, kind: "primary", cost };
    return [{ e: "offer", hero: h.id, object: o.id, kind: "primary", cost, text: lineText({ file: "advevent", id: offerLine }), textRef: { file: "advevent", id: offerLine }, options: [a, b] }];
  }
  return trainAt(s, h, o, h.primary[b] < h.primary[a] ? b : a);
}

/**
 * The hero carried by a teleport (monolith, gate, whirlpool) to `to`: an enemy hero standing there is attacked from
 * the entrance, one's own met there (a gate); else the hero arrives. A player's note 2026-11-18 11:48 (Gem's campaign
 * #2): a portal whose exit an enemy held couldn't be entered, "it should start a fight". The 11-15 fix covered a
 * monster's zone only (no fight on arriving there: VCMI moves teleports with IGNORE_GUARDS).
 */
function carryThrough(s: AdventureState, w: World, h: Hero, o: AdvObject, to: number): AdventureEvent[] | null {
  const other = w.heroAt[to] ? s.heroes[w.heroAt[to] - 1] : undefined;
  if (other && !other.removed) {
    if (friendly(s, other.owner, h.owner)) return [{ e: "meet", hero: h.id, other: other.id }];
    return attackHero(s, w, h, other);
  }
  return null;
}

/** SUBTERRANEAN_GATE, MONOLITH_ONE_WAY_ENTRANCE, MONOLITH_TWO_WAY */
export function visitTeleport({ s, w, h, o }: Visit): AdventureEvent[] {
  const exits = teleportExits(s, o);
  if (!exits.length) return [{ e: "visit", hero: h.id, object: o.id, message: lineText({ file: "advevent", id: 70 }), text: { file: "advevent", id: 70 } }];
  // Only the exits the hero may be carried to (VCMI's getAllowedExits); none: nothing happens (CGMonolith says nothing).
  const open = exits.filter((x) => exitPassable(s, w, h, o, visitTile(w, x)));
  if (!open.length) return [];
  const turn = portalTurn(s, w, h.owner, o, open);
  const dest = turn ? turn.exit : open[randInt(s, 0, open.length - 1)];
  const to = visitTile(w, dest);
  if (turn) (s.players[h.owner].portalLast ??= {})[turn.key] = turn.at;
  const met = carryThrough(s, w, h, o, to);
  if (met) return met;
  [h.x, h.y, h.z] = [to % w.size, Math.floor(to / w.size) % w.size, Math.floor(to / (w.size * w.size))];
  reveal(s, w, h.owner, h.x, h.y, h.z, heroSight(h));
  w.refresh(s);
  return [{ e: "teleport", hero: h.id, object: o.id, to }];
}

/** MONOLITH_ONE_WAY_EXIT */
export function visitTeleportExit({ h, o }: Visit): AdventureEvent[] {
  return [{ e: "visit", hero: h.id, object: o.id, message: lineText({ file: "advevent", id: 70 }), text: { file: "advevent", id: 70 } }];
}

/** Obj.WHIRLPOOL */
export function visitWhirlpool({ s, w, h, o }: Visit): AdventureEvent[] {
  // Another whirlpool at random (heroes.thelazy.net Whirlpool); the sea takes half, rounded up,
  // of the stack with the least fight value, unless that's the army's one creature (not with a
  // Sea Captain's Hat). The map's only whirlpool takes its toll and leads nowhere.
  // Only a boat sails into one: a hero on foot (Water Walk, Dimension Door) isn't carried off.
  if (h.boat === undefined) return [];
  const all = s.objects.filter((x) => !x.removed && x.type === Obj.WHIRLPOOL && x !== o);
  const exits = all.filter((x) => exitPassable(s, w, h, o, visitTile(w, x)));
  // (Every other whirlpool closed by a hero: nothing happens.)
  if (all.length && !exits.length) return [];
  const dest = exits.length ? exits[randInt(s, 0, exits.length - 1)] : undefined;
  const to = dest ? visitTile(w, dest) : -1;
  let message = "Your boat is caught in a whirlpool!";
  let lostStack: Component | undefined;
  const slots = h.army.map((a, i) => ({ a: a!, i })).filter((x) => x.a);
  if (!hasBonus(h, "WHIRLPOOL_PROTECTION") && (slots.length > 1 || slots[0]?.a.count > 1)) {
    const power = (a: ArmySlot) => a.count * (w.creatures[a.creature]?.fightValue ?? 1);
    const weakest = slots.reduce((x, y) => (power(y.a) < power(x.a) ? y : x));
    const lost = Math.ceil(weakest.a.count / 2);
    weakest.a.count -= lost;
    if (!weakest.a.count) h.army[weakest.i] = null;
    message += ` ${lost} ${w.creatures[weakest.a.creature]?.plural ?? "creatures"} are lost.`;
    lostStack = { kind: "creature", id: weakest.a.creature, amount: lost };
  }
  // (Nothing lost, nothing said: VCMI's CGWhirlpool shows ADVEVENT 168 only with the loss.)
  const said: AdventureEvent[] = lostStack ? [{ e: "visit", hero: h.id, object: o.id, message, text: { file: "advevent" as const, id: 168 }, components: [lostStack] }] : [];
  if (!dest) return said;
  const met = carryThrough(s, w, h, o, to);
  if (met) return [...said, ...met];
  [h.x, h.y, h.z] = [to % w.size, Math.floor(to / w.size) % w.size, Math.floor(to / (w.size * w.size))];
  [s.objects[h.boat].x, s.objects[h.boat].y, s.objects[h.boat].z] = [h.x, h.y, h.z];
  reveal(s, w, h.owner, h.x, h.y, h.z, heroSight(h));
  w.refresh(s);
  return [{ e: "teleport", hero: h.id, object: o.id, to }, ...said];
}

/** 42 */
export function visitLighthouse({ s, w, h, o }: Visit): AdventureEvent[] {
  // Lighthouse: the owner's ships sail 500 further each day.
  // (One's own: nothing to say, as VCMI's CGLighthouse.)
  if (o.owner === h.owner) return [];
  o.owner = h.owner;
  w.refresh(s);
  revealFrom(s, w, o);
  s.log.push(`${h.name} flags a lighthouse.`);
  return [{ e: "flag", object: o.id, owner: h.owner }, { e: "visit", hero: h.id, object: o.id, message: lineText({ file: "advevent", id: 69 }), text: { file: "advevent", id: 69 } }];
}

/** 99, 221 */
export function visitMarket({ h, o }: Visit): AdventureEvent[] {
  return [{ e: "market", hero: h.id, object: o.id }];
}

/** 104 */
export function visitUniversity({ s, h, o }: Visit): AdventureEvent[] {
  universityOffer(s, o);
  return [{ e: "market", hero: h.id, object: o.id }];
}

/** 106, 35, 213, 2, 95, 97: Den of Thieves: the full Thieves' Guild report. */
export function visitService({ h, o }: Visit): AdventureEvent[] {
  return [{ e: "market", hero: h.id, object: o.id }];
}

/** 7 */
export function visitBlackMarket({ s, w, h, o }: Visit): AdventureEvent[] {
  blackMarketStock(s, w, o);
  return [{ e: "market", hero: h.id, object: o.id }];
}

/** 37 */
export function visitHutOfMagi({ s, w, h, o }: Visit): AdventureEvent[] {
  // Hut of the Magi: a look through every Eye of the Magi.
  for (const eye of s.objects) if (eye.type === 27 && !eye.removed) reveal(s, w, h.owner, eye.x, eye.y, eye.z, 5);
  if (!o.visitors?.includes(h.id)) (o.visitors ??= []).push(h.id);
  return [{ e: "visit", hero: h.id, object: o.id, message: lineText({ file: "advevent", id: 61 }), text: { file: "advevent", id: 61 } }];
}

/** 57 */
export function visitObelisk({ h, o, p }: Visit): AdventureEvent[] {
  // Obelisk: another piece of the puzzle map.
  const seen = (p.obelisks ??= []);
  if (seen.includes(o.id)) return [{ e: "visit", hero: h.id, object: o.id, message: lineText({ file: "advevent", id: 97 }), text: { file: "advevent", id: 97 } }];
  seen.push(o.id);
  return [{ e: "obelisk", hero: h.id, object: o.id }];
}

/** 10 */
export function visitKeymaster({ s, h, o, p }: Visit): AdventureEvent[] {
  // Keymaster's Tent: the key of its colour.
  const keys = (p.keys ??= []);
  const had = keys.includes(o.subid);
  if (!had) keys.push(o.subid);
  return [{ e: "visit", hero: h.id, object: o.id, message: lineText({ file: "advevent", id: had ? 20 : 19 }), text: { file: "advevent", id: had ? 20 : 19 } }];
}

/** 9 */
export function visitBorderGuard({ s, w, h, o, p }: Visit): AdventureEvent[] {
  // Border Guard: leaves for good once you have the key.
  if (!p.keys?.includes(o.subid)) return [{ e: "visit", hero: h.id, object: o.id, message: lineText({ file: "advevent", id: 18 }), text: { file: "advevent", id: 18 } }];
  // With the key, a player is asked first (ADVEVENT 17).
  if (s.players[h.owner]?.controller === "human" && h.offer?.kind !== "quest") {
    h.offer = { object: o.id, kind: "quest", cost: 0 };
    return [{ e: "offer", hero: h.id, object: o.id, kind: "quest", cost: 0, text: lineText({ file: "advevent", id: 17 }), textRef: { file: "advevent", id: 17 } }];
  }
  h.offer = undefined;
  o.removed = true;
  w.refresh(s);
  s.log.push(`The border guard lets ${h.name} pass.`);
  return [];
}

/** 212 */
export function visitGrave({ s, w, h, o, p }: Visit): AdventureEvent[] {
  // HotA's Grave (subid 1001): dug up like any configurable object.
  if (o.subid === 1001) return visitRewardable(s, w, rewardCtx(s, w), h, o) ?? [];
  // Border Gate (a key) or HotA Quest Gate (subid 1000): step through when allowed.
  const data = mapData(w, o);
  // HotA 1.8: a gate whose quest is a script's opens when the script says so.
  if (o.subid === 1000 && !o.data?.opened && scriptedQuest(w, o)) return runScript(s, w, "quest", scriptedQuest(w, o)!.script.id, h.owner, { hero: h, object: o });
  const ok = o.subid === 1000 ? !!o.data?.opened || questDone(s, w, h, data as unknown as Quest) && !questExpired(s, data as unknown as Quest) : !!p.keys?.includes(o.subid);
  if (!ok && o.subid === 1000) {
    const q = data as unknown as Quest;
    return [{ e: "visit", hero: h.id, object: o.id, message: q.firstVisit || questText(w, q), ...(q.firstVisit ? {} : { text: questRef(s, w, o, q, 0) }) }];
  }
  if (!ok) return [{ e: "visit", hero: h.id, object: o.id, message: lineText({ file: "advevent", id: 18 }), text: { file: "advevent", id: 18 } }];
  return stepOnto(s, w, h, o);
}

/** 50 */
export function visitMarketOfTime(): AdventureEvent[] {
  // The Market of Time: in the original it does nothing at all (heroes.thelazy.net: "functionally useless").
  return [];
}

/** 83, 215 */
export function visitQuest({ s, w, h, o }: Visit): AdventureEvent[] {
  // Seer's Hut / Quest Guard.
  const q = activeQuest(w, o, s, h);
  // Done, a hut without a quest, or its time run out: deserted (the original's "this should be the home of %s").
  if (o.data?.done || !q.mission || (o.type === 83 && questExpired(s, q)))
    return [{ e: "visit", hero: h.id, object: o.id, message: lineText({ file: "seerhut", id: 1, col: 1 + (o.id % 3), args: [seerName(o)] }), text: { file: "seerhut", id: 1, col: 1 + (o.id % 3), args: [seerName(o)] } }];
  // The player has been told the quest: it's in their quest log from now on (also when it's
  // done on the spot, so the log lists it, done, once it's handed in).
  const first = !o.visitors?.includes(h.owner);
  if (first) (o.visitors ??= []).push(h.owner);
  // HotA 1.8: a quest of the map's scripts, which say what's asked, given and when it's done.
  const scripted = scriptedQuest(w, o, s, h);
  if (scripted) return runScript(s, w, "quest", scripted.script.id, h.owner, { hero: h, object: o });
  // (A guard past its time stays: it says what it asked, and never lets anyone by.)
  if (!questDone(s, w, h, q) || questExpired(s, q)) {
    const custom = first ? q.firstVisit : q.nextVisit;
    return [{ e: "visit", hero: h.id, object: o.id, message: custom || questText(w, q), ...(custom ? {} : { text: questRef(s, w, o, q, first ? 0 : 1) }), components: questComponents(q) }];
  }
  // Done: a player is asked first ("... Do you accept?").
  if (s.players[h.owner]?.controller === "human" && h.offer?.kind !== "quest") {
    h.offer = { object: o.id, kind: "quest", cost: 0 };
    // (A Seer's Hut shows what it gives, as the original's question does: it was what it takes, so a big reward came
    // without a word of it: the owner, 2026-10-29, five levels at once. A Quest Guard or Gate gives only the way on.)
    return [{ e: "offer", hero: h.id, object: o.id, kind: "quest", cost: 0, text: q.completed || "Do you accept?", ...(q.completed ? {} : { textRef: questRef(s, w, o, q, 2) }), components: o.type === 83 ? questRewardComponents(q) : questComponents(q) }];
  }
  h.offer = undefined;
  questPay(s, h, q);
  if (o.type === 215) {
    o.removed = true;
    w.refresh(s);
    // (The question said it all: the guard just steps aside.)
    return [];
  }
  questStepDone(w, o, q);
  // (The question showed the reward: it's given without another window, as in the original.)
  questReward(s, w, h, q, (xp) => gainExperience(s, w, h, xp), (c, n) => offerCreatures(s, w, h, c, n), (id, level) => gainSkill(s, w, h, id, level));
  return [];
}
