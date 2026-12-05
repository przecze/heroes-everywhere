// The Fort (the town's creatures and their growth), after VCMI's CFortScreen.
import { resourceRow, buildingIcons, type TownCtx } from "./townParts.ts";
import { recruitLevel } from "./recruiting.ts";
import { fortLevel, B, buildingName, townLevelCreature, dwellingId, levelCount, weeklyGrowth } from "@heroes/core";
import { resolveText, textTable } from "../ui/gameText.ts";
import { Container, Rectangle, Sprite } from "pixi.js";
import { WHITE } from "../text.ts";
import { DefButton, label } from "../ui/kit.ts";
import { loadImagePlayer } from "../playerImage.ts";
import { creatureHold } from "../ui/stackWindow.ts";
import { tr, said, fallback } from "../i18n/index.ts";
import { phoneSized } from "../ui/screen.ts";
import { mobileFort } from "./mobileFort.ts";
import { FORT_PANEL, type FortLevel, fortBlocks, fortPanelArt } from "./fortPanel.ts";

/** The town's levels as the fort shows them now: the creature, its dwelling as built (the upgraded one where it stands), how many wait. */
function fortLevels(ctx: TownCtx, icon: Awaited<ReturnType<typeof buildingIcons>>): FortLevel[] {
  const w = ctx.world();
  const o = ctx.town();
  const t = o.town!;
  return Array.from({ length: levelCount(o) }, (_, level) => {
    const id = dwellingId(level, t.built.includes(dwellingId(level, true)));
    return { level, creature: w.creatures[townLevelCreature(o, level) ?? -1], dwelling: buildingName(w, o, id), picture: icon(id)?.texture ?? null, built: t.built.includes(dwellingId(level)), available: t.available[level] ?? 0, growth: weeklyGrowth(w, o, level, ctx.state()) };
  }).filter((l) => !!l.creature);
}

export async function fortWindow(ctx: TownCtx): Promise<void> {
  const s = ctx.state();
  const w = ctx.world();
  const o = ctx.town();
  const t = o.town!;
  const fort = B.FORT + Math.max(0, fortLevel(t.built) - 1);
  // GENRLTXT 217 "Available: " (VCMI's CFortScreen).
  const availableWord = (await resolveText({ file: "genrltxt", id: 217 })) ?? fallback("Available: ");
  // A phone: the same level panels (town/fortPanel.ts) in a list a finger drags, bigger (town/mobileFort.ts).
  if (phoneSized()) {
    const icon = await buildingIcons(o);
    const levels = () => fortLevels(ctx, icon);
    return new Promise<void>((resolve) => void mobileFort(ctx.modals, { player: ctx.player, title: buildingName(w, o, fort), levels, available: availableWord, recruit: (level) => recruitLevel(ctx, level), onClose: resolve }));
  }
  const win = new Container();
  let recruiting = false;
  // The Factory's eight levels get the eight-slot fort screen.
  const eight = levelCount(o) === 8;
  win.addChild(new Sprite(await loadImagePlayer(eight ? "tpcastl8.pcx" : "tpcastl7.pcx", ctx.player)));
  const title = label(said(buildingName(w, o, fort)), "bigfont", WHITE, "center", 400);
  title.position.set(200, 2);
  win.addChild(title);
  await resourceRow(win, s.players[o.owner].resources, ctx.player, s.day);
  const positions = [[10, 22], [404, 22], [10, 155], [404, 155], [10, 288], [404, 288], ...(eight ? [[10, 421], [404, 421]] : [[206, 421]])];
  const art = await fortPanelArt();
  const all = fortLevels(ctx, await buildingIcons(o));
  const tcommand = await textTable("tcommand");
  // The status bar along the bottom (4, 554, 740 x 18): "Recruit %s" over a built dwelling (CFortScreen::RecruitArea).
  const bar = label(said(""), "smalfont", WHITE, "center", 740);
  bar.position.set(4, 556);
  win.addChild(bar);
  return new Promise<void>((resolve) => {
    let close = () => {};
    positions.forEach(async ([x, y], level) => {
      const c = new Container();
      c.position.set(x, y);
      win.addChild(c);
      // Every level's creature with its numbers, built or not (VCMI's CFortScreen); only a built
      // dwelling has creatures available and opens recruiting.
      const l = all.find((l) => l.level === level);
      if (!l) return;
      const { creature, built } = l;
      // A right click on any level's area: the creature's window, built or not.
      creatureHold(c, ctx.modals, ctx.player, creature, () => ({ count: t.available[level] ?? 0 }));
      c.hitArea = new Rectangle(0, 0, FORT_PANEL.w, FORT_PANEL.h);
      c.eventMode = "static";
      // The panel's three blocks at the original's spots (town/fortPanel.ts; a phone arranges the same blocks).
      const blocks = await fortBlocks(l, art, availableWord);
      c.addChild(blocks.dwelling, blocks.creature, blocks.stats);
      if (!built) return;
      c.cursor = "pointer";
      const recruitText = tcommand(21, tr(`Recruit %1`, creature.plural), creature.plural);
      c.on("pointerover", () => (bar.value = recruitText)).on("pointerout", () => (bar.value = said("")));
      // Recruiting opens over the fort and comes back to it, redrawn with what's left (as the original).
      // (Once: a second tap while the recruit window loads would open another, stale, over it.)
      c.on("pointertap", async () => {
        if (recruiting) return;
        recruiting = true;
        await recruitLevel(ctx, level);
        close();
        resolve(fortWindow(ctx));
      });
    });
    const exit = new DefButton("tpmage1.def", 748, 556);
    exit.onClick = () => (close(), resolve());
    win.addChild(exit);
    close = ctx.modals.show(win, { x: 0, y: 0, onKey: (k) => (k === "Escape" || k === "Enter" ? (close(), resolve(), true) : true) });
  });
}

// ---- Mage Guild -------------------------------------------------------------
