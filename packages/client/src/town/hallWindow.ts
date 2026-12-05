// The Town Hall and building: the hall's slots, a building's state and words, the Build window (and the phone's).
import { ui, townImage, resourceRow, buildingIcons, type TownCtx } from "./townParts.ts";
import { SPLIT, fitUpright, placeSideways, sidewaysScale, splitLine } from "../ui/blocks/phoneWindow.ts";
import { FRAME_PAD } from "../ui/blocks/phoneFrames.ts";
import { untilReleased } from "../touch.ts";
import { hallLevel, type AdventureState, type AdvObject, B, TOWNS, type World, buildingCost, buildingDescription, buildingName, cannotBuild, neverBuilt, FORBIDDEN_HERE, SHORT_OF_RESOURCES, missingBuildings, hallChoice } from "@heroes/core";
import { resolveText, englishLine } from "../ui/gameText.ts";
import { phoneSized, screenSize } from "../ui/screen.ts";
import { openPage } from "../ui/mobilePage.ts";
import { type HallEntry, mobileHall } from "./mobileHall.ts";
import { preloadBuilding } from "./scene.ts";
import { extra } from "../settings.ts";
import { Container, Sprite } from "pixi.js";
import { type FrameTexture, loadDef } from "../assets.ts";
import { WHITE, YELLOW } from "../text.ts";
import { DefButton, label, smallFont } from "../ui/kit.ts";
import { loadImagePlayer } from "../playerImage.ts";
import { messageBox, explain } from "../ui/dialogs.ts";
import { rulesText, tr, said, fallback, fmt, type Text, NONE } from "../i18n/index.ts";
import { GOLD } from "../ui/blocks/resourceBar.ts";
import { resourceFoot, shopTile, shopTileArt } from "../ui/blocks/shopTiles.ts";
import type { Standing } from "../ui/blocks/standing.ts";
import { TPSHIP, TPSMITH, TPUBUILD, sunkenBox } from "../ui/blocks/windowParts.ts";

/** Build states as the hall shows them: the bar's standing (its colour: blocks/standing.ts) and mark (TPTHCHK). */
function buildState(s: AdventureState, w: World, o: AdvObject, id: number): { bar: Standing; mark: number; why: string | null } {
  if (o.town!.built.includes(id)) return { bar: "have", mark: 0, why: "Already built." };
  const why = cannotBuild(s, w, o, id);
  if (!why) return { bar: "can", mark: -1, why: null };
  // Grey, without a mark, when it can never be built here (the town or the map won't have it, nor a building it needs, no
  // sea for its shipyard, a Capitol elsewhere): VCMI's CHallInterface::CBuildingBox puts HAVE_CAPITAL and FORBIDDEN on
  // TPTHBAR's grey frame, like a building the town hasn't. Red what time, gold or other buildings will settle (the owner's
  // notes 2026-11-07: a shipyard too far from the shore was red).
  const never = neverBuilt(s, w, o, id);
  if (never) return { bar: "never", mark: -1, why: never };
  if (why === SHORT_OF_RESOURCES) return { bar: "notNow", mark: 2, why };
  return { bar: "notNow", mark: 1, why };
}

/**
 * The original's words for why a building can or can't be built (HALLINFO.TXT and GENRLTXT.TXT, as
 * VCMI's CBuildWindow::getTextForState): the build window's line, or with `hover` the hall's status bar.
 */
async function stateText(w: World, o: AdvObject, id: number, why: string | null, hover = false): Promise<Text> {
  const name = buildingName(w, o, id);
  const hall = (n: number) => resolveText({ file: "hallinfo", id: n, args: [name] });
  if (why === null) return (hover ? await hall(7) : await resolveText({ file: "genrltxt", id: 219 })) ?? (hover ? tr("Build %1", name) : englishLine("genrltxt", 219));
  if (why === "Already built.") return (await hall(4)) ?? rulesText(why);
  if (why === "Already built here today.") return (await resolveText({ file: "genrltxt", id: 223 })) ?? rulesText(why);
  if (why === SHORT_OF_RESOURCES) return (await hall(6)) ?? rulesText(why);
  if (why === "You already have a Capitol.") return (await hall(0)) ?? rulesText(why);
  if (why === FORBIDDEN_HERE) return (await hall(2)) ?? tr(why);
  if (why === "Requirements not met." || why.startsWith("Requires ")) {
    if (hover) return (await hall(5)) ?? rulesText(why);
    const missing = missingBuildings(w, o, id);
    return missing.length ? fmt`${(await resolveText({ file: "genrltxt", id: 52 })) ?? fallback("Requires:")}\n${said(missing.join(", "))}` : tr(why);
  }
  // (The rules' reason, in the player's language: i18n tables, test "every refusal of the rules".)
  return tr(why);
}

