// The player's actions on the adventure map, one handler per kind (applyAction, called by rules.ts apply).
import { type AdventureAction, type AdventureEvent, GRAIL_ARTIFACT, HERO_COST, PRECIOUS, allied, friendly, buildBoat, cannotDig, cannotHireAt, endTurn, heroAtObject, heroesOf, hireFromTavern, hireHero, moveHero, objectBeside, portalsSwitch, pos, recruitDwelling, dropJoiners, revisit, rollPortal, takeGarrison, yourHero, yourTown } from "./rules.ts";
import { cannotBorrow, castleGateTowns, manaVortexRefusal, useManaVortex, visitTownSpecials } from "./townSpecials.ts";
import { BANK_LOAN, SPECIAL, hasSpecial } from "./buildings.ts";
import { PLAYER_NAMES, tavernOffer } from "./heroFactory.ts";
import { checkGameEnd, isMissionCritical } from "./conditions.ts";
import { applyCheat } from "./cheats.ts";
import { exchangeAll, moveJoiners, moveStack, transfer, ownVisitor } from "./armies.ts";
import { MACHINE_SLOT, machinePrice, assemble, disassemble, giveArtifact, moveArtifact, initEquipment } from "./artifacts.ts";
import { castAdventureSaid } from "./advSpells.ts";
import { SPELL } from "../spells.ts";
import { SPELLBOOK_COST, guildLevel, learnFromGuild, maxMana } from "./magic.ts";
import { finalizeResearch, pickResearch, startResearch } from "./research.ts";
import { marketCount, trade } from "./market.ts";
import { type AdventureState, type Hero, RESOURCE_NAMES } from "./types.ts";
import { heroSight, type World, reveal, visitTile } from "./world.ts";
import { chooseSkill, gainExperience, refreshLevelUps } from "./combat.ts";
import { enterTown, freeTileNear, meetMonster, resolveOffer, visitBehindGuard } from "./visit.ts";
import { SHORT_OF_RESOURCES, addRecruits, canPay, build, recruit, upgradeInTown, upgradeSpecial, visitingHero, garrisonHero, swapGarrisonHero } from "./town.ts";
import { Refusal } from "../refusal.ts";
import { blacksmithMachine, buyMachineAt, cannotBuyMachine, learnSkillAt, tradeAt, upgradeAtHillFort } from "./trades.ts";
import { answerPlayerScript } from "./scripts.ts";
import { lineText } from "../gameLines.ts";

/** One kind of the player's action. */
type Act<K extends AdventureAction["type"]> = Extract<AdventureAction, { type: K }>;

/** A player's action applied: the handler for its kind (every kind must have one), or refused. */
export function applyAction(s: AdventureState, w: World, action: AdventureAction, player: number): AdventureEvent[] {
  if (!Object.hasOwn(ACTIONS, action.type)) throw new Refusal(`unknown action ${(action as { type: unknown }).type}`);
  return (ACTIONS[action.type] as (s: AdventureState, w: World, action: AdventureAction, player: number) => AdventureEvent[])(s, w, action, player);
}

