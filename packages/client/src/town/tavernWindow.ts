// The Tavern (two heroes for hire, the rumour), after VCMI's CTavernWindow.
import { explain } from "../ui/dialogs.ts";
import { PICKED } from "../ui/blocks/palette.ts";
import { type TownCtx } from "./townParts.ts";
import { makeHero, heroArmy, tavernArmy, mapHeroesOf, MAX_HEROES, type AdventureState, type AdvObject, HERO_CLASSES, HERO_COST, HERO_INFO, type World, cannotHire, tavernLevel, thievesGuild, visitingHero, weekIndex } from "@heroes/core";
import { thievesGuildWindow } from "../ui/thievesGuild.ts";
import { gameLines, heroClassName, resolveText, tavernRumours } from "../ui/gameText.ts";
import { phoneSized } from "../ui/screen.ts";
import { mobileTavern } from "./mobileTavern.ts";
import { heroScreen } from "../ui/heroScreen.ts";
import { videoSprite } from "../ui/video.ts";
import { Container, Graphics, Sprite } from "pixi.js";
import { heroPortrait } from "../assets.ts";
import { WHITE, YELLOW } from "../text.ts";
import { DefButton, label, smallFont } from "../ui/kit.ts";
import { loadImagePlayer } from "../playerImage.ts";
import { reason, tr, said, fallback, type Text } from "../i18n/index.ts";
import type { PadBinding } from "../pad/index.ts";

