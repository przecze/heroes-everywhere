// Heroes visiting what's on the map: towns, dwellings, mines, banks, shrines, chests, monsters,
// rewards and offers (rules.ts applies the actions that lead here).
import { withLearning } from "../specialty.ts";
import { spellAllowed } from "./bans.ts";
import { SPELL } from "../spells.ts";
import { visitTownSpecials } from "./townSpecials.ts";
import { type RewardCtx, grantReward, presetOf, visitRewardable } from "./rewardable.ts";
import { randInt } from "../rng.ts";
import { boatIfAtSea, customizeHero, heroArmy, heroesInUse, makeHero, randomHeroOf, startingKit, rollAggression } from "./heroFactory.ts";
import { experienceForLevel } from "./experience.ts";
import { boxReward, mapData, mapGarrisonArmy, randomArtifact, visitObject } from "./objects.ts";
import { effectivePrimary, giveArtifact, giveScroll, randomArtifactPool, takeArtifact, wornArtifacts } from "./artifacts.ts";
import { learnFromGuild, maxMana, stockGuild } from "./magic.ts";
import { SKILL_NAMES, skillLevel } from "../skills.ts";
import { maxMovement } from "./movement.ts";
import { type AdventureState, type AdvObject, type ArmySlot, type Component, type Hero, Obj, RESOURCE_NAMES, type TextRef } from "./types.ts";
import { Terrain, heroSight, MONOLITH_ONE_WAY_ENTRANCE, MONOLITH_ONE_WAY_EXIT, MONOLITH_TWO_WAY, SUBTERRANEAN_GATE, type World, isRevealed, reveal, revealFrom, revealOwned, teleportExits, visitTile } from "./world.ts";
import { catchUpLevels, fight, gainExperience, gainSkill, siege, startFight } from "./combat.ts";
import { garrisonHero } from "./town.ts";
import { B, SPECIAL, hasSpecial, townInfo } from "./buildings.ts";
import { offerCreatures } from "./offer.ts";
import { type AdventureEvent, ART_TIER, GRAIL_ARTIFACT, MAX_HEROES, PRIMARY_NAMES, REFUGEE_CAMP, SPECIAL_DWELLING, UPGRADE_OF, abandonedMine, allied, bankOf, dwellingGuards, dwellingOf, fillEmptyPortals, mapHeroesOf, rollPortal, rollRefugees } from "./rules.ts";
import { Refusal } from "../refusal.ts";
import { universityOffer } from "./trades.ts";
import { resumeScript, runScript } from "./scripts.ts";
import { lineText } from "../gameLines.ts";

import { visitBlackMarket, visitBorderGuard, visitGrave, visitHutOfMagi, visitKeymaster, visitLearningStone, visitLighthouse, visitMarket, visitMarketOfTime, visitObelisk, visitPrimaryShrine, visitQuest, visitService, visitTeleport, visitTeleportExit, visitTraining, visitUniversity, visitWeekly, visitWhirlpool } from "./visitPlaces.ts";

/** Objects players flag as theirs: towns, mines, dwellings, shipyards, garrisons, lighthouses... */
const FLAGGED = new Set([Obj.TOWN, Obj.MINE, Obj.ABANDONED_MINE, 17, 20, 33, 42, 87, 219]);

/** A hero at an object: the arguments every visit gets (`p` the hero's player). */
export interface Visit {
  s: AdventureState;
  w: World;
  h: Hero;
  o: AdvObject;
  p: AdventureState["players"][number];
}

export function visit(s: AdventureState, w: World, h: Hero, o: AdvObject): AdventureEvent[] {
  const p = s.players[h.owner];
  // An ally's town, mine, dwelling, shipyard or garrison: neither fought for nor taken.
  // (Nothing is said, as in the original: VCMI's CGMine / CGDwelling / CGLighthouse return at once.)
  if (o.owner >= 0 && allied(s, o.owner, h.owner) && FLAGGED.has(o.type)) {
    // An ally's town is entered as a guest: the guild teaches, the town's buildings give a visitor what they give, and
    // the town screen opens (heroes.thelazy.net Allies: "heroes can visit ally's town"; VCMI's CGTownInstance::onHeroVisit
    // calls heroVisitCastle for anyone who isn't an enemy). What the guest may do there: actions.ts, armies.ts `gives`.
    if (o.type === Obj.TOWN) return [...enterTown(s, w, h, o), { e: "town", hero: h.id, object: o.id }];
    // An ally's shipyard builds for them too (heroes.thelazy.net Shipyard: "can be used by the owner or an ally").
    if (o.type === Obj.SHIPYARD) return [{ e: "shipyard", hero: h.id, object: o.id }];
    // An ally's garrison lets the hero in and opens its window, to leave troops there (VCMI's CGGarrison::onHeroVisit:
    // a fight and a new owner only for enemies, showGarrisonDialog for everyone else; what moves is armies.ts `gives`).
    if (o.type === Obj.GARRISON || o.type === Obj.GARRISON2) return [...stepOnto(s, w, h, o), { e: "garrison", hero: h.id, object: o.id }];
    return [];
  }
  return (VISITS()[o.type] ?? visitOther)({ s, w, h, o, p });
}

/**
 * Each kind of object's visit, by object type. (Made on the first visit: rules.ts, which names some of the kinds,
 * imports this file, so its constants aren't there yet while this one loads.)
 */
let visits: Record<number, (v: Visit) => AdventureEvent[]> | undefined;
const VISITS = (): Record<number, (v: Visit) => AdventureEvent[]> =>
  (visits ??= {
    [Obj.RESOURCE]: visitResource,
    [Obj.TREASURE_CHEST]: visitChest,
    [Obj.CAMPFIRE]: visitCampfire,
    [220]: visitMineOrTown,
    [Obj.MINE]: visitMineOrTown,
    [Obj.TOWN]: visitMineOrTown,
    [Obj.MONSTER]: visitMonster,
    [Obj.ARTIFACT]: visitArtifact,
    [93]: visitScroll,
    [55]: visitWeekly,
    [112]: visitWeekly,
    [109]: visitWeekly,
    [32]: visitPrimaryShrine,
    [51]: visitPrimaryShrine,
    [23]: visitPrimaryShrine,
    [61]: visitPrimaryShrine,
    [100]: visitLearningStone,
    [4]: visitTraining,
    [47]: visitTraining,
    [107]: visitTraining,
    [SUBTERRANEAN_GATE]: visitTeleport,
    [MONOLITH_ONE_WAY_ENTRANCE]: visitTeleport,
    [MONOLITH_TWO_WAY]: visitTeleport,
    [MONOLITH_ONE_WAY_EXIT]: visitTeleportExit,
    [Obj.WHIRLPOOL]: visitWhirlpool,
    [42]: visitLighthouse,
    [99]: visitMarket,
    [221]: visitMarket,
    [104]: visitUniversity,
    [106]: visitService,
    [35]: visitService,
    [213]: visitService,
    [2]: visitService,
    [95]: visitService,
    [97]: visitService,
    [7]: visitBlackMarket,
    [REFUGEE_CAMP]: visitRefugeeCamp,
    [37]: visitHutOfMagi,
    [Obj.SHIPYARD]: visitShipyard,
    [SPECIAL_DWELLING]: visitDwelling,
    [17]: visitDwelling,
    [57]: visitObelisk,
    [10]: visitKeymaster,
    [9]: visitBorderGuard,
    [212]: visitGrave,
    [50]: visitMarketOfTime,
    [33]: visitGarrison,
    [219]: visitGarrison,
    [83]: visitQuest,
    [215]: visitQuest,
    [Obj.PANDORAS_BOX]: visitBoxOrEvent,
    [Obj.EVENT]: visitBoxOrEvent,
    [Obj.PRISON]: visitPrison,
  });