/** The build window for one of the hall's buildings; answers whether it was built. */
export const buildPick = (ctx: TownCtx, id: number) => buildWindow(ctx, id, buildState(ctx.state(), ctx.world(), ctx.town(), id).why);

/** The hall's buildings as the upright phone's list shows them (each slot's current choice, with its state and picture). */
function hallEntries(ctx: TownCtx, icon: (id: number) => FrameTexture | undefined): () => HallEntry[] {
  const info = TOWNS[ctx.town().subid];
  const keyToId = (key: string) => Number(Object.entries(info.buildings).find(([, b]) => b.key === key)?.[0] ?? -1);
  return () =>
    ui(ctx.town()).hallSlots.flat().flatMap((keys) => {
      const id = hallChoice(ctx.town(), keys.map(keyToId).filter((id) => id >= 0 && info.buildings[id]));
      if (id < 0) return [];
      const st = buildState(ctx.state(), ctx.world(), ctx.town(), id);
      return [{ id, name: buildingName(ctx.world(), ctx.town(), id), bar: st.bar, mark: st.mark, why: st.why, icon: icon(id)?.texture }];
    });
}

export async function hallWindow(ctx: TownCtx) {
  const s = ctx.state();
  const w = ctx.world();
  const o = ctx.town();
  const info = TOWNS[o.subid];
  const u = ui(o);
  // Phones: the hall's tiles in a list a finger drags, two to a row upright (the 800 x 600 window would be shrunk
  // unreadable, sideways too: its names in the small font at half size).
  if (phoneSized()) {
    const hall = B.VILLAGE_HALL + Math.max(0, hallLevel(o.town!.built));
    const entries = hallEntries(ctx, await buildingIcons(o));
    // Gold and what the buildings still to build cost (the resources that matter here), as the town's docked bar.
    const resources = async (room: number) => {
      const need = new Set(entries().filter((e) => e.bar !== "have").flatMap((e) => buildingCost(ctx.world(), ctx.town(), e.id).flatMap((n, r) => (n > 0 && r !== GOLD ? [r] : []))));
      const show = [GOLD, ...[0, 2, 1, 3, 4, 5].filter((r) => need.has(r))];
      // One row across the page, as the town's docked bar (at most twice its size).
      return resourceFoot(ctx.player, ctx.state().players[ctx.town().owner]?.resources ?? [], show, room);
    };
    return mobileHall(ctx.modals, said(buildingName(w, o, hall)), entries, (id) => buildPick(ctx, id), (e) => void hallTileInfo(ctx, e.id, e.why, e.bar), resources);
  }
  const win = new Container();
  win.addChild(new Sprite(await townImage(u.hallBackground, ctx.player)));
  const keyToId = (key: string) => Number(Object.entries(info.buildings).find(([, b]) => b.key === key)?.[0] ?? -1);
  const icon = await buildingIcons(o);
  const art = await shopTileArt();
  const hall = B.VILLAGE_HALL + Math.max(0, hallLevel(o.town!.built));
  const title = label(said(buildingName(w, o, hall)), "medfont", WHITE, "center", 400);
  title.centreOn(399, 12);
  win.addChild(title);
  const status = label(said(""), "smalfont", WHITE, "center", 740);
  status.position.set(5, 559);
  win.addChild(status);
  await resourceRow(win, s.players[o.owner].resources, ctx.player, s.day);
  return new Promise<void>((resolve) => {
    let close = () => {};
    u.hallSlots.forEach((row, r) => {
      row.forEach((keys, col) => {
        // The first not-yet-built building of the chain (or the last built one).
        const id = hallChoice(o, keys.map(keyToId).filter((id) => id >= 0 && info.buildings[id]));
        if (id < 0) return;
        const st = buildState(s, w, o, id);
        const x = 400 - (row.length * 154) / 2 - (row.length - 1) * 20 + 194 * col;
        const y = 35 + 104 * r;
        // The same tile as the phone's hall (blocks/shopTiles.ts), at the original's size and in its small font.
        const name = buildingName(w, o, id);
        const box = shopTile({ label: `building: ${name}`, name, bar: st.bar, picture: icon(id)?.texture, mark: st.mark, classic: true }, art, 1);
        box.position.set(x, y);
        box.eventMode = "static";
        box.cursor = "pointer";
        box.on("pointerover", () => void stateText(w, o, id, st.why, true).then((t) => (status.value = t)));
        box.on("rightdown", (e) => void hallTileInfo(ctx, id, st.why, st.bar));
        // (A controller's highlight on it shows no info window by itself: ✕ opens its own, the owner 2026-11-22.)
        (box as typeof box & { padInfo?: boolean }).padInfo = false;
        box.on("pointertap", async (e) => {
          if (st.bar === "have" || e.button === 2) return;
          const built = await buildWindow(ctx, id, said(st.why));
          if (built) {
            close();
            resolve();
          }
        });
        win.addChild(box);
      });
    });
    const exit = new DefButton("tpmage1.def", 748, 556);
    exit.onClick = () => (close(), resolve());
    win.addChild(exit);
    close = ctx.modals.show(win, {
      x: 0,
      y: 0,
      onKey: (k) => {
        if (k === "Escape" || k === "Enter") (close(), resolve());
        return true;
      },
    });
  });
}

