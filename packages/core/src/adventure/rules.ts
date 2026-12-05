import { spellAllowed } from "./bans.ts";
import { ruleOn } from "./gameRules.ts";
import type { MapEvent } from "@heroes/formats";
import { skillFactor, specialtyIncome } from "../specialty.ts";
import { coverOfDarkness, weeklyTownSpecials } from "./townSpecials.ts";
import { SPECIAL, hasSpecial } from "./buildings.ts";
import { weekIndex } from "../calendar.ts";
import { RESOURCES, isRecruitable } from "../creatures.ts";

import { TOWNS } from "../townData.ts";
import { randInt } from "../rng.ts";
import { PLAYER_NAMES, customizeHero, makeHero, newTavernWeek, startingKit, tavernArmy, tavernHired, tavernOffer } from "./heroFactory.ts";
import { BANKS } from "../bankData.ts";
import { checkGameEnd } from "./conditions.ts";
import { mapData } from "./objects.ts";
import { bonus, giveArtifact, hasBonus, randomArtifactPool, wornArtifacts } from "./artifacts.ts";
import { guildLevel, learnFromGuild, manaRegen, maxMana } from "./magic.ts";
import { ESTATES, skillLevel } from "../skills.ts";
import { DWELLINGS } from "../dwellingData.ts";
import { AIRSHIP, airshipStop, boatAt, closedFrom, entersToVisit, findPaths, garrisonPass, isAirship, isStop, landsIntoFight, mapPathTo, maxMovement, refreshMovement, sailing, startDay, dayPool, stepPrice, unseenHero } from "./movement.ts";
import { type AdventureState, type AdvObject, type ArmySlot, type Component, type Hero, Obj, type PendingBattle, RESOURCE_NAMES, type TextRef } from "./types.ts";
import { Terrain, heroSight, isRevealed, tileSpan, visitOffset, type World, reveal, revealOwned, visitTile } from "./world.ts";
import { attackHero, catchUpLevels } from "./combat.ts";
import { enterTown, freeTileNear, heldAgainst, meetMonster, visit, visitBehindGuard } from "./visit.ts";
import { SHORT_OF_RESOURCES, SPECIAL_DWELLING_CREATURES, canPay, buildingsFromBits, townIncome, visitingHero, weeklyTownGrowth } from "./town.ts";
import { B, townInfo } from "./buildings.ts";
import { Refusal } from "../refusal.ts";
import { applyAction } from "./actions.ts";
import { joinerEvents, offerCreatures } from "./offer.ts";
import { handicapped } from "./handicap.ts";
import { ALLYS_TOWN, allied } from "./teams.ts";
export { ALLYS_TOWN, allied, friendly } from "./teams.ts";
import { runScript, runTownScript, scriptOff } from "./scripts.ts";
import { lineText } from "../gameLines.ts";

export type AdventureAction =
  /** `steps`: walk at most that many tiles of the route (then on to the first tile the hero can stop on); the client walks a player's route a step at a time so that a click can stop it, as the original. */
  /** `cyclicPortals`: the player's switch for monoliths' exits in turn (Player.cyclicPortals), sent with each move. */
  | { type: "move"; hero: number; to: number; steps?: number; cyclicPortals?: boolean; /** Beyond HotA (EXTRAS throughGarrisons): walk on through the player's own garrisons (movement.ts garrisonPass). */ throughGarrisons?: boolean }
  /** Visit again the object the hero stands on (Space in the original). */
  | { type: "visit"; hero: number; cyclicPortals?: boolean }
  | { type: "build"; town: number; building: number }
  | { type: "recruit"; town: number; level: number; upgraded: boolean; count: number; /** HotA's second upgrade (the Cove's Sea Dogs). */ second?: boolean }
  | { type: "upgradeInTown"; town: number; who: "garrison" | "hero"; slot: number }
  /** Town screen: the visiting and garrison heroes change places (either may be missing). */
  | { type: "swapGarrison"; town: number }
  | { type: "takeGarrison"; town: number }
  | { type: "cheat"; code: string; hero?: number; town?: number }
  /** The hero screen's toggles: tight / loose formation, Tactics on / off. */
  | { type: "heroSettings"; hero: number; tight?: boolean; tactics?: boolean }
  /** Dismiss the hero: gone with the army (back in the taverns' pool). */
  | { type: "dismiss"; hero: number }
  /** The creature window's Dismiss: a stack of a hero's army (never the last) or of a town's garrison goes. */
  | { type: "dismissStack"; hero?: number; town?: number; slot: number }
  | { type: "hireHero"; town: number; slot: number }
  | { type: "trade"; from: number; to: number; lots: number }
  /** The marketplace's "transfer resources" (VCMI's RESOURCE_PLAYER): a gift to another player, one for one. */
  | { type: "giveResources"; to: number; resource: number; amount: number }
  | { type: "buildBoat"; object: number }
  | { type: "chooseSkill"; hero: number; option: number }
  | { type: "buySpellbook"; hero: number }
  /** Blacksmith: the town's war machine for the hero in the gate. */
  | { type: "buyMachine"; town: number }
  /** Dungeon's Mana Vortex (HotA: asked for): doubles the spell points of the town's hero. */
  | { type: "manaVortex"; town: number }
  | { type: "research"; town: number; level: number; slot: number }
  | { type: "researchPick"; town: number; spell: number }
  | { type: "researchFinalize"; town: number }
  /** Combine worn parts into a combination artifact, or take one apart (by its slot). */
  | { type: "assemble"; hero: number; artifact: number }
  | { type: "disassemble"; hero: number; slot: number }
  /** Answer wandering monsters: accept them joining / pursue the fleeing ones (true), or not. */
  | { type: "answerOffer"; hero: number; accept: boolean; option?: number }
  | { type: "answerScript"; accept: boolean; option?: number }
  /** Joiners that found the army full (the original's garrison window): move stacks between them and the hero. */
  | { type: "moveJoiners"; hero: number; from: { who: "joiners" | "hero"; slot: number }; to: { who: "joiners" | "hero"; slot: number }; count?: number }
  /** The window closed: whoever is left in the upper row goes away. */
  | { type: "closeJoiners"; hero: number }
  /** Put a hero to sleep (or wake it): sleeping heroes are skipped by "next hero". */
  | { type: "sleep"; hero: number; asleep: boolean }
  /** Black Market: buy one of its artifacts (by its place in the stock). */
  /** `resource`: what to pay with (gold when not given). */
  | { type: "buyArtifact"; hero: number; object: number; slot: number; resource?: number }
  /** Freelancer's Guild: sell an army stack for gold. */
  /** `resource`: what to take for them (gold when not given). */
  | { type: "sellStack"; hero: number; object: number; slot: number; count: number; resource?: number }
  /** Skeleton Transformer: these army stacks become Skeletons (dragons: Bone Dragons). */
  | { type: "transform"; hero: number; object: number; slots: number[] }
  /** Dungeon's Portal of Summoning: this week's creature from one of the player's dwellings. */
  | { type: "recruitPortal"; town: number; count: number }
  /** Inferno's Castle Gate: the visiting hero steps into another town with one. */
  | { type: "castleGate"; hero: number; town: number; to: number }
  /** The Factory's Bank: 2500 gold now, the town earns 500 less for five days. */
  | { type: "bankLoan"; town: number }
  /** Town Gate (HotA): to an allied town. */
  | { type: "townGate"; hero: number; object: number; town: number }
  /** Junkman (HotA): an artifact (by id; backpack first) for half its price in gold. */
  /** `resource`: what to take in return (gold when not given). */
  | { type: "sellArtifact"; hero: number; object: number; artifact: number; resource?: number }
  /** Altar of Sacrifice: creatures (evil heroes) or artifacts (the rest) for experience. */
  | { type: "sacrifice"; hero: number; object: number; stacks?: [number, number][]; artifacts?: number[] }
  /** A Tavern on the map: hire a hero from the tavern offer, next to it. */
  | { type: "hireAt"; hero: number; object: number; slot: number }
  /** War Machine Factory: a ballista (4), ammo cart (5) or first aid tent (6). */
  | { type: "buyMachineAt"; hero: number; object: number; artifact: number }
  /** University: a secondary skill (Basic) for 2000 gold. */
  | { type: "learnSkill"; hero: number; object: number; skill: number }
  /** Hill Fort: upgrade an army stack. */
  | { type: "upgradeStack"; hero: number; object: number; slot: number }
  /** A specialist's special upgrade (Gelu: Archers and Wood Elves to Sharpshooters) wherever the hero is (HotA: anywhere). */
  | { type: "upgradeSpecial"; hero: number; slot: number }
  /** Dig for the Grail where the hero stands (needs a full day's movement). */
  | { type: "dig"; hero: number }
  /** Two of your heroes side by side: move troops (count to split) or artifacts between them. */
  | { type: "transfer"; heroes: [number, number]; kind: "army" | "artifact"; from: TransferRef; to: TransferRef; count?: number }
  /** HD mod's quick exchange: everything of a kind from one hero to the other (`from` 0 or 1), or swapped. */
  | { type: "exchangeAll"; heroes: [number, number]; kind: "army" | "artifact"; from: 0 | 1 | "swap" }
  /** Hero screen: move an artifact between a worn slot and the backpack, or between slots. */
  | { type: "equip"; hero: number; from: ArtifactRef; to: ArtifactRef }
  /** An adventure spell; `target` is a tile (Dimension Door, Scuttle Boat) or a town (Town Portal). */
  | { type: "castSpell"; hero: number; spell: number; target?: number }
  /** Town screen: move, swap, merge or split stacks between the garrison and the visiting hero. */
  | { type: "moveStack"; town: number; from: ArmyRef; to: ArmyRef; count?: number }
  | { type: "recruitDwelling"; hero: number; object: number; slot: number; count: number }
  | { type: "endTurn" };

/** Which of the two meeting heroes (0 or 1) and an army slot, worn slot or backpack position. */
export interface TransferRef {
  who: 0 | 1;
  slot?: number;
  backpack?: number;
}