/** Obj.RESOURCE */
function visitResource({ s, w, h, o, p }: Visit): AdventureEvent[] {
  const amount = o.amount ?? 0;
  p.resources[o.subid] += amount;
  o.removed = true;
  s.log.push(`${h.name} picks up ${amount} ${RESOURCE_NAMES[o.subid]}.`);
  // A pile with its own text from the map is a window with that text (VCMI's CGResource: INFO
  // without a text, AUTO with one); without one it only shows in the info box.
  const said = mapData(w, o).message;
  if (typeof said === "string" && said)
    return [{ e: "pickup", hero: h.id, object: o.id, resource: o.subid, amount, own: true }, { e: "visit", hero: h.id, object: o.id, message: said, components: [{ kind: "resource", id: o.subid, amount }] }];
  return [{ e: "pickup", hero: h.id, object: o.id, resource: o.subid, amount }];
}

/** Obj.TREASURE_CHEST */
function visitChest({ s, w, h, o }: Visit): AdventureEvent[] {
  // 1000 gold or 500 experience (32%), 1500 or 1000 (32%), 2000 or 1500 (31%), else a treasure artifact.
  // (What the map chose: one of the three amounts, or the artifact, its own if it named one.)
  const pre = presetOf(w, o);
  const roll = pre ? [0, 40, 80, 99][pre.content] ?? 0 : randInt(s, 0, 99);
  if (roll >= 95) {
    o.removed = true;
    const id = pre?.artifact ?? randomArtifact(s, w, "T");
    if (id >= 0) giveArtifact(h, w.data.artifacts, id);
    const name = w.data.artifacts[id]?.name ?? "an artifact";
    s.log.push(`${h.name} opens a treasure chest: ${name}.`);
    return [{ e: "visit", hero: h.id, object: o.id, message: lineText({ file: "advevent", id: 145, args: [name] }), text: { file: "advevent", id: 145, args: [name] }, components: id >= 0 ? [{ kind: "artifact", id }] : [] }];
  }
  const tier = roll < 32 ? 0 : roll < 64 ? 1 : 2;
  const [gold, xp] = [[1000, 500], [1500, 1000], [2000, 1500]][tier];
  // The AI takes the gold (the fresh engine's main hero the experience: Hero.aiChestXp); A player chooses.
  if (s.players[h.owner]?.controller !== "human") return openChest(s, w, h, o, tier, h.aiChestXp ? 1 : 0);
  h.offer = { object: o.id, kind: "chest", cost: tier };
  return [{ e: "offer", hero: h.id, object: o.id, kind: "chest", cost: tier, text: lineText({ file: "advevent", id: 146 }), textRef: { file: "advevent", id: 146 }, components: [{ kind: "resource", id: 6, amount: gold }, { kind: "experience", amount: withLearning(h, xp) }] }];
}

/** Obj.CAMPFIRE */
function visitCampfire({ s, w, h, o, p }: Visit): AdventureEvent[] {
  // (What the map chose: its resource and amount, and its gold.)
  const pre = presetOf(w, o);
  // (The map keeps two resources and amounts; one of them the gold.)
  const chosen = pre ? [[pre.res, pre.amount], [pre.resB, pre.amountB]].filter(([r, n]) => r !== undefined && r >= 0 && n !== undefined) as [number, number][] : [];
  // Otherwise 4, 5 or 6 of a resource with as many hundred gold (VCMI's campfire: 4 + 400, 5 + 500, 6 + 600).
  const [res, amount] = chosen.find(([r]) => r !== 6) ?? [randInt(s, 0, 5), randInt(s, 4, 6)];
  const gold = chosen.find(([r]) => r === 6)?.[1] ?? amount * 100;
  p.resources[6] += gold;
  p.resources[res] += amount;
  o.removed = true;
  s.log.push(`${h.name} finds a campfire: ${gold} gold and ${amount} ${RESOURCE_NAMES[res]}.`);
  return [
    { e: "pickup", hero: h.id, object: o.id, resource: res, amount },
    { e: "visit", hero: h.id, object: o.id, message: lineText({ file: "advevent", id: 23 }), text: { file: "advevent", id: 23 }, components: [{ kind: "resource", id: res, amount }, { kind: "resource", id: 6, amount: gold }] },
  ];
}

/** 220, Obj.MINE, Obj.TOWN */
function visitMineOrTown({ s, w, h, o }: Visit): AdventureEvent[] {
  const lost = abandonedMine(s, w, o);
  // Troops a player left in a mine defend it (VCMI's CGMine: its garrison).
  const mineGuards = o.type !== Obj.TOWN && o.owner !== h.owner ? (o.army ?? []).filter((a): a is ArmySlot => !!a) : [];
  if ((lost && !lost.cleared) || mineGuards.length) {
    // A player is asked first: ADVEVENT 84 (the abandoned mine's Troglodytes), 187 (the owner's guards).
    const asked = h.offer?.kind === "attack" && h.offer.object === o.id;
    if (asked) delete h.offer;
    if (s.players[h.owner]?.controller === "human" && !asked) {
      h.offer = { object: o.id, kind: "attack", cost: 0 };
      const textRef: TextRef = { file: "advevent", id: lost && !lost.cleared ? 84 : 187 };
      return [{ e: "offer", hero: h.id, object: o.id, kind: "attack", cost: 0, text: lineText(textRef), textRef }];
    }
    if (lost && !lost.cleared) return startFight(s, w, h, o, lost.guards, "Abandoned Mine's guards");
    return fight(s, w, h, { name: "Mine's guards", stacks: mineGuards.map((g) => ({ ...g })), owner: o.owner >= 0 ? o.owner : undefined }, o.id);
  }
  if (o.owner === h.owner) {
    if (o.type === Obj.TOWN) {
      const grail = placeGrailBuilding(s, w, h, o);
      return [...grail, ...enterTown(s, w, h, o), { e: "town", hero: h.id, object: o.id }];
    }
    // One's own mine: the garrison window, to leave troops there or take them back (the original's).
    mapGarrisonArmy(w, o);
    return [{ e: "garrison", hero: h.id, object: o.id }];
  }
  if (o.town?.garrison.some((x) => x) || (o.town && garrisonHero(s, o))) return siege(s, w, h, o);
  return captureObject(s, w, h, o);
}

/** Obj.MONSTER */
function visitMonster({ s, w, h, o }: Visit): AdventureEvent[] {
  return meetMonster(s, w, h, o);
}

/** Obj.ARTIFACT */
function visitArtifact({ s, w, h, o }: Visit): AdventureEvent[] {
  o.removed = true;
  giveArtifact(h, w.data.artifacts, o.subid);
  const name = w.data.artifacts[o.subid]?.name ?? "an artifact";
  s.log.push(`${h.name} picks up ${name}.`);
  // The artifact's own line (ARTEVENT), with its picture.
  return [{ e: "visit", hero: h.id, object: o.id, message: lineText({ file: "artevent", id: o.subid }), text: { file: "artevent", id: o.subid }, components: [{ kind: "artifact", id: o.subid }] }];
}