/**
 * Right-click (a long tap on a touch screen) on a hall tile: the building's picture, what it does and
 * whether it can be built, while held (VCMI's CHallInterface::CBuildingBox popup). `bar`: TPTHBAR's state.
 */
async function hallTileInfo(ctx: TownCtx, id: number, why: string | null, bar: Standing) {
  const ac = new AbortController();
  untilReleased(() => ac.abort(), { popup: true });
  const w = ctx.world();
  const o = ctx.town();
  const pic = (await buildingIcons(o))(id);
  const text = said([buildingDescription(w, o, id), bar === "have" ? "" : await stateText(w, o, id, why)].filter(Boolean).join("\n\n"));
  // Beyond HotA (EXTRAS hallCosts): what it costs under the picture, while it isn't built, so one can see what's
  // short (2026-10-31 19:50): the resource icons with their amounts in a row, as the Build window's.
  let costs: Container | undefined;
  if (bar !== "have" && extra("hallCosts")) {
    const res = (await loadDef("resource.def")).get(0) ?? [];
    const items = buildingCost(w, o, id).map((n, r) => [r, n] as const).filter(([r, n]) => n > 0 && res[r]);
    costs = new Container();
    const STEP = 64;
    // (The icons stand on one line and the amounts under the tallest: each under its own icon's height came out at
    // different heights, the owner's note 2026-11-07 21:48.)
    const H = Math.max(...items.map(([r]) => res[r].texture.height));
    // (Upright on a phone four to a row: the Library's and the Mage Guild's six or seven in one row made the window
    // so wide that the phone drew it at half size, its text too small to read: the owner's note 2026-11-14 22:35.)
    const PER = screenSize.touch && screenSize.portrait ? 4 : items.length;
    let rowY = 0;
    for (let from = 0; from < items.length; from += PER) {
      const row = items.slice(from, from + PER);
      const x0 = ((Math.min(PER, items.length) - row.length) * STEP) / 2;
      let bottom = 0;
      row.forEach(([r, n], k) => {
        const f = res[r];
        costs!.addChild(Object.assign(new Sprite(f.texture), { x: x0 + k * STEP + (STEP - f.texture.width) / 2, y: rowY + H - f.texture.height }));
        const t = label(said(String(n)), smallFont(), WHITE, "center", STEP);
        t.position.set(x0 + k * STEP, rowY + H + 4);
        costs!.addChild(t);
        bottom = Math.max(bottom, t.y + t.height);
      });
      rowY = bottom + 8;
    }
  }
  void messageBox(ctx.modals, text || said(buildingName(w, o, id)), ctx.player, { title: said(buildingName(w, o, id)), components: pic ? [{ texture: pic.texture, caption: NONE }] : [], signal: ac.signal, held: true, below: costs });
}