/** A worn slot (0..18) or a backpack position. */
export interface ArtifactRef {
  slot?: number;
  backpack?: number;
}

export interface ArmyRef {
  who: "garrison" | "hero";
  slot: number;
}

export type AdventureEvent =
  | { e: "move"; hero: number; path: number[] }
  | { e: "pickup"; hero: number; object: number; resource: number; amount: number; own?: boolean }
  /** `message` in English; `text` the original's own line for it, `components` the rewards pictured. */
  | { e: "visit"; hero: number; object: number; message: string; text?: TextRef; components?: Component[]; /** Its own sound (digging: VCMI's DIG / ULTIMATEARTIFACT). */ sound?: string }
  | { e: "flag"; object: number; owner: number }
  | { e: "battle"; hero: number; object: number }
  | { e: "battleResult"; hero: number; object: number; won: boolean; defender?: number }
  | { e: "town"; hero: number; object: number }
  /** A town taken in a siege: the hero stands before its gate, not in it (visit.ts heldAgainst). */
  | { e: "townTaken"; hero: number; object: number }
  | { e: "dwelling"; hero: number; object: number }
  | { e: "teleport"; hero: number; object: number; to: number }
  | { e: "shipyard"; hero: number; object: number }
  /** `message` in English ("" for none); `text` the original's own line for it. */
  | { e: "spell"; hero: number; spell: number; message: string; text?: TextRef }
  | { e: "meet"; hero: number; other: number }
  | { e: "obelisk"; hero: number; object: number }
  /** Joining creatures found the army full: make room for them (the original's garrison window). */
  | { e: "joiners"; hero: number }
  /** Wandering monsters offer to join (free or for gold) or are fleeing: the player answers. */
  | {
      e: "offer";
      hero: number;
      object: number;
      kind: "join" | "pay" | "flee" | "ask" | "primary" | "confirm" | "chest" | "attack" | "pandora" | "quest" | "script";
      cost: number;
      text?: string;
      options?: number[];
      /** The original's line for the question, and what accepting gives. */
      textRef?: TextRef;
      components?: Component[];
      /** Joining monsters: how many would join (HotA: the map's share of the stack). */
      count?: number;
      /** A script's two-picture question: the pictures shown beside the two to pick from. */
      extra?: Component[];
    }
  /** A hero at a trading object (Trading Post, University, War Machine Factory, Hill Fort): open its window. */
  | { e: "market"; hero: number; object: number }
  /** A hero stands in its player's map garrison: the original's garrison window ("Leave Guards"). */
  | { e: "garrison"; hero: number; object: number }
  | { e: "built"; object: number; building: number }
  | { e: "day"; day: number }
  /** A message for one player (the map's timed events). */
  | { e: "message"; player: number; text: string; components?: Component[] }
  /** A timed or town event's script asks the player (no hero to ask): mode 1 / 2 picks one of two pictures (2 with Cancel). */
  | { e: "scriptAsk"; player: number; text: string; mode: number; components?: Component[]; extra?: Component[] }
  | { e: "turn"; player: number };

const MINE_INCOME = [2, 1, 2, 1, 1, 1, 1000];

export const PRIMARY_NAMES = ["Attack", "Defense", "Power", "Knowledge"];

// Visit once per hero: object id -> [primary skill, amount].
export const PRIMARY_SHRINES: Record<number, [number, number]> = {
  32: [3, 1], // Garden of Revelation
  51: [0, 1], // Mercenary Camp
  23: [1, 1], // Marletto Tower
  61: [2, 1], // Star Axis
};
export const SHRINE_NAMES: Record<number, string> = { 32: "Garden of Revelation", 51: "Mercenary Camp", 23: "Marletto Tower", 61: "Star Axis" };

export const ART_TIER: Record<string, string> = { TREASURE: "T", MINOR: "N", MAJOR: "J", RELIC: "R" };

export const week = (s: AdventureState) => weekIndex(s.day);

/** The creatures a map dwelling sells (object 17), or null for other objects. */
export function dwellingCreatures(o: AdvObject): number[] | null {
  // Refugee Camp: a different creature every week.
  if (o.type === REFUGEE_CAMP) return o.data?.creature !== undefined ? [Number(o.data.creature)] : null;
  if (o.type === SPECIAL_DWELLING) return SPECIAL_DWELLINGS[o.subid]?.creatures ?? null;
  return o.type === 17 ? (DWELLINGS[o.subid] ?? null) : null;
}

/**
 * An Abandoned Mine (mine subtype 7): guarded by 100-199 Troglodytes (or the map's own guards),
 * then it produces one of the resources the map allows, picked when it's first looked at.
 */
export function abandonedMine(s: AdventureState, w: World, o: AdvObject): { guards: ArmySlot[]; resource: number; cleared?: boolean } | null {
  if ((o.type !== Obj.MINE && o.type !== 220) || o.subid < 7) return null;
  const d = (o.data ??= {}) as Record<string, unknown>;
  if (!d.abandoned) {
    const md = mapData(w, o) as { resources?: number[]; guards?: { creature: number; min: number; max: number } };
    const allowed = (md.resources ?? []).filter((r) => r < 7);
    const pool = allowed.length ? allowed : [6];
    const g = md.guards ?? { creature: 70, min: 100, max: 199 };
    d.abandoned = { resource: pool[randInt(s, 0, pool.length - 1)], guards: [{ creature: g.creature, count: randInt(s, g.min, Math.max(g.min, g.max)) }] };
  }
  return d.abandoned as { guards: ArmySlot[]; resource: number; cleared?: boolean };
}

/**
 * Dungeon's Portal of Summoning: each week, when built, when its town is taken, and when an empty one's owner flags a
 * dwelling, a random flagged dwelling of the owner lends one of its creatures, a week's base growth of it (half in a
 * plague month, at least one), the old stock gone (heroes.thelazy.net Portal_of_Summoning; VCMI's setPortalDwelling).
 * Every flagged map dwelling counts, visited or not: the map's own flags were never counted, as a dwelling's stock
 * is made on its first visit (2026-11-19 18:41, Sandro's campaign: "the portal does nothing").
 */
export function rollPortal(s: AdventureState, w: World, o: AdvObject) {
  const dwellings = s.objects.filter((x) => !x.removed && x.owner === o.owner && o.owner >= 0 && (dwellingCreatures(x)?.length ?? 0) > 0);
  if (!dwellings.length) return void ((o.data ??= {}).portal = undefined);
  const d = dwellings[randInt(s, 0, dwellings.length - 1)];
  const options = dwellingCreatures(d)!;
  const creature = options[randInt(s, 0, options.length - 1)];
  const growth = w.creatures[creature]?.growth ?? 1;
  // (A week's growth of that dwelling; "not affected by the month of plague", heroes.thelazy.net Portal of Summoning.)
  (o.data ??= {}).portal = { creature, available: growth };
}

/** A player flagged a dwelling: their empty Portals of Summoning fill at once (VCMI's setPortalDwelling on capture). */
export function fillEmptyPortals(s: AdventureState, w: World, player: number) {
  for (const o of s.objects) if (o.town && !o.removed && o.owner === player && hasSpecial(o, "dungeon", SPECIAL.s3) && !(o.data?.portal as { available?: number } | undefined)?.available) rollPortal(s, w, o);
}

/** The map's timed events due today: resources and a message for the players they're for (also on day 1). */
/** A HotA event may happen only on some difficulties. */
const onDifficulty = (s: AdventureState, ev: MapEvent) => ev.difficulties === undefined || !!(ev.difficulties & (1 << (s.difficulty ?? 1)));

export function timedEvents(s: AdventureState, w: World): AdventureEvent[] {
  const out: AdventureEvent[] = [];
  // The event's window: its words with what it gave or took pictured under them, as the original's (VCMI's
  // handleTimeEvents: a component per resource, the window when there are words or components; The owner, 2026-11-09:
  // Carpe Diem's weekly tax told its story and never the bill).
  const told = (player: number, ev: MapEvent) => {
    const components = ev.resources.flatMap((n, r) => (n ? [{ kind: "resource" as const, id: r, amount: n }] : []));
    if (ev.message || components.length) out.push({ e: "message", player, text: ev.message ?? "", ...(components.length ? { components } : {}) });
  };
  for (const ev of w.map.events ?? []) {
    const d = s.day - 1 - ev.first;
    if (d < 0 || (d > 0 && !(ev.every > 0 && d % ev.every === 0))) continue;
    if (!onDifficulty(s, ev)) continue;
    s.players.forEach((p, i) => {
      if (!p.alive || !(ev.players & (1 << i))) return;
      if ((p.controller === "human" && !ev.human) || (p.controller === "ai" && !ev.computer)) return;
      // HotA 1.8: a script instead of its own resources and message (unless the script turned it off).
      if (ev.script) return void (scriptOff(s, `player:${ev.script.id}`) || out.push(...runScript(s, w, "player", ev.script.id, i)));
      ev.resources.forEach((n, r) => (p.resources[r] = Math.max(0, p.resources[r] + n)));
      if (p.controller === "human") told(i, ev);
    });
  }
  // Town events: for the town's owner, resources, new buildings and extra creatures.
  for (const o of s.objects) {
    if (!o.town || o.removed || o.owner < 0) continue;
    const list = mapData(w, o).events as (MapEvent & { buildings?: number[]; creatures?: number[] })[] | undefined;
    for (const ev of list ?? []) {
      const d = s.day - 1 - ev.first;
      if (d < 0 || (d > 0 && !(ev.every > 0 && d % ev.every === 0))) continue;
      if (!onDifficulty(s, ev)) continue;
      const p = s.players[o.owner];
      if (!p?.alive || !(ev.players & (1 << o.owner))) continue;
      if ((p.controller === "human" && !ev.human) || (p.controller === "ai" && !ev.computer)) continue;
      if (ev.script) {
        out.push(...runTownScript(s, w, o, ev.script.id));
        continue;
      }
      ev.resources.forEach((n, r) => (p.resources[r] = Math.max(0, p.resources[r] + n)));
      for (const b of buildingsFromBits(o, ev.buildings ?? [])) if (!o.town.built.includes(b)) o.town.built.push(b);
      (ev.creatures ?? []).forEach((n, l) => {
        if (n > 0 && l < o.town!.available.length) o.town!.available[l] += n;
      });
      if (p.controller === "human") told(o.owner, ev);
    }
  }
  return out;
}