/** 93 */
function visitScroll({ s, w, h, o }: Visit): AdventureEvent[] {
  // Spell Scroll: the hero can cast its spell while carrying it. A random one is never Town Portal or Water Walk (HotA).
  const spell = Number(mapData(w, o).spell ?? -1);
  // (A random map's scroll may name its spell's level, as the original's generator values them.)
  const level = Number(mapData(w, o).level ?? 0);
  const pool = (w.data.spells ?? []).filter((x) => x.id < 70 && x.level > 0 && (level ? x.level === level : x.level <= 3) && x.id !== SPELL.TOWN_PORTAL && x.id !== SPELL.WATER_WALK && spellAllowed(s, x.id));
  const sp = w.data.spells?.find((x) => x.id === spell) ?? (pool.length ? pool[randInt(s, 0, pool.length - 1)] : undefined);
  o.removed = true;
  w.refresh(s);
  if (sp) giveScroll(h, w.data.artifacts, sp.id);
  s.log.push(`${h.name} picks up a scroll of ${sp?.name ?? "magic"}.`);
  return [{ e: "visit", hero: h.id, object: o.id, message: `${h.name} found a Spell Scroll: {${sp?.name ?? "a spell"}}.`, ...(sp ? { text: { file: "advevent" as const, id: 135, args: [sp.name] }, components: [{ kind: "spell" as const, id: sp.id }] } : {}) }];
}













/** REFUGEE_CAMP */
function visitRefugeeCamp({ s, w, h, o }: Visit): AdventureEvent[] {
  if (!o.dwelling) rollRefugees(s, w, o);
  return [{ e: "dwelling", hero: h.id, object: o.id }];
}


/** Obj.SHIPYARD */
function visitShipyard({ s, w, h, o }: Visit): AdventureEvent[] {
  if (o.owner !== h.owner) {
    o.owner = h.owner;
    revealFrom(s, w, o);
    s.log.push(`${h.name} flags a shipyard.`);
  }
  return [{ e: "flag", object: o.id, owner: h.owner }, { e: "shipyard", hero: h.id, object: o.id }];
}

/** SPECIAL_DWELLING, 17 */
function visitDwelling({ s, w, h, o }: Visit): AdventureEvent[] {
  if (!dwellingOf(w, o)) return [{ e: "visit", hero: h.id, object: o.id, message: "This dwelling isn't implemented yet." }];
  const guards = dwellingGuards(s, w, o, h);
  if (!guards.length) return claimDwelling(s, w, h, o);
  // The original asks first (VCMI's CGDwelling::onHeroVisit, GENRLTXT 421); the computer just fights.
  const asked = h.offer?.kind === "attack";
  if (asked) delete h.offer;
  if (s.players[h.owner]?.controller !== "human" || asked) return startFight(s, w, h, o, guards, `${w.creatures[guards[0].creature]?.plural ?? "Dwelling"} guarding the dwelling`);
  const n = guards[0].count;
  const q = Math.max(0, [1, 5, 10, 20, 50, 100, 250, 500, 1000].findLastIndex((b) => n >= b));
  const plural = w.creatures[guards[0].creature]?.plural ?? "creatures";
  const textRef: TextRef = { file: "genrltxt", id: 421, args: [{ file: o.type === SPECIAL_DWELLING ? "crgen4" : "crgen1", id: o.subid }, { file: "arraytxt", id: 176 + 3 * q }, plural] };
  h.offer = { object: o.id, kind: "attack", cost: 0 };
  return [{ e: "offer", hero: h.id, object: o.id, kind: "attack", cost: 0, text: lineText(textRef), textRef }];
}






/** 33, 219 */
function visitGarrison({ s, w, h, o }: Visit): AdventureEvent[] {
  // Garrison: an enemy's or neutral one fights; your own lets you through.
  const guards = mapGarrisonArmy(w, o).filter((a): a is ArmySlot => !!a);
  if (o.owner !== h.owner && guards.length) return fight(s, w, h, { name: "Garrison", stacks: guards.map((g) => ({ ...g })), owner: o.owner >= 0 ? o.owner : undefined }, o.id);
  // In it: the garrison window, to leave guards or take them along.
  const window: AdventureEvent = { e: "garrison", hero: h.id, object: o.id };
  if (o.owner !== h.owner) {
    o.owner = h.owner;
    revealFrom(s, w, o);
    s.log.push(`${h.name} takes over the garrison.`);
    return [{ e: "flag", object: o.id, owner: h.owner }, ...stepOnto(s, w, h, o), window];
  }
  return [...stepOnto(s, w, h, o), window];
}


/** Obj.PANDORAS_BOX, Obj.EVENT */
function visitBoxOrEvent({ s, w, h, o }: Visit): AdventureEvent[] {
  const data = mapData(w, o);
  if (o.type === Obj.EVENT) {
    // Events fire for the players they're set for (bit mask), humans and maybe computers.
    const mask = typeof data.players === "number" ? data.players : 0xff;
    const human = s.players[h.owner].controller === "human";
    if (!(mask & (1 << h.owner)) || (!human && data.computer === false) || (human && data.human === false)) return [];
  }
  // A player is asked before opening a Pandora's Box (the original's line 14).
  if (o.type === Obj.PANDORAS_BOX && s.players[h.owner]?.controller === "human") {
    h.offer = { object: o.id, kind: "pandora", cost: 0 };
    return [{ e: "offer", hero: h.id, object: o.id, kind: "pandora", cost: 0, text: lineText({ file: "advevent", id: 14 }), textRef: { file: "advevent", id: 14 } }];
  }
  return openPandora(s, w, h, o, data);
}

/** Obj.PRISON */
function visitPrison({ s, w, h, o }: Visit): AdventureEvent[] {
  if (mapHeroesOf(s, h.owner).length >= MAX_HEROES) return [{ e: "visit", hero: h.id, object: o.id, message: `You already have ${MAX_HEROES} heroes; the prisoner stays.` , text: { file: "advevent", id: 103 } }];
  const data = mapData(w, o);
  const type = typeof data.hero === "number" && data.hero >= 0 ? data.hero : randomHeroOf(s, undefined, heroesInUse(s));
  o.removed = true;
  w.refresh(s);
  const gate = visitTile(w, o);
  const g = { x: gate % w.size, y: Math.floor(gate / w.size) % w.size };
  const freed = makeHero(s, w.data, type, h.owner, g.x, g.y, o.z, heroArmy(s, type), typeof data.name === "string" ? data.name : undefined);
  // The map's settings for the hero, then the prisoner's own: experience, skills, artifacts...
  customizeHero(freed, w.data, w.map.heroCustom?.[type], data);
  if (Array.isArray(data.army) && (data.army as { creature: number }[]).some((a) => a.creature >= 0))
    freed.army = Array.from({ length: 7 }, (_, slot) => {
      const a = (data.army as { slot: number; creature: number; count: number }[]).find((x) => x.slot === slot);
      return a && a.creature >= 0 ? { creature: a.creature, count: a.count } : null;
    });
  s.heroes.push(freed);
  startingKit(freed);
  catchUpLevels(s, w, freed);
  boatIfAtSea(s, w.data, w.map, freed);
  freed.mana = maxMana(freed);
  w.refresh(s);
  return [{ e: "visit", hero: h.id, object: o.id, message: lineText({ file: "advevent", id: 102 }), text: { file: "advevent", id: 102 } }];
}

