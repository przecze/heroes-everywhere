// A town building clicked: which window it opens (buildingClicked), the town's services (the traders, teachers and
// the Mana Vortex), the Blacksmith and a building's own picture and words. The big windows have their
// own files: hallWindow, fortWindow, recruiting, guildWindow, tavernWindow, marketWindow, shipyardWindow; their shared pieces
// townParts. Positions follow VCMI's town windows.
import { ui, buildingIcons, type TownCtx } from "./townParts.ts";
import { tavernWindow } from "./tavernWindow.ts";
import { shipyardWindow } from "./shipyardWindow.ts";
import { phoneBuy, hallWindow, buildHints } from "./hallWindow.ts";
import { marketWindow } from "./marketWindow.ts";
import { mageGuildWindow } from "./guildWindow.ts";
import { fortWindow } from "./fortWindow.ts";
import { recruitLevel } from "./recruiting.ts";
import { ALLYS_TOWN, MOD_TEXTS, BANK_LOAN, townService, townFeature, townWindow, cannotBorrow, type AdventureState, type AdvObject, B, TOWNS, type World, buildingDescription, buildingName, cannotBuild, NOT_IN_TOWN, townTakes, cannotBuyMachine, blacksmithMachine, MACHINE_CREATURE, machinePrice, dwellingId, recruitsLevel, levelCount, marketCount, artifactOffer, tavernLevel, thievesGuild, visitingHero, weeklyGrowth, blackMarketStock, junkmanPrice, cannotBuyMachineAt, cannotLearnSkill, universityOffer, universityCost, freelancerPrice, isEvil, creatureSacrificeXp, artifactSacrificeXp, experienceForLevel, SKILLS, castleGateTowns, manaVortexRefusal, weekIndex, maxMana, visitTile } from "@heroes/core";
import { untilReleased } from "../touch.ts";
import { thievesGuildWindow } from "../ui/thievesGuild.ts";
import { resolveText, textTable } from "../ui/gameText.ts";
import { objectListWindow } from "../ui/objectList.ts";
import { phoneSized } from "../ui/screen.ts";
import { blackMarketWindow, freelancerWindow, junkmanWindow } from "../ui/tradeObjects.ts";
import { transformerWindow, universityWindow } from "../ui/markets.ts";
import { altarWindow } from "../ui/altar.ts";
import { Container, Graphics, Sprite } from "pixi.js";
import { creaturePortrait, loadDef, loadImage } from "../assets.ts";
import { WHITE, YELLOW } from "../text.ts";
import { DefButton, label, smallFont } from "../ui/kit.ts";
import { loadImagePlayer } from "../playerImage.ts";
import { YES_NO, messageBox, explain } from "../ui/dialogs.ts";
import { recruitWindow } from "../ui/recruit.ts";
import { reason, tr, said, fallback, fmt, NONE } from "../i18n/index.ts";

/**
 * Opens the window for a clicked building: the one core's townWindow names (the wiki links the building to it the same
 * way). One at a time: a second tap while the first window is still loading does nothing (ui/modals.ts opening).
 */
export async function buildingClicked(ctx: TownCtx, id: number): Promise<void> {
  await ctx.modals.opening(() => buildingWindow(ctx, id));
}

/** The kind of building window opened last (a controller's L1 / R1 go on from it to the next: TownScreen.tab). */
export let lastTownWindow = "";

/** That kind while its window is up ("" once the town's windows are all down again): the controller's tab row marks it. */
export let openTownWindow = "";