/** Mercury, sulfur, crystal, gems. */
export const PRECIOUS = [1, 3, 4, 5];

export const SPECIAL_DWELLING = 20;
/** Multi-creature dwellings (VCMI's creatureGeneratorSpecial) and the guards they start with. */
const SPECIAL_DWELLINGS: Record<number, { creatures: number[]; guards: ArmySlot[] }> = {
  0: { creatures: SPECIAL_DWELLING_CREATURES[0], guards: [{ creature: 113, count: 12 }] }, // Elemental Conflux
  1: { creatures: SPECIAL_DWELLING_CREATURES[1], guards: [{ creature: 116, count: 9 }, { creature: 117, count: 6 }] }, // Golem Factory
};

export const REFUGEE_CAMP = 78;

/** Never in a Refugee Camp (heroes.thelazy.net Refugee Camp). */
const NO_REFUGEES = new Set(["sharpshooter", "enchanter", "azureDragon", "crystalDragon", "rustDragon", "fairieDragon"]);

/** A Refugee Camp's creature for the week: any recruitable creature but those. */
export function rollRefugees(s: AdventureState, w: World, o: AdvObject) {
  const pool = w.creatures.filter((c) => c && isRecruitable(c) && !NO_REFUGEES.has(c.key));
  const c = pool[randInt(s, 0, pool.length - 1)];
  o.data = { ...(o.data ?? {}), creature: c.id };
  o.dwelling = { available: [c.growth] };
}

/** A dwelling's creatures and stock (a first look stocks it with a week's growth; with `store` false, only once taken up). */
export function dwellingOf(w: World, o: AdvObject, store = true) {
  const creatures = dwellingCreatures(o);
  if (!creatures) return null;
  const d = o.dwelling ?? { available: creatures.map((c) => w.creatures[c]?.growth ?? 0) };
  if (store) o.dwelling = d;
  return { creatures, d };
}

/** Level 5-7 dwellings are guarded by three weeks' growth (the Pyre's Firebirds: six), renewed weekly. */
export function dwellingGuards(s: AdventureState, w: World, o: AdvObject, h: Hero): ArmySlot[] {
  const found = dwellingOf(w, o);
  if (!found || o.owner === h.owner || found.d.clearedWeek === week(s)) return [];
  // A hero beaten (or fled) this week left only the survivors; the week's start renews them.
  if (found.d.guardsLeft?.week === week(s)) return found.d.guardsLeft.guards.map((g) => ({ ...g }));
  // Special dwellings are guarded until someone takes them.
  if (o.type === SPECIAL_DWELLING) return o.owner >= 0 ? [] : (SPECIAL_DWELLINGS[o.subid]?.guards ?? []).map((g) => ({ ...g }));
  const c = w.creatures[found.creatures[0]];
  if (!c || c.level < 5) return [];
  return [{ creature: c.id, count: c.growth * 3 }];
}

/** Buys creatures at a map dwelling the hero stands next to; level 1 creatures are free. */
/** What one creature costs at a dwelling on the map: level 1 ones are given away, except at the Refugee Camp. */
export function dwellingPrice(w: World, o: AdvObject, creature: number): number[] {
  const c = w.creatures[creature];
  return c && (c.level !== 1 || o.type === REFUGEE_CAMP) ? [...c.cost] : [0, 0, 0, 0, 0, 0, 0];
}

export function recruitDwelling(s: AdventureState, w: World, h: Hero, o: AdvObject, slot: number, count: number): AdventureEvent[] {
  const found = o && dwellingOf(w, o, false);
  if (!found) throw new Refusal("not a dwelling");
  if (o.owner !== h.owner && o.type !== REFUGEE_CAMP) throw new Refusal("flag the dwelling first");
  const gate = w.visitBy.findIndex((v, i) => v === o.id + 1 && Math.max(Math.abs((i % w.size) - h.x), Math.abs((Math.floor(i / w.size) % w.size) - h.y)) <= 1 && Math.floor(i / (w.size * w.size)) === h.z);
  if (gate < 0) throw new Refusal("the hero must be at the dwelling");
  const creature = found.creatures[slot];
  const c = w.creatures[creature];
  if (!c || !Number.isInteger(count) || count <= 0 || count > found.d.available[slot]) throw new Refusal("not that many available");
  const cost = dwellingPrice(w, o, creature).map((n) => n * count);
  const res = s.players[h.owner].resources;
  if (!canPay(cost, res)) throw new Refusal(SHORT_OF_RESOURCES);
  // No room: they wait in the "make room" window, as creatures joining on the map do (2026-11-03: not refused
  // silently); those left there go back to the dwelling and are refunded (dropJoiners). The computer can't answer it.
  // (The computer buys only what fits: it pays for them.)
  const human = s.players[h.owner]?.controller === "human";
  if (!human && !h.army.some((x) => !x || x.creature === creature)) throw new Refusal("no free army slot");
  cost.forEach((n, i) => (res[i] -= n));
  o.dwelling = found.d;
  found.d.available[slot] -= count;
  if (!offerCreatures(s, w, h, creature, count)) {
    h.joinersFrom = { object: o.id, slot, creature, price: dwellingPrice(w, o, creature) };
    return [];
  }
  s.log.push(`${h.name} recruits ${count} ${c.plural}.`);
  return [];
}

/** Joiners nobody made room for leave; bought at a dwelling, they go back to it and their price is refunded. */
export function dropJoiners(s: AdventureState, h: Hero) {
  const from = h.joinersFrom;
  const o = from && s.objects[from.object];
  if (from && o?.dwelling) {
    // (Only the dwelling's creature: a stack of the hero's own moved up to make room just goes, as on the map.)
    const left = (h.joiners ?? []).reduce((n, x) => n + (x && x.creature === from.creature ? x.count : 0), 0);
    o.dwelling.available[from.slot] = (o.dwelling.available[from.slot] ?? 0) + left;
    const res = s.players[h.owner]?.resources;
    if (res) from.price.forEach((n, i) => (res[i] += n * left));
  }
  delete h.joiners;
  delete h.joinersFrom;
}


// Names for weeks and months without a creature, in the order of the original's lists (ARRAYTXT's gWeekNames from
// line WEEK_NAME_LINE, gMonthNames from MONTH_NAME_LINE): the screen shows the game's own word, in its language.
export const WEEK_NAME_LINE = 43;
export const MONTH_NAME_LINE = 32;
export const WEEK_NAMES = ["Squirrel", "Rabbit", "Gopher", "Badger", "Rat", "Eagle", "Weasel", "Raven", "Mongoose", "Dog", "Aardvark", "Lizard", "Tortoise", "Hedgehog", "Condor"];
/** Creatures a month can double (VCMI's hasDoubleWeek; HotA adds the Sprites and its towns' own). */
const DOUBLE_MONTH = new Set(["griffin", "troglodyte", "harpy", "lizardman", "serpentFly", "gog", "wight", "centaur", "pegasus", "hobgoblin", "goblinWolfRider", "gremlin", "sprite", "stormbird", "crewmate", "armadillo", "kobold"]);
/** A creature's month's new stacks, by level (heroes.thelazy.net Growth; Sprites and Hobgoblins 40-60). */
const MONTH_STACK: Record<number, [number, number]> = { 1: [40, 100], 2: [32, 60], 3: [24, 50], 4: [20, 40] };

/**
 * A creature's month (and the Deity of Fire's Imps each month): new wandering stacks of it on about
 * 0.5% of the free land (heroes.thelazy.net Growth: "any free tile except water has a 0,5% chance";
 * VCMI's spawnWanderingMonsters). Existing stacks stay as they are.
 */
export function spawnMonthStacks(s: AdventureState, w: World, creature: number) {
  const c = w.creatures[creature];
  const t = c && w.data.templates.find((x) => x.id === Obj.MONSTER && x.subid === creature);
  if (!c || !t) return;
  w.refresh(s);
  const free: number[] = [];
  for (let i = 0; i < w.map.tiles.length; i++) {
    const terrain = w.map.tiles[i].terrain;
    if (terrain !== Terrain.WATER && terrain !== Terrain.ROCK && !w.blocked(i) && !w.visitBy[i] && !w.heroAt[i]) free.push(i);
  }
  const [lo, hi] = c.key === "sprite" || c.key === "hobgoblin" ? [40, 60] : (MONTH_STACK[c.level] ?? [20, 40]);
  const v = visitOffset(t.visitMask) ?? [0, 0];
  for (let n = Math.floor(free.length * 0.005); n > 0 && free.length; n--) {
    const at = free.splice(randInt(s, 0, free.length - 1), 1)[0];
    if (w.blocked(at) || w.visitBy[at]) continue;
    const [x, y, z] = [at % w.size, Math.floor(at / w.size) % w.size, Math.floor(at / (w.size * w.size))];
    const amount = randInt(s, lo, hi);
    const id = s.objects.length;
    s.objects.push({ id, type: Obj.MONSTER, subid: creature, def: t.def, x: x - v[0], y: y - v[1], z, block: t.blockMask, visit: t.visitMask, flat: false, owner: -1, amount, data: { aggression: randInt(s, 1, 10), power: amount * 1000 } });
    w.refresh(s);
  }
}
export const MONTH_NAMES = ["Grasshopper", "Ant", "Ladybug", "Spider", "Butterfly", "Bumblebee", "Locust", "Earthworm", "Hornet", "Beetle"];