/** Everything else: the configurable objects, HotA's traders and services, scenery. */
function visitOther({ s, w, h, o }: Visit): AdventureEvent[] {
  // HotA traders and services with their own windows: Skeleton Transformer, Junkman,
  // Warlock's Lab, Seafaring Academy, Altar of Mana, Town Gate.
  if ((o.type === 144 && [1, 7, 9].includes(o.subid)) || (o.type === 146 && [0, 2, 3].includes(o.subid))) {
    if (o.type === 146 && o.subid === 0) universityOffer(s, o, true);
    return [{ e: "market", hero: h.id, object: o.id }];
  }
  const configured = visitRewardable(s, w, rewardCtx(s, w), h, o);
  if (configured) return configured;
  const handled = visitObject(s, w, objectCtx(s, w), h, o);
  if (handled) return handled;
  const found = bankOf(s, o);
  if (found) {
    const def = found.def;
    // (The hero's player has been here now and knows how the bank stands: its "(Visited)" mark is for them.)
    const first = !o.scouted?.includes(h.owner);
    if (first) (o.scouted ??= []).push(h.owner);
    if (found.bank.cleared) {
      // Searching the dead's places again (VCMI's CBank, heroes.thelazy.net): nothing, and morale -1 until the next battle.
      if (def.revisitMorale) {
        h.temp ??= { morale: 0, luck: 0, from: [] };
        if (!h.temp.from.includes(o.type)) {
          h.temp.from.push(o.type);
          h.temp.morale -= 1;
        }
        const id: Record<number, number> = { 84: 120, 85: 123, 24: 42 };
        const message = def.empty ?? `The ${def.name} has already been plundered. Your army's morale drops.`;
        return [{ e: "visit", hero: h.id, object: o.id, message, ...(id[o.type] ? { text: { file: "advevent" as const, id: id[o.type] } } : {}), components: [{ kind: "morale", amount: -1 }] }];
      }
      // The empty Pyramid: luck -2 until the next battle (VCMI's pyramid.json), once.
      if (def.revisitLuck) {
        h.temp ??= { morale: 0, luck: 0, from: [] };
        const first = !h.temp.from.includes(o.type);
        if (first) {
          h.temp.from.push(o.type);
          h.temp.luck += def.revisitLuck;
        }
        return [{ e: "visit", hero: h.id, object: o.id, message: lineText({ file: "advevent", id: 107, args: [def.name] }), text: { file: "advevent", id: 107, args: [def.name] }, ...(first ? { components: [{ kind: "luck" as const, amount: def.revisitLuck }] } : {}) }];
      }
      // The Ruins' tower still shows the land around (heroes.thelazy.net: the shroud goes without a fight).
      const sight = def.levels[0].reveal;
      if (sight) reveal(s, w, h.owner, o.x, o.y, o.z, sight);
      if (def.empty) return [{ e: "visit", hero: h.id, object: o.id, message: def.empty }];
      return [{ e: "visit", hero: h.id, object: o.id, message: lineText({ file: "advevent", id: o.type === 63 ? 107 : 33, args: [def.name] }), text: { file: "advevent", id: o.type === 63 ? 107 : 33, args: [def.name] } }];
    }
    // A player is asked first, with the bank's own line (Shipwreck, Derelict Ship, Crypt, Dragon Utopia, Pyramid, HotA's).
    // (A computer too where it stands before the bank for the first time: once visited and not attacked, a bank tells
    // its guards (heroes.thelazy.net, Pirate Cavern: "the overall amount of creatures can be checked in the status bar by
    // hovering over an object already visited (not attacked) by a hero"), so a player looks and leaves; the computer
    // may as well (aiAct.ts asked). A bank it has been to it only comes back to for the fight.)
    if (s.players[h.owner]?.controller === "human" || first) {
      const own: Record<number, number> = { 85: 122, 24: 41, 84: 119, 25: 47, 63: 105 };
      h.offer = { object: o.id, kind: "attack", cost: 0 };
      const text = def.ask ?? `${def.name}: attack the guards?`;
      return [{ e: "offer", hero: h.id, object: o.id, kind: "attack", cost: 0, text, ...(def.ask ? {} : { textRef: { file: "advevent" as const, id: own[o.type] ?? 32, args: [def.name] } }) }];
    }
    return startFight(s, w, h, o, found.bank.guards, `${def.name} guards`);
  }
  return [{ e: "visit", hero: h.id, object: o.id, message: "Nothing happens… yet. This location isn't implemented." }];
}

export function claimDwelling(s: AdventureState, w: World, h: Hero, o: AdvObject): AdventureEvent[] {
  const events: AdventureEvent[] = [];
  if (o.owner !== h.owner) {
    o.owner = h.owner;
    revealFrom(s, w, o);
    s.log.push(`${h.name} flags a dwelling.`);
    events.push({ e: "flag", object: o.id, owner: h.owner });
    fillEmptyPortals(s, w, h.owner);
  }
  events.push({ e: "dwelling", hero: h.id, object: o.id });
  return events;
}

/** A free passable land tile next to (x, y). */
export function freeTileNear(w: World, x: number, y: number, z: number): number {
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const i = w.index(x + dx, y + dy, z);
    if (i >= 0 && !w.blocked(i) && !w.visitBy[i] && !w.heroAt[i] && w.map.tiles[i].terrain !== Terrain.WATER) return i;
  }
  return -1;
}

/** Uncovers every tile for a player (the Skyship). */
function revealAll(s: AdventureState, w: World, player: number) {
  const p = s.players[player];
  if (p) p.revealed = new Array(Math.ceil((w.levels * w.size * w.size) / 32)).fill(-1);
}

/** A hero bringing the Grail home builds the town's Grail structure. */
function placeGrailBuilding(s: AdventureState, w: World, h: Hero, o: AdvObject): AdventureEvent[] {
  const t = o.town;
  if (!t || t.built.includes(B.GRAIL)) return [];
  if (!takeArtifact(h, GRAIL_ARTIFACT)) return [];
  t.built.push(B.GRAIL);
  t.built.sort((a, b) => a - b);
  // The Aurora Borealis puts every spell in the Conflux's mage guild (on the levels it has).
  if (townInfo(o)?.faction === "conflux") stockGuild(s, w.data.spells ?? [], o);
  // The Skyship shows the whole world.
  if (townInfo(o)?.faction === "tower") revealAll(s, w, o.owner);
  s.log.push(`${h.name} brings the Grail to ${o.name ?? "the town"}.`);
  return [{ e: "visit", hero: h.id, object: o.id, message: `The townsfolk build a great monument to hold the Grail. ${o.name ?? "The town"} now earns 5000 more gold a day and its creatures grow faster.` }];
}

/** Moves the hero onto an object's tile (gates and garrisons you may pass). */
export function stepOnto(s: AdventureState, w: World, h: Hero, o: AdvObject): AdventureEvent[] {
  const gate = visitTile(w, o);
  if (gate < 0 || w.heroAt[gate]) return [];
  const from = w.index(h.x, h.y, h.z);
  [h.x, h.y] = [gate % w.size, Math.floor(gate / w.size) % w.size];
  h.movement = Math.max(0, h.movement - 100);
  reveal(s, w, h.owner, h.x, h.y, h.z, heroSight(h));
  w.refresh(s);
  return [{ e: "move", hero: h.id, path: [from, gate] }];
}

/** Lends the objects module the rules it needs. */
export function rewardCtx(s: AdventureState, w: World): RewardCtx {
  return {
    offerCreatures: (h, c, n) => offerCreatures(s, w, h, c, n),
    randomArtifact: (cls) => {
      // "TREASURE|MINOR": any of those classes.
      const tier = cls.split("|").map((c) => ART_TIER[c] ?? "").join("") || "T";
      const ids = randomArtifactPool(w.data.artifacts, tier, s.banned?.artifacts);
      return ids.length ? ids[randInt(s, 0, ids.length - 1)] : -1;
    },
    giveArtifact: (h, id) => {
      giveArtifact(h, w.data.artifacts, id);
      return w.data.artifacts[id]?.name ?? "an artifact";
    },
    gainExperience: (h, xp) => gainExperience(s, w, h, xp),
    gainSkill: (h, id, level) => gainSkill(s, w, h, id, level),
    skillName: (id) => SKILL_NAMES[id] ?? "skill",
  };
}