const ACTIONS: { [K in AdventureAction["type"]]: (s: AdventureState, w: World, action: Act<K>, player: number) => AdventureEvent[] } = {
  move: onMove,
  visit: onVisit,
  swapGarrison: onSwapGarrison,
  endTurn: onEndTurn,
  moveStack: onMoveStack,
  manaVortex: onManaVortex,
  research: onResearch,
  researchPick: onResearch,
  researchFinalize: onResearch,
  buyMachine: onBuyMachine,
  dig: onDig,
  castSpell: onCastSpell,
  exchangeAll: onExchangeAll,
  transfer: onTransfer,
  equip: onEquip,
  assemble: onAssemble,
  disassemble: onAssemble,
  buySpellbook: onBuySpellbook,
  chooseSkill: onChooseSkill,
  buildBoat: onBuildBoat,
  giveResources: onGiveResources,
  trade: onTrade,
  castleGate: onCastleGate,
  bankLoan: onBankLoan,
  moveJoiners: onMoveJoiners,
  closeJoiners: onCloseJoiners,
  answerOffer: onAnswerOffer,
  answerScript: onAnswerScript,
  cheat: onCheat,
  heroSettings: onHeroSettings,
  dismiss: onDismiss,
  dismissStack: onDismissStack,
  sleep: onSleep,
  buyArtifact: onBuyArtifact,
  sellStack: onBuyArtifact,
  transform: onBuyArtifact,
  townGate: onBuyArtifact,
  sellArtifact: onBuyArtifact,
  sacrifice: onBuyArtifact,
  hireAt: onBuyArtifact,
  buyMachineAt: onBuyMachineAt,
  learnSkill: onBuyMachineAt,
  upgradeStack: onBuyMachineAt,
  upgradeSpecial: onUpgradeSpecial,
  recruitDwelling: onRecruitDwelling,
  recruitPortal: onRecruitPortal,
  build: onBuild,
  recruit: onBuild,
  upgradeInTown: onBuild,
  hireHero: onBuild,
  takeGarrison: onBuild,
};

function onMove(s: AdventureState, w: World, action: Act<"move">, player: number): AdventureEvent[] {
  const h = yourHero(s, action.hero, player);
  if (h.garrison !== undefined) throw new Refusal("The hero is in the garrison.");
  portalsSwitch(s, player, action.cyclicPortals);
  const events = moveHero(s, w, action.hero, action.to, typeof action.steps === "number" && action.steps > 0 ? Math.floor(action.steps) : undefined, action.throughGarrisons === true);
  // (A human's goal, for an allied computer player to leave alone: kept until the hero is there.)
  if (s.players[player]?.controller === "human" && !h.removed && w.index(h.x, h.y, h.z) !== action.to) h.heading = action.to;
  else delete h.heading;
  return events;
}

function onVisit(s: AdventureState, w: World, action: Act<"visit">, player: number): AdventureEvent[] {
  portalsSwitch(s, player, action.cyclicPortals);
  return revisit(s, w, action.hero, player);
}

function onSwapGarrison(s: AdventureState, w: World, action: Act<"swapGarrison">, player: number): AdventureEvent[] {
  const o = yourTown(s, action.town, player);
  swapGarrisonHero(s, w, o);
  w.refresh(s);
  return [];
}

function onEndTurn(s: AdventureState, w: World, action: Act<"endTurn">, player: number): AdventureEvent[] {
  return endTurn(s, w, player);
}

function onMoveStack(s: AdventureState, w: World, action: Act<"moveStack">, player: number): AdventureEvent[] {
  return moveStack(s, w, player, action);
}

function onManaVortex(s: AdventureState, w: World, action: Act<"manaVortex">, player: number): AdventureEvent[] {
  const o = yourTown(s, action.town, player);
  // HotA: asked for, by the visiting hero only (heroes.thelazy.net Mana Vortex).
  const h = ownVisitor(s, w, o);
  if (!h) throw new Refusal("A visiting hero must be in the town.");
  const week = Math.floor((s.day - 1) / 7);
  const why = manaVortexRefusal(o, h, week, maxMana);
  if (why) throw new Refusal(why);
  s.log.push(useManaVortex(o, h, week, maxMana).replace(/[{}]/g, "").replace(/\n+/g, " "));
  return [];
}

/** research, researchPick, researchFinalize */
function onResearch(s: AdventureState, w: World, action: Act<"research" | "researchPick" | "researchFinalize">, player: number): AdventureEvent[] {
  const o = yourTown(s, action.town, player);
  if (action.type === "research") startResearch(s, w.data.spells ?? [], o, action.level, action.slot);
  else if (action.type === "researchPick") pickResearch(o, action.spell);
  else finalizeResearch(o);
  // A finalized spell is learned by the heroes in town at once.
  for (const h of [visitingHero(s, w, o), garrisonHero(s, o)]) if (h) learnFromGuild(s, w, h, o);
  return [];
}