/** The astrologers' proclamation: sometimes a creature's week (+5 growth); a month may bring plague or a creature's month. */
function proclaimWeek(s: AdventureState, w: World) {
  const pool = w.creatures.filter((c) => c && isRecruitable(c) && c.level >= 1 && c.level <= 6 && TOWNS.some((t) => t?.creatures.some(([base]) => base === c.id)));
  const pick = () => pool[randInt(s, 0, pool.length - 1)];
  const newMonth = (s.day - 1) % 28 === 0 && s.day !== 1;
  // Inferno's Grail, the Deity of Fire (VCMI's DEITYOFFIRE): while it stands, every week is the Week
  // of the Imp (+15 imps and familiars), instead of any other week's or month's event.
  const imp = w.creatures.find((x) => x?.key === "imp");
  if (imp && s.objects.some((o) => !o.removed && o.town && townInfo(o)?.faction === "inferno" && o.town.built.includes(B.GRAIL))) {
    s.week = { name: imp.name, creature: imp.id, deity: true };
    // Each new month Imps come out on the map, 40-100 a stack (heroes.thelazy.net Growth).
    if (newMonth) spawnMonthStacks(s, w, imp.id);
    return;
  }
  // As VCMI's NewTurnProcessor: a new month is a month's event (40% a creature's month, 10% plague)
  // instead of the week's; other weeks are a creature's week 25% of the time.
  const roll = randInt(s, 0, 99);
  const c = !newMonth && roll < 25 && pool.length ? pick() : undefined;
  s.week = c ? { name: c.name, creature: c.id } : { name: WEEK_NAMES[randInt(s, 0, WEEK_NAMES.length - 1)] };
  if (newMonth) {
    // A HotA map may rule out special months: every month is an ordinary one.
    if (w.map.hotaOptions?.specialMonths === false) s.week.month = { name: MONTH_NAMES[randInt(s, 0, MONTH_NAMES.length - 1)] };
    else if (roll < 40 && pool.length) {
      // Month of the <creature>: its towns' numbers double (weeklyTownGrowth), and new stacks of it roam the map.
      const doubled = w.creatures.filter((x) => x && DOUBLE_MONTH.has(x.key));
      const m = doubled.length ? doubled[randInt(s, 0, doubled.length - 1)] : pick();
      s.week.month = { name: m.name, creature: m.id };
      spawnMonthStacks(s, w, m.id);
    } else if (roll < 50) {
      // Plague: half of every town's creatures die, and none grow (weeklyTownGrowth).
      s.week.month = { name: "Plague", plague: true };
    } else s.week.month = { name: MONTH_NAMES[randInt(s, 0, MONTH_NAMES.length - 1)] };
  }
}

/** Rolls a creature bank's level and guards (once, on the first visit). */
export function bankOf(s: AdventureState, o: AdvObject) {
  const def = BANKS[`${o.type}:${o.subid}`];
  if (!o.bank && def) {
    // (What a HotA map chose: the level, -1 random; the upgraded stack, 0 never, 1 always, -1 random.)
    const chosen = o.data?.chosenBank as { level: number; upgraded: number } | undefined;
    let level = 0;
    if (chosen && chosen.level >= 0 && chosen.level < def.levels.length) level = chosen.level;
    else {
      let roll = randInt(s, 0, 99);
      while (level < def.levels.length - 1 && roll >= def.levels[level].chance) roll -= def.levels[level++].chance;
    }
    const guards = def.levels[level].guards.map(([creature, count, upgraded, percent]) => ({
      creature: upgraded !== undefined && (chosen && chosen.upgraded >= 0 ? chosen.upgraded === 1 : randInt(s, 0, 99) < percent) ? upgraded : creature,
      count,
    }));
    o.bank = { level, guards };
  }
  return def && o.bank ? { def, bank: o.bank } : null;
}

/** A plundered bank's treasure goes to the hero; returns what was found, as words and pictures. */
export function bankReward(s: AdventureState, w: World, h: Hero, o: AdvObject): { text: string; components: Component[]; spell?: { name: string; why?: number } } {
  const found = bankOf(s, o);
  const components: Component[] = [];
  if (!found) return { text: "", components };
  const lvl = found.def.levels[found.bank.level];
  const got: string[] = [];
  let spell: { name: string; why?: number } | undefined;
  lvl.resources?.forEach((n, i) => {
    if (!n) return;
    s.players[h.owner].resources[i] += n;
    got.push(`${n} ${RESOURCE_NAMES[i]}`);
    components.push({ kind: "resource", id: i, amount: n });
  });
  for (const [creature, count] of lvl.creatures ?? []) {
    const name = w.creatures[creature]?.plural ?? "creatures";
    offerCreatures(s, w, h, creature, count);
    got.push(`${count} ${name}`);
    components.push({ kind: "creature", id: creature, amount: count });
  }
  if (lvl.spells) {
    // Needs a spellbook and enough Wisdom (level 3 basic, 4 advanced, 5 expert).
    // (The Pyramid's spell, if the map chose one.)
    // The spell is the Pyramid's own, one for the game (VCMI's CBank: set at the object's init), never picked to suit
    // the hero who beat its guards: a hero who knows it already learns nothing new.
    const pool = (w.data.spells ?? []).filter((sp) => sp.level === lvl.spells && sp.id < 70 && spellAllowed(s, sp.id));
    if (o.data?.spell === undefined && pool.length) (o.data ??= {}).spell = pool[randInt(s, 0, pool.length - 1)].id;
    const sp = w.data.spells?.find((x) => x.id === (o.data?.spell as number | undefined));
    if (sp && h.spells?.includes(sp.id)) got.push(`the spell ${sp.name}, known already`);
    else if (sp && h.spells && 2 + skillLevel(h.skills, "wisdom") >= sp.level) {
      h.spells.push(sp.id);
      got.push(`the spell ${sp.name}`);
      spell = { name: sp.name };
    } else {
      got.push("a spell your hero can't learn");
      if (sp) spell = { name: sp.name, why: h.spells ? 108 : 109 };
    }
    if (sp) components.push({ kind: "spell", id: sp.id });
  }
  // The Ruins (HotA): from the top of the tower the land around comes into view.
  if (lvl.reveal) reveal(s, w, h.owner, o.x, o.y, o.z, lvl.reveal);
  // (The bank's artifacts, each one the map's choice if it made one.)
  const chosen = (o.data?.artifacts as number[] | undefined) ?? [];
  for (const [i, cls] of [...(lvl.artifacts ?? []), ...(lvl.artifactIds ?? [])].entries()) {
    const ids = (chosen[i] ?? -1) >= 0 ? [chosen[i]] : typeof cls === "number" ? [cls] : randomArtifactPool(w.data.artifacts, ART_TIER[cls] ?? "T", s.banned?.artifacts);
    if (!ids.length) continue;
    const id = ids[randInt(s, 0, ids.length - 1)];
    giveArtifact(h, w.data.artifacts, id);
    got.push(w.data.artifacts[id]?.name ?? "an artifact");
    components.push({ kind: "artifact", id });
  }
  return { text: got.join(", "), components, spell };
}
export { MINE_INCOME };

export function pos(w: World, i: number) {
  return { x: i % w.size, y: Math.floor(i / w.size) % w.size, z: Math.floor(i / (w.size * w.size)) };
}

const DIRS = [
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
];

function faceToward(h: Hero, dx: number, dy: number) {
  const d = DIRS.findIndex(([x, y]) => x === Math.sign(dx) && y === Math.sign(dy));
  if (d >= 0) h.dir = d;
}

export function heroesOf(s: AdventureState, player: number): Hero[] {
  return s.heroes.filter((h) => !h.removed && h.owner === player);
}

/** The player's heroes out on the map: the ones MAX_HEROES caps (a town's garrison hero doesn't count). */
export function mapHeroesOf(s: AdventureState, player: number): Hero[] {
  return heroesOf(s, player).filter((h) => h.garrison === undefined);
}

/** The battle a player is fighting (as attacker or defender), with its key in `s.battles`. */
export function battleFor(s: AdventureState, player: number): { key: number; pb: PendingBattle } | null {
  for (const [key, pb] of Object.entries(s.battles)) {
    if (Number(key) === player || pb.battle.sides.some((side) => side.owner === player)) return { key: Number(key), pb };
  }
  return null;
}

/** May this player act right now? */
export function canAct(s: AdventureState, player: number): boolean {
  if (s.winner !== undefined || !s.players[player]?.alive || battleFor(s, player)) return false;
  return s.turnMode === "simultaneous" ? !s.ended[player] : s.current === player;
}

/**
 * What a player may answer outside their turn: a timed event's question comes at the day's start, perhaps in another
 * player's turn, and so may creatures given then (the garrison window), or a level-up won defending.
 */
export const ANY_TIME_ACTIONS: ReadonlySet<string> = new Set<string>(["answerScript", "chooseSkill", "moveJoiners", "closeJoiners"]);

/**
 * The actions that don't move the game on while creatures wait in the garrison window (VCMI's CGarrisonDialogQuery lets
 * through what it lets through: the window's moves and Dismiss): the window's own, the hero's own army and artifacts
 * (its screen opens from the window's portrait), and answers to questions open beside it (a level-up won in the same
 * fight, a script's question). Everything else is the window closed first: whoever is still above leaves.
 */
export function keepsJoiners(a: AdventureAction): boolean {
  if (a.type === "transfer" || a.type === "exchangeAll") return a.heroes[0] === a.heroes[1];
  return KEEPS_JOINERS.has(a.type);
}
const KEEPS_JOINERS: ReadonlySet<string> = new Set<string>(["moveJoiners", "closeJoiners", "dismissStack", "equip", "assemble", "disassemble", "heroSettings", "sleep", "chooseSkill", "answerScript"]);