function objectCtx(s: AdventureState, w: World) {
  return {
    gainExperience: (h: Hero, xp: number) => gainExperience(s, w, h, xp),
    gainSkill: (h: Hero, id: number, level: number) => gainSkill(s, w, h, id, level),
    fightGuards: (h: Hero, o: AdvObject, guards: { creature: number; count: number }[], name: string) => startFight(s, w, h, o, guards, name),
    offerCreatures: (h: Hero, c: number, n: number) => offerCreatures(s, w, h, c, n),
  };
}

/** A Pandora's Box or event: its guards first (if any), else what's inside. */
function openPandora(s: AdventureState, w: World, h: Hero, o: AdvObject, data: Record<string, unknown>): AdventureEvent[] {
  const guards = ((data.guards as { creature: number; count: number }[] | undefined) ?? []).filter((g) => g.creature >= 0);
  if (guards.length && !o.data?.cleared) {
    // As the original (VCMI's CGPandoraBox / CGEvent): ADVEVENT 16
    // (an event's own words instead, if it has them), then the fight; the computer just fights.
    const custom = o.type === Obj.EVENT && typeof data.message === "string" && data.message ? data.message : "";
    const warn: AdventureEvent[] = h.owner >= 0 && s.players[h.owner]?.controller === "human"
      ? [{ e: "visit", hero: h.id, object: o.id, message: custom || lineText({ file: "advevent", id: 16 }), ...(custom ? {} : { text: { file: "advevent" as const, id: 16 } }) }]
      : [];
    return [...warn, ...startFight(s, w, h, o, guards, o.type === Obj.EVENT ? "Guards" : "Pandora's Box guards")];
  }
  return openBox(s, w, h, o, data);
}

/**
 * A Pandora's Box or event gives what's inside: a window for each kind of reward with the original's
 * line (ADVEVENT 175-188, VCMI's CGPandoraBox), the map's own words in the first one's place
 * (not after a fight: they came before it). An empty box says so (ADVEVENT 15).
 */
export function openBox(s: AdventureState, w: World, h: Hero, o: AdvObject, data: Record<string, unknown>, afterBattle = false): AdventureEvent[] {
  const pictures: Component[] = [];
  const got = boxReward(s, w, objectCtx(s, w), h, data, pictures);
  if (o.type === Obj.PANDORAS_BOX || data.removeAfterVisit !== false) o.removed = true;
  w.refresh(s);
  let custom = !afterBattle && typeof data.message === "string" && data.message ? data.message : "";
  const out: AdventureEvent[] = [];
  const say = (id: number, english: string, comps: Component[], args: (string | number)[] = [h.name]) => {
    if (!comps.length) return;
    out.push({ e: "visit", hero: h.id, object: o.id, message: custom || english, ...(custom ? {} : { text: { file: "advevent" as const, id, args } }), components: comps });
    custom = "";
  };
  const of = (...kinds: Component["kind"][]) => pictures.filter((c) => kinds.includes(c.kind));
  const signed = (kind: Component["kind"], sign: number) => pictures.filter((c) => c.kind === kind && "amount" in c && Math.sign(c.amount ?? 0) === sign);
  say(175, `${h.name} learns something.`, of("experience", "primary", "skill"));
  const spells = of("spell");
  say(spells.length > 1 ? 188 : 184, `${h.name} learns ${spells.length > 1 ? "spells" : "a spell"}.`, spells);
  say(177, `${h.name} gains magical energy.`, signed("mana", 1));
  say(176, `${h.name} loses magical energy.`, signed("mana", -1));
  say(179, `${h.name}'s spirits rise.`, signed("morale", 1));
  say(178, `${h.name}'s spirits drop.`, signed("morale", -1));
  say(181, `${h.name}'s luck increases.`, signed("luck", 1));
  say(180, `${h.name}'s luck takes a turn for the worse.`, signed("luck", -1));
  say(182, `${h.name} has lost treasure.`, signed("resource", -1));
  say(183, `${h.name} has found treasure.`, signed("resource", 1));
  say(183, `${h.name} has found treasure.`, of("artifact"));
  const troops = of("creature") as Extract<Component, { kind: "creature" }>[];
  if (troops.length) {
    const one = troops.length === 1 && troops[0].amount === 1;
    const names = troops.map((c) => (c.amount === 1 ? w.creatures[c.id]?.name : w.creatures[c.id]?.plural) ?? "creatures");
    const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
    say(one ? 185 : 186, `${one ? `A ${list} joins` : `${list} join`} ${h.name}'s army.`, troops, [list, h.name]);
  }
  // (HotA's movement points have no picture: said in English.)
  if (custom || (!out.length && got.length)) out.push({ e: "visit", hero: h.id, object: o.id, message: custom || `You receive: ${got.join(", ")}.` });
  else if (!out.length && o.type === Obj.PANDORAS_BOX) out.push({ e: "visit", hero: h.id, object: o.id, message: lineText({ file: "advevent", id: 15 }), text: { file: "advevent", id: 15 } });
  // HotA 1.8: then the script it runs.
  const script = data.script as { id: number } | undefined;
  return script ? [...out, ...runScript(s, w, "hero", script.id, h.owner, { hero: h, object: o })] : out;
}

const armyStrength = (w: World, army: (ArmySlot | null)[]) => army.reduce((a, x) => a + (x ? x.count * (w.creatures[x.creature]?.fightValue ?? 0) : 0), 0);
const monsterStrength = (w: World, o: AdvObject) => Math.max(1, (o.amount ?? 1) * (w.creatures[o.subid]?.fightValue ?? 1));

/**
 * Splits a wandering monster into battle stacks as the original (VCMI's CGCreature): more stacks the
 * weaker the hero's army is next to theirs, one more or fewer by the tile (or as the map's HotA
 * setting says), the creatures dealt out evenly, and the middle stack sometimes upgraded.
 */
export function splitMonster(s: AdventureState, w: World, h: Hero | undefined, o: AdvObject): ArmySlot[] {
  const data = mapData(w, o);
  const amount = o.amount ?? 1;
  const setting = Number(data.stacksCount ?? -1);
  let n = setting;
  if (setting <= 0) {
    const ratio = (h ? armyStrength(w, h.army) : 0) / monsterStrength(w, o);
    n = ratio < 0.5 ? 7 : ratio < 0.67 ? 6 : ratio < 1 ? 5 : ratio < 1.5 ? 4 : ratio < 2 ? 3 : 2;
    // HotA's average (-3), one fewer (-2) and one more (0); else the tile's hash decides (VCMI's numbers).
    if (setting === -2) n -= 1;
    else if (setting === 0) n += 1;
    else if (setting !== -3) {
      const r1 = (Math.imul(1550811371, o.x) + Math.imul(3359066809 | 0, o.y) + Math.imul(1943276003, o.z) + (3174620878 | 0)) >>> 0;
      const r4 = (((r1 >>> 16) & 0x7fff) % 100) + 1;
      if (r4 <= 20) n -= 1;
      else if (r4 >= 80) n += 1;
    }
  }
  n = Math.max(1, Math.min(n, amount, 7));
  const m = Math.floor(amount / n);
  const big = n - (n * (m + 1) - amount);
  const stacks = Array.from({ length: n }, (_, i) => ({ creature: o.subid, count: i < big ? m + 1 : m }));
  // The upgraded stack: always, never, or by the tile (HotA's setting; -1 as the original).
  const upgraded = Number(data.upgradedStack ?? -1);
  const byTile = Math.floor(2992.911117 * o.x + 14174.264968 * o.y + 5325.181015 * o.z + 32788.72792) % 32768 % 100 < 50;
  const up = UPGRADE_OF[o.subid];
  if (n > 1 && up !== undefined && w.creatures[up] && (upgraded === 1 || (upgraded === -1 && byTile))) stacks[Math.floor(n / 2)].creature = up;
  return stacks;
}