/** The build confirmation window (TPUBUILD): picture, name, cost, Buy / Cancel. */
async function buildWindow(ctx: TownCtx, id: number, why: string | null): Promise<boolean> {
  const w = ctx.world();
  const o = ctx.town();
  // (Bought, it fades in on the town screen at once: its art loads while the window is read.)
  if (!why) preloadBuilding(o, id);
  if (phoneSized()) return mobileBuild(ctx, id, why);
  const win = new Container();
  const bg = new Sprite(await loadImagePlayer("tpubuild.pcx", ctx.player));
  win.addChild(bg);
  const icon = await buildingIcons(o);
  const pic = icon(id);
  if (pic) win.addChild(Object.assign(new Sprite(pic.texture), { x: 125, y: 50 }));
  // VCMI's CBuildWindow: HALLINFO 7 ("Build %s") in white.
  const nameText = (await resolveText({ file: "hallinfo", id: 7, args: [buildingName(w, o, id)] })) ?? fallback(`Build ${buildingName(w, o, id)}`);
  const name = label(nameText, "medfont", WHITE, "center", bg.width - 40);
  name.position.set(20, 22);
  win.addChild(name);
  // What the building does (VCMI's CBuildWindow: a 329x67 box under the picture), then whether it can be built.
  const text = said(buildingDescription(w, o, id));
  if (text) {
    let d = label(text, "medfont", WHITE, "center", 329);
    if (d.height > 67) d = label(text, "smalfont", WHITE, "center", 329);
    d.position.set(33, 135 + Math.max(0, (67 - d.height) / 2));
    win.addChild(d);
  }
  // Whether it can be built: a box (33, 216, 329 x 67), the lines centred in it.
  const stateLine = await stateText(w, o, id, why);
  const note = label(stateLine, "smalfont", WHITE, "center", 329);
  note.position.set(33, 216 + Math.max(0, (67 - note.height) / 2));
  win.addChild(note);
  // Costs: resource icons with amounts in a row.
  const cost = buildingCost(w, o, id);
  const res = (await loadDef("resource.def")).get(0) ?? [];
  const items = cost.map((n, i) => [i, n]).filter(([, n]) => n > 0);
  // The costs as small components centred in the box (25, 300, w - 50 x 130) as VCMI's CComponentBox: as many to a
  // row as its width holds, the rest on a second row (six costs ran out of the window, a player's note 2026-10-28).
  // (Icons of different heights stand on one line, the amounts under the tallest.)
  const iconH = Math.max(32, ...items.map(([r]) => res[r]?.texture.height ?? 0));
  const STEP = 70;
  const perRow = Math.max(1, Math.floor((bg.width - 50) / STEP));
  const rows = Math.ceil(items.length / perRow);
  const inRow = Math.ceil(items.length / rows);
  const lineH = iconH + 22;
  const rowTop = 300 + (130 - rows * lineH) / 2;
  items.forEach(([r, n], k) => {
    const row = Math.floor(k / inRow);
    const count = Math.min(inRow, items.length - row * inRow);
    const x = bg.width / 2 - (count * STEP) / 2 + (k % inRow) * STEP + STEP / 2;
    const y = rowTop + row * lineH;
    const f = res[r];
    if (f) win.addChild(Object.assign(new Sprite(f.texture), { x: x - f.texture.width / 2, y: y + iconH - f.texture.height }));
    const t = label(said(String(n)), smallFont(), WHITE, "center", 64);
    t.position.set(x - 32, y + iconH + 4);
    win.addChild(t);
  });
  // The status bar (9, 494, 380 x 18): what Buy and Cancel do.
  const status = label(said(""), "smalfont", WHITE, "center", 380);
  status.position.set(9, 494 + 2);
  win.addChild(status);
  return new Promise((resolve) => {
    let close = () => {};
    const buy = new DefButton("ibuy30.def", 45, 446);
    buy.disabled = !!why;
    explain(buy, ctx.modals, ctx.player, () => (why ? stateLine : null));
    buy.onClick = () => {
      ctx.send({ type: "build", town: o.id, building: id });
      close();
      resolve(true);
    };
    const cancel = new DefButton("icancel.def", 290, 445);
    buildHints(buy, cancel, buildingName(w, o, id));
    for (const btn of [buy, cancel]) btn.onHint = (t) => (status.value = t);
    cancel.onClick = () => (close(), resolve(false));
    win.addChild(buy, cancel);
    close = ctx.modals.show(win, { onKey: (k) => (k === "Escape" ? (close(), resolve(false), true) : k === "Enter" && !why ? (buy.onClick(), true) : true) });
  });
}

/**
 * The Build window on a phone (2026-10-27: "looks like desktop dialogue scaled down"; centred, bigger
 * elements and text): the same parts as the desktop's (the title, the picture, what it does, whether it can be built,
 * the costs, Build and Cancel) as phoneBuy lays them out.
 */