/** Validates and applies an adventure action for `player`. */
export function applyAdventureAction(s: AdventureState, w: World, action: AdventureAction, player = s.current): AdventureEvent[] {
  if (!action || typeof action !== "object" || typeof action.type !== "string") throw new Refusal("not an action");
  if (battleFor(s, player)) throw new Refusal("finish the battle first");
  if (s.winner !== undefined) throw new Refusal("the game is over");
  // (A timed event's question comes at the day's start, perhaps in another player's turn: answered any time. So is a
  // level-up won defending in another's turn: chosen right after that battle, not when the turn comes round,
  // The owner 2026-11-02T23-50.)
  if (!canAct(s, player) && !(ANY_TIME_ACTIONS.has(action.type) && s.players[player]?.alive)) throw new Refusal(s.turnMode === "simultaneous" ? "you've ended your turn" : "not your turn");
  w.refresh(s);
  // Joiners nobody made room for leave at the window's OK (closeJoiners), or as soon as the game moves on without it
  // (a step, a visit, a purchase, the turn's end: the original's window is modal, so that never comes from a screen).
  // What the window itself does, the hero screen opened from it, and answers to other open questions keep them
  // (2026-11-22: Griffins bought, a stack dismissed in the window to make room, the Griffins gone).
  if (!keepsJoiners(action)) for (const h of s.heroes) if (h.joiners && !h.joinersNew && h.owner === player) dropJoiners(s, h);
  const events = applyAction(s, w, action, player);
  refreshMovement(s, w);
  checkGameEnd(s, w);
  return [...events, ...passIfOut(s, w), ...joinerEvents(s)];
}

/** The player's switch for monoliths' exits in turn, as its move or visit carries it (absent: left as it was). */
export function portalsSwitch(s: AdventureState, player: number, on: boolean | undefined) {
  const p = s.players[player];
  if (p && typeof on === "boolean") p.cyclicPortals = on || undefined;
}

/**
 * Why a hero can't dig where it stands, with the original's line for it (VCMI's diggingStatus,
 * GENRLTXT 56: not a whole day's movement; 60: at sea; 97: a hole or an object here), or null.
 */
export function cannotDig(s: AdventureState, w: World, h: Hero): { line: number; text: string } | null {
  if (h.movement < h.maxMovement) return { line: 56, text: lineText({ file: "genrltxt", id: 56 }) };
  if (h.boat !== undefined) return { line: 60, text: lineText({ file: "genrltxt", id: 60 }) };
  const here = w.index(h.x, h.y, h.z);
  if ((s.holes ?? []).includes(here) || w.visitBy[here]) return { line: 97, text: lineText({ file: "genrltxt", id: 97 }) };
  return null;
}

/** Knocked out on its own turn: the turn goes on to the next player (sequential play), or, the others
 *  having ended the day already, the next day comes (simultaneous play). */
export function passIfOut(s: AdventureState, w: World): AdventureEvent[] {
  if (s.winner !== undefined) return [];
  if (s.turnMode === "simultaneous") return waitingFor(s).length === 0 ? newDay(s, w) : [];
  if (s.players[s.current]?.alive) return [];
  return endTurn(s, w, s.current);
}

export const BOAT_COST = [10, 0, 0, 0, 0, 0, 1000];
/** HotA's Airship Yard (shipyard subtype 1) builds airships for 5000 gold and 20 wood (heroes.thelazy.net Airship Yard). */
export const AIRSHIP_COST = [20, 0, 0, 0, 0, 0, 5000];
export const isAirshipYard = (o: AdvObject) => o.type === Obj.SHIPYARD && o.subid === 1;
export const boatCost = (o: AdvObject) => (isAirshipYard(o) ? AIRSHIP_COST : BOAT_COST);

/**
 * Where a shipyard (map object or town) puts its boats: the nearest free water tile by its entrance that a hero at the
 * entrance can walk to and board (an airship: clear land). Failing that, the nearest free water tile, as before.
 * A Carpe Diem shipyard put its boats above its own entrance, which is never left upwards, between two blocked tiles:
 * no one could board them (2026-11-07).
 */
export function boatSpot(s: AdventureState, w: World, o: AdvObject): number {
  const gate = visitTile(w, o);
  if (gate < 0) return -1;
  const gx = gate % w.size;
  const gy = Math.floor(gate / w.size) % w.size;
  const air = isAirshipYard(o);
  const shore = air ? undefined : walkable(s, w, gate);
  let best = -1;
  let bestD = Infinity;
  for (let dy = -3; dy <= 3; dy++) {
    for (let dx = -3; dx <= 3; dx++) {
      const i = w.index(gx + dx, gy + dy, o.z);
      if (i < 0 || (air ? !airshipStop(w, s, i) : w.map.tiles[i].terrain !== Terrain.WATER || w.blocked(i) || w.visitBy[i] || w.heroAt[i])) continue;
      // (Boardable ones first: any unboardable one counts as farther than every boardable one.)
      const d = dx * dx + dy * dy + (shore && !boardable(s, w, i, shore) ? 100 : 0);
      if (d < bestD) [best, bestD] = [i, d];
    }
  }
  return best;
}

const STEPS = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => [dx, dy] as const)).filter(([dx, dy]) => dx || dy);

/** The land a hero at the shipyard's entrance walks to, near it (6 tiles every way; guards fought, objects not entered). */
function walkable(s: AdventureState, w: World, gate: number): Set<number> {
  const gx = gate % w.size;
  const gy = Math.floor(gate / w.size) % w.size;
  const z = Math.floor(gate / (w.size * w.size));
  const seen = new Set([gate]);
  const todo = [gate];
  while (todo.length) {
    const i = todo.pop()!;
    // (Another object's entrance is a stop: the walk goes no further from it.)
    if (i !== gate && w.visitBy[i]) continue;
    const x = i % w.size;
    const y = Math.floor(i / w.size) % w.size;
    for (const [dx, dy] of STEPS) {
      if (Math.abs(x + dx - gx) > 6 || Math.abs(y + dy - gy) > 6) continue;
      const j = w.index(x + dx, y + dy, z);
      if (j < 0 || seen.has(j) || w.blocked(j)) continue;
      const t = w.map.tiles[j].terrain;
      if (t === Terrain.WATER || t === Terrain.ROCK) continue;
      if (closedFrom(w, s, j, -dx, -dy) || closedFrom(w, s, i, dx, dy)) continue;
      seen.add(j);
      todo.push(j);
    }
  }
  return seen;
}

/** A boat on water tile `i` can be boarded from that land: a step onto it from a tile of it is allowed (VCMI's canMoveBetween). */
function boardable(s: AdventureState, w: World, i: number, land: Set<number>): boolean {
  const x = i % w.size;
  const y = Math.floor(i / w.size) % w.size;
  const z = Math.floor(i / (w.size * w.size));
  for (const [dx, dy] of STEPS) {
    // The land tile n, a step (-dx, -dy) away from it to the boat.
    const n = w.index(x + dx, y + dy, z);
    if (n >= 0 && land.has(n) && !closedFrom(w, s, i, dx, dy) && !closedFrom(w, s, n, -dx, -dy)) return true;
  }
  return false;
}

/** Why a boat can't be built here right now (or null). */
export function cannotBuildBoat(s: AdventureState, w: World, o: AdvObject | undefined, player: number): string | null {
  // (A shipyard on the map serves its owner and their allies, heroes.thelazy.net Shipyard: "can be used by the owner
  // or an ally"; a town's own shipyard only the town's owner, who alone builds there.)
  if (!o || (o.owner !== player && !(o.owner >= 0 && !o.town && allied(s, o.owner, player)))) return "Not your shipyard.";
  if (o.town && !o.town.built.includes(B.SHIPYARD)) return "Build a Shipyard first.";
  if (!o.town && o.type !== Obj.SHIPYARD) return "Not a shipyard.";
  if (boatSpot(s, w, o) < 0) return isAirshipYard(o) ? "There's no clear ground for an airship." : "There's no free water for a boat.";
  if (boatCost(o).some((c, i) => s.players[player].resources[i] < c)) return isAirshipYard(o) ? AIRSHIP_PRICE : BOAT_PRICE;
  return null;
}

export const BOAT_PRICE = "A boat costs 10 Wood and 1000 Gold.";
export const AIRSHIP_PRICE = "An airship costs 20 Wood and 5000 Gold.";

/**
 * The boat a shipyard builds (its subtype, the map's boat object): a town's by its faction's alignment, as
 * VCMI's factions' "boat" (good towns the white sails, evil ones the black, neutral ones the brown; HotA's
 * Cove, Conflux and Bulwark their own), a shipyard on the map HotA's neutral boat (heroes3DataPatch
 * objects.json "boatNeutral"). The owner 2026-11-01: his Fortress built the Necropolis boat.
 */
const BOAT_OF_FACTION: Record<string, number> = { castle: 1, rampart: 1, tower: 1, factory: 1, inferno: 0, necropolis: 0, dungeon: 0, stronghold: 2, fortress: 2, conflux: 5, cove: 3, bulwark: 6 };
/** HotA's boats' map pictures, which objects.txt lacks (mapDecorations, cove and bulwark boats.json). */
const HOTA_BOAT_PICTURES: Record<number, string> = { 3: "avxboat4.def", 4: "avxboat5.def", 5: "avxboat6.def", 6: "ab07_002.def" };
export function boatKind(o: AdvObject): number {
  if (!o.town) return 4;
  return BOAT_OF_FACTION[TOWNS[o.subid]?.faction ?? ""] ?? 2;
}

export function buildBoat(s: AdventureState, w: World, player: number, objectId: number): AdventureEvent[] {
  const o = s.objects[objectId];
  const why = cannotBuildBoat(s, w, o, player);
  if (why) throw new Refusal(why);
  const spot = boatSpot(s, w, o);
  const air = isAirshipYard(o);
  const kind = air ? AIRSHIP : boatKind(o);
  const own = w.data.templates.find((x) => x.id === Obj.BOAT && x.subid === kind);
  const t = own ?? w.data.templates.find((x) => x.id === Obj.BOAT && (!air || x.subid === AIRSHIP)) ?? w.data.templates.find((x) => x.id === Obj.BOAT);
  if (!t) throw new Refusal("no boat template");
  const v = visitOffset(t.visitMask) ?? [-1, 0];
  const x = spot % w.size;
  const y = Math.floor(spot / w.size) % w.size;
  boatCost(o).forEach((c, i) => (s.players[player].resources[i] -= c));
  // (The airship's map picture, as the HotA maps place it, when the game's object list lacks it.)
  const hota = !air && !own ? HOTA_BOAT_PICTURES[kind] : undefined;
  const def = air && t.subid !== AIRSHIP ? "avxair00.def" : (hota ?? t.def);
  s.objects.push({ id: s.objects.length, type: Obj.BOAT, subid: air ? AIRSHIP : hota ? kind : t.subid, def, x: x - v[0], y: y - v[1], z: o.z, block: t.blockMask, visit: t.visitMask, flat: false, owner: -1 });
  w.refresh(s);
  s.log.push(air ? "An airship is built." : "A boat is built.");
  return [];
}