/** The tavern; a Tavern on the map uses it too, hiring onto the tile next to it. */
export async function tavernWindow(ctx: TownCtx, map?: { hire: (slot: number) => void; why: string | null }) {
  const s = ctx.state();
  const w = ctx.world();
  const o = ctx.town();
  const offer = s.players[o.owner].tavern ?? [];
  const why = reason(map ? map.why : cannotHire(s, w, o));
  const openThieves = () => void thievesGuildWindow(ctx.modals, ctx.player, thievesGuild(ctx.state(), ctx.world(), tavernLevel(ctx.state(), o.owner)), ctx.world().creatures, { resources: ctx.state().players[o.owner].resources, day: ctx.state().day });
  // VCMI's CTavernWindow: the title and "Heroes for Hire" in the medium font, yellow (JKTEXT.TXT).
  const [titleText, forHireText, tipText, describeText, classNames] = await Promise.all([
    resolveText({ file: "jktext", id: 37 }),
    resolveText({ file: "jktext", id: 38 }),
    resolveText({ file: "genrltxt", id: 216, args: ["%s"] }),
    resolveText({ file: "genrltxt", id: 215, args: ["%s", "%d", "%s", "%d"] }),
    Promise.all(HERO_CLASSES.map((_, i) => heroClassName(i))),
  ]);
  // This week's rumour: one of the map's own, else from the game's list (RANDTVRN.TXT).
  const week = weekIndex(s.day);
  const mapRumors = w.map.rumors.map((r) => r.text).filter(Boolean);
  const general = await tavernRumours();
  const pool = mapRumors.length && week % 2 === 0 ? mapRumors : general;
  const rumorText = pool.length ? pool[(week * 7 + o.id) % pool.length] : tr("Visit the tavern for the latest rumors.");
  // The original wraps it in GENRLTXT 216 (the barkeep's whisper).
  const whispered = tipText ? tipText.replace("%s", rumorText) : rumorText;
  // The hero for hire in a line (VCMI's CTavernWindow: "%s is a level %d %s with %d artifacts.", GENRLTXT 215):
  // its class, and a retreated hero's own level and artifacts (war machines and the spellbook don't count).
  const heroLine = (type: number) => {
    const classId = HERO_INFO[type]?.heroClass ?? 0;
    const key = HERO_CLASSES[classId]?.key ?? "";
    const cls = classNames[classId] || key.charAt(0).toUpperCase() + key.slice(1);
    const back = s.heroes.find((h) => h.type === type && h.retired);
    const arts = back ? (back.equipped ?? []).filter((a, sl) => a >= 0 && sl < 14).length + (back.backpack?.length ?? 0) : 0;
    const level = back?.level ?? 1;
    const name = w.data.heroNames[type] ?? "";
    return { name, cls, level, arts, text: describeText ? describeText.replace("%s", name).replace("%d", String(level)).replace("%s", cls).replace("%d", String(arts)) : `${name}, ${cls}` };
  };
  if (phoneSized()) {
    const info = why && !map ? await gameLines("tvrninfo") : [];
    return mobileTavern(ctx.modals, {
      // JKTEXT 37, the desktop window's title.
      title: titleText ?? tr("Tavern"),
      player: ctx.player,
      offer,
      heroes: offer.map((type) => heroLine(type)),
      rumor: whispered,
      cost: HERO_COST,
      why: why && (map ? why : (hireNote(s, w, o, info) ?? why)),
      hire: (slot) => (map ? map.hire(slot) : ctx.send({ type: "hireHero", town: o.id, slot })),
      preview: (type) => void previewHero(ctx, type),
      thieves: openThieves,
    });
  }
  const win = new Container();
  const bg = new Sprite(await loadImagePlayer("tptavern.pcx", ctx.player));
  win.addChild(bg);
  // The tavern's own little film, as in the original.
  win.addChild(Object.assign(videoSprite(["tavern"], 256, 120, win), { x: 70, y: 56 }));
  const title = label(titleText ?? tr("Tavern"), "medfont", YELLOW, "center", 300);
  title.centreOn(197, 32);
  const forHire = label(forHireText ?? tr("Heroes for Hire"), "medfont", YELLOW, "center", 260);
  forHire.centreOn(145, 283);
  // A text box (32, 188, 330 x 66), the lines centred in it.
  const rumor = label(said(whispered), "smalfont", WHITE, "center", 330);
  const centreRumor = () => rumor.position.set(32, 188 + Math.max(0, (66 - rumor.height) / 2));
  centreRumor();
  const cost = label(said(String(HERO_COST)), smallFont(), WHITE, "center", 60);
  cost.centreOn(320, 328);
  const desc = label(said(""), "smalfont", WHITE, "center", 233);
  desc.position.set(30, 373);
  win.addChild(title, forHire, rumor, cost, desc);
  // The status bar along the bottom (8, h - 26, w - 16 x 19): what the pointer is over (TVRNINFO.TXT).
  const info = await gameLines("tvrninfo");
  const status = label(said(""), "smalfont", WHITE, "center", bg.width - 16);
  status.position.set(8, bg.height - 26 + 2);
  win.addChild(status);
  const hover = (target: Container, text: () => Text) => {
    target.on("pointerover", () => (status.value = text()));
    target.on("pointerout", () => (status.value = said("")));
  };
  const heroName = (slot: number) => w.data.heroNames[offer[slot]] ?? "";
  // The first hero for hire is picked; with none in that place, the other (VCMI's CTavernWindow).
  let chosen = offer[0] !== undefined ? 0 : 1;
  const frames: Graphics[] = [];
  const describe = (slot: number) => {
    const type = offer[slot];
    if (type === undefined) return (desc.value = said(""));
    desc.value = said(heroLine(type).text);
  };
  await Promise.all(
    offer.map(async (type, slot) => {
      const tex = await heroPortrait(type).catch(() => null);
      const c = new Container();
      c.position.set(slot === 0 ? 72 : 162, 299);
      if (tex) c.addChild(new Sprite(tex));
      const sel = new Graphics().rect(-2, -2, 62, 68).stroke({ color: PICKED, width: 2 });
      sel.visible = slot === chosen;
      // (By slot, not in the order the portraits load: the second loading first framed the left one when the right was
      // picked, the owner's note 2026-11-07 14:06.)
      frames[slot] = sel;
      c.addChild(sel);
      c.eventMode = "static";
      c.cursor = "pointer";
      const pick = () => {
        chosen = slot;
        frames.forEach((f, i) => (f.visible = i === slot));
        describe(slot);
      };
      // A double click hires (when hiring is possible); a right click picks too and shows the hero (CTavernWindow::HeroPortrait).
      let lastTap = 0;
      c.on("pointertap", () => {
        pick();
        const now = performance.now();
        if (now - lastTap < 400 && !recruit.disabled) recruit.onClick();
        lastTap = now;
      });
      c.on("rightdown", () => {
        pick();
        void previewHero(ctx, offer[slot]);
      });
      // A controller on the portrait (pad/: the hint row under the focus): ✕ picks, △ shows the hero as the right
      // click does (2026-11-17: "you should see a clue that pressing triangle will open the hero").
      (c as Container & { padActs?: () => PadBinding[] }).padActs = () => [
        { button: "south", label: tr("Select") },
        { button: "north", label: tr("Hero screen"), act: () => (pick(), void previewHero(ctx, offer[slot])) },
      ];
      hover(c, () => said((info[4] ?? fallback("Select %s")).replace("%s", heroName(slot))));
      win.addChild(c);
    }),
  );
  describe(chosen);
  const recruit = new DefButton("tptav01.def", 272, 355);
  return new Promise<void>((resolve) => {
    let close = () => {};
    recruit.disabled = !!why || !offer.length;
    explain(recruit, ctx.modals, ctx.player, () => why);
    recruit.onClick = () => {
      if (map) map.hire(chosen);
      else ctx.send({ type: "hireHero", town: o.id, slot: chosen });
      close();
      resolve();
    };
    const cancel = new DefButton("icancel.def", 310, 428);
    cancel.onClick = () => (close(), resolve());
    // The Thieves' Guild: more to learn the more taverns the player owns.
    const thieves = new DefButton("tptav02.def", 22, 428);
    thieves.onClick = openThieves;
    win.addChild(recruit, cancel, thieves);
    const className = (slot: number) => {
      const id = HERO_INFO[offer[slot]]?.heroClass ?? 0;
      return said(classNames[id] || HERO_CLASSES[id]?.key || "");
    };
    // Why not, on the button (TVRNINFO 0-2), the rumour stays; else "Recruit %s the %s".
    hover(recruit, () => (map ? why : why && (hireNote(s, w, o, info) ?? why)) ?? said((info[3] || fallback("Recruit %s the %s")).replace("%s", heroName(chosen)).replace("%s", className(chosen))));
    cancel.hint = info[7] ?? fallback("Exit tavern");
    thieves.hint = info[5] ?? fallback("Thieves' Guild");
    for (const b of [cancel, thieves]) b.onHint = (t) => (status.value = t);
    close = ctx.modals.show(win, { onKey: (k) => (k === "Escape" ? (close(), resolve(), true) : k === "Enter" && !why ? (recruit.onClick(), true) : true) });
  });
}