async function mobileBuild(ctx: TownCtx, id: number, why: string | null): Promise<boolean> {
  const w = ctx.world();
  const o = ctx.town();
  const name = buildingName(w, o, id);
  const [icon, note, title] = await Promise.all([buildingIcons(o), stateText(w, o, id, why), resolveText({ file: "hallinfo", id: 7, args: [name] })]);
  const pic = icon(id);
  return phoneBuy(ctx, {
    title: title ?? tr("Build %1", name),
    name: said(name),
    picture: pic ? new Sprite(pic.texture) : null,
    text: said(buildingDescription(w, o, id)),
    note,
    why: why ? note : null,
    cost: buildingCost(w, o, id),
    buy: () => ctx.send({ type: "build", town: o.id, building: id }),
  });
}

/**
 * A window that buys one thing (a building, a war machine) on a phone, in the windows' rim at the page's size:
 * its title in the rim's band, the picture twice as big, the words centred at the phone pages' size (a reason it can't be
 * bought in yellow), the costs' icons half as big again with the amounts under them, Buy and Cancel a finger's size.
 * Upright all in one column; sideways the picture on the left and the rest in a column beside it (one column would be
 * shrunk to the short side).
 * Enter buys (when it can), Escape or a tap beside it cancels. Resolves whether it bought.
 */