/**
 * How wandering monsters take a hero (heroes.thelazy.net Wandering creature): the army's strength
 * (weighed by the hero's Attack and Defense) against theirs, Diplomacy and kinship decide whether
 * they fight, flee or join. `allowJoin` false: what they do once their offer was turned down.
 */
export function monsterReaction(s: AdventureState, w: World, h: Hero, o: AdvObject, allowJoin = true): { kind: "fight" | "join" | "pay" | "flee"; cost: number } {
  if (!w.creatures[o.subid]) return { kind: "fight", cost: 0 };
  o.data ??= {};
  o.data.aggression ??= rollAggression(s, mapData(w, o));
  return reactionTo(s, w, h, o, Number(o.data.aggression), allowJoin);
}

/** What the monster would do (for Visions): undefined while its aggression isn't rolled yet. */
export function monsterIntent(s: AdventureState, w: World, h: Hero, o: AdvObject): ReturnType<typeof monsterReaction> | undefined {
  const a = o.data?.aggression ?? mapData(w, o).aggression;
  return a === undefined || !w.creatures[o.subid] ? undefined : reactionTo(s, w, h, o, Number(a), true);
}

function reactionTo(s: AdventureState, w: World, h: Hero, o: AdvObject, character: number, allowJoin: boolean): ReturnType<typeof monsterReaction> {
  const data = mapData(w, o);
  const c = w.creatures[o.subid];
  const [att, def] = effectivePrimary(h);
  // HotA's Diplomat's Cloak makes the army look three times as strong to them (heroes.thelazy.net).
  const cloak = wornArtifacts(h).includes(141) ? 3 : 1;
  const rel = (Math.sqrt((1 + 0.05 * att) * (1 + 0.05 * def)) * armyStrength(w, h.army) * cloak) / monsterStrength(w, o);
  const power = rel >= 7 ? 11 : rel >= 1 ? Math.floor(2 * (rel - 1)) : rel >= 0.5 ? -1 : rel >= 0.333 ? -2 : -3;
  // Kinship: the hero leads the same creature (or its upgrade / base).
  const kin = new Set([c.id, UPGRADE_OF[c.id], ...Object.entries(UPGRADE_OF).filter(([, up]) => up === c.id).map(([base]) => Number(base))]);
  let same = 0;
  let total = 0;
  for (const x of h.army) if (x) (kin.has(x.creature) && (same += x.count), (total += x.count));
  const sympathy = (same ? 1 : 0) + (same * 2 > total ? 1 : 0);
  // Diplomacy counts its level, 0 (none) to 3 (expert); the easiest difficulty adds one, up to 3 (VCMI's
  // CGCreature::takenAction, the original's code). The wiki's simplified table (heroes.thelazy.net Wandering creature:
  // Diplomacy 1-4, gold at D+S+2) was used 11-04 to 11-20 and made monsters join, and ask gold of heroes without the
  // skill, more than in HotA: two players' notes (2026-11-04 "the hero uses Diplomacy he hasn't got", 2026-11-18 "they
  // join more often than in HotA"); The owner 2026-11-20: "fix to the vcmi rule". docs/vcmi-rules-audit.md has the row.
  const diplomacy = Math.min(3, skillLevel(h.skills, "diplomacy") + (s.difficulty === 0 ? 1 : 0));
  const charisma = power + diplomacy + sympathy;
  if (charisma < character) return { kind: "fight", cost: 0 };
  // Won over: they join for free when diplomacy and sympathy reach their mood, for gold when twice
  // the diplomacy does (so without Diplomacy only kin or easy-going stacks come, never for gold). HotA: a share of
  // them may join (0: none), or only for gold.
  if (allowJoin && !data.noJoin && Number(data.joiningPercentage ?? 100) > 0) {
    if (!data.joinOnlyForMoney && diplomacy + sympathy + 1 >= character) return { kind: "join", cost: 0 };
    if (diplomacy * 2 + sympathy + 1 >= character) return { kind: "pay", cost: c.cost[6] * (o.amount ?? 1) };
  }
  // Not joining (or turned down), they run when clearly outmatched, else fight (C = M fights).
  if (charisma > character && !data.neverFlees) return { kind: "flee", cost: 0 };
  return { kind: "fight", cost: 0 };
}

/** What a monster leaves the hero who beats (or wins over) it: the map's resources and artifact. */
export function monsterReward(s: AdventureState, w: World, h: Hero, o: AdvObject): AdventureEvent[] {
  const data = mapData(w, o);
  const artifact = Number(data.artifact ?? -1);
  const reward = { resources: data.resources, artifacts: artifact >= 0 ? [artifact] : [] };
  const pictures: Component[] = [];
  const got = boxReward(s, w, objectCtx(s, w), h, reward, pictures);
  // "%s has found treasure." (VCMI's CGCreature::giveReward) with what it was.
  return got.length ? [{ e: "visit", hero: h.id, object: o.id, message: lineText({ file: "advevent", id: 183, args: [h.name] }), text: { file: "advevent", id: 183, args: [h.name] }, components: pictures }] : [];
}

/** A hero runs into wandering monsters: the map's message, then a fight or an offer the player answers (the AI at once). */
export function meetMonster(s: AdventureState, w: World, h: Hero, o: AdvObject): AdventureEvent[] {
  const said = mapData(w, o).message;
  const message: AdventureEvent[] = typeof said === "string" && said ? [{ e: "visit", hero: h.id, object: o.id, message: said }] : [];
  return [...message, ...monsterOffer(s, w, h, o, monsterReaction(s, w, h, o))];
}

function monsterOffer(s: AdventureState, w: World, h: Hero, o: AdvObject, r: ReturnType<typeof monsterReaction>): AdventureEvent[] {
  if (r.kind === "fight") return startFight(s, w, h, o);
  const offer = { object: o.id, kind: r.kind, cost: r.cost };
  if (s.players[h.owner]?.controller !== "human") {
    // The AI takes free or affordable joiners when there's room, and lets runaways go.
    const room = h.army.some((x) => !x || x.creature === o.subid);
    const accept = r.kind === "flee" ? false : room && s.players[h.owner].resources[6] >= r.cost;
    return resolveOffer(s, w, h, o, offer, accept);
  }
  h.offer = offer;
  // How many would come (HotA: the map's share of them), told in the question with their picture.
  const joins = r.kind === "flee" ? {} : { count: joiningCount(w, o), components: [{ kind: "creature" as const, id: o.subid, amount: joiningCount(w, o) }] };
  return [{ e: "offer", hero: h.id, object: o.id, kind: r.kind, cost: r.cost, ...joins }];
}

/** How many of a wandering stack join: HotA's map share of them (the price is for all), at least one. */
export function joiningCount(w: World, o: AdvObject): number {
  return Math.max(1, Math.floor(((o.amount ?? 1) * Number(mapData(w, o).joiningPercentage ?? 100)) / 100));
}

/** Opens a treasure chest of the given tier: the gold (choice 0) or the experience (1). */
function openChest(s: AdventureState, w: World, h: Hero, o: AdvObject, tier: number, choice: number): AdventureEvent[] {
  const [gold, xp] = [[1000, 500], [1500, 1000], [2000, 1500]][tier] ?? [1000, 500];
  o.removed = true;
  w.refresh(s);
  if (choice === 1) {
    s.log.push(`${h.name} shares out a treasure chest: ${xp} experience.`);
    gainExperience(s, w, h, xp);
    return [{ e: "pickup", hero: h.id, object: o.id, resource: 6, amount: 0 }];
  }
  s.players[h.owner].resources[6] += gold;
  s.log.push(`${h.name} opens a treasure chest: ${gold} gold.`);
  return [{ e: "pickup", hero: h.id, object: o.id, resource: 6, amount: gold }];
}