function onBuyMachine(s: AdventureState, w: World, action: Act<"buyMachine">, player: number): AdventureEvent[] {
  const o = yourTown(s, action.town, player);
  const why = cannotBuyMachine(s, w, o);
  if (why) throw new Refusal(why);
  const art = blacksmithMachine(o);
  const hero = ownVisitor(s, w, o)!;
  initEquipment(hero);
  s.players[player].resources[6] -= machinePrice(w, art);
  hero.equipped![MACHINE_SLOT[art]] = art;
  return [];
}

function onDig(s: AdventureState, w: World, action: Act<"dig">, player: number): AdventureEvent[] {
  const h = yourHero(s, action.hero, player);
  const why = cannotDig(s, w, h);
  if (why) throw new Refusal(why.text);
  const here = w.index(h.x, h.y, h.z);
  h.movement = 0;
  (s.holes ??= []).push(here);
  const g = s.grail;
  if (g && !g.found && g.x === h.x && g.y === h.y && g.z === h.z) {
    g.found = true;
    giveArtifact(h, w.data.artifacts, GRAIL_ARTIFACT);
    s.log.push(`${h.name} digs up the Grail!`);
    // GENRLTXT 58 and the Grail's name (VCMI's CGameHandler::dig).
    const grail = w.data.artifacts[GRAIL_ARTIFACT]?.name ?? "Grail";
    return [{ e: "visit", hero: h.id, object: -1, message: lineText({ file: "genrltxt", id: 58, more: [grail] }), text: { file: "genrltxt", id: 58, more: [grail] }, components: [{ kind: "artifact", id: GRAIL_ARTIFACT }], sound: "ULTIMATEARTIFACT" }];
  }
  return [{ e: "visit", hero: h.id, object: -1, message: lineText({ file: "genrltxt", id: 59 }), text: { file: "genrltxt", id: 59 }, sound: "DIGSOUND" }];
}

function onCastSpell(s: AdventureState, w: World, action: Act<"castSpell">, player: number): AdventureEvent[] {
  const h = yourHero(s, action.hero, player);
  const spell = w.data.spells?.[action.spell];
  if (!spell) throw new Refusal("unknown spell");
  const said = castAdventureSaid(s, w, h, spell, action.target);
  s.log.push(`${h.name} casts ${spell.name}.`);
  const out: AdventureEvent[] = [{ e: "spell", hero: h.id, spell: spell.id, message: said.text, ...(said.ref ? { text: said.ref } : {}) }];
  // HotA: landing by Dimension Door in a monster's zone starts the fight (the mod's dimensionDoorTriggersGuards).
  const guard = spell.id === SPELL.DIMENSION_DOOR ? w.guardedBy[action.target ?? -1] : 0;
  if (guard) out.push(...meetMonster(s, w, h, s.objects[guard - 1]));
  // Town Portal: the hero is in the town it lands in, as one that walked in.
  if (spell.id === SPELL.TOWN_PORTAL) {
    const town = s.objects[w.visitBy[w.index(h.x, h.y, h.z)] - 1];
    if (town?.town && !town.removed && town.owner === h.owner) out.push(...enterTown(s, w, h, town));
  }
  return out;
}

function onExchangeAll(s: AdventureState, w: World, action: Act<"exchangeAll">, player: number): AdventureEvent[] {
  return exchangeAll(s, w, player, action);
}

function onTransfer(s: AdventureState, w: World, action: Act<"transfer">, player: number): AdventureEvent[] {
  return transfer(s, w, player, action);
}

function onEquip(s: AdventureState, w: World, action: Act<"equip">, player: number): AdventureEvent[] {
  const h = yourHero(s, action.hero, player);
  moveArtifact(w.data.artifacts, h, action.from, h, action.to);
  return [];
}

/** assemble, disassemble */
function onAssemble(s: AdventureState, w: World, action: Act<"assemble" | "disassemble">, player: number): AdventureEvent[] {
  const h = yourHero(s, action.hero, player);
  if (action.type === "assemble") assemble(w.data.artifacts, h, action.artifact);
  else disassemble(h, action.slot);
  return [];
}