async function buildingWindow(ctx: TownCtx, id: number) {
  const o = ctx.town();
  const kind = (lastTownWindow = townWindow(o, id) ?? "");
  openTownWindow = kind;
  // (It shows a moment after this; then until the town has no window left.)
  let up = false;
  const watch = () => {
    if (ctx.modals.open) return void (up = true);
    if (!up) return;
    ctx.modals.changed.delete(watch);
    if (openTownWindow === kind) openTownWindow = "";
  };
  ctx.modals.changed.add(watch);
  switch (townWindow(o, id)) {
    case "hall":
      return hallWindow(ctx);
    case "fort":
      return fortWindow(ctx);
    case "mageGuild":
      return mageGuildWindow(ctx);
    case "tavern":
      return tavernWindow(ctx);
    case "market":
      // (Resources are traded at one's own marketplace only: VCMI's CCastleInterface, "can't use allied marketplace",
      // shows the building's words instead; its other markets serve any friendly hero in the gate.)
      if (ctx.viewer !== undefined && ctx.viewer >= 0 && ctx.viewer !== o.owner) return void (await messageBox(ctx.modals, reason(ALLYS_TOWN) ?? said(ALLYS_TOWN), ctx.player));
      return marketWindow(ctx);
    // The Cove's Thieves' Guild: the guild's report on the other players.
    case "thievesGuild":
      return void (await thievesGuildWindow(ctx.modals, ctx.player, thievesGuild(ctx.state(), ctx.world(), tavernLevel(ctx.state(), o.owner)), ctx.world().creatures, { resources: ctx.state().players[o.owner].resources, day: ctx.state().day }));
    // Dungeon's Mana Vortex (HotA): the town's hero asks for it.
    case "manaVortex":
      return manaVortexWindow(ctx);
    case "shipyard":
      return shipyardWindow(ctx);
    case "blacksmith":
      return blacksmithWindow(ctx);
    case "dwelling":
      return recruitLevel(ctx, recruitsLevel(o, id));
    case "info":
      break;
    default:
      if (await serviceWindow(ctx, id)) return;
  }
  // Anything else (Stables, Lighthouse, Library...) shows its picture and what it does, as the original.
  await buildingInfo(ctx, id);
}

/** The Mana Vortex (HotA's manual visit, the mod's texts): yes doubles the town's hero's spell points. */
async function manaVortexWindow(ctx: TownCtx) {
  const s = ctx.state();
  const o = ctx.town();
  // HotA: for the visiting hero only.
  const h = visitingHero(s, ctx.world(), o);
  if (!h) return buildingInfo(ctx, 21);
  const why = reason(manaVortexRefusal(o, h, weekIndex(s.day), maxMana));
  if (why) return void (await messageBox(ctx.modals, why, ctx.player));
  const yes = await messageBox(ctx.modals, tr(MOD_TEXTS["building.core.dungeon.special2.rewards.0"]), ctx.player, {
    buttons: [
      { def: "iokay.def", value: "yes" },
      { def: "icancel.def", value: "no" },
    ],
  });
  if (yes === "yes") ctx.send({ type: "manaVortex", town: o.id });
}

/**
 * Phones: the town's built buildings that do something beyond the bar's (hall, fort, guild, tavern,
 * market) and the creatures' (dwellings): the Blacksmith, the Shipyard and the factions' own
 * services (Castle Gate, Portal of Summoning, Mana Vortex, Thieves' Guild, Ballista Yard, the
 * traders and teachers), in the hall's order. They're shown as buttons with their names.
 */
export function townServices(w: World, o: AdvObject, possible?: AdventureState): { id: number; name: string }[] {
  const t = o.town;
  if (!t) return [];
  // `possible`: also those this town could build (as if built, for what they'd offer), for the phone's buttons.
  const as = (id: number): AdvObject => (t.built.includes(id) || !possible ? o : { ...o, town: { ...t, built: [...t.built, id] } });
  const could = (id: number) => t.built.includes(id) || (!!possible && cannotBuild(possible, w, o, id) !== NOT_IN_TOWN);
  // (The Bulwark's Fair is the bar's Market.)
  const own = (id: number) => { const f = townFeature(as(id), id); return !!f && f !== "market"; };
  const has = (id: number) => could(id) && (id === B.BLACKSMITH || id === B.SHIPYARD || own(id) || !!townService(as(id), id));
  const info = TOWNS[o.subid];
  const keyToId = (key: string) => Number(Object.entries(info.buildings).find(([, b]) => b.key === key)?.[0] ?? -1);
  const ids = ui(o).hallSlots.flat(2).map(keyToId).filter((id, i, all) => id >= 0 && all.indexOf(id) === i && has(id));
  return ids.map((id) => ({ id, name: buildingName(w, o, id) }));
}