/**
 * What the Arena (+2 Attack or Defense, free) and the Schools of Magic (+1 Power or Knowledge) and
 * War (+1 Attack or Defense), 1000 gold each, teach.
 */
export function training(o: AdvObject): { name: string; skills: [number, number]; amount: number; cost: number } {
  if (o.type === 4) return { name: "Arena", skills: [0, 1], amount: 2, cost: 0 };
  if (o.type === 47) return { name: "School of Magic", skills: [2, 3], amount: 1, cost: 1000 };
  return { name: "School of War", skills: [0, 1], amount: 1, cost: 1000 };
}

/** Arena / School of Magic / School of War: the chosen primary skill (0-3). */
export function trainAt(s: AdventureState, h: Hero, o: AdvObject, skill: number): AdventureEvent[] {
  const { name, skills, amount: n, cost } = training(o);
  if (!skills.includes(skill)) throw new Refusal("not taught here");
  const p = s.players[h.owner];
  if (p.resources[6] < cost) throw new Refusal(`It costs ${cost} gold.`);
  p.resources[6] -= cost;
  (o.visitors ??= []).push(h.id);
  h.primary[skill] += n;
  s.log.push(`${h.name} trains at the ${name}: +${n} ${PRIMARY_NAMES[skill]}.`);
  // (No window after the choice, as in the original: the hero's skill shows it.)
  return [];
}

export function resolveOffer(s: AdventureState, w: World, h: Hero, o: AdvObject, offer: NonNullable<Hero["offer"]>, accept: boolean, option?: number): AdventureEvent[] {
  // A map script's question (or its quest's "accept?"): the answer, then the rest of the script.
  if (offer.kind === "script") return resumeScript(s, w, h, accept, option);
  if (offer.kind === "primary") return accept && option !== undefined ? trainAt(s, h, o, option) : [];
  if (offer.kind === "ask") return accept ? grantReward(s, w, rewardCtx(s, w), h, o, offer.cost, true) : [];
  // A Pandora's Box: yes opens it (its guards first).
  if (offer.kind === "pandora") return accept ? openPandora(s, w, h, o, mapData(w, o)) : [];
  // A creature bank: yes means the fight with its guards.
  if (offer.kind === "attack") {
    if (dwellingOf(w, o) || o.type === Obj.MINE || o.type === 220) {
      if (!accept) return [];
      h.offer = offer;
      return visit(s, w, h, o);
    }
    const found = bankOf(s, o);
    return accept && found && !found.bank.cleared ? startFight(s, w, h, o, found.bank.guards, `${found.def.name} guards`) : [];
  }
  // Treasure chest: option 0 the gold, 1 the experience (cancelling leaves the chest).
  if (offer.kind === "chest") return accept ? openChest(s, w, h, o, offer.cost, option === 1 ? 1 : 0) : [];
  // An object that asks first (Witch Hut, Scholar, Cartographer): yes means the visit itself. A Scholar turned down
  // goes all the same (heroes.thelazy.net Scholar (Adventure Map): "Rejecting a skill still causes the Scholar to
  // disappear").
  if (offer.kind === "confirm") {
    if (accept) return (visitObject(s, w, objectCtx(s, w), h, o, true) ?? []) as AdventureEvent[];
    if (o.type === 81) {
      o.removed = true;
      w.refresh(s);
    }
    return [];
  }
  // A finished quest (or a Border Guard with its key): yes goes ahead with the visit.
  if (offer.kind === "quest") {
    if (!accept) return [];
    h.offer = offer;
    return visit(s, w, h, o);
  }
  const c = w.creatures[o.subid];
  if (offer.kind === "flee") {
    if (accept) return startFight(s, w, h, o);
    o.removed = true;
    o.beatenBy = h.owner;
    w.refresh(s);
    s.log.push(`The ${c?.plural ?? "monsters"} flee.`);
    // (Let go, they just leave: VCMI's CGCreature::fleeDecision says nothing.)
    return [];
  }
  const gold = s.players[h.owner].resources;
  // Turned down (or too dear: "You don't have enough gold!"), they run if they would anyway, else
  // they take it as an insult and attack (VCMI's joinDecision).
  if (!accept || gold[6] < offer.cost) {
    const poor: AdventureEvent[] = accept ? [{ e: "visit", hero: h.id, object: o.id, message: lineText({ file: "genrltxt", id: 29 }), text: { file: "genrltxt", id: 29 } }] : [];
    if (monsterReaction(s, w, h, o, false).kind === "flee") return [...poor, ...monsterOffer(s, w, h, o, { kind: "flee", cost: 0 })];
    const insult: AdventureEvent = { e: "visit", hero: h.id, object: o.id, message: lineText({ file: "advevent", id: 87 }), text: { file: "advevent", id: 87 } };
    return [...poor, insult, ...startFight(s, w, h, o)];
  }
  // HotA: only the map's share of them joins (the price is for all).
  const joining = joiningCount(w, o);
  // No room: they wait in the original's garrison window for the player to make some.
  if (s.players[h.owner]?.controller !== "human" && !h.army.some((x) => !x || x.creature === o.subid)) throw new Refusal("There's no room in the army for them.");
  gold[6] -= offer.cost;
  const full = !offerCreatures(s, w, h, o.subid, joining);
  o.removed = true;
  o.beatenBy = h.owner;
  h.maxMovement = maxMovement(w, h);
  w.refresh(s);
  if (full) return monsterReward(s, w, h, o);
  s.log.push(`${joining} ${c?.plural ?? "creatures"} join ${h.name}.`);
  // (They just join: VCMI's CGCreature::joinDecision says nothing more.)
  return monsterReward(s, w, h, o);
}

/**
 * Is this another player's town with someone to fight in it (troops in the garrison or a hero up there)? Such a town is
 * attacked from the tile before its gate: the step is paid for, the hero stays outside, and after a won siege the town
 * is the attacker's but the hero still has to walk in (the original's rule; VCMI's CGTownInstance blocks the visit
 * while passableFor is false, and its tracker notes that in H3 "our hero does not even need to enter the town" to
 * flag it; A player, 2026-11-19). An empty town is walked into and taken, as before.
 */
export function heldAgainst(s: AdventureState, h: Hero, o: AdvObject): boolean {
  if (!o.town || o.owner === h.owner || (o.owner >= 0 && allied(s, o.owner, h.owner))) return false;
  return o.town.garrison.some((x) => x) || !!garrisonHero(s, o);
}

/**
 * The visit a watching monster interrupted (Hero.thenVisit), once that monster is dealt with and the hero still
 * stands: the mine is flagged, the windmill visited. Nothing while the fight or the monster's question is still on;
 * another monster watching the same spot comes first.
 */
export function visitBehindGuard(s: AdventureState, w: World, h: Hero): AdventureEvent[] {
  if (h.thenVisit === undefined) return [];
  if (h.offer || Object.values(s.battles).some((pb) => pb.hero === h.id)) return [];
  const o = s.objects[h.thenVisit];
  delete h.thenVisit;
  if (h.removed || !o || o.removed) return [];
  w.refresh(s);
  const at = w.index(h.x, h.y, h.z);
  // (Where the hero stands, or the entrance it faces from the tile before.)
  const tile = w.visitBy[at] === o.id + 1 ? at : visitTile(w, o);
  if (tile < 0 || Math.abs((tile % w.size) - h.x) > 1 || Math.abs((Math.floor(tile / w.size) % w.size) - h.y) > 1) return [];
  const guard = w.guardedBy[tile] ? s.objects[w.guardedBy[tile] - 1] : undefined;
  if (guard && guard !== o) {
    h.thenVisit = o.id;
    return [...meetMonster(s, w, h, guard), ...visitBehindGuard(s, w, h)];
  }
  return visit(s, w, h, o);
}