export const HERO_COST = 2500;
export const MAX_HEROES = 8;

/** Why this town can't hire a hero right now (or null). */
/** A HotA map may forbid a player hiring heroes (its specifications' per-player option). */
const NO_HIRING = "Hiring heroes is not allowed on this map.";
const hiringBanned = (w: World, player: number) => !!w.map.hotaOptions?.hiringBanned?.[player];

/**
 * Why `player` can't hire in this town's tavern now (or null). The town's owner, or an ally (VCMI's
 * HeroPoolProcessor::hireHero refuses only "Can't buy hero in enemy town!"): the buyer's own tavern offer, gold and
 * hero count, the new hero theirs, at the town's gate, which must be free ("There is visiting hero - no place!").
 */
/** Why no hero can be hired at a town with one standing in its gate (the hired hero comes out there). */
export const GATE_TAKEN = "A hero is standing in the town gate.";
export function cannotHire(s: AdventureState, w: World, o: AdvObject, player = o.owner): string | null {
  if (hiringBanned(w, player)) return NO_HIRING;
  if (!o.town?.built.includes(B.TAVERN)) return "Build a Tavern first.";
  if (mapHeroesOf(s, player).length >= MAX_HEROES) return `You already have ${MAX_HEROES} heroes on the map.`;
  if (visitingHero(s, w, o)) return GATE_TAKEN;
  if (s.players[player].resources[6] < HERO_COST) return `A hero costs ${HERO_COST} gold.`;
  // (Every hero of the map hired, imprisoned or banned already.)
  if (!tavernOffer(s, player, w.data.classTavernOdds).length) return "the tavern is empty";
  return null;
}

/** Why the player can't hire a hero at this Tavern on the map, beside their hero `h`; null when they can. */
export function cannotHireAt(s: AdventureState, w: World, h: Hero, player: number): string | null {
  if (hiringBanned(w, player)) return NO_HIRING;
  if (s.players[player].resources[6] < HERO_COST) return `Heroes cost ${HERO_COST} gold.`;
  if (mapHeroesOf(s, player).length >= MAX_HEROES) return "You can't have more than eight heroes on the map.";
  if (freeTileNear(w, h.x, h.y, h.z) < 0) return "There's no room for another hero here.";
  return null;
}

/**
 * A tavern's hero joins the player on a tile: one who retreated, surrendered or was dismissed comes back
 * as they were (one creature of their first stack if they kept no army), a new one with the slot's army;
 * the other slot's hero stays, and a new one takes the hired one's place (VCMI's HeroPoolProcessor::hireHero).
 */
export function hireFromTavern(s: AdventureState, w: World, player: number, slot: number, at: { x: number; y: number; z: number }): Hero {
  const type = s.players[player].tavern![slot];
  const back = s.heroes.find((x) => x.removed && x.retired && x.type === type);
  let h: Hero;
  if (back) {
    h = back;
    const army = tavernArmy(s, player, slot);
    Object.assign(h, { removed: false, retired: false, owner: player, ...at, boat: undefined, army });
  } else {
    h = makeHero(s, w.data, type, player, at.x, at.y, at.z, tavernArmy(s, player, slot));
    customizeHero(h, w.data, w.map.heroCustom?.[type]);
    s.heroes.push(h);
    startingKit(h);
    catchUpLevels(s, w, h);
  }
  startDay(w, s, h);
  h.mana = Math.max(h.mana ?? 0, maxMana(h));
  tavernHired(s, player, slot, w.data.classTavernOdds);
  return h;
}

export function hireHero(s: AdventureState, w: World, o: AdvObject, slot: number, player = o.owner): AdventureEvent[] {
  const why = cannotHire(s, w, o, player);
  if (why) throw new Refusal(why);
  const offer = tavernOffer(s, player, w.data.classTavernOdds);
  if (!offer.length) throw new Refusal("the tavern is empty");
  const type = offer[slot];
  if (type === undefined) throw new Refusal("no such hero in the tavern");
  // The hero appears in the town gate (the visitable tile).
  let gate: { x: number; y: number } | undefined;
  o.visit.forEach((b, i) => {
    for (let j = 0; j < 8; j++) if (b & (1 << j)) gate ??= { x: o.x + j - 7, y: o.y + i - 5 };
  });
  if (!gate) throw new Refusal("this town has no gate");
  const h = hireFromTavern(s, w, player, slot, { x: gate.x, y: gate.y, z: o.z });
  s.players[player].resources[6] -= HERO_COST;
  reveal(s, w, h.owner, h.x, h.y, h.z, heroSight(h));
  w.refresh(s);
  s.log.push(`${h.name} is hired in ${o.name ?? "the town"}.`);
  // (The new hero just appears: the original says nothing. Then it is in the town, as any hero that walked in.)
  return [{ e: "visit", hero: h.id, object: o.id, message: "" }, ...enterTown(s, w, h, o)];
}

/** Moves the town's garrison into the visiting hero where slots allow. */
export function takeGarrison(o: AdvObject, h: Hero) {
  const g = o.town!.garrison;
  g.forEach((slot, i) => {
    if (!slot) return;
    const same = h.army.findIndex((x) => x?.creature === slot.creature);
    const free = h.army.findIndex((x) => !x);
    if (same >= 0) h.army[same]!.count += slot.count;
    else if (free >= 0) h.army[free] = slot;
    else return;
    g[i] = null;
  });
}

/**
 * Is the hero at this object: on its entrance (a town's gate) or, as blocking objects are visited
 * from the tile before, right next to it.
 */
export function heroAtObject(w: World, h: Hero, o: AdvObject): boolean {
  const here = w.index(h.x, h.y, h.z);
  if (w.visitBy[here] === o.id + 1) return true;
  if (o.z !== h.z) return false;
  const v = visitTile(w, o);
  if (v < 0) return false;
  const vx = v % w.size;
  const vy = Math.floor(v / w.size) % w.size;
  return Math.abs(vx - h.x) <= 1 && Math.abs(vy - h.y) <= 1;
}

/** The object the hero stands at (its entrance, or beside it): what a market action is about. */
export function objectBeside(s: AdventureState, w: World, h: Hero): AdvObject | undefined {
  const on = s.objects[w.visitBy[w.index(h.x, h.y, h.z)] - 1];
  if (on) return on;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const i = w.index(h.x + dx, h.y + dy, h.z);
      const o = i >= 0 ? s.objects[w.visitBy[i] - 1] : undefined;
      if (o && !o.removed && !o.town) return o;
    }
  return undefined;
}

/** The object whose entrance the hero stands on (a town's gate, a mine's door...), if any. */
export function objectUnder(s: AdventureState, w: World, h: Hero): AdvObject | undefined {
  const i = w.index(h.x, h.y, h.z);
  const o = i >= 0 && w.visitBy[i] ? s.objects[w.visitBy[i] - 1] : undefined;
  return o && !o.removed && o.carriedBy === undefined && o.type !== Obj.BOAT ? o : undefined;
}

/** The player's hero (still in the game), or a refusal. */
export function yourHero(s: AdventureState, id: number, player: number): Hero {
  const h = s.heroes[id];
  if (!h || h.removed || h.owner !== player) throw new Refusal("not your hero");
  return h;
}

/** The player's town, or a refusal. */
export function yourTown(s: AdventureState, id: number, player: number): AdvObject {
  const o = s.objects[id];
  if (o?.town && o.owner >= 0 && allied(s, o.owner, player)) throw new Refusal(ALLYS_TOWN);
  if (!o?.town || o.owner !== player) throw new Refusal("not your town");
  return o;
}

/** Space: the hero visits again the object it stands on. */
export function revisit(s: AdventureState, w: World, heroId: number, player: number): AdventureEvent[] {
  const h = yourHero(s, heroId, player);
  if (h.garrison !== undefined) throw new Refusal("The hero is in the garrison.");
  const o = objectUnder(s, w, h);
  if (!o) throw new Refusal("nothing to visit here");
  return visit(s, w, h, o);
}