function onBuySpellbook(s: AdventureState, w: World, action: Act<"buySpellbook">, player: number): AdventureEvent[] {
  const h = yourHero(s, action.hero, player);
  if (h.spells) throw new Refusal("already has a spellbook");
  // (In an ally's town too: heroes.thelazy.net Allies, "buy a spell book and learn spells from the mage guild".)
  const town = s.objects.find((o) => o.town && o.owner >= 0 && friendly(s, o.owner, player) && guildLevel(o) > 0 && w.visitBy[w.index(h.x, h.y, h.z)] === o.id + 1);
  if (!town) throw new Refusal("spellbooks are sold in towns with a mage guild");
  if (s.players[player].resources[6] < SPELLBOOK_COST) throw new Refusal(`a spellbook costs ${SPELLBOOK_COST} gold`);
  s.players[player].resources[6] -= SPELLBOOK_COST;
  h.spells = [];
  initEquipment(h);
  learnFromGuild(s, w, h, town);
  return [];
}

function onChooseSkill(s: AdventureState, w: World, action: Act<"chooseSkill">, player: number): AdventureEvent[] {
  const h = s.heroes[action.hero];
  if (h?.owner !== player || !h.levelUps?.length) throw new Refusal("no skill to choose");
  const offer = h.levelUps.shift()!;
  h.levelUpPrimary?.shift();
  s.log.push(...chooseSkill(s, w, h, offer, action.option));
  refreshLevelUps(s, w, h);
  return [];
}

function onBuildBoat(s: AdventureState, w: World, action: Act<"buildBoat">, player: number): AdventureEvent[] {
  return buildBoat(s, w, player, action.object);
}

function onGiveResources(s: AdventureState, w: World, action: Act<"giveResources">, player: number): AdventureEvent[] {
  const at = (h: Hero) => objectBeside(s, w, h);
  const post = s.heroes.some((h) => h.owner === player && !h.removed && [99, 221].includes(at(h)?.type ?? -1));
  if (!marketCount(s, player) && !post) throw new Refusal("you need a Marketplace");
  const to = s.players[action.to];
  if (!to?.alive || action.to === player) throw new Refusal("no such player to give to");
  const res = s.players[player].resources;
  if (!Number.isInteger(action.resource) || action.resource < 0 || action.resource > 6) throw new Refusal("no such resource");
  if (!Number.isInteger(action.amount) || action.amount <= 0 || action.amount > res[action.resource]) throw new Refusal("not that much to give");
  res[action.resource] -= action.amount;
  to.resources[action.resource] += action.amount;
  s.log.push(`${PLAYER_NAMES[player] ?? "A player"} sends ${action.amount} ${RESOURCE_NAMES[action.resource]} to ${PLAYER_NAMES[action.to] ?? "another player"}.`);
  return [];
}

function onTrade(s: AdventureState, w: World, action: Act<"trade">, player: number): AdventureEvent[] {
  // A hero at a Trading Post gets five marketplaces' rates.
  const at = (h: Hero) => objectBeside(s, w, h);
  const mine = s.heroes.filter((h) => h.owner === player && !h.removed);
  const post = mine.some((h) => [99, 221].includes(at(h)?.type ?? -1));
  // Warlock's Lab (HotA): mercury, sulfur, crystal and gems one for one.
  const lab = mine.some((h) => at(h)?.type === 144 && at(h)?.subid === 9);
  if (lab && PRECIOUS.includes(action.from) && PRECIOUS.includes(action.to) && action.from !== action.to) {
    const res = s.players[player].resources;
    if (!Number.isInteger(action.lots) || action.lots <= 0 || res[action.from] < action.lots) throw new Refusal("not enough to trade");
    res[action.from] -= action.lots;
    res[action.to] += action.lots;
    return [];
  }
  trade(s, player, action.from, action.to, action.lots, post ? 5 : 0);
  return [];
}