export async function phoneBuy(
  ctx: Pick<TownCtx, "modals" | "player">,
  o: { title: Text; name: Text; picture: Container | null; text?: Text; note: Text; why: Text | null; cost: number[]; buy: () => void; smith?: boolean; /** The Shipyard's window (TPSHIP): a price box per resource. */ ship?: boolean },
): Promise<boolean> {
  const res = (await loadDef("resource.def")).get(0) ?? [];
  // The original window's own boxes under the picture and the words (windowParts: the Build window's, the
  // Blacksmith's), at three times their pixels so the bevel shows on a phone; none with stand-in art.
  const K = 3;
  const priced = o.smith || o.ship;
  const boxed = (name: "picture" | "text" | "note" | "resource" | "amount", w: number, h: number) =>
    priced
      ? name === "text" ? null : sunkenBox(o.ship ? TPSHIP : TPSMITH, name === "picture" ? "frame" : name === "note" ? "strip" : name, ctx.player, w, h, K)
      : name === "resource" || name === "amount" ? null : sunkenBox(TPUBUILD, name === "note" ? "state" : name, ctx.player, w, h, K);
  let enter = () => {};
  const page = await openPage(ctx.modals, { bare: true, title: o.title, keys: (k) => k === "Enter" && (enter(), true) });
  const upright = screenSize.portrait;
  // Upright: one column D wide. Sideways: the picture's column L wide, then the words' D.
  const D = upright ? 560 : 520;
  const L = upright ? 0 : 400;
  // The words' room from their box's sides.
  const IN = 14;
  // The words centred line by line across the window, `k` times the medium font.
  const centred = (t: Text, k: number, color: readonly [number, number, number]) => {
    const l = label(t, "medfont", color, "center", Math.floor((D - 2 * IN) / k));
    l.scale.set(k);
    return l;
  };
  return new Promise<boolean>((resolve) => {
    let done = false;
    const end = (bought: boolean) => {
      if (done) return;
      done = true;
      page.close();
      resolve(bought);
    };
    const buy = new DefButton("ibuy30.def", 0, 0, ctx.player);
    buy.disabled = !!o.why;
    explain(buy, ctx.modals, ctx.player, () => o.why);
    buy.onClick = () => {
      o.buy();
      end(true);
    };
    enter = () => !o.why && buy.onClick();
    const cancel = new DefButton("icancel.def", 0, 0, ctx.player);
    cancel.onClick = () => end(false);
    buildHints(buy, cancel, o.ship ? undefined : o.name);
    void Promise.all([buy.ready, cancel.ready]).then(async () => {
      const P = FRAME_PAD;
      const root = new Container();
      root.label = "window: buy";
      let y = P;
      let pictureBox: Container | null = null;
      // Where the words' column starts.
      const X = P + (L ? L + SPLIT : 0);
      if (o.picture) {
        o.picture.label = "picture: what it buys";
        o.picture.scale.set(Math.min(2.4, (L || D) / o.picture.width));
        // (Inside its box's bevel.)
        y += K;
        o.picture.position.set(P + Math.round(((L || D) - o.picture.width) / 2), y);
        const box = await boxed("picture", Math.round(o.picture.width) + 2 * K, Math.round(o.picture.height) + 2 * K);
        if (box) root.addChild(Object.assign(box, { x: o.picture.x - K, y: o.picture.y - K }));
        pictureBox = box;
        root.addChild(o.picture);
        if (!L) y += o.picture.height + K + 18;
        else y = P;
      }
      for (const [t, k, color, name] of [
        [o.text, 1.8, WHITE, "text"],
        [o.note, 1.7, o.why ? YELLOW : WHITE, "note"],
      ] as const) {
        if (!t) continue;
        const l = centred(t, k, color);
        // The words in the original's box, a little room round them.
        const box = await boxed(name, D, Math.round(l.height) + 20);
        if (box) root.addChild(Object.assign(box, { x: X, y })), (y += 10);
        l.position.set(X + IN, y);
        root.addChild(l);
        y += l.height + (box ? 10 + 12 : 18);
      }
      y += 6;
      const items = o.cost.map((c, i) => [i, c]).filter(([, c]) => c > 0);
      // (The Shipyard's gold at the left, its wood at the right, as the original's.)
      if (o.ship) items.reverse();
      // (The Blacksmith's and the Shipyard's price: each resource in its box, the amount on the strip under it.)
      const BW = 132;
      const step = priced ? BW + 24 : Math.min(120, D / Math.max(1, items.length));
      let rowH = 0;
      // (The icons on one line, the amounts under the tallest: icons of different heights put them at different heights.)
      const h = 1.5 * Math.max(0, ...items.map(([r]) => res[r]?.texture.height ?? 0));
      const centre = (k: number) => X + D / 2 - (items.length * step) / 2 + k * step + step / 2;
      let resBox: Container | null = null;
      for (let k = 0; priced && k < items.length; k++) {
        const [box, amount] = await Promise.all([boxed("resource", BW, Math.round(h) + 24), boxed("amount", BW, 44)]);
        if (!box || !amount) break;
        const bx = Math.round(centre(k) - BW / 2);
        root.addChild(Object.assign(box, { x: bx, y }), Object.assign(amount, { x: bx, y: y + Math.round(h) + 24 - K }));
        resBox = box;
      }
      if (resBox) y += 12;
      items.forEach(([r, c], k) => {
        const cx = centre(k);
        if (res[r]) {
          const s = new Sprite(res[r].texture);
          s.scale.set(1.5);
          s.position.set(Math.round(cx - s.width / 2), y + h - s.height);
          root.addChild(s);
        }
        const t = label(said(String(c)), "medfont", WHITE);
        t.scale.set(1.8);
        t.position.set(Math.round(cx - t.width / 2), y + h + (resBox ? 16 : 4));
        root.addChild(t);
        rowH = Math.max(rowH, h + (resBox ? 22 : 4) + t.height);
      });
      y += rowH + 28;
      for (const b of [buy, cancel]) b.scale.set(2.1);
      buy.position.set(X + 20, y);
      cancel.position.set(X + D - 20 - cancel.width, y);
      root.addChild(buy, cancel);
      const dw = X + D + P;
      const dh = Math.max(y + buy.height, P + (o.picture?.height ?? 0)) + P;
      if (upright) fitUpright(root, dw, dh);
      else {
        // The picture in the middle of its column's height.
        if (o.picture) {
          o.picture.y = Math.round((dh - o.picture.height) / 2);
          if (pictureBox) pictureBox.y = o.picture.y - K;
        }
        splitLine(root, P + L, P, dh - 2 * P, true);
        // (Its rim may run under the page's buttons, the words and buttons not.)
        placeSideways(root, dw, dh, sidewaysScale(dw, dh, P), P);
      }
      page.setContent(root);
      void page.show().then(() => end(false));
    });
  });
}

/** The status bar texts of a build window's two buttons (GENRLTXT 595/596, a ship's 598/599). */
export function buildHints(buy: DefButton, cancel: DefButton, what?: string) {
  buy.hint = what ? tr(`Build %1`, what) : tr("Build ship");
  cancel.hint = what ? tr(`Don't build %1`, what) : tr("Don't build ship");
  const at = what ? 595 : 598;
  void resolveText({ file: "genrltxt", id: at, args: what ? [what] : [] }).then((t) => t && (buy.hint = t));
  void resolveText({ file: "genrltxt", id: at + 1, args: what ? [what] : [] }).then((t) => t && (cancel.hint = t));
}

// ---- Fort -------------------------------------------------------------------
