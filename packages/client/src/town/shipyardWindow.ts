// The Shipyard (a boat for gold and wood), after VCMI's CShipyardWindow; on a phone the Build window's sheet on the
// Shipyard's own boxes (TPSHIP).
import { explain } from "../ui/dialogs.ts";
import { buildHints, phoneBuy } from "./hallWindow.ts";
import { phoneSized } from "../ui/screen.ts";
import { type TownCtx } from "./townParts.ts";
import { type AdventureAction, type AdventureState, type AdvObject, AIRSHIP_PRICE, BOAT_PRICE, boatCost, isAirshipYard, type World, cannotBuildBoat, boatKind } from "@heroes/core";
import { AnimatedSprite, Container, Graphics, Sprite } from "pixi.js";
import { loadDef, loadImage } from "../assets.ts";
import { WHITE, YELLOW } from "../text.ts";
import { DefButton, label, smallFont } from "../ui/kit.ts";
import { loadImagePlayer } from "../playerImage.ts";
import { type Modals } from "../ui/modals.ts";
import { reason, tr, said } from "../i18n/index.ts";

export async function shipyardWindow(ctx: TownCtx) {
  return shipyardDialog(ctx.modals, ctx.player, ctx.state(), ctx.world(), ctx.town(), ctx.send);
}

/** The original shipyard window (TPSHIP), for town shipyards and shipyards on the map. */
export async function shipyardDialog(modals: Modals, player: number, s: AdventureState, w: World, o: AdvObject, send: (a: AdventureAction) => void) {
  const ctx = { modals, player, send };
  // (A shipyard on the map builds for its owner's allies too: asked for the player at the screen. A town's for its owner.)
  const why = reason(cannotBuildBoat(s, w, o, o.town ? o.owner : player));
  // HotA's Airship Yard: the same window for an airship (5000 gold, 20 wood).
  const air = isAirshipYard(o);
  const cost = boatCost(o);
  // Phones: the Build window's sheet (hallWindow's phoneBuy) on the Shipyard's own boxes, the same sailing boat.
  const words = why && why !== BOAT_PRICE && why !== AIRSHIP_PRICE ? tr(why) : tr("Resource cost:");
  if (phoneSized()) {
    const name = air ? tr("Build a New Airship") : tr("Build a New Ship");
    await phoneBuy(ctx, { title: name, name, picture: await shipPicture(o), note: words, why, cost: [...cost], ship: true, buy: () => ctx.send({ type: "buildBoat", object: o.id }) });
    return;
  }
  const win = new Container();
  const bg = new Sprite(await loadImagePlayer("tpship.pcx", ctx.player));
  win.addChild(bg);
  win.addChild(Object.assign(await shipPicture(o), { x: 100, y: 69 }));
  const title = label(air ? tr("Build a New Airship") : tr("Build a New Ship"), "bigfont", YELLOW, "center", 300);
  title.centreOn(164, 27);
  const costL = label(words, "medfont", WHITE, "center", 300);
  costL.centreOn(164, 220);
  win.addChild(title, costL);
  const res = (await loadDef("resource.def")).get(0) ?? [];
  const gold = res[6];
  const wood = res[0];
  if (gold) win.addChild(Object.assign(new Sprite(gold.texture), { x: 100, y: 244 }));
  if (wood) win.addChild(Object.assign(new Sprite(wood.texture), { x: 196, y: 244 }));
  const g = label(said(String(cost[6])), smallFont(), WHITE, "center", 60);
  g.centreOn(118, 294);
  const wd = label(said(String(cost[0])), smallFont(), WHITE, "center", 60);
  wd.centreOn(212, 294);
  win.addChild(g, wd);
  return new Promise<void>((resolve) => {
    let close = () => {};
    const build = new DefButton("ibuy30.def", 42, 312);
    build.disabled = !!why;
    explain(build, ctx.modals, ctx.player, () => why);
    build.onClick = () => {
      ctx.send({ type: "buildBoat", object: o.id });
      close();
      resolve();
    };
    const quit = new DefButton("icancel.def", 224, 312);
    quit.onClick = () => (close(), resolve());
    buildHints(build, quit);
    win.addChild(build, quit);
    // Enter builds, Escape leaves (VCMI: GLOBAL_ACCEPT, GLOBAL_CANCEL).
    close = ctx.modals.show(win, { onKey: (k) => (k === "Escape" ? (close(), resolve(), true) : k === "Enter" ? (build.disabled || build.onClick(), true) : true) });
  });
}

/**
 * The water (TPSHIPBK, 128 x 96) with the boat this yard builds sailing on it: the town's faction's, a map shipyard's
 * HotA's neutral one (rules' boatKind), HotA's Airship Yard its airship. The desktop's window and the phone's both.
 */
async function shipPicture(o: AdvObject): Promise<Container> {
  const air = isAirshipYard(o);
  const c = new Container();
  const pane = new Sprite(await loadImage("tpshipbk.pcx"));
  c.addChild(pane);
  // The boat sails to the right on the pane (VCMI's CShipyardWindow: the DEF's group 7, its 96 x 64 frame centred on
  // the water, one frame every 100 ms).
  const kind = boatKind(o);
  const boatDef = await loadDef(air ? "airship/aair00.def" : kind === 6 ? "ab07_006.def" : `ab0${kind + 1}_.def`);
  const sailing = air ? [] : (boatDef.get(7) ?? []);
  const boat = sailing[0] ?? boatDef.get(0)?.[0];
  // (The airship's frames are bigger than a boat's: its picture centred on the pane.)
  const at = air && boat ? { x: (pane.width - boat.texture.width) / 2, y: (pane.height - boat.texture.height) / 2 } : { x: Math.floor((pane.width - (boat?.fullWidth ?? 96)) / 2) + (boat?.x ?? 0), y: Math.floor((pane.height - (boat?.fullHeight ?? 64)) / 2) + (boat?.y ?? 0) };
  if (boat && sailing.length > 1) {
    const anim = Object.assign(new AnimatedSprite(sailing.map((f) => f.texture)), at);
    anim.animationSpeed = 1 / 6;
    anim.play();
    c.addChild(anim);
  } else if (boat) c.addChild(Object.assign(new Sprite(boat.texture), at));
  // (The boat never sails off the water.)
  c.mask = c.addChild(new Graphics().rect(0, 0, pane.width, pane.height).fill(0xffffff));
  return c;
}