export function moveHero(s: AdventureState, w: World, heroId: number, target: number, steps?: number, throughGarrisons = false): AdventureEvent[] {
  const h = s.heroes[heroId];
  if (!h || h.removed) throw new Refusal("no such hero");
  // (The player's own garrisons walked through, not stopped at, when they asked: the route they were shown.)
  const through = throughGarrisons ? (i: number) => garrisonPass(w, s, h, i) : undefined;
  // A player's hero takes the route they were shown, over explored ground, when there is one.
  // (Only the route to the target is read: the search ends once it is settled, as Dijkstra's are final from then on. The
  // whole map searched for every step was a large share of the computer's time, 2026-12-01.)
  const there = (i: number) => i === target;
  let paths = findPaths(w, s, h, s.players[h.owner]?.controller === "human", through, false, there);
  let path = mapPathTo(paths, target);
  if (path.length < 2) path = mapPathTo((paths = findPaths(w, s, h, false, through, false, there)), target);
  if (path.length < 2) throw new Refusal("no path");
  if (paths.get(target)?.passOnly) throw new Refusal("can't stop there");

  const events: AdventureEvent[] = [];
  delete h.thenVisit;
  const walked = [path[0]];
  // The steps so far, shown before whatever stops or interrupts the walk.
  const showWalked = () => {
    if (walked.length > 1) events.push({ e: "move", hero: h.id, path: walked.slice() });
  };
  // Out of movement over water or an obstacle (Fly / Water Walk): back to the last solid ground.
  const settle = () => {
    while (walked.length > 1 && paths.get(walked[walked.length - 1])?.passOnly) walked.pop();
    const last = walked[walked.length - 1];
    [h.x, h.y] = [last % w.size, Math.floor(last / w.size) % w.size];
  };
  // (The heroes on the route the owner can't see yet (movement.ts unseenHero): the walk stops when one comes into sight.)
  const unseen = path.map((i) => unseenHero(w, s, h, i));
  for (let k = 1; k < path.length; k++) {
    // Walked as far as asked (and standing where a hero can stop: not over water or an obstacle).
    if (steps !== undefined && walked.length > steps && !paths.get(path[k - 1])?.passOnly) break;
    if (unseen.some((u, j) => u && j >= k && w.heroAt[path[j]] && isRevealed(s, h.owner, path[j]))) {
      settle();
      showWalked();
      return events;
    }
    const from = pos(w, path[k - 1]);
    const to = pos(w, path[k]);
    const price = stepPrice(w, s, h, from, to, h.movement);
    if (price < 0) break;
    // Aboard an airship: fly over everything; the last step, from a stop over clear land onto clear
    // land, is the landing (the airship stays where the hero stepped down).
    if (h.airship) {
      const land = k === path.length - 1 && !paths.get(path[k])?.passOnly && !paths.get(path[k - 1])?.passOnly;
      if (!land) {
        faceToward(h, to.x - from.x, to.y - from.y);
        h.movement -= price;
        [h.x, h.y] = [to.x, to.y];
        walked.push(path[k]);
        reveal(s, w, h.owner, h.x, h.y, h.z, heroSight(h));
        continue;
      }
    }
    // Over water or an obstacle (Fly / Water Walk) a hero can't stop, so it can't fight, visit or
    // meet anyone from there either: back to solid ground instead.
    if (k > 1 && paths.get(path[k - 1])?.passOnly && isStop(w, s, path[k]) && !landsIntoFight(w, s, path[k])) {
      settle();
      showWalked();
      return events;
    }
    // Another player's hero: attack it from here.
    const other = w.heroAt[path[k]] ? s.heroes[w.heroAt[path[k]] - 1] : undefined;
    // An ally's hero: no fight; the hero stops beside it and the two meet, as one's own do (heroes.thelazy.net Allies:
    // "A hero may give troops and artifacts to an ally he meets but cannot take them", "A hero may meet with an ally
    // and learn spells through the Scholar skill"; what may change hands is armies.ts `gives`). Not from over water
    // or an obstacle, where a hero can't stop.
    if (other && allied(s, other.owner, h.owner)) {
      const over = !!paths.get(path[k - 1])?.passOnly;
      settle();
      showWalked();
      if (!over) {
        scholarTrade(s, w, h, other);
        events.push({ e: "meet", hero: h.id, other: other.id });
      }
      return events;
    }
    if (other && other.owner !== h.owner) {
      // Over water or an obstacle (Fly / Water Walk) a hero can't stop, so can't attack from there either.
      if (paths.get(path[k - 1])?.passOnly) {
        settle();
        showWalked();
        return events;
      }
      faceToward(h, to.x - from.x, to.y - from.y);
      // The attack costs the step onto the other hero's tile, though the attacker stays where it is (the original's
      // and VCMI's blocking visit: the points go, the hero doesn't; A player, 2026-11-19).
      h.movement -= price;
      showWalked();
      events.push(...attackHero(s, w, h, other));
      return events;
    }
    if (other) {
      // One of our own heroes: stop beside them and meet (trade troops and artifacts).
      showWalked();
      walked.length = 1;
      if (other.owner === h.owner) {
        scholarTrade(s, w, h, other);
        events.push({ e: "meet", hero: h.id, other: other.id });
      }
      return events;
    }
    // Boarding a boat or coming ashore takes the rest of the day's movement.
    const boat = h.boat === undefined ? boatAt(w, s, path[k]) : undefined;
    const ashore = h.boat !== undefined && (h.airship || w.map.tiles[path[k]].terrain !== Terrain.WATER);
    if (boat || ashore) {
      faceToward(h, to.x - from.x, to.y - from.y);
      // The Admiral's Hat: what's left of the day carries over, scaled to the new pool.
      // Both pools as the day began, so swapping troops or boots on the way gains nothing (dayPool).
      const keep = hasBonus(h, "FREE_SHIP_BOARDING") ? (h.movement - price) / Math.max(1, dayPool(w, s, h, sailing(h))) : 0;
      if (boat) {
        h.boat = boat.id;
        boat.carriedBy = h.id;
        if (isAirship(boat)) h.airship = true;
        s.log.push(`${h.name} boards ${h.airship ? "an airship" : "a boat"}.`);
      } else {
        // The boat stays at the shore, where the hero left it.
        const b = s.objects[h.boat!];
        const v = visitOffset(b.visit) ?? [-1, 0];
        [b.x, b.y, b.z] = [from.x - v[0], from.y - v[1], from.z];
        b.dir = h.dir;
        delete b.carriedBy;
        // The player's boat now (Summon Boat calls it first).
        (b.data ??= {}).boatOf = h.owner;
        s.log.push(`${h.name} ${h.airship ? "lands" : "comes ashore"}.`);
        h.boat = undefined;
        delete h.airship;
      }
      [h.x, h.y] = [to.x, to.y];
      walked.push(path[k]);
      h.maxMovement = maxMovement(w, h);
      h.movement = Math.floor(keep * dayPool(w, s, h, sailing(h)));
      reveal(s, w, h.owner, h.x, h.y, h.z, heroSight(h));
      events.push({ e: "move", hero: h.id, path: walked });
      w.refresh(s);
      // Ashore in a monster's zone: it attacks, as on any step into it (before anything there fires).
      const watching = w.guardedBy[path[k]] ? s.objects[w.guardedBy[path[k]] - 1] : undefined;
      if (watching) {
        events.push(...meetMonster(s, w, h, watching));
        return events;
      }
      // A map event on the shore fires as the hero lands.
      const landed = w.visitable(s, path[k]);
      if (landed?.type === Obj.EVENT) events.push(...visit(s, w, h, landed));
      return events;
    }
    const obj = w.visitable(s, path[k]);
    // A hero walks onto an object's entrance (a town's gate, a windmill's door...) and visits it
    // there; monsters, pickups and the like are visited from the tile before (movement.ts blockVisit).
    // (A defended town of another player is fought from the tile before its gate: heldAgainst.)
    const steppable = (!obj || !w.blockedBy[path[k]] || entersToVisit(obj)) && !(obj && heldAgainst(s, h, obj));
    faceToward(h, to.x - from.x, to.y - from.y);
    h.movement -= price;
    if (steppable) {
      h.x = to.x;
      h.y = to.y;
      walked.push(path[k]);
      reveal(s, w, h.owner, h.x, h.y, h.z, heroSight(h));
    }
    // A map event (invisible) stops the walk only if it fires for this player. One on water fires only
    // for a boat: HotA 1.5.0 "Water events now won't trigger while passing over them using Fly or Water Walk".
    if (obj?.type === Obj.EVENT && !w.guardedBy[path[k]] && h.boat === undefined && w.map.tiles[path[k]].terrain === Terrain.WATER) continue;
    if (obj?.type === Obj.EVENT && !w.guardedBy[path[k]]) {
      const fired = visit(s, w, h, obj);
      if (!fired.length && k < path.length - 1) continue;
      showWalked();
      events.push(...fired);
      return events;
    }
    // One of the player's own garrisons on the way, not the walk's end (EXTRAS throughGarrisons): walked through.
    // (Its gate is visited from the tile before, so the hero steps onto it here, as the visit would, and on.)
    if (obj && through && k < path.length - 1 && through(path[k])) {
      if (!steppable) {
        [h.x, h.y] = [to.x, to.y];
        walked.push(path[k]);
        reveal(s, w, h.owner, h.x, h.y, h.z, heroSight(h));
      }
      continue;
    }
    if (obj || w.guardedBy[path[k]]) {
      showWalked();
      walked.length = 0;
      // A guarding monster attacks before anything in its zone can be visited.
      const guard = w.guardedBy[path[k]] ? s.objects[w.guardedBy[path[k]] - 1] : undefined;
      if (guard && guard !== obj) {
        // (What the hero came for is visited once the monster is out of the way: visitBehindGuard.)
        if (obj) h.thenVisit = obj.id;
        events.push(...meetMonster(s, w, h, guard), ...visitBehindGuard(s, w, h));
      } else if (obj) events.push(...visit(s, w, h, obj));
      return events;
    }
  }
  settle();
  if (walked.length > 1) events.push({ e: "move", hero: h.id, path: walked });
  return events;
}

/** A hero visits a map object (exported for tests). */

export const GRAIL_ARTIFACT = 2;

/** Daily resources from artifacts: [resource, amount] (Cornucopia: four of each rare resource). */
const RESOURCE_ARTIFACTS: Record<number, [number, number][]> = {
  109: [[4, 1]], 110: [[5, 1]], 111: [[1, 1]], 112: [[2, 1]], 113: [[3, 1]], 114: [[0, 1]],
  115: [[6, 1000]], 116: [[6, 750]], 117: [[6, 500]], 140: [[1, 4], [3, 4], [4, 4], [5, 4]],
};

/** Base creature -> its upgrade, from the towns' dwellings. */
export const UPGRADE_OF: Record<number, number> = Object.fromEntries(
  TOWNS.flatMap((t) => t?.creatures ?? []).filter(([base, up]) => base !== undefined && up !== undefined && base !== up).map(([base, up]) => [base, up]),
);

/** Scholar: meeting heroes teach each other spells up to level 2 / 3 / 4 (if the learner's Wisdom allows). */
function scholarTrade(s: AdventureState, w: World, a: Hero, b: Hero) {
  const level = Math.max(skillLevel(a.skills, "scholar"), skillLevel(b.skills, "scholar"));
  if (!level || !a.spells || !b.spells) return;
  for (const [from, to] of [[a, b], [b, a]] as const) {
    for (const id of from.spells!) {
      const sp = w.data.spells?.[id];
      if (!sp || to.spells!.includes(id) || sp.level > level + 1 || sp.level > 2 + skillLevel(to.skills, "wisdom")) continue;
      to.spells!.push(id);
      s.log.push(`${to.name} learns ${sp.name} from ${from.name}.`);
    }
  }
}