/** A right click on a tavern portrait: the hero's screen as it would start (a made one, not kept), read only. */
async function previewHero(ctx: TownCtx, type: number) {
  const s = structuredClone(ctx.state());
  const w = ctx.world();
  const owner = ctx.town().owner;
  // The army the hire brings (the tavern's kept roll, or a returned hero's), not a roll of its own.
  const slot = s.players[owner].tavern?.indexOf(type) ?? -1;
  const army = slot >= 0 ? tavernArmy(s, owner, slot) : heroArmy(s, type);
  const back = s.heroes.find((h) => h.type === type && h.retired);
  const hero = back ? Object.assign(back, { army }) : makeHero(s, w.data, type, owner, 0, 0, 0, army);
  await heroScreen(ctx.modals, ctx.player, {
    data: w.data,
    hero: () => hero,
    send: () => {},
    listen: () => () => {},
    moraleLuck: () => ({ morale: 0, luck: 0 }),
    canDismiss: () => false,
  });
}

/** The game's own words (TVRNINFO 0-2) for why the tavern can't hire now, VCMI's order: gold, hero cap, a hero in the gate. */
function hireNote(s: AdventureState, w: World, o: AdvObject, info: Text[]): Text | null {
  if (s.players[o.owner].resources[6] < HERO_COST) return info[0] || null;
  if (mapHeroesOf(s, o.owner).length >= MAX_HEROES) return info[1] ? said(info[1].replace("%d", String(MAX_HEROES))) : null;
  if (o.town && visitingHero(s, w, o)) return info[2] || null;
  return null;
}

// ---- Marketplace ------------------------------------------------------------
