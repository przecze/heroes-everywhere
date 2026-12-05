// The Mage Guild (its shelves of spells), after VCMI's CMageGuildScreen.
import { PICKED } from "../ui/blocks/palette.ts";
import { ui, townImage, resourceRow, faction, type TownCtx } from "./townParts.ts";
import { spellText } from "../ui/spellText.ts";
import { B, SPELLBOOK_COST, TOWNS, buildingName, guildLevel, visitingHero, SPECIAL, hasSpecial } from "@heroes/core";
import { resolveText } from "../ui/gameText.ts";
import { phoneSized, screenSize } from "../ui/screen.ts";
import { mobileGuild } from "./mobileGuild.ts";
import { guildSpellTap } from "./research.ts";
import { Container, Graphics, Sprite, Texture } from "pixi.js";
import { loadDef } from "../assets.ts";
import { WHITE } from "../text.ts";
import { DefButton, label } from "../ui/kit.ts";
import { YES_NO, messageBox, textPopup } from "../ui/dialogs.ts";
import { tr, said } from "../i18n/index.ts";

/** Spells on each guild level (VCMI's spellsAtLevel; the Tower's Library adds one). */
const GUILD_SPELLS = [5, 4, 3, 2, 1];

/** Where the scrolls go when the town's config doesn't say (VCMI's legacy positions; the HotA towns use them). */
const GUILD_POSITIONS = [
  [{ x: 222, y: 445 }, { x: 312, y: 445 }, { x: 402, y: 445 }, { x: 520, y: 445 }, { x: 610, y: 445 }, { x: 700, y: 445 }],
  [{ x: 48, y: 53 }, { x: 48, y: 147 }, { x: 48, y: 241 }, { x: 48, y: 335 }, { x: 48, y: 429 }],
  [{ x: 570, y: 82 }, { x: 672, y: 82 }, { x: 570, y: 157 }, { x: 672, y: 157 }],
  [{ x: 183, y: 42 }, { x: 183, y: 148 }, { x: 183, y: 253 }],
  [{ x: 491, y: 325 }, { x: 591, y: 325 }],
];