/**
 * What a player's kingdom makes in a day: mines (abandoned ones too, once cleared), towns, the
 * heroes' Estates, specialties and artifacts, and creatures that make resources (HotA's Kobolds),
 * in any army or garrison. The kingdom overview's total is its gold (VCMI's CKingdomInterface).
 */
export function dailyIncome(s: AdventureState, w: World, player: number): number[] {
  const out = [0, 0, 0, 0, 0, 0, 0];
  for (const o of s.objects) {
    if (o.removed || o.owner !== player) continue;
    if (o.type === Obj.MINE && o.subid < 7) out[o.subid] += MINE_INCOME[o.subid];
    const lost = abandonedMine(s, w, o);
    if (lost?.cleared) out[lost.resource] += MINE_INCOME[lost.resource];
    if (o.town) townIncome(o).forEach((n, i) => (out[i] += n));
  }
  for (const h of s.heroes) {
    if (h.removed || h.owner !== player) continue;
    out[6] += Math.floor(ESTATES[skillLevel(h.skills, "estates")] * skillFactor(h, "estates"));
    // Specialty income (e.g. 350 gold or a gem a day).
    specialtyIncome(h).forEach((n, i) => (out[i] += n));
    // Artifacts that make resources every day.
    for (const a of wornArtifacts(h)) for (const [r, n] of RESOURCE_ARTIFACTS[a] ?? []) out[r] += n;
    out[6] += bonus(h, "GENERATE_RESOURCE", "gold");
  }
  // Creatures that make resources (HotA Kobolds: a gold each a day), in any army or garrison.
  for (const a of ownedArmies(s, player))
    for (const x of a) {
      if (!x) continue;
      for (const b of w.creatures[x.creature]?.abilities ?? []) if (b.type === "GENERATE_RESOURCE") out[RESOURCES.includes(b.subtype ?? "") ? RESOURCES.indexOf(b.subtype!) : 6] += (b.val ?? 0) * x.count;
    }
  return out;
}

/** Every army a player owns: its heroes', its towns' garrisons, and the troops left in its mines and garrisons. */
function ownedArmies(s: AdventureState, player: number): (ArmySlot | null)[][] {
  return [
    ...s.heroes.filter((h) => !h.removed && h.owner === player).map((h) => h.army),
    ...s.objects.filter((o) => !o.removed && o.owner === player).map((o) => (o.town ? o.town.garrison : o.army)).filter((a): a is (ArmySlot | null)[] => !!a),
  ];
}

/** A new day: movement back, income, weekly growth; may end simultaneous turns. */
export function newDay(s: AdventureState, w: World): AdventureEvent[] {
  const events: AdventureEvent[] = [];
  s.day++;
  events.push({ e: "day", day: s.day });
  for (const h of s.heroes) {
    if (h.removed) continue;
    if (h.timed) {
      h.timed = h.timed.filter((b) => b.until >= s.day);
      for (const b of h.timed) b.active = b.from <= s.day;
      if (!h.timed.length) delete h.timed;
    }
    startDay(w, s, h);
    // Spell points: a night in a town with a mage guild refills them, else regeneration.
    const town = s.objects.find((o) => o.town && o.owner === h.owner && guildLevel(o) > 0 && w.visitBy[w.index(h.x, h.y, h.z)] === o.id + 1);
    // (Points above the maximum, from a Magic Spring or the Mana Vortex, stay until spent.)
    const mana = h.mana ?? 0;
    h.mana = town ? Math.max(mana, maxMana(h)) : mana >= maxMana(h) ? mana : Math.min(maxMana(h), mana + manaRegen(h));
    if (town) learnFromGuild(s, w, h, town);
  }
  // The Treasury's 10% is of the gold held as the week ended, before the new day's income (heroes.thelazy.net).
  if ((s.day - 1) % 7 === 0) weeklyTownSpecials(s);
  for (const p of s.players) {
    if (!p.alive) continue;
    dailyIncome(s, w, p.color).forEach((n, i) => (p.resources[i] += handicapped(p.handicap, n)));
    for (const o of s.objects) if (o.town && !o.removed && o.owner === p.color && Number(o.data?.loanDays ?? 0) > 0) o.data!.loanDays = Number(o.data!.loanDays) - 1;
  }
  for (const o of s.objects) if (o.town) o.town.builtToday = false;
  coverOfDarkness(s, (x, y, z) => w.index(x, y, z));
  // What a player's own heroes, towns and mines look at stays in sight (as VCMI: no hiding observed tiles).
  for (const p of s.players) if (p.revealed.length) revealOwned(s, w, p.color);
  events.push(...timedEvents(s, w));
  if ((s.day - 1) % 7 === 0) {
    for (const o of s.objects) if (o.town && !o.removed && hasSpecial(o, "dungeon", SPECIAL.s3)) rollPortal(s, w, o);
    // Map dwellings: flagged ones accumulate (HotA), the rest refill to one week's growth.
    for (const o of s.objects) if (o.type === REFUGEE_CAMP && !o.removed) rollRefugees(s, w, o);
    for (const o of s.objects) {
      if (!o.dwelling || o.removed || o.type === REFUGEE_CAMP) continue;
      const creatures = dwellingCreatures(o) ?? [];
      o.dwelling.available = creatures.map((c, i) => {
        const g = w.creatures[c]?.growth ?? 0;
        return o.owner >= 0 && ruleOn(s.rules, "dwellingStock") ? (o.dwelling!.available[i] ?? 0) + g : g;
      });
    }
    for (const p of s.players) if (p.alive) newTavernWeek(s, p.color, w.data.classTavernOdds);
    // Wandering monsters grow 10% a week (VCMI's CGCreature::newTurn: fractions kept), up to 9999 since AB (4000 in RoE; heroes.thelazy.net Wandering creature).
    for (const o of s.objects) {
      if (o.type !== Obj.MONSTER || o.removed || mapData(w, o).noGrowth || (o.amount ?? 1) >= 9999) continue;
      o.data ??= {};
      const power = Math.floor((Number(o.data.power) || (o.amount ?? 1) * 1000) * 1.1);
      o.data.power = power;
      o.amount = Math.min(9999, Math.floor(power / 1000));
    }
    proclaimWeek(s, w);
    // In HotA the plague halves the flagged map dwellings too (heroes.thelazy.net Plague).
    if (s.week?.month?.plague) for (const o of s.objects) if (o.dwelling && !o.removed && o.owner >= 0 && o.type !== REFUGEE_CAMP) o.dwelling.available = o.dwelling.available.map((n) => Math.floor(n / 2));
    weeklyTownGrowth(s, w);
    // Crystal Dragons in any army or garrison bring their owner 3 crystal a week (heroes.thelazy.net Crystal Dragon),
    // those guarding a mine or a garrison too (HotA 1.8.0 fixed SoD leaving them out).
    for (const p of s.players) {
      if (!p.alive) continue;
      if (ownedArmies(s, p.color).some((a) => a.some((x) => x && w.creatures[x.creature]?.abilities.some((b) => b.type === "SPECIAL_CRYSTAL_GENERATION")))) p.resources[4] += 3;
    }
    s.log.push(`Week ${(s.day - 1) / 7 + 1} begins: creatures grow in every dwelling.`);
  }
  s.ended = s.ended.map(() => false);
  s.log.push(`Day ${s.day}.`);
  if (s.turnMode === "simultaneous" && (playersInContact(s) || (s.simultaneousUntil !== undefined && s.day > s.simultaneousUntil))) {
    s.turnMode = "sequential";
    s.current = s.players.find((p) => p.alive)?.color ?? 0;
    s.log.push(playersInContact(s) ? "Rival heroes have met: from now on players take turns one at a time." : "Simultaneous turns are over: from now on players take turns one at a time.");
  }
  checkGameEnd(s, w);
  return events;
}

/** Are heroes of two different players within the contact distance? */
export function playersInContact(s: AdventureState): boolean {
  const heroes = s.heroes.filter((h) => !h.removed);
  for (const a of heroes) {
    for (const b of heroes) {
      if (a.owner >= b.owner || a.z !== b.z || allied(s, a.owner, b.owner)) continue;
      if (tileSpan(a, b) <= s.contactDistance) return true;
    }
  }
  return false;
}

/** Players still to finish the day in simultaneous mode. */
export function waitingFor(s: AdventureState): number[] {
  return s.players.filter((p) => p.alive && !s.ended[p.color]).map((p) => p.color);
}

/** Who is moving now: the current player, or in simultaneous turns everyone not yet done with the day. */
export function movingNow(s: AdventureState): number[] {
  return s.turnMode === "sequential" ? [s.current] : waitingFor(s);
}

/**
 * The day's turn order: the players by colour (Red, Blue, Tan...), "if there are computer players, they always have
 * their turns after all human players" (heroes.thelazy.net Time).
 */
export function turnSeats(s: AdventureState): number[] {
  return s.players.filter((p) => p.alive).sort((a, b) => +(a.controller !== "human") - +(b.controller !== "human") || a.color - b.color).map((p) => p.color);
}

export function endTurn(s: AdventureState, w: World, player: number): AdventureEvent[] {
  const events: AdventureEvent[] = [];
  if (s.turnMode === "simultaneous") {
    s.ended[player] = true;
    s.log.push(`${PLAYER_NAMES[player]} ends the day.`);
    if (waitingFor(s).length === 0) events.push(...newDay(s, w));
    return events;
  }
  const seats = turnSeats(s);
  const at = seats.indexOf(s.current);
  const next = seats[at + 1] ?? seats[0];
  if (at + 1 >= seats.length) events.push(...newDay(s, w));
  s.current = next;
  s.log.push(`${PLAYER_NAMES[next]} to move.`);
  events.push({ e: "turn", player: next });
  return events;
}