function onCastleGate(s: AdventureState, w: World, action: Act<"castleGate">, player: number): AdventureEvent[] {
  const h = s.heroes[action.hero];
  const o = s.objects[action.town];
  if (h?.owner !== player || h.removed || !o?.town || visitingHero(s, w, o) !== h) throw new Refusal("the hero must be in the town");
  if (o.owner !== player && !allied(s, o.owner, player)) throw new Refusal("not a friendly town");
  const dest = castleGateTowns(s, o, (t) => visitTile(w, t) >= 0 && !w.heroAt[visitTile(w, t)], player).find((t) => t.id === action.to);
  if (!dest) throw new Refusal("You can't go there.");
  const to = visitTile(w, dest);
  [h.x, h.y, h.z] = [to % w.size, Math.floor(to / w.size) % w.size, Math.floor(to / (w.size * w.size))];
  reveal(s, w, h.owner, h.x, h.y, h.z, heroSight(h));
  w.refresh(s);
  s.log.push(`${h.name} passes through the Castle Gate to ${dest.name ?? "town"}.`);
  return [{ e: "teleport", hero: h.id, object: o.id, to }, ...(dest.owner === h.owner ? enterTown(s, w, h, dest) : [])];
}

function onBankLoan(s: AdventureState, w: World, action: Act<"bankLoan">, player: number): AdventureEvent[] {
  const o = s.objects[action.town];
  const why = o ? cannotBorrow(o, player) : "no Bank here";
  if (why) throw new Refusal(why);
  (o.data ??= {}).loanDays = BANK_LOAN.days;
  s.players[player].resources[6] += BANK_LOAN.gold;
  s.log.push(`The Bank lends ${BANK_LOAN.gold} gold.`);
  return [];
}

function onMoveJoiners(s: AdventureState, w: World, action: Act<"moveJoiners">, player: number): AdventureEvent[] {
  return moveJoiners(s, w, player, action);
}

function onCloseJoiners(s: AdventureState, w: World, action: Act<"closeJoiners">, player: number): AdventureEvent[] {
  // (The window's OK: whoever is still above leaves. Cleared above already, as any action that isn't the window's.)
  const h = s.heroes[action.hero];
  if (h?.owner === player && h.joiners) dropJoiners(s, h);
  return [];
}

function onAnswerOffer(s: AdventureState, w: World, action: Act<"answerOffer">, player: number): AdventureEvent[] {
  const h = s.heroes[action.hero];
  if (h?.owner !== player || h.removed || !h.offer) throw new Refusal("no offer to answer");
  const offer = h.offer;
  delete h.offer;
  const o = s.objects[offer.object];
  // (A script's question goes on even when its object is gone: a box opened, a guard left.)
  if (!o || (o.removed && offer.kind !== "script")) return [];
  // (The monster in the way answered, gone or joined: on with the visit it interrupted.)
  return [...resolveOffer(s, w, h, o, offer, action.accept, action.option), ...visitBehindGuard(s, w, h)];
}

function onAnswerScript(s: AdventureState, w: World, action: Act<"answerScript">, player: number): AdventureEvent[] {
  if (!s.players[player]?.script) throw new Refusal("no question to answer");
  return answerPlayerScript(s, w, player, action.accept, action.option);
}

function onCheat(s: AdventureState, w: World, action: Act<"cheat">, player: number): AdventureEvent[] {
  if (typeof action.code !== "string") throw new Refusal("no such cheat");
  const h = action.hero !== undefined ? s.heroes[action.hero] : undefined;
  const t = action.town !== undefined ? s.objects[action.town] : undefined;
  const msg = applyCheat(s, w, player, action.code, h?.owner === player && !h.removed ? h : undefined, t);
  if (msg === null) return [];
  return msg ? [{ e: "message", player, text: msg }] : [];
}

function onHeroSettings(s: AdventureState, w: World, action: Act<"heroSettings">, player: number): AdventureEvent[] {
  const h = yourHero(s, action.hero, player);
  if (action.tight !== undefined) h.tight = action.tight || undefined;
  if (action.tactics !== undefined) h.noTactics = !action.tactics || undefined;
  return [];
}