export async function mageGuildWindow(ctx: TownCtx) {
  const s = ctx.state();
  const w = ctx.world();
  const o = ctx.town();
  const u = ui(o);
  const hero = visitingHero(s, w, o);
  // A hero without a spellbook is offered one first, as in the original; short of the gold, the original says so
  // instead of asking (GENRLTXT 213, VCMI's CCastleInterface::enterMageGuild; The owner's note 2026-11-20: a Yes that was
  // then refused, "a spellbook costs 500 gold").
  if (hero && !hero.spells && (s.players[hero.owner]?.resources[6] ?? 0) < SPELLBOOK_COST) {
    await messageBox(ctx.modals, (await resolveText({ file: "genrltxt", id: 213 })) ?? tr("A hero needs a spell book to cast spells. It costs %1 gold, more than you have.", SPELLBOOK_COST), ctx.player);
  } else if (hero && !hero.spells) {
    // GENRLTXT 214: the offer of a spell book.
    const answer = await messageBox(ctx.modals, (await resolveText({ file: "genrltxt", id: 214 })) ?? tr(`To cast spells, %1 needs a spellbook. Buy one for %2 gold?`, hero.name, SPELLBOOK_COST), ctx.player, {
      buttons: YES_NO,
    });
    if (answer === "yes") ctx.send({ type: "buySpellbook", hero: hero.id });
  }
  const level = guildLevel(o);
  const win = new Container();
  const bgName = Array.isArray(u.guildBackground) ? u.guildBackground[0] : u.guildBackground;
  // The guild's picture: one per level where the town has them (VCMI: guildWindow[level - 1]).
  const winName = Array.isArray(u.guildWindow) ? u.guildWindow[u.guildWindow.length === 1 ? 0 : Math.max(0, Math.min(u.guildWindow.length, level) - 1)] : u.guildWindow;
  const bg = await townImage(bgName ?? "tpmage.bmp", ctx.player);
  const wp = u.guildWindowPosition ?? { x: 332, y: 76 };
  const view = winName ? await townImage(winName, -1, true) : null;
  win.addChild(new Sprite(bg));
  if (view) win.addChild(Object.assign(new Sprite(view), { x: wp.x, y: wp.y }));
  const [scrolls, empty] = await Promise.all([loadDef("spellscr.def").then((d) => d.get(0) ?? []), loadDef("tpmages.def").then((d) => d.get(0) ?? []).catch(() => [])]);
  const status = label(said(""), "smalfont", WHITE, "center", 737);
  status.position.set(7, 559);
  win.addChild(status);
  // Every place the town's guild can ever have (VCMI's CMageGuildScreen): its spell once built, an
  // empty scroll before that; the Aurora Borealis fills them all with its every-spell scroll.
  const roomPositions = u.guildSpellPositions ?? GUILD_POSITIONS;
  const positions = roomPositions;
  const aurora = faction(o) === "conflux" && !!o.town?.built.includes(B.GRAIL);
  const auroraText = aurora ? ((await resolveText({ file: "genrltxt", id: 714, args: [buildingName(w, o, B.GRAIL)] })) ?? tr("Every spell")) : said("");
  const library = hasSpecial(o, "tower", SPECIAL.s3) ? 1 : 0;
  // An upright phone: the guild as one of phoneWindow's sheets (town/mobileGuild.ts: the room's picture, a row of scrolls
  // a level).
  if (phoneSized() && screenSize.portrait) {
    const scrollTex = (await loadDef("spellscr.def").then((d) => d.get(0) ?? []).catch(() => [])) as { texture: Texture }[];
    return new Promise<void>((resolve) =>
      void mobileGuild(ctx.modals, {
        player: ctx.player,
        title: buildingName(w, o, Math.max(0, level - 1)),
        room: bg,
        view: view ? { texture: view, x: wp.x, y: wp.y } : null,
        levels: TOWNS[o.subid]?.mageGuild ?? 5,
        built: level,
        spells: (l) => (l < level ? (ctx.town().town?.guild?.[l] ?? []).map((id) => w.data.spells?.[id]) : undefined),
        slots: (l) => GUILD_SPELLS[l] + library,
        scroll: (id) => scrollTex[id]?.texture,
        research: () => ctx.town().town?.researchSlot as [number, number] | undefined,
        aurora: aurora ? auroraText : undefined,
        tap: (l, i) => guildSpellTap(ctx, l, i),
        onClose: () => resolve(),
      }),
    );
  }
  // The scrolls and the resources, drawn again after a spell research.
  const layer = new Container();
  win.addChild(layer);
  let busy = false;
  const draw = async () => {
    const t = ctx.town().town;
    const st = ctx.state();
    layer.removeChildren().forEach((c) => c.destroy({ children: true }));
    for (let l = 0; l < (TOWNS[o.subid]?.mageGuild ?? 5); l++) {
      for (let i = 0; i < GUILD_SPELLS[l] + library; i++) {
        const p = positions[l]?.[i];
        if (!p) continue;
        const id = t?.guild?.[l]?.[i];
        const f = aurora ? scrolls[70] : l < level && id !== undefined ? scrolls[id] : empty[1];
        if (!f) continue;
        const sp = new Sprite(f.texture);
        sp.position.set(p.x, p.y);
        layer.addChild(sp);
        if (aurora) {
          sp.eventMode = "static";
          sp.on("pointerover", () => (status.value = auroraText));
          sp.on("pointertap", () => void messageBox(ctx.modals, auroraText, ctx.player));
          continue;
        }
        const spell = l < level && id !== undefined ? w.data.spells?.[id] : undefined;
        if (!spell) continue;
        // HotA marks the spell under research: here a gold frame, and the status line says so.
        const open = t?.researchSlot?.[0] === l + 1 && t.researchSlot[1] === i;
        if (open) layer.addChild(new Graphics().rect(p.x - 2, p.y - 2, f.texture.width + 4, f.texture.height + 4).stroke({ color: PICKED, width: 2 }));
        sp.eventMode = "static";
        sp.cursor = "pointer";
        sp.on("pointerover", () => (status.value = open ? tr("%1 (being researched)", spell.name) : said(spell.name)));
        sp.on("pointertap", () => {
          if (busy) return;
          busy = true;
          void guildSpellTap(ctx, l + 1, i).finally(() => ((busy = false), void draw()));
        });
        // Held: the spell's text, as the spellbook's (the original's right click on a scroll).
        sp.on("rightdown", (e) => textPopup(spellText(spell), ctx.player, e.global.x, e.global.y, [{ texture: f.texture, caption: said(spell.name) }]));
      }
    }
    await resourceRow(layer, st.players[o.owner]?.resources ?? [], ctx.player, st.day);
  };
  await draw();
  const exitHint = (await resolveText({ file: "genrltxt", id: 593 })) ?? tr("Exit");
  return new Promise<void>((resolve) => {
    let close = () => {};
    const exit = new DefButton("tpmage1.def", 748, 556);
    exit.onClick = () => (close(), resolve());
    // Its hover on the status bar (VCMI: allTexts[593] over the exit button).
    exit.hint = exitHint;
    exit.onHint = (t) => (status.value = t);
    win.addChild(exit);
    const onKey = (k: string) => (k === "Escape" || k === "Enter" ? (close(), resolve(), true) : true);
    close = ctx.modals.show(win, { x: 0, y: 0, onKey });
  });
}

// ---- Tavern -----------------------------------------------------------------