/**
 * Special buildings that trade or teach, with the same windows as their map counterparts:
 * Artifact Merchants, Magic University, Freelancer's Guild, Skeleton Transformer, the Grotto,
 * Sieidi of Runes and the Factory's Bank. True when it handled the click.
 */
async function serviceWindow(ctx: TownCtx, id: number): Promise<boolean> {
  const s = ctx.state();
  const w = ctx.world();
  const o = ctx.town();
  if (![17, 21, 22, 23].includes(id) || !o.town?.built.includes(id)) return false;
  const name = said(buildingName(w, o, id));
  const listen = ctx.listen;
  // Dungeon's Portal of Summoning: this week's creature from one of the player's dwellings.
  if (townFeature(o, id) === "portal") {
    const portal = o.data?.portal as { creature: number; available: number } | undefined;
    // TCOMMAND 30 (no flagged dwelling outside); 21 (recruit).
    const tc = await textTable("tcommand");
    if (!portal) return void (await messageBox(ctx.modals, tc(30, tr(`{%1}\n\nThe portal is dark: you own no creature dwellings on the map.`, name)), ctx.player)), true;
    const c = w.creatures[portal.creature];
    const r = await recruitWindow(ctx.modals, ctx.player, tc(21, tr(`Recruit %1`, c.plural), c.plural), [{ creature: c, available: portal.available, cost: c.cost }], s.players[o.owner].resources, (id) => townTakes(s, w, o, [id]));
    if (r) ctx.send({ type: "recruitPortal", town: o.id, count: r.count });
    return true;
  }
  // Inferno's Castle Gate: to another town with one.
  if (townFeature(o, id) === "castleGate") {
    const hero = visitingHero(s, w, o);
    // GENRLTXT 126: only a visiting hero may use the Town Gate.
    if (!hero) return void (await messageBox(ctx.modals, (await resolveText({ file: "genrltxt", id: 126 })) ?? tr(`{%1}\n\nA hero must be visiting the town to use it.`, name), ctx.player)), true;
    const towns = castleGateTowns(s, o, (t) => visitTile(w, t) >= 0 && !w.heroAt[visitTile(w, t)], hero.owner);
    if (!towns.length) return void (await messageBox(ctx.modals, tr(`{%1}\n\nThere is no other town with a Castle Gate to go to.`, name), ctx.player)), true;
    // The original's list (TPGATE, JKTEXT 40 / 41) with the Castle Gate's picture, as VCMI's.
    const icon = await buildingIcons(o);
    const i = await objectListWindow(ctx.modals, ctx.player, {
      title: (await resolveText({ file: "jktext", id: 40 })) ?? name,
      description: (await resolveText({ file: "jktext", id: 41 })) ?? fallback("Select a town to go to."),
      items: towns.map((t) => t.name ?? fallback("Town")),
      picture: icon(22)?.texture,
    });
    if (i >= 0) {
      ctx.send({ type: "castleGate", hero: hero.id, town: o.id, to: towns[i].id });
      // As the original: the hero's new town takes the screen.
      ctx.goTo?.(towns[i].id);
    }
    return true;
  }
  // Stronghold's Ballista Yard: a ballista for the visiting hero.
  if (townFeature(o, id) === "ballistaYard") {
    // The blacksmith's window with the ballista (VCMI: the Ballista Yard opens the blacksmith dialog for it).
    const hero = visitingHero(s, w, o);
    const why = hero ? reason(cannotBuyMachineAt(s, w, hero, o, 4, o.owner)) : tr("A hero must be visiting the town to buy a ballista.");
    await blacksmithWindow(ctx, { art: 4, why, buy: () => hero && ctx.send({ type: "buyMachineAt", hero: hero.id, object: o.id, artifact: 4 }) });
    return true;
  }
  const kind = townService(o, id);
  if (!kind) return false;
  if (kind === "bank") {
    // (A loan still being paid back: said here, not left to the rules' refusal.)
    const why = cannotBorrow(o, o.owner);
    if (why) {
      await messageBox(ctx.modals, fmt`{${name}}\n\n${tr(why)}`, ctx.player);
      return true;
    }
    const ok = await messageBox(ctx.modals, tr(`{%1}\n\nBorrow %2 gold? The town's income drops by %3 for %4 days.`, name, BANK_LOAN.gold, BANK_LOAN.daily, BANK_LOAN.days), ctx.player, { buttons: YES_NO });
    if (ok === "yes") ctx.send({ type: "bankLoan", town: o.id });
    return true;
  }
  const hero = visitingHero(s, w, o);
  if (!hero) {
    await messageBox(ctx.modals, tr(`{%1}\n\nA hero must be visiting the town to use it.`, name), ctx.player);
    return true;
  }
  const h = () => ctx.state().heroes[hero.id];
  const at = { hero: hero.id, object: o.id };
  switch (kind) {
    case "artifacts": {
      // Straight into buying, as the original's Artifact Merchants (VCMI's CMarketWindow in RESOURCE_ARTIFACT mode), the
      // market's own button switching to selling and back; not a list of two lines to pick from first (2026-10-27).
      for (let selling = false; ; selling = !selling) {
        const again = !selling
          ? await blackMarketWindow(ctx.modals, ctx.player, {
              stock: () => blackMarketStock(ctx.state(), ctx.world(), ctx.state().objects[o.id]),
              artifacts: w.data.artifacts,
              gold: () => ctx.state().players[hero.owner].resources[6],
              buy: (slot, resource) => ctx.send({ type: "buyArtifact", ...at, slot, resource }),
              listen,
              // Any resource pays, the better the more marketplaces the player has (VCMI's IMarket).
              market: { title: name, price: (a, r) => artifactOffer(marketCount(ctx.state(), hero.owner), w.data.artifacts[a]?.cost ?? 0, r, "buy"), resources: () => ctx.state().players[hero.owner].resources },
              other: tr("Sell artifacts"),
            })
          : await junkmanWindow(ctx.modals, ctx.player, {
              hero: h,
              artifacts: w.data.artifacts,
              price: (a) => junkmanPrice(w, a),
              sell: (artifact, resource) => ctx.send({ type: "sellArtifact", ...at, artifact, resource }),
              listen,
              market: { title: name, price: (a, r) => artifactOffer(marketCount(ctx.state(), hero.owner), w.data.artifacts[a]?.cost ?? 0, r, "sell"), resources: () => ctx.state().players[hero.owner].resources },
              other: tr("Buy artifacts"),
            });
        if (!again) break;
      }
      return true;
    }
    case "university":
      await universityWindow(ctx.modals, ctx.player, {
        hero: h,
        gold: () => ctx.state().players[hero.owner].resources[6],
        skills: universityOffer(s, o),
        learn: (skill) => ctx.send({ type: "learnSkill", ...at, skill }),
        why: (skill) => reason(cannotLearnSkill(ctx.state(), h(), o, skill, w)),
        listen,
        // The Conflux's Magic University: the building's own name and picture, the schools' prices.
        town: { title: name, picture: (await buildingIcons(o))(id)?.texture, resources: () => ctx.state().players[hero.owner].resources, cost: (skill) => universityCost(o, skill) },
      });
      return true;
    case "freelancers":
      // Paid by the marketplaces owned, in any resource.
      await freelancerWindow(ctx.modals, ctx.player, { title: name, hero: h, creatures: w.creatures, price: (c, n, r) => freelancerPrice(w, c, n, marketCount(ctx.state(), hero.owner), r), sell: (slot, count, resource) => ctx.send({ type: "sellStack", ...at, slot, count, resource }), listen });
      return true;
    case "transformer":
      await transformerWindow(ctx.modals, ctx.player, { hero: h, creatures: w.creatures, transform: (slots) => ctx.send({ type: "transform", ...at, slots }) });
      return true;
    case "altar":
      await altarWindow(ctx.modals, ctx.player, {
        hero: h,
        evil: isEvil(hero),
        creatures: w.creatures,
        artifacts: w.data.artifacts,
        creatureXp: (c) => creatureSacrificeXp(w, c),
        artifactXp: (a) => artifactSacrificeXp(w, a),
        sacrifice: (a) => ctx.send({ type: "sacrifice", ...at, ...a }),
        toNextLevel: () => experienceForLevel(h().level + 1) - h().experience,
        listen,
      });
      return true;
    case "runes": {
      const ok = await messageBox(ctx.modals, tr(`{%1}\n\n${MOD_TEXTS["building.hota.bulwark.bulwark.special2.rewards.0"]}`, name), ctx.player, { buttons: YES_NO });
      if (ok === "yes") ctx.send({ type: "learnSkill", ...at, skill: SKILLS.indexOf("runes") });
      return true;
    }
  }
  return false;
}