/** A town or mine changes hands. */
export function captureObject(s: AdventureState, w: World, h: Hero, o: AdvObject): AdventureEvent[] {
  o.owner = h.owner;
  o.taken = s.taken = (s.taken ?? 0) + 1;
  revealOwned(s, w, h.owner);
  s.log.push(`${h.name} claims ${o.type === Obj.TOWN ? o.name ?? "a town" : `${/^[AEIOU]/.test(RESOURCE_NAMES[o.subid] ?? "") ? "an" : "a"} ${RESOURCE_NAMES[o.subid] ?? ""} mine`}.`);
  const out: AdventureEvent[] = [{ e: "flag", object: o.id, owner: h.owner }];
  // A mine: the original's line for it (MINEEVNT, by resource) and what it gives each day.
  if (o.type === 53 || o.type === 220) {
    const res = o.type === 53 ? o.subid : Number(mapData(w, o).resource ?? o.data?.resource ?? 0);
    const daily = res === 6 ? 1000 : res === 0 || res === 2 ? 2 : 1;
    out.push({ e: "visit", hero: h.id, object: o.id, message: lineText({ file: "mineevnt", id: res }), text: { file: "mineevnt", id: res }, components: [{ kind: "income", id: res, amount: daily }] });
  }
  // A town: the hero goes in, as the original's (its guild's spells learnt, the town screen opened; The owner, 2026-10-26).
  if (o.type === Obj.TOWN && o.town) {
    // One Capitol to a kingdom: the captured town's falls to a City Hall when the new owner has one already (VCMI's
    // CGTownInstance::removeCapitols; a 2026-11-02 note: "you cannot have two Capitols").
    const t = o.town;
    if (t.built.includes(B.CAPITOL) && s.objects.some((x) => x !== o && !x.removed && x.owner === h.owner && x.town?.built.includes(B.CAPITOL))) {
      t.built = t.built.filter((b) => b !== B.CAPITOL);
      if (!t.built.includes(B.CITY_HALL)) t.built.push(B.CITY_HALL);
      s.log.push(`${o.name ?? "The town"}'s Capitol falls: one Capitol to a kingdom.`);
    }
    // A Portal of Summoning draws on its new owner's dwellings now (VCMI's setPortalDwelling on capture).
    if (hasSpecial(o, "dungeon", SPECIAL.s3)) rollPortal(s, w, o);
    // The hero that walked into an empty town is in it: the guild's spells learnt, the town screen opened. One that
    // took it in a siege stands before the gate still (heldAgainst) and has yet to walk in; the town is told as taken
    // (the screen may open for a look, EXTRAS openTakenTown, with nobody visiting).
    if (w.visitBy[w.index(h.x, h.y, h.z)] === o.id + 1) out.push(...enterTown(s, w, h, o), { e: "town", hero: h.id, object: o.id });
    else out.push({ e: "townTaken", hero: h.id, object: o.id });
  }
  return out;
}

/**
 * A hero comes into its own town, however it got there (walked in, was hired there, took the town, came by Castle Gate
 * or Town Portal): the guild's spells are learnt and the town's buildings give what they give a visitor (Wall of
 * Knowledge and its kin once per hero, the Stables, the Mystic Pond...), each with its message. VCMI's
 * visitCastleObjects, called from every one of these; a 2026-11-13 note: "Wall of wisdom doesn't trigger on new hero".
 */
export function enterTown(s: AdventureState, w: World, h: Hero, o: AdvObject): AdventureEvent[] {
  learnFromGuild(s, w, h, o);
  const gifts = visitTownSpecials(s, o, h, { maxMana, gainExperience: (x, xp) => gainExperience(s, w, x, xp) });
  for (const g of gifts) s.log.push(g.message.replace(/[{}]/g, "").replace(/\n+/g, " "));
  h.maxMovement = maxMovement(w, h);
  return gifts.map((g) => ({ e: "visit" as const, hero: h.id, object: o.id, ...g }));
}

export { experienceForLevel };
export { MAX_LEVEL } from "./experience.ts";

/**
 * Monoliths' exits in turn (Player.cyclicPortals, beyond HotA): the next exit of the colour after the one taken last,
 * in their order on the map (level, row, column), skipping one a hero stands on. Null: the original's random pick.
 * (`on`: the switch as asked, for the map's lines before any move carried it.)
 */
export function portalTurn(s: AdventureState, w: World, player: number, o: AdvObject, exits: AdvObject[], on = !!s.players[player]?.cyclicPortals): { exit: AdvObject; key: string; at: number } | null {
  if (!on || o.type === SUBTERRANEAN_GATE || exits.length < 2) return null;
  const key = portalChannel(o);
  const order = exits.map((x) => ({ x, at: w.index(x.x, x.y, x.z) })).sort((a, b) => a.at - b.at);
  const last = s.players[player]?.portalLast?.[key] ?? -1;
  const from = Math.max(0, order.findIndex((e) => e.at > last));
  for (let k = 0; k < order.length; k++) {
    const e = order[(from + k) % order.length];
    const to = visitTile(w, e.x);
    if (to >= 0 && !w.heroAt[to]) return { exit: e.x, key, at: e.at };
  }
  return { exit: order[from].x, key, at: order[from].at };
}

/** A monolith's colour, as its exits' "type:subid" (one-way entrances lead to the exits of their colour). */
export const portalChannel = (o: AdvObject): string => `${o.type === MONOLITH_ONE_WAY_ENTRANCE ? MONOLITH_ONE_WAY_EXIT : o.type}:${o.subid}`;

/**
 * Where a teleport leads and what leads to it, of what `player` has explored (EXTRAS portalLinks): a monolith's
 * exits (two-way: they lead back too), a one-way exit's entrances, a gate's other end; `next`: the exit its heroes
 * take next with the exits in turn on. Null for anything else.
 */
export function portalLinks(s: AdventureState, w: World, player: number, o: AdvObject, cyclic: boolean): { exits: AdvObject[]; entrances: AdvObject[]; next?: AdvObject; total: number } | null {
  const known = (x: AdvObject) => isRevealed(s, player, w.index(x.x, x.y, x.z)) || isRevealed(s, player, visitTile(w, x));
  if (o.type === MONOLITH_ONE_WAY_EXIT) {
    const all = s.objects.filter((x) => !x.removed && x.type === MONOLITH_ONE_WAY_ENTRANCE && x.subid === o.subid);
    return { exits: [], entrances: all.filter(known), total: all.length };
  }
  if (o.type !== MONOLITH_ONE_WAY_ENTRANCE && o.type !== MONOLITH_TWO_WAY && o.type !== SUBTERRANEAN_GATE) return null;
  const all = teleportExits(s, o);
  const next = portalTurn(s, w, player, o, all, cyclic)?.exit;
  return { exits: all.filter(known), entrances: [], next: next && known(next) ? next : undefined, total: all.length };
}


/** A player's towns as the original lists them: those owned from the start, then by the order they were taken
 * (2026-11-02T23-49). */
export function ownTowns(s: AdventureState, player: number): AdvObject[] {
  return s.objects.filter((o) => o.town && !o.removed && o.owner === player).sort((a, b) => (a.taken ?? 0) - (b.taken ?? 0));
}