function onDismiss(s: AdventureState, w: World, action: Act<"dismiss">, player: number): AdventureEvent[] {
  const h = yourHero(s, action.hero, player);
  const towns = s.objects.some((o) => o.town && !o.removed && o.owner === player);
  if (!towns && heroesOf(s, player).length <= 1) throw new Refusal("You can't dismiss your last hero without a town.");
  if (h.boat !== undefined) throw new Refusal("A hero can't be dismissed at sea.");
  if (isMissionCritical(s, h.id)) throw new Refusal("The map needs this hero: dismissing it would lose the game.");
  h.removed = true;
  h.retired = true;
  h.army = [];
  s.log.push(`${h.name} is dismissed.`);
  w.refresh(s);
  checkGameEnd(s, w);
  return [];
}

function onDismissStack(s: AdventureState, w: World, action: Act<"dismissStack">, player: number): AdventureEvent[] {
  const h = action.hero !== undefined ? s.heroes[action.hero] : undefined;
  const o = action.town !== undefined ? s.objects[action.town] : undefined;
  if (h ? h.owner !== player || h.removed : !o?.town || o.owner !== player) throw new Refusal("not yours");
  const army = h ? h.army : o!.town!.garrison;
  if (!army[action.slot]) throw new Refusal("nothing to dismiss");
  if (h && army.filter((x) => x).length <= 1) throw new Refusal("a hero needs at least one stack");
  army[action.slot] = null;
  return [];
}

/** A specialist's own upgrade wherever the hero stands (Gelu's Sharpshooters). */
function onUpgradeSpecial(s: AdventureState, w: World, action: Act<"upgradeSpecial">, player: number): AdventureEvent[] {
  upgradeSpecial(s, w, yourHero(s, action.hero, player), action.slot);
  return [];
}

function onSleep(s: AdventureState, w: World, action: Act<"sleep">, player: number): AdventureEvent[] {
  const h = yourHero(s, action.hero, player);
  h.asleep = action.asleep || undefined;
  return [];
}

/** buyArtifact, sellStack, transform, townGate, sellArtifact, sacrifice, hireAt */
function onBuyArtifact(s: AdventureState, w: World, action: Act<"buyArtifact" | "sellStack" | "transform" | "townGate" | "sellArtifact" | "sacrifice" | "hireAt">, player: number): AdventureEvent[] {
  const h = yourHero(s, action.hero, player);
  const o = s.objects[action.object];
  if (!o) throw new Refusal("nothing there");
  if (!heroAtObject(w, h, o)) throw new Refusal("the hero must be there");
  const res = s.players[player].resources;
  if (action.type !== "hireAt") return tradeAt(s, w, player, h, o, action);
  // Hiring at a map tavern: the new hero appears on a free tile around it.
  const type = tavernOffer(s, player, w.data.classTavernOdds)[action.slot];
  if (type === undefined) throw new Refusal("nobody to hire");
  const why = cannotHireAt(s, w, h, player);
  if (why) throw new Refusal(why);
  const spot = freeTileNear(w, h.x, h.y, h.z);
  res[6] -= HERO_COST;
  const hired = hireFromTavern(s, w, player, action.slot, pos(w, spot));
  w.refresh(s);
  // (The new hero just appears: the original says nothing.)
  return [{ e: "visit", hero: hired.id, object: o.id, message: "" }];
}

/** buyMachineAt, learnSkill, upgradeStack */
function onBuyMachineAt(s: AdventureState, w: World, action: Act<"buyMachineAt" | "learnSkill" | "upgradeStack">, player: number): AdventureEvent[] {
  const h = yourHero(s, action.hero, player);
  const o = s.objects[action.object];
  if (!o) throw new Refusal("nothing there");
  if (!heroAtObject(w, h, o)) throw new Refusal("the hero must be there");
  if (action.type === "buyMachineAt") return buyMachineAt(s, w, h, o, action.artifact, player);
  if (action.type === "learnSkill") return learnSkillAt(s, w, h, o, action.skill, player);
  return upgradeAtHillFort(s, w, h, o, action.slot, player);
}