// ---- Blacksmith -------------------------------------------------------------

/** The town's war machine on TPSMITBK, its price, Buy and Cancel (as CBlacksmithDialog). */
async function blacksmithWindow(ctx: TownCtx, other?: { art: number; why: string | null; buy: () => void }) {
  const s = ctx.state();
  const w = ctx.world();
  const o = ctx.town();
  const art = other?.art ?? blacksmithMachine(o);
  const c = w.creatures[MACHINE_CREATURE[art]];
  // (The rules' reasons are English: said in the player's language, as every window's.)
  const why = reason(other ? other.why : cannotBuyMachine(s, w, o));
  // The machine on the smithy's backdrop (TPSMITBK).
  const picture = new Container();
  const back = new Sprite(await loadImage("tpsmitbk.pcx"));
  picture.addChild(back);
  const frames = await loadDef(c.def).catch(() => null);
  const f = frames?.get(2)?.[0] ?? frames?.get(0)?.[0];
  if (f) {
    const mask = new Graphics().rect(0, 0, back.width, back.height).fill(0xffffff);
    const sp = new Sprite(f.texture);
    sp.position.set(f.x - 70, f.y - 105);
    // A machine whose frame stands elsewhere on its 450 x 400 battle canvas (the First Aid Tent, at the field's right
    // edge) spilt out of the backdrop: centred on it instead, standing on its ground (a 2026-11-02 note: "Sprite misplaced").
    if (sp.x < 0 || sp.y < 0 || sp.x + sp.width > back.width || sp.y + sp.height > back.height)
      sp.position.set(Math.round((back.width - sp.width) / 2), Math.max(0, Math.round(back.height * 0.92 - sp.height)));
    sp.mask = mask;
    picture.addChild(mask, sp);
  }
  // GENRLTXT 274 "Build a new %s", JKTEXT 43 "Resource cost:" (VCMI's CBlacksmithDialog).
  const titleText = (await resolveText({ file: "genrltxt", id: 274, args: [c.name] })) ?? tr(`Build a new %1`, c.name);
  const costText = (await resolveText({ file: "jktext", id: 43 })) ?? tr("Resource cost:");
  if (phoneSized()) {
    const cost = [0, 0, 0, 0, 0, 0, machinePrice(w, art)];
    await phoneBuy(ctx, { title: titleText, name: said(c.name), picture, note: why ?? costText, why, cost, smith: true, buy: () => (other ? other.buy() : ctx.send({ type: "buyMachine", town: o.id })) });
    return;
  }
  const win = new Container();
  win.addChild(new Sprite(await loadImagePlayer("tpsmith.pcx", ctx.player)));
  picture.position.set(64, 50);
  win.addChild(picture);
  const title = label(titleText, "bigfont", YELLOW, "center", 300);
  title.centreOn(165, 28);
  win.addChild(title);
  const costTitle = label(costText, "medfont", WHITE, "center", 300);
  costTitle.centreOn(165, 218);
  win.addChild(costTitle);
  const gold = ((await loadDef("resource.def")).get(0) ?? [])[6];
  if (gold) win.addChild(Object.assign(new Sprite(gold.texture), { x: 165 - 16, y: 238 }));
  const cost = label(said(String(machinePrice(w, art))), "medfont", WHITE, "center", 300);
  cost.centreOn(165, 292);
  win.addChild(cost);
  return new Promise<void>((resolve) => {
    let close = () => {};
    const done = () => (close(), resolve());
    const buy = new DefButton("ibuy30.def", 42, 312);
    buy.disabled = !!why;
    explain(buy, ctx.modals, ctx.player, () => why);
    buy.onClick = () => {
      done();
      if (other) other.buy();
      else ctx.send({ type: "buyMachine", town: o.id });
    };
    const cancel = new DefButton("icancel.def", 224, 312);
    buildHints(buy, cancel, c.name);
    cancel.onClick = done;
    win.addChild(buy, cancel);
    if (why) {
      // Along the foot of the picture, on a dark band as tall as its lines: wrapped to the picture's width, so a longer
      // reason (the Polish "Może go otrzymać tylko bohater odwiedzający miasto") stays on the picture and off the
      // "Resource cost:" bar below it (2026-11-18).
      const note = label(why, smallFont(), WHITE, "center", back.width - 8);
      const h = Math.ceil(note.height) + 4;
      const band = new Graphics().rect(64, 50 + back.height - h, back.width, h).fill({ color: 0x000000, alpha: 0.7 });
      note.position.set(64 + 4, 50 + back.height - h + 2);
      win.addChild(band, note);
    }
    close = ctx.modals.show(win, { onKey: (k) => (k === "Escape" ? done() : k === "Enter" && !why ? buy.onClick!() : undefined, true) });
  });
}