function onRecruitDwelling(s: AdventureState, w: World, action: Act<"recruitDwelling">, player: number): AdventureEvent[] {
  return recruitDwelling(s, w, yourHero(s, action.hero, player), s.objects[action.object], action.slot, action.count);
}

function onRecruitPortal(s: AdventureState, w: World, action: Act<"recruitPortal">, player: number): AdventureEvent[] {
  const o = s.objects[action.town];
  if (!o?.town || o.owner !== player || !hasSpecial(o, "dungeon", SPECIAL.s3)) throw new Refusal("no Portal of Summoning here");
  const portal = o.data?.portal as { creature: number; available: number } | undefined;
  if (!portal || action.count < 1 || action.count > portal.available) throw new Refusal("not that many available");
  const c = w.creatures[portal.creature];
  const res = s.players[player].resources;
  const cost = c.cost.map((n) => n * action.count);
  if (!canPay(cost, res)) throw new Refusal(SHORT_OF_RESOURCES);
  if (!addRecruits(s, w, o, portal.creature, action.count)) throw new Refusal("No free army slot.");
  cost.forEach((n, i) => (res[i] -= n));
  portal.available -= action.count;
  return [];
}

/** build, recruit, upgradeInTown, hireHero, takeGarrison */
function onBuild(s: AdventureState, w: World, action: Act<"build" | "recruit" | "upgradeInTown" | "hireHero" | "takeGarrison">, player: number): AdventureEvent[] {
  // (The hero in the gate has its own troops upgraded by its own player: the town's owner, or an ally's guest there,
  // heroes.thelazy.net Allies: "upgrade creatures in hero's own army".)
  if (action.type === "upgradeInTown" && action.who === "hero") {
    const t = s.objects[action.town];
    const guest = t?.town && !t.removed ? visitingHero(s, w, t) : undefined;
    if (!t || !guest || guest.owner !== player || t.owner < 0 || !friendly(s, t.owner, player)) throw new Refusal("not your town");
    upgradeInTown(s, w, t, "hero", action.slot);
    return [];
  }
  // (A hero is hired in an ally's tavern too, the buyer's own: rules.ts cannotHire.)
  if (action.type === "hireHero") {
    const t = s.objects[action.town];
    if (!t?.town || t.removed || t.owner < 0 || !friendly(s, t.owner, player)) throw new Refusal("not your town");
    return hireHero(s, w, t, action.slot, player);
  }
  const o = yourTown(s, action.town, player);
  if (action.type === "upgradeInTown") {
    upgradeInTown(s, w, o, action.who, action.slot);
    return [];
  }
  if (action.type === "build") {
    build(s, w, o, action.building);
    // A new guild level (or the Library) teaches the heroes in the town at once, as the original.
    for (const h of [visitingHero(s, w, o), garrisonHero(s, o)]) if (h) learnFromGuild(s, w, h, o);
    if (hasSpecial(o, "dungeon", SPECIAL.s3) && action.building === SPECIAL.s3) rollPortal(s, w, o);
    // A bonus building (Hall of Valhalla, Battle Academy, Stables...) gives the heroes in the town its gift at once,
    // with its message, as VCMI's buildStructure visits them.
    const gifts: AdventureEvent[] = [];
    for (const h of [visitingHero(s, w, o), garrisonHero(s, o)])
      if (h)
        for (const g of visitTownSpecials(s, o, h, { maxMana, gainExperience: (x, xp) => gainExperience(s, w, x, xp) }, action.building)) {
          s.log.push(g.message.replace(/[{}]/g, "").replace(/\n+/g, " "));
          gifts.push({ e: "visit", hero: h.id, object: o.id, ...g });
        }
    return [{ e: "built", object: o.id, building: action.building }, ...gifts];
  }
  if (action.type === "recruit") {
    recruit(s, w, o, action.level, action.upgraded, action.count, action.second);
    return [];
  }
  const hero = ownVisitor(s, w, o);
  if (!hero) throw new Refusal("no hero in town");
  takeGarrison(o, hero);
  return [];
}