// ---- Town Hall --------------------------------------------------------------

/**
 * Right-click on a building (VCMI's CBuildingRect popup): a dwelling tells its creature, how many
 * wait and the weekly growth; anything else its name, picture and what it does.
 */
/** `held`: from a right-click, so the popup goes when the button is let go (as in the original). */
export async function buildingInfo(ctx: TownCtx, id: number, held = false) {
  const signal = held ? (() => { const ac = new AbortController(); untilReleased(() => ac.abort(), { popup: true }); return ac.signal; })() : undefined;
  const o = ctx.town();
  const w = ctx.world();
  const s = ctx.state();
  for (let level = 0; level < levelCount(o); level++) {
    const upgraded = id === dwellingId(level, true);
    if (id !== dwellingId(level) && !upgraded) continue;
    const c = w.creatures[TOWNS[o.subid]?.creatures[level]?.[upgraded ? 1 : 0] ?? -1];
    if (!c) break;
    const tex = await creaturePortrait(c, "large");
    // GENRLTXT 217 "Available: " (VCMI's CDwellingInfoBox); the growth line ours.
    const text = fmt`${(await resolveText({ file: "genrltxt", id: 217 })) ?? fallback("Available: ")}${o.town?.available[level] ?? 0}\n${tr("Growth: +%1 per week", weeklyGrowth(w, o, level, s))}`;
    return void messageBox(ctx.modals, text, ctx.player, { title: said(c.plural), components: tex ? [{ texture: tex, caption: said(buildingName(w, o, id)) }] : [], signal, held });
  }
  const icon = await buildingIcons(o);
  const pic = icon(id);
  void messageBox(ctx.modals, said(buildingDescription(w, o, id)) || said(buildingName(w, o, id)), ctx.player, {
    title: said(buildingName(w, o, id)),
    components: pic ? [{ texture: pic.texture, caption: NONE }] : [],
    signal,
    held,
  });
}

